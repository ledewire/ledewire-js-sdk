// Turns the before/after lockfile of a dependency update sweep into the markdown
// that goes in the sweep PR's body: a table of the direct dependencies whose
// resolved version moved, and the transitive ones folded into a <details>.
//
// Reads package-lock.json (lockfileVersion 2 or 3) and pnpm-lock.yaml (9.0), so
// the same file serves this repo and its npm and pnpm siblings; it uses nothing
// but the standard library, because it runs straight after `npm update` with
// nothing else installed. Ported from ledewire/api's lib/ci/gem_sweep_report.rb.
//
//   node scripts/deps-sweep-report.ts <lockfile-before> <lockfile-after>
import { readFileSync } from 'node:fs'

/** Package name → every version of it the lockfile resolves. */
type Versions = Map<string, Set<string>>

/** One row of a report table. */
type Change = [name: string, from: string, to: string]

interface Resolved {
  /** What the project itself (or, in a workspace, any of its importers) depends on. */
  direct: Versions
  /** Every package in the tree, direct ones included. */
  all: Versions
}

// What goes in the version cell when a package is on only one side of the sweep.
const ABSENT = '—'
const REMOVED = 'removed'

/**
 * Renders what a sweep changed as markdown: a table of direct dependencies, then
 * the transitive ones in a `<details>` block.
 *
 * @param before - The lockfile's text before the update.
 * @param after - The lockfile's text after it, in the same format.
 */
export function sweepReport(before: string, after: string): string {
  const from = resolveLockfile(before)
  const to = resolveLockfile(after)

  const direct = changes(from.direct, to.direct)
  const transitive = transitiveChanges(from, to)

  const out = [direct.length > 0 ? table(direct) : 'No direct dependency changed.']

  if (transitive.length > 0) {
    const noun = transitive.length === 1 ? 'package' : 'packages'
    out.push(
      '',
      '<details>',
      `<summary>${transitive.length} transitive ${noun} changed</summary>`,
      '',
      table(transitive),
      '',
      '</details>',
    )
  }

  return out.join('\n')
}

// A version that only started or stopped being direct was in the tree both times,
// so it alone doesn't earn a row. It still shows in the row of a package whose
// other copies moved.
function transitiveChanges(from: Resolved, to: Resolved): Change[] {
  const moved = new Set(
    changes(without(indirect(from), to.direct), without(indirect(to), from.direct)).map(
      ([name]) => name,
    ),
  )
  return changes(indirect(from), indirect(to)).filter(([name]) => moved.has(name))
}

// The copies the project doesn't depend on itself: every package outside
// `direct`, and any other version of one inside it (a nested `next` under a
// plugin, say), so a change to such a copy is reported as transitive.
function indirect({ direct, all }: Resolved): Versions {
  return without(all, direct)
}

function without(versions: Versions, excluded: Versions): Versions {
  const out: Versions = new Map()
  for (const [name, set] of versions) {
    for (const v of set) if (!excluded.get(name)?.has(v)) add(out, name, v)
  }
  return out
}

function changes(from: Versions, to: Versions): Change[] {
  const names = [...new Set([...from.keys(), ...to.keys()])].sort()

  return names.flatMap((name): Change[] => {
    const was = cell(from.get(name))
    const now = cell(to.get(name))

    if (was === now) return []
    return [[name, was ?? ABSENT, now ?? REMOVED]]
  })
}

function cell(versions: Set<string> | undefined): string | undefined {
  if (!versions || versions.size === 0) return undefined
  return [...versions].sort().join(', ')
}

function table(rows: Change[]): string {
  return [
    '| Package | From | To |',
    '| --- | --- | --- |',
    ...rows.map((row) => `| ${row.join(' | ')} |`),
  ].join('\n')
}

function resolveLockfile(lockfile: string): Resolved {
  return lockfile.trimStart().startsWith('{') ? resolveNpm(lockfile) : resolvePnpm(lockfile)
}

function add(versions: Versions, name: string, version: string) {
  const set = versions.get(name) ?? new Set<string>()
  set.add(version)
  versions.set(name, set)
}

