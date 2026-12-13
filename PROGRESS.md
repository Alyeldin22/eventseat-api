# Progress log

## 2026-12-13 - Day 7: polish and ship

**Built**

- API: end-to-end test of the whole booking journey on the production container (`createContainer`, now with clock and password-hasher overrides), a real HTTP server, Socket.io and MongoDB: sign-up and refresh-token reuse detection, venue and event, two buyers racing for overlapping seats, live `HELD`/`SOLD` pushes, checkout, QR tickets, notifications, cancellation, background hold expiry and two scanners racing at the door.
- OpenAPI 3.1 reference at `/api/docs` (Swagger UI) and `/api/docs/openapi.json`: request bodies and query parameters generated from the controllers' Zod schemas, every operation with its exact error codes; validated in tests, and every documented operation proven to be routed.
- Docker: multi-stage non-root API image with a readiness healthcheck; `docker-compose.yml` with MongoDB, a one-shot index job, the API and the web app. New `Stack` workflow builds both images, runs compose and books seats through the web proxy.
- Deployment notes (`docs/DEPLOYMENT.md`): Vercel for the web app, the API on a container host with MongoDB Atlas, why not serverless, cookies and CORS per topology, scaling out (Redis adapter, sticky sessions), production checklist.
- READMEs completed: architecture and booking sequence diagrams, pattern and algorithm index with links, testing overview, screenshots list (API reference screenshot included). Both repos released as 1.0.0.
- Web: Dockerfile with unprivileged nginx (SPA fallback, long-lived caching for hashed files, security headers, `/api` and WebSocket proxy) smoke-tested in CI; `vercel.json`; Socket.io falls back to long-polling behind proxies that cannot upgrade.

**Next**: the 7-day roadmap is complete. Possible follow-ups: deploy (Vercel + a container host + Atlas), the Socket.io Redis adapter for several API instances, payments, and Playwright UI tests.

## 2026-12-12 - Day 6: real time, QR tickets, check-in and notifications

**Built**

- API: typed in-process domain event bus (`src/shared/events/DomainEventBus.ts`, Observer pattern). `BookingService`, `WaitlistService`, `TicketService` and `CheckInService` publish their own events; observers are wired in `src/container.ts`. The waitlist now listens to freed seats through it.
- Socket.io gateway (`src/realtime/SocketGateway.ts`) on `/api/v1/realtime`: public per-event seat rooms (validated ids, capped per connection), private user rooms for connections with a valid access token, handshake rejected with the token error code. `SeatStatusBroadcaster` pushes seat deltas without buyer ids. Tested with a real Socket.io server and client.
- Tickets: one per seat on checkout (`TicketIssuer` observer), idempotent under a unique (booking, seat) index, retried on short-code collisions, voided when a confirmed booking is cancelled. HMAC-signed QR payloads (`ES1.<id>.<sig>`, constant-time check) rendered as PNG, plus Crockford base32 short codes. `GET /tickets/mine`, `GET /tickets/:id`, `GET /bookings/:id/tickets` (heals a missed issue).
- Check-in: `POST /events/:id/check-in` for the event's organizer or admins inside the door window (`CHECK_IN_OPENS_HOURS_BEFORE`), atomic `VALID → CHECKED_IN` so a ticket is admitted once even with racing scanners, a distinct error code per rejection, and door totals at `GET /events/:id/check-in`.
- Notifications: stored as type + parameters (translated by the client), pushed to the user's room, 90-day TTL; booking confirmed / cancelled, hold expired, waitlist offer, ticket checked in. Feed with unread count, mark read / all read.
- New required setting `TICKET_SIGNING_SECRET` (must differ from the JWT secret); `db:indexes` covers tickets and notifications. Unit, HTTP, Socket.io and real-MongoDB tests for all of it.
- Web: shared `RealtimeService` (lazy connection, ref-counted seat feeds, token refresh on handshake rejection, re-join and snapshot reload after reconnect); the seat map applies live deltas and drops picks someone else takes; my tickets and a ticket page with the QR code; organizer check-in screen (typed, hardware-scanner and camera scanning, translated rejection reasons, door totals); live notification bell and page. All copy in English and Arabic.

**Next (Day 7)**: polish and ship - booking-flow integration tests against real MongoDB, OpenAPI docs at `/api/docs`, Dockerfiles and docker-compose (api, web, mongo), deployment notes (Vercel for the web app, the API on a container host or serverless with MongoDB Atlas, the Socket.io Redis adapter for more than one instance), complete READMEs with architecture diagrams and screenshots.

