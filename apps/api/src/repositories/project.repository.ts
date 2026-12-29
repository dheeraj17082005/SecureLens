import type { Project, Scan } from '@prisma/client';
import { prisma } from '../config';

export type ProjectWithScans = Project & {
  scans: Scan[];
};

export async function findProjectById(id: string, userId?: string): Promise<Project | null> {
  if (userId) {
    return prisma.project.findFirst({ where: { id, userId } });
  }
  return prisma.project.findUnique({ where: { id } });
}

export async function findProjectWithScansById(
  id: string,
  userId?: string,
): Promise<ProjectWithScans | null> {
  return prisma.project.findFirst({
    where: userId ? { id, userId } : { id },
    include: {
      scans: {
        orderBy: { createdAt: 'desc' },
      },
    },
  });
}

export async function listProjectsWithStats(userId: string): Promise<
  Array<
    Project & {
      scans: Array<{
        id: string;
        status: Scan['status'];
        totalFindings: number;
        createdAt: Date;
        completedAt: Date | null;
      }>;
      _count: { scans: number };
    }
  >
> {
  return prisma.project.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    include: {
      scans: {
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          status: true,
          totalFindings: true,
          createdAt: true,
          completedAt: true,
        },
      },
      _count: {
        select: { scans: true },
      },
    },
  });
}

export async function createProject(data: {
  userId: string;
  name: string;
  description?: string | null;
}): Promise<Project> {
  return prisma.project.create({
    data: {
      userId: data.userId,
      name: data.name,
      description: data.description ?? null,
    },
  });
}
