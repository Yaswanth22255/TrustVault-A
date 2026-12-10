import crypto from 'node:crypto';
import type { AuditAction, AuditEventRow, Database, DbClient } from '../db/types.js';
import { canonicalJson, sha256Hex } from '../utils/crypto.js';

export const AUDIT_CHAIN_LOCK_KEY = 982451653; // Fixed lock key for serializing audit chain appends
export const GENESIS_HASH = '0'.repeat(64);

export interface RecordAuditInput {
  actorId: string | null;
  action: AuditAction;
  documentId?: string | null;
  targetUserId?: string | null;
  metadata?: Record<string, unknown>;
}

export interface AuditChainVerificationResult {
  valid: boolean;
  totalEvents: number;
  checkedEvents: number;
  headHash: string;
  firstInvalidSeq: number | null;
  reason: string | null;
}

export function buildCanonicalAuditPayload(fields: {
  seq: number;
  id: string;
  actorId: string | null;
  action: AuditAction;
  documentId: string | null;
  targetUserId: string | null;
  createdAtIso: string;
  metadataJson: string;
}): string {
  return canonicalJson({
    seq: fields.seq,
    id: fields.id,
    actorId: fields.actorId,
    action: fields.action,
    documentId: fields.documentId,
    targetUserId: fields.targetUserId,
    createdAt: fields.createdAtIso,
    metadata: fields.metadataJson,
  });
}

export function computeAuditEventHash(previousHash: string, canonicalPayload: string): string {
  return sha256Hex(`${previousHash}:${canonicalPayload}`);
}

export class AuditService {
  /**
   * Appends a single tamper-evident audit event inside an existing transaction.
   * Acquires a transaction-scoped PostgreSQL advisory lock to serialize concurrent writers
   * and guarantee strictly contiguous seq ordering and an unbroken hash chain.
   */
  async recordEventInTx(tx: DbClient, input: RecordAuditInput): Promise<AuditEventRow> {
    await tx.query('SELECT pg_advisory_xact_lock($1)', [AUDIT_CHAIN_LOCK_KEY]);

    const tailRes = await tx.query<{ seq: string | number; event_hash: string }>(
      'SELECT seq, event_hash FROM audit_events ORDER BY seq DESC LIMIT 1',
    );

    const lastSeq = tailRes.rowCount > 0 ? Number(tailRes.rows[0].seq) : 0;
    const previousHash = tailRes.rowCount > 0 ? tailRes.rows[0].event_hash : GENESIS_HASH;
    const nextSeq = lastSeq + 1;

    const id = crypto.randomUUID();
    const createdAtIso = new Date().toISOString();
    const metadataJson = canonicalJson(input.metadata ?? {});
    const documentId = input.documentId ?? null;
    const targetUserId = input.targetUserId ?? null;

    const canonicalPayload = buildCanonicalAuditPayload({
      seq: nextSeq,
      id,
      actorId: input.actorId,
      action: input.action,
      documentId,
      targetUserId,
      createdAtIso,
      metadataJson,
    });

    const eventHash = computeAuditEventHash(previousHash, canonicalPayload);

    const inserted = await tx.query<AuditEventRow>(
      `INSERT INTO audit_events (
         seq, id, actor_id, action, document_id, target_user_id,
         created_at, metadata_json, previous_hash, event_hash
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING *`,
      [
        nextSeq,
        id,
        input.actorId,
        input.action,
        documentId,
        targetUserId,
        createdAtIso,
        metadataJson,
        previousHash,
        eventHash,
      ],
    );

    return inserted.rows[0];
  }

  async recordEvent(db: Database, input: RecordAuditInput): Promise<AuditEventRow> {
    return db.withTransaction((tx) => this.recordEventInTx(tx, input));
  }

  async verifyChain(db: Database): Promise<AuditChainVerificationResult> {
    const res = await db.query<AuditEventRow>(
      'SELECT * FROM audit_events ORDER BY seq ASC',
    );

    const events = res.rows;
    let expectedPrevHash = GENESIS_HASH;
    let expectedSeq = 1;

    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      const seqNum = Number(ev.seq);

      if (seqNum !== expectedSeq) {
        return {
          valid: false,
          totalEvents: events.length,
          checkedEvents: i,
          headHash: expectedPrevHash,
          firstInvalidSeq: seqNum,
          reason: `Sequence gap or mismatch: expected seq ${expectedSeq}, found ${seqNum}`,
        };
      }

      if (ev.previous_hash !== expectedPrevHash) {
        return {
          valid: false,
          totalEvents: events.length,
          checkedEvents: i,
          headHash: expectedPrevHash,
          firstInvalidSeq: seqNum,
          reason: `Previous hash mismatch at seq ${seqNum}`,
        };
      }

      const createdAtIso = new Date(ev.created_at).toISOString();
      const canonicalPayload = buildCanonicalAuditPayload({
        seq: seqNum,
        id: ev.id,
        actorId: ev.actor_id,
        action: ev.action,
        documentId: ev.document_id,
        targetUserId: ev.target_user_id,
        createdAtIso,
        metadataJson: ev.metadata_json,
      });

      const recomputed = computeAuditEventHash(ev.previous_hash, canonicalPayload);
      if (recomputed !== ev.event_hash) {
        return {
          valid: false,
          totalEvents: events.length,
          checkedEvents: i,
          headHash: expectedPrevHash,
          firstInvalidSeq: seqNum,
          reason: `Event hash mismatch (tampering detected) at seq ${seqNum}`,
        };
      }

      expectedPrevHash = ev.event_hash;
      expectedSeq += 1;
    }

    return {
      valid: true,
      totalEvents: events.length,
      checkedEvents: events.length,
      headHash: expectedPrevHash,
      firstInvalidSeq: null,
      reason: null,
    };
  }
}