interface NpmEntry {
  name?: string
  version?: string
  link?: boolean
  dependencies?: Record<string, string>
  devDependencies?: Record<string, string>
  optionalDependencies?: Record<string, string>
}

function resolveNpm(lockfile: string): Resolved {
  const packages = (JSON.parse(lockfile) as { packages?: Record<string, NpmEntry> }).packages ?? {}
  const root = packages[''] ?? {}
  const direct: Versions = new Map()
  const all: Versions = new Map()

  for (const [path, entry] of Object.entries(packages)) {
    if (path === '' || entry.link || !entry.version) continue
    // An alias (`"x": "npm:y@^1"`) lives at node_modules/x but is the package y.
    const name =
      entry.name ?? path.slice(path.lastIndexOf('node_modules/') + 'node_modules/'.length)
    add(all, name, entry.version)
  }

  const groups = [root.dependencies, root.devDependencies, root.optionalDependencies]
  for (const dep of groups.flatMap((group) => Object.keys(group ?? {}))) {
    const entry = packages[`node_modules/${dep}`]
    // Keyed like `all`, by the installed package's own name, so an alias
    // isn't also counted as transitive under its real one.
    if (entry?.version && !entry.link) add(direct, entry.name ?? dep, entry.version)
  }

  return { direct, all }
}

// pnpm-lock.yaml is read line by line rather than through a YAML parser, so the
// script needs no dependency installed. It relies only on the layout pnpm writes
// (and Prettier keeps): two-space indents, one key per line.
function resolvePnpm(lockfile: string): Resolved {
  const direct: Versions = new Map()
  const all: Versions = new Map()
  let section = ''
  let dep: string | undefined

  for (const line of lockfile.split('\n')) {
    const top = /^(\S[^:]*):/.exec(line)?.[1]
    if (top) {
      section = top
      continue
    }

    if (section === 'importers') {
      const depKey = /^ {6}(\S.*):$/.exec(line)?.[1]
      if (depKey) {
        dep = unquote(depKey)
        continue
      }
      const version = /^ {8}version: (\S+)/.exec(line)?.[1]
      if (version && dep && !version.startsWith('link:')) {
        const resolved = bare(unquote(version))
        // An alias (`x: npm:y@^1`) resolves to `y@1.2.3` rather than a bare version,
        // or to `y@<url>` for a git or tarball one.
        // Keyed by y, as in `all`, so it isn't also counted as transitive.
        const alias = /^((?:@[^/@]+\/)?[^/@:]+)@(.+)$/.exec(resolved)
        add(direct, alias?.[1] ?? dep, alias?.[2] ?? resolved)
      }
      // An importer or a dependency group ends the dependency above it.
      if (/^ {2,4}\S/.test(line)) dep = undefined
    } else if (section === 'packages') {
      const key = /^ {2}(\S.*):$/.exec(line)?.[1]
      if (!key) continue
      const spec = bare(unquote(key))
      const at = spec.indexOf('@', 1) // past a scope's leading @
      if (at > 0) add(all, spec.slice(0, at), spec.slice(at + 1))
    }
  }

  // A direct dependency is also part of the tree, as it is in package-lock.json.
  for (const [name, versions] of direct) for (const v of versions) add(all, name, v)

  return { direct, all }
}

function unquote(key: string): string {
  return key.replace(/^'(.*)'$/, '$1').replace(/^"(.*)"$/, '$1')
}

// `4.1.12(@types/node@20.19.43)` → `4.1.12`: pnpm appends the peers it resolved.
function bare(version: string): string {
  const paren = version.indexOf('(')
  return paren === -1 ? version : version.slice(0, paren)
}

if (import.meta.main) {
  const [before, after] = process.argv.slice(2)
  if (!before || !after) {
    console.error('usage: node scripts/deps-sweep-report.ts <lockfile-before> <lockfile-after>')
    process.exit(1)
  }
  console.log(sweepReport(readFileSync(before, 'utf8'), readFileSync(after, 'utf8')))
}
