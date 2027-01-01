# Contributing to the LedeWire JS SDK

## Prerequisites

- **Node.js 20+** — use `nvm use` (`.nvmrc` is present)
- **pnpm 9+** — `npm install -g pnpm@9`

> **Tip:** This repo ships a devcontainer. Open it in VS Code or GitHub Codespaces
> for a fully configured environment with no local setup needed.

## Getting Started

```bash
git clone https://github.com/ledewire/ledewire-js-sdk.git
cd ledewire-js-sdk
pnpm install
pnpm build
pnpm test
```

## Development Workflow

1. `git checkout -b feat/your-feature`
2. Make changes in `packages/core/`, `packages/node/`, or `packages/browser/`
3. Add or update tests (90% coverage minimum)
4. `pnpm changeset` — describe your change (patch/minor/major)
5. Commit the generated changeset file alongside your code changes
6. `make check` — runs every check CI runs, plus the changeset check; all must pass
7. Open a PR against `main`

## Changesets

Every PR changing a published package (`@ledewire/browser` or `@ledewire/node`)
**must** include a changeset. Run `pnpm changeset` and commit the output.

Changes to `packages/core` automatically trigger a patch version bump on
both published packages via the internal workspace dependency.

## Code Style

| Rule                     | Enforcement               |
| ------------------------ | ------------------------- |
| TypeScript strict mode   | CI type-check             |
| No `any` without comment | ESLint                    |
| JSDoc on all exports     | ESLint                    |
| Prettier formatting      | CI format check           |
| 90% line coverage        | Vitest coverage threshold |

Run `make fix` to apply Prettier and ESLint fixes. The pre-commit hook does the same for staged files.

## Dependency update sweep

`.github/workflows/deps-update-sweep.yml` runs every Monday at 9 AM UTC, and on demand from **Actions → Deps Update Sweep → Run workflow**. It is ported from `ledewire/api`'s gem update sweep. `demo-buyer-site` and `demo-producer-site` run the npm version of it.

| Behaviour              | Detail                                                                                                                                                                                                           |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Scope**              | `pnpm update -r --no-save --lockfile-only` against `main`: newer versions within the ranges already in each `package.json`. No `package.json` is changed, so a major upgrade stays a manual issue                |
| **Lockfile unchanged** | The run succeeds and opens nothing                                                                                                                                                                               |
| **Lockfile changed**   | Commits `pnpm-lock.yaml` and a patch changeset (`.changeset/deps-update-sweep.md`) for `@ledewire/node`, `@ledewire/browser` and `@ledewire/x402-client`, and opens a PR against `main`                          |
| **Branch**             | `automated/deps-update-sweep`, reset from `main` and force-pushed each run, so at most one sweep PR is open and its diff is always current                                                                       |
| **PR body**            | A table of each direct dependency's old → new version across the workspace, the transitive changes in a collapsed section, and `pnpm audit` output, so a reviewer can tell a security fix from routine freshness |
| **Merging**            | Never automatic. Once merged, the changeset joins the "Version Packages" PR like any other                                                                                                                       |

Every dependency is a devDependency, but a build-tooling bump (tsup, vite) can change what ships in `dist`, which is why each sweep carries a patch changeset. Its fixed file name means a sweep merged while an earlier one is still unreleased adds no second changelog entry.

The PR body is built by `scripts/deps-sweep-report.ts`, tested in `scripts/deps-sweep-report.test.ts` (`pnpm test:scripts`, which `make test` and CI run). The same script serves the two demo sites, which read `package-lock.json` instead. The workflow itself can't be exercised from a pull request — `schedule` and `workflow_dispatch` only fire from the default branch — so the script is the part that is verifiable before merge.

`--lockfile-only` means the sweep never installs what it updates: no newly published package's install script runs on the runner. The one install it does is of `main`'s own reviewed lockfile, with `--ignore-scripts`, so Prettier can format the new lockfile as the root `postinstall` would. The write credential is minted only after all of that, and the checkout persists no credentials. Keep that ordering if you edit the workflow.

