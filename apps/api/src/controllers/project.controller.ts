import type { RequestHandler } from 'express';
import type { ProjectDetailDTO, ProjectSummaryDTO } from '@securelens/shared';
import {
  createProject,
  findProjectWithScansById,
  listProjectsWithStats,
} from '../repositories/project.repository';
import { getAuthenticatedUserId } from '../middleware/auth.middleware';
import { NotFoundError, asyncHandler, sendSuccess } from '../utils';
import { createProjectSchema } from '../validators/project.validators';
import { uuidParamSchema } from '../validators/scan.validators';

export const createProjectHandler: RequestHandler = asyncHandler(async (req, res) => {
  const userId = getAuthenticatedUserId(req);
  const body = createProjectSchema.parse(req.body);
  const project = await createProject({
    userId,
    name: body.name,
    description: body.description ?? null,
  });

  const dto: ProjectSummaryDTO = {
    id: project.id,
    name: project.name,
    description: project.description,
    createdAt: project.createdAt.toISOString(),
    updatedAt: project.updatedAt.toISOString(),
    scanCount: 0,
    vulnerabilityCount: 0,
    latestScanStatus: null,
    latestScanId: null,
    latestScanAt: null,
  };

  sendSuccess(res, dto, 201);
});

export const listProjectsHandler: RequestHandler = asyncHandler(async (req, res) => {
  const userId = getAuthenticatedUserId(req);
  const projects = await listProjectsWithStats(userId);

  const items: ProjectSummaryDTO[] = projects.map((project) => {
    const latest = project.scans[0];
    const vulnerabilityCount = project.scans.reduce((sum, s) => sum + s.totalFindings, 0);
    return {
      id: project.id,
      name: project.name,
      description: project.description,
      createdAt: project.createdAt.toISOString(),
      updatedAt: project.updatedAt.toISOString(),
      scanCount: project._count.scans,
      vulnerabilityCount,
      latestScanStatus: latest?.status ?? null,
      latestScanId: latest?.id ?? null,
      latestScanAt: latest ? latest.createdAt.toISOString() : null,
    };
  });

  sendSuccess(res, items, 200);
});

export const getProjectByIdHandler: RequestHandler = asyncHandler(async (req, res) => {
  const userId = getAuthenticatedUserId(req);
  const { id } = uuidParamSchema.parse(req.params);
  const project = await findProjectWithScansById(id, userId);
  if (!project) {
    throw new NotFoundError(`Project not found: ${id}`);
  }

  const latest = project.scans[0];
  const vulnerabilityCount = project.scans.reduce((sum, s) => sum + s.totalFindings, 0);

  const dto: ProjectDetailDTO = {
    id: project.id,
    name: project.name,
    description: project.description,
    createdAt: project.createdAt.toISOString(),
    updatedAt: project.updatedAt.toISOString(),
    scanCount: project.scans.length,
    vulnerabilityCount,
    latestScanStatus: latest?.status ?? null,
    latestScanId: latest?.id ?? null,
    latestScanAt: latest ? latest.createdAt.toISOString() : null,
    scans: project.scans.map((scan) => ({
      id: scan.id,
      projectId: scan.projectId,
      status: scan.status,
      totalFindings: scan.totalFindings,
      createdAt: scan.createdAt.toISOString(),
      startedAt: scan.startedAt ? scan.startedAt.toISOString() : null,
      completedAt: scan.completedAt ? scan.completedAt.toISOString() : null,
      errorMessage: scan.errorMessage,
    })),
  };

  sendSuccess(res, dto, 200);
});
