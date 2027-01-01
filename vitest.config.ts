import { defineConfig } from 'vitest/config'

/**
 * Root Vitest config — discovered automatically when running `vitest` from the
 * repo root. Each package runs tests with its own environment:
 * - @ledewire/node → node environment
 * - @ledewire/browser → jsdom (simulates browser APIs)
 * - @ledewire/core → node environment
 * - scripts → the repo's CI scripts, which no package's `pnpm test` reaches;
 *   `make test` runs them with `pnpm test:scripts`
 */
export default defineConfig({
  test: {
    projects: [
      'packages/core',
      'packages/node',
      'packages/browser',
      'packages/x402-client',
      { test: { name: 'scripts', environment: 'node', include: ['scripts/**/*.test.ts'] } },
    ],
  },
})
