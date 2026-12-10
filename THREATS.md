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
- **Implemented Mitigation:** Router-level `requireAuth` middleware on all protected routers, `requireAdmin` on `/api/admin`, user-scoped `audit_events` filtering for `USER` accounts in `AuditQueryService.listAuditEvents()`, and strict owner/share isolation in `AuthorizationService` (even `ADMIN` cannot silently read private user documents).
- **Backend Implementation:** [`backend/src/middleware/authMiddleware.ts`](./backend/src/middleware/authMiddleware.ts), [`backend/src/services/auditQueryService.ts`](./backend/src/services/auditQueryService.ts), [`backend/src/routes/systemRoutes.ts`](./backend/src/routes/systemRoutes.ts).
- **Reproducible Test:** `Module A — Authentication` (`coreSecurity.test.ts`) and `blocks disallowed cross-origin mutations, prevents SQLi, and enforces ADMIN document isolation` (`extendedThreats.test.ts`).
- **Observed Result:** Passed (`401` for unauthenticated calls, `403` for non-admin `/api/admin/overview` and admin silent document read).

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
- **Implemented Mitigation:** `AuthorizationService.authorizeDocument()` distinguishes `VIEW`, `DOWNLOAD`, and `MANAGE` capabilities at the backend service layer. `/download` requires `DOWNLOAD` (rejecting `VIEW` with `403`), and sharing/deletion routes require `MANAGE` (owner-only).
- **Backend Implementation:** [`backend/src/services/authorizationService.ts`](./backend/src/services/authorizationService.ts), [`backend/src/routes/documentRoutes.ts`](./backend/src/routes/documentRoutes.ts).
- **Reproducible Test:** `G3 — Permission-Level Enforcement` and `G4 — Owner-Only Controls` (`coreSecurity.test.ts`).
- **Observed Result:** Passed (`VIEW` receives `200` on `/view`, `403` on `/download`, and `403` on `/permissions`).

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
- **Implemented Mitigation:** 256-bit random opaque tokens stored only as `SHA-256` hashes (`sessions.token_hash`), delivered in `HttpOnly`, `SameSite=Lax`, `Secure` (production) cookies; logout sets `revoked_at = now()`; expired/revoked sessions are rejected in `AuthService.authenticateToken()`.
- **Backend Implementation:** [`backend/src/services/authService.ts`](./backend/src/services/authService.ts), [`backend/src/routes/authRoutes.ts`](./backend/src/routes/authRoutes.ts).
- **Reproducible Test:** `invalidates session immediately on logout and blocks expired sessions` (`coreSecurity.test.ts`).
- **Observed Result:** Passed (`401` immediately after logout and after session expiry).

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
- **Implemented Mitigation:** `validateUploadedFile()` enforces size limits (`Multer` + buffer check), blocks active web/executable extensions, validates magic-byte signatures (`%PDF-`, PNG, JPEG, WEBP, ZIP/Office, clean UTF-8 without NUL/PE/ELF headers), strips path traversal from filenames, and serves `/view` with `X-Content-Type-Options: nosniff` and restrictive `Content-Security-Policy`.
- **Backend Implementation:** [`backend/src/utils/fileValidation.ts`](./backend/src/utils/fileValidation.ts), [`backend/src/routes/documentRoutes.ts`](./backend/src/routes/documentRoutes.ts).
- **Reproducible Test:** `rejects dangerous file uploads` (`coreSecurity.test.ts`).
- **Observed Result:** Passed (`400 Bad Request` for HTML, PE-as-TXT, and spoofed PDF).

### T11 — Audit-Log Tampering
- **Threat Description:** Attacker or insider attempts to alter, forge, or delete audit history via API endpoints or direct SQL updates to hide unauthorized access.
- **Attack Scenario:** Caller sends `PUT`/`DELETE` to `/api/audit/events/:id`; database user attempts `UPDATE audit_events` or `DELETE FROM audit_events`; privileged insider disables triggers and modifies `metadata_json`.
- **Potential Impact:** Repudiation and loss of forensic integrity.
- **Implemented Mitigation:**
  1. Zero update/delete endpoints exposed on `/api/audit`.
  2. PostgreSQL trigger `trg_audit_events_no_update_delete` raises an exception on any `UPDATE` or `DELETE`.
  3. SHA-256 hash chain (`event_hash = SHA256(previous_hash + ":" + canonical_payload)`) verified sequentially by `AuditService.verifyChain()`.
