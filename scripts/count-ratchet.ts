/**
 * Count Ratchets: recounts inline directives that switch a check off, and fails when
 * a count rises above its committed Ceiling (`ceilings/<kind>`).
 *
 *   jiti scripts/count-ratchet.ts <kind>...
 *
 * `make lint` and `make test` run it. A count below its Ceiling passes. Raising a
 * Ceiling needs a codeowner's approval and a PR that says why the cause can't be fixed.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

interface Kind {
  directive: RegExp
  covers: (path: string, text: string) => boolean
}

const isSource = (path: string): boolean => /\.[cm]?[jt]sx?$/.test(path)
const isShell = (path: string, text: string): boolean =>
  path.endsWith('.sh') || /^#!.*\b(?:ba|z)?sh\b/.test(text)

const KINDS = {
  // ESLint reads a directive only at the start of a comment.
  'eslint-disable': { directive: /(?:\/\/|\/\*)\s*eslint-disable\b/g, covers: isSource },
  // Vitest honours `ignore start` anywhere in a comment, so this isn't anchored to one.
  // A start/stop pair is one ignore.
  'coverage-ignore': {
    directive: /\b(?:istanbul|[cv]8|node:coverage)\s+ignore\b(?!\s+stop\b)/g,
    covers: isSource,
  },
  'shellcheck-disable': { directive: /#\s*shellcheck\s(?:.*\s)?disable=/g, covers: isShell },
} satisfies Record<string, Kind>

/** A kind of directive that has a Ceiling; also the name of its file in `ceilings/`. */
export type RatchetKind = keyof typeof KINDS

// Docs only mention directives (docs/api is generated), and this script and its test
// have to spell them out.
const EXCLUDED = /^docs\/|^scripts\/count-ratchet\.(?:test\.)?ts$/

/** Counts `kind` in the tracked files under `root` and compares it with its Ceiling. */
export function recount(kind: RatchetKind, root: string): { ok: boolean; message: string } {
  const ceilingFile = `ceilings/${kind}`
  const ceilingText = readFileSync(join(root, ceilingFile), 'utf8').trim()
  if (!/^\d+$/.test(ceilingText)) {
    throw new Error(`${ceilingFile} must hold one whole number, not '${ceilingText}'`)
  }
  const ceiling = Number(ceilingText)

  const { directive, covers } = KINDS[kind]
  const found: string[] = []
  for (const path of trackedFiles(root)) {
    const text = readTracked(join(root, path))
    if (text === undefined || !covers(path, text)) continue
    for (const match of text.matchAll(directive)) {
      found.push(`${path}:${String(text.slice(0, match.index).split('\n').length)}`)
    }
  }

  const count = `${kind}: ${String(found.length)} directive${found.length === 1 ? '' : 's'}`
  if (found.length <= ceiling) {
    return { ok: true, message: `${count}, Ceiling ${String(ceiling)}` }
  }
  return {
    ok: false,
    message: [
      `${count}, above the Ceiling of ${String(ceiling)} (${ceilingFile}).`,
      ...found.map((location) => `  ${location}`),
      'Fix the cause instead of disabling the check.',
    ].join('\n'),
  }
}

function trackedFiles(root: string): string[] {
  return execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' })
    .split('\0')
    .filter((path) => path !== '' && !EXCLUDED.test(path))
}

/** The file's text, or undefined when it is deleted but not yet staged, or a symlinked directory. */
function readTracked(path: string): string | undefined {
  try {
    return readFileSync(path, 'utf8')
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'ENOENT' || code === 'EISDIR') return undefined
    throw error
  }
}

const self = fileURLToPath(import.meta.url)
if (process.argv[1] !== undefined && resolve(process.argv[1]) === self) {
  const kinds = process.argv.slice(2)
  const known = (kind: string): kind is RatchetKind => Object.hasOwn(KINDS, kind)
  if (kinds.length === 0 || !kinds.every(known)) {
    console.error(`usage: jiti scripts/count-ratchet.ts <${Object.keys(KINDS).join('|')}>...`)
    process.exit(2)
  }
  for (const kind of kinds) {
    const { ok, message } = recount(kind, join(self, '../..'))
    if (ok) {
      console.log(message)
    } else {
      console.error(message)
      process.exitCode = 1
    }
  }
}
