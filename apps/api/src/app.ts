import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config';
import { errorHandler, notFoundHandler, requestLogger } from './middleware';
import { apiRouter, healthRouter } from './routes';

export function createApp(): express.Application {
  const app = express();

  app.disable('x-powered-by');
  // Trust upstream reverse proxy (Caddy) hops so rate limiting and logs see real client IPs.
  const trustProxyHops = env.TRUST_PROXY ?? (env.NODE_ENV === 'production' ? 1 : 0);
  if (trustProxyHops > 0) {
    app.set('trust proxy', trustProxyHops);
  }
  app.use(helmet());
  app.use(
    cors({
      origin: env.FRONTEND_URL,
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser() as unknown as express.RequestHandler);
  app.use(requestLogger);

  // Health endpoints
  app.use('/health', healthRouter);
  app.use('/api', apiRouter);

  // 404 & centralized error handling
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