## 2026-12-11 - Day 5: algorithms, dynamic pricing and the waitlist

**Built**

- API: binary min-heap priority queue (`src/algorithms/minHeap.ts`) with O(n) Floyd heapify, `pushPop` for top-k and comparator helpers for stable tie-breaking; tested against a reference on 5 000 random operations.
- Best adjacent seats (`src/algorithms/bestSeats.ts`): one sliding window per row with a running price sum, aisle-aware, scored by centrality, row depth, normalised price and a penalty for stranded single seats; the best block of each row goes through a size-k heap. Cross-checked against brute force on 200 random venues.
- Dynamic pricing with the Strategy pattern (`src/modules/pricing/`): fixed, demand-based (binary search over occupancy steps), early-bird and last-minute strategies chosen per event and stored as a validated discriminated union; integer money math in basis points with a 10 % floor. Holds fix the live price per seat and keep the base price.
- `GET /events/:id/pricing` (live price list with adjustments) and `GET /events/:id/best-seats?quantity=N` (seat-map adapter with per-layout row depth, category and budget filters).
- Waitlist (`src/modules/waitlist/`): join / leave / my place / organizer queue / manual promote. The queue is heapified on demand (accessible needs first, then FIFO); released seats are offered first-fit to the front of the queue for `WAITLIST_OFFER_TTL_MINUTES`, triggered by a seat-release listener on `BookingService`. Partial unique index for one active entry per user and event; status-guarded transitions. Real-MongoDB tests for the repository.
- Web: live price list with struck base prices, adjustment badges and a translated rule note; "find the best seats for N people" finder that puts a suggestion on the seat map; live-priced selection with savings or surcharge; base price at checkout; waitlist panel with position and offers; organizer pricing-rule form (percent fields, editable demand steps with an order validator). All copy in English and Arabic.

**Next (Day 6)**: real time and tickets - Socket.io seat-status broadcasting (Observer), QR ticket generation, organizer check-in endpoint, notifications (including waitlist offers); Angular live seat-map updates, my tickets page with QR, organizer check-in screen.

## 2026-12-10 - Day 4: booking core

**Built**

- API: half-open time-window helpers for hold expiry (`src/algorithms/timeWindow.ts`).
- Booking lifecycle with the State pattern: `HeldState`, `ConfirmedState`, `CancelledState`, `ExpiredState` decide which actions are legal and return a transition (status patch + seat effect); the same objects produce the `actions` list in responses.
- Race-free seat holds: one lock per `(event, seat)` under a unique index, taken with a conditional upsert that only matches free seats or expired holds; multi-seat holds and sales are all-or-nothing.
- Optimistic concurrency on bookings: version-checked status changes; the loser of a race re-reads and gets the error for the new state.
- `BookingService`: hold (price fixed per seat, hold clamped to the event start, one running hold per event), checkout, release/cancel with a cut-off, lazy expiry on read, batch expiry sweep and live seat availability.
- `HoldExpiryJob`: background sweep with non-overlapping ticks, batch draining, started and stopped with the server.
- Endpoints: `POST /bookings`, `GET /bookings/mine`, `GET /bookings/:id`, `POST /bookings/:id/confirm|cancel`, `GET /events/:id/seats`; `meta.serverTime` on booking responses. New error codes and env settings (`HOLD_*`, `BOOKING_CANCELLATION_CUTOFF_HOURS`).
- `npm run db:indexes` to create the load-bearing indexes in production (where `autoIndex` is off).
- Tests: State objects, time windows, service and job units, HTTP flow, and real-MongoDB tests (25 buyers racing for one seat, overlapping multi-seat holds, expired-hold takeover, all-or-nothing sales, versioned transitions, end-to-end hold + checkout race).
- Web: bookings API client and `ServerClock`; interactive SVG seat map with checkbox semantics, roving tabindex and geometry-based arrow keys (Home/End follow the reading direction in Arabic); seat selection page with live availability, price summary and conflict handling; checkout page with a server-synced countdown (Arabic digits), confirm and release; my bookings page with status filter; header link; all copy in English and Arabic.

**Next (Day 5)**: algorithms - best adjacent seats for a group (sliding window per row with centrality and price scoring), waitlist on a binary min-heap, dynamic pricing strategies per event; Angular "find best seats for N people" and price breakdown.

