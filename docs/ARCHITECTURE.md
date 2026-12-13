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

- **Seat maps are embedded in the venue document.** A venue's map is read as a whole and changes rarely, so one document read beats joining thousands of seat rows. Capacity is capped at 60,000 seats (`MAX_VENUE_CAPACITY`) to stay far below MongoDB's 16 MB document limit. Per-event seat _status_ (held / sold) lives in its own `seatlocks` collection, where the concurrent writes happen (see below).
- **Events keep a venue snapshot** (`name`, `city`, `layoutType`, `capacity`), so lists filter by city and render cards without a lookup. Venues in use cannot be deleted (`VENUE_IN_USE`), so the snapshot cannot dangle.
- **Venue double-booking** is prevented with a half-open interval overlap query (`startsAt < otherEnd && endsAt > otherStart`, ignoring cancelled events) backed by the `{ venue.id, startsAt, endsAt }` index.
- **Events use a status table, not the State pattern.** Three states with no per-state behaviour do not justify a class hierarchy; bookings (timers, side effects) use the State pattern.
- **Money** is stored as integers in minor units; `priceFrom` (the cheapest tier) is denormalised so lists can sort and filter by price with an index.
- **Search** is a case-insensitive, regex-escaped match over title, tags, venue and city, which supports partial words. At larger scale this would move to an Atlas Search index.
- **LRU cache** for event pages: O(1) `get`/`set` via hash map + doubly linked list, TTL for multi-instance staleness, invalidated by every write in `EventService`. It is injected through the constructor, so tests assert hits and misses directly.

## Bookings and seat holds

```mermaid
stateDiagram-v2
  [*] --> HELD: POST /bookings (seats locked, TTL)
  HELD --> CONFIRMED: confirm (before expiresAt) / locks → SOLD
  HELD --> CANCELLED: cancel / locks released
  HELD --> EXPIRED: sweep or lazy read after expiresAt / locks released
  CONFIRMED --> CANCELLED: cancel (before the cut-off) / locks released
  CANCELLED --> [*]
  EXPIRED --> [*]
```

```mermaid
sequenceDiagram
  participant A as Buyer A
  participant B as Buyer B
  participant S as BookingService
  participant L as seatlocks (unique eventId+seatId)
  par same seat, same moment
    A->>S: hold [A-1]
    S->>L: upsert {A-1} where (absent or expired hold)
    L-->>S: inserted ✔
  and
    B->>S: hold [A-1]
    S->>L: upsert {A-1} where (absent or expired hold)
    L-->>S: E11000 duplicate key ✘
  end
  S-->>A: 201 HELD (expiresAt = now + 10 min)
  S-->>B: 409 SEATS_UNAVAILABLE { seatIds: [A-1] }
  A->>S: confirm
  S->>S: HeldState.confirm() → CONFIRMED, effect SELL
  S->>S: bookings.transition(id, version) (compare-and-set)
  S->>L: updateMany HELD→SOLD where bookingId and unexpired (all or nothing)
```

| Piece                                                                   | File                                                                                      |
| ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Booking types, statuses, public shape (with `actions`)                  | `src/modules/bookings/booking.types.ts`                                                   |
| State pattern: one class per status                                     | `src/modules/bookings/state/` (`BookingState.ts`, `HeldState.ts`, `ConfirmedState.ts`, …) |
| Booking service (hold, confirm, cancel, lazy expiry, sweep, seat map)   | `src/modules/bookings/booking.service.ts`                                                 |
| Seat locks: conditional upsert + unique index, all-or-nothing sale      | `src/modules/bookings/persistence/MongoSeatLockRepository.ts`                             |
| Bookings: version-checked transitions (optimistic concurrency)          | `src/modules/bookings/persistence/MongoBookingRepository.ts`                              |
| Background expiry (non-overlapping ticks, batched, safe on N instances) | `src/modules/bookings/HoldExpiryJob.ts`                                                   |
| Half-open time windows (`[start, end)`) for hold expiry                 | `src/algorithms/timeWindow.ts`                                                            |
| Production index creation                                               | `src/scripts/syncIndexes.ts` (`npm run db:indexes`)                                       |

