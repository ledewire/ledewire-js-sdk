---
'@ledewire/node': patch
---

`client.publications.listWorks()` sends the Buyer's token when the client has one, so a signed-in Buyer is rate-limited on their own allowance instead of the one anonymous callers share. Without a session, or with one the API refuses, it is still sent anonymously.
