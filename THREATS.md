# THREATS.md — TrustVault Threat Model

This document details realistic threats against TrustVault, mapped directly to implemented backend mitigations, exact source locations, reproducible tests, and observed results. Proposed future enhancements are separated from verified implemented controls.

---

## 1. Threat Register

### T1 — Insecure Direct Object Reference (IDOR)
- **Threat Description:** An authenticated user enumerates or substitutes another user's document UUID in API URLs or payloads to view, download, share, or delete private files.
- **Attack Scenario:** Attacker (`User B`) observes a document UUID format and sends `GET /api/documents/<UserA_DocID>`, `GET /api/documents/<UserA_DocID>/view`, `GET /api/documents/<UserA_DocID>/download`, or `DELETE /api/documents/<UserA_DocID>`.
- **Potential Impact:** Unauthorized disclosure or destruction of confidential documents.
- **Implemented Mitigation:** `AuthorizationService.authorizeDocument()` validates UUID format, queries `documents` (`deleted_at IS NULL`) and live `document_permissions` (`status = 'ACTIVE'`) against `req.auth.user.id`, and returns a uniform non-disclosing `403 Forbidden` for both unauthorized and nonexistent IDs.
- **Backend Implementation:** [`backend/src/services/authorizationService.ts`](./backend/src/services/authorizationService.ts) (`authorizeDocument`), [`backend/src/routes/documentRoutes.ts`](./backend/src/routes/documentRoutes.ts).
- **Reproducible Test:** `G1 — Server-Side Authorisation` in [`backend/tests/security/coreSecurity.test.ts`](./backend/tests/security/coreSecurity.test.ts).
- **Observed Result:** Passed (`403 Forbidden` with identical error message for unauthorized and nonexistent document UUIDs).

### T2 — Broken Access Control
- **Threat Description:** Missing or inconsistent authentication/authorisation checks on secondary endpoints (metadata, permissions listing, audit logs, admin overview).
- **Attack Scenario:** Unauthenticated caller requests `/api/documents/mine` or `/api/audit/events`; standard `USER` calls `/api/admin/overview`; `ADMIN` attempts to read a private user's document at `/api/documents/:id/view`.
- **Potential Impact:** Sensitive metadata exposure, administrative functionality compromise, or unauthorized content access.
- **Implemented Mitigation:** Router-level `requireAuth` middleware on all protected routers, `requireAdmin` on `/api/admin`, user-scoped `audit_events` filtering for `USER` accounts in `AuditQueryService.listAuditEvents()`, and explicit separation between management (`MANAGE` / `METADATA` for `OWNER` and `ADMIN`) and confidential content access (`VIEW` / `DOWNLOAD` denied to unshared `ADMIN`). All administrative inspections (`/api/admin/overview`, `/api/audit/events`) emit `ADMIN_INSPECT` audit events.
- **Backend Implementation:** [`backend/src/middleware/authMiddleware.ts`](./backend/src/middleware/authMiddleware.ts), [`backend/src/services/authorizationService.ts`](./backend/src/services/authorizationService.ts), [`backend/src/services/auditQueryService.ts`](./backend/src/services/auditQueryService.ts), [`backend/src/routes/systemRoutes.ts`](./backend/src/routes/systemRoutes.ts).
- **Reproducible Test:** `Module A — Authentication` (`coreSecurity.test.ts`), `extendedThreats.test.ts`, and [`backend/tests/security/adminControls.test.ts`](./backend/tests/security/adminControls.test.ts).
- **Observed Result:** Passed (`401` for unauthenticated calls, `403` for non-admin `/api/admin/overview`, `403` for unshared `ADMIN` content read/download, and `ADMIN_INSPECT` events audited).

### T3 — Privilege Escalation
- **Threat Description:** Attacker manipulates registration payloads or document upload/sharing payloads (`role: "ADMIN"`, `ownerId: "<attacker>"`) to elevate privileges or claim ownership.
- **Attack Scenario:** Attacker posts `{ email, password, displayName, role: "ADMIN" }` to `/api/auth/register` or sends `ownerId: attackerId` during upload/share/delete.
- **Potential Impact:** Unauthorized administrative access or takeover of victim documents.
- **Implemented Mitigation:** `AuthService.register()` hardcodes `'USER'` and Zod schemas ignore/strip unrequested `role` fields. `DocumentService` and `SharingService` derive `owner_id` / `actor_id` exclusively from `req.auth.user.id`.
- **Backend Implementation:** [`backend/src/services/authService.ts`](./backend/src/services/authService.ts), [`backend/src/routes/authRoutes.ts`](./backend/src/routes/authRoutes.ts), [`backend/src/routes/documentRoutes.ts`](./backend/src/routes/documentRoutes.ts).
- **Reproducible Test:** `registerAndLogin` privilege escalation check in `coreSecurity.test.ts` and `G4 — Owner-Only Controls` (`coreSecurity.test.ts`).
- **Observed Result:** Passed (`role` remains `'USER'`; `ownerId` spoofing ignored/rejected with `403`).

