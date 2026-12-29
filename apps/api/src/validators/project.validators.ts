import { FINDING_STATUSES } from '@securelens/shared';
import { z } from 'zod';

export const createProjectSchema = z.object({
  name: z
    .string({ required_error: 'Project name is required.' })
    .trim()
    .min(1, 'Project name cannot be empty.')
    .max(160, 'Project name must be at most 160 characters.'),
  description: z
    .string()
    .trim()
    .max(2000, 'Description must be at most 2000 characters.')
    .optional(),
});

export const updateFindingStatusSchema = z.object({
  status: z.enum(FINDING_STATUSES, {
    errorMap: () => ({
      message: `Status must be one of: ${FINDING_STATUSES.join(', ')}.`,
    }),
  }),
});

export type CreateProjectBody = z.infer<typeof createProjectSchema>;
export type UpdateFindingStatusBody = z.infer<typeof updateFindingStatusSchema>;