Dependabot still opens grouped **GitHub Actions** updates against `main` (`.github/dependabot.yml`). Dependabot _alerts_ are a repository setting and are unaffected by that file.

### One-time setup (human-only)

The sweep pushes and opens its PR as the org's `ledewire-gem-sweep` GitHub App, not `GITHUB_TOKEN`. That isn't optional: a PR opened with `GITHUB_TOKEN` triggers no `pull_request` runs, and with nothing auto-merging, CI is the whole review signal. Until both steps are done, the workflow is present but cannot run.

1. **Install the App on this repo.** GitHub → **ledewire** org settings → **GitHub Apps** → `ledewire-gem-sweep` → **Configure** → **Repository access** → add `ledewire-js-sdk`. Its permissions (Contents and Pull requests, read and write) are already right.
2. **Give this repo the org secrets.** Org settings → **Secrets and variables → Actions**: `DEPS_SWEEP_APP_ID` (the App's ID) and `DEPS_SWEEP_APP_PRIVATE_KEY` (the full `.pem`, `BEGIN`/`END` lines included), each with repository access including `ledewire-js-sdk`. They are shared with `demo-buyer-site` and `demo-producer-site`; create them once.
3. **Verify:** run the workflow by hand. With dependencies current it opens nothing. Otherwise it opens a PR against `main` that carries the **ci** and **Require changeset** checks. If they are missing, the App token isn't being used — recheck step 2.

## Releases

Releases are fully automated via [Changesets](https://github.com/changesets/changesets).

### Repository secret required

The Release workflow needs a `CHANGESETS_TOKEN` secret — a GitHub PAT with `repo`
scope — to create and update the "Version Packages" PR. Add it under
**Settings → Secrets and variables → Actions** before the first release.

### How it works

```
Your PR (with .changeset/ file)
        │
        ▼ merge to main
Release workflow opens (or updates) "Version Packages" PR
        │
        ▼ merge that PR
Release workflow publishes to npm + GitHub Release + API docs
```

> The **"Version Packages" PR is cumulative** — it stays open and gets updated
> each time a new changeset lands on `main`. Merge it whenever you're ready to
> cut a release; there's no need to release after every single PR.

### Step-by-step

1. **During your PR** — run `pnpm changeset` and commit the generated file in `.changeset/`
   - Select which packages changed: `@ledewire/browser` and/or `@ledewire/node`
   - Select bump type: `patch` (bug fix) · `minor` (new feature, or a breaking change while the
     packages are pre-1.0) · `major` (a breaking change after 1.0; on a 0.x package it would
     publish 1.0.0)
   - Write a one-line summary — this becomes the CHANGELOG entry
   - Changes to `packages/core` should surface as a bump on the consuming packages

2. **After merging to `main`** — the Release workflow automatically opens (or updates)
   the **"Version Packages"** PR that bumps `package.json` versions and updates `CHANGELOG.md`.
   This PR accumulates all pending changesets — it is updated in-place as more PRs land.

3. **To release** — review and merge the "Version Packages" PR. The Release workflow
   then publishes to npm, attaches the CDN bundle to the GitHub Release, and deploys the API docs.
   The npm publish only happens at this step — merging your feature PR alone does not publish.
   If a release stops after the npm publish, re-run the workflow. That creates whatever tag,
   GitHub release or CDN bundle is missing. So does any later push to `main`, unless changesets
   are pending, because nothing publishes until they are released.

### Editing the Release workflow

The jobs that install dependencies, `build` and `docs`, can only read the repo and hold no secrets.
They pass artifacts to the jobs that write or publish, which install nothing and treat those
artifacts as untrusted. Keep that split if you edit the workflow: a compromised dependency
shouldn't be able to reach a token. Don't rename `release.yml` either, because npm trusts that
file name to publish.

> **No changeset needed** for PRs that only touch docs, CI config, or tests.
> Add the `skip-changeset` label to the PR — the changeset check will be bypassed.

You never need to run `npm publish` manually.
