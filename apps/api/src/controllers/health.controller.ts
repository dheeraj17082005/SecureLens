import type { RequestHandler } from 'express';
import type { HealthCheckPayload } from '@securelens/shared';
import { env } from '../config';
import { sendSuccess } from '../utils';

export const getHealth: RequestHandler = (_req, res) => {
  const payload: HealthCheckPayload = {
    status: 'ok',
    service: 'securelens-api',
    environment: env.NODE_ENV,
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
  };

  sendSuccess(res, payload);
};