Decisions:

- **Two independent guards against races.** _Seat locks_ stop two bookings from holding the same seat: one document per `(eventId, seatId)` under a unique index. Acquiring a seat is a single conditional upsert that matches only an expired hold; if the seat is held or sold the upsert tries to insert, and MongoDB rejects the duplicate. _Booking versions_ stop two requests from changing the same booking at once (a double-clicked "confirm", a user racing the expiry job): every status change is `findOneAndUpdate({ _id, version }, { $set, $inc: { version: 1 } })`. The loser re-reads the booking and re-runs the action against its new state, so it gets the right error (`INVALID_STATUS_TRANSITION`, `BOOKING_EXPIRED`) instead of a generic conflict.
- **All or nothing.** Seats are locked in sorted order (two overlapping requests contend on the same first seat), and a failure releases only the locks this booking took. Selling turns every lock from HELD to SOLD in one `updateMany` filtered on the booking and an unexpired hold; if the count is short (a lock was taken over after expiring), the partial sale is undone and the booking ends as EXPIRED. That compensating write is the only one that bypasses the State objects, on purpose.
- **State pattern for the lifecycle.** Each status is a stateless flyweight (`HeldState`, `ConfirmedState`, `CancelledState`, `ExpiredState`) that returns a `BookingTransition` (`to`, `patch`, seat effect `SELL` / `RELEASE`) or throws. Rules are pure and unit-tested on their own; the service persists the transition and performs the seat effect. The same objects compute `actions` for the API response, so the web app never duplicates the rules.
- **Expiry is enforced three ways.** The hold window is checked on confirm (`HeldState`), an expired hold can be taken over by the next buyer (the upsert filter), and `HoldExpiryJob` moves ended holds to EXPIRED every `HOLD_SWEEP_INTERVAL_SECONDS`. A read of an ended hold also expires it lazily. A TTL index on `seatlocks.expiresAt` (one hour of grace, sold locks have no `expiresAt`) cleans up locks orphaned by a crash between creating a booking and locking its seats.
- **Holds never outlive the event**: the window is clamped to `startsAt`. Prices are fixed per seat when the hold is made.
- **Countdowns use server time.** Booking responses carry `meta.serverTime`, so clients can correct for a device clock that is off.
- **Indexes in production.** `autoIndex` is off in production, so `npm run db:indexes` creates every index once per release. The unique seat-lock index is load-bearing: without it, double-selling becomes possible.

## Dynamic pricing, best seats and the waitlist

```mermaid
flowchart LR
  subgraph pricing [Strategy pattern]
    cfg["event.pricing.strategy<br/>(FIXED / DEMAND / EARLY_BIRD / LAST_MINUTE)"] --> pick["pricingStrategyFor()"]
    pick --> s["PricingStrategy.adjustments(now, startsAt, occupancy)"]
  end
  locks[("seatlocks<br/>countActive")] --> occ[occupancy]
  occ --> s
  s --> calc["applyAdjustments()<br/>basis points, floor 10 %"]
  calc --> quote["PricingService.quoteEvent()"]
  quote --> hold["BookingService.hold<br/>(price fixed per seat)"]
  quote --> list["GET /events/:id/pricing"]
  quote --> best["BestSeatsService"]
  best --> sw["findBestSeats()<br/>sliding window per row + top-k heap"]
  release["cancel / expire<br/>(seats released)"] --> wl["WaitlistService.promote()"]
  wl --> heap["planOffers()<br/>min-heap: accessible, then FIFO"]
```

