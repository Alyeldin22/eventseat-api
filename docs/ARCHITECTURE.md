# EventSeat architecture

EventSeat is split into two repositories:

| Repo                        | Stack                                                                                     |
| --------------------------- | ----------------------------------------------------------------------------------------- |
| `eventseat-api` (this repo) | Node.js 22, Express 5, TypeScript (strict), MongoDB + Mongoose, Zod, Vitest + Supertest   |
| `eventseat-web`             | Angular (standalone, Signals, RxJS), Tailwind CSS, Transloco (English + Arabic, full RTL) |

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

| Layer          | Location                                                                                      | Responsibility                                               | May depend on                       |
| -------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------ | ----------------------------------- |
| Routes         | `src/routes.ts`, `src/modules/*/*.routes.ts`                                                  | Map URLs to controller methods                               | Controllers                         |
| Controllers    | `src/modules/*/*.controller.ts`                                                               | Parse input (Zod), call one service, shape the HTTP response | Services, `shared/http`             |
| Services       | `src/modules/*/*.service.ts`                                                                  | Business rules; framework-free                               | Repository **interfaces**, `shared` |
| Repositories   | `src/modules/*/*.repository.ts` (interface) + `src/modules/*/persistence/Mongo*Repository.ts` | Persistence behind an interface                              | Mongoose models                     |
| Infrastructure | `src/infrastructure/`                                                                         | Database connection, external adapters                       | Third-party SDKs                    |

- Services never import Mongoose models. They receive repository interfaces through their constructor.
- **Composition root**: `src/container.ts` is the only file that creates concrete classes. `src/app.ts` receives ready-made controllers, which is how the tests swap in fakes (`tests/helpers/testApp.ts`).
- **Errors**: everything throws `AppError` (`src/shared/errors/AppError.ts`) with a code from `src/shared/errors/errorCodes.ts`. `src/middleware/errorHandler.ts` is the only place errors become HTTP responses; unknown errors become `INTERNAL_ERROR` without leaking their message.
- **Envelope**: success `{ success: true, data, meta? }`, failure `{ success: false, error: { code, message, details?, requestId? } }` (`src/shared/http/apiResponse.ts`). The Angular app translates `error.code` via the key `errors.<CODE>`.
- **Validation**: environment in `src/config/env.ts`; request input via `parseOrThrow` in `src/shared/http/validate.ts`.
- **Observability**: `src/middleware/requestContext.ts` assigns an `x-request-id`, binds a pino child logger and logs one line per request.

## Health endpoints

| Endpoint                   | Purpose                           | Failure                                                 |
| -------------------------- | --------------------------------- | ------------------------------------------------------- |
| `GET /api/v1/health/live`  | Process is up (no I/O)            | -                                                       |
| `GET /api/v1/health/ready` | MongoDB answers `ping` within 2 s | `503 SERVICE_UNAVAILABLE` with per-dependency `details` |

## Authentication

```mermaid
sequenceDiagram
  participant W as Angular app
  participant A as API
  participant DB as MongoDB
  W->>A: POST /auth/login (email, password)
  A->>DB: find user, verify scrypt hash
  A->>DB: store sha256(refresh token), family F
  A-->>W: { accessToken } + Set-Cookie eventseat_rt (httpOnly)
  W->>A: GET /auth/me (Bearer access token)
  A-->>W: 401 TOKEN_EXPIRED (after 15 min)
  W->>A: POST /auth/refresh (cookie)
  A->>DB: conditional update: revoke token if still active
  A->>DB: store new token in family F
  A-->>W: new accessToken + rotated cookie
  Note over W,A: Replaying an old cookie → whole family F revoked → REFRESH_TOKEN_REUSED
```

