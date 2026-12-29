'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  FolderGit2,
  Plus,
  RefreshCw,
  ScanSearch,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { ScanStatusBadge, SeverityBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Panel, PanelHeader, Skeleton } from '@/components/ui/Panel';
import { EmptyState, ErrorState } from '@/components/ui/States';
import { getDashboardStats, listScanFindings } from '@/lib/api/securelens';
import type { DashboardStatsDTO, FindingDTO } from '@/lib/types/api';
import { cn, formatRelativeTime, shortId } from '@/lib/utils';
import { SeverityDistributionBar } from './SeverityDistributionBar';

interface PriorityFindingItem extends FindingDTO {
  projectName?: string;
}

function getPosture(stats: DashboardStatsDTO): {
  title: string;
  description: string;
  tone: 'error' | 'warning' | 'healthy' | 'neutral';
  actionLabel: string;
  actionHref: string;
} {
  const errors = stats.severityBreakdown?.ERROR ?? 0;
  const warnings = stats.severityBreakdown?.WARNING ?? 0;
  const latestCompleted = stats.recentScans?.find((s) => s.status === 'COMPLETED');

  if (stats.totalScans === 0) {
    return {
      title: 'No security baseline yet',
      description: 'Create a project and upload a Node.js ZIP archive to run your first scan.',
      tone: 'neutral',
      actionLabel: 'Start first scan',
      actionHref: '/projects/new',
    };
  }
  if (errors > 0) {
    return {
      title: `${errors} high-severity finding${errors === 1 ? '' : 's'} detected`,
      description:
        'Error-level vulnerabilities were reported across your scanned projects and require review.',
      tone: 'error',
      actionLabel: 'Investigate errors',
      actionHref: latestCompleted
        ? `/findings?scanId=${encodeURIComponent(latestCompleted.id)}&severity=ERROR`
        : '/findings',
    };
  }
  if (warnings > 0 || stats.totalVulnerabilities > 0) {
    return {
      title: `${stats.totalVulnerabilities} finding${stats.totalVulnerabilities === 1 ? '' : 's'} awaiting triage`,
      description:
        'No error-level findings are present, but warning or info items remain recorded.',
      tone: 'warning',
      actionLabel: 'Review findings',
      actionHref: latestCompleted
        ? `/findings?scanId=${encodeURIComponent(latestCompleted.id)}`
        : '/findings',
    };
  }
  return {
    title: 'All completed scans are clean',
    description: `${stats.completedScans} completed scan${stats.completedScans === 1 ? '' : 's'} returned zero security findings.`,
    tone: 'healthy',
    actionLabel: 'View scan history',
    actionHref: '/scans',
  };
}

