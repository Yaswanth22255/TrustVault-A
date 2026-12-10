# PROMPTS.md — AI-Assisted Development Transparency Log

This document records genuine, dated AI-assisted development sessions for **TrustVault**, including original tasks, generated outputs, identified weaknesses/risks, human review corrections, and corresponding Git commits.

---

## Entry 1 — Dependency Vulnerability Remediation (`multer` 1.x & `zod` <4.6.6)
- **Date:** 2026-12-10
- **Task Assigned to AI:** Configure backend workspace dependencies for Express multipart file uploads and schema validation.
- **What the AI Generated:** Initial `backend/package.json` pinned `multer@^1.4.5-lts.1` and `zod@^3.24.1`.
- **What Was Incorrect, Incomplete, or Risky:** Running `npm install` emitted a deprecation warning on `multer@1.x` citing unpatched security vulnerabilities, and `npm audit --omit=dev` flagged a high-severity memory-exhaustion vulnerability (`GHSA-mrhx-c7xc-m3w5`) in `zod <4.6.6`.
- **What Was Changed and Why:** Upgraded `multer` to `^2.0.0` and `zod` to `^4.6.7`, then re-ran `npm audit --omit=dev` to verify `found 0 vulnerabilities` across production dependencies.
- **Related Git Commit:** `1bff642`

---

## Entry 2 — Audit Hash-Chain Serialization & Determinism (Security / G5)
- **Date:** 2026-12-10
- **Task Assigned to AI:** Design the PostgreSQL `audit_events` schema and SHA-256 hash-chain insertion service so concurrent writers cannot corrupt the ledger.
- **What the AI Generated:** Initial `001_initial_schema.sql` proposed `seq BIGINT GENERATED ALWAYS AS IDENTITY` and `metadata JSONB` for audit event records.
- **What Was Incorrect, Incomplete, or Risky:**
  1. PostgreSQL `IDENTITY` sequences advance even when a transaction rolls back, leaving `seq` gaps and preventing `seq` from being known prior to `INSERT` for inclusion in `event_hash`.
  2. PostgreSQL `JSONB` normalizes/reorders object keys on storage, which would cause recomputed SHA-256 hashes in `AuditService.verifyChain()` to mismatch original hashes computed from `JSON.stringify`.
- **What Was Changed and Why:** Changed `seq` to `BIGINT NOT NULL UNIQUE` populated as `lastSeq + 1` inside `AuditService.recordEventInTx()` under `pg_advisory_xact_lock(982451653)`, guaranteeing strictly contiguous `1..N` numbering with zero rollback gaps. Stored `metadata_json` as deterministic `TEXT` via `canonicalJson()` (sorted keys) and passed backend UTC ISO timestamps explicitly so hash recomputation is 100% deterministic. Verified via 10x concurrent view test and out-of-band tampering detection test.
- **Related Git Commit:** `1bff642`

---

## Entry 3 — Document Preview CSP vs. Script-Blocking Security (Security / G1 & XSS)
- **Date:** 2026-12-10
- **Task Assigned to AI:** Set response headers on `GET /api/documents/:id/view` to prevent XSS and unauthorized caching while supporting the frontend Document Preview page.
- **What the AI Generated:** Initial `documentRoutes.ts` set `Content-Security-Policy: default-src 'none'; sandbox` on `/view`.
- **What Was Incorrect, Incomplete, or Risky:** Setting bare `sandbox` without `object-src`/`frame-ancestors 'self'` blocks Chromium's native PDF plugin inside same-origin `<iframe>` previews, breaking PDF rendering on `/documents/:id/preview`, whereas omitting `frame-ancestors` or `script-src` would weaken clickjacking and active-content protection.
- **What Was Changed and Why:** Configured `/view` with `Content-Security-Policy: default-src 'none'; object-src 'self'; img-src 'self'; style-src 'unsafe-inline'; script-src 'none'; frame-ancestors 'self'`, `X-Content-Type-Options: nosniff`, `Cache-Control: no-store, no-cache, must-revalidate, private`, and `helmet({ frameguard: { action: 'sameorigin' } })`. Combined with strict magic-byte validation rejecting `.html` and `.svg`, this blocks script execution while keeping native PDF/image previews functional.
- **Related Git Commit:** `1bff642`

