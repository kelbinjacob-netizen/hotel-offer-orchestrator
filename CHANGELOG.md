# Changelog

## 1.1.0 - 2026-12-03

- Supplier outages are only `POST /supplierA/outage` and `POST /supplierB/outage`.
- Temporal workflow tests for a full result, a partial result, and both suppliers failing.
- Prometheus metrics at `GET /metrics`.
- Workflow memo records the city. Concurrent requests for one city share `hotel-offers-<city>`.
- `npm run load` sends 50 cached hotel requests and reports latency.

## 1.0.0 - 2026-12-03

- Hotel search that calls Supplier A and Supplier B in parallel through a Temporal workflow.
- Deduplication by hotel name, keeping the cheaper offer and the supplier it came from.
- Redis sorted sets, with price filters applied by `ZRANGEBYSCORE`.
- Cache of complete results, with the TTL controlled by `CACHE_TTL_SECONDS`.
- Health and readiness endpoints, structured logs, request ids, and validation.
- Docker Compose stack, tests, OpenAPI, and a Postman collection.
