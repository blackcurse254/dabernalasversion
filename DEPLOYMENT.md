# Hosting and production readiness

## Current deployment shape

The Vercel configuration builds and serves the Vite frontend as a static SPA. The
Express/Socket.IO server remains a separate, long-running Node.js service: the game
uses live Socket.IO events and the current server owns in-memory game state. Vercel
static hosting is not a replacement for that persistent realtime process.
The obsolete standalone OTP handlers have been removed; authentication is served by
the Express API on the backend host.

Set these frontend build variables in Vercel after the backend host and domain exist:

- `VITE_API_BASE_URL`: the backend origin plus `/api`, for example
  `https://api.example.com/api`.
- `VITE_SOCKET_URL`: the backend origin, for example `https://api.example.com`.

Configure these backend variables on the Node.js host:

- `NODE_ENV=production`
- `PORT`: the port supplied by the host.
- `OTP_SECRET`: a stable, randomly generated secret of at least 32 bytes. Production
  startup fails if it is missing so login tokens remain verifiable across restarts.
- `AMOOT_TOKEN`: required for production SMS sign-in. OTP endpoints return `503`
  instead of exposing test codes when this is missing.
- `CORS_ALLOWED_ORIGINS`: comma-separated exact HTTPS origins for the frontend domain.
- `DATABASE_URL`: Neon PostgreSQL connection string with TLS enabled.
- `ADMIN_USERNAME`, `ADMIN_PASSWORD`, and `ADMIN_PHONE`: optional initial admin setup.

Run `database/migrations/001_initial_schema.sql` against the new Neon database before
connecting it. This migration is the initial schema foundation; **the current
`server.ts` still stores users, rooms, balances, OTP challenges, and transactions in
process memory and does not yet read or write this schema**. Do not use this build for
real accounts, balances, or payments until the server data layer is migrated to
PostgreSQL and transaction/concurrency behavior is verified.

## Still required before launch

1. Choose and provision the persistent Node.js backend host; configure its secrets.
2. Connect `server.ts` domain/state operations to PostgreSQL and test concurrent game,
   wallet, and transaction updates.
3. Configure the Vercel project and set the frontend API/socket URLs.
4. Provide the final domain, attach it to Vercel, and add its exact origin to
   `CORS_ALLOWED_ORIGINS`.
5. Configure and verify the live SMS provider and payment gateways before accepting
   users or deposits.

No hosting project, database, domain, DNS record, or production secret is created by
this repository setup.
