import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { runMigrations } from '../../src/db/migrate.js';
import { LocalPrivateStorage } from '../../src/storage/localPrivateStorage.js';
import { validateUploadedFile } from '../../src/utils/fileValidation.js';
import { PgliteDatabase } from '../helpers/testDb.js';

function buildMinimalZip(entries: Array<{ name: string; content: string }>): Buffer {
  const localChunks: Buffer[] = [];
  const centralChunks: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const dataBuf = Buffer.from(entry.content, 'utf8');

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 8);
    localHeader.writeUInt32LE(dataBuf.length, 18);
    localHeader.writeUInt32LE(dataBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);

    localChunks.push(localHeader, nameBuf, dataBuf);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt32LE(dataBuf.length, 20);
    centralHeader.writeUInt32LE(dataBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt32LE(offset, 42);

    centralChunks.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + dataBuf.length;
  }

  const centralDir = Buffer.concat(centralChunks);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localChunks, centralDir, eocd]);
}

describe('F-03 & F-07 — Complete Upload Content Validation & Storage SHA-256 Verification', () => {
  let db: PgliteDatabase;
  let storageDir: string;
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.DISABLE_RATE_LIMIT_FOR_TESTS = 'true';
    storageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'trustvault-f03-f07-'));
    const cfg = loadConfig({
      NODE_ENV: 'test',
      STORAGE_PROVIDER: 'local',
      STORAGE_LOCAL_DIR: storageDir,
      COOKIE_SECURE: 'false',
      SERVE_FRONTEND: 'false',
    });
    db = new PgliteDatabase();
    await runMigrations(db);
    app = createApp({ config: cfg, db, storage: new LocalPrivateStorage(storageDir) });
  });

  afterAll(async () => {
    await db.close();
    await fs.rm(storageDir, { recursive: true, force: true });
  });

  it('rejects trailing NUL bytes past 8192, invalid UTF-8 sequences, and fake ZIPs disguised as OOXML (F-03)', () => {
    // 1. NUL byte injected at byte 9000 inside .txt
    const payloadWithLateNul = Buffer.concat([
      Buffer.alloc(9000, 0x41),
      Buffer.from([0x00]),
      Buffer.from('trailing-binary', 'ascii'),
    ]);
    expect(() =>
      validateUploadedFile({
        originalName: 'late-nul.txt',
        declaredMimeType: 'text/plain',
        buffer: payloadWithLateNul,
        maxBytes: 1024 * 1024,
      }),
    ).toThrow(/signature|corrupted/i);

    // 2. Invalid UTF-8 byte sequence in .txt and .csv
    const invalidUtf8 = Buffer.from([0x48, 0x65, 0x6c, 0x6c, 0x6f, 0xff, 0xfe, 0x20]);
    expect(() =>
      validateUploadedFile({
        originalName: 'bad-utf8.txt',
        declaredMimeType: 'text/plain',
        buffer: invalidUtf8,
        maxBytes: 1024 * 1024,
      }),
    ).toThrow(/signature|corrupted/i);

    // 3. Valid UTF-8 multibyte text (> 8192 bytes) passes
    const validUtf8Text = Buffer.from('TrustVault UTF-8 audit check — ✓ '.repeat(400), 'utf8');
    expect(validUtf8Text.length).toBeGreaterThan(8192);
    expect(
      validateUploadedFile({
        originalName: 'valid-utf8.txt',
        declaredMimeType: 'text/plain',
        buffer: validUtf8Text,
        maxBytes: 1024 * 1024,
      }).mimeType,
    ).toBe('text/plain');

    // 4. Plain ZIP (e.g. arbitrary archive with payload.exe) renamed to .docx is rejected
    const fakeZipDocx = buildMinimalZip([{ name: 'payload.exe', content: 'MZ-stub' }]);
    expect(() =>
      validateUploadedFile({
        originalName: 'fake.docx',
        declaredMimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        buffer: fakeZipDocx,
        maxBytes: 1024 * 1024,
      }),
    ).toThrow(/signature|corrupted/i);

    // 5. Spreadsheet OOXML renamed to .docx is rejected
    const xlsxZip = buildMinimalZip([
      { name: '[Content_Types].xml', content: '<Types/>' },
      { name: 'xl/workbook.xml', content: '<workbook/>' },
    ]);
    expect(() =>
      validateUploadedFile({
        originalName: 'wrong-ooxml.docx',
        declaredMimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        buffer: xlsxZip,
        maxBytes: 1024 * 1024,
      }),
    ).toThrow(/signature|corrupted/i);

    // 6. Genuine OOXML .docx and .xlsx structures pass
    const validDocx = buildMinimalZip([
      { name: '[Content_Types].xml', content: '<Types/>' },
      { name: 'word/document.xml', content: '<w:document/>' },
    ]);
    expect(
      validateUploadedFile({
        originalName: 'genuine.docx',
        declaredMimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        buffer: validDocx,
        maxBytes: 1024 * 1024,
      }).mimeType,
    ).toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.document');

    expect(
      validateUploadedFile({
        originalName: 'genuine.xlsx',
        declaredMimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        buffer: xlsxZip,
        maxBytes: 1024 * 1024,
      }).mimeType,
    ).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  });

  it('rejects corrupted stored file bytes on VIEW/DOWNLOAD and does NOT emit VIEW/DOWNLOAD audit events (F-07)', async () => {
    const ownerAgent = request.agent(app);
    await ownerAgent.post('/api/auth/register').send({
      email: 'owner-f07@trustvault.test',
      displayName: 'Owner F07',
      password: 'Password!2026',
    });
    const login = await ownerAgent.post('/api/auth/login').send({
      email: 'owner-f07@trustvault.test',
      password: 'Password!2026',
    });
    const csrf = login.body.csrfToken;

    const upload = await ownerAgent
      .post('/api/documents')
      .set('x-csrf-token', csrf)
      .attach('file', Buffer.from('Authentic immutable document content.', 'utf8'), {
        filename: 'integrity-check.txt',
        contentType: 'text/plain',
      });
    expect(upload.status).toBe(201);
    const docId = upload.body.document.id as string;

    // Fetch raw storage key from DB and tamper with stored bytes on disk
    const docRow = await db.query<{ storage_key: string }>(
      'SELECT storage_key FROM documents WHERE id = $1',
      [docId],
    );
    const storagePath = path.join(storageDir, docRow.rows[0].storage_key);
    await fs.writeFile(storagePath, Buffer.from('TAMPERED CONTENT IN STORAGE!', 'utf8'));

    const viewRes = await ownerAgent.get(`/api/documents/${docId}/view`);
    expect(viewRes.status).toBe(500);
    expect(viewRes.body.error.code).toBe('INTEGRITY_CHECK_FAILED');

    const downloadRes = await ownerAgent.get(`/api/documents/${docId}/download`);
    expect(downloadRes.status).toBe(500);
    expect(downloadRes.body.error.code).toBe('INTEGRITY_CHECK_FAILED');

    // Confirm only UPLOAD audit event exists for this document — zero VIEW or DOWNLOAD events recorded
    const eventsRes = await ownerAgent.get(`/api/audit/events?documentId=${docId}`);
    expect(eventsRes.status).toBe(200);
    const actions = (eventsRes.body.events as Array<{ action: string }>).map((e) => e.action);
    expect(actions).toEqual(['UPLOAD']);

    const verifyRes = await ownerAgent.get('/api/audit/verify');
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.verification.valid).toBe(true);
  });
});
