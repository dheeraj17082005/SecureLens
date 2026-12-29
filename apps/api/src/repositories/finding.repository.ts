import type { Finding, FindingSeverity, FindingStatus, Prisma } from '@prisma/client';
import { prisma } from '../config';
import type { ParsedFindingInput } from '../services';

export interface FindingListQuery {
  scanId: string;
  page: number;
  limit: number;
  severity?: FindingSeverity;
  status?: FindingStatus;
  filePath?: string;
}

export interface PaginatedFindingsResult {
  items: Finding[];
  total: number;
}

/**
 * Replaces findings for a specific scan inside a transaction and updates scan.totalFindings.
 * Never touches findings belonging to other scans.
 */
export async function persistScanFindings(
  scanId: string,
  findings: ParsedFindingInput[],
): Promise<number> {
  return prisma.$transaction(async (tx) => {
    await tx.finding.deleteMany({ where: { scanId } });

    if (findings.length > 0) {
      await tx.finding.createMany({
        data: findings.map((f) => ({
          scanId,
          ruleId: f.ruleId,
          title: f.title,
          severity: f.severity,
          filePath: f.filePath,
          lineNumber: f.lineNumber,
          endLine: f.endLine,
          column: f.column,
          endColumn: f.endColumn,
          description: f.description,
          codeSnippet: f.codeSnippet,
          cwe: f.cwe,
          owasp: f.owasp,
          confidence: f.confidence,
          metadata: (f.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
          status: 'OPEN',
        })),
      });
    }

    await tx.scan.update({
      where: { id: scanId },
      data: {
        status: 'COMPLETED',
        totalFindings: findings.length,
        completedAt: new Date(),
        errorMessage: null,
      },
    });

    return findings.length;
  });
}

export async function findFindingsByScan(
  query: FindingListQuery,
): Promise<PaginatedFindingsResult> {
  const where: Prisma.FindingWhereInput = {
    scanId: query.scanId,
    ...(query.severity ? { severity: query.severity } : {}),
    ...(query.status ? { status: query.status } : {}),
    ...(query.filePath
      ? { filePath: { contains: query.filePath, mode: 'insensitive' as const } }
      : {}),
  };

  const skip = (query.page - 1) * query.limit;

  const [items, total] = await prisma.$transaction([
    prisma.finding.findMany({
      where,
      orderBy: [{ severity: 'asc' }, { filePath: 'asc' }, { lineNumber: 'asc' }],
      skip,
      take: query.limit,
    }),
    prisma.finding.count({ where }),
  ]);

  return { items, total };
}

export async function findFindingById(id: string, userId?: string): Promise<Finding | null> {
  if (userId) {
    return prisma.finding.findFirst({
      where: {
        id,
        scan: { project: { userId } },
      },
    });
  }
  return prisma.finding.findUnique({ where: { id } });
}

export async function updateFindingStatus(id: string, status: FindingStatus): Promise<Finding> {
  return prisma.finding.update({
    where: { id },
    data: { status },
  });
}
