# PropertyLink — Deployment & Production Checklist

## Runtime topology

| Piece | Local dev | Docker Compose | Recommended production |
| --- | --- | --- | --- |
| Frontend (Next.js) | `frontendnest`, port 3000 | host 3000 → container 3000 | Vercel (or the Compose frontend behind a reverse proxy) |
| Backend (NestJS) | `backend`, port 3001 (`PORT=3001 node dist/main.js`) | host 3001 → container 3000 | DigitalOcean VPS / any Node 20+ host |
| Database | PostgreSQL on localhost:5432 | `postgres:16` service, volume `postgres_data` | Managed PostgreSQL (or the Compose service) |
| Images | Cloudinary | Cloudinary | Cloudinary |
| Email | SMTP or local JSON fallback (not delivered) | SMTP via env | Brevo SMTP (`smtp-relay.brevo.com:587`) |

## Docker (Compose)

Prereqs: Docker + Compose v2. From the repo root:

```bash
cp .env.example .env   # fill JWT_SECRET and provider credentials
docker compose up --build
```

- Frontend: http://localhost:3000
- Backend: http://localhost:3001 (host port 3001 per compose; container `PORT=3000`)
- On startup the backend runs `npx prisma migrate deploy` then `node dist/main.js`.
- `NEXT_PUBLIC_API_URL` is a **build-time** variable for the frontend image
  (default `http://localhost:3000/api/v1`, reachable from the browser). Changing the
  backend's public URL requires rebuilding the frontend image.
- Google OAuth redirect URI to register in Google Console for local Docker:
  `http://localhost:3001/api/v1/auth/google/callback`.

## Environment variables

Backend (`backend/.env`, template: `backend/.env.example`):

- `DATABASE_URL` — PostgreSQL connection string.
- `JWT_SECRET` — **required**, long random secret. This codebase uses one
  secret for both access (15m) and refresh (7d) tokens; there is no separate
  `REFRESH_SECRET`. Rotating it invalidates all sessions.
- `PORT` — backend listen port (3001 locally, 3000 in Compose).
- `APP_URL` — public frontend origin, used for CORS, the Socket.IO gateway
  origin, email links and the Google OAuth success redirect.
- `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` —
  uploads return `503` until set.
- `MAIL_HOST`, `MAIL_PORT`, `MAIL_USER`, `MAIL_PASSWORD`, `MAIL_FROM` —
  SMTP. Unset ⇒ local JSON transport, mail is logged only, never delivered.
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_CALLBACK_URL` —
  Google sign-in returns `503` until set.

Frontend (`frontendnest/.env.local`, template: `frontendnest/.env.example`):

- `NEXT_PUBLIC_API_URL` — browser-visible backend base URL (no trailing slash).

Never commit `.env` files. They are covered by the root `.gitignore` and
`frontendnest/.gitignore`; keep it that way in any new repo layout.

## API versioning

All HTTP routes are served under `/api/v1/...` (`app.setGlobalPrefix('api')`
plus Nest URI versioning with `defaultVersion: '1'` in `backend/src/main.ts`).
Unversioned paths (e.g. `POST /auth/login`) return `404`. The Socket.IO chat
gateway is not under the HTTP prefix — the frontend strips `/api/v1` from
`NEXT_PUBLIC_API_URL` when connecting. Errors are normalized by
`HttpExceptionFilter` to `{ success: false, statusCode, message }` (string or
string-array `message`, preserved for the frontend); unknown errors return a
generic `500`.

## Property workflow

Statuses: `DRAFT → PENDING → APPROVED/REJECTED`, plus `ARCHIVED` and `SOLD`.
New listings default to `PENDING`; agents may explicitly create a `DRAFT`.
Status changes only happen via dedicated endpoints (generic `PATCH` strips
`status`): `PATCH /properties/:id/submit-for-review`,
`PATCH /properties/:id/archive`, `PATCH /properties/:id/approve|reject`
(ADMIN), `PATCH /properties/:id/sold` (optional `soldPrice`, defaults to the
listing price). Only `APPROVED` listings are public; owners/admins can preview
their own. `GET /properties` supports an ADMIN-only `?status=` filter.

## Subscriptions & payments

Plans (TZS/month, placeholder prices): `FREE` 0 (5 listings), `SILVER` 25000
(25), `GOLD` 75000 (100), `PLATINUM` 200000 (unlimited); paid plans last 30
days from admin confirmation. Every registered/Google user gets an auto-FREE
subscription; the listing limit is enforced on create (archived listings don't
count). `POST /payments/checkout` only creates a `PENDING` payment — there is
no payment-gateway charge; an ADMIN confirms via `POST /payments/:id/confirm`,
which activates/renews the plan (`GET /subscriptions/me`,
`GET /payments/me`). Double-confirmation is rejected.

## Recommendations

`GET /properties/recommendations` (auth required) scores APPROVED candidates by
the viewer's viewed/favorited regions (×3) and property-type affinity (×2,
favorites weighted higher), excluding the viewer's own, already-viewed and
already-favorited listings, with a newest-APPROVED fallback. Views are recorded
in `PropertyView` when an authenticated non-owner opens a public detail page.

## Admin metrics

`GET /admin/stats` and `GET /admin/analytics` include `verifiedAgents`,
`propertiesSold`, `subscriptionsActive`, `monthlyRevenue` (sum of `soldPrice`
for properties sold this month) and `dailyActiveUsers` (distinct users with a
`LOGIN` audit event today). `fraudReports` is the pending fraud-report count
(Phase 2, see below) — it was `null` before the Reports module existed.

## Phase 2 — production engineering

### CI/CD (GitHub Actions)

`.github/workflows/main.yml` (repo root — note the workspace root must become
the pushed Git repo for this to run) triggers on push/PR to `main` with three
jobs: **backend** (`npm ci`, Prisma generate, Jest, build), **frontend**
(`tsc --noEmit`, build), and **e2e** (Postgres 16 service, `migrate deploy`,
both builds, Playwright Chromium). The e2e job installs `postgresql-client`
because `frontendnest/e2e/auth.spec.ts` flips `emailVerified` via `psql`.

### API documentation (Swagger)

Interactive docs at `http://<backend-host>:<port>/docs` (JSON at `/docs-json`),
title "PropertyLink API" v1.0, JWT Bearer scheme configured and applied
globally. Mounted at the host root, not under `/api`.

