# TrustVault

**Secure Document Sharing & Tamper-Evident Audit Platform**

TrustVault is a full-stack security-first web application that enforces server-side document authorisation on every request, supports immediate access revocation, distinguishes `VIEW` from `DOWNLOAD` permissions at the API boundary, isolates confidential documents in private storage, and records every security-relevant event in an append-only, SHA-256 hash-chained PostgreSQL audit ledger.

---

## Core Features

- **Server-Enforced Document Authorisation (G1):** Every metadata, view, download, sharing, and deletion endpoint verifies authenticated identity and live database ownership or sharing permissions. Zero public storage URLs or raw storage paths are ever exposed.
- **Immediate Revocation (G2):** Owners can revoke any recipient's access instantaneously. No permission caching, JWT claims, or signed storage URLs bypass backend verification.
- **Granular `VIEW` vs. `DOWNLOAD` Enforcement (G3):** `VIEW` recipients can preview inline (`Content-Disposition: inline`, `Cache-Control: no-store`) and are blocked (`403`) from `/download`; `DOWNLOAD` recipients can both view and download (`Content-Disposition: attachment`).
- **Owner-Only Controls (G4):** Only the authenticated document owner (verified from PostgreSQL `documents.owner_id`, never client-supplied payloads) can share, update permissions, revoke access, or delete a document.
- **Tamper-Evident, Append-Only Audit Chain (G5):** Records `LOGIN`, `UPLOAD`, `SHARE`, `REVOKE`, `VIEW`, `DOWNLOAD`, and `DELETE` atomically with `pg_advisory_xact_lock` serialization, SHA-256 hash chaining (`SHA256(previous_hash + ":" + canonical_payload)`), and a PostgreSQL `BEFORE UPDATE OR DELETE` immutability trigger.

---

## Architecture Overview

```text
React 19 + Vite + Tailwind (frontend/)
   │  HttpOnly Cookie + X-CSRF-Token (credentials: 'include')
   ▼
Express + TypeScript API (backend/src/)
   ├── middleware/authMiddleware.ts       (Opaque token -> SHA-256 -> active session lookup)
   ├── middleware/csrfMiddleware.ts       (Origin guard + timing-safe X-CSRF-Token check)
   ├── middleware/rateLimitMiddleware.ts  (Auth brute-force throttling)
   ├── services/authorizationService.ts   (Live DB owner/share capability gate)
   ├── services/documentService.ts        (Magic-byte validation, private proxy, atomic delete)
   ├── services/sharingService.ts         (Transactional grant/update/revoke)
   ├── services/auditService.ts           (Advisory-locked SHA-256 hash chain + verification)
   └── storage/                           (LocalPrivateStorage or S3PrivateStorage)
   │
   ▼
PostgreSQL (backend/src/db/migrations/001_initial_schema.sql)
   ├── users, sessions, documents, document_permissions (partial unique active index)
   └── audit_events (BEFORE UPDATE OR DELETE immutability trigger)
```

---

## Technology Stack

- **Backend:** Node.js 22, TypeScript, Express 4, Zod 4, Argon2id (`argon2`), Multer 2, Helmet, PostgreSQL (`pg`), AWS SDK S3 (`@aws-sdk/client-s3`)
- **Frontend:** React 19, TypeScript, Vite 6, Tailwind CSS 4, React Router 7, Lucide Icons
- **Testing:** Vitest, Supertest, `@electric-sql/pglite` (real PostgreSQL WASM engine for zero-dependency local migration/trigger testing) or external `TEST_DATABASE_URL`

---

## Installation & Local Setup

```bash
# 1. Install workspace dependencies
npm install

# 2. Configure environment variables (never commit .env)
cp .env.example .env
# Edit .env with your PostgreSQL DATABASE_URL

# 3. Run database migrations
npm run migrate

# 4. Start backend & frontend in separate terminals
npm run dev:backend
npm run dev:frontend
```

### Optional Admin Bootstrap

Public registration (`/api/auth/register`) always creates standard `USER` accounts. To seed a Security Admin account (scoped to system-wide Audit Explorer and Admin Dashboard without silent access to private user documents), set `BOOTSTRAP_ADMIN_EMAIL` and `BOOTSTRAP_ADMIN_PASSWORD` in `.env` and run:

```bash
npm --workspace=backend run seed:admin
```

---

## Environment Variables

See [`.env.example`](./.env.example) for the complete template:

