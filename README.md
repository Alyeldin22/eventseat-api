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

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Start with reload (tsx watch) |
| `npm run build` / `npm start` | Compile to `dist/` and run |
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

## Architecture

Routes → controllers → services → repositories → Mongoose models, wired by constructor injection in [`src/container.ts`](src/container.ts). Details, design patterns and algorithms: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

```
src/
  config/           env validation
  infrastructure/   MongoDB connection (Singleton)
  middleware/       request context, 404, error handler
  modules/<feature> routes · controller · service · types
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
