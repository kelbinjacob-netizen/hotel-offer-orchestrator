# API

Base URL in compose: `http://localhost:4317`.

Successful hotel and supplier responses are JSON arrays. Errors use:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed",
    "details": [{ "path": "city", "message": "Required" }],
    "requestId": "3f1c..."
  }
}
```

Every response includes `x-request-id`. Send that header to keep the id you already have.

## GET /api/hotels

Query:

| Param      | Required | Rule                                            |
| ---------- | -------- | ----------------------------------------------- |
| `city`     | yes      | 1–50 characters: letters, spaces, hyphens       |
| `minPrice` | no       | integer, 0 or greater                           |
| `maxPrice` | no       | integer, 0 or greater, and not below `minPrice` |

```bash
curl -s "http://localhost:4317/api/hotels?city=delhi"
curl -s "http://localhost:4317/api/hotels?city=delhi&minPrice=5000&maxPrice=8000"
```

`200` body:

```json
[
  {
    "name": "Holtin",
    "price": 5340,
    "supplier": "Supplier B",
    "commissionPct": 20
  },
  {
    "name": "Radison",
    "price": 5900,
    "supplier": "Supplier A",
    "commissionPct": 13
  }
]
```

Headers on success:

| Header               | Meaning                                                      |
| -------------------- | ------------------------------------------------------------ |
| `X-Cache`            | `HIT` or `MISS`                                              |
| `X-Workflow-Id`      | Temporal workflow id when one ran or was cached              |
| `X-Failed-Suppliers` | Present only when a supplier failed, for example `supplierA` |

`400` when the query is invalid. `502` when orchestration fails for another reason. `503` when both suppliers fail.

## GET /supplierA/hotels and GET /supplierB/hotels

```bash
curl -s "http://localhost:4317/supplierA/hotels?city=delhi"
```

```json
[
  {
    "hotelId": "a1",
    "name": "Holtin",
    "price": 6000,
    "city": "delhi",
    "commissionPct": 10
  }
]
```

`503` with `SUPPLIER_UNAVAILABLE` while that supplier's outage flag is set.

### Delhi inventory

| Hotel         | Supplier A  | Supplier B  | Winner            |
| ------------- | ----------- | ----------- | ----------------- |
| Holtin        | 6000 / 10%  | 5340 / 20%  | Supplier B, 5340  |
| Radison       | 5900 / 13%  | 6400 / 8%   | Supplier A, 5900  |
| Taj Palace    | 12000 / 15% | 11500 / 14% | Supplier B, 11500 |
| The Oberoi    | 15000 / 12% | —           | Supplier A, 15000 |
| ITC Maurya    | 9800 / 11%  | —           | Supplier A, 9800  |
| Leela Palace  | —           | 14000 / 18% | Supplier B, 14000 |
| Hyatt Regency | —           | 7200 / 9%   | Supplier B, 7200  |

Mumbai has its own overlap (Trident, Taj Lands End) plus hotels that only one supplier sells. Any other city is empty.

## GET /health

`200` when Supplier A, Supplier B, Redis, and Temporal are up. `503` otherwise. `degraded` means a supplier is down and the core dependencies are up. `down` means Redis or Temporal is down.

```bash
curl -s "http://localhost:4317/health"
```

```json
{
  "status": "ok",
  "checks": {
    "supplierA": { "status": "up", "latencyMs": 0 },
    "supplierB": { "status": "up", "latencyMs": 0 },
    "redis": { "status": "up", "latencyMs": 1 },
    "temporal": { "status": "up", "latencyMs": 2 }
  }
}
```

## GET /ready

`200` when Redis and Temporal answer. Supplier outages do not affect readiness. Docker uses this as the API healthcheck.

## Supplier outages

```bash
curl -s -X POST "http://localhost:4317/supplierA/outage" \
  -H "content-type: application/json" \
  -d '{"down": true}'
```

`POST /supplierB/outage` is the same switch for Supplier B. `GET /api/admin/suppliers` shows both flags. Set `down` back to `false` to recover. The next hotel request for an uncached city runs the workflow again. `GET /metrics` is Prometheus text.

## GET /metrics

Prometheus text. Useful series: `http_request_duration_seconds`, `hotel_cache_results_total`, `supplier_failures_total`.

```bash
curl -s "http://localhost:4317/metrics" | head
```

## Other routes

| Method | Path            | Purpose                      |
| ------ | --------------- | ---------------------------- |
| GET    | `/`             | Short index of the main URLs |
| GET    | `/metrics`      | Prometheus metrics           |
| GET    | `/docs`         | Swagger UI                   |
| GET    | `/openapi.json` | OpenAPI 3 document           |

Unknown routes return `404` and `NOT_FOUND`. More than 120 requests per minute from one IP, outside health and docs, return `429` and `RATE_LIMITED`.