| Piece                                                             | File                                                               |
| ----------------------------------------------------------------- | ------------------------------------------------------------------ |
| Auth service (register, login, rotation, reuse detection, logout) | `src/modules/auth/auth.service.ts`                                 |
| JWT access tokens (HS256 pinned, issuer/audience)                 | `src/modules/auth/security/AccessTokenService.ts`                  |
| scrypt password hashing                                           | `src/modules/auth/security/PasswordHasher.ts`                      |
| Opaque refresh tokens, stored hashed                              | `src/modules/auth/security/opaqueToken.ts`                         |
| Refresh-token store with atomic rotation + TTL index              | `src/modules/auth/persistence/MongoRefreshTokenRepository.ts`      |
| `authenticate` / `requireRole` / rate limiter                     | `src/middleware/authenticate.ts`, `requireRole.ts`, `rateLimit.ts` |
| Cookie handling                                                   | `src/modules/auth/auth.controller.ts`                              |

Security choices:

- Login runs one scrypt verification even for unknown emails (against a dummy hash) so timing does not reveal which emails are registered, and both cases return the same `INVALID_CREDENTIALS`.
- The refresh cookie is `httpOnly`, `SameSite=Strict` by default and limited to `/api/v1/auth`; `COOKIE_SAME_SITE=none` + `COOKIE_SECURE=true` support a web app on another site.
- `POST /auth/login` and `/auth/register` are rate limited per IP (`AUTH_RATE_LIMIT_PER_15_MIN`).
- Revoked tokens stay in MongoDB until their natural expiry (TTL index) precisely so that a replay can still be recognised.

## Venues and events

```mermaid
flowchart LR
  F[Organizer form] -->|"POST /venues { layout }"| VS[VenueService]
  VS --> SLF[SeatLayoutFactory]
  SLF -->|THEATER| TB[TheaterLayoutBuilder]
  SLF -->|STADIUM| SB[StadiumLayoutBuilder]
  SLF -->|FLAT| FB[FlatLayoutBuilder]
  TB & SB & FB -->|sections · rows · seats| VS
  VS --> VR[(VenueRepository)]
  W[Event page] -->|"GET /events/:id"| ES[EventService]
  ES -->|hit| LRU["LruCache: eventId → EventDetails"]
  ES -->|miss| ER[(EventRepository)] & VR
  ES -. "update / publish / cancel / delete → invalidate" .-> LRU
```

| Piece                                                            | File                                                                                                                            |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Layout configs, seat categories, section kinds                   | `src/modules/venues/venue.types.ts`                                                                                             |
| Factory + one builder per layout type                            | `src/modules/venues/layouts/SeatLayoutFactory.ts`, `TheaterLayoutBuilder.ts`, `StadiumLayoutBuilder.ts`, `FlatLayoutBuilder.ts` |
| Layout validation per type (discriminated union)                 | `src/modules/venues/venue.schemas.ts`                                                                                           |
| Venue service (create, preview, list, safe delete)               | `src/modules/venues/venue.service.ts`                                                                                           |
| Event service (catalogue, organizer CRUD, schedule check, cache) | `src/modules/events/event.service.ts`                                                                                           |
| Event status rules (`DRAFT → PUBLISHED → CANCELLED`)             | `src/modules/events/eventStatus.ts`                                                                                             |
| Event queries: filters, sorts, overlap check                     | `src/modules/events/persistence/MongoEventRepository.ts`                                                                        |
| Pagination helpers                                               | `src/shared/http/pagination.ts`                                                                                                 |

Decisions:

