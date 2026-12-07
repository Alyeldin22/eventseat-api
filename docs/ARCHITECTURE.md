# EventSeat architecture

EventSeat is split into two repositories:

| Repo | Stack |
| --- | --- |
| `eventseat-api` (this repo) | Node.js 22, Express 5, TypeScript (strict), MongoDB + Mongoose, Zod, Vitest + Supertest |
| `eventseat-web` | Angular (standalone, Signals, RxJS), Tailwind CSS, Transloco (English + Arabic, full RTL) |

## Request flow

```mermaid
flowchart LR
  Client[Angular app] -->|HTTPS JSON| MW[Middleware<br/>request id · helmet · cors · json]
  MW --> R[Routes]
  R --> C[Controllers]
  C --> S[Services]
  S --> Repo[Repositories<br/>interfaces]
  Repo --> M[Mongoose models]
  M --> DB[(MongoDB)]
  C -. throws AppError .-> EH[Error handler]
  S -. throws AppError .-> EH
  EH -->|"{ success:false, error }"| Client
```

## Layers and rules

| Layer | Location | Responsibility | May depend on |
| --- | --- | --- | --- |
| Routes | `src/routes.ts`, `src/modules/*/*.routes.ts` | Map URLs to controller methods | Controllers |
| Controllers | `src/modules/*/*.controller.ts` | Parse input (Zod), call one service, shape the HTTP response | Services, `shared/http` |
| Services | `src/modules/*/*.service.ts` | Business rules; framework-free | Repository **interfaces**, `shared` |
| Repositories | `src/modules/*/*.repository.ts` (from Day 2) | Persistence behind an interface | Mongoose models |
| Infrastructure | `src/infrastructure/` | Database connection, external adapters | Third-party SDKs |

- Services never import Mongoose models. They receive repository interfaces through their constructor.
- **Composition root**: `src/container.ts` is the only file that creates concrete classes. `src/app.ts` receives ready-made controllers, which is how the tests swap in fakes (`tests/helpers/testApp.ts`).
- **Errors**: everything throws `AppError` (`src/shared/errors/AppError.ts`) with a code from `src/shared/errors/errorCodes.ts`. `src/middleware/errorHandler.ts` is the only place errors become HTTP responses; unknown errors become `INTERNAL_ERROR` without leaking their message.
- **Envelope**: success `{ success: true, data, meta? }`, failure `{ success: false, error: { code, message, details?, requestId? } }` (`src/shared/http/apiResponse.ts`). The Angular app translates `error.code` via the key `errors.<CODE>`.
- **Validation**: environment in `src/config/env.ts`; request input via `parseOrThrow` in `src/shared/http/validate.ts`.
- **Observability**: `src/middleware/requestContext.ts` assigns an `x-request-id`, binds a pino child logger and logs one line per request.

## Health endpoints

| Endpoint | Purpose | Failure |
| --- | --- | --- |
| `GET /api/v1/health/live` | Process is up (no I/O) | - |
| `GET /api/v1/health/ready` | MongoDB answers `ping` within 2 s | `503 SERVICE_UNAVAILABLE` with per-dependency `details` |

## Design patterns

| Pattern | Where | Status |
| --- | --- | --- |
| Singleton (DB connection only) | `src/infrastructure/database/MongoConnection.ts` | Implemented (Day 1) |
| Dependency injection / composition root | `src/container.ts` | Implemented (Day 1) |
| Repository | `src/modules/*/*.repository.ts` | Day 2 |
| Factory (venue / seat-map layouts) | `src/modules/venues/layouts/` | Day 3 |
| State (booking lifecycle Held → Confirmed → Cancelled / Expired) | `src/modules/bookings/state/` | Day 4 |
| Strategy (pricing) | `src/modules/pricing/strategies/` | Day 5 |
| Observer (real-time seat events) | `src/modules/realtime/` | Day 6 |

## Data structures and algorithms

Each lives in its own pure, unit-tested module under `src/algorithms/`.

| Algorithm | Module | Status |
| --- | --- | --- |
| LRU cache (hash map + doubly linked list) | `src/algorithms/lruCache.ts` | Day 3 |
| Interval / time-window checks for hold expiry | `src/algorithms/timeWindow.ts` | Day 4 |
| Sliding-window best adjacent seats with scoring | `src/algorithms/bestSeats.ts` | Day 5 |
| Binary min-heap priority queue (waitlist) | `src/algorithms/minHeap.ts` | Day 5 |

## Testing

- `tests/unit/**` - pure logic with fakes (`tests/helpers/fakes.ts`).
- `tests/integration/app.test.ts` - the real Express app through Supertest.
- `tests/integration/mongo.test.ts` - runs against a real MongoDB when `MONGODB_URI` is set (the CI service container).
