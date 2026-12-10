# HACKATHON_ACCEPTANCE.md — Marking Criteria Traceability & Acceptance Matrix

This document maps every TrustVault hackathon marking criterion, hard gate (`G1`, `G2`, `G4`, `G5`), and functional workflow to exact source files, API endpoints, database mechanisms, automated tests, observed results, and remaining limitations.

> **Status:** In Progress — updated continuously as phases complete and verified strictly against executed test outputs.

---

## 1. Marking-Criteria Traceability Matrix

| Category (Marks) | Requirement | Implementation Location | API Endpoint | Database Mechanism | Automated Test | Execution Result | Evidence / Limitations |
|---|---|---|---|---|---|---|---|
| **Security (35)** | G1: Server-side authorisation & zero public storage URLs | Pending Phase 2-3 | Pending | Pending | Pending | Not yet run | Pending |
| **Security (35)** | G2: Immediate access revocation | Pending Phase 3 | Pending | Pending | Pending | Not yet run | Pending |
| **Security (35)** | G3: VIEW vs DOWNLOAD enforcement | Pending Phase 3 | Pending | Pending | Pending | Not yet run | Pending |
| **Security (35)** | G4: Owner-only sharing/revocation/deletion | Pending Phase 3 | Pending | Pending | Pending | Not yet run | Pending |
| **Security (35)** | G5: Append-only, hash-chained audit trail | Pending Phase 3 | Pending | Pending | Pending | Not yet run | Pending |
| **Security (35)** | Auth, Argon2id, HttpOnly/SameSite cookies, CSRF, upload validation | Pending Phase 2 | Pending | Pending | Pending | Not yet run | Pending |
| **Threat Thinking (15)** | Complete threat model (`THREATS.md`) with mapped tests | Pending Phase 6 | N/A | N/A | Pending | Not yet run | Pending |
| **Functionality (15)** | 10 core end-to-end workflows without mocks | Pending Phase 2-4 | Pending | Pending | Pending | Not yet run | Pending |
| **AI-PROMPTS (15)** | 5+ genuine dated AI entries (`PROMPTS.md`), >=2 security | [PROMPTS.md](./PROMPTS.md) | N/A | N/A | Manual review | In progress | Updated per phase |
| **Engineering (10)** | Migrations, FK/constraints, persistence, safe errors, reproducible tests | Pending Phase 2-6 | N/A | `001_initial_schema.sql` | Pending | Not yet run | Pending |
| **Docs, Deploy & Demo (10)** | `README.md`, `SECURITY_TESTING.md`, public deployment verification | Pending Phase 6 | N/A | N/A | Pending | Not yet run | Pending |

---

## 2. Hard-Gate Release Status

| Gate | Requirement | Local Status | Production Status |
|---|---|---|---|
| **G1** | Server-Side Authorisation | Pending | Pending |
| **G2** | Immediate Access Revocation | Pending | Pending |
| **G4** | Owner-Only Controls | Pending | Pending |
| **G5** | Append-Only, Tamper-Evident Audit Trail | Pending | Pending |
