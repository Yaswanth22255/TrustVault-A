# SECURITY_TESTING.md — TrustVault Security Verification Report

## 1. Test Suites & Execution Commands

```bash
# Run all automated security, threat, and acceptance tests
npm test

# Run portable HTTP acceptance suite (local ephemeral server)
npm run test:acceptance

# Run portable HTTP acceptance suite against a live deployed URL
TARGET_BASE_URL=https://your-deployed-url.example.com npm run test:acceptance
```

---

## 2. Executed Test Scenarios & Observed Results (Local Environment)

**Execution Command:** `npm --prefix c:\TrustVault test`  
**Environment:** Node.js `v22.18.0`, Windows, Express 4 + PostgreSQL (`@electric-sql/pglite` running `001_initial_schema.sql` with PL/pgSQL triggers and advisory locks) + `LocalPrivateStorage`.  
**Observed Summary:** `3 test files passed (3)`, `26 tests passed (26)` in `9.85s` (exit code `0`).

### A. Authentication, CSRF, & File Validation (`backend/tests/security/coreSecurity.test.ts`)

| Scenario | Expected | Actual Observed | Status |
|---|---|---|---|
| Unauthenticated `GET /api/documents/mine`, `/view`, `/api/audit/events` | `401 Unauthorized` | `401` on all 3 | Passed |
| Invalid password / unknown email login | `401`, `0` new `LOGIN` audit events | `401` on both, `LOGIN` count unchanged | Passed |
| Signup payload injecting `role: "ADMIN"` | Role forced to `'USER'`, no `password_hash` exposed | `201`, `role === 'USER'` | Passed |
| Mutating `POST /api/documents` missing or forged `X-CSRF-Token` | `403 Forbidden` | `403` on missing & forged token | Passed |
| Logout session revocation & DB session expiration | `401` on `/api/auth/me` immediately after | `401` on both | Passed |
| Upload `.html`, PE `.exe` renamed `.txt`, spoofed `.pdf` | `400 Bad Request` | `400` on all 3 | Passed |

### B. Hard Gate G1 — Server-Side Authorisation & Private Storage (`coreSecurity.test.ts`)

| Scenario | Expected | Actual Observed | Status |
|---|---|---|---|
| Owner spoofing `ownerId` field on upload + path traversal filename | `ownerId` set to authenticated `User A`; path sanitized | `201`, `ownerId === userA.id`, `storageKey` hidden | Passed |
| `User B` accesses `User A` private doc via `/metadata`, `/view`, `/download` | `403 Forbidden` | `403` on all 3 | Passed |
| `User B` probes nonexistent UUID & invalid UUID format | Uniform non-disclosing `403` | Identical `403` error message | Passed |
| Direct HTTP GET against `storage_key` and `/.private_storage/...` | `404` / `403` (no public static file access) | `404` | Passed |

### C. Hard Gate G3 — Permission-Level Enforcement (`coreSecurity.test.ts`)

| Scenario | Expected | Actual Observed | Status |
|---|---|---|---|
| `VIEW` recipient calls `/view` and `/download` | `200` inline (`no-store`) on `/view`; `403` on `/download` | `200` (`inline;`, `no-store`), `403` on `/download` | Passed |
| Duplicate identical active `VIEW` share | `409 Conflict` | `409` | Passed |
| Owner upgrades `VIEW` -> `DOWNLOAD`, recipient calls `/download` | `201` update, `200` attachment download | `201`, `200` (`attachment;`) | Passed |
| Owner calls `/view` and `/download` | `200` on both | `200` on both | Passed |

### D. Hard Gate G2 — Immediate Access Revocation (`coreSecurity.test.ts` & `securityAcceptance.test.ts`)

| Scenario | Expected | Actual Observed | Status |
|---|---|---|---|
| `User B` views & downloads -> `User A` revokes -> `User B` retries `/view`, `/download`, `/metadata` | Immediate `403` on all retries | `200` before revoke; `403` immediately after | Passed |

