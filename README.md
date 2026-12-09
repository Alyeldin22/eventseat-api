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
cp .env.example .env    # set JWT_ACCESS_SECRET (32+ chars) and MONGODB_URI
docker run -d -p 27017:27017 --name eventseat-mongo mongo:7   # or use a local MongoDB
npm run dev
```

Check it: `curl http://localhost:4000/api/v1/health/ready`

Create the first admin (idempotent; promotes the account if it already exists):

```bash
ADMIN_EMAIL=admin@example.com ADMIN_PASSWORD='ChangeMe123' npm run seed:admin
```

## Scripts

| Script                               | What it does                                                              |
| ------------------------------------ | ------------------------------------------------------------------------- |
| `npm run dev`                        | Start with reload (tsx watch)                                             |
| `npm run build` / `npm start`        | Compile to `dist/` and run                                                |
| `npm run lint` / `npm run typecheck` | ESLint (type-aware) / `tsc --noEmit`                                      |
| `npm test` / `npm run test:coverage` | Vitest unit + integration tests                                           |
| `npm run seed:admin`                 | Create or promote the admin account from `ADMIN_EMAIL` / `ADMIN_PASSWORD` |

## API conventions

- Base path: `/api/v1`
- Success: `{ "success": true, "data": ..., "meta"?: ... }`
- Error: `{ "success": false, "error": { "code": "VALIDATION_ERROR", "message": "...", "details"?: ..., "requestId"?: "..." } }`
- Every response carries an `x-request-id` header.

| Endpoint                       | Description                                                            |
| ------------------------------ | ---------------------------------------------------------------------- |
| `GET /api/v1/health/live`      | Liveness                                                               |
| `GET /api/v1/health/ready`     | Readiness (MongoDB ping); `503` when not ready                         |
| `POST /api/v1/auth/register`   | Create an `ATTENDEE` or `ORGANIZER` account and sign in (rate limited) |
| `POST /api/v1/auth/login`      | Sign in (rate limited)                                                 |
| `POST /api/v1/auth/refresh`    | Rotate the refresh cookie, get a new access token                      |
| `POST /api/v1/auth/logout`     | Revoke the session and clear the cookie                                |
| `GET /api/v1/auth/me`          | Current user (Bearer token)                                            |
| `PATCH /api/v1/users/:id/role` | Change a user's role (`ADMIN` only)                                    |

## Authentication

- **Access token**: short-lived JWT (HS256 pinned, issuer + audience checked, 15 min by default), sent as `Authorization: Bearer ...`. The web app keeps it in memory only.
- **Refresh token**: random 48-byte opaque string in an `httpOnly`, `SameSite` cookie scoped to `/api/v1/auth`. Only its SHA-256 hash is stored.
- **Rotation with reuse detection**: every refresh revokes the presented token and issues a new one in the same _family_. Presenting an already-rotated token revokes the whole family (`REFRESH_TOKEN_REUSED`), so a stolen token stops working for both parties. The revoke is a single conditional update, so two parallel refreshes with one token cannot both succeed.
- **Passwords**: scrypt (Node built-in) with a per-password salt in a self-describing `scrypt$N$r$p$salt$hash` format; login spends the same time whether or not the email exists.
- **Roles**: `ADMIN`, `ORGANIZER`, `ATTENDEE`; `requireRole(...)` middleware after `authenticate`. Visitors can't sign themselves up as `ADMIN`, and admins can't change their own role.

## Architecture

Routes → controllers → services → repositories → Mongoose models, wired by constructor injection in [`src/container.ts`](src/container.ts). Details, design patterns and algorithms: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

```
src/
  config/           env validation
  infrastructure/   MongoDB connection (Singleton)
  middleware/       request context, auth, role guard, rate limit, 404, error handler
  modules/<feature> routes · controller · service · repository · types · persistence/
  scripts/          one-off CLI scripts (seed:admin)
  shared/           errors, http envelope + validation, logger, time, utils
  app.ts            Express app factory
  container.ts      composition root
  server.ts         bootstrap + graceful shutdown
tests/              unit/ · integration/ · helpers/
```

## Contributing

Commits follow [Conventional Commits](https://www.conventionalcommits.org/) (enforced by commitlint). Husky runs lint-staged before each commit.

## License

MIT
