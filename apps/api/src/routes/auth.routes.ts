import { Router } from 'express';
import {
  loginHandler,
  logoutHandler,
  meHandler,
  registerHandler,
} from '../controllers/auth.controller';
import { requireAuth, requireCsrf, verifyOrigin } from '../middleware/auth.middleware';
import { loginLimiter, registerLimiter, sessionLimiter } from '../middleware/rateLimit';

export const authRouter = Router();

authRouter.post('/register', verifyOrigin, registerLimiter, registerHandler);
authRouter.post('/login', verifyOrigin, loginLimiter, loginHandler);
authRouter.post('/logout', verifyOrigin, sessionLimiter, requireAuth, requireCsrf, logoutHandler);
authRouter.get('/me', sessionLimiter, requireAuth, meHandler);
