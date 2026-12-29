'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, FolderGit2, Plus, RefreshCw, Search } from 'lucide-react';
import { ScanStatusBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Panel, Skeleton } from '@/components/ui/Panel';
import { EmptyState, ErrorState } from '@/components/ui/States';
import { listProjects } from '@/lib/api/securelens';
import type { ProjectSummaryDTO, ScanStatus } from '@/lib/types/api';
import { cn, formatDateTime } from '@/lib/utils';

type StatusFilter = 'ALL' | ScanStatus;

export function ProjectsView() {
  const [projects, setProjects] = useState<ProjectSummaryDTO[]>([]);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await listProjects();
      setProjects(data);
    } catch (err) {
      setError(err);
      setProjects([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    return projects.filter((p) => {
      const matchesQuery =
        !term ||
        p.name.toLowerCase().includes(term) ||
        (p.description?.toLowerCase().includes(term) ?? false);
      const matchesStatus = statusFilter === 'ALL' || p.latestScanStatus === statusFilter;
      return matchesQuery && matchesStatus;
    });
  }, [projects, query, statusFilter]);

  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[30px] font-semibold leading-[1.15] tracking-[-0.025em] text-[#F8FAFC]">
            Projects
          </h1>
          <p className="mt-1.5 text-[15px] text-[#A8B6C9]">
            Manage Node.js codebases, view scan histories, and launch new security scans.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <Button
            variant="secondary"
            size="md"
            loading={loading}
            onClick={() => void load()}
            icon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
          >
            Refresh
          </Button>
          <Link
            href="/projects/new"
            className="inline-flex h-9 items-center gap-2 rounded-md bg-[#A3E635] px-4 text-[14px] font-semibold text-[#0B1220] hover:bg-[#B5EF52]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Create project
          </Link>
        </div>
      </div>

      {/* Search + filter row */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full max-w-md">
          <Search
            className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#74849A]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search projects by name or description..."
            aria-label="Search projects"
            className="h-10 w-full rounded-md border border-slate-400/20 bg-[#111D2E] pr-4 pl-10 text-[14px] text-[#F8FAFC] placeholder:text-[#74849A] focus:border-[#A3E635]/60 focus:outline-none"
          />
        </div>

        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="Filter by latest scan status"
        >
          {(['ALL', 'COMPLETED', 'FAILED', 'RUNNING', 'PENDING'] as StatusFilter[]).map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setStatusFilter(item)}
              className={cn(
                'h-8 rounded-md px-3 text-[13px] font-medium transition-colors cursor-pointer',
                statusFilter === item
                  ? 'bg-[#172438] text-[#F8FAFC] border border-slate-400/25'
                  : 'text-[#A8B6C9] hover:bg-[#111D2E] hover:text-[#F8FAFC] border border-transparent',
              )}
            >
              {item === 'ALL' ? 'All' : item.charAt(0) + item.slice(1).toLowerCase()}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <Skeleton className="h-64 w-full" />
      ) : error ? (
        <ErrorState error={error} endpoint="GET /api/projects" onRetry={() => void load()} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<FolderGit2 className="h-6 w-6" aria-hidden="true" />}
          title={projects.length === 0 ? 'No projects yet' : 'No matching projects'}
          description={
            projects.length === 0
              ? 'Create your first project and upload a zipped Node.js repository to start scanning.'
              : 'No projects match your current search or status filter.'
          }
          action={
            projects.length === 0 ? (
              <Link
                href="/projects/new"
                className="inline-flex h-9 items-center gap-2 rounded-md bg-[#A3E635] px-4 text-[14px] font-semibold text-[#0B1220] hover:bg-[#B5EF52]"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Create project
              </Link>
            ) : (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setQuery('');
                  setStatusFilter('ALL');
                }}
              >
                Clear filters
              </Button>
            )
          }
        />
      ) : (
        <Panel className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-slate-400/14 text-[12px] font-medium text-[#74849A]">
                  <th className="px-5 py-3.5 font-medium">Project</th>
                  <th className="px-4 py-3.5 font-medium">Latest status</th>
                  <th className="px-4 py-3.5 text-right font-medium">Scans</th>
                  <th className="px-4 py-3.5 text-right font-medium">Findings</th>
                  <th className="px-4 py-3.5 font-medium">Latest scan</th>
                  <th className="px-5 py-3.5 text-right font-medium" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-400/12 text-[14px]">
                {filtered.map((project) => (
                  <tr key={project.id} className="group transition-colors hover:bg-[#172438]">
                    <td className="max-w-md px-5 py-4">
                      <Link
                        href={`/projects/${project.id}`}
                        className="block font-semibold text-[#F8FAFC] group-hover:text-[#A3E635]"
                      >
                        {project.name}
                      </Link>
                      <p className="mt-0.5 line-clamp-1 text-[13px] text-[#74849A]">
                        {project.description || 'No description provided'}
                      </p>
                    </td>
                    <td className="px-4 py-4">
                      {project.latestScanStatus ? (
                        <ScanStatusBadge status={project.latestScanStatus} />
                      ) : (
                        <span className="text-[13px] text-[#74849A]">Not scanned</span>
                      )}
                    </td>
                    <td className="px-4 py-4 text-right tabular-nums text-[#F8FAFC]">
                      {project.scanCount ?? 0}
                    </td>
                    <td
                      className={cn(
                        'px-4 py-4 text-right tabular-nums font-medium',
                        (project.vulnerabilityCount ?? 0) > 0 ? 'text-[#FBBF24]' : 'text-[#4ADE80]',
                      )}
                    >
                      {project.vulnerabilityCount ?? 0}
                    </td>
                    <td className="px-4 py-4 text-[13px] text-[#A8B6C9] whitespace-nowrap">
                      {formatDateTime(project.latestScanAt ?? project.createdAt)}
                    </td>
                    <td className="px-5 py-4 text-right">
                      <Link
                        href={`/projects/${project.id}`}
                        className="inline-flex items-center gap-1 text-[13px] font-medium text-[#A8B6C9] hover:text-[#A3E635]"
                      >
                        Open
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
    </div>
  );
}
