import { Router } from 'express';
import { explainFinding, fixFinding, getFindingAIInsights } from '../controllers/ai.controller';
import { requireAuth, requireCsrf, verifyOrigin } from '../middleware/auth.middleware';

export const findingsAIRouter = Router();

findingsAIRouter.post('/:id/ai/explain', verifyOrigin, requireAuth, requireCsrf, explainFinding);
findingsAIRouter.post('/:id/ai/fix', verifyOrigin, requireAuth, requireCsrf, fixFinding);
findingsAIRouter.get('/:id/ai', requireAuth, getFindingAIInsights);
