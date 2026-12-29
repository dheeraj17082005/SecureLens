import type { RequestHandler } from 'express';
import type { AuthSessionDTO } from '@securelens/shared';
import {
  clearSessionCookie,
  readSessionTokenFromRequest,
  setSessionCookie,
  type AuthenticatedRequest,
} from '../middleware/auth.middleware';
import { loginUser, logoutSession, registerUser } from '../services/auth.service';
import { UnauthorizedError, asyncHandler, sendSuccess } from '../utils';
import { loginSchema, registerSchema } from '../validators/auth.validators';

export const registerHandler: RequestHandler = asyncHandler(async (req, res) => {
  const body = registerSchema.parse(req.body);
  const issued = await registerUser({
    name: body.name,
    email: body.email,
    password: body.password,
  });

  setSessionCookie(res, issued.rawToken, issued.expiresAt);
  const payload: AuthSessionDTO = {
    user: issued.user,
    csrfToken: issued.csrfToken,
  };
  sendSuccess(res, payload, 201);
});

export const loginHandler: RequestHandler = asyncHandler(async (req, res) => {
  const body = loginSchema.parse(req.body);
  const previousRawToken = readSessionTokenFromRequest(req);
  const issued = await loginUser({
    email: body.email,
    password: body.password,
    previousRawToken,
  });

  setSessionCookie(res, issued.rawToken, issued.expiresAt);
  const payload: AuthSessionDTO = {
    user: issued.user,
    csrfToken: issued.csrfToken,
  };
  sendSuccess(res, payload, 200);
});

export const logoutHandler: RequestHandler = asyncHandler(async (req, res) => {
  const rawToken = readSessionTokenFromRequest(req);
  await logoutSession(rawToken);
  clearSessionCookie(res);
  sendSuccess(res, { loggedOut: true }, 200);
});

export const meHandler: RequestHandler = asyncHandler(async (req, res) => {
  const authReq = req as AuthenticatedRequest;
  if (!authReq.user || !authReq.csrfToken) {
    throw new UnauthorizedError('Authentication required.');
  }
  const payload: AuthSessionDTO = {
    user: authReq.user,
    csrfToken: authReq.csrfToken,
  };
  sendSuccess(res, payload, 200);
});
