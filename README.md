# EventSeat API

[![CI](https://github.com/Alyeldin22/eventseat-api/actions/workflows/ci.yml/badge.svg)](https://github.com/Alyeldin22/eventseat-api/actions/workflows/ci.yml)

REST API for **EventSeat**, an event-ticketing platform with seat maps, race-free seat holds, waitlists and dynamic pricing. The Angular client lives in [eventseat-web](https://github.com/Alyeldin22/eventseat-web).

> Work in progress - built in 7 daily steps. See [ROADMAP.md](ROADMAP.md) and [PROGRESS.md](PROGRESS.md).

## Tech stack

Node.js 22 · Express 5 · TypeScript (strict) · MongoDB + Mongoose · Zod · pino · Vitest + Supertest · GitHub Actions

## Getting started

```bash
nvm use                 # Node 22
npm install
cp .env.example .env    # adjust MONGODB_URI if needed
docker run -d -p 27017:27017 --name eventseat-mongo mongo:7   # or use a local MongoDB
npm run dev
```

Check it: `curl http://localhost:4000/api/v1/health/ready`

| Variable | Default | Notes |
| --- | --- | --- |
| `MONGODB_URI` | - | required |
| `JWT_ACCESS_SECRET` | - | required, at least 32 characters |
| `ACCESS_TOKEN_TTL_SECONDS` | `900` | 60-3600 |
| `REFRESH_TOKEN_TTL_DAYS` | `7` | 1-90 |
| `COOKIE_SAME_SITE` | `strict` | use `none` (with `COOKIE_SECURE=true`) when web and API are on different sites |
| `COOKIE_SECURE` | `true` in production | |
| `CORS_ORIGINS` | `http://localhost:4200` | comma-separated |

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Start with reload (tsx watch) |
| `npm run build` / `npm start` | Compile to `dist/` and run |
| `npm run user:role -- <email> <ROLE>` | Grant a role (bootstraps the first admin) |
| `npm run lint` / `npm run typecheck` | ESLint (type-aware) / `tsc --noEmit` |
| `npm test` / `npm run test:coverage` | Vitest unit + integration tests |

## API conventions

- Base path: `/api/v1`
- Success: `{ "success": true, "data": ..., "meta"?: ... }`
- Error: `{ "success": false, "error": { "code": "VALIDATION_ERROR", "message": "...", "details"?: ..., "requestId"?: "..." } }`
- Every response carries an `x-request-id` header.

| Endpoint | Description |
| --- | --- |
| `GET /api/v1/health/live` | Liveness |
| `GET /api/v1/health/ready` | Readiness (MongoDB ping); `503` when not ready |
| `POST /api/v1/auth/register` | Create an `ATTENDEE` or `ORGANIZER` account; returns the user + access token, sets the refresh cookie |
| `POST /api/v1/auth/login` | Sign in (rate-limited: 10 per 15 min per IP) |
| `POST /api/v1/auth/refresh` | Rotate the refresh cookie, get a new access token (needs `X-Requested-With`) |
| `POST /api/v1/auth/logout` | End this session family and clear the cookie (needs `X-Requested-With`) |
| `POST /api/v1/auth/logout-all` | Bearer · sign out on every device |
| `GET /api/v1/auth/me` | Bearer · current user |
| `GET /api/v1/users/:id` | Bearer + `ADMIN` · read a user |
| `PATCH /api/v1/users/:id/role` | Bearer + `ADMIN` · change a role (admins cannot demote themselves) |

### Authentication

- **Access token**: HS256 JWT (15 min, `iss`/`aud` checked, only HS256 accepted), sent as `Authorization: Bearer <token>`. Implemented on `node:crypto` (`src/shared/security/jwt.ts`).
- **Refresh token**: 256-bit opaque value in an `httpOnly`, `SameSite`, path-scoped cookie (`es_refresh`, `Path=/api/v1/auth`). Only its SHA-256 hash is stored.
- **Rotation with reuse detection**: every refresh retires the old token and issues a new one in the same *family*. Presenting a retired token (a stolen or replayed cookie) revokes the whole family, so both the thief and the victim must sign in again. Rotation is a compare-and-set, so two concurrent refreshes cannot both win.
- **Passwords**: scrypt (N=2^17, r=8, p=1) with per-hash salt and constant-time comparison; unknown emails still pay for a hash so timing does not reveal accounts.
- **Roles**: `ADMIN`, `ORGANIZER`, `ATTENDEE`; `authenticate` + `requireRole(...)` middleware. The first admin is promoted with `npm run user:role -- <email> ADMIN`.

## Architecture

Routes → controllers → services → repositories → Mongoose models, wired by constructor injection in [`src/container.ts`](src/container.ts). Details, design patterns and algorithms: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

```
src/
  config/           env validation
  infrastructure/   MongoDB connection (Singleton)
  middleware/       request context, auth + role guard, rate limit, CSRF header, 404, errors
  modules/<feature> routes · controller · service · schemas · types · model · repository
  scripts/          CLI tasks (grant a role)
  shared/           errors, http (envelope, validation, cookies), logger, security, time, utils
  app.ts            Express app factory
  container.ts      composition root
  server.ts         bootstrap + graceful shutdown
tests/              unit/ · integration/ · helpers/
```

## Contributing

Commits follow [Conventional Commits](https://www.conventionalcommits.org/) (enforced by commitlint). Husky runs lint-staged before each commit.

## License

MIT
