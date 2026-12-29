import type { RequestHandler } from 'express';
import { getAuthenticatedUserId } from '../middleware/auth.middleware';
import { getScanById, getScanFindings, initiateScan } from '../services/scan.service';
import { BadRequestError, asyncHandler, sendSuccess } from '../utils';
import { findingsQuerySchema, uuidParamSchema } from '../validators/scan.validators';

export const createProjectScan: RequestHandler = asyncHandler(async (req, res) => {
  const userId = getAuthenticatedUserId(req);
  const { id: projectId } = uuidParamSchema.parse(req.params);

  if (!req.file) {
    throw new BadRequestError('A ZIP file must be uploaded in the "file" multipart field.');
  }

  const accepted = await initiateScan({
    userId,
    projectId,
    uploadedFilePath: req.file.path,
    archiveKey: req.file.filename,
    archiveSize: req.file.size,
  });

  sendSuccess(res, accepted, 202);
});

export const getScanStatus: RequestHandler = asyncHandler(async (req, res) => {
  const userId = getAuthenticatedUserId(req);
  const { id: scanId } = uuidParamSchema.parse(req.params);
  const scan = await getScanById(scanId, userId);
  sendSuccess(res, scan);
});

export const listScanFindings: RequestHandler = asyncHandler(async (req, res) => {
  const userId = getAuthenticatedUserId(req);
  const { id: scanId } = uuidParamSchema.parse(req.params);
  const query = findingsQuerySchema.parse(req.query);

  const result = await getScanFindings({
    userId,
    scanId,
    page: query.page,
    limit: query.limit,
    severity: query.severity,
    status: query.status,
    filePath: query.filePath,
  });

  sendSuccess(res, result.items, 200, { pagination: result.pagination });
});