### T4 — Permission Bypass (`VIEW` Escalating to `DOWNLOAD` or `MANAGE`)
- **Threat Description:** A recipient granted `VIEW` access bypasses disabled UI buttons by directly calling `/api/documents/:id/download` or `/api/documents/:id/permissions`.
- **Attack Scenario:** Attacker with `VIEW` access sends `GET /api/documents/:id/download` via `curl` or attempts `POST /api/documents/:id/permissions` to grant themselves or an accomplice `DOWNLOAD`.
- **Potential Impact:** Unauthorized file exfiltration or unauthorized redistribution.
- **Implemented Mitigation:** `AuthorizationService.authorizeDocument()` distinguishes `VIEW`, `DOWNLOAD`, `METADATA`, and `MANAGE` capabilities at the backend service layer. `/download` requires `DOWNLOAD` (rejecting `VIEW` and unshared `ADMIN` with `403`), recipients cannot self-grant or upgrade shares, and management routes (`POST /permissions`, `DELETE /permissions/:rid`, `DELETE /api/documents/:id`) require `MANAGE` (`OWNER` or explicitly audited `ADMIN`, rejecting `ADMIN` self-share with `400`).
- **Backend Implementation:** [`backend/src/services/authorizationService.ts`](./backend/src/services/authorizationService.ts), [`backend/src/routes/documentRoutes.ts`](./backend/src/routes/documentRoutes.ts), [`backend/src/services/sharingService.ts`](./backend/src/services/sharingService.ts).
- **Reproducible Test:** `G3 — Permission-Level Enforcement`, `G4 — Owner-Only Controls` (`coreSecurity.test.ts`), and `adminControls.test.ts`.
- **Observed Result:** Passed (`VIEW` receives `200` on `/view` and `403` on `/download` and `/permissions`; `ADMIN` governance actions succeed with before/after audit metadata while unshared `ADMIN` `/view` & `/download` return `403`).

### T5 — Revoked-Link Reuse
- **Threat Description:** A previously authorized user bookmarks `/view`, `/download`, or metadata URLs and continues accessing the document after the owner revokes access.
- **Attack Scenario:** User B views/downloads a shared document, Owner revokes User B's permission, and User B immediately replays the exact prior HTTP requests.
- **Potential Impact:** Persistent unauthorized access after revocation.
- **Implemented Mitigation:** Zero permission caching, zero JWT permission claims, and zero signed storage URLs. Every request queries `document_permissions` (`status = 'ACTIVE'`) in PostgreSQL, and `DocumentService.accessDocumentContent()` re-verifies active permission inside a transaction (`FOR SHARE`) before completing delivery. Responses enforce `Cache-Control: no-store, no-cache, must-revalidate, private`.
- **Backend Implementation:** [`backend/src/services/sharingService.ts`](./backend/src/services/sharingService.ts), [`backend/src/services/documentService.ts`](./backend/src/services/documentService.ts), [`backend/src/services/authorizationService.ts`](./backend/src/services/authorizationService.ts).
- **Reproducible Test:** `G2 — Immediate Access Revocation` (`coreSecurity.test.ts`) and `Workflow 7, 8 & G2` (`securityAcceptance.test.ts`).
- **Observed Result:** Passed (every subsequent `/view`, `/download`, and metadata call immediately returned `403`).

### T6 — Public Storage Exposure
- **Threat Description:** Uploaded files are placed in a web-accessible directory or predictable filename path, allowing unauthenticated direct HTTP download.
- **Attack Scenario:** Attacker requests `/.private_storage/<storageKey>`, `/<storageKey>`, or guesses `/uploads/secret-report.pdf`.
- **Potential Impact:** Complete bypass of application authentication and access controls.
- **Implemented Mitigation:** `LocalPrivateStorage` writes outside any Express static route with path-traversal guards (`resolveSafePath`); `S3PrivateStorage` uses private bucket credentials without public ACLs or presigned URLs; `storage_key` uses server-generated UUIDs (`<owner_id>/<doc_id>/<uuid>.bin`) and is omitted from all API DTOs.
- **Backend Implementation:** [`backend/src/storage/localPrivateStorage.ts`](./backend/src/storage/localPrivateStorage.ts), [`backend/src/storage/s3PrivateStorage.ts`](./backend/src/storage/s3PrivateStorage.ts), [`backend/src/services/documentService.ts`](./backend/src/services/documentService.ts).
- **Reproducible Test:** `never exposes raw storage paths via static routes` (`coreSecurity.test.ts`).
- **Observed Result:** Passed (all direct storage URL probes returned `404`/`403` and `storage_key` was absent from API responses).

