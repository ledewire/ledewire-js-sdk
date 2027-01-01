import { execFileSync, spawnSync } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const TAG = '@ledewire/browser@2.0.0'
const BUNDLE = { 'ledewire.min.js': 'bundle from npm', 'ledewire.min.js.map': 'map from npm' }

let root: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'attach-cdn-bundle-'))
  for (const dir of ['repo/packages/browser', 'stubs', 'uploaded', 'tmp']) {
    mkdirSync(join(root, dir), { recursive: true })
  }
  writeFileSync(
    join(root, 'repo', 'packages', 'browser', 'package.json'),
    JSON.stringify({ name: '@ledewire/browser', version: '2.0.0' }),
  )
  onNpm(BUNDLE)
  // Stands in for GitHub: `assets` lists the release's files, and no such file means no
  // release. Uploads are copied to `uploaded`.
  stub(
    'gh',
    `[ "$3" = "${TAG}" ] || exit 2
case "$1 $2" in
  "release view")
    [ -z "\${GH_ERROR:-}" ] || { echo "$GH_ERROR" >&2; exit 1; }
    [ -f "${root}/assets" ] || { echo "release not found" >&2; exit 1; }
    cat "${root}/assets" ;;
  "release upload") shift 3; for f; do case "$f" in --*) ;; *) cp "$f" "${root}/uploaded" ;; esac; done ;;
  *) exit 2 ;;
esac`,
  )
  // Stands in for the npm registry, which serves only this version's tarball.
  stub(
    'curl',
    `while [ $# -gt 0 ]; do
  case "$1" in
    --output) out="$2"; shift ;;
    https://registry.npmjs.org/@ledewire/browser/-/browser-2.0.0.tgz) found=1 ;;
  esac
  shift
done
[ -n "\${found:-}" ] && cp "${root}/npm.tgz" "$out"`,
  )
})
afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

function stub(name: string, body: string): void {
  writeFileSync(join(root, 'stubs', name), `#!/bin/sh\n${body}\n`)
  chmodSync(join(root, 'stubs', name), 0o755)
}

/** Sets the files in dist/ of the tarball that npm has. */
function onNpm(files: Record<string, string>): void {
  rmSync(join(root, 'package'), { recursive: true, force: true })
  mkdirSync(join(root, 'package', 'dist'), { recursive: true })
  for (const [name, text] of Object.entries(files)) {
    writeFileSync(join(root, 'package', 'dist', name), text)
  }
  execFileSync('tar', ['-czf', 'npm.tgz', 'package'], { cwd: root })
}

function releaseHas(...assets: string[]): void {
  writeFileSync(join(root, 'assets'), assets.map((name) => `${name}\n`).join(''))
}

function attach(env: Record<string, string> = {}): { status: number | null; stderr: string } {
  return spawnSync('bash', [join(import.meta.dirname, 'attach-cdn-bundle')], {
    cwd: join(root, 'repo'),
    encoding: 'utf8',
    env: {
      PATH: `${join(root, 'stubs')}:${process.env['PATH'] ?? ''}`,
      TMPDIR: join(root, 'tmp'),
      ...env,
    },
  })
}

function uploaded(): Record<string, string> {
  const dir = join(root, 'uploaded')
  return Object.fromEntries(
    readdirSync(dir).map((name) => [name, readFileSync(join(dir, name), 'utf8')]),
  )
}

describe('attach-cdn-bundle', () => {
  it("attaches both files from npm's tarball to a release that has neither", () => {
    releaseHas()

    expect(attach().status).toBe(0)
    expect(uploaded()).toEqual(BUNDLE)
  })

  it.each([
    ['ledewire.min.js', 'ledewire.min.js.map'],
    ['ledewire.min.js.map', 'ledewire.min.js'],
  ] as const)('attaches only the missing file when the release has %s', (present, missing) => {
    releaseHas(present)

    expect(attach().status).toBe(0)
    expect(uploaded()).toEqual({ [missing]: BUNDLE[missing] })
  })

  it('downloads and uploads nothing when the release has both', () => {
    releaseHas('ledewire.min.js', 'ledewire.min.js.map')
    rmSync(join(root, 'npm.tgz'))

    expect(attach().status).toBe(0)
    expect(uploaded()).toEqual({})
  })

  // The browser package failed to publish. Creating a release here would announce it anyway.
  it('leaves a version with no release alone', () => {
    expect(attach().status).toBe(0)
    expect(uploaded()).toEqual({})
    expect(existsSync(join(root, 'assets'))).toBe(false)
  })

  it('fails when GitHub cannot say what the release has', () => {
    const { status, stderr } = attach({ GH_ERROR: 'HTTP 503' })

    expect(status).not.toBe(0)
    expect(stderr).toContain('HTTP 503')
  })

  it('fails without uploading when npm does not serve the tarball', () => {
    releaseHas()
    rmSync(join(root, 'npm.tgz'))

    expect(attach().status).not.toBe(0)
    expect(uploaded()).toEqual({})
  })

  it.each([{ 'ledewire.min.js': 'only this' }, { ...BUNDLE, 'ledewire.min.js.map': '' }])(
    'fails without uploading when a bundle file is absent or empty: %j',
    (files) => {
      releaseHas()
      onNpm(files)

      expect(attach().status).not.toBe(0)
      expect(uploaded()).toEqual({})
    },
  )
})
