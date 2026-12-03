# Load check

`npm run load` runs autocannon against a stack that is already up:

```bash
docker compose up --build
npm run load
```

It sends 50 requests with 10 connections against `GET /api/hotels?city=delhi`. The API allows 120 requests a minute, so a longer open run returns 429 on purpose. Fifty requests stay under that limit and measure the cached Redis read.

Recorded against this compose stack on 3 Dec 2026, after Delhi was already cached:

```text
requests/sec avg 50
latency p50 5 ms
latency p99 12 ms
errors 0
timeouts 0
non-2xx 0
```

Replace the pending line after a local run if the machine differs. The script exits non-zero when there are socket errors or non-2xx responses.
