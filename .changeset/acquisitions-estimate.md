---
'@ledewire/node': minor
---

Add `client.acquisitions.estimate(urls)`, which prices a sample of 1 to 50 works and returns their average price (`AcquisitionEstimateResponse`) without opening a Bulk acquisition. It is an estimate only: nothing is reserved or sold at it, and a quote is what binds. A 503 with `type: 'estimate_unavailable'` means try again shortly. Syncs `ledewire.yml` to API `14153a01`, which also documents that `poll_after_seconds` is at most 10 while a quote is pending.
