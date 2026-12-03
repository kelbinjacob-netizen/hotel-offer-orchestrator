# Architecture

The API and the Temporal worker are the same image with different commands. Redis holds the deduplicated offers. Temporal decides when each supplier is called and how a failure is retried.

```mermaid
flowchart TB
  subgraph edge [HTTP]
    Client[Client]
    API[Express API]
  end
  subgraph orchestration [Orchestration]
    Temporal[Temporal server]
    Worker[Temporal worker]
  end
  subgraph data [Data]
    Redis[(Redis sorted sets)]
  end
  Client --> API
  API -->|cache lookup| Redis
  API -->|start hotelOffersWorkflow| Temporal
  Temporal --> Worker
  Worker -->|GET /supplierA/hotels| API
  Worker -->|GET /supplierB/hotels| API
  Worker -->|MULTI ZADD EXPIRE| Redis
  API -->|ZRANGEBYSCORE| Redis
```

## Request sequence

```mermaid
sequenceDiagram
  participant C as Client
  participant A as API
  participant R as Redis
  participant T as Temporal
  participant W as Worker
  participant S as Supplier routes

  C->>A: GET /api/hotels?city=delhi&minPrice=5000&maxPrice=8000
  A->>R: GET hotels:delhi:meta
  alt cache hit
    A->>R: ZRANGEBYSCORE hotels:delhi:offers 5000 8000
    A-->>C: 200 JSON array, X-Cache HIT
  else cache miss
    A->>T: start hotelOffersWorkflow
    par Supplier A
      T->>W: fetchSupplierA
      W->>S: GET /supplierA/hotels?city=delhi
      S-->>W: offers
    and Supplier B
      T->>W: fetchSupplierB
      W->>S: GET /supplierB/hotels?city=delhi
      S-->>W: offers
    end
    W->>W: dedupe by name, keep cheaper price
    W->>R: ZADD winners, set cache metadata
    A->>R: ZRANGEBYSCORE hotels:delhi:offers 5000 8000
    A-->>C: 200 JSON array, X-Cache MISS
  end
```

## Components

| Piece                                             | Responsibility                                                                               |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `src/domain/dedupe.ts`                            | Pure comparison. No I/O, safe to bundle into the workflow.                                   |
| `src/domain/merge.ts`                             | Turns the two settled activity results into offers plus the suppliers that failed.           |
| `src/temporal/workflows/hotel-offers.workflow.ts` | Starts both activities with `Promise.allSettled`, dedupes, writes the city memo, then saves. |
| `src/temporal/activities`                         | HTTP calls to the supplier routes, and the Redis write. Retries and timeouts live here.      |
| `src/services/offer-store.ts`                     | Sorted set per city. Score is the price. Member is the offer JSON.                           |
| `src/services/hotel-orchestrator.ts`              | Cache miss starts the workflow. Every response is then read back from Redis.                 |
| `src/services/catalog.ts`                         | Static supplier inventory, including the overlapping Delhi hotels from the brief.            |

## Redis keys

| Key                    | Type       | Contents                                      |
| ---------------------- | ---------- | --------------------------------------------- |
| `hotels:<city>:offers` | sorted set | score = price, member = offer JSON            |
| `hotels:<city>:meta`   | string     | workflow id, failed suppliers, timestamp, TTL |

`<city>` is trimmed and lowercased, then percent-encoded. A present meta key is a cache hit. Partial results do not write the meta key, so the next request runs the workflow again.

## Failure behaviour

Each supplier activity retries up to 3 times with exponential backoff. A 4xx payload problem is not retried. A timeout or 5xx is retried.

If one activity still fails, the workflow logs a warning and continues with the other supplier. The API adds `X-Failed-Suppliers`. If both fail, the workflow fails with `SuppliersUnavailable` and the API returns 503.

## Processes

`docker compose up --build` starts Redis, the Temporal dev server (gRPC and Web UI), the worker, and the API. The API waits until the worker health port answers, so the first hotel request has a poller ready.
