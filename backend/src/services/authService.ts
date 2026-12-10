import crypto from 'node:crypto';
import argon2 from 'argon2';
import type { Database, SessionRow, UserRole, UserRow } from '../db/types.js';
import {
  ConflictError,
  UnauthorizedError,
} from '../utils/errors.js';
import { randomTokenBase64Url, randomTokenHex, sha256Hex } from '../utils/crypto.js';
import { AuditService } from './auditService.js';

export interface PublicUser {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  createdAt: string;
}

export interface AuthSessionContext {
  user: PublicUser;
  sessionId: string;
  csrfToken: string;
  expiresAt: string;
}

export function toPublicUser(row: UserRow): PublicUser {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    role: row.role,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export class AuthService {
  constructor(
    private readonly db: Database,
    private readonly auditService: AuditService,
    private readonly sessionTtlMs: number,
  ) {}

  async register(input: {
    email: string;
    password: string;
    displayName: string;
  }): Promise<PublicUser> {
    const email = input.email.trim().toLowerCase();
    const displayName = input.displayName.trim();

    const existing = await this.db.query<{ id: string }>(
      'SELECT id FROM users WHERE email = $1',
      [email],
    );
    if (existing.rowCount > 0) {
      throw new ConflictError('An account with this email already exists', 'EMAIL_EXISTS');
    }

    const passwordHash = await argon2.hash(input.password, {
      type: argon2.argon2id,
      memoryCost: 19456,
      timeCost: 2,
      parallelism: 1,
    });

    const userId = crypto.randomUUID();
    const res = await this.db.query<UserRow>(
      `INSERT INTO users (id, email, display_name, password_hash, role)
       VALUES ($1, $2, $3, $4, 'USER')
       RETURNING *`,
      [userId, email, displayName, passwordHash],
    );

    return toPublicUser(res.rows[0]);
  }

  async login(input: {
    email: string;
    password: string;
    ipAddress?: string;
    userAgent?: string;
  }): Promise<{ rawToken: string; context: AuthSessionContext }> {
    const email = input.email.trim().toLowerCase();

    const userRes = await this.db.query<UserRow>(
      'SELECT * FROM users WHERE email = $1',
      [email],
    );

    if (userRes.rowCount === 0) {
      throw new UnauthorizedError('Invalid email or password', 'INVALID_CREDENTIALS');
    }

    const userRow = userRes.rows[0];
    const valid = await argon2.verify(userRow.password_hash, input.password);
    if (!valid) {
      throw new UnauthorizedError('Invalid email or password', 'INVALID_CREDENTIALS');
    }

    const rawToken = randomTokenBase64Url(32);
    const tokenHash = sha256Hex(rawToken);
    const csrfSecret = randomTokenHex(32);
    const sessionId = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + this.sessionTtlMs);

    await this.db.withTransaction(async (tx) => {
      await tx.query(
        `INSERT INTO sessions (id, token_hash, user_id, csrf_secret, expires_at, ip_address, user_agent)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          sessionId,
          tokenHash,
          userRow.id,
          csrfSecret,
          expiresAt.toISOString(),
          input.ipAddress ?? null,
          input.userAgent ?? null,
        ],
      );

      await this.auditService.recordEventInTx(tx, {
        actorId: userRow.id,
        action: 'LOGIN',
        metadata: {
          sessionId,
          ipAddress: input.ipAddress ?? null,
        },
      });
    });

    return {
      rawToken,
      context: {
        user: toPublicUser(userRow),
        sessionId,
        csrfToken: csrfSecret,
        expiresAt: expiresAt.toISOString(),
      },
    };
  }

  async authenticateToken(rawToken: string): Promise<AuthSessionContext | null> {
    if (!rawToken) return null;
    const tokenHash = sha256Hex(rawToken);

    const res = await this.db.query<
      SessionRow & {
        u_id: string;
        u_email: string;
        u_display_name: string;
        u_role: UserRole;
        u_created_at: Date | string;
      }
    >(
      `SELECT s.*,
              u.id AS u_id,
              u.email AS u_email,
              u.display_name AS u_display_name,
              u.role AS u_role,
              u.created_at AS u_created_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = $1
         AND s.revoked_at IS NULL
         AND s.expires_at > now()`,
      [tokenHash],
    );

    if (res.rowCount === 0) {
      return null;
    }

    const row = res.rows[0];
    return {
      user: {
        id: row.u_id,
        email: row.u_email,
        displayName: row.u_display_name,
        role: row.u_role,
        createdAt: new Date(row.u_created_at).toISOString(),
      },
      sessionId: row.id,
      csrfToken: row.csrf_secret,
      expiresAt: new Date(row.expires_at).toISOString(),
    };
  }

  async logout(sessionId: string): Promise<void> {
    await this.db.query(
      'UPDATE sessions SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL',
      [sessionId],
    );
  }
}