---

## Entry 4 — Test Harness `PGlite` `rowCount` Discrepancy
- **Date:** 2026-12-10
- **Task Assigned to AI:** Execute the G1–G5 backend security integration tests using an embedded PostgreSQL engine (`@electric-sql/pglite`) running real SQL migrations and triggers.
- **What the AI Generated:** Initial `PgliteDatabase.query()` wrapper in `backend/tests/helpers/testDb.ts` returned `rowCount: res.affectedRows ?? res.rows.length`.
- **What Was Incorrect, Incomplete, or Risky:** On first test execution (`npm test`), all 16 tests failed during login with `401 Unauthorized` because `PGlite` sets `affectedRows` to `0` (not `undefined`) for `SELECT` queries, causing `0 ?? res.rows.length` to evaluate to `0` and making `AuthService.login()` treat valid user lookups as missing.
- **What Was Changed and Why:** Updated `PgliteDatabase.query()` and transaction wrapper to compute `rowCount: res.rows.length > 0 ? res.rows.length : (res.affectedRows ?? 0)` to match `pg` (`node-postgres`) semantics. Re-ran `npm test` and observed all `16/16` security gate tests pass.
- **Related Git Commit:** `1bff642`

---

## Entry 5 — Express v5 Route Param Array Confusion & TypeScript Strictness
- **Date:** 2026-12-10
- **Task Assigned to AI:** Compile backend TypeScript and React Vite frontend workspaces with strict type checking.
- **What the AI Generated:** Route handlers in `documentRoutes.ts` passed `req.params.id` directly into services, and `frontend/src/lib/apiClient.ts` accessed `import.meta.env`.
- **What Was Incorrect, Incomplete, or Risky:** `tsc` failed because `@types/express@5` types route parameters as `string | string[]` (highlighting potential array-type parameter confusion if passed raw), and `frontend` lacked `vite/client` ambient type declarations.
- **What Was Changed and Why:** Added `paramStr()` normalization in `backend/src/routes/documentRoutes.ts` prior to UUID validation in `AuthorizationService` and `SharingService`, and added `frontend/src/vite-env.d.ts`. Both `frontend` and `backend` builds then exited `0`.
- **Related Git Commit:** `1bff642`, `b086c2f`

---

## Entry 6 — Portable Local & Production Acceptance Testing (Security / G1–G5 & Threat Suite)
- **Date:** 2026-12-10
- **Task Assigned to AI:** Create an automated acceptance suite capable of verifying all 10 workflows and hard gates G1–G5 against both local and deployed environments, plus brute-force/SQLi/CORS/restart-persistence threat tests.
- **What the AI Generated:** Initial `coreSecurity.test.ts` used in-process `supertest(app)`, which could not target an external public HTTPS URL.
- **What Was Incorrect, Incomplete, or Risky:** Relying solely on in-process `supertest` leaves live HTTP cookie behavior, reverse-proxy/TLS behavior, and external deployment verification untested.
- **What Was Changed and Why:** Added `backend/tests/acceptance/securityAcceptance.test.ts` (`HttpCookieClient` over standard `fetch`, supporting `TARGET_BASE_URL` for live deployments and ephemeral local HTTP binding otherwise) and `backend/tests/security/extendedThreats.test.ts` (testing `429` rate limiting, CORS origin blocking, SQLi safety, `ADMIN` document isolation, and restart persistence). Executed `npm test`: `3/3` files, `26/26` tests passed locally.
- **Related Git Commit:** `5d3a666`


---

