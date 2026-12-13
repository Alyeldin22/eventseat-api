# EventSeat API

[![CI](https://github.com/Alyeldin22/eventseat-api/actions/workflows/ci.yml/badge.svg)](https://github.com/Alyeldin22/eventseat-api/actions/workflows/ci.yml)
[![Stack](https://github.com/Alyeldin22/eventseat-api/actions/workflows/stack.yml/badge.svg)](https://github.com/Alyeldin22/eventseat-api/actions/workflows/stack.yml)

REST API for **EventSeat**, an event-ticketing platform with seat maps, race-free seat holds, waitlists, dynamic pricing, live seat updates and QR tickets. The Angular client lives in [eventseat-web](https://github.com/Alyeldin22/eventseat-web).

Built in 7 daily steps ([ROADMAP.md](ROADMAP.md), [PROGRESS.md](PROGRESS.md)). Interactive API reference at **`/api/docs`** (OpenAPI 3.1).

![API reference](docs/screenshots/api-reference.png)

## Highlights

- **A seat can never be sold twice**: one lock per `(event, seat)` under a unique index, taken with conditional upserts; proven by 25 concurrent buyers against a real MongoDB.
- **Layered, testable design**: routes → controllers → services → repository interfaces → Mongoose, wired by constructor injection in one composition root.
- **Design patterns where they fit**: Repository, Factory, State, Strategy, Observer, Singleton ([table below](#design-patterns-and-algorithms)).
- **Hand-written data structures and algorithms**: O(1) LRU cache, binary min-heap, sliding-window best-seat search, half-open time windows; each pure and unit-tested against brute force or a reference.
- **Real time**: Socket.io seat-map deltas and notification pushes.
- **Production-ready**: Zod-validated config, typed error codes, request ids and structured logs, OpenAPI docs, Docker image, docker compose, CI that runs the whole stack.

## Tech stack

Node.js 22 · Express 5 · TypeScript (strict) · MongoDB + Mongoose · Socket.io · Zod · pino · OpenAPI 3.1 (Swagger UI) · Vitest + Supertest · Docker · GitHub Actions

## Getting started

```bash
nvm use                 # Node 22
npm install
cp .env.example .env    # set JWT_ACCESS_SECRET, TICKET_SIGNING_SECRET (32+ chars each) and MONGODB_URI
docker run -d -p 27017:27017 --name eventseat-mongo mongo:7   # or use a local MongoDB
npm run dev
```

Check it: `curl http://localhost:4000/api/v1/health/ready`

Create the first admin (idempotent; promotes the account if it already exists):

```bash
ADMIN_EMAIL=admin@example.com ADMIN_PASSWORD='ChangeMe123' npm run seed:admin
```

Load demo venues and events (idempotent; signs in as `organizer@eventseat.dev` unless `DEMO_ORGANIZER_EMAIL` is set):

```bash
DEMO_ORGANIZER_PASSWORD='Organizer123' npm run seed:demo
```

### Or run the whole stack with Docker

```bash
git clone https://github.com/Alyeldin22/eventseat-web.git ../eventseat-web   # the web app, next to this repo
cp .env.docker.example .env                                                  # set the two secrets
docker compose up --build --detach --wait
```

Web app on http://localhost:8080, API on http://localhost:4000 (reference at `/api/docs`). Compose starts MongoDB, runs a one-shot index job, then the API and the web app (nginx proxying `/api` and WebSockets). Deployment to Vercel + a container host + MongoDB Atlas: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Scripts

| Script                               | What it does                                                                      |
| ------------------------------------ | --------------------------------------------------------------------------------- |
| `npm run dev`                        | Start with reload (tsx watch)                                                     |
| `npm run build` / `npm start`        | Compile to `dist/` and run                                                        |
| `npm run lint` / `npm run typecheck` | ESLint (type-aware) / `tsc --noEmit`                                              |
| `npm test` / `npm run test:coverage` | Vitest unit + integration tests                                                   |
| `npm run seed:admin`                 | Create or promote the admin account from `ADMIN_EMAIL` / `ADMIN_PASSWORD`         |
| `npm run seed:demo`                  | Demo organizer, three venues (theatre, stadium, flat) and sample events           |
| `npm run db:indexes`                 | Create all MongoDB indexes (run once per release; production has `autoIndex` off) |

## API conventions

- Base path: `/api/v1`
- Success: `{ "success": true, "data": ..., "meta"?: ... }`
- Error: `{ "success": false, "error": { "code": "VALIDATION_ERROR", "message": "...", "details"?: ..., "requestId"?: "..." } }`
- Every response carries an `x-request-id` header.
- Full reference: Swagger UI at `/api/docs`, raw document at `/api/docs/openapi.json`. Request bodies and query parameters are generated from the same Zod schemas the controllers validate with ([`src/docs/openapi.ts`](src/docs/openapi.ts)), and each operation lists the exact error codes it can return.

| Endpoint                                     | Description                                                                                                |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/health/live`                    | Liveness                                                                                                   |
| `GET /api/v1/health/ready`                   | Readiness (MongoDB ping); `503` when not ready                                                             |
| `POST /api/v1/auth/register`                 | Create an `ATTENDEE` or `ORGANIZER` account and sign in (rate limited)                                     |
| `POST /api/v1/auth/login`                    | Sign in (rate limited)                                                                                     |
| `POST /api/v1/auth/refresh`                  | Rotate the refresh cookie, get a new access token                                                          |
| `POST /api/v1/auth/logout`                   | Revoke the session and clear the cookie                                                                    |
| `GET /api/v1/auth/me`                        | Current user (Bearer token)                                                                                |
| `PATCH /api/v1/users/:id/role`               | Change a user's role (`ADMIN` only)                                                                        |
| `GET /api/v1/venues`                         | Venue summaries (`q`, `city`, `mine=true`, `page`, `limit`)                                                |
| `GET /api/v1/venues/:id`                     | Venue with its full seat map                                                                               |
| `POST /api/v1/venues`                        | Create a venue; the seat map is generated from `layout` (organizer)                                        |
| `POST /api/v1/venues/preview`                | Generate a layout without saving it (organizer)                                                            |
| `DELETE /api/v1/venues/:id`                  | Delete an unused venue (owner or admin)                                                                    |
| `GET /api/v1/events`                         | Published upcoming events: `q`, `category`, `city`, `from`, `to`, `maxPrice`, `sort`, `page`, `limit`      |
| `GET /api/v1/events/mine`                    | The organizer's own events in every status (`status`, `q`, paging)                                         |
| `GET /api/v1/events/:id`                     | Event + seat map (LRU cached); drafts only for their organizer/admins                                      |
| `POST /api/v1/events`                        | Create an event as a draft or published (organizer)                                                        |
| `PATCH /api/v1/events/:id`                   | Edit an event (owner or admin)                                                                             |
| `POST /api/v1/events/:id/publish` / `cancel` | Status changes: `DRAFT → PUBLISHED → CANCELLED`                                                            |
| `DELETE /api/v1/events/:id`                  | Delete a draft                                                                                             |
| `GET /api/v1/events/:id/seats`               | Live seat status: `held`, `sold`, and `mine` for the caller (never cached)                                 |
| `POST /api/v1/bookings`                      | Hold seats `{ eventId, seatIds }`: all or nothing, for `HOLD_TTL_SECONDS`                                  |
| `GET /api/v1/bookings/mine`                  | The caller's bookings, newest first (`status`, paging)                                                     |
| `GET /api/v1/bookings/:id`                   | One booking (owner or admin) with the `actions` allowed next                                               |
| `POST /api/v1/bookings/:id/confirm`          | Checkout: sell the held seats (buyer only, before the hold ends)                                           |
| `POST /api/v1/bookings/:id/cancel`           | Release a hold, or cancel a confirmed booking before the cut-off                                           |
| `GET /api/v1/bookings/:id/tickets`           | The tickets of a confirmed booking (owner or admin)                                                        |
| `GET /api/v1/tickets/mine`                   | The caller's tickets, soonest event first (`status`, `eventId`, paging)                                    |
| `GET /api/v1/tickets/:id`                    | One ticket with its signed QR payload and PNG QR code (holder or admin)                                    |
| `POST /api/v1/events/:id/check-in`           | Admit a ticket by QR payload or short code `{ code }` (event organizer or admin)                           |
| `GET /api/v1/events/:id/check-in`            | Door totals: issued, checked in, remaining, voided, and the check-in window                                |
| `GET /api/v1/notifications`                  | The caller's notifications, newest first (`unread=true`, paging); `meta.unread` for the badge              |
| `POST /api/v1/notifications/:id/read`        | Mark one notification read                                                                                 |
| `POST /api/v1/notifications/read-all`        | Mark all notifications read                                                                                |
| Socket.io `/api/v1/realtime`                 | `event:watch` / `event:unwatch` an event's seats → `seats:changed`; with `auth.token` → `notification:new` |

List endpoints return `meta.pagination: { page, limit, total, totalPages }`. Booking and seat responses carry `meta.serverTime` for countdowns. Prices are integers in minor units (piastres/cents).

## Authentication

- **Access token**: short-lived JWT (HS256 pinned, issuer + audience checked, 15 min by default), sent as `Authorization: Bearer ...`. The web app keeps it in memory only.
- **Refresh token**: random 48-byte opaque string in an `httpOnly`, `SameSite` cookie scoped to `/api/v1/auth`. Only its SHA-256 hash is stored.
- **Rotation with reuse detection**: every refresh revokes the presented token and issues a new one in the same _family_. Presenting an already-rotated token revokes the whole family (`REFRESH_TOKEN_REUSED`), so a stolen token stops working for both parties. The revoke is a single conditional update, so two parallel refreshes with one token cannot both succeed.
- **Passwords**: scrypt (Node built-in) with a per-password salt in a self-describing `scrypt$N$r$p$salt$hash` format; login spends the same time whether or not the email exists.
- **Roles**: `ADMIN`, `ORGANIZER`, `ATTENDEE`; `requireRole(...)` middleware after `authenticate`. Visitors can't sign themselves up as `ADMIN`, and admins can't change their own role.

## Venues and events

- **Seat maps from a Factory**: a venue is created from a small layout config (`THEATER`, `STADIUM` or `FLAT`); `SeatLayoutFactory` picks the matching builder, which generates sections, rows, seats, seat categories (Standard / Premium / VIP / Accessible) and map coordinates. Capacity is capped so a venue document stays small.
- **No double-booked venues**: creating or moving an event checks for an overlapping, non-cancelled event at the same venue (`EVENT_SCHEDULE_CONFLICT`); back-to-back events are fine.
- **Hot reads from an LRU cache**: event pages (event + full seat map) are cached in an O(1) LRU cache with a TTL (`EVENT_CACHE_SIZE`, `EVENT_CACHE_TTL_SECONDS`) and invalidated on every write.
- **Search and pagination**: case-insensitive search over title, tags, venue and city (user input is regex-escaped), category / city / date / price filters, five sort orders, `page` + `limit` with totals.

## Bookings and seat holds

- **A seat is never sold twice**: one lock document per `(event, seat)` under a unique index. Holding a seat is a single conditional upsert that only succeeds if the seat is free or its hold has expired, so concurrent buyers (on any number of API instances) get exactly one winner; the rest get `409 SEATS_UNAVAILABLE` with the seat ids.
- **All or nothing**: a hold for several seats locks all of them or none, and checkout sells all of them or none.
- **Optimistic concurrency on bookings**: every status change is a compare-and-set on the booking's `version`; the loser of a race re-reads and gets the error that fits the new state.
- **State pattern lifecycle**: `HELD → CONFIRMED → CANCELLED`, `HELD → CANCELLED / EXPIRED`, one class per status in `src/modules/bookings/state/`. Responses list the `actions` allowed next.
- **Hold expiry**: checked at checkout, enforced by lock takeover, swept by a background job every `HOLD_SWEEP_INTERVAL_SECONDS`, and applied lazily on read. Holds end no later than the event start.
- Settings: `HOLD_TTL_SECONDS` (600), `HOLD_MAX_SEATS` (10), `HOLD_SWEEP_INTERVAL_SECONDS` (30), `BOOKING_CANCELLATION_CUTOFF_HOURS` (24). Payment is simulated: confirming completes the booking.

## Pricing, best seats and the waitlist

- **Dynamic pricing (Strategy pattern)**: each event picks `FIXED`, `DEMAND` (price steps as occupancy rises), `EARLY_BIRD` (discount until N days before) or `LAST_MINUTE` (discount in the last N hours while the event is not nearly full). `GET /events/:id/pricing` returns every tier with its base price, current price and the adjustments that apply; the price is fixed per seat when it is held.
- **Best seats for a group**: `GET /events/:id/best-seats?quantity=4&category=VIP,PREMIUM&maxPrice=50000` runs a sliding window over every row and scores each block of adjacent free seats by centrality, row, price and stranded single seats; the top suggestions (one per row) come from a size-k heap.
- **Waitlist (binary min-heap)**: `POST /events/:id/waitlist` with `{ quantity, accessible }`, `GET|DELETE /events/:id/waitlist/me`; organizers see the queue at `GET /events/:id/waitlist` and can `POST .../promote`. When seats are released, they are offered to the front of the queue (accessible needs first, then first come, first served) for `WAITLIST_OFFER_TTL_MINUTES` (30).

## Real time, tickets and notifications

- **Live seat map (Observer pattern)**: every hold, sale and release is published on a typed domain event bus; `SeatStatusBroadcaster` forwards it over Socket.io to the clients watching that event (`event:watch`), without buyer ids.
- **Tickets with QR codes**: checkout issues one ticket per seat. The QR code encodes `ES1.<ticketId>.<HMAC signature>`, so forged codes are rejected before any lookup; a 10-character short code (`XXXXX-XXXXX`) is the typed fallback. Cancelling a confirmed booking voids its tickets.
- **Check-in**: organizers scan at the door from `CHECK_IN_OPENS_HOURS_BEFORE` (6) hours before the start; a ticket is admitted once even with several scanners, and each rejection has its own error code (already checked in, wrong event, cancelled, forged, closed).
- **Notifications**: booking confirmed or cancelled, hold expired, waitlist offer and ticket scanned, stored with plain parameters for translation and pushed live to the user's open tabs.
- Settings: `TICKET_SIGNING_SECRET` (required, 32+ characters, different from `JWT_ACCESS_SECRET`), `CHECK_IN_OPENS_HOURS_BEFORE` (6).

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    W[Angular app<br/>signals · Transloco EN/AR]
  end
  W -->|"REST /api/v1 (JSON envelope)"| MW
  W <-->|"Socket.io /api/v1/realtime"| GW[SocketGateway]
  subgraph API["EventSeat API (Node 22, Express 5)"]
    MW[Middleware<br/>request id · helmet · cors · auth · rate limit] --> R[Routes] --> C[Controllers<br/>Zod validation]
    C --> S[Services<br/>business rules]
    S --> RI[Repository interfaces]
    RI --> MR[Mongo repositories]
    S -- publish --> BUS[DomainEventBus<br/>Observer]
    BUS --> GW
    BUS --> OBS[TicketIssuer · NotificationDispatcher · WaitlistPromoter]
    JOB[HoldExpiryJob] --> S
    C -. AppError .-> EH[Error handler]
  end
  MR --> DB[(MongoDB)]
```

Routes → controllers → services → repositories → Mongoose models, wired by constructor injection in [`src/container.ts`](src/container.ts). Details per feature: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

```mermaid
sequenceDiagram
  autonumber
  participant U as Buyer
  participant A as API
  participant L as seat locks (unique index)
  participant B as bookings
  participant O as observers
  U->>A: POST /bookings {eventId, seatIds}
  A->>L: conditional upsert per seat (free or expired only)
  alt every seat locked
    A->>B: insert HELD booking (expiresAt = now + TTL)
    A-->>O: seats.changed HELD → Socket.io watchers
    A-->>U: 201 booking + actions [confirm, cancel]
  else any seat taken
    A->>L: release the seats it did lock
    A-->>U: 409 SEATS_UNAVAILABLE {seatIds}
  end
  U->>A: POST /bookings/:id/confirm
  A->>B: version-checked HELD → CONFIRMED (State pattern)
  A-->>O: seats.changed SOLD, booking.confirmed → tickets + notification
  A-->>U: 200 CONFIRMED
```

## Design patterns and algorithms

| Pattern                        | Code                                                                                                                                                                                                                                                                                                                                              | What it does here                                                                                                  |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Repository                     | [`src/modules/*/*.repository.ts`](src/modules/bookings/booking.repository.ts) → [`persistence/Mongo*Repository.ts`](src/modules/bookings/persistence/MongoBookingRepository.ts)                                                                                                                                                                   | Services depend on interfaces; tests use in-memory fakes ([`tests/helpers/`](tests/helpers/))                      |
| Factory                        | [`SeatLayoutFactory.ts`](src/modules/venues/layouts/SeatLayoutFactory.ts) + [theater](src/modules/venues/layouts/TheaterLayoutBuilder.ts), [stadium](src/modules/venues/layouts/StadiumLayoutBuilder.ts), [flat](src/modules/venues/layouts/FlatLayoutBuilder.ts) builders                                                                        | Generates sections, rows, seats, categories and coordinates from a small layout config                             |
| State                          | [`src/modules/bookings/state/`](src/modules/bookings/state/)                                                                                                                                                                                                                                                                                      | `Held → Confirmed → Cancelled`, `Held → Cancelled / Expired`; each state decides legal actions and the seat effect |
| Strategy                       | [`src/modules/pricing/strategies/`](src/modules/pricing/strategies/)                                                                                                                                                                                                                                                                              | Fixed, demand-based, early-bird and last-minute pricing, chosen per event                                          |
| Observer                       | [`DomainEventBus.ts`](src/shared/events/DomainEventBus.ts) → [`SeatStatusBroadcaster.ts`](src/realtime/SeatStatusBroadcaster.ts), [`TicketIssuer.ts`](src/modules/tickets/TicketIssuer.ts), [`NotificationDispatcher.ts`](src/modules/notifications/NotificationDispatcher.ts), [`WaitlistPromoter.ts`](src/modules/waitlist/WaitlistPromoter.ts) | Services publish typed domain events; real-time pushes, tickets, notifications and waitlist offers react           |
| Singleton (DB connection only) | [`MongoConnection.ts`](src/infrastructure/database/MongoConnection.ts)                                                                                                                                                                                                                                                                            | One connection pool per process                                                                                    |
| Dependency injection           | [`src/container.ts`](src/container.ts)                                                                                                                                                                                                                                                                                                            | The only place that creates concrete classes                                                                       |

| Data structure / algorithm                                | Code                                                                                  | Complexity                        | Used by                          |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------- | --------------------------------- | -------------------------------- |
| LRU cache (hash map + doubly linked list, TTL)            | [`lruCache.ts`](src/algorithms/lruCache.ts)                                           | O(1) get / set / evict            | Event pages in `EventService`    |
| Binary min-heap priority queue (Floyd heapify, `pushPop`) | [`minHeap.ts`](src/algorithms/minHeap.ts)                                             | O(log n) push / pop, O(n) heapify | Waitlist order, top-k best seats |
| Sliding-window best adjacent seats with scoring           | [`bestSeats.ts`](src/algorithms/bestSeats.ts)                                         | O(seats + rows · log k)           | `GET /events/:id/best-seats`     |
| Half-open time windows (hold expiry, check-in window)     | [`timeWindow.ts`](src/algorithms/timeWindow.ts)                                       | O(1)                              | Booking states, check-in         |
| Binary search over occupancy steps                        | [`DemandPricingStrategy.ts`](src/modules/pricing/strategies/DemandPricingStrategy.ts) | O(log steps)                      | Demand pricing                   |

## Testing

- **Unit**: every service, State, Strategy and algorithm with fakes and a controllable clock; algorithms are checked against brute force / a reference implementation on thousands of random cases.
- **HTTP**: the real Express app through Supertest with in-memory repositories (auth, catalogue, bookings, pricing, waitlist, tickets, notifications, OpenAPI coverage).
- **Real MongoDB** (`*.mongo.test.ts`, MongoDB 7 service container in CI): unique indexes, races, TTLs.
- **End to end** ([`tests/e2e/bookingFlow.mongo.test.ts`](tests/e2e/bookingFlow.mongo.test.ts)): the production container on a real HTTP server and MongoDB: sign-up and refresh-token reuse detection, venue and event, a Socket.io watcher, two buyers racing for the same seats, checkout, QR tickets, notifications, cancellation, background hold expiry, and two scanners racing at the door.
- **Stack** ([`.github/workflows/stack.yml`](.github/workflows/stack.yml)): builds both Docker images, runs docker compose and books seats through the web app's nginx proxy.

## Screenshots

Captured from a running stack (`docker compose up`, then `npm run seed:demo`); English and Arabic (RTL) for each screen of the web app:

| Screen                                              | Path                                                                                   |
| --------------------------------------------------- | -------------------------------------------------------------------------------------- |
| API reference (Swagger UI)                          | `/api/docs` - [docs/screenshots/api-reference.png](docs/screenshots/api-reference.png) |
| Event list with search and filters                  | `/events`                                                                              |
| Event details with prices and seat-map preview      | `/events/:id`                                                                          |
| Seat picker with best-seats finder and live updates | `/events/:id/book`                                                                     |
| Checkout with hold countdown                        | `/bookings/:id`                                                                        |
| My tickets and a ticket with its QR code            | `/tickets`, `/tickets/:id`                                                             |
| Organizer dashboard, event form, venue form         | `/organizer`, `/organizer/events/new`, `/organizer/venues/new`                         |
| Organizer check-in screen                           | `/organizer/events/:id/check-in`                                                       |
| Notifications                                       | `/notifications`                                                                       |

```
src/
  config/           env validation
  infrastructure/   MongoDB connection (Singleton)
  middleware/       request context, auth, role guard, rate limit, 404, error handler
  modules/<feature> routes · controller · service · repository · types · persistence/
  algorithms/       pure data structures and algorithms (LRU cache, time windows, min-heap, best seats)
  docs/             OpenAPI document (generated from the Zod schemas) and the /api/docs routes
  realtime/         Socket.io gateway and the seat-status observer
  scripts/          one-off CLI scripts (seed:admin, seed:demo, db:indexes)
  shared/           errors, domain event bus, http envelope + validation, logger, time, utils
  app.ts            Express app factory
  container.ts      composition root
  server.ts         bootstrap + graceful shutdown
tests/              unit/ · integration/ · e2e/ · helpers/
```

## Contributing

Commits follow [Conventional Commits](https://www.conventionalcommits.org/) (enforced by commitlint). Husky runs lint-staged before each commit.

## License

MIT
