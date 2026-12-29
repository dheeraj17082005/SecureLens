import type { RequestHandler } from 'express';
import rateLimit from 'express-rate-limit';

function makeRateLimitHandler(message: string) {
  return (_req: unknown, res: { status: (code: number) => { json: (body: unknown) => void } }) => {
    res.status(429).json({
      success: false,
      error: {
        code: 'RATE_LIMITED',
        message,
      },
    });
  };
}

// Cast to @types/express@4 RequestHandler to avoid hoisted @types/express@5 mismatch.
export const registerLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: makeRateLimitHandler('Too many signup attempts. Please try again later.'),
}) as unknown as RequestHandler;

export const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: makeRateLimitHandler('Too many login attempts. Please try again later.'),
}) as unknown as RequestHandler;

export const sessionLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 120,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: makeRateLimitHandler('Too many session requests. Please slow down.'),
}) as unknown as RequestHandler;
