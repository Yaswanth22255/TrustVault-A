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
