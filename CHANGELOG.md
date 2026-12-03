# Changelog

## 1.0.0 - 2026-12-03

- Hotel search that calls Supplier A and Supplier B in parallel through a Temporal workflow.
- Deduplication by hotel name, keeping the cheaper offer and the supplier it came from.
- Redis sorted sets, with price filters applied by `ZRANGEBYSCORE`.
- Cache of complete results, with the TTL controlled by `CACHE_TTL_SECONDS`.
- Health and readiness endpoints, structured logs, request ids, and validation.
- Docker Compose stack, tests, OpenAPI, and a Postman collection.
