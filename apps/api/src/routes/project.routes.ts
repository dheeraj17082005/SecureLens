import { Router } from 'express';
import {
  createProjectHandler,
  getProjectByIdHandler,
  listProjectsHandler,
} from '../controllers/project.controller';
import {
  getDashboardStatsHandler,
  updateFindingStatusHandler,
} from '../controllers/dashboard.controller';
import { requireAuth, requireCsrf, verifyOrigin } from '../middleware/auth.middleware';

export const projectsRouter = Router();
projectsRouter.use(requireAuth);
projectsRouter.post('/', verifyOrigin, requireCsrf, createProjectHandler);
projectsRouter.get('/', listProjectsHandler);
projectsRouter.get('/:id', getProjectByIdHandler);

export const findingsStatusRouter = Router();
findingsStatusRouter.patch(
  '/:id',
  verifyOrigin,
  requireAuth,
  requireCsrf,
  updateFindingStatusHandler,
);

export const dashboardRouter = Router();
dashboardRouter.get('/stats', requireAuth, getDashboardStatsHandler);
