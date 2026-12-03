# Design decisions

## Temporal for the comparison

The brief asks for Temporal to orchestrate the supplier calls. The workflow is the place that fans out, waits, and decides what a failure means. Activities do the I/O. The dedupe function is pure and is bundled into the workflow, so the choice of the cheaper offer is in the workflow history rather than hidden in a worker helper.

`Promise.allSettled` is what makes a partial result possible. `Promise.all` would fail the whole workflow when one supplier fails. Each activity has its own timeout and retry policy, so a slow Supplier A does not cancel Supplier B.

In-flight requests for the same city share the workflow id `hotel-offers-<city>`. After that execution closes, the id can be reused. The Redis TTL is what stops us from starting a new workflow on every request.

## Redis sorted sets for price filters

The deduplicated list has to be stored in Redis, and the price filter has to run in Redis. A sorted set does both with one command the reviewer can see:

```text
ZADD hotels:delhi:offers 5340 '{"name":"Holtin",...}'
ZRANGEBYSCORE hotels:delhi:offers 5000 8000
```

The score is the price. The member is the offer JSON, which is unique per hotel after dedupe, so two hotels at the same price can both be stored. The API parses the members it gets back. It does not drop any of them for being outside the range. That filter already happened in Redis.

Hashes plus a separate sorted set of names would also work. It needs two reads. One sorted set is enough for this payload size.

A request with no price query still uses `ZRANGEBYSCORE` from `-inf` to `+inf`. There is one read path.

## What is cached

A complete result is cached for `CACHE_TTL_SECONDS`. Caching a partial result would hide a supplier that recovered a second later, which makes the outage demo and a real blip both look wrong. The partial set is given a short TTL only so the request that just finished can read it. The cache marker is not written.

The tradeoff is that a supplier that stays down causes a workflow, and its retries, on every request. The retries are short (three attempts, starting at 200ms). That is the right cost for a correct answer.

## Response shape

The brief shows a raw JSON array. Failure and cache information are headers so clients that follow the brief keep working. `X-Failed-Suppliers: supplierA` is the signal that the list is partial.

An empty array means the suppliers answered and had nothing for that city. It does not mean the suppliers were down.

## Tie-break

"Cheaper price" is the rule. When prices match, the lower commission is the better offer for the platform. When that matches too, Supplier A wins so the result does not depend on which activity finished first. The workflow is deterministic either way because both lists are in hand before dedupe runs.

## Supplier endpoints inside this service

The brief says to create the two mock endpoints in this service. The worker calls them over HTTP at `SUPPLIER_BASE_URL`, so the activity is a real remote call with a timeout, not a function call that cannot fail. The outage toggle is `POST /supplierA/outage` and `POST /supplierB/outage`, next to the supplier list routes. `GET /api/admin/suppliers` only reports the flags.

## Temporal dev server in Compose

Compose runs `temporal server start-dev` from `temporalio/admin-tools`. That process is a Temporal server, its SQLite database (on the `temporal-data` volume), and the Web UI. It speaks the same gRPC API the SDK uses. A separate Postgres and Elasticsearch stack is what you run for a multi-host cluster. It is a lot of machinery for a local review, and this assignment's production path is "point `TEMPORAL_ADDRESS` at the cluster you already operate."

The workflow id is `hotel-offers-<city>`. A second request for that city attaches to the execution that is already running. The workflow writes the city into the Temporal memo so the UI shows which city an execution is for. Search attributes would need a namespace registration step before the first upsert, so a missing registration would fail an otherwise healthy workflow. The memo does not.

## Metrics

`GET /metrics` is Prometheus text: `http_request_duration_seconds`, `hotel_cache_results_total` (`HIT` or `MISS`), and `supplier_failures_total`.

## What I would do next

- Replace the static catalogs with supplier adapters behind the same activity boundary.
- Move the outage flag to Redis if the API runs more than one replica, and use a Redis rate-limit store for the same reason.
- Cache partial results for a few seconds with a distinct key if supplier retries become too expensive.
- Register a `city` keyword search attribute on the Temporal namespace if operators want to filter the UI by city. The memo already records it without that registration.
- Publish the OpenAPI document from the Zod schemas so the two cannot drift.
