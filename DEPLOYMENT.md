# Render and Neon deployment preparation

The app is a long-running Express and Socket.IO service. Render serves the built
frontend, REST API, and realtime socket from one origin; Neon PostgreSQL stores the
application snapshot. `render.yaml` is a Blueprint configuration only: it does not
create a service until someone explicitly applies it. Auto-deploy is disabled.

## Database state

The server stores users, admins, balances, transactions, processed deposit codes,
site settings, room configuration and tickets, draw history, remaining number bags,
and room chat messages in the `application_state` JSONB row. The schema is in
`database/migrations/001_initial_schema.sql`; the server also creates this table
on first startup. REST mutations are persisted before their successful response,
ticket purchases are persisted before clients are notified, chat is persisted
before broadcast, game draws are snapshotted, and a final snapshot is attempted on
shutdown.

This is a single-writer snapshot store, not a horizontally scalable database model.
Keep exactly one Render instance as configured. Do not enable multiple instances or
background deployments that overlap. Concurrent wallet/game operations are not
transactionally isolated across multiple app instances; a normalized schema and
transactional state layer are required before scaling out. OTP challenges and active
sessions are intentionally process-local and must be requested again after restart.

## Manual setup when ready

1. Create a Neon PostgreSQL database and keep its TLS-enabled connection string
   private. The app creates `application_state` at startup; alternatively run
   `database/migrations/001_initial_schema.sql` in the Neon SQL editor first.
2. Apply `render.yaml` as a Blueprint only after choosing the Render account, region,
   and billing plan. Keep one instance and auto-deploy disabled until launch.
3. Configure `DATABASE_URL`, a random `OTP_SECRET` of at least 32 bytes, the live
   `AMOOT_TOKEN`, and `CORS_ALLOWED_ORIGINS` in Render's secret environment. The
   app requires `DATABASE_URL` and `OTP_SECRET` in production.
4. Choose the production domain and add its exact HTTPS origin to
   `CORS_ALLOWED_ORIGINS`. No frontend API/socket override is needed when the app
   is served from one origin.
5. Build and verify `/api/health`, OTP delivery, account creation, balances,
   deposits/withdrawals, realtime rooms, reconnect behavior, and backups before
   accepting real users or payments.

No hosting service, database, domain, DNS record, credential, or production secret
has been created or configured. The final domain, Render account/region, Neon
connection string, SMS credentials, and live payment provider remain to be supplied
before deployment.