### T7 — Session Hijacking & Token Leakage
- **Threat Description:** Theft of session tokens via XSS, database compromise, or stale post-logout sessions.
- **Attack Scenario:** Script attempts `document.cookie` extraction; leaked DB backup exposes session tokens; attacker replays a cookie after user logout or session expiry.
- **Potential Impact:** Full account takeover.
- **Implemented Mitigation:** 256-bit random opaque tokens stored only as `SHA-256` hashes (`sessions.token_hash`), delivered in `HttpOnly`, `SameSite=Lax`, `Secure` (enforced in production) cookies; `loadConfig()` rejects `COOKIE_SAME_SITE=none` without `COOKIE_SECURE=true`, rejects `COOKIE_SECURE=false` in production, and requires explicit non-localhost `https://` origins for `APP_ORIGIN` and `CORS_ALLOWED_ORIGINS` in production; logout sets `revoked_at = now()`; expired/revoked sessions are rejected in `AuthService.authenticateToken()`.
- **Backend Implementation:** [`backend/src/services/authService.ts`](./backend/src/services/authService.ts), [`backend/src/routes/authRoutes.ts`](./backend/src/routes/authRoutes.ts), [`backend/src/config.ts`](./backend/src/config.ts).
- **Reproducible Test:** `invalidates session immediately on logout and blocks expired sessions` (`coreSecurity.test.ts`) and [`backend/tests/security/configHardening.test.ts`](./backend/tests/security/configHardening.test.ts).
- **Observed Result:** Passed (`401` immediately after logout/expiry, and startup fails on insecure production cookie or origin settings).

### T8 — Cross-Site Request Forgery (CSRF)
- **Threat Description:** A malicious third-party website tricks an authenticated user's browser into submitting a state-changing request (upload, share, revoke, delete, logout).
- **Attack Scenario:** Victim visits `https://evil-attacker.test` which submits a cross-origin `POST` or form submission to `/api/documents/:id/permissions` using ambient session cookies.
- **Potential Impact:** Silent unauthorized sharing or deletion of confidential documents.
- **Implemented Mitigation:** `SameSite=Lax` session cookies, `createOriginGuard` rejecting disallowed `Origin` headers on non-GET requests, and `requireCsrf` validating a session-bound `X-CSRF-Token` using `crypto.timingSafeEqual`.
- **Backend Implementation:** [`backend/src/middleware/csrfMiddleware.ts`](./backend/src/middleware/csrfMiddleware.ts), [`backend/src/app.ts`](./backend/src/app.ts).
- **Reproducible Test:** `blocks mutating requests missing or forging X-CSRF-Token` (`coreSecurity.test.ts`) and `blocks disallowed cross-origin mutations` (`extendedThreats.test.ts`).
- **Observed Result:** Passed (`403 Forbidden` when CSRF token is absent/forged or `Origin` is untrusted).

### T9 — SQL Injection
- **Threat Description:** Attacker injects SQL syntax into login email, document search filters, or audit filter query parameters.
- **Attack Scenario:** Attacker submits `' OR '1'='1` in `/api/auth/login` or `' OR 1=1 --` in `/api/documents/mine?q=...`.
- **Potential Impact:** Authentication bypass, unauthorized data extraction, or database corruption.
- **Implemented Mitigation:** 100% parameterized SQL queries (`$1, $2, ...`) across every repository/service call plus strict `zod` input validation (email/UUID/enum checks) before queries execute.
- **Backend Implementation:** All files in [`backend/src/services/`](./backend/src/services/) and [`backend/src/routes/`](./backend/src/routes/).
- **Reproducible Test:** `blocks disallowed cross-origin mutations, prevents SQLi` (`extendedThreats.test.ts`).
- **Observed Result:** Passed (login rejected at Zod validation `400`; search treated injection string as literal text returning `0` matches).