| Piece                                                          | File                                                                                    |
| -------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Strategy interface and the four strategies                     | `src/modules/pricing/strategies/` (`PricingStrategy.ts`, `DemandPricingStrategy.ts`, …) |
| Strategy selection (exhaustive over the config union)          | `src/modules/pricing/strategies/index.ts` (`pricingStrategyFor`)                        |
| Money math in basis points, rounding and the 10 % floor        | `src/modules/pricing/priceCalculator.ts`                                                |
| Strategy config validation (discriminated union)               | `src/modules/pricing/pricing.schemas.ts`                                                |
| Live quotes from occupancy + clock                             | `src/modules/pricing/pricing.service.ts`                                                |
| Best adjacent seats (pure algorithm)                           | `src/algorithms/bestSeats.ts`                                                           |
| Venue → candidate rows (row depth per layout, aisles, filters) | `src/modules/seating/seatCandidates.ts`                                                 |
| Suggestions endpoint                                           | `src/modules/seating/bestSeats.service.ts`, `seating.controller.ts`                     |
| Binary min-heap priority queue                                 | `src/algorithms/minHeap.ts`                                                             |
| Queue order, positions, first-fit offers                       | `src/modules/waitlist/waitlistQueue.ts`                                                 |
| Waitlist lifecycle, offers on release                          | `src/modules/waitlist/waitlist.service.ts`                                              |
| One active entry per user and event (partial unique index)     | `src/modules/waitlist/persistence/waitlistEntry.model.ts`                               |

Decisions:

- **One strategy per event, stored as data.** `event.pricing.strategy` is a small discriminated union validated by Zod; `pricingStrategyFor` turns it into a strategy object. The `switch` is exhaustive, so adding a strategy type without handling it is a compile error. `FixedPricingStrategy` is a null object, so callers never branch on "is dynamic pricing on?". Events stored before Day 5 read back as `FIXED`.
- **Integers all the way.** Tier prices are minor units and adjustments are basis points; they add up (no compounding), the total is floored at 10 % of the base price and the result is rounded once, half up. Responses carry `basePrice`, `price` and the `adjustments`, so the client can show a breakdown and translate each line by its code.
- **Occupancy is live.** It is held + sold seats / capacity, counted on the seat-lock collection with the same filter as availability. The demand strategy finds its step with a binary search over the sorted thresholds.
- **The price is fixed at hold time.** `BookingService.hold` evaluates the strategy once; each booked seat keeps `basePrice` and `price`, so a buyer is not surprised at checkout if demand moves.
- **Best seats in O(S log k).** Each row is scanned once with a sliding window that keeps a running price sum; a window is a candidate only if its seats are free, match the buyer's filters and are not split by an aisle. Each window is scored in O(1) by centrality, row depth (the caller decides what "front" means per layout: one ranking from the stage for theatres, per stand for stadiums), normalised price, and a penalty for each single seat it would strand. The best window of each row goes through a size-k min-heap (`pushPop`), so the result is k genuinely different options without sorting every row. A brute-force cross-check runs in the tests on 200 random venues.
- **Suggestions are advice.** They do not lock anything; the buyer holds them through `POST /bookings`, which re-checks availability and price.
- **Waitlist as a heap built on demand.** Entries are documents; each operation loads an event's active entries and heapifies them in O(n) (Floyd), so every API instance agrees on the order without shared memory. The order is accessible needs first, then join time, then id (a total order, so it is the same on every run). Positions are an O(n) count, not a sort.
- **Offers on release.** `BookingService` publishes `seats.changed` with status `FREE` after a cancellation or expiry; the `WaitlistPromoter` observer (`src/modules/waitlist/WaitlistPromoter.ts`) calls `WaitlistService.promote`. Free seats = capacity − taken − seats promised to unexpired offers. Entries are popped in queue order; a group that does not fit is passed over (it keeps its place), so a smaller group behind it can use seats that would otherwise stay empty. An offer is a priority window (`WAITLIST_OFFER_TTL_MINUTES`), not a hold: the seat-lock rules stay the only thing that can reserve a seat. Each offer is published as `waitlist.offered`, which becomes a `WAITLIST_OFFER` notification.
- **Status-guarded updates.** Waitlist transitions are `findOneAndUpdate({ _id, status: from })`, so a buyer leaving and an offer being made cannot both apply. A partial unique index on `{ eventId, userId }` where `active: true` allows one live entry per user and event while keeping history.

## Real time, tickets and notifications

```
BookingService ──publish──▶ DomainEventBus ──▶ SeatStatusBroadcaster ──▶ SocketGateway ──▶ room event:<id>
CheckInService ─┘   │                       ├─▶ WaitlistPromoter ──▶ WaitlistService ──publish──┐
WaitlistService ────┘                       ├─▶ TicketIssuer ──▶ TicketService (issue / void)   │
                                            └─▶ NotificationDispatcher ◀────────────────────────┘
                                                      └─▶ NotificationService ──▶ SocketGateway ──▶ room user:<id>
```