- **Backend Implementation:** [`backend/src/services/auditService.ts`](./backend/src/services/auditService.ts), [`backend/src/db/migrations/001_initial_schema.sql`](./backend/src/db/migrations/001_initial_schema.sql), [`backend/src/routes/auditRoutes.ts`](./backend/src/routes/auditRoutes.ts).
- **Reproducible Test:** `G5 — Append-Only, Tamper-Evident Audit Chain` (`coreSecurity.test.ts`).
- **Observed Result:** Passed (API mutations return `404`, SQL `UPDATE`/`DELETE` throw `append-only` error, and simulated out-of-band edit is caught by `verifyChain()` at the exact modified `seq`).

### T12 — Race Conditions (Concurrent Audit Writes & Revoke-vs-Access Races)
- **Threat Description:** Concurrent requests fork the audit hash chain, drop audit rows, or allow a concurrent download to slip past an overlapping revocation.
- **Attack Scenario:** 10 parallel `/view` requests hit `/api/audit` concurrently; a share revocation commits while a `/download` request is mid-flight; duplicate share requests race to insert two `ACTIVE` rows.
- **Potential Impact:** Broken hash chain, missing audit events, or duplicate active permissions.
- **Implemented Mitigation:**
  1. `AuditService.recordEventInTx()` acquires `pg_advisory_xact_lock(982451653)` inside the transaction to strictly serialize `seq` and `previous_hash -> event_hash` appends.
  2. `DocumentService.accessDocumentContent()` re-checks active permissions (`FOR SHARE`) inside the commit transaction before returning bytes.
  3. Partial unique index `uq_active_document_recipient` + `FOR UPDATE` row lock prevents duplicate active shares.
- **Backend Implementation:** [`backend/src/services/auditService.ts`](./backend/src/services/auditService.ts), [`backend/src/services/documentService.ts`](./backend/src/services/documentService.ts), [`backend/src/services/sharingService.ts`](./backend/src/services/sharingService.ts).
- **Reproducible Test:** `serializes concurrent uploads and views without missing or broken hash chain links` (`coreSecurity.test.ts`).
- **Observed Result:** Passed (10/10 parallel requests recorded 10 sequential audit events with `verifyChain().valid === true`).

### T13 — Brute-Force Login Attempts
- **Threat Description:** Automated credential stuffing or password guessing against `/api/auth/login`.
- **Attack Scenario:** Attacker fires rapid repeated `POST /api/auth/login` attempts from an IP address.
- **Potential Impact:** Unauthorized account compromise.
- **Implemented Mitigation:** `createRateLimiter` throttles `/api/auth/login` and `/api/auth/register` (`30` requests per `60s` window per IP, returning `429` with `Retry-After`) paired with Argon2id memory-hard password verification and uniform `401 Invalid email or password` responses.
- **Backend Implementation:** [`backend/src/middleware/rateLimitMiddleware.ts`](./backend/src/middleware/rateLimitMiddleware.ts), [`backend/src/services/authService.ts`](./backend/src/services/authService.ts).
- **Reproducible Test:** `enforces rate limiting on brute-force login attempts (429)` (`extendedThreats.test.ts`).
- **Observed Result:** Passed (`429 Too Many Requests` triggered deterministically).

---

## 2. Implemented Controls vs. Proposed Future Improvements

| Area | Implemented Today | Proposed Future Improvements |
|---|---|---|
| **Audit Chain Root Trust** | PostgreSQL `BEFORE UPDATE OR DELETE` trigger + sequential SHA-256 hash chain | Periodically anchor `head_hash` to an external WORM store or AWS KMS/HSM signature to detect full-chain rewrites by a compromised DBA |
| **Rate Limiting** | In-process IP rate limiter on auth endpoints | Distributed Redis-backed IP + account-level exponential backoff across multi-instance clusters |
| **File Encryption at Rest** | Private isolated storage + SHA-256 integrity checksum | Envelope encryption (per-document DEK wrapped by KMS KEK) + ClamAV malware scanning |
| **Document Viewing** | Server-gated `/view` with `no-store` & restrictive CSP | Optional dynamic watermarking rendered per-viewer on PDF/image previews |
| **Authentication** | Argon2id + HttpOnly SameSite cookies + CSRF | TOTP/WebAuthn MFA and device session management UI |
