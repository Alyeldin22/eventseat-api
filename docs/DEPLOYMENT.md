# Deploying EventSeat

EventSeat is two deployables: the Angular app (static files) and the API (a long-running Node.js process with Socket.io and a background job), plus MongoDB.

## Recommended production setup

```mermaid
flowchart LR
  B[Browser] -->|"app.example.com"| V[Vercel<br/>Angular static build]
  V -->|"rewrite /api/*"| A[API container<br/>Render · Fly.io · Railway · Cloud Run]
  B -.->|"Socket.io (WebSocket or long-polling)"| A
  A --> M[(MongoDB Atlas<br/>replica set)]
```

| Piece   | Where                                                          | Why                                                                                                        |
| ------- | -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Web app | Vercel (`vercel.json` in eventseat-web)                        | Static files on a CDN, preview deploys per pull request, SPA fallback                                      |
| API     | Any container host that runs the `Dockerfile` in this repo     | Socket.io needs long-lived connections and the hold-expiry job needs a process that stays up               |
| MongoDB | MongoDB Atlas (M0 is enough for a demo, M10+ for real traffic) | Managed replica set, backups; the seat-lock guarantees rely only on unique indexes and conditional updates |

### Why not Vercel serverless for the API?

It would mostly work, but it would lose two things:

- **Socket.io.** Serverless functions cannot keep WebSocket connections open, so live seat maps and notification pushes would stop. (The web app would still be correct: it polls availability while the socket is down.)
- **The hold-expiry job.** `HoldExpiryJob` is a `setInterval` in the server process. Holds are also expired lazily on every read and taken over at the lock level, so correctness would not suffer, but the seat map would show stale holds until someone touches them. On serverless you would replace the job with a Vercel Cron calling a protected endpoint.

A container host keeps the code as is, so that is the recommended path.

## 1. MongoDB Atlas

1. Create a cluster and a database user with `readWrite` on the `eventseat` database.
2. Network access: allow the API host's egress IPs (or `0.0.0.0/0` for a quick demo, with a strong password).
3. Copy the connection string: `mongodb+srv://<user>:<password>@<cluster>/eventseat?retryWrites=true&w=majority`.

## 2. The API (container host)

Build from the repository's `Dockerfile` (Node 22 Alpine, runs as `node`, `HEALTHCHECK` on `/api/v1/health/ready`).

| Setting                    | Value                                                                     |
| -------------------------- | ------------------------------------------------------------------------- |
| Health check path          | `/api/v1/health/ready` (liveness: `/api/v1/health/live`)                  |
| Port                       | `4000` (or whatever `PORT` says)                                          |
| Release / pre-deploy step  | `node dist/scripts/syncIndexes.js` (production runs with `autoIndex` off) |
| First admin (once)         | `ADMIN_EMAIL=… ADMIN_PASSWORD=… node dist/scripts/seedAdmin.js`           |
| Demo data (optional, once) | `DEMO_ORGANIZER_PASSWORD=… node dist/scripts/seedDemo.js`                 |

Environment:

| Variable                                    | Production value                                                                                           |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`                                  | `production`                                                                                               |
| `MONGODB_URI`                               | the Atlas `mongodb+srv://…` string                                                                         |
| `JWT_ACCESS_SECRET`                         | 48 random bytes, base64url (see `.env.example`)                                                            |
| `TICKET_SIGNING_SECRET`                     | another 48 random bytes; must differ from the JWT secret                                                   |
| `CORS_ORIGINS`                              | the web app's origin, e.g. `https://app.example.com` (only needed when the browser calls the API directly) |
| `COOKIE_SECURE`                             | `true` (the default in production)                                                                         |
| `COOKIE_SAME_SITE`                          | `strict` when the browser sees one site (rewrite or sibling subdomains); `none` for unrelated domains      |
| `LOG_LEVEL`                                 | `info`                                                                                                     |
| `HOLD_*`, `WAITLIST_*`, `CHECK_IN_*`, cache | defaults are sensible; see `.env.example`                                                                  |

The process validates every variable at start-up and exits with a list of problems, so a bad deploy fails its health check instead of serving errors.

**Render** (example): New → Web Service → this repo → Runtime _Docker_; Health Check Path `/api/v1/health/ready`; Pre-Deploy Command `node dist/scripts/syncIndexes.js`; add the variables above.

