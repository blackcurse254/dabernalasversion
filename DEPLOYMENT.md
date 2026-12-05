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
- `OTP_SECRET`: Render generates a stable secret automatically. Supply at least 32 bytes. Rotating it invalidates active tokens.
- `DATABASE_URL`: the TLS-enabled connection string from the new PostgreSQL provider.
- `AMOOT_TOKEN`: required for real SMS sign-in; without it production login returns
  `503`. Store it in the host's secret settings, never in the repository.
- `CORS_ALLOWED_ORIGINS`: the exact frontend origin(s), comma-separated. The included
  Render hostname is a temporary default; replace it if the frontend uses another
  domain.
- `ADMIN_USERNAME` and `ADMIN_PASSWORD` optionally seed the initial administrator.
  Set `ADMIN_PHONE` explicitly to enable SMS for that account.
- `ADMIN_BOOTSTRAP_SECRET` enables initial setup through the admin screen when no
  admin exists and no admin password is configured. Use a strong random secret.
- `TRUST_PROXY_HOPS` defaults to zero. Configure it only for a known proxy path
  that overwrites forwarded headers, so rate limits can use the client address.
- `PORT`: supplied by the host; do not override it.

On startup, the server applies the ordered SQL migrations in `database/migrations/`.
Current application records are stored and restored from a single PostgreSQL JSONB
snapshot in `application_state`; the other relational tables in the initial schema
are groundwork and are not yet individual repositories. Production requires a valid
PostgreSQL connection. One server holds a session-level PostgreSQL advisory lock
on the same connection it uses to write state. Use a direct or session-pooled
connection. REST mutations and ticket purchase confirmations wait for the snapshot
write. The snapshot stores wallet balances and transaction records together.
A failed write can produce an uncertain response while a later checkpoint
persists the operation. Withdrawal retries from the wallet screen reuse their
request ID, and a withdrawal can only be resolved once.

## Authentication and payments

Express reads user and administrator bearer tokens on their respective API
routes. OTP challenges expire after two minutes and allow five guesses. A valid
challenge is consumed before issuing a token. Admins can also use a password.
The server stores a random salt and scrypt hash for each admin password. User
tokens expire after seven days and admin tokens after twelve hours. Both use
HMAC-SHA256 and browser memory. Banning a player or changing an admin's login
details, permissions, or active status invalidates their previous tokens.

Socket.IO uses the player token from the handshake and derives the account
server-side for room actions. The public lobby and guest room state contain no
ticket matrices. Players receive their own tickets. Admin live spectating checks
permissions before sending private room snapshots and updates.

Production deposit creation and verification return `503` until a real gateway
is integrated. The checkout simulator runs only outside production with
`ENABLE_TEST_PAYMENTS=true` and an in-memory store. It applies each account-bound
deposit intent at most once and uses the server-recorded amount. It requires no
bank card details. To preview SMS OTPs locally, set `ENABLE_TEST_OTP=true` without
an Amoot token.

This repository only provides deployment configuration. No hosting service, database,
domain, DNS record, or production credential is created here. The real database URL,
SMS credentials, and final customer domain still need to be supplied securely before
production login and custom-domain launch.
