# Progress log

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