### Database backups

`scripts/backup.sh` dumps PostgreSQL in custom format
(`pg_dump -Fc --compress=6`) to `backups/` (git-ignored), prunes local dumps
older than `BACKUP_RETENTION_DAYS` (default 14), and optionally uploads to an
S3-compatible bucket when `OBJECT_STORAGE_BUCKET` is set (AWS S3, or
DigitalOcean Spaces with `OBJECT_STORAGE_ENDPOINT=https://<region>.digitaloceanspaces.com`;
Azure Blob needs AzCopy separately). Daily schedule example:
`scripts/crontab.example` (`0 0 * * *`). Restore:
`pg_restore --clean --dbname="$DATABASE_URL" backups/propertylink-<ts>.dump`.
Test a restore before relying on it.

### Fraud reports

`POST /reports` (any verified user; not your own property; one pending report
per user+property) with reason `FAKE_PROPERTY | INCORRECT_PRICE |
DUPLICATE_LISTING | FRAUDULENT_AGENT | OTHER`. Admins review at
`GET /reports` / `PATCH /reports/:id/status` and in `/admin/reports`.
`fraudReports` in admin stats is now the live **pending** count.

### Amenities & maps

Amenities (`GET /amenities`, ADMIN `POST`) are attached to properties by name
on create/update (connect-or-create, seeded with Parking, Security Fence,
Water Tank, Generator, Swimming Pool, Internet, CCTV, Borehole, Garden, Gym).
Optional `latitude`/`longitude` on property payloads render an OpenStreetMap
(Leaflet) map on the detail page when present.

### Saved searches & alerts

`POST/GET /saved-searches`, pause/resume/delete (`/saved-searches` page).
When an admin approves a property, matching active searches trigger an
in-app notification and, if `emailAlerts` is on, an email. Matching is
case-insensitive on region/district/ward plus type/listing/price/bedrooms.

### Leads (agent pipeline)

Leads are created automatically when a customer starts a conversation about a
property, or explicitly via `POST /leads`. Agents manage them at
`/agent/leads` (status `NEW → CONTACTED → NEGOTIATING → CLOSED/LOST`, notes)
with conversion-rate stats (`GET /leads/stats`).

### Featured listings (paid placement)

`POST /featured` (owner/agent or admin) creates an **inactive** request;
after off-platform payment an admin activates it
(`PATCH /featured/:id/activate`, 1–30 days). Active, unexpired placements
appear at `GET /featured` and in the homepage "Featured Properties" section.
Only APPROVED listings can be featured.

### Investor metrics

Admin stats/analytics now expose: monthly/daily active users (distinct
`LOGIN` audit users), customer acquisition (new users, trailing 30d), total
revenue (all-time sold sum) alongside monthly revenue, lead conversion
(closed ÷ total leads %), success deals (= properties sold), verified agents,
and pending fraud reports. Surfaced on `/admin/analytics`.

### SEO