| Variable | Purpose | Default / Example |
|---|---|---|
| `NODE_ENV` | Runtime mode (`development`, `test`, `production`) | `development` |
| `PORT` | Backend HTTP port | `4000` |
| `APP_ORIGIN` | Allowed frontend origin | `http://localhost:5173` |
| `SERVE_FRONTEND` | Serve `frontend/dist` from backend | `false` (`true` in prod) |
| `DATABASE_URL` | PostgreSQL runtime connection URI (use least-privilege `trustvault_runtime` login role in prod) | Required in prod |
| `MIGRATION_DATABASE_URL` | Optional schema-owner PostgreSQL URI used solely for running migrations | Optional |
| `RUN_MIGRATIONS_ON_START` | Run pending migrations on server startup (`false` if running migrations separately in CI) | `true` |
| `DATABASE_SSL` | Enable SSL for managed Postgres | `false` (`true` in prod) |
| `SESSION_TTL_HOURS` | Session expiration lifetime | `24` |
| `COOKIE_NAME` | Session cookie name | `trustvault_session` |
| `COOKIE_SECURE` | Set `Secure` cookie flag | `false` (auto `true` in prod) |
| `COOKIE_SAME_SITE` | `lax`, `strict`, or `none` | `lax` |
| `CORS_ALLOWED_ORIGINS` | Comma-separated allowed origins | `http://localhost:5173` |
| `STORAGE_PROVIDER` | `local` or `s3` | `local` |
| `STORAGE_LOCAL_DIR` | Private filesystem directory when `local` | `./.private_storage` |
| `MAX_UPLOAD_BYTES` | Maximum upload size in bytes | `26214400` (25 MB) |
| `S3_BUCKET`, `S3_REGION`, `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | Private S3/R2 bucket credentials when `s3` | — |

---

## Database Migrations

Migrations are SQL files under `backend/src/db/migrations/` tracked in `schema_migrations`:

```bash
npm run migrate
```

In production (`backend/dist/server.js`), startup automatically executes pending migrations before accepting HTTP traffic.

---

## Running Tests

```bash
# Full security, extended threat, and acceptance test suite
npm test

# Portable HTTP acceptance suite only (local or against live deployment)
npm run test:acceptance

# Run acceptance tests against a live deployed URL
TARGET_BASE_URL=https://your-trustvault-host.example.com npm run test:acceptance
```

---

## Production Deployment

Included deployment manifests:
- [`Dockerfile`](./Dockerfile) — Multi-stage non-root Node 22 production container serving both API and built React SPA.
- [`render.yaml`](./render.yaml) — Render Web Service + Managed PostgreSQL blueprint.
- [`railway.json`](./railway.json) — Railway Docker deployment configuration.

Production checklist:
1. Provision managed PostgreSQL and set `MIGRATION_DATABASE_URL` to the schema-owner connection string (`DATABASE_SSL=true`).
2. **Database Role Separation (Enforced in Production Startup):**
   Run `MIGRATION_DATABASE_URL=<owner-uri> npm run migrate` (or deploy with `MIGRATION_DATABASE_URL` + `RUN_MIGRATIONS_ON_START=true`). Migration `002_audit_immutability_and_roles.sql` creates the `BEFORE TRUNCATE` trigger and hardens the `NOLOGIN` `trustvault_runtime` role. Next, connect as the database owner and create a non-owner login role inheriting `trustvault_runtime`:
   ```sql
   CREATE ROLE trustvault_app LOGIN PASSWORD '<strong-secret>' NOSUPERUSER NOCREATEDB NOCREATEROLE INHERIT IN ROLE trustvault_runtime;
   ```
   Set `DATABASE_URL` to the `trustvault_app` connection string (e.g. `postgres://trustvault_app:<strong-secret>@<host>:5432/<db>?sslmode=require`). In `NODE_ENV=production`, `server.ts` enforces that `MIGRATION_DATABASE_URL !== DATABASE_URL`, refuses to run DDL on `DATABASE_URL`, and verifies via `verifyRuntimeRoleLeastPrivilege()` that the runtime connection has `SELECT, INSERT` only on `audit_events` and cannot `UPDATE`, `DELETE`, `TRUNCATE`, or alter triggers.
   *(Render note: in `render.yaml`, `MIGRATION_DATABASE_URL` binds to the managed owner DB while `DATABASE_URL` has `sync: false` so you must supply the `trustvault_app` connection string manually before launching.)*
3. Provision a private S3/Cloudflare R2 bucket with **Block All Public Access** enabled (`STORAGE_PROVIDER=s3`).
4. Set `NODE_ENV=production`, `COOKIE_SECURE=true`, `APP_ORIGIN=https://<your-domain>`, and `CORS_ALLOWED_ORIGINS=https://<your-domain>`.
5. Deploy container, verify `GET /api/health` returns `{"status":"ok","database":"connected"}`, and execute `TARGET_BASE_URL=https://<your-domain> npm run test:acceptance`.

---

## Security Architecture & Trust Assumptions

- **Zero Client Trust:** Frontend UI hides unavailable actions for UX clarity, but backend services (`AuthorizationService`, `SharingService`, `DocumentService`) re-evaluate every capability against PostgreSQL on every request.
- **Audit Chain Trust Boundary:** SHA-256 hash chaining combined with PostgreSQL `BEFORE UPDATE OR DELETE` and `BEFORE TRUNCATE` triggers plus `trustvault_runtime` role separation prevents application-level tampering, runtime truncation, and trigger disabling. As required by G5, note that a privileged database superuser/owner with `MIGRATION_DATABASE_URL` or superuser credentials could still drop triggers and rewrite the entire chain from `seq = 1` unless anchored externally (e.g., periodic root-hash notarization to external WORM storage).
