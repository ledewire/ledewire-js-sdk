import { describe, expect, it } from 'vitest'
import { sweepReport } from './deps-sweep-report'

type NpmPackages = Record<string, { version?: string; name?: string; link?: boolean }>

/** A package-lock.json (lockfileVersion 3) whose root depends on `direct`. */
function npmLock(direct: Record<string, string>, packages: NpmPackages): string {
  return JSON.stringify({
    name: 'site',
    lockfileVersion: 3,
    packages: {
      '': { name: 'site', dependencies: direct },
      ...packages,
    },
  })
}

describe('sweepReport on package-lock.json', () => {
  it('lists a direct dependency whose version moved, and nothing that stayed put', () => {
    const before = npmLock(
      { next: '^16.4.6', react: '^19.3.1' },
      { 'node_modules/next': { version: '16.4.6' }, 'node_modules/react': { version: '19.3.1' } },
    )
    const after = npmLock(
      { next: '^16.4.6', react: '^19.3.1' },
      { 'node_modules/next': { version: '16.4.8' }, 'node_modules/react': { version: '19.3.1' } },
    )

    const report = sweepReport(before, after)

    expect(report).toContain('| next | 16.4.6 | 16.4.8 |')
    expect(report).not.toContain('react')
  })

  it('marks a package only after the sweep with — and one only before it as removed', () => {
    const before = npmLock({ old: '^1.0.0' }, { 'node_modules/old': { version: '1.0.0' } })
    const after = npmLock({ fresh: '^2.0.0' }, { 'node_modules/fresh': { version: '2.0.0' } })

    const report = sweepReport(before, after)

    expect(report).toContain('| fresh | — | 2.0.0 |')
    expect(report).toContain('| old | 1.0.0 | removed |')
  })

  it('puts transitive changes in a <details> block, outside the direct table', () => {
    const before = npmLock(
      { next: '^16.4.6' },
      {
        'node_modules/next': { version: '16.4.6' },
        'node_modules/postcss': { version: '8.5.33' },
      },
    )
    const after = npmLock(
      { next: '^16.4.6' },
      {
        'node_modules/next': { version: '16.4.8' },
        'node_modules/postcss': { version: '8.5.34' },
      },
    )

    const report = sweepReport(before, after)
    const [direct, transitive] = report.split('<details>')

    expect(direct).toContain('| next | 16.4.6 | 16.4.8 |')
    expect(direct).not.toContain('postcss')
    expect(transitive).toContain('<summary>1 transitive package changed</summary>')
    expect(transitive).toContain('| postcss | 8.5.33 | 8.5.34 |')
    expect(transitive).toContain('</details>')
  })

  it('collects every nested copy of a package, and names an aliased one by its real name', () => {
    const before = npmLock(
      {},
      {
        'node_modules/semver': { version: '7.7.1' },
        'node_modules/a/node_modules/semver': { version: '6.3.0' },
        'node_modules/string-width-cjs': { name: 'string-width', version: '4.2.3' },
      },
    )
    const after = npmLock(
      {},
      {
        'node_modules/semver': { version: '7.7.2' },
        'node_modules/a/node_modules/semver': { version: '6.3.1' },
        'node_modules/string-width-cjs': { name: 'string-width', version: '4.2.3' },
      },
    )

    expect(sweepReport(before, after)).toContain('| semver | 6.3.0, 7.7.1 | 6.3.1, 7.7.2 |')
  })

  it('names a direct alias by the package it installs, and lists it only once', () => {
    const lock = (v: string) =>
      npmLock(
        { 'string-width-cjs': 'npm:string-width@^4' },
        { 'node_modules/string-width-cjs': { name: 'string-width', version: v } },
      )

    const report = sweepReport(lock('4.2.3'), lock('4.2.4'))

    expect(report).toContain('| string-width | 4.2.3 | 4.2.4 |')
    expect(report).not.toContain('<details>')
  })

  it('reports a nested copy of a direct dependency as transitive when only it moved', () => {
    const lock = (nested: string) =>
      npmLock(
        { semver: '^7.7.1' },
        {
          'node_modules/semver': { version: '7.7.1' },
          'node_modules/a/node_modules/semver': { version: nested },
        },
      )

    const [direct, transitive] = sweepReport(lock('6.3.0'), lock('6.3.1')).split('<details>')

    expect(direct).toContain('No direct dependency changed.')
    expect(transitive).toContain('| semver | 6.3.0 | 6.3.1 |')
  })

  it('says so when no direct dependency moved, and leaves out an empty <details>', () => {
    const lock = npmLock({ next: '^16.4.6' }, { 'node_modules/next': { version: '16.4.6' } })

    const report = sweepReport(lock, lock)

    expect(report).toContain('No direct dependency changed.')
    expect(report).not.toContain('<details>')
  })

  it('reads devDependencies and optionalDependencies as direct too', () => {
    const lock = (v: string) =>
      JSON.stringify({
        lockfileVersion: 3,
        packages: {
          '': { devDependencies: { vitest: '^5.1.2' }, optionalDependencies: { fsevents: '^2' } },
          'node_modules/vitest': { version: v },
          'node_modules/fsevents': { version: v },
        },
      })

    const [direct] = sweepReport(lock('5.1.2'), lock('5.1.3')).split('<details>')

    expect(direct).toContain('| vitest | 5.1.2 | 5.1.3 |')
    expect(direct).toContain('| fsevents | 5.1.2 | 5.1.3 |')
  })
})