### T10 — Malicious File Uploads (Stored XSS / Polyglot Executables)
- **Threat Description:** Attacker uploads `.html`, `.svg`, `.js`, or `.exe` executables (or renames them to `.pdf`/`.txt`) to execute scripts in victims' browsers or distribute malware.
- **Attack Scenario:** Attacker uploads `xss.html` containing `<script>alert(1)</script>`, a Windows PE binary (`MZ...`) renamed `malware.txt`, or plain text disguised as `fake.pdf`.
- **Potential Impact:** Stored XSS session compromise or client-side malware delivery.
- **Implemented Mitigation:** `validateUploadedFile()` enforces size limits (`Multer` + buffer check), blocks active web/executable extensions, validates magic-byte signatures (`%PDF-`, PNG, JPEG, WEBP), verifies ECMA-376 OOXML Central Directory parts (`[Content_Types].xml` + `word/document.xml` or `xl/workbook.xml`) for `.docx`/`.xlsx`, checks the **entire** buffer for NUL bytes and valid strict UTF-8 (`TextDecoder(..., { fatal: true })`) on text formats, strips path traversal from filenames, and serves `/view` with `X-Content-Type-Options: nosniff` and restrictive `Content-Security-Policy`. On read (`accessDocumentContent`), stored bytes are verified against `documents.sha256_checksum` before any audit event or byte response.
- **Backend Implementation:** [`backend/src/utils/fileValidation.ts`](./backend/src/utils/fileValidation.ts), [`backend/src/services/documentService.ts`](./backend/src/services/documentService.ts), [`backend/src/routes/documentRoutes.ts`](./backend/src/routes/documentRoutes.ts).
- **Reproducible Test:** `rejects dangerous file uploads` (`coreSecurity.test.ts`) and [`backend/tests/security/fileIntegrityAndValidation.test.ts`](./backend/tests/security/fileIntegrityAndValidation.test.ts).
- **Observed Result:** Passed (`400` on HTML/PE/fake PDF/trailing NUL/invalid UTF-8/non-OOXML ZIPs; `500 INTEGRITY_CHECK_FAILED` with `0` `VIEW`/`DOWNLOAD` audit events on tampered storage bytes).

### T11 — Audit-Log Tampering
- **Threat Description:** Attacker or insider attempts to alter, forge, or delete audit history via API endpoints or direct SQL updates to hide unauthorized access.
- **Attack Scenario:** Caller sends `PUT`/`DELETE` to `/api/audit/events/:id`; database user attempts `UPDATE audit_events` or `DELETE FROM audit_events`; privileged insider disables triggers and modifies `metadata_json`.
- **Potential Impact:** Repudiation and loss of forensic integrity.
- **Implemented Mitigation:**
  1. Zero update/delete endpoints exposed on `/api/audit`.
  2. PostgreSQL triggers (`trg_audit_events_no_update_delete` and `trg_audit_events_no_truncate` in migration `002`) block `UPDATE`, `DELETE`, and `TRUNCATE` on `audit_events`.
  3. Least-privilege non-owner runtime role (`trustvault_runtime` / `trustvault_app`) validated at runtime via `verifyRuntimeRoleLeastPrivilege()` against separate `MIGRATION_DATABASE_URL` schema-owner credentials.
  4. SHA-256 hash chain (`event_hash = SHA256(previous_hash + ":" + canonical_payload)`) verified sequentially by `AuditService.verifyChain()` and highlighted per-event (`firstInvalidSeq`) in Audit Explorer.
- **Backend Implementation:** [`backend/src/services/auditService.ts`](./backend/src/services/auditService.ts), [`backend/src/db/migrations/001_initial_schema.sql`](./backend/src/db/migrations/001_initial_schema.sql), [`backend/src/db/migrations/002_audit_immutability_and_roles.sql`](./backend/src/db/migrations/002_audit_immutability_and_roles.sql), [`backend/src/db/roleVerification.ts`](./backend/src/db/roleVerification.ts), [`backend/src/routes/auditRoutes.ts`](./backend/src/routes/auditRoutes.ts).
- **Reproducible Test:** `G5` (`coreSecurity.test.ts`) and [`backend/tests/security/auditRoleHardening.test.ts`](./backend/tests/security/auditRoleHardening.test.ts).
- **Observed Result:** Passed in PGlite (API mutations return `404`; `UPDATE`/`DELETE`/`TRUNCATE`/trigger DDL blocked; tampered seq detected). Real external PostgreSQL server check remains `BLOCKED` locally until an external Postgres instance is provisioned.

