import path from 'node:path';
import { BadRequestError } from './errors.js';

export interface ValidatedUpload {
  sanitizedFilename: string;
  mimeType: string;
  extension: string;
}

const ALLOWED_EXTENSIONS: Record<string, string[]> = {
  '.pdf': ['application/pdf'],
  '.png': ['image/png'],
  '.jpg': ['image/jpeg'],
  '.jpeg': ['image/jpeg'],
  '.webp': ['image/webp'],
  '.txt': ['text/plain'],
  '.md': ['text/plain', 'text/markdown'],
  '.csv': ['text/csv', 'text/plain', 'application/vnd.ms-excel'],
  '.json': ['application/json', 'text/plain'],
  '.docx': ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  '.xlsx': ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
};

const BLOCKED_EXTENSIONS = new Set([
  '.html',
  '.htm',
  '.svg',
  '.js',
  '.mjs',
  '.cjs',
  '.jsx',
  '.ts',
  '.tsx',
  '.exe',
  '.dll',
  '.bat',
  '.cmd',
  '.ps1',
  '.sh',
  '.php',
  '.jsp',
  '.asp',
  '.aspx',
  '.msi',
]);

export function sanitizeOriginalFilename(rawName: string): string {
  const base = path.posix.basename(rawName.replace(/\\/g, '/'));
  // Strip control characters and dangerous characters while keeping readable filenames
  const cleaned = base
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, '_')
    .trim();
  if (!cleaned || cleaned === '.' || cleaned === '..') {
    return 'document';
  }
  return cleaned.slice(0, 255);
}

function hasPrefix(buf: Buffer, bytes: number[]): boolean {
  if (buf.length < bytes.length) return false;
  for (let i = 0; i < bytes.length; i++) {
    if (buf[i] !== bytes[i]) return false;
  }
  return true;
}

const utf8Decoder = new TextDecoder('utf-8', { fatal: true });

function isLikelyPlainText(buf: Buffer): boolean {
  if (buf.length === 0) return false;
  // Reject executable signatures even if given a .txt extension
  if (hasPrefix(buf, [0x4d, 0x5a]) || hasPrefix(buf, [0x7f, 0x45, 0x4c, 0x46])) {
    return false;
  }
  // Reject NUL bytes anywhere in the complete payload (prevents hidden binary data past header)
  if (buf.includes(0)) {
    return false;
  }
  // Reject malformed UTF-8 sequences across the entire buffer
  try {
    utf8Decoder.decode(buf);
  } catch {
    return false;
  }
  return true;
}

function listZipEntries(buf: Buffer): Set<string> | null {
  // Locate End of Central Directory (PK\x05\x06) within the max ZIP comment tail (64 KiB + 22 bytes)
  const minOffset = Math.max(0, buf.length - 65557);
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (buf[i] === 0x50 && buf[i + 1] === 0x4b && buf[i + 2] === 0x05 && buf[i + 3] === 0x06) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) return null;

  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const centralDirSize = buf.readUInt32LE(eocdOffset + 12);
  const centralDirOffset = buf.readUInt32LE(eocdOffset + 16);

  if (
    totalEntries === 0 ||
    totalEntries > 20_000 ||
    centralDirOffset + centralDirSize > eocdOffset
  ) {
    return null;
  }

  const entries = new Set<string>();
  let cursor = centralDirOffset;
  const cdEnd = centralDirOffset + centralDirSize;

  for (let i = 0; i < totalEntries; i++) {
    if (cursor + 46 > cdEnd) return null;
    if (buf.readUInt32LE(cursor) !== 0x02014b50) return null;

    const nameLen = buf.readUInt16LE(cursor + 28);
    const extraLen = buf.readUInt16LE(cursor + 30);
    const commentLen = buf.readUInt16LE(cursor + 32);
    const recordEnd = cursor + 46 + nameLen + extraLen + commentLen;
    if (recordEnd > cdEnd) return null;

    const entryName = buf.subarray(cursor + 46, cursor + 46 + nameLen).toString('utf8');
    entries.add(entryName);
    cursor = recordEnd;
  }

  return entries;
}