/** A pnpm-lock.yaml (lockfileVersion 9.0), laid out as pnpm and Prettier write it. */
function pnpmLock(importers: string, packages: string[]): string {
  return [
    "lockfileVersion: '9.0'",
    '',
    'settings:',
    '  autoInstallPeers: true',
    '',
    'importers:',
    importers,
    '',
    'packages:',
    ...packages.flatMap((key) => [
      `  ${key}:`,
      '    resolution:',
      '      {',
      '        integrity: sha512-abc==,',
      '      }',
      '',
    ]),
    'snapshots:',
    '',
    "  'vitest@5.1.2(@types/node@20.0.0)':",
    '    dependencies:',
    '      tinyexec: 1.0.0',
    '',
  ].join('\n')
}

describe('sweepReport on pnpm-lock.yaml', () => {
  const importers = (vitest: string, tsup: string) =>
    [
      '  .:',
      '    devDependencies:',
      "      '@changesets/cli':",
      '        specifier: ^2.30.0',
      '        version: 2.31.1(@types/node@20.19.43)',
      '  packages/node:',
      '    devDependencies:',
      "      '@ledewire/core':",
      '        specifier: workspace:*',
      '        version: link:../core',
      '      tsup:',
      '        specifier: ^8.5.1',
      `        version: ${tsup}`,
      '      vitest:',
      '        specifier: ^4.1.12',
      `        version: ${vitest}(@types/node@20.19.43)(jsdom@26.1.0)`,
    ].join('\n')

  it('reads direct dependencies from every importer, without peer suffixes or workspace links', () => {
    const before = pnpmLock(importers('4.1.12', '8.5.1'), [
      "'@changesets/cli@2.31.1'",
      'tsup@8.5.1',
      'vitest@4.1.12',
    ])
    const after = pnpmLock(importers('4.1.13', '8.5.1'), [
      "'@changesets/cli@2.31.1'",
      'tsup@8.5.1',
      'vitest@4.1.13',
    ])

    const report = sweepReport(before, after)

    expect(report).toContain('| vitest | 4.1.12 | 4.1.13 |')
    expect(report).not.toContain('tsup')
    expect(report).not.toContain('@changesets/cli')
    expect(report).not.toContain('@ledewire/core')
  })

  it('reads transitive packages from the packages section, scoped names included', () => {
    const before = pnpmLock(importers('4.1.12', '8.5.1'), [
      'vitest@4.1.12',
      'tsup@8.5.1',
      "'@rollup/rollup-linux-x64-gnu@4.64.12'",
      'esbuild@0.28.1',
    ])
    const after = pnpmLock(importers('4.1.12', '8.5.1'), [
      'vitest@4.1.12',
      'tsup@8.5.1',
      "'@rollup/rollup-linux-x64-gnu@4.65.0'",
      'esbuild@0.28.1',
    ])

    const [direct, transitive] = sweepReport(before, after).split('<details>')

    expect(direct).toContain('No direct dependency changed.')
    expect(transitive).toContain('| @rollup/rollup-linux-x64-gnu | 4.64.12 | 4.65.0 |')
    expect(transitive).not.toContain('esbuild')
  })

  /** One importer with a single devDependency, `version` exactly as the lockfile writes it. */
  const importer = (dep: string, version: string) =>
    [
      '  .:',
      '    devDependencies:',
      `      ${dep}:`,
      '        specifier: ^1.0.0',
      `        version: ${version}`,
    ].join('\n')

  it('marks a package only after the sweep with — and one only before it as removed', () => {
    const before = pnpmLock(importer('old', '1.0.0'), ['old@1.0.0', 'gone@3.0.0'])
    const after = pnpmLock(importer('fresh', '2.0.0'), ['fresh@2.0.0', 'new@4.0.0'])

    const [direct, transitive] = sweepReport(before, after).split('<details>')

    expect(direct).toContain('| fresh | — | 2.0.0 |')
    expect(direct).toContain('| old | 1.0.0 | removed |')
    expect(transitive).toContain('| new | — | 4.0.0 |')
    expect(transitive).toContain('| gone | 3.0.0 | removed |')
  })

  it('names a direct alias by the package it installs, and lists it only once', () => {
    const lock = (v: string) =>
      pnpmLock(importer('string-width-cjs', `string-width@${v}`), [`string-width@${v}`])

    const report = sweepReport(lock('4.2.3'), lock('4.2.4'))

    expect(report).toContain('| string-width | 4.2.3 | 4.2.4 |')
    expect(report).not.toContain('string-width-cjs')
    expect(report).not.toContain('<details>')
  })

  it('reads an alias of a scoped package, quoted and with a peer suffix', () => {
    const lock = (v: string) =>
      pnpmLock(importer('core', `'@babel/core@${v}(supports-color@8.1.1)'`), [`'@babel/core@${v}'`])

    const report = sweepReport(lock('7.29.0'), lock('7.29.1'))

    expect(report).toContain('| @babel/core | 7.29.0 | 7.29.1 |')
    expect(report).not.toContain('<details>')
  })

  it('does not call a version added or removed when it only stopped or started being direct', () => {
    const older = pnpmLock(importer('semver', '6.3.1'), ['semver@6.3.1', 'semver@7.7.2'])
    const newer = pnpmLock(importer('semver', '7.7.2'), ['semver@6.3.1', 'semver@7.7.2'])

    expect(sweepReport(older, newer)).toContain('| semver | 6.3.1 | 7.7.2 |')
    expect(sweepReport(older, newer)).not.toContain('<details>')
    expect(sweepReport(newer, older)).not.toContain('<details>')
  })

  it('shows both versions when a transitive copy moves to or from a direct one', () => {
    const lock = (direct: string, transitive: string) =>
      pnpmLock(importer('semver', direct), [`semver@${direct}`, `semver@${transitive}`])

    const onto = sweepReport(lock('2.0.0', '1.0.0'), lock('3.0.0', '2.0.0'))
    const off = sweepReport(lock('1.0.0', '2.0.0'), lock('2.0.0', '3.0.0'))

    expect(onto.split('<details>')[1]).toContain('| semver | 1.0.0 | 2.0.0 |')
    expect(off.split('<details>')[1]).toContain('| semver | 2.0.0 | 3.0.0 |')
  })

  it('leaves out a transitive copy that is only a direct version left behind', () => {
    const before = pnpmLock(importer('semver', '1.0.0'), ['semver@1.0.0', 'semver@5.0.0'])
    const after = pnpmLock(importer('semver', '2.0.0'), [
      'semver@1.0.0',
      'semver@2.0.0',
      'semver@5.0.0',
    ])

    expect(sweepReport(before, after)).toContain('| semver | 1.0.0 | 2.0.0 |')
    expect(sweepReport(before, after)).not.toContain('<details>')
    expect(sweepReport(after, before)).not.toContain('<details>')
  })

  it.each([
    ['git', 'pkg@git+ssh://git@example.com/o/pkg.git#', 'pkg'],
    ['tarball', "'@s/pkg@https://example.com/pkg.tgz?v=", '@s/pkg'],
  ])('names an alias of a %s dependency by the package it installs', (_kind, spec, name) => {
    const quote = spec.startsWith("'") ? "'" : ''
    const lock = (rev: string) =>
      pnpmLock(importer('x', `${spec}${rev}${quote}`), [`${spec}${rev}${quote}`])

    const report = sweepReport(lock('aaa'), lock('bbb'))

    expect(report).toContain(`| ${name} | `)
    expect(report).not.toContain('| x |')
    expect(report).not.toContain('<details>')
  })

  it('does not take the user in an unaliased git URL for an alias', () => {
    const lock = (rev: string) =>
      pnpmLock(importer('pkg', `git+ssh://git@example.com/o/pkg.git#${rev}`), [])

    expect(sweepReport(lock('aaa'), lock('bbb'))).toContain(
      '| pkg | git+ssh://git@example.com/o/pkg.git#aaa | git+ssh://git@example.com/o/pkg.git#bbb |',
    )
  })
})
