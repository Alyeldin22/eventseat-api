# Progress log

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
