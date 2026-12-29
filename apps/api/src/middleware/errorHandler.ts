import type { ErrorRequestHandler } from 'express';
import { Prisma } from '@prisma/client';
import { ZodError } from 'zod';
import { env } from '../config';
import { AppError, sendError } from '../utils';

interface SyntaxBodyError extends SyntaxError {
  status?: number;
  body?: unknown;
}

function isJsonSyntaxError(err: unknown): err is SyntaxBodyError {
  return err instanceof SyntaxError && 'status' in err && (err as SyntaxBodyError).status === 400;
}

export const errorHandler: ErrorRequestHandler = (err: unknown, _req, res, _next) => {
  if (err instanceof AppError) {
    sendError(res, err.statusCode, err.code, err.message, err.details);
    return;
  }

  if (err instanceof ZodError) {
    sendError(
      res,
      422,
      'VALIDATION_ERROR',
      'Request validation failed.',
      err.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    );
    return;
  }

  if (isJsonSyntaxError(err)) {
    sendError(res, 400, 'INVALID_JSON', 'Malformed JSON request body.');
    return;
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      sendError(
        res,
        409,
        'UNIQUE_CONSTRAINT_VIOLATION',
        'A record with this value already exists.',
      );
      return;
    }
    if (err.code === 'P2025') {
      sendError(res, 404, 'RECORD_NOT_FOUND', 'The requested record was not found.');
      return;
    }
    if (err.code === 'P2003') {
      sendError(res, 400, 'INVALID_REFERENCE', 'Referenced resource does not exist.');
      return;
    }
  }

  // Log unexpected errors server-side without leaking internals in production responses.
  console.error('[SecureLens API] Unhandled error:', err);

  const message =
    env.NODE_ENV === 'production'
      ? 'An unexpected internal server error occurred.'
      : err instanceof Error
        ? err.message
        : 'Unknown error';

  sendError(res, 500, 'INTERNAL_SERVER_ERROR', message);
};