Property pages generate per-listing `<title>`/description/OpenGraph metadata
(server-side `generateMetadata`, verified in served HTML). `/sitemap.xml`
includes approved listings; `/robots.txt` allows crawling but disallows
admin/agent/account paths. Set `NEXT_PUBLIC_APP_URL` to the public frontend
origin for correct absolute URLs — note the home page "Featured Properties"
cards are still static placeholders above the live featured section.

### Mobile readiness

The API is already versioned (`/api/v1/...`, header Bearer auth, documented
in Swagger), so a future Flutter/React Native app can build against it;
`/api/v2/...` can be introduced per-controller with Nest URI versioning
without breaking v1. Health probe: `GET /api/v1/health`.

## Security checklist status

- ✅ HTTPS — terminate TLS at Vercel / reverse proxy in production; do not
  expose the Compose ports directly on the public internet.
- ✅ Rate limiting — global throttler (100 req/min/IP) plus stricter limits on
  `auth/register`, `auth/login`, `auth/refresh`, `auth/forgot-password`,
  `auth/reset-password`, `auth/resend-verification`.
- ✅ CSRF — not applicable to this API: authentication is via
  `Authorization: Bearer` header (tokens in cookies are read by JS and sent
  as headers, never relied on as ambient cookie auth). Revisit if cookie-based
  auth is ever introduced.
- ✅ Helmet security headers (`app.use(helmet())` in `backend/src/main.ts`).
- ✅ Input validation — global `ValidationPipe({ whitelist: true })` + DTOs.
- ✅ Password hashing — bcrypt (cost 12; refresh tokens SHA-256 pre-hashed).
- ✅ Audit logs — `AuditLog` table + `GET /admin/audit-logs` (ADMIN): login,
  registration, email verified, password reset, property created/deleted/
  approved/rejected/sold, verification submitted/status changes, admin user
  create/update/delete.
- ✅ Email verification — required before first login; single-use tokens.
- ✅ Refresh tokens — rotation with reuse detection, 15m access / 7d refresh.
- ✅ Admin moderation — properties default `PENDING`; only `APPROVED` is
  public; agents/admins manage their own listings, admins moderate all.

## Before public launch (manual)

1. Rotate `JWT_SECRET` everywhere and set `POSTGRES_PASSWORD` (Compose).
2. Fill Cloudinary, Brevo SMTP and Google OAuth credentials; register the
   exact production callback URL in Google Console.
3. Put TLS in front of both services; restrict the Postgres port (Compose
   publishes `5432` for local dev — remove that mapping in production).
4. Run the E2E suite once against the deployed environment
   (`frontendnest`: `npm run test:e2e`; requires built backend + frontend,
   running PostgreSQL, and Node 20/22/24 — the Next.js server does not run
   correctly on Node 27 alphas).
5. Backups for the `postgres_data` volume / managed database.

## Known limitations

- `monthlyRevenue` (analytics) is the sum of `soldPrice` for properties
  marked `SOLD` this month — there is no payment gateway yet, so it is
  operational data, not processed payments.
- Properties marked `SOLD` disappear from public search/detail (owner and
  admins can still view them).
- Subscription checkout is manual: creating a payment records intent only,
  and an admin confirms after off-platform payment (see Subscriptions above).
- Frontend `npm run lint` currently fails with 12
  `react-hooks/set-state-in-effect` errors (pre-existing pattern in auth/pages);
  typecheck (`tsc --noEmit`) and the production build pass.
- Backend Jest specs mock `@nestjs/common` where needed: Jest (CJS) cannot
  load Nest 12's ESM-only `node_modules` entry points in this setup, so
  Nest-coupled specs use lightweight stand-ins.

## Verified test state (2026-12-15, Phase 2)

- Backend: `npm run build` ✅, `npm test` 14/14 (3 suites) ✅,
  `npx prisma validate` + `migrate status` — 9 migrations, schema up to date ✅.
- Frontend (Node 24): `npx tsc --noEmit` ✅, `npm run build` ✅ (29 routes),
  Playwright `npx playwright test` 5/5 ✅.
- Live API suites against `http://localhost:3001/api/v1`: Phase 1
  workflow/plans/recommendations suite 29/29, Phase 2 suite (docs/health,
  amenities, saved-search alerts, reports, leads + chat hook, featured,
  investor metrics) 30/30, auth regression 30/30, moderation regression 23/23 ✅
  (test data cleaned up afterwards).
- SEO spot-check: served property page HTML contained the per-listing
  `<title>`, description and OpenGraph tags; `/robots.txt` and `/sitemap.xml`
  served correctly ✅.
- GitHub Actions workflow YAML validated locally (3 jobs); not yet run on
  GitHub (workspace root is not yet a pushed git repo).
- Docker images have **not** been build-tested (no Docker on the dev machine);
  `docker-compose.yml`/Dockerfiles are statically validated only.
