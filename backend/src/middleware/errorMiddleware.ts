import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { ZodError } from 'zod';
import { AppError, ConflictError, PayloadTooLargeError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';

interface PgErrorShape {
  code?: string;
  constraint?: string;
  message?: string;
}

function isMalformedJsonError(err: unknown): boolean {
  if (!(err instanceof SyntaxError)) {
    return false;
  }
  const bodyParserErr = err as SyntaxError & { status?: unknown; type?: unknown };
  return bodyParserErr.status === 400 && bodyParserErr.type === 'entity.parse.failed';
}

function extractPgUniqueViolation(err: unknown): PgErrorShape | null {
  const candidates = [err, (err as { cause?: unknown } | null | undefined)?.cause];
  for (const candidate of candidates) {
    if (candidate && typeof candidate === 'object') {
      const rec = candidate as { code?: unknown; constraint?: unknown; message?: unknown };
      if (rec.code === '23505') {
        return {
          code: '23505',
          constraint: typeof rec.constraint === 'string' ? rec.constraint : undefined,
          message: typeof rec.message === 'string' ? rec.message : undefined,
        };
      }
    }
  }
  return null;
}

function mapUniqueViolationToConflict(pgErr: PgErrorShape): ConflictError {
  const haystack = `${pgErr.constraint ?? ''} ${pgErr.message ?? ''}`.toLowerCase();
  if (haystack.includes('uq_active_document_recipient')) {
    return new ConflictError(
      'An active sharing permission already exists for this recipient',
      'DUPLICATE_PERMISSION',
    );
  }
  if (haystack.includes('users_email_key') || haystack.includes('(email)')) {
    return new ConflictError('An account with this email already exists', 'EMAIL_EXISTS');
  }
  return new ConflictError('Resource conflict detected; please retry', 'RESOURCE_CONFLICT');
}

export function errorMiddleware(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.expose ? err.message : 'Request failed',
      },
    });
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: err.issues.map((i) => `${i.path.join('.') || 'field'}: ${i.message}`).join('; '),
      },
    });
    return;
  }

  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      const tooLarge = new PayloadTooLargeError();
      res.status(tooLarge.statusCode).json({
        error: {
          code: tooLarge.code,
          message: tooLarge.message,
        },
      });
      return;
    }
    res.status(400).json({
      error: {
        code: 'UPLOAD_ERROR',
        message: 'Invalid multipart file upload',
      },
    });
    return;
  }

  if (isMalformedJsonError(err)) {
    res.status(400).json({
      error: {
        code: 'INVALID_JSON',
        message: 'Malformed JSON request body',
      },
    });
    return;
  }

  const pgUnique = extractPgUniqueViolation(err);
  if (pgUnique) {
    const conflict = mapUniqueViolationToConflict(pgUnique);
    res.status(conflict.statusCode).json({
      error: {
        code: conflict.code,
        message: conflict.message,
      },
    });
    return;
  }

  logger.error('Unhandled server error', {
    method: req.method,
    path: req.path,
    error: err instanceof Error ? err.message : String(err),
  });

  res.status(500).json({
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected error occurred',
    },
  });
}