export function DashboardOverview() {
  const [stats, setStats] = useState<DashboardStatsDTO | null>(null);
  const [priorityFindings, setPriorityFindings] = useState<PriorityFindingItem[]>([]);
  const [priorityScanId, setPriorityScanId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getDashboardStats();
      setStats(data);

      // Load real open ERROR findings from the latest completed scan with findings.
      const candidateScan =
        data.recentScans?.find((s) => s.status === 'COMPLETED' && (s.totalFindings ?? 0) > 0) ??
        data.recentScans?.find((s) => s.status === 'COMPLETED');

      if (candidateScan) {
        setPriorityScanId(candidateScan.id);
        const errorFindings = await listScanFindings(candidateScan.id, {
          severity: 'ERROR',
          status: 'OPEN',
          limit: 5,
          page: 1,
        }).catch(() => null);

        let items = errorFindings?.items ?? [];
        if (items.length === 0) {
          const fallback = await listScanFindings(candidateScan.id, {
            status: 'OPEN',
            limit: 5,
            page: 1,
          }).catch(() => null);
          items = fallback?.items ?? [];
        }

        setPriorityFindings(
          items.map((item) => ({ ...item, projectName: candidateScan.projectName })),
        );
      } else {
        setPriorityScanId(null);
        setPriorityFindings([]);
      }
    } catch (err) {
      setError(err);
      setStats(null);
      setPriorityFindings([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-8">
      {/* Page header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[30px] font-semibold leading-[1.15] tracking-[-0.025em] text-[#F8FAFC]">
            Security overview
          </h1>
          <p className="mt-1.5 text-[15px] text-[#A8B6C9]">
            Monitor scan health, prioritize vulnerabilities, and review recent project activity.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <Button
            variant="secondary"
            size="md"
            onClick={() => void load()}
            loading={loading}
            icon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
          >
            Refresh
          </Button>
          <Link
            href="/projects/new"
            className="inline-flex h-9 items-center gap-2 rounded-md border border-slate-500/25 bg-[#172438] px-4 text-[14px] font-medium text-[#F8FAFC] transition-colors hover:bg-[#1E2F49]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add project
          </Link>
        </div>
      </div>

      {loading ? (
        <div className="space-y-6">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-28 w-full" />
          <div className="grid gap-6 lg:grid-cols-12">
            <Skeleton className="h-72 w-full lg:col-span-7" />
            <Skeleton className="h-72 w-full lg:col-span-5" />
          </div>
        </div>
      ) : error ? (
        <ErrorState error={error} endpoint="GET /api/dashboard/stats" onRetry={() => void load()} />
      ) : stats ? (
        <>
          {/* Posture banner */}
          {(() => {
            const posture = getPosture(stats);
            return (
              <div
                className={cn(
                  'flex flex-wrap items-center justify-between gap-5 rounded-lg border px-6 py-5',
                  posture.tone === 'error'
                    ? 'border-[#F87171]/30 bg-[#181926]'
                    : posture.tone === 'warning'
                      ? 'border-[#FBBF24]/30 bg-[#181E2B]'
                      : posture.tone === 'healthy'
                        ? 'border-[#4ADE80]/30 bg-[#112224]'
                        : 'border-slate-400/14 bg-[#111D2E]',
                )}
              >
                <div className="flex items-start gap-4 min-w-0">
                  <div
                    className={cn(
                      'flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border',
                      posture.tone === 'error'
                        ? 'border-[#F87171]/30 bg-[#F87171]/12 text-[#F87171]'
                        : posture.tone === 'warning'
                          ? 'border-[#FBBF24]/30 bg-[#FBBF24]/12 text-[#FBBF24]'
                          : posture.tone === 'healthy'
                            ? 'border-[#4ADE80]/30 bg-[#4ADE80]/12 text-[#4ADE80]'
                            : 'border-slate-500/30 bg-[#172438] text-[#A8B6C9]',
                    )}
                  >
                    {posture.tone === 'healthy' ? (
                      <ShieldCheck className="h-5 w-5" aria-hidden="true" />
                    ) : (
                      <ShieldAlert className="h-5 w-5" aria-hidden="true" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-[19px] font-semibold tracking-[-0.015em] text-[#F8FAFC]">
                      {posture.title}
                    </h2>
                    <p className="mt-1 text-[14px] text-[#A8B6C9]">{posture.description}</p>
                  </div>
                </div>
                <Link
                  href={posture.actionHref}
                  className="inline-flex h-9 shrink-0 items-center gap-2 rounded-md bg-[#A3E635] px-4 text-[13px] font-semibold text-[#0B1220] transition-colors hover:bg-[#B5EF52]"
                >
                  {posture.actionLabel}
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </div>
            );
          })()}

          {/* Unified metric strip (no floating card soup) */}
          <div className="grid grid-cols-2 divide-y divide-slate-400/14 overflow-hidden rounded-lg border border-slate-400/14 bg-[#111D2E] sm:grid-cols-3 lg:grid-cols-5 lg:divide-x lg:divide-y-0">
            {[
              { label: 'Projects', value: stats.totalProjects, tone: 'text-[#F8FAFC]' },
              { label: 'Total scans', value: stats.totalScans, tone: 'text-[#F8FAFC]' },
              { label: 'Successful', value: stats.completedScans, tone: 'text-[#4ADE80]' },
              {
                label: 'Failed',
                value: stats.failedScans,
                tone: stats.failedScans > 0 ? 'text-[#F87171]' : 'text-[#F8FAFC]',
              },
              {
                label: 'Total findings',
                value: stats.totalVulnerabilities,
                tone: stats.totalVulnerabilities > 0 ? 'text-[#FBBF24]' : 'text-[#4ADE80]',
              },
            ].map((metric) => (
              <div key={metric.label} className="px-5 py-5">
                <p className="text-[13px] font-medium text-[#A8B6C9]">{metric.label}</p>
                <p
                  className={cn(
                    'mt-2 text-[30px] font-semibold leading-none tabular-nums',
                    metric.tone,
                  )}
                >
                  {metric.value.toLocaleString()}
                </p>
              </div>
            ))}
          </div>

          {/* Priority findings + Severity distribution */}
          <div className="grid gap-6 lg:grid-cols-12">
            <Panel className="lg:col-span-8">
              <PanelHeader
                title="Priority findings"
                subtitle="Latest open findings from your most recent completed scan"
                action={
                  priorityScanId ? (
                    <Link
                      href={`/findings?scanId=${encodeURIComponent(priorityScanId)}`}
                      className="inline-flex items-center gap-1 text-[13px] font-medium text-[#A3E635] hover:text-[#B5EF52]"
                    >
                      Open explorer
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  ) : null
                }
              />
              {priorityFindings.length === 0 ? (
                <div className="p-6">
                  <EmptyState
                    icon={<ShieldCheck className="h-5 w-5" aria-hidden="true" />}
                    title="No open priority findings"
                    description="Your latest completed scan has no open findings awaiting review."
                  />
                </div>
              ) : (
                <div className="divide-y divide-slate-400/12">
                  {priorityFindings.map((finding) => (
                    <Link
                      key={finding.id}
                      href={`/findings?scanId=${encodeURIComponent(finding.scanId)}&findingId=${encodeURIComponent(finding.id)}`}
                      className="group flex flex-wrap items-center justify-between gap-3 px-5 py-4 transition-colors hover:bg-[#172438]"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <SeverityBadge severity={finding.severity} />
                          <span className="truncate text-[14px] font-semibold text-[#F8FAFC] group-hover:text-[#A3E635]">
                            {finding.title}
                          </span>
                        </div>
                        <p className="truncate font-mono text-[13px] text-[#74849A]">
                          {finding.projectName ? `${finding.projectName} · ` : ''}
                          {finding.filePath}:{finding.lineNumber}
                        </p>
                      </div>
                      <ArrowRight
                        className="h-4 w-4 shrink-0 text-[#74849A] transition-transform group-hover:translate-x-0.5 group-hover:text-[#A3E635]"
                        aria-hidden="true"
                      />
                    </Link>
                  ))}
                </div>
              )}
            </Panel>

            <Panel className="lg:col-span-4">
              <PanelHeader title="Severity distribution" subtitle="Across all persisted findings" />
              <div className="p-5">
                <SeverityDistributionBar breakdown={stats.severityBreakdown} />
              </div>
            </Panel>
          </div>

          {/* Projects needing attention + Recent scan activity */}
          <div className="grid gap-6 lg:grid-cols-12">
            <Panel className="lg:col-span-5">
              <PanelHeader
                title="Projects"
                subtitle="Most recently created projects"
                action={
                  <Link
                    href="/projects"
                    className="text-[13px] font-medium text-[#A3E635] hover:text-[#B5EF52]"
                  >
                    View all
                  </Link>
                }
              />
              {!stats.recentProjects || stats.recentProjects.length === 0 ? (
                <div className="p-6">
                  <EmptyState
                    icon={<FolderGit2 className="h-5 w-5" aria-hidden="true" />}
                    title="No projects yet"
                    description="Add a Node.js project to begin tracking scans and findings."
                  />
                </div>
              ) : (
                <div className="divide-y divide-slate-400/12">
                  {stats.recentProjects.map((project) => (
                    <Link
                      key={project.id}
                      href={`/projects/${project.id}`}
                      className="group flex items-center justify-between gap-4 px-5 py-3.5 transition-colors hover:bg-[#172438]"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-[14px] font-semibold text-[#F8FAFC] group-hover:text-[#A3E635]">
                          {project.name}
                        </p>
                        <p className="mt-0.5 text-[13px] text-[#74849A] tabular-nums">
                          {project.scanCount ?? 0} scans · {project.vulnerabilityCount ?? 0}{' '}
                          findings
                        </p>
                      </div>
                      {project.latestScanStatus ? (
                        <ScanStatusBadge status={project.latestScanStatus} />
                      ) : null}
                    </Link>
                  ))}
                </div>
              )}
            </Panel>

            <Panel className="lg:col-span-7">
              <PanelHeader
                title="Recent scan activity"
                subtitle="Latest queued, running, and completed scans"
                action={
                  <Link
                    href="/scans"
                    className="text-[13px] font-medium text-[#A3E635] hover:text-[#B5EF52]"
                  >
                    View all
                  </Link>
                }
              />
              {!stats.recentScans || stats.recentScans.length === 0 ? (
                <div className="p-6">
                  <EmptyState
                    icon={<ScanSearch className="h-5 w-5" aria-hidden="true" />}
                    title="No scans executed yet"
                    description="Upload a ZIP archive to run Semgrep static analysis."
                  />
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left">
                    <thead>
                      <tr className="border-b border-slate-400/14 text-[12px] font-medium text-[#74849A]">
                        <th className="px-5 py-3 font-medium">Project</th>
                        <th className="px-4 py-3 font-medium">Status</th>
                        <th className="px-4 py-3 text-right font-medium">Findings</th>
                        <th className="px-5 py-3 text-right font-medium">Updated</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-400/12 text-[14px]">
                      {stats.recentScans.slice(0, 6).map((scan) => (
                        <tr key={scan.id} className="transition-colors hover:bg-[#172438]">
                          <td className="px-5 py-3.5">
                            <Link
                              href={`/scans/${scan.id}`}
                              className="font-medium text-[#F8FAFC] hover:text-[#A3E635]"
                            >
                              {scan.projectName ?? shortId(scan.projectId)}
                            </Link>
                          </td>
                          <td className="px-4 py-3.5">
                            <ScanStatusBadge status={scan.status} />
                          </td>
                          <td className="px-4 py-3.5 text-right tabular-nums text-[#F8FAFC]">
                            {typeof scan.totalFindings === 'number' ? scan.totalFindings : '—'}
                          </td>
                          <td className="px-5 py-3.5 text-right text-[13px] text-[#74849A] whitespace-nowrap">
                            {formatRelativeTime(scan.completedAt ?? scan.createdAt)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>
          </div>
        </>
      ) : null}
    </div>
  );
}
