# Progress log

## 2026-12-08 - Day 2: authentication

**Built**

- API: users with roles (`ADMIN`, `ORGANIZER`, `ATTENDEE`; admin is never self-service), scrypt password hashing, HS256 JWT access tokens on `node:crypto`, opaque refresh tokens in an httpOnly path-scoped cookie with rotation, token families and reuse detection (compare-and-set rotation, family revocation), logout and logout-everywhere.
- API: `authenticate` and `requireRole(...)` middleware, admin-only role management (`PATCH /users/:id/role`), CSRF header guard on cookie endpoints, sliding-window rate limiting on login/register, `npm run user:role` to bootstrap the first admin, new stable error codes.
- API tests: unit tests for JWT, hasher, rate limiter, cookies, middleware and services; Supertest flow tests (register → login → refresh → reuse → logout); real-MongoDB repository tests in CI.
- Web: `AuthStore` (signals, in-memory access token, single-flight refresh), token-refresh interceptor, `authGuard` / `guestGuard` / `roleGuard`, silent session restore, translated login/register pages with accessible validation, account page, organizer placeholder, header user area, Intl date pipe; English and Arabic strings for everything.

**Next (Day 3)**: venues with sections/rows/seats built by a layout Factory (theater, stadium, flat), event CRUD for organizers, LRU cache for hot event reads, pagination and search; Angular event list, details and organizer event form.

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
