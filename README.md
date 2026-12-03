# Hotel Offer Orchestrator

Aggregate hotel offers from two mock suppliers, keep the cheaper offer for each hotel, and filter that list by price.

Supplier calls run in parallel as [Temporal](https://temporal.io/) activities. The deduplicated list is stored in a Redis sorted set, and price filters are applied with `ZRANGEBYSCORE`.

## How it maps to the brief

| Brief                                               | Where                                                                                                                    |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `GET /api/hotels?city=delhi`                        | Returns a JSON array. Overlaps keep the cheaper price and that supplier.                                                 |
| Parallel Supplier A and Supplier B                  | `hotelOffersWorkflow` starts both activities with `Promise.allSettled`.                                                  |
| Keep a hotel only one supplier returned             | `src/domain/dedupe.ts`                                                                                                   |
| Save the list in Redis and filter there             | Sorted set `hotels:<city>:offers`. `ZRANGEBYSCORE` applies `minPrice` and `maxPrice`. Results come back sorted by price. |
| `GET /supplierA/hotels` and `GET /supplierB/hotels` | Static catalogs. Supplier A Holtin is `a1`, 6000, commission 10.                                                         |
| Response fields                                     | `name`, `price`, `supplier` (`Supplier A` or `Supplier B`), `commissionPct`                                              |
| Docker                                              | `docker compose up --build`                                                                                              |
| Postman                                             | Delhi overlaps, `paris` (no hotels), `POST /supplierA/outage`                                                            |
| `/health`                                           | Reports Supplier A, Supplier B, Redis, and Temporal                                                                      |
| Logging and errors in the workflow                  | Temporal logs, activity retries, partial results, 503 when both suppliers fail                                           |

## Run

```bash
docker compose up --build
```

The first start takes about a minute while the images build and Temporal starts. Then:

```bash
curl "http://localhost:4317/api/hotels?city=delhi"
curl "http://localhost:4317/api/hotels?city=delhi&minPrice=5000&maxPrice=8000"
curl "http://localhost:4317/health"
```

| Service     | URL                                |
| ----------- | ---------------------------------- |
| API         | http://localhost:4317              |
| Swagger UI  | http://localhost:4317/docs         |
| OpenAPI     | http://localhost:4317/openapi.json |
| Temporal UI | http://localhost:8233              |
| Redis       | localhost:6379                     |

Stop the stack with `docker compose down`. `make down` also removes the named volumes.

Check a running stack with `npm run smoke` (or `make smoke`).

## Checks worth sending

```bash
curl "http://localhost:4317/api/hotels?city=Delhi"
curl -i "http://localhost:4317/api/hotels"
curl -i "http://localhost:4317/api/hotels?city=delhi&minPrice=20&maxPrice=1"
curl -s -X POST "http://localhost:4317/supplierA/outage" \
  -H 'content-type: application/json' -d '{"down":true}'
curl -D - "http://localhost:4317/api/hotels?city=mumbai"
curl -s -X POST "http://localhost:4317/supplierA/outage" \
  -H 'content-type: application/json' -d '{"down":false}'
```

`Delhi` and `delhi` are the same city. A missing city, or `minPrice` above `maxPrice`, is `400`. `POST /supplierA/outage` (and `/supplierB/outage`) is how the Postman collection takes one supplier down. The Mumbai request then returns Supplier B only, with `X-Failed-Suppliers: supplierA`. Set `down` back to `false` afterwards. `GET /metrics` exposes Prometheus counters for latency, cache hits, and supplier failures.

## Deployment

Local deployment is `docker compose up --build`. That starts Redis, the Temporal dev server (port 7233, UI on 8233), the worker, and the API on port 4317.

The image is the deployable artifact. Run it twice:

| Process | Command                        | Probe                                                                                |
| ------- | ------------------------------ | ------------------------------------------------------------------------------------ |
| API     | `node dist/server.js`          | `GET /ready` to receive traffic, `GET /health` for suppliers plus Redis and Temporal |
| Worker  | `node dist/temporal/worker.js` | `GET http://127.0.0.1:4318/health`                                                   |

Set `REDIS_URL`, `TEMPORAL_ADDRESS`, and `SUPPLIER_BASE_URL` (the API's base URL, so the worker can call `/supplierA/hotels` and `/supplierB/hotels`). The full list is in `.env.example`.

On a container host (ECS, Cloud Run, Kubernetes, or a VM), run Redis and a Temporal frontend the worker can reach, then those two containers. Use `/ready` as the API readiness probe and `/health` as liveness. Do not run `temporal server start-dev` in production. Point `TEMPORAL_ADDRESS` at Temporal Cloud or your own cluster. The dev server in this compose file is only for running the assignment locally.

## What the Delhi request returns

`GET /api/hotels?city=delhi` returns a JSON array. Overlapping hotels keep the cheaper price and the supplier that offered it:

```json
[
  { "name": "Holtin", "price": 5340, "supplier": "Supplier B", "commissionPct": 20 },
  { "name": "Radison", "price": 5900, "supplier": "Supplier A", "commissionPct": 13 }
]
```

The full Delhi list also includes Hyatt Regency, ITC Maurya, Taj Palace, Leela Palace, and The Oberoi. `minPrice=5000&maxPrice=8000` keeps Holtin, Radison, and Hyatt Regency. Bounds are inclusive.

A city with no inventory, such as `paris`, returns `200` and `[]`.

## Architecture

```mermaid
flowchart LR
  Client --> API
  API -->|cache miss| Temporal
  API -->|ZRANGEBYSCORE| Redis
  Temporal --> Worker
  Worker -->|parallel activities| SupplierA
  Worker -->|parallel activities| SupplierB
  Worker -->|ZADD + metadata| Redis
  SupplierA --> API
  SupplierB --> API
```

On a cache hit the API does not start a workflow. It only asks Redis for the price range. On a miss, one workflow calls both suppliers at the same time, deduplicates by hotel name, and writes the winners into Redis. The API then reads that sorted set, including when the client did not send a price filter (`-inf` to `+inf`).

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/DESIGN_DECISIONS.md](docs/DESIGN_DECISIONS.md), and [docs/API.md](docs/API.md).

## Local development

Requires Node.js 22 (`nvm use`).

```bash
cp .env.example .env
npm ci
npm test
npm run lint
npm run typecheck
npm run build
```

`npm run dev` starts the API and `npm run dev:worker` starts the worker. Both expect Redis and Temporal from `docker compose up redis temporal`.

## Tests

```bash
npm test
npm run test:coverage
```

Vitest writes `coverage/lcov.info` for SonarQube (`sonar-project.properties`). The workflow file runs inside Temporal's isolate, which V8 coverage cannot instrument. `tests/workflow/hotel-offers.workflow.test.ts` runs that file on a time-skipping Temporal test server. The dedupe and merge decisions are pure functions and are covered directly.

`npm run load` sends 50 cached hotel requests with autocannon, under the 120/minute limit. Numbers from the last run are in [docs/LOAD.md](docs/LOAD.md).

## Project layout

```text
src/
  app.ts server.ts              HTTP composition and process entry
  config/                       Validated environment
  domain/                       Pure dedupe and merge
  schemas/                      Zod request and payload schemas
  services/                     Catalog, orchestration, Redis store, health
  clients/                      Redis, supplier HTTP, Temporal client
  temporal/workflows/           hotelOffersWorkflow
  temporal/activities/          Supplier fetch and Redis save
  temporal/worker.ts            Worker process
  controllers/ routes/ middlewares/
  docs/openapi.ts               OpenAPI document served at /docs
tests/                          Unit and supertest coverage
postman/                        Postman collection
docs/                           Architecture, decisions, API
```

## Assumptions

The brief leaves a few choices open. These are the ones this project makes:

1. **Response body.** A successful `GET /api/hotels` is the JSON array from the brief. Cache status, the workflow id, and a failed supplier are response headers: `X-Cache`, `X-Workflow-Id`, and `X-Failed-Suppliers`. That keeps the documented body stable.
2. **Names.** Hotels match case-insensitively after trimming. The winning offer keeps its original name.
3. **Equal prices.** The lower `commissionPct` wins. If that is also equal, Supplier A wins.
4. **Price filters.** `minPrice` and `maxPrice` are optional and independent. A missing bound is open. Both bounds are inclusive, which is how `ZRANGEBYSCORE` works. Filtering always happens in Redis, including a request with no bounds.
5. **Unknown cities.** `200` and `[]`. If both suppliers fail, the API returns `503` with `SUPPLIERS_UNAVAILABLE` instead of pretending the city is empty.
6. **Cache.** Complete results are cached for `CACHE_TTL_SECONDS` (default 300). The workflow runs only on a miss. A partial result is written long enough for that request to read it, then left uncached so the next request tries the failed supplier again.
7. **One workflow per city.** The workflow id is `hotel-offers-<city>`, so two callers for the same city share one execution. The workflow also stores `city` in the Temporal memo. Keyword search attributes were not used: they have to be registered on the namespace first, and a missing registration fails the workflow.
8. **Supplier outages.** `POST /supplierA/outage` or `POST /supplierB/outage` with `{ "down": true }` makes that mock supplier return 503. The flag is in memory in the API process, which is the only replica in this compose file. `GET /api/admin/suppliers` only reads the flags.
9. **Prices.** Integers in the same currency units as the brief, not minor units.
10. **Order.** Redis returns offers by ascending price.
11. **Catalog.** Offers are static, which the brief allows, so the sample hotels and prices stay reproducible. Supplier A includes Holtin at 6000 with commission 10. Supplier B offers the same hotel at 5340 with commission 20.
12. **Temporal in compose.** The compose file runs Temporal's development server. It is a real Temporal frontend on port 7233, with the Web UI on port 8233 and a SQLite database on the `temporal-data` volume. It is for local use. A deployed environment would set `TEMPORAL_ADDRESS` to an existing Temporal cluster.
13. **Health versus readiness.** `/health` reports Supplier A, Supplier B, Redis, and Temporal, and returns 503 unless every check is up. `/ready` only requires Redis and Temporal, so a simulated supplier outage does not restart the API container.
14. **Supplier routes.** `GET /supplierA/hotels` and `GET /supplierB/hotels` require `?city=`. The city comparison is case-insensitive.

## Handover

```bash
npm run package
```

This writes `hotel-offer-orchestrator.zip` with the source, Dockerfile, compose file, README, Postman collection, `.env.example`, tests, and config. It leaves out `node_modules`, `dist`, `coverage`, and `.git`.

The Postman collection is [postman/Hotel-Offer-Orchestrator.postman_collection.json](postman/Hotel-Offer-Orchestrator.postman_collection.json). Import it and set `baseUrl` if you are not on port 4317. It covers a city with overlaps, a city with no results, price filtering, validation, and a supplier outage.
