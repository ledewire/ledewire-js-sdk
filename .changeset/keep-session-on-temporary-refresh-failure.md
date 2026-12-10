---
'@ledewire/node': minor
'@ledewire/browser': minor
---

A token refresh that fails temporarily no longer ends the session. Stored tokens are now cleared, with an `AuthError`, only when the API rejects the refresh token. After a rate limit, a server error or a network failure they are kept, the next request tries again, and the error reaches the caller as itself (for example a `RateLimitError` with `retryAfter`) instead of as an `AuthError`.