- **Seat maps are embedded in the venue document.** A venue's map is read as a whole and changes rarely, so one document read beats joining thousands of seat rows. Capacity is capped at 60,000 seats (`MAX_VENUE_CAPACITY`) to stay far below MongoDB's 16 MB document limit. Per-event seat _status_ (held / sold) will live in its own collection on Day 4, where concurrent writes happen.
- **Events keep a venue snapshot** (`name`, `city`, `layoutType`, `capacity`), so lists filter by city and render cards without a lookup. Venues in use cannot be deleted (`VENUE_IN_USE`), so the snapshot cannot dangle.
- **Venue double-booking** is prevented with a half-open interval overlap query (`startsAt < otherEnd && endsAt > otherStart`, ignoring cancelled events) backed by the `{ venue.id, startsAt, endsAt }` index.
- **Events use a status table, not the State pattern.** Three states with no per-state behaviour do not justify a class hierarchy; bookings (timers, side effects) get the State pattern on Day 4.
- **Money** is stored as integers in minor units; `priceFrom` (the cheapest tier) is denormalised so lists can sort and filter by price with an index.
- **Search** is a case-insensitive, regex-escaped match over title, tags, venue and city, which supports partial words. At larger scale this would move to an Atlas Search index.
- **LRU cache** for event pages: O(1) `get`/`set` via hash map + doubly linked list, TTL for multi-instance staleness, invalidated by every write in `EventService`. It is injected through the constructor, so tests assert hits and misses directly.

## Design patterns

| Pattern                                                          | Where                                                                                                                                                                                                                                                                                                                                        | Status              |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| Singleton (DB connection only)                                   | `src/infrastructure/database/MongoConnection.ts`                                                                                                                                                                                                                                                                                             | Implemented (Day 1) |
| Dependency injection / composition root                          | `src/container.ts`                                                                                                                                                                                                                                                                                                                           | Implemented (Day 1) |
| Repository                                                       | `src/modules/users/user.repository.ts` → `persistence/MongoUserRepository.ts`; `src/modules/auth/refreshToken.repository.ts` → `persistence/MongoRefreshTokenRepository.ts`; `src/modules/venues/venue.repository.ts` and `src/modules/events/event.repository.ts` → `persistence/Mongo*Repository.ts` (in-memory fakes in `tests/helpers/`) | Implemented (Day 2) |
| Factory (venue / seat-map layouts)                               | `src/modules/venues/layouts/SeatLayoutFactory.ts` (builders: `TheaterLayoutBuilder.ts`, `StadiumLayoutBuilder.ts`, `FlatLayoutBuilder.ts`)                                                                                                                                                                                                   | Implemented (Day 3) |
| State (booking lifecycle Held → Confirmed → Cancelled / Expired) | `src/modules/bookings/state/`                                                                                                                                                                                                                                                                                                                | Day 4               |
| Strategy (pricing)                                               | `src/modules/pricing/strategies/`                                                                                                                                                                                                                                                                                                            | Day 5               |
| Observer (real-time seat events)                                 | `src/modules/realtime/`                                                                                                                                                                                                                                                                                                                      | Day 6               |

## Data structures and algorithms

Each lives in its own pure, unit-tested module under `src/algorithms/`.

| Algorithm                                       | Module                         | Status                                                  |
| ----------------------------------------------- | ------------------------------ | ------------------------------------------------------- |
| LRU cache (hash map + doubly linked list, TTL)  | `src/algorithms/lruCache.ts`   | Implemented (Day 3): event-page cache in `EventService` |
| Interval / time-window checks for hold expiry   | `src/algorithms/timeWindow.ts` | Day 4                                                   |
| Sliding-window best adjacent seats with scoring | `src/algorithms/bestSeats.ts`  | Day 5                                                   |
| Binary min-heap priority queue (waitlist)       | `src/algorithms/minHeap.ts`    | Day 5                                                   |

## Testing

- `tests/unit/**` - pure logic with fakes (`tests/helpers/fakes.ts`).
- `tests/integration/app.test.ts` - the real Express app through Supertest.
- `tests/integration/auth.test.ts` - the whole auth flow over HTTP (cookies, rotation, reuse, roles) with in-memory repositories.
- `tests/integration/catalog.test.ts` - venues and events over HTTP: organizer lifecycle, visibility of drafts, filters, pagination, schedule conflicts.
- `tests/integration/mongo.test.ts`, `tests/integration/auth.mongo.test.ts`, `tests/integration/catalog.mongo.test.ts` - run against a real MongoDB when `MONGODB_URI` is set (the CI service container): unique indexes, atomic rotation under concurrency, TTL index, catalogue filters/sorts and the venue overlap query.