- **Domain event bus (Observer).** `src/shared/events/DomainEventBus.ts` is a typed publish/subscribe bus. Each module declares its events (`booking.events.ts`, `ticket.events.ts`, `waitlist.events.ts`) and its services depend only on `DomainEventPublisher<TheirEvents>`; the composition root creates one bus for the union and subscribes the observers. `publish` awaits handlers in order (so tickets exist before the checkout response is sent) and contains failures: a broken observer is logged, never turned into an error for the request that caused the event.
- **Events.** `seats.changed` (`HELD` / `SOLD` / `FREE`, with seat ids), `booking.confirmed`, `booking.cancelled` (with the previous status), `booking.expired`, `tickets.issued`, `ticket.checkedIn`, `waitlist.offered`.
- **Socket.io gateway.** `src/realtime/SocketGateway.ts` attaches to the HTTP server at `/api/v1/realtime`. Anyone may `event:watch` an event's seat map (at most five at once per connection; ids are validated). A handshake with `auth.token` (an access token) also joins the private `user:<id>` room; an invalid or expired token is rejected with its error code so the client refreshes and reconnects. Messages: `seats:changed` (a delta without buyer ids) and `notification:new`. Clients apply deltas to the HTTP snapshot and reload the snapshot after a reconnect, so a missed message heals itself. Observers only see the `RealtimeBroadcaster` interface; tests use a recording fake. One instance broadcasts to its own connections; scaling out needs the Socket.io Redis adapter (deployment notes, Day 7).
- **Tickets.** One ticket per seat of a confirmed booking (`src/modules/tickets/`). Issuing is idempotent under a unique `(booking, seat)` index and retried on a short-code collision (unique `(event, shortCode)`); `GET /bookings/:id/tickets` re-runs it, so a missed observer heals on the next read. Cancelling a confirmed booking voids its unused tickets.
- **QR codes.** The QR payload is `ES1.<ticketId>.<signature>`: an HMAC-SHA256 (truncated to 128 bits, base64url) with `TICKET_SIGNING_SECRET`, compared in constant time (`security/TicketCodec.ts`). A forged code fails before any lookup and a ticket id alone gets nobody in. The PNG is rendered by `QrCodeRenderer` behind the `TicketQrRenderer` interface and only returned to the holder (`Cache-Control: private, no-store`). Short codes (10 Crockford base32 characters, shown `XXXXX-XXXXX`) are the typed fallback; input is normalised (case, spaces, dashes, O→0, I/L→1).
- **Check-in.** `POST /events/:id/check-in { code }` for the event's organizer or an admin, from `CHECK_IN_OPENS_HOURS_BEFORE` before the start until the end (a `timeWindow` check). Admission is a conditional update `VALID → CHECKED_IN`, so two scanners at two doors can never admit the same ticket. Each rejection has its own code: `TICKET_INVALID`, `TICKET_NOT_FOUND`, `TICKET_WRONG_EVENT`, `TICKET_ALREADY_CHECKED_IN` (with the time), `TICKET_VOID`, `CHECK_IN_CLOSED` (with the window). Responses include door totals.
- **Notifications.** Stored as a type plus plain parameters (never a sentence), so the web app renders them in the reader's language: `BOOKING_CONFIRMED`, `BOOKING_CANCELLED` (confirmed bookings only; releasing your own hold is not news), `HOLD_EXPIRED`, `WAITLIST_OFFER`, `TICKET_CHECKED_IN`. Each is pushed to the user's open tabs and kept for 90 days (TTL index); the feed returns `meta.unread` for the badge.

## API reference (OpenAPI)

