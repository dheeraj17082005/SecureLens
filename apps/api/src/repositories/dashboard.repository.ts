import { prisma } from '../config';
import type { DashboardStatsDTO, ProjectSummaryDTO } from '@securelens/shared';

/**
 * Computes real dashboard statistics scoped strictly to the authenticated user's data.
 * Never returns hardcoded counts or data owned by other users or legacy unassigned rows.
 */
export async function getDashboardStats(userId: string): Promise<DashboardStatsDTO> {
  const [
    totalProjects,
    totalScans,
    completedScans,
    failedScans,
    totalVulnerabilities,
    severityGroups,
    recentScans,
    recentProjectsRaw,
  ] = await prisma.$transaction([
    prisma.project.count({ where: { userId } }),
    prisma.scan.count({ where: { project: { userId } } }),
    prisma.scan.count({ where: { status: 'COMPLETED', project: { userId } } }),
    prisma.scan.count({ where: { status: 'FAILED', project: { userId } } }),
    prisma.finding.count({ where: { scan: { project: { userId } } } }),
    prisma.finding.groupBy({
      by: ['severity'],
      where: { scan: { project: { userId } } },
      orderBy: { severity: 'asc' },
      _count: { _all: true },
    }),
    prisma.scan.findMany({
      where: { project: { userId } },
      take: 10,
      orderBy: { createdAt: 'desc' },
      include: {
        project: {
          select: { name: true },
        },
      },
    }),
    prisma.project.findMany({
      where: { userId },
      take: 6,
      orderBy: { createdAt: 'desc' },
      include: {
        scans: {
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            status: true,
            totalFindings: true,
            createdAt: true,
          },
        },
        _count: { select: { scans: true } },
      },
    }),
  ]);

  const severityBreakdown = { ERROR: 0, WARNING: 0, INFO: 0 };
  for (const row of severityGroups) {
    const count =
      typeof row._count === 'object' && row._count !== null && '_all' in row._count
        ? Number(row._count._all)
        : 0;
    if (row.severity === 'ERROR' || row.severity === 'WARNING' || row.severity === 'INFO') {
      severityBreakdown[row.severity] = count;
    }
  }

  const recentProjects: ProjectSummaryDTO[] = recentProjectsRaw.map((project) => {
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

  return {
    totalProjects,
    totalScans,
    completedScans,
    failedScans,
    totalVulnerabilities,
    severityBreakdown,
    recentScans: recentScans.map((scan) => ({
      id: scan.id,
      projectId: scan.projectId,
      projectName: scan.project.name,
      status: scan.status,
      totalFindings: scan.totalFindings,
      createdAt: scan.createdAt.toISOString(),
      completedAt: scan.completedAt ? scan.completedAt.toISOString() : null,
    })),
    recentProjects,
  };
}
