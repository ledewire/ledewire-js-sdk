# The single entry point for every check: CI's Gate jobs, bin/ship and contributors all
# call these targets, so a check has one definition. Each only delegates to pnpm/turbo
# or a script. On a host without Node, run them in the container: bin/dexec make check

.DEFAULT_GOAL := check
# Targets share dist/ and api.gen.ts, so `make -j` must not run them side by side.
.NOTPARALLEL:
.PHONY: setup check fix format lint typecheck test audit build generated changeset

# --prefer-offline: the dev image already holds the dependencies.
setup:
	pnpm install --frozen-lockfile --prefer-offline

# Every Gate, plus the changeset check, which CI runs in its own workflow.
# `generated` is last because it rewrites docs/api.
check: changeset format lint typecheck test audit build generated

fix:
	pnpm format
	pnpm lint:fix

format:
	pnpm format:check

lint:
	pnpm exec jiti scripts/count-ratchet.ts eslint-disable shellcheck-disable
	pnpm lint

typecheck:
	pnpm typecheck

test:
	pnpm exec jiti scripts/count-ratchet.ts coverage-ignore
	pnpm test:scripts
	pnpm test:coverage

audit:
	pnpm audit --audit-level=high

build:
	pnpm build
	pnpm publint packages/node
	pnpm publint packages/browser

generated:
	scripts/check-generated

changeset:
	scripts/check-changeset
