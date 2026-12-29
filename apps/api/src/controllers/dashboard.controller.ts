import type { RequestHandler } from 'express';
import type { FindingDTO } from '@securelens/shared';
import { getAuthenticatedUserId } from '../middleware/auth.middleware';
import { getDashboardStats } from '../repositories/dashboard.repository';
import { findFindingById, updateFindingStatus } from '../repositories/finding.repository';
import { NotFoundError, asyncHandler, sendSuccess } from '../utils';
import { updateFindingStatusSchema } from '../validators/project.validators';
import { uuidParamSchema } from '../validators/scan.validators';

export const updateFindingStatusHandler: RequestHandler = asyncHandler(async (req, res) => {
  const userId = getAuthenticatedUserId(req);
  const { id } = uuidParamSchema.parse(req.params);
  const body = updateFindingStatusSchema.parse(req.body);

  const existing = await findFindingById(id, userId);
  if (!existing) {
    throw new NotFoundError(`Finding not found: ${id}`);
  }

  const updated = await updateFindingStatus(id, body.status);
  const dto: FindingDTO = {
    id: updated.id,
    scanId: updated.scanId,
    ruleId: updated.ruleId,
    title: updated.title,
    severity: updated.severity,
    filePath: updated.filePath,
    lineNumber: updated.lineNumber,
    endLine: updated.endLine,
    column: updated.column,
    endColumn: updated.endColumn,
    description: updated.description,
    codeSnippet: updated.codeSnippet,
    cwe: updated.cwe,
    owasp: updated.owasp,
    confidence: updated.confidence,
    metadata:
      updated.metadata && typeof updated.metadata === 'object' && !Array.isArray(updated.metadata)
        ? (updated.metadata as Record<string, unknown>)
        : null,
    status: updated.status,
    createdAt: updated.createdAt.toISOString(),
    updatedAt: updated.updatedAt.toISOString(),
  };

  sendSuccess(res, dto, 200);
});

export const getDashboardStatsHandler: RequestHandler = asyncHandler(async (req, res) => {
  const userId = getAuthenticatedUserId(req);
  const stats = await getDashboardStats(userId);
  sendSuccess(res, stats, 200);
});
