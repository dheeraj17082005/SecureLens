import type { Scan, ScanStatus } from '@prisma/client';
import { prisma } from '../config';

export interface CreateScanInput {
  projectId: string;
  archiveKey: string;
  archiveSize: number;
}

export async function createScan(input: CreateScanInput): Promise<Scan> {
  return prisma.scan.create({
    data: {
      projectId: input.projectId,
      status: 'PENDING',
      archiveKey: input.archiveKey,
      archiveSize: input.archiveSize,
    },
  });
}

export async function findScanById(id: string, userId?: string): Promise<Scan | null> {
  if (userId) {
    return prisma.scan.findFirst({
      where: {
        id,
        project: { userId },
      },
    });
  }
  return prisma.scan.findUnique({ where: { id } });
}

export async function markScanRunning(id: string): Promise<Scan> {
  return prisma.scan.update({
    where: { id },
    data: {
      status: 'RUNNING',
      startedAt: new Date(),
      errorMessage: null,
    },
  });
}

export async function markScanCompleted(id: string, totalFindings: number): Promise<Scan> {
  return prisma.scan.update({
    where: { id },
    data: {
      status: 'COMPLETED',
      totalFindings,
      completedAt: new Date(),
      errorMessage: null,
    },
  });
}

export async function markScanFailed(id: string, errorMessage: string): Promise<Scan> {
  return prisma.scan.update({
    where: { id },
    data: {
      status: 'FAILED',
      completedAt: new Date(),
      errorMessage: errorMessage.slice(0, 4000),
    },
  });
}

export async function updateScanStatus(id: string, status: ScanStatus): Promise<Scan> {
  return prisma.scan.update({
    where: { id },
    data: { status },
  });
}
