# Hosting and production readiness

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
