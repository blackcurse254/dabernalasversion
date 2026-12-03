# Hosting and production readiness

## Self-managed VPS (IranServer)

The repository includes a Docker Compose stack for a self-managed Linux VPS. It runs
one Node.js/Socket.IO application, PostgreSQL 17 with a persistent Docker volume, and
an Nginx reverse proxy. PostgreSQL is the default for the pre-purchase test so the
stack does not depend on a Neon account or any other external service. The app applies
the ordered SQL migrations before listening, reports PostgreSQL readiness through
`/api/health`, and shuts down gracefully so it can flush its state. Keep exactly one
app instance: live room state and game timers are process-local. The build compiles the
Node server to `server.js`, so the production image runs on Node without TypeScript
runtime tooling.

No VPS, domain, DNS record, database service, or production credential is created by
these files. Test on a VPS before buying `dabernaland.ir`; this initial proxy is plain
HTTP on port 8080 and is for controlled testing only. Do not use real customer data,
payment credentials, or SMS login over HTTP. Restrict port 8080 to your test IP or use
an SSH tunnel. Configure a domain and TLS before any public/production launch.

### Prepare and test

On the VPS, install Docker Engine with the Compose plugin, then check out a revision
containing these deployment files. From the repository directory:

```sh
cp .env.vps.example .env.vps
openssl rand -hex 32
```

Generate a second random value and place the two values in `OTP_SECRET` and
`POSTGRES_PASSWORD`. Set `CORS_ALLOWED_ORIGINS` to the exact test origin, such as
`http://203.0.113.10:8080` (replace the example IP with the VPS IP), then protect the
file:

```sh
chmod 600 .env.vps
docker compose --env-file .env.vps config --quiet
docker compose --env-file .env.vps up --build -d
docker compose --env-file .env.vps ps
docker compose --env-file .env.vps logs --tail=100 app
```

The app and proxy start only after their dependencies are healthy. From a development
machine with Node.js 20.19+ and the repository checkout, install dependencies and run
the production API smoke test against the VPS:

```sh
npm ci
npm run smoke-test -- http://VPS_IP:8080
```

For browser testing, allow port 8080 only from your test IP or create an SSH tunnel
(`ssh -L 18080:127.0.0.1:8080 USER@VPS_IP`) and browse to
`http://127.0.0.1:18080`. If using the tunnel, temporarily set
`CORS_ALLOWED_ORIGINS=http://127.0.0.1:18080` and recreate the app with
`docker compose --env-file .env.vps up -d --force-recreate app`. The smoke test checks database-backed
health, the room-list API, and a Socket.IO handshake. `npm run smoke-test` without a
URL remains the local development smoke test.

After the tests pass and only after you choose to buy/configure the domain, update
`server_name` in `deploy/nginx.conf`, set the production origin in
`CORS_ALLOWED_ORIGINS`, obtain a TLS certificate (for example with Certbot), and
configure Nginx to serve HTTPS on port 443 and redirect HTTP to HTTPS. Open only
ports 80/443 publicly; keep PostgreSQL private. SMS login returns `503` until a valid
`AMOOT_TOKEN` is configured in `.env.vps`; real SMS delivery is not part of this test.
Optional initial admin seed values can also be set in `.env.vps`.

### Operations and persistence

- `docker compose --env-file .env.vps restart app` restarts the application; `restart: unless-stopped`
  restarts the app, database, and proxy after process or host restarts.
- `docker compose --env-file .env.vps logs -f app` follows application and migration logs.
- PostgreSQL data is stored in the `postgres_data` volume. Back it up before upgrades
  and never use `docker compose down -v` for routine maintenance.
- Set up and verify an off-host backup before handling real user data. The volume is
  persistence, not a backup.

## Deployment configuration

`render.yaml` configures one persistent Node.js web service. It builds the Vite SPA,
serves the frontend and Express API on the same origin, supports Socket.IO, runs
database migrations at startup, and exposes `/api/health`. Keep the service at one
instance: live room state and game timers are coordinated in one process. Do not
scale it horizontally without first moving realtime state and coordination into a
shared service. The Render blueprint selects its paid Starter plan for an always-on
process; no service is created by this repository change.

Set these variables in the Render dashboard:

- `NODE_ENV=production`
- `OTP_SECRET`: Render generates a stable secret automatically.
- `DATABASE_URL`: the TLS-enabled connection string from the new PostgreSQL provider.
- `AMOOT_TOKEN`: required for real SMS sign-in; without it production login returns
  `503`. Store it in the host's secret settings, never in the repository.
- `CORS_ALLOWED_ORIGINS`: the exact frontend origin(s), comma-separated. The included
  Render hostname is a temporary default; replace it if the frontend uses another
  domain.
- `ADMIN_USERNAME`, `ADMIN_PASSWORD`, and `ADMIN_PHONE`: optional initial admin seed.
- `PORT`: supplied by the host; do not override it.

On startup, the server applies the ordered SQL migrations in `database/migrations/`.
Current application records are stored and restored from a single PostgreSQL JSONB
snapshot in `application_state`; the other relational tables in the initial schema
are groundwork and are not yet individual repositories. REST mutations wait for the
snapshot write to succeed; realtime state is checkpointed after events and every ten
seconds. The game loop is single-process and is not safe for multiple app instances.
This is persistence readiness, not a payment-provider integration: deposit verification
must not be treated as proof of a real bank payment.

This repository only provides deployment configuration. No hosting service, database,
domain, DNS record, or production credential is created here. The real database URL,
SMS credentials, and final customer domain still need to be supplied securely before
production login and custom-domain launch.
