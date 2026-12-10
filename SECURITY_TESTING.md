# SECURITY_TESTING.md — TrustVault Security Verification Report

## 1. Test Suites & Execution Commands

```bash
# Run frontend TypeScript/Vite build + backend TypeScript/migration build
npm run build

# Run frontend unit & permission-UI tests
npm run test:frontend

# Run all automated backend security, threat, and acceptance suites (local PGlite + Storage)
npm test

# Run portable HTTP acceptance suite (local ephemeral server)
npm run test:acceptance

# Run portable HTTP acceptance suite against a live deployed URL
TARGET_BASE_URL=https://your-deployed-url.example.com npm run test:acceptance

# Production dependency audit
npm audit --omit=dev
```

---

## 2. Executed Test Scenarios & Observed Results (Local Environment)

- **Backend Suite (`npm test`):** `9 test files passed (9)`, `43 tests passed (43)` via Vitest + `@electric-sql/pglite` running migrations `001_initial_schema.sql`, `002_audit_immutability_and_roles.sql`, and `003_admin_audit_actions.sql` with `LocalPrivateStorage`.
- **Acceptance Suite (`npm run test:acceptance`):** `1 test file passed (1)`, `7 tests passed (7)` over real HTTP `fetch` against an ephemeral local server.
- **Frontend Suite (`npm run test:frontend`):** `1 test file passed (1)`, `5 tests passed (5)`.
- **Build (`npm run build`):** `frontend` (`tsc -b && vite build`) and `backend` (`tsc -p tsconfig.json` + migration copy) exit `0`.
- **Dependency Audit (`npm audit --omit=dev`):** `0 vulnerabilities`.

### A. Authentication, CSRF, Config & File Validation (`coreSecurity.test.ts`, `configHardening.test.ts`, `fileIntegrityAndValidation.test.ts`)

| Scenario | Expected | Actual Observed | Status |
|---|---|---|---|
| Unauthenticated `GET /api/documents/mine`, `/view`, `/api/audit/events` | `401 Unauthorized` | `401` on all 3 | **PASS** |
| Invalid password / unknown email login | `401`, `0` new `LOGIN` audit events | `401` on both, `LOGIN` count unchanged | **PASS** |
| Signup payload injecting `role: "ADMIN"` | Role forced to `'USER'`, no `password_hash` exposed | `201`, `role === 'USER'` | **PASS** |
| Mutating `POST /api/documents` missing or forged `X-CSRF-Token` | `403 Forbidden` | `403` on missing & forged token | **PASS** |
| Logout session revocation & DB session expiration | `401` on `/api/auth/me` immediately after | `401` on both | **PASS** |
| `SameSite=None` without `Secure`; insecure prod cookie/HTTP/localhost origin | Startup `loadConfig()` throws | Rejected deterministically | **PASS** |
| Upload `.html`, PE `.exe`-as-`.txt`, trailing NUL >8192 bytes, invalid UTF-8, fake PDF, arbitrary ZIP-as-`.docx` | `400 Bad Request` | Rejected deterministically | **PASS** |
| Stored file tampered on disk before `/view` or `/download` (`F-07`) | `500 INTEGRITY_CHECK_FAILED` and `0` `VIEW`/`DOWNLOAD` audit events | Blocked before audit/response; `UPLOAD` only | **PASS** |

### B. Hard Gate G1 — Server-Side Authorisation & Private Storage (`coreSecurity.test.ts`)

| Scenario | Expected | Actual Observed | Status |
|---|---|---|---|
| Owner spoofing `ownerId` on upload + path traversal filename | `ownerId` set to authenticated `User A`; filename sanitized | `201`, `ownerId === userA.id`, `storageKey` hidden | **PASS** |
| `User B` accesses `User A` private doc via `/metadata`, `/view`, `/download` | `403 Forbidden` | `403` on all 3 | **PASS** |
| `User B` probes nonexistent UUID & invalid UUID format | Uniform non-disclosing `403` | Identical `403` error message | **PASS** |
| Direct HTTP GET against `storage_key` and `/.private_storage/...` | `404` / `403` (no public static file access) | `404` | **PASS** |

### C. Hard Gate G3 — Permission-Level Enforcement (`coreSecurity.test.ts`, `adminControls.test.ts`)

| Scenario | Expected | Actual Observed | Status |
|---|---|---|---|
| `VIEW` recipient calls `/view` and `/download` | `200` inline (`no-store`) on `/view`; `403` on `/download` | `200` (`inline;`, `no-store`), `403` on `/download` | **PASS** |
| Duplicate identical active `VIEW` share & PG `23505` race (`conflictHandling.test.ts`) | `409 Conflict` | `409` (`DUPLICATE_PERMISSION` / `EMAIL_EXISTS`) | **PASS** |
| Owner/`ADMIN` upgrades `VIEW` -> `DOWNLOAD`, recipient calls `/download` | `201` update, `200` attachment download | `201`, `200` (`attachment;`) | **PASS** |
| Owner calls `/view` and `/download`; `ADMIN` without explicit share calls `/view` & `/download` | Owner `200`; unshared `ADMIN` `403` | Owner `200`; `ADMIN` `403` on `/view` & `/download` | **PASS** |