function isValidOoxmlArchive(buf: Buffer, ext: '.docx' | '.xlsx'): boolean {
  const entries = listZipEntries(buf);
  if (!entries || !entries.has('[Content_Types].xml')) {
    return false;
  }
  if (ext === '.docx') {
    return entries.has('word/document.xml');
  }
  return entries.has('xl/workbook.xml');
}

function detectMimeFromMagicBytes(buf: Buffer, ext: string): string | null {
  if (hasPrefix(buf, [0x25, 0x50, 0x44, 0x46, 0x2d])) {
    return 'application/pdf';
  }
  if (hasPrefix(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return 'image/png';
  }
  if (hasPrefix(buf, [0xff, 0xd8, 0xff])) {
    return 'image/jpeg';
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  if (hasPrefix(buf, [0x50, 0x4b, 0x03, 0x04])) {
    if (ext === '.docx' && isValidOoxmlArchive(buf, '.docx')) {
      return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    }
    if (ext === '.xlsx' && isValidOoxmlArchive(buf, '.xlsx')) {
      return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    }
    return null;
  }

  if ((ext === '.txt' || ext === '.md' || ext === '.csv' || ext === '.json') && isLikelyPlainText(buf)) {
    if (ext === '.json') {
      try {
        JSON.parse(buf.toString('utf8'));
        return 'application/json';
      } catch {
        return null;
      }
    }
    if (ext === '.csv') return 'text/csv';
    return 'text/plain';
  }

  return null;
}

export function validateUploadedFile(params: {
  originalName: string;
  declaredMimeType: string;
  buffer: Buffer;
  maxBytes: number;
}): ValidatedUpload {
  const { originalName, declaredMimeType, buffer, maxBytes } = params;

  if (!buffer || buffer.length === 0) {
    throw new BadRequestError('Uploaded file cannot be empty', 'EMPTY_FILE');
  }
  if (buffer.length > maxBytes) {
    throw new BadRequestError('Uploaded file exceeds maximum allowed size', 'FILE_TOO_LARGE');
  }

  const sanitizedFilename = sanitizeOriginalFilename(originalName);
  const ext = path.extname(sanitizedFilename).toLowerCase();

  if (!ext || BLOCKED_EXTENSIONS.has(ext) || !(ext in ALLOWED_EXTENSIONS)) {
    throw new BadRequestError(
      `Unsupported or prohibited file type (${ext || 'unknown'}). Allowed: PDF, PNG, JPG, WEBP, TXT, MD, CSV, JSON, DOCX, XLSX.`,
      'UNSUPPORTED_FILE_TYPE',
    );
  }

  const detectedMime = detectMimeFromMagicBytes(buffer, ext);
  if (!detectedMime) {
    throw new BadRequestError(
      'File content does not match an allowed file signature or is corrupted',
      'INVALID_FILE_SIGNATURE',
    );
  }

  // Ensure detected MIME matches extension expectations
  const expectedForExt = ALLOWED_EXTENSIONS[ext];
  const normalizedDeclared = (declaredMimeType || '').split(';')[0].trim().toLowerCase();

  if (
    !expectedForExt.includes(detectedMime) &&
    !(detectedMime === 'text/csv' && expectedForExt.includes('text/plain'))
  ) {
    throw new BadRequestError('File extension does not match actual file content', 'MIME_MISMATCH');
  }

  // Reject blatantly dangerous declared active MIME types
  if (
    normalizedDeclared === 'text/html' ||
    normalizedDeclared === 'image/svg+xml' ||
    normalizedDeclared === 'application/javascript' ||
    normalizedDeclared === 'text/javascript'
  ) {
    throw new BadRequestError('Active web content types are prohibited', 'PROHIBITED_MIME_TYPE');
  }

  return {
    sanitizedFilename,
    mimeType: detectedMime,
    extension: ext,
  };
}