- `src/docs/openapi.ts` builds an OpenAPI 3.1 document once at start-up; `src/docs/docs.routes.ts` serves it at `/api/docs/openapi.json` and Swagger UI at `/api/docs` (same origin, so the default Helmet CSP holds).
- **No drift by construction**: request bodies and query parameters come from the Zod schemas the controllers validate with (`src/docs/jsonSchema.ts`, `z.toJSONSchema` with `io: 'input'`, dates as `date-time`). Response shapes mirror the public types.
- **Error contract**: each operation lists the `error.code`s it can return, grouped by their HTTP status from `ERROR_HTTP_STATUS`; validation, auth and role errors are added from the operation's access level.
- `tests/integration/openapi.test.ts` validates the document with `@apidevtools/swagger-parser`, checks that every `ErrorCode` is documented, and calls every documented operation to prove it is routed.

## Deployment

```mermaid
flowchart LR
  B[Browser] --> V[Vercel: Angular build<br/>rewrite /api → API]
  B -.->|Socket.io| API
  V --> API[API container<br/>Dockerfile, non-root]
  API --> M[(MongoDB Atlas)]
  R[Release step:<br/>syncIndexes.js] --> M
```

- `Dockerfile`: multi-stage (deps → build → runtime), production dependencies only, runs as `node`, `HEALTHCHECK` on readiness. One-off tasks run from the same image (`node dist/scripts/syncIndexes.js`, `seedAdmin.js`, `seedDemo.js`).
- `docker-compose.yml`: MongoDB, a one-shot `indexes` job, the API (starts after the job succeeds) and the web app (unprivileged nginx serving the build and proxying `/api` with WebSocket upgrades). The `Stack` workflow runs it in CI and books seats through the proxy.
- Production notes (Atlas, container hosts, Vercel rewrites vs. a sibling API subdomain, cookies, scaling out with the Socket.io Redis adapter): [DEPLOYMENT.md](DEPLOYMENT.md).

## Design patterns

