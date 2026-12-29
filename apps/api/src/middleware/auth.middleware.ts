import type { Request, RequestHandler, Response } from 'express';
import type { UserDTO } from '@securelens/shared';
import { env } from '../config';
import { resolveActiveSession, verifyCsrfTokenMatch } from '../services/auth.service';
import { ForbiddenError, UnauthorizedError, asyncHandler } from '../utils';

export const SESSION_COOKIE_NAME = 'securelens_session';
export const CSRF_HEADER_NAME = 'x-csrf-token';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export interface AuthenticatedRequest extends Request {
  user?: UserDTO;
  sessionTokenHash?: string;
  csrfToken?: string;
}

function getAllowedOrigin(): string {
  try {
    return new URL(env.FRONTEND_URL).origin;
  } catch {
    return env.FRONTEND_URL;
  }
}

export function setSessionCookie(res: Response, rawToken: string, expiresAt: Date): void {
  res.cookie(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    secure: env.COOKIE_SECURE ?? env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    expires: expiresAt,
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure: env.COOKIE_SECURE ?? env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
  });
}

export function readSessionTokenFromRequest(req: Request): string | undefined {
  const cookies = req.cookies as Record<string, unknown> | undefined;
  const value = cookies?.[SESSION_COOKIE_NAME];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

/**
 * Verifies Origin (or Referer fallback) against FRONTEND_URL on state-changing requests
 * whenever the client supplies either header, blocking cross-site requests and login CSRF.
 */
export const verifyOrigin: RequestHandler = (req, _res, next) => {
  if (SAFE_METHODS.has(req.method.toUpperCase())) {
    next();
    return;
  }

  const allowedOrigin = getAllowedOrigin();
  const originHeader = req.get('origin');
  if (originHeader) {
    try {
      if (new URL(originHeader).origin !== allowedOrigin) {
        next(new ForbiddenError('Cross-origin request rejected.'));
        return;
      }
    } catch {
      next(new ForbiddenError('Invalid Origin header.'));
      return;
    }
    next();
    return;
  }

  const refererHeader = req.get('referer');
  if (refererHeader) {
    try {
      if (new URL(refererHeader).origin !== allowedOrigin) {
        next(new ForbiddenError('Cross-origin referer rejected.'));
        return;
      }
    } catch {
      next(new ForbiddenError('Invalid Referer header.'));
      return;
    }
  }

  next();
};

/**
 * Requires a valid, unexpired server-side session cookie.
 * Clears stale cookies automatically on authentication failure.
 */
export const requireAuth: RequestHandler = asyncHandler(async (req, res, next) => {
  const rawToken = readSessionTokenFromRequest(req);
  if (!rawToken) {
    throw new UnauthorizedError('Authentication required.');
  }

  const session = await resolveActiveSession(rawToken);
  if (!session) {
    clearSessionCookie(res);
    throw new UnauthorizedError('Session is invalid or expired.');
  }

  const authReq = req as AuthenticatedRequest;
  authReq.user = session.user;
  authReq.sessionTokenHash = session.tokenHash;
  authReq.csrfToken = session.csrfToken;
  next();
});

/**
 * Requires a matching per-session CSRF token in the X-CSRF-Token header
 * for all authenticated state-changing requests (POST, PUT, PATCH, DELETE).
 */
export const requireCsrf: RequestHandler = (req, _res, next) => {
  if (SAFE_METHODS.has(req.method.toUpperCase())) {
    next();
    return;
  }

  const authReq = req as AuthenticatedRequest;
  if (!authReq.csrfToken) {
    next(new UnauthorizedError('Authentication required.'));
    return;
  }

  const provided = req.get(CSRF_HEADER_NAME);
  if (!provided || !verifyCsrfTokenMatch(authReq.csrfToken, provided)) {
    next(new ForbiddenError('Invalid or missing CSRF token.'));
    return;
  }

  next();
};

export function getAuthenticatedUserId(req: Request): string {
  const authReq = req as AuthenticatedRequest;
  if (!authReq.user?.id) {
    throw new UnauthorizedError('Authentication required.');
  }
  return authReq.user.id;
}
