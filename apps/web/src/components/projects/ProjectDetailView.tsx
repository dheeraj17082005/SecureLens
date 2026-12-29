'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Play, RefreshCw, ScanSearch } from 'lucide-react';
import { ScanStatusBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Panel, PanelHeader, Skeleton } from '@/components/ui/Panel';
import { EmptyState, ErrorState } from '@/components/ui/States';
import { getProject } from '@/lib/api/securelens';
import type { ProjectDetailDTO } from '@/lib/types/api';
import { formatDateTime, formatDuration, shortId } from '@/lib/utils';

export function ProjectDetailView({ projectId }: { projectId: string }) {
  const [project, setProject] = useState<ProjectDetailDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getProject(projectId);
      setProject(data);
    } catch (err) {
      setError(err);
      setProject(null);
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (error || !project) {
    return (
      <ErrorState
        error={error ?? new Error('Project not found.')}
        endpoint={`GET /api/projects/${projectId}`}
        onRetry={() => void load()}
      />
    );
  }

  const scans = project.scans ?? [];

  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="break-words text-[30px] font-semibold leading-[1.15] tracking-[-0.025em] text-[#F8FAFC]">
            {project.name}
          </h1>
          <p className="mt-2 max-w-2xl text-[15px] text-[#A8B6C9]">
            {project.description || 'No project description provided.'}
          </p>
          <p className="mt-2.5 font-mono text-[12px] text-[#74849A]">
            {project.id} · Created {formatDateTime(project.createdAt)}
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <Button
            variant="secondary"
            size="md"
            onClick={() => void load()}
            icon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
          >
            Refresh
          </Button>
          <Link
            href="/projects/new"
            className="inline-flex h-9 items-center gap-2 rounded-md bg-[#A3E635] px-4 text-[14px] font-semibold text-[#0B1220] hover:bg-[#B5EF52]"
          >
            <Play className="h-4 w-4" aria-hidden="true" />
            Run new scan
          </Link>
        </div>
      </div>

      <Panel className="overflow-hidden">
        <PanelHeader
          title="Scan history"
          subtitle={`${scans.length} scan${scans.length === 1 ? '' : 's'} recorded for this project`}
        />
        {scans.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={<ScanSearch className="h-6 w-6" aria-hidden="true" />}
              title="No scans yet"
              description="Upload a ZIP archive of this project to launch your first Semgrep security scan."
              action={
                <Link
                  href="/projects/new"
                  className="inline-flex h-9 items-center gap-2 rounded-md bg-[#A3E635] px-4 text-[14px] font-semibold text-[#0B1220] hover:bg-[#B5EF52]"
                >
                  Run new scan
                </Link>
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-slate-400/14 text-[12px] font-medium text-[#74849A]">
                  <th className="px-5 py-3.5 font-medium">Scan ID</th>
                  <th className="px-4 py-3.5 font-medium">Status</th>
                  <th className="px-4 py-3.5 text-right font-medium">Findings</th>
                  <th className="px-4 py-3.5 font-medium">Duration</th>
                  <th className="px-4 py-3.5 font-medium">Created</th>
                  <th className="px-5 py-3.5 text-right font-medium" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-400/12 text-[14px]">
                {scans.map((scan) => (
                  <tr key={scan.id} className="group transition-colors hover:bg-[#172438]">
                    <td className="px-5 py-4 font-mono text-[13px] text-[#F8FAFC]">
                      {shortId(scan.id)}
                    </td>
                    <td className="px-4 py-4">
                      <ScanStatusBadge status={scan.status} />
                    </td>
                    <td className="px-4 py-4 text-right tabular-nums text-[#F8FAFC]">
                      {scan.totalFindings}
                    </td>
                    <td className="px-4 py-4 tabular-nums text-[13px] text-[#A8B6C9]">
                      {formatDuration(scan.startedAt, scan.completedAt)}
                    </td>
                    <td className="px-4 py-4 text-[13px] text-[#A8B6C9] whitespace-nowrap">
                      {formatDateTime(scan.createdAt)}
                    </td>
                    <td className="px-5 py-4 text-right">
                      <Link
                        href={`/scans/${scan.id}`}
                        className="inline-flex items-center gap-1 text-[13px] font-medium text-[#A3E635] hover:text-[#B5EF52]"
                      >
                        Inspect
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
