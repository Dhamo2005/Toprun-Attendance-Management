# Production Attendance Management System

Step 1 Foundation: PostgreSQL 17 Schema, 4 GB RAM Tuning, and Go API Skeleton.

## Repository Layout
- `db/migrations/` — PostgreSQL 17 schema, partitions, materialized views, RLS policies, hash-chained audit log, `SECURITY DEFINER` login lookup, and `LISTEN/NOTIFY` triggers.
- `db/postgres-4gb.conf` — PostgreSQL 17 configuration tuned for 4 GB RAM / dual-core Windows hosts (`shared_buffers = 256MB`, `work_mem = 8MB`, `max_connections = 50`).
- `backend/` — Go Echo API, `pgx/v5`, `sqlc`, River background job queue, per-transaction RLS context (`app.user_id`, `app.role`, `app.employee_id`, `app.pii_key`), and OpenAPI contract.
- `src/` — React 19 + TypeScript + Vite + Tailwind CSS v4 frontend workspace.
- `deploy/` — Windows service wrappers, Caddy TLS 1.3 config, and encrypted backup/restore scripts (added in Step 9).