## 2026-12-09 - Day 3: venues and events

**Built**

- API: O(1) LRU cache (hash map + doubly linked list, optional TTL, hit/miss stats) in `src/algorithms/lruCache.ts`.
- Venues: theatre, stadium and flat seat maps generated by `SeatLayoutFactory` and one builder per layout type (rows, curved/polar coordinates, Premium/VIP/Accessible seats); per-type Zod validation; create, preview, list, get and safe delete (`VENUE_IN_USE`).
- Events: organizer CRUD with draft → published → cancelled rules, venue double-booking check (`EVENT_SCHEDULE_CONFLICT`), venue snapshot and `priceFrom` denormalised for lists, prices in minor units, public catalogue with regex-safe search, category/city/date/price filters, five sorts and pagination meta; event pages served from the LRU cache and invalidated on every write; drafts visible only to their organizer and admins (`optionalAuthenticate`).
- `npm run seed:demo` for sample venues and events. Unit, HTTP and real-MongoDB tests for all of it.
- Web: paged/PATCH/DELETE API client, money pipe (Arabic digits), URL-driven event list with debounced search, category chips, sort and pagination; event details with per-seat-type prices and an SVG seat map preview; organizer dashboard (status filters, publish / cancel / delete), event form (create/edit, cross-field dates, tiered prices, conflict message) and venue form with live capacity preview. All copy in English and Arabic.

**Next (Day 4)**: booking core - seat holds with TTL, optimistic concurrency so a seat can never be sold twice, State pattern for the booking lifecycle, background hold expiry; Angular interactive seat map (keyboard accessible, RTL-aware), hold countdown and checkout.

## 2026-12-09 - Day 2: authentication and roles

**Built**

- API: user module (domain types, Mongoose model, `UserRepository` interface + Mongo implementation).
- scrypt password hashing (self-describing format), opaque refresh tokens stored as SHA-256 hashes, HS256 JWT access tokens with issuer/audience checks.
- `AuthService`: register, login (constant-time for unknown emails), refresh-token rotation with family-wide reuse detection, atomic rotation so concurrent refreshes cannot both win, logout.
- `authenticate`, `requireRole` and per-IP rate-limit middleware; `/auth/*` routes with an httpOnly refresh cookie; admin-only `PATCH /users/:id/role`; `npm run seed:admin`.
- Tests: unit tests for every piece, a full HTTP auth flow, and repository tests against real MongoDB in CI. Fixed the Day 1 lint failure and added lockfiles, so CI is green.
- Web: auth API client and signal store (access token in memory only, single-flight refresh), interceptor that refreshes once on `TOKEN_EXPIRED` and replays the request, `authGuard` / `guestGuard` / `roleGuard`, translated login and register pages (EN/AR, RTL), account, organizer and 403 pages, auth-aware header.

**Next (Day 3)**: venues and events - Factory-generated seat layouts (theater, stadium, flat), organizer event CRUD, LRU cache for hot event reads, pagination and search; Angular event list, details and organizer event form.

## 2026-12-07 - Day 1: scaffolding

**Built**

- API: strict TypeScript (NodeNext ESM), ESLint (type-aware) + Prettier, commitlint + Husky + lint-staged.
- Zod-validated environment (`src/config/env.ts`) that lists every bad variable and fails fast.
- pino logger with secret redaction, request-id middleware with per-request child logger and access log.
- Error model: `AppError` + stable `ErrorCode`s, one error-handling middleware, `{ success, data, meta? }` / `{ success: false, error }` envelope.
- Health module: `GET /api/v1/health/live` and `GET /api/v1/health/ready` (MongoDB ping with timeout, 503 when down).
- Singleton `MongoConnection`, composition root in `src/container.ts`, graceful shutdown.
- Tests: unit tests for env, errors, validation, timeout, health service; Supertest integration tests; real-MongoDB tests in CI.
- CI: lint, typecheck, test (MongoDB 7 service container), build.
- Web (eventseat-web): Angular standalone app with Tailwind, Transloco EN/AR with RTL switcher, core/shared/features layout, HTTP interceptors, CI.

**Next (Day 2)**: auth - register/login, JWT access tokens, rotating httpOnly refresh tokens with reuse detection, roles and role guard; Angular login/register pages, auth signal store, guards and token-refresh interceptor.