## Entry 7 — Fail-Safe Migration `002`, `TRUNCATE` Protection & Runtime Role Separation (Security / F-01)
- **Date:** 2026-12-10
- **Task Assigned to AI:** Add database-level `TRUNCATE` protection on `audit_events`, separate schema-owner migrations from least-privilege runtime DB execution, and make migration `002` fail safely.
- **What the AI Generated:** First iteration `002_audit_immutability_and_roles.sql` (`09b717b`) wrapped role creation/grants in exception handlers that caught `insufficient_privilege` with `RAISE NOTICE` and left `render.yaml` pointing runtime `DATABASE_URL` directly at the DB owner connection string.
- **What Was Incorrect, Incomplete, or Risky:** Swallowing `insufficient_privilege` caused incomplete role provisioning to be recorded in `schema_migrations` as applied, pre-existing `trustvault_runtime` attributes/memberships were not verified, and production startup did not separate `MIGRATION_DATABASE_URL` from a least-privilege `trustvault_app` `DATABASE_URL`.
- **What Was Changed and Why:** Replaced exception swallowing with fail-fast transactions and validation in `002_audit_immutability_and_roles.sql`, added `backend/src/db/roleVerification.ts` (`verifyRuntimeRoleLeastPrivilege`) and `MIGRATION_DATABASE_URL` support in `config.ts`/`server.ts`, updated `render.yaml`, and added negative migration/role tests in `backend/tests/security/auditRoleHardening.test.ts` (explicitly noting real external PostgreSQL server testing remains `BLOCKED` locally without an external DB instance).
- **Related Git Commit:** `09b717b`, `46ad6da`

---

## Entry 8 — Stitch Network Authentication UI & Application-Wide Dark Palette
- **Date:** 2026-12-10
- **Task Assigned to AI:** Integrate the Google Stitch authentication visual design into `LoginPage.tsx` and `SignUpPage.tsx` and unify the dark palette across the TrustVault frontend without altering backend security controls.
- **What the AI Generated:** The supplied Stitch HTML prototype (`stitch_designs/trustvault_full_screen_network_auth/code.html`) included simulated client-side `setTimeout` authentication and decorative security claims (`AES-256-GCM`, `Zero-Knowledge`).
- **What Was Incorrect, Incomplete, or Risky:** Retaining simulated `setTimeout` login or claiming unverified client-side end-to-end encryption / `AES-256-GCM` would misrepresent actual server-mediated TrustVault security guarantees (`Argon2id` + `HttpOnly` session cookies + server-side SHA-256 checksums & authorization).
- **What Was Changed and Why:** Rebuilt the animated SVG/CSS network canvas (`AuthBackground.tsx`, `AuthLayout.tsx`, `AuthCard.tsx`, `auth.css`) strictly as presentation components behind the real `useAuth()` forms (`LoginPage.tsx`, `SignUpPage.tsx`), omitted unverified cryptographic copy and non-existent password-reset links, unified CSS custom properties (`#111619`, `#1B2529`, `#222E32`, `#6B9F94`), and verified with `npm run build` + `git rm --cached frontend/tsconfig.tsbuildinfo`.
- **Related Git Commit:** `8ce405f`, `1853263`

---

## Entry 9 — Administrator Governance Permissions Without Silent Content Access (Security / F-04 & G4)
- **Date:** 2026-12-10
- **Task Assigned to AI:** Implement the hackathon administrator policy: allow `ADMIN` to share, modify permissions, revoke, delete documents, and inspect system-wide overview/audit records while strictly withholding automatic access to document contents.
- **What the AI Generated:** Earlier `AuthorizationService` rejected `ADMIN` on `MANAGE` operations, `DocumentService.deleteDocument()` filtered `WHERE owner_id = $2`, and `/api/admin/overview` did not record `ADMIN_INSPECT` audit events or expose a metadata-only governance table.
- **What Was Incorrect, Incomplete, or Risky:** Blocking legitimate `ADMIN` governance diverged from G4 requirements, while naively mapping `effectiveRole === 'ADMIN'` to `toDocumentDto()` risked leaking `canView: true` or failing to audit administrative overview/audit inspections.
- **What Was Changed and Why:** Added migration `003_admin_audit_actions.sql` (`ADMIN_INSPECT`), decoupled `canManage`/`canMetadata` from `canView`/`canDownload` in `AuthorizationService` and `DocumentService`, logged before/after metadata (`actedAsAdmin`, `previousPermission`, `newPermission`) across `SHARE`/`REVOKE`/`DELETE`, audited `ADMIN_INSPECT` on `/api/admin/overview` and admin `/api/audit/events` reads, and verified in `backend/tests/security/adminControls.test.ts`.
- **Related Git Commit:** `50ba0ee`

