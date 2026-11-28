# Cafetch backend

## Local setup

```bash
cd backend
npm ci
cp .env.example .env
```

Set `DATABASE_URL` in `.env` to the **pooled** Neon PostgreSQL connection string for the intended environment. Keep it local; never commit `.env`.

```dotenv
DATABASE_URL=postgresql://USER:PASSWORD@YOUR-NEON-POOLER-HOST/DATABASE?sslmode=require
```

Start the API:

```bash
npm run dev
```

Health endpoints:

```bash
curl http://127.0.0.1:8080/health
curl http://127.0.0.1:8080/health/database
```

`/health` checks only that the application is running. `/health/database` runs `SELECT 1` through the configured PostgreSQL pool and returns `503` with a generic response when the database is unavailable or unconfigured.

## Migrations

Apply pending SQL migrations locally:

```bash
npm run migrate
```

For a compiled build:

```bash
npm run build
npm run migrate:compiled
```

Migrations are stored in `migrations/` and run in filename order. The runner takes a transaction-scoped PostgreSQL advisory lock, records each completed migration in `schema_migrations`, and rejects a migration whose contents change after it has been applied.

Do not run migrations against production without intentionally selecting the production Neon pooled connection string.
