import { FINDING_SEVERITIES, FINDING_STATUSES } from '@securelens/shared';
import { z } from 'zod';

export const uuidParamSchema = z.object({
  id: z.string().uuid('Parameter "id" must be a valid UUID.'),
});

export const findingsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  severity: z.enum(FINDING_SEVERITIES).optional(),
  status: z.enum(FINDING_STATUSES).optional(),
  filePath: z.string().trim().min(1).max(512).optional(),
});

export type FindingsQueryInput = z.infer<typeof findingsQuerySchema>;
