import { Router } from 'express';
import { createProjectScan, getScanStatus, listScanFindings } from '../controllers/scan.controller';
import { requireAuth, requireCsrf, verifyOrigin } from '../middleware/auth.middleware';
import { uploadZipArchive, validateProjectForScanUpload } from '../middleware/upload.middleware';

export const projectScansRouter = Router();
projectScansRouter.post(
  '/:id/scans',
  verifyOrigin,
  requireAuth,
  requireCsrf,
  validateProjectForScanUpload,
  uploadZipArchive,
  createProjectScan,
);

export const scansRouter = Router();
scansRouter.use(requireAuth);
scansRouter.get('/:id', getScanStatus);
scansRouter.get('/:id/findings', listScanFindings);
