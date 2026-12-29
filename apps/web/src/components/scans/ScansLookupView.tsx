'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, Plus, RefreshCw, ScanSearch, Search } from 'lucide-react';
import { ScanStatusBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Panel, PanelHeader, Skeleton } from '@/components/ui/Panel';
import { EmptyState, ErrorState } from '@/components/ui/States';
import { getDashboardStats } from '@/lib/api/securelens';
import type { RecentScanItemDTO, ScanStatus } from '@/lib/types/api';
import { cn, formatDateTime, shortId } from '@/lib/utils';

type StatusFilter = 'ALL' | ScanStatus;

export function ScansLookupView() {
  const router = useRouter();
  const [scanIdInput, setScanIdInput] = useState('');
  const [inputError, setInputError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [query, setQuery] = useState('');
  const [recentScans, setRecentScans] = useState<RecentScanItemDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const stats = await getDashboardStats();
      setRecentScans(stats.recentScans ?? []);
    } catch (err) {
      setError(err);
      setRecentScans([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    return recentScans.filter((scan) => {
      const matchesStatus = statusFilter === 'ALL' || scan.status === statusFilter;
      const matchesQuery =
        !term ||
        scan.id.toLowerCase().includes(term) ||
        (scan.projectName?.toLowerCase().includes(term) ?? false);
      return matchesStatus && matchesQuery;
    });
  }, [recentScans, statusFilter, query]);

  const handleLookup = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = scanIdInput.trim();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trimmed)) {
      setInputError('Enter a valid scan UUID.');
      return;
    }
    setInputError(null);
    router.push(`/scans/${trimmed}`);
  };

  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[30px] font-semibold leading-[1.15] tracking-[-0.025em] text-[#F8FAFC]">
            Scans
          </h1>
          <p className="mt-1.5 text-[15px] text-[#A8B6C9]">
            Monitor asynchronous Semgrep scan runs and inspect execution outcomes.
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
            New scan
          </Link>
        </div>
      </div>

      {/* Filters + direct UUID lookup */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-3">
          <div className="relative w-full max-w-xs">
            <Search
              className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#74849A]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter recent scans..."
              aria-label="Filter recent scans"
              className="h-10 w-full rounded-md border border-slate-400/20 bg-[#111D2E] pr-3 pl-10 text-[14px] text-[#F8FAFC] placeholder:text-[#74849A] focus:border-[#A3E635]/60 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap gap-1" role="group" aria-label="Filter by scan status">
            {(['ALL', 'COMPLETED', 'RUNNING', 'PENDING', 'FAILED'] as StatusFilter[]).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={cn(
                  'h-8 rounded-md px-3 text-[13px] font-medium transition-colors cursor-pointer',
                  statusFilter === st
                    ? 'bg-[#172438] text-[#F8FAFC] border border-slate-400/25'
                    : 'text-[#A8B6C9] hover:bg-[#111D2E] hover:text-[#F8FAFC] border border-transparent',
                )}
              >
                {st === 'ALL' ? 'All' : st.charAt(0) + st.slice(1).toLowerCase()}
              </button>
            ))}
          </div>
        </div>

        <form onSubmit={handleLookup} className="flex w-full gap-2 lg:w-auto">
          <input
            type="text"
            value={scanIdInput}
            onChange={(e) => {
              setScanIdInput(e.target.value);
              setInputError(null);
            }}
            placeholder="Open by scan UUID..."
            aria-label="Open scan by UUID"
            className="h-10 w-full rounded-md border border-slate-400/20 bg-[#111D2E] px-3 font-mono text-[13px] text-[#F8FAFC] placeholder:text-[#74849A] focus:border-[#A3E635]/60 focus:outline-none lg:w-72"
          />
          <Button type="submit" variant="secondary" size="md">
            Open
          </Button>
        </form>
      </div>

      {inputError ? (
        <p role="alert" className="text-[13px] text-[#FCA5A5]">
          {inputError}
        </p>
      ) : null}

      <Panel className="overflow-hidden">
        <PanelHeader
          title="Recent scans"
          subtitle="Latest 10 scans returned by the dashboard API"
        />
        {loading ? (
          <div className="p-5">
            <Skeleton className="h-48 w-full" />
          </div>
        ) : error ? (
          <div className="p-5">
            <ErrorState
              error={error}
              endpoint="GET /api/dashboard/stats"
              onRetry={() => void load()}
            />
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={<ScanSearch className="h-6 w-6" aria-hidden="true" />}
              title="No matching scans"
              description="Try clearing filters or start a new ZIP scan to create scan history."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-slate-400/14 text-[12px] font-medium text-[#74849A]">
                  <th className="px-5 py-3.5 font-medium">Project</th>
                  <th className="px-4 py-3.5 font-medium">Scan ID</th>
                  <th className="px-4 py-3.5 font-medium">Status</th>
                  <th className="px-4 py-3.5 text-right font-medium">Findings</th>
                  <th className="px-4 py-3.5 font-medium">Created</th>
                  <th className="px-5 py-3.5 text-right font-medium" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-400/12 text-[14px]">
                {filtered.map((scan) => (
                  <tr key={scan.id} className="group transition-colors hover:bg-[#172438]">
                    <td className="px-5 py-4 font-semibold text-[#F8FAFC]">
                      <Link href={`/projects/${scan.projectId}`} className="hover:text-[#A3E635]">
                        {scan.projectName ?? shortId(scan.projectId)}
                      </Link>
                    </td>
                    <td className="px-4 py-4 font-mono text-[13px] text-[#A8B6C9]">
                      {shortId(scan.id)}
                    </td>
                    <td className="px-4 py-4">
                      <ScanStatusBadge status={scan.status} />
                    </td>
                    <td className="px-4 py-4 text-right tabular-nums text-[#F8FAFC]">
                      {typeof scan.totalFindings === 'number' ? scan.totalFindings : '—'}
                    </td>
                    <td className="px-4 py-4 text-[13px] text-[#A8B6C9] whitespace-nowrap">
                      {formatDateTime(scan.createdAt)}
                    </td>
                    <td className="px-5 py-4 text-right">
                      <Link
                        href={`/scans/${scan.id}`}
                        className="inline-flex items-center gap-1 text-[13px] font-medium text-[#A3E635] hover:text-[#B5EF52]"
                      >
                        Details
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
