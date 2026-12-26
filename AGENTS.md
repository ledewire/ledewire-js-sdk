# LedeWire JS SDK — AI Agent Context

> Full architectural context is in [`.github/AGENTS.md`](.github/AGENTS.md).
> This root file provides a quick-reference summary for agents that scan the
> repo root.

## What this repo is

Monorepo for the official JavaScript/TypeScript SDK for the LedeWire API — a
content marketplace platform. The SDK has two consumer-facing packages:

| Package             | Purpose                                                                              |
| ------------------- | ------------------------------------------------------------------------------------ |
| `@ledewire/browser` | Buyer flows (auth, wallet, purchases, checkout) for browsers. CDN IIFE bundle + ESM. |
| `@ledewire/node`    | Full API surface — merchant (store) and buyer flows for Node.js server-side code.    |
| `packages/core`     | Shared internals (not published). HTTP client, TokenManager, error classes.          |

## Key conventions

- **TypeScript strict mode** — no `any`, no `@ts-ignore` without comment
- **All exported symbols must have JSDoc** — enforced by ESLint (`jsdoc/require-jsdoc`)
- **Tests**: Vitest + MSW. Run `pnpm test` (all packages) or `cd packages/<pkg> && pnpm test`
- **Coverage thresholds**: 90% lines/functions, 85% branches — enforced in CI
- **API source of truth**: `ledewire.yml` (OpenAPI 3.1) at the repo root — `api.gen.ts` is generated, never edited manually; CI checks it is up to date
- **Error classes**: all extend `LedewireError` from `packages/core/src/errors.ts`
- **Token refresh**: handled automatically by `TokenManager` — never call refresh manually
- **List endpoints return paginated envelopes**: `{ data, pagination }` — never plain arrays. Accept optional `PaginationParams { page?, per_page? }`
- **`MerchantLoginStore` (`.id`, `.name`) ≈ `ManageableStore` (`.id`, `.name`, `.store_key`, `.role`, `.is_author`, `.logo`)** — login helpers return the former (minimal); `listStores()` returns the latter (full store detail)
- **Testing utilities**: import `createMockClient` from `@ledewire/node/testing` (dedicated subpath — not bundled in production)
- **No `as unknown as` double-casts** — make functions generic instead; ESLint enforces this
- **No `public _foo` members** — use `private` for internal fields; ESLint enforces this
- **Guard `process.env` with `typeof process === 'undefined'`** — bare access throws on edge runtimes
- **Shared implementations → factory functions** — if two adapters differ only in one injected value, extract a factory (see `webStorageAdapter`)

## Where things are

```
packages/core/src/
  errors.ts        ← LedewireError hierarchy
  http-client.ts   ← fetch wrapper with auth injection, retry, error mapping
  token-manager.ts ← proactive + reactive JWT refresh with deduplication
  types.ts         ← shared types derived from ledewire.yml
  api.gen.ts       ← generated OpenAPI response types (do not edit)

packages/node/src/
  client.ts              ← createClient() / createAgentClient() factories
  resources/
    auth.ts              ← buyer auth
    merchant/{auth,users,content,sales,buyers,config}.ts
    wallet.ts / purchases.ts / content.ts / checkout.ts
    acquisitions.ts      ← bulk licensing: estimate, quote, authorize, corpus, signed manifest
    publications.ts      ← bulk-licensing catalog (public)
    x402.ts               ← x402 Bazaar resource discovery (public)
    user/{api-keys,spend-cap,mcp-keys,payment-keys}.ts
    company/{index,membership,invitations,members,machine-users,wallet,reports}.ts
                         ← Company wallets (byte-identical copy in browser)

packages/browser/src/
  client.ts              ← init() factory + BrowserClient
  local-storage-adapter.ts
  session-storage-adapter.ts
  web-storage-adapter.ts ← shared impl (not exported publicly)
  resources/{auth,wallet,purchases,content,checkout}.ts
  resources/user/{api-keys,spend-cap,mcp-keys,payment-keys}.ts
  resources/company/{index,membership,invitations,members,machine-users,wallet,reports}.ts

packages/x402-client/src/
  index.ts               ← createLedewireFetch() — x402 402-challenge fetch wrapper
  payment-client.ts      ← LedewirePaymentClient — signs a Payment authorization per payment
  signing.ts             ← Ed25519 (WebCrypto) + canonical authorization bytes
  payment-keys.ts        ← registerPaymentKey() / createPaymentKeyRegistration()
  adapters/{fetch,axios}.ts
```

See `.github/AGENTS.md` for the full client namespace map, critical patterns,
and test conventions.

## Agent skills

### Issue tracker

Issues live in GitHub Issues for `ledewire/ledewire-js-sdk`, via `gh`. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default triage labels (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one root `GLOSSARY.md` and `docs/adr/`, created on first use. See `docs/agents/domain.md`.

<!-- BEGIN AGENT KANBAN — DO NOT EDIT THIS SECTION -->

## Agent Kanban

Read `.agentkanban/INSTRUCTION.md` for task workflow rules.
Read `.agentkanban/memory.md` for project context.

If a task file (`.agentkanban/tasks/**/*.md`) was referenced earlier in this conversation, re-read it before responding.

<!-- END AGENT KANBAN -->