### T12 — Race Conditions & Unique Constraint Conflicts (Concurrent Audit Writes, Revoke Races & `23505`)
- **Threat Description:** Concurrent requests fork the audit hash chain, drop audit rows, allow a concurrent download past an overlapping revocation, or return `500` on overlapping first-time share/signup inserts (`23505`).
- **Attack Scenario:** 10 parallel `/view` requests hit `/api/audit` concurrently; a share revocation commits while `/download` is mid-flight; overlapping duplicate `INSERT` requests hit `uq_active_document_recipient` or `users_email_key`.
- **Potential Impact:** Broken hash chain, missing audit events, duplicate active permissions, or unhandled `500` error leakage.
- **Implemented Mitigation:**
  1. `AuditService.recordEventInTx()` acquires `pg_advisory_xact_lock(982451653)` inside the transaction to strictly serialize `seq` and `previous_hash -> event_hash` appends.
  2. `DocumentService.accessDocumentContent()` re-checks active permissions (`FOR SHARE`) inside the commit transaction before returning bytes.
  3. Partial unique index `uq_active_document_recipient` + `FOR UPDATE` row lock prevents duplicate active shares, and `errorMiddleware.ts` translates PostgreSQL `23505` unique violations cleanly to HTTP `409` (`DUPLICATE_PERMISSION`, `EMAIL_EXISTS`, `RESOURCE_CONFLICT`).
- **Backend Implementation:** [`backend/src/services/auditService.ts`](./backend/src/services/auditService.ts), [`backend/src/services/documentService.ts`](./backend/src/services/documentService.ts), [`backend/src/services/sharingService.ts`](./backend/src/services/sharingService.ts), [`backend/src/middleware/errorMiddleware.ts`](./backend/src/middleware/errorMiddleware.ts).
- **Reproducible Test:** `serializes concurrent uploads and views` (`coreSecurity.test.ts`) and [`backend/tests/security/conflictHandling.test.ts`](./backend/tests/security/conflictHandling.test.ts).
- **Observed Result:** Passed (`10/10` sequential events with `verifyChain().valid === true`, and `23505` races return `409 Conflict`).

### T13 — Brute-Force Login & Proxy Spoofing (`X-Forwarded-For`)
- **Threat Description:** Automated credential stuffing or password guessing against `/api/auth/login` using spoofed `X-Forwarded-For` headers or distributed IPs, or memory exhaustion via rate-limit bucket churn.
- **Attack Scenario:** Attacker rotates `X-Forwarded-For: 198.51.100.X` headers across `/api/auth/register` or `/api/auth/login` targeting a single victim email.
- **Potential Impact:** Unauthorized account compromise or server OOM via unbounded limiter map growth.
- **Implemented Mitigation:** `TRUST_PROXY` defaults to `false` (ignoring unconfigured `X-Forwarded-For`), `/api/auth` applies IP throttling (`30 req / 60s`), `POST /api/auth/login` additionally enforces per-account throttling (`10 req / 15m` per normalized email), and `createRateLimiter` prunes expired entries and bounds map capacity (`maxBuckets`).
- **Backend Implementation:** [`backend/src/config.ts`](./backend/src/config.ts), [`backend/src/app.ts`](./backend/src/app.ts), [`backend/src/middleware/rateLimitMiddleware.ts`](./backend/src/middleware/rateLimitMiddleware.ts), [`backend/src/routes/authRoutes.ts`](./backend/src/routes/authRoutes.ts).
- **Reproducible Test:** `extendedThreats.test.ts` and [`backend/tests/security/rateLimitHardening.test.ts`](./backend/tests/security/rateLimitHardening.test.ts).
- **Observed Result:** Passed (`429` at request 31 despite spoofed `X-Forwarded-For`, per-account `429` at attempt 11 across rotating IPs behind `TRUST_PROXY=1`, and bounded bucket count `<= maxBuckets`).

---

## 2. Implemented Controls vs. Proposed Future Improvements

| Area | Implemented Today | Proposed Future Improvements |
|---|---|---|
| **Audit Chain Root Trust** | PostgreSQL `UPDATE`/`DELETE`/`TRUNCATE` triggers + `trustvault_runtime` role separation + sequential SHA-256 hash chain | Periodically anchor `head_hash` to an external WORM store or AWS KMS/HSM signature to detect full-chain rewrites by a compromised DBA |
| **Rate Limiting** | In-process IP + per-account login throttling, `TRUST_PROXY=false` default, bounded LRU/expiry eviction | Distributed Redis-backed rate limiting across horizontally scaled replicas |
| **File Encryption at Rest** | Private isolated storage + SHA-256 integrity checksum | Envelope encryption (per-document DEK wrapped by KMS KEK) + ClamAV malware scanning |
| **Document Viewing** | Server-gated `/view` with `no-store` & restrictive CSP | Optional dynamic watermarking rendered per-viewer on PDF/image previews |
| **Authentication** | Argon2id + HttpOnly SameSite cookies + CSRF | TOTP/WebAuthn MFA and device session management UI |