| Pattern                                                          | Where                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Status              |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| Singleton (DB connection only)                                   | `src/infrastructure/database/MongoConnection.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Implemented (Day 1) |
| Dependency injection / composition root                          | `src/container.ts` (`ContainerOverrides` lets the end-to-end test swap in a controllable clock and a cheap password hasher)                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Implemented (Day 1) |
| Repository                                                       | `src/modules/users/user.repository.ts` → `persistence/MongoUserRepository.ts`; `src/modules/auth/refreshToken.repository.ts` → `persistence/MongoRefreshTokenRepository.ts`; `src/modules/venues/venue.repository.ts`, `src/modules/events/event.repository.ts`, `src/modules/bookings/booking.repository.ts`, `src/modules/bookings/seatLock.repository.ts`, `src/modules/waitlist/waitlist.repository.ts`, `src/modules/tickets/ticket.repository.ts` and `src/modules/notifications/notification.repository.ts` → `persistence/Mongo*Repository.ts` (in-memory fakes in `tests/helpers/`) | Implemented (Day 2) |
| Factory (venue / seat-map layouts)                               | `src/modules/venues/layouts/SeatLayoutFactory.ts` (builders: `TheaterLayoutBuilder.ts`, `StadiumLayoutBuilder.ts`, `FlatLayoutBuilder.ts`)                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Implemented (Day 3) |
| State (booking lifecycle Held → Confirmed → Cancelled / Expired) | `src/modules/bookings/state/` (`BookingState.ts` base, `HeldState.ts`, `ConfirmedState.ts`, `CancelledState.ts`, `ExpiredState.ts`, lookup in `index.ts`); applied by `src/modules/bookings/booking.service.ts`                                                                                                                                                                                                                                                                                                                                                                              | Implemented (Day 4) |
| Strategy (pricing)                                               | `src/modules/pricing/strategies/` (`PricingStrategy.ts` interface; `FixedPricingStrategy.ts`, `DemandPricingStrategy.ts`, `EarlyBirdPricingStrategy.ts`, `LastMinutePricingStrategy.ts`; selected per event by `pricingStrategyFor` in `index.ts`); used by `src/modules/pricing/pricing.service.ts`                                                                                                                                                                                                                                                                                         | Implemented (Day 5) |
| Observer (real-time seat events)                                 | `src/shared/events/DomainEventBus.ts` (subject); observers `src/realtime/SeatStatusBroadcaster.ts` → `src/realtime/SocketGateway.ts`, `src/modules/tickets/TicketIssuer.ts`, `src/modules/notifications/NotificationDispatcher.ts`, `src/modules/waitlist/WaitlistPromoter.ts`; subscribed in `src/container.ts`                                                                                                                                                                                                                                                                             | Implemented (Day 6) |

## Data structures and algorithms

Each lives in its own pure, unit-tested module under `src/algorithms/`.

| Algorithm                                       | Module                         | Status                                                                      |
| ----------------------------------------------- | ------------------------------ | --------------------------------------------------------------------------- |
| LRU cache (hash map + doubly linked list, TTL)  | `src/algorithms/lruCache.ts`   | Implemented (Day 3): event-page cache in `EventService`                     |
| Interval / time-window checks for hold expiry   | `src/algorithms/timeWindow.ts` | Implemented (Day 4): hold windows in `BookingService` and the State objects |
| Sliding-window best adjacent seats with scoring | `src/algorithms/bestSeats.ts`  | Implemented (Day 5): `BestSeatsService` (`GET /events/:id/best-seats`)      |
| Binary min-heap priority queue (waitlist)       | `src/algorithms/minHeap.ts`    | Implemented (Day 5): waitlist order and offers, top-k best seats            |

## Testing

- `tests/e2e/bookingFlow.mongo.test.ts` - the production wiring (`createContainer`) on a real HTTP server and MongoDB: sign-up and refresh-token reuse detection, organizer venue and event, a Socket.io watcher receiving `HELD` then `SOLD`, two buyers racing for overlapping seats (exactly one wins), checkout, QR tickets, notifications, cancellation voiding tickets, the background sweep expiring an abandoned hold, and two door scanners racing for one ticket.
- `tests/integration/openapi.test.ts` - the API reference is valid OpenAPI 3.1 and every documented operation is routed.
- `.github/workflows/stack.yml` - builds both images, runs docker compose and smoke-tests a booking through the web app's proxy.

- `tests/unit/**` - pure logic with fakes (`tests/helpers/fakes.ts`).
- `tests/integration/app.test.ts` - the real Express app through Supertest.
- `tests/integration/auth.test.ts` - the whole auth flow over HTTP (cookies, rotation, reuse, roles) with in-memory repositories.
- `tests/integration/catalog.test.ts` - venues and events over HTTP: organizer lifecycle, visibility of drafts, filters, pagination, schedule conflicts.
- `tests/integration/bookings.test.ts` - the booking flow over HTTP: seat map, hold, conflicts, checkout, expiry, cancellation, privacy.
- `tests/integration/seating.test.ts`, `tests/integration/waitlist.test.ts` - live price lists, best-seat suggestions, and the waitlist from joining to an automatic offer after a cancellation.
- `tests/integration/realtime.test.ts` - a real Socket.io server and client: event rooms, unwatch, the watch cap, private user rooms, and handshake rejection.
- `tests/integration/tickets.test.ts`, `tests/integration/notifications.test.ts` - tickets issued at checkout, QR codes, check-in rejections, and notifications for checkout and waitlist offers over HTTP.
- `tests/integration/*.mongo.test.ts` - repository guarantees on a real MongoDB (CI service container): single-sale seat locks, one active waitlist entry, idempotent ticket issuing, unique short codes, single admission under racing scans, notification read state.
- `tests/unit/algorithms/*` - the heap against a reference on 5 000 random operations and an O(n) heapify bound; best seats against a brute-force search on 200 random venues, plus aisles, stranded seats, ties and filters.
- `tests/integration/mongo.test.ts`, `tests/integration/auth.mongo.test.ts`, `tests/integration/catalog.mongo.test.ts`, `tests/integration/bookings.mongo.test.ts`, `tests/integration/waitlist.mongo.test.ts` - run against a real MongoDB when `MONGODB_URI` is set (the CI service container): unique indexes, atomic rotation under concurrency, TTL index, catalogue filters/sorts, the venue overlap query, and for bookings: 25 buyers racing for one seat, overlapping multi-seat requests, expired-hold takeover, all-or-nothing sales, version-checked transitions and the end-to-end hold + checkout race.