---

## Entry 10 — Concurrency `23505` Handling, Proxy/Account Rate Limiting, Full-Buffer Validation & Read Integrity (Security / F-02, F-03, F-05, F-06, F-07)
- **Date:** 2026-12-10
- **Task Assigned to AI:** Fix medium/low backend hardening findings covering PG `23505` conflicts, `X-Forwarded-For` rate-limit spoofing, full-file validation, read-time SHA-256 verification, and production config guards.
- **What the AI Generated:** Initial code always called `app.set('trust proxy', 1)`, had unbounded in-memory rate-limit `Map`s, scanned only `8192` bytes for NUL in `.txt`, checked only `PK\x03\x04` for `.docx`/`.xlsx`, omitted `23505` error mapping, allowed `SameSite=None` with `Secure=false`, and served stored bytes without verifying `sha256_checksum` prior to `VIEW`/`DOWNLOAD` auditing.
- **What Was Incorrect, Incomplete, or Risky:** Attackers could bypass IP throttling by rotating `X-Forwarded-For`, disguise arbitrary ZIPs as `.docx` or hide NUL bytes past offset 8192, trigger HTTP `500` on PG `23505` races, or get `VIEW`/`DOWNLOAD` audit events recorded for corrupted storage objects.
- **What Was Changed and Why:** Mapped `23505` to `409` (`conflictHandling.test.ts`); defaulted `TRUST_PROXY=false`, added normalized per-email login throttling & bounded bucket eviction (`rateLimitHardening.test.ts`); added full-buffer fatal UTF-8 + ZIP Central Directory OOXML checks + pre-audit `timingSafeEqual` SHA-256 verification (`fileIntegrityAndValidation.test.ts`); and enforced production HTTPS/cookie validation (`configHardening.test.ts`).
- **Related Git Commit:** `18cae8c`, `077a0be`, `df5de66`, `ccdc97a`

---

## Entry 11 — Frontend StrictMode Audit Dedupe, Blob Download Errors & Integrity Row Highlighting (F-08 & F-09)
- **Date:** 2026-12-10
- **Task Assigned to AI:** Resolve duplicate `VIEW` events in React `<StrictMode>`, handle revoked download `403` errors gracefully in the UI, highlight exact broken audit rows, and add automated frontend + `LOGIN`/`DELETE` audit regression tests.
- **What the AI Generated:** `DocumentPreviewPage.tsx` fired raw un-coalesced `fetch(/view)` inside `useEffect`, raw `<a href=".../download">` links navigated users into raw `403` JSON when revoked, `AuditExplorerPage.tsx` colored all rows identically on chain failure, and `frontend/` had no automated test suite.
- **What Was Incorrect, Incomplete, or Risky:** Development `<StrictMode>` double-mounts emitted two `VIEW` audit records per text preview, raw anchor downloads produced poor error UX after permission revocation, and tampered chain prefixes obscured `firstInvalidSeq`.
- **What Was Changed and Why:** Coalesced back-to-back StrictMode loads (`loadDocumentPreview`), replaced download anchors with `downloadProtectedDocument()` surfacing `ApiError` via toasts, added `getEventIntegrityBadge()` per-seq highlighting, added `LOGIN`/`DELETE` assertions to `coreSecurity.test.ts`, and added `frontend/src/__tests__/appSecurity.test.tsx`.
- **Related Git Commit:** `861674b`