### D. Hard Gate G2 — Immediate Access Revocation (`coreSecurity.test.ts` & `securityAcceptance.test.ts`)

| Scenario | Expected | Actual Observed | Status |
|---|---|---|---|
| `User B` views & downloads -> Owner or `ADMIN` revokes -> `User B` retries `/view`, `/download`, `/metadata` | Immediate `403` on all retries | `200` before revoke; `403` immediately after | **PASS** |

### E. Hard Gate G4 — Owner & Administrator Controls (`coreSecurity.test.ts`, `adminControls.test.ts`)

| Scenario | Expected | Actual Observed | Status |
|---|---|---|---|
| `DOWNLOAD` recipient attempts list permissions, reshare (`ownerId` spoof), revoke, delete; Outsider attempts delete | `403 Forbidden` on all | `403` on all 5 unauthorized calls | **PASS** |
| `ADMIN` shares, updates, revokes, deletes another user's document, and inspects `/api/admin/overview` + `/api/audit/events` | Allowed & audited (`actedAsAdmin`, before/after, `ADMIN_INSPECT`); self-share rejected (`400`) | All management & audit checks passed; self-share `400` | **PASS** |
| Owner or `ADMIN` deletes document -> post-delete `/view` | `200` delete, `403` on subsequent `/view` | `200`, then `403` | **PASS** |

### F. Hard Gate G5 — Append-Only, Tamper-Evident Audit Chain & Role Separation (`coreSecurity.test.ts`, `auditRoleHardening.test.ts`)

| Scenario | Expected | Actual Observed | Status |
|---|---|---|---|
| Lifecycle (`LOGIN`, `UPLOAD`, `SHARE`, `VIEW`, failed `403` download, `REVOKE`, `DELETE`) | Exact 1:1 audit events; `0` events for failed `403` | Exact match; `verifyChain().valid === true` | **PASS** |
| `PUT` / `DELETE` on `/api/audit/events/:id` | Rejected (`404`) | `404` on both | **PASS** |
| `10` concurrent parallel `/view` requests (`Promise.all`) | `10` audit events, unbroken sequential hash chain | `10` events recorded, `verifyChain().valid === true` | **PASS** |
| SQL `UPDATE`, `DELETE`, `TRUNCATE`, trigger DDL, and migration-002 fail-safe retry + role hardening (`trustvault_runtime` / `trustvault_app`) | Runtime mutations & privilege escalation blocked in PGlite; failed migration 002 not recorded | All PGlite trigger/role/migration assertions passed | **PASS (PGlite)** |
| Simulated DBA out-of-band edit (trigger disabled, `metadata_json` altered at `seq=2`) | Detected by `AuditService.verifyChain()` | `valid: false`, `firstInvalidSeq: 2` | **PASS** |

### G. Rate Limiting, Proxy Spoofing, Persistence & Frontend (`rateLimitHardening.test.ts`, `extendedThreats.test.ts`, `appSecurity.test.tsx`)

| Scenario | Expected | Actual Observed | Status |
|---|---|---|---|
| `X-Forwarded-For` spoofing with `TRUST_PROXY=false`; per-account throttling with rotating IPs (`TRUST_PROXY=1`); `maxBuckets` cap | Spoofed IPs hit `429` at req 31; victim hits `429` at req 11 while other user unaffected; map bounded `<= 5` | Exact match on all 3 | **PASS** |
| Cross-origin `POST`, SQLi payloads, server restart persistence | `403` CORS, safe SQLi handling, persisted data across restart | All passed | **PASS** |
| Frontend permission badges, action visibility, `firstInvalidSeq` row labels, Blob `403`/`200` download helper | Exact UI capability & error handling behavior | `5/5` tests passed | **PASS** |

---

## 3. Infrastructure-Blocked Items (Reported Honestly as `BLOCKED`)

1. **External PostgreSQL Server Role & Connection Verification:** No external PostgreSQL host, `psql`, or Docker runtime is available in this local environment. Multi-connection role separation (`MIGRATION_DATABASE_URL` schema owner vs. `trustvault_app` `DATABASE_URL`) against a live PostgreSQL server instance is **`BLOCKED`** locally and must be executed against the provisioned DB before submission (`BLOCKED`).
2. **S3 / Cloudflare R2 Private Object Storage:** No S3/R2 bucket credentials are configured locally; `S3PrivateStorage` private bucket read/write/delete behavior against live object storage is **`BLOCKED`** locally.
3. **Public Deployment Acceptance Run:** No hosting platform URL is provisioned in this workspace, so `TARGET_BASE_URL=<public-url> npm run test:acceptance` and live HTTPS/cookie testing are **`BLOCKED`**.
4. **Privileged DBA Threat Boundary (G5):** Even with PostgreSQL role separation (`F-01`), an external actor holding full database superuser/owner credentials could rewrite `audit_events` from `seq = 1`. Mitigating that requires external WORM/KMS root-hash anchoring (documented in `THREATS.md`).
