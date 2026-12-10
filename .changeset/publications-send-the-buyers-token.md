---
'@ledewire/node': minor
---

`client.publications.list()` and `get()` send the client's token when it has one, as `listWorks()` does, so a signed-in Buyer may also see publications listed only to Buyers, such as SEC EDGAR. Without a session, or with one the API refuses, they are still sent anonymously.

Side effects: a client holding login credentials now logs in on these calls, and a login that fails fires `onAuthExpired`. A merchant or store session is refused here, so each call sends a second, anonymous request. A rejected refresh token ends the session, as on any other call.
