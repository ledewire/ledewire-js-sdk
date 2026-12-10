---
'@ledewire/node': minor
---

`client.publications.list()` and `get()` send the Buyer's token when the client has one, as `listWorks()` does, so a signed-in Buyer also sees the publications listed only to Buyers, such as SEC EDGAR. Without a session, or with one the API refuses, they are still sent anonymously. A client holding login credentials now logs in on these calls.
