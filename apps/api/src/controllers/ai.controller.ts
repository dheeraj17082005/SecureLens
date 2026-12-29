import type { RequestHandler } from 'express';
import { getAIInsightForFinding, requestAIGeneration } from '../ai/services/ai.service';
import { getAuthenticatedUserId } from '../middleware/auth.middleware';
import { asyncHandler, sendSuccess } from '../utils';
import { uuidParamSchema } from '../validators/scan.validators';

export const explainFinding: RequestHandler = asyncHandler(async (req, res) => {
  const userId = getAuthenticatedUserId(req);
  const { id: findingId } = uuidParamSchema.parse(req.params);
  const result = await requestAIGeneration(findingId, 'explanation', { userId });
  sendSuccess(res, result.payload, result.statusCode);
});

export const fixFinding: RequestHandler = asyncHandler(async (req, res) => {
  const userId = getAuthenticatedUserId(req);
  const { id: findingId } = uuidParamSchema.parse(req.params);
  const result = await requestAIGeneration(findingId, 'fix', { userId });
  sendSuccess(res, result.payload, result.statusCode);
});

export const getFindingAIInsights: RequestHandler = asyncHandler(async (req, res) => {
  const userId = getAuthenticatedUserId(req);
  const { id: findingId } = uuidParamSchema.parse(req.params);
  const insight = await getAIInsightForFinding(findingId, undefined, userId);
  sendSuccess(res, insight, 200);
});
