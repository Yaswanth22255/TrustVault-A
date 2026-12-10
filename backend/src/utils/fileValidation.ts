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

function isLikelyPlainText(buf: Buffer): boolean {
  if (buf.length === 0) return false;
  // Reject NUL bytes (binary executables, etc.)
  for (let i = 0; i < Math.min(buf.length, 8192); i++) {
    if (buf[i] === 0) return false;
  }
  // Reject executable signatures even if given a .txt extension
  if (hasPrefix(buf, [0x4d, 0x5a]) || hasPrefix(buf, [0x7f, 0x45, 0x4c, 0x46])) {
    return false;
  }
  return true;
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
    if (ext === '.docx') {
      return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    }
    if (ext === '.xlsx') {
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
