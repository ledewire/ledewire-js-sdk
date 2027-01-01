import { execFileSync, spawnSync } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

let root: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'publish-tarballs-'))
  for (const dir of ['repo', 'release', 'stubs', 'registry']) mkdirSync(join(root, dir))
  git('init', '--quiet')
  git('config', 'user.name', 'test')
  git('config', 'user.email', 'test@example.com')
  git('commit', '--quiet', '--allow-empty', '-m', 'release')
  // Stands in for npm: `registry/<unscoped name>` holds the `npm view` answer, and
  // every publish is logged. Publishing a tarball named in REJECT fails.
  writeFileSync(
    join(root, 'stubs', 'npm'),
    `#!/bin/sh
case "$1" in
  view) cat "${root}/registry/\${2#@ledewire/}" ;;
  publish)
    case "$2" in *"\${REJECT:-none}"*) echo "npm error rejected" >&2; exit 1 ;; esac
    echo "$2" >> "${root}/published" ;;
esac
`,
  )
  chmodSync(join(root, 'stubs', 'npm'), 0o755)
})
afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

function git(...args: string[]): string {
  return execFileSync('git', args, { cwd: join(root, 'repo'), encoding: 'utf8' }).trim()
}

/** Packs a tarball the way the build job does, and sets what the registry already has. */
function packed(name: string, version: string, onRegistry: string | string[]): void {
  mkdirSync(join(root, 'package'), { recursive: true })
  writeFileSync(
    join(root, 'package', 'package.json'),
    JSON.stringify({ name: `@ledewire/${name}`, version }),
  )
  execFileSync('tar', ['-czf', `release/ledewire-${name}-${version}.tgz`, 'package'], { cwd: root })
  writeFileSync(join(root, 'registry', name), JSON.stringify(onRegistry))
}

function publish(env: Record<string, string> = {}): {
  status: number | null
  stdout: string
  stderr: string
} {
  return spawnSync('bash', [join(import.meta.dirname, 'publish-tarballs'), join(root, 'release')], {
    cwd: join(root, 'repo'),
    encoding: 'utf8',
    env: { ...process.env, PATH: `${join(root, 'stubs')}:${process.env['PATH'] ?? ''}`, ...env },
  })
}

function published(): string[] {
  const log = join(root, 'published')
  return existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : []
}

describe('publish-tarballs', () => {
  it('publishes a version npm lacks, tags it and announces the tag to changesets/action', () => {
    packed('node', '1.1.0', ['1.0.0'])

    const { status, stdout } = publish()

    expect(status).toBe(0)
    expect(published()).toEqual([join(root, 'release', 'ledewire-node-1.1.0.tgz')])
    expect(git('tag', '--list')).toBe('@ledewire/node@1.1.0')
    expect(stdout).toMatch(/^New tag: @ledewire\/node@1\.1\.0$/m)
  })

  // npm prints a bare string, not an array, for a package with one version.
  it.each([[['1.0.0', '1.1.0']], ['1.1.0']])(
    'leaves a version npm already has alone (npm view: %j)',
    (onRegistry) => {
      packed('node', '1.1.0', onRegistry)

      const { status, stdout } = publish()

      expect(status).toBe(0)
      expect(published()).toEqual([])
      expect(git('tag', '--list')).toBe('')
      expect(stdout).not.toContain('New tag:')
    },
  )

  it('publishes only the packages whose version is new', () => {
    packed('browser', '2.0.0', ['2.0.0'])
    packed('node', '1.1.0', ['1.0.0'])

    publish()

    expect(git('tag', '--list')).toBe('@ledewire/node@1.1.0')
  })

  it('fails without publishing when npm cannot say what it has', () => {
    packed('node', '1.1.0', [])
    rmSync(join(root, 'registry', 'node'))

    expect(publish().status).not.toBe(0)
    expect(published()).toEqual([])
  })

  it('fails on a rejected publish, still announcing the ones before it', () => {
    packed('browser', '2.1.0', ['2.0.0'])
    packed('node', '1.1.0', ['1.0.0'])

    const { status, stdout } = publish({ REJECT: 'ledewire-node' })

    expect(status).not.toBe(0)
    expect(stdout).toContain('New tag: @ledewire/browser@2.1.0')
    expect(stdout).not.toContain('New tag: @ledewire/node')
    expect(git('tag', '--list')).toBe('@ledewire/browser@2.1.0')
  })

  it('fails when the build job handed over no tarballs', () => {
    const result = publish()

    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('no tarballs')
  })
})
