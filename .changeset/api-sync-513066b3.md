---
'@ledewire/node': minor
'@ledewire/browser': minor
---

Sync with LedeWire API `513066b3`.

- **Breaking:** `invitation_token` is removed from `MerchantInviteResponse`. `merchant.users.invite()` no longer returns it: the invitee gets it only by email.
- **Breaking:** `accessToken` is removed from the MCP `get_content` receipt (`_meta["x402/payment-response"]` on the generated `McpFullContent` schema). The HTTP x402 `PAYMENT-RESPONSE` still carries it.
- `McpApiKey` and `McpApiKeyCreateResponse` carry `store_name`.
- **Breaking:** search results and purchases always carry `earnings_call`, which describes an earnings-call transcript and is `null` for every other work, so a hand-written mock of either needs it. `content.search()` takes `fiscal_year` and `fiscal_quarter`, and `ticker` now also returns the company's transcripts, so check `filing` for `null` where you filter by `ticker` alone.
- **Breaking:** `page_kind` can also be `discussion` or `data`, which an exhaustive `switch` has to handle.
- **Behaviour change:** a Store's work is now delivered under a `single-use` licence, so `license` on a new Store purchase is no longer `null`. Don't read `null` as "a Store's work".