### E. Hard Gate G4 — Owner-Only Controls (`coreSecurity.test.ts`)

| Scenario | Expected | Actual Observed | Status |
|---|---|---|---|
| `DOWNLOAD` recipient `User B` attempts list permissions, reshare (`ownerId` spoof), revoke, delete; Outsider `User C` attempts delete | `403 Forbidden` on all | `403` on all 5 unauthorized calls | Passed |
| Owner deletes document -> `User B` retries `/view` | `200` delete, `403` on subsequent `/view` | `200`, then `403` | Passed |

### F. Hard Gate G5 — Append-Only, Tamper-Evident Audit Chain (`coreSecurity.test.ts`)

| Scenario | Expected | Actual Observed | Status |
|---|---|---|---|
| Full lifecycle (`UPLOAD`, `SHARE`, `VIEW`, failed `403` download, `REVOKE`) | Exact 1:1 audit events (`REVOKE, VIEW, SHARE, UPLOAD`); `0` events for failed `403` | Exact match; `verifyChain().valid === true` | Passed |
| `PUT` / `DELETE` on `/api/audit/events/:id` | Rejected (`404`) | `404` on both | Passed |
| `10` concurrent parallel `/view` requests (`Promise.all`) | `10` audit events, unbroken sequential hash chain | `10` events recorded, `verifyChain().valid === true` | Passed |
| Direct SQL `UPDATE` / `DELETE` on `audit_events` | Blocked by PostgreSQL trigger | Both rejected matching `/append-only/i` | Passed |
| Simulated DBA out-of-band edit (trigger disabled, `metadata_json` altered at `seq=2`) | Detected by `AuditService.verifyChain()` | `valid: false`, `firstInvalidSeq: 2`, `tampering detected` | Passed |

### G. Extended Threat & Persistence Tests (`backend/tests/security/extendedThreats.test.ts`)

| Scenario | Expected | Actual Observed | Status |
|---|---|---|---|
| 35 rapid login attempts (rate limiter enabled) | `429 Too Many Requests` | `429` triggered | Passed |
| Cross-origin `POST` (`Origin: https://evil-attacker.test`) | `403 Forbidden` | `403` | Passed |
| SQLi strings in login & document search | Safe rejection (`400`) / literal search (`0` results) | `400` / `0` docs | Passed |
| `USER` calls `/api/admin/overview`; `ADMIN` attempts silent `/view` of `User1` doc | `403` for both | `403` for both | Passed |
| Express app + storage re-instantiated over shared persistent DB & disk | Session, document bytes, and audit chain remain valid | `200` on `/view` and `verify.valid === true` | Passed |

### H. Portable End-to-End HTTP Acceptance Suite (`backend/tests/acceptance/securityAcceptance.test.ts`)

- Executed all 7 multi-step workflow & security test blocks (`Workflow 1` through `Workflow 10`, `G1`–`G5`) over real HTTP `fetch` against an ephemeral localhost server (`7/7` passed).

---

## 3. Unresolved Limitations & Pending Verifications

1. **Public Deployment Acceptance Run:** The local environment does not yet have an external PostgreSQL host, S3/R2 bucket, or public hosting URL provisioned (`psql`, `docker`, `vercel` CLIs are absent locally). Therefore `TARGET_BASE_URL=<public-url> npm run test:acceptance` has **not yet been executed against a live public deployment**.
2. **External Postgres Server Integration:** Local automated tests executed against `@electric-sql/pglite` (embedded PostgreSQL WASM). Running against an external managed PostgreSQL server (`TEST_DATABASE_URL=... npm test`) should be executed once the database instance is provisioned.
3. **Privileged DBA Threat Boundary (G5):** While application endpoints and PostgreSQL triggers block row mutations and `verifyChain()` detects partial tampering, a privileged database superuser with full credentials can drop triggers and rewrite the entire chain from `seq = 1`. Mitigating this requires external root-hash anchoring (documented in `THREATS.md`).
