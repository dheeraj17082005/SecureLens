import { Router } from 'express';
import { findingsAIRouter } from './ai.routes';
import { authRouter } from './auth.routes';
import { healthRouter } from './health.routes';
import { dashboardRouter, findingsStatusRouter, projectsRouter } from './project.routes';
import { projectScansRouter, scansRouter } from './scan.routes';

export const apiRouter = Router();

apiRouter.use('/health', healthRouter);
apiRouter.use('/auth', authRouter);
apiRouter.use('/dashboard', dashboardRouter);
apiRouter.use('/projects', projectsRouter);
apiRouter.use('/projects', projectScansRouter);
apiRouter.use('/scans', scansRouter);
apiRouter.use('/findings', findingsStatusRouter);
apiRouter.use('/findings', findingsAIRouter);

export {
  healthRouter,
  authRouter,
  dashboardRouter,
  projectsRouter,
  projectScansRouter,
  scansRouter,
  findingsStatusRouter,
  findingsAIRouter,
};