**Fly.io** (example `fly.toml` excerpt):

```toml
[deploy]
  release_command = "node dist/scripts/syncIndexes.js"

[http_service]
  internal_port = 4000
  force_https = true

  [[http_service.checks]]
    path = "/api/v1/health/ready"
    interval = "15s"
    timeout = "3s"
```

## 3. The web app (Vercel)

1. Import `eventseat-web` in Vercel. `vercel.json` already sets the framework, build command, output directory (`dist/eventseat-web/browser`), the SPA fallback and security headers.
2. Point the API rewrite at your API: in `vercel.json`, replace `https://api.eventseat.example` with the API's URL. The app calls the same-origin `/api/v1`, so the refresh cookie is first-party and `SameSite=strict` keeps working.
3. Deploy. Every pull request gets a preview URL.

**Socket.io behind the rewrite.** Vercel rewrites forward HTTP but not WebSocket upgrades. The client tries WebSocket first and falls back to long-polling (`tryAllTransports`), which goes through the rewrite. For real WebSockets, let the browser reach the API directly:

- Serve the API on a sibling subdomain (`api.example.com` next to `app.example.com`). Both are the same _site_, so `SameSite=strict` cookies still work.
- Set `apiBaseUrl` in `src/environments/environment.ts` to `https://api.example.com/api/v1` and `CORS_ORIGINS=https://app.example.com` on the API.
- For unrelated domains (e.g. `*.vercel.app` + `*.onrender.com`), use `COOKIE_SAME_SITE=none` with `COOKIE_SECURE=true`.

## 4. Running more than one API instance

| Concern                   | Status                                                                                                                                                                                                      |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Seat holds and sales      | Safe: one lock document per `(event, seat)` under a unique index, taken with conditional upserts; booking changes are version-checked. Proven by the 25-buyer race test against a real MongoDB.             |
| Hold-expiry job           | Safe to run on every instance: each expiry is a version-checked update, so two sweepers never double-expire.                                                                                                |
| Ticket check-in           | Safe: admission is a conditional `VALID → CHECKED_IN` update.                                                                                                                                               |
| Socket.io                 | Needs the [Redis adapter](https://socket.io/docs/v4/redis-adapter/) so a seat change on one instance reaches watchers on another, and sticky sessions for the long-polling transport.                       |
| Event-page LRU cache      | Per instance: a write invalidates only the local copy, so other instances may serve an event page up to `EVENT_CACHE_TTL_SECONDS` old. Seat status and prices are never cached, so bookings are unaffected. |
| Rate limiting (`/auth/*`) | Per instance and in memory; use a shared store (Redis) for a strict global limit.                                                                                                                           |

## 5. Production checklist

- [ ] TLS everywhere; `COOKIE_SECURE=true`.
- [ ] Two different 48-byte secrets, stored in the host's secret manager.
- [ ] `node dist/scripts/syncIndexes.js` runs on every release (the unique seat-lock index is load-bearing).
- [ ] Health checks on `/api/v1/health/ready`; alerts on 5xx and on `Hold expiry sweep failed` log lines.
- [ ] `trust proxy` is `1` in `src/app.ts`: exactly one proxy (the platform's load balancer) in front of the API. Adjust if there are more, so rate limiting sees real client IPs.
- [ ] Atlas backups on; the API user has `readWrite` on its database only.
- [ ] Logs are JSON (pino) on stdout with secrets redacted; ship them to the platform's log drain.

## Local production-like run (docker compose)

`docker-compose.yml` runs MongoDB, a one-shot index job, the API and the web app (nginx serving the build and proxying `/api`, including WebSockets):

```bash
git clone https://github.com/Alyeldin22/eventseat-api.git
git clone https://github.com/Alyeldin22/eventseat-web.git
cd eventseat-api
cp .env.docker.example .env        # fill in the two secrets
docker compose up --build --detach --wait
docker compose exec api sh -c 'DEMO_ORGANIZER_PASSWORD=Organizer123 node dist/scripts/seedDemo.js'
```

Open http://localhost:8080 (web) and http://localhost:4000/api/docs (API reference). The `Stack` workflow in CI runs exactly this and books seats through the proxy.
