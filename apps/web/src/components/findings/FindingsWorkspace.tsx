'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  EyeOff,
  FileCode2,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react';
import { AIPanel, type AITab } from '@/components/ai/AIPanel';
import { CodeViewer } from '@/components/ai/CodeViewer';
import { FindingStatusBadge, SeverityBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Panel, Skeleton } from '@/components/ui/Panel';
import { EmptyState, ErrorState } from '@/components/ui/States';
import { useToast } from '@/components/ui/Toast';
import { getDashboardStats, listScanFindings, updateFindingStatus } from '@/lib/api/securelens';
import type {
  FindingDTO,
  FindingSeverity,
  FindingStatus,
  PaginationMeta,
  RecentScanItemDTO,
} from '@/lib/types/api';
import { cn, formatRelativeTime, shortId } from '@/lib/utils';

export function FindingsWorkspace() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { notify } = useToast();

  const paramScanId = searchParams.get('scanId') ?? '';
  const paramFindingId = searchParams.get('findingId') ?? '';
  const paramSeverity = (searchParams.get('severity') as FindingSeverity | null) ?? null;
  const paramAiTab = searchParams.get('aiTab');
  const aiTab: AITab = paramAiTab === 'fix' ? 'fix' : 'explanation';

  const paramFindingIdRef = useRef(paramFindingId);
  paramFindingIdRef.current = paramFindingId;

  const [recentScans, setRecentScans] = useState<RecentScanItemDTO[]>([]);
  const [activeScanId, setActiveScanId] = useState(paramScanId);
  const [scansLoaded, setScansLoaded] = useState(false);

  const [severity, setSeverity] = useState<FindingSeverity | 'ALL'>(
    paramSeverity && ['ERROR', 'WARNING', 'INFO'].includes(paramSeverity) ? paramSeverity : 'ALL',
  );
  const [statusFilter, setStatusFilter] = useState<FindingStatus | 'ALL'>('ALL');
  const [filePathFilter, setFilePathFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);

  const [findings, setFindings] = useState<FindingDTO[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 0,
  });
  const [selectedId, setSelectedId] = useState<string | null>(paramFindingId || null);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(Boolean(paramFindingId));
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [aiRefreshSignal, setAiRefreshSignal] = useState(0);
  const [error, setError] = useState<unknown>(null);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const updateUrlParams = useCallback(
    (updates: { scanId?: string | null; findingId?: string | null; aiTab?: AITab | null }) => {
      const next = new URLSearchParams(searchParams.toString());
      if (updates.scanId !== undefined) {
        if (updates.scanId) next.set('scanId', updates.scanId);
        else next.delete('scanId');
      }
      if (updates.findingId !== undefined) {
        if (updates.findingId) next.set('findingId', updates.findingId);
        else next.delete('findingId');
      }
      if (updates.aiTab !== undefined) {
        if (updates.aiTab) next.set('aiTab', updates.aiTab);
        else next.delete('aiTab');
      }
      const qs = next.toString();
      router.replace(qs ? `/findings?${qs}` : '/findings', { scroll: false });
    },
    [router, searchParams],
  );

  // Load recent completed scans so developers can switch scans effortlessly without typing UUIDs.
  useEffect(() => {
    let active = true;
    getDashboardStats()
      .then((stats) => {
        if (!active) return;
        const completed = (stats.recentScans ?? []).filter((s) => s.status === 'COMPLETED');
        setRecentScans(completed);
        if (!paramScanId && completed.length > 0) {
          const preferred = completed.find((s) => (s.totalFindings ?? 0) > 0) ?? completed[0];
          if (preferred) {
            setActiveScanId(preferred.id);
          }
        }
      })
      .catch(() => {
        if (active) setRecentScans([]);
      })
      .finally(() => {
        if (active) setScansLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [paramScanId]);

  const loadFindings = useCallback(
    async (options?: { background?: boolean }) => {
      if (!activeScanId) {
        setFindings([]);
        setSelectedId(null);
        setError(null);
        return;
      }

      if (options?.background) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);
      try {
        const result = await listScanFindings(activeScanId, {
          page,
          limit: 20,
          ...(severity !== 'ALL' ? { severity } : {}),
          ...(statusFilter !== 'ALL' ? { status: statusFilter } : {}),
          ...(filePathFilter.trim() ? { filePath: filePathFilter.trim() } : {}),
        });
        setFindings(result.items);
        setPagination(result.pagination);
        setSelectedId((prev) => {
          const deepLinkFindingId = paramFindingIdRef.current;
          if (prev && result.items.some((item) => item.id === prev)) {
            return prev;
          }
          if (deepLinkFindingId && result.items.some((item) => item.id === deepLinkFindingId)) {
            return deepLinkFindingId;
          }
          return result.items[0]?.id ?? null;
        });
      } catch (err) {
        setError(err);
        setFindings([]);
        setSelectedId(null);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [activeScanId, page, severity, statusFilter, filePathFilter],
  );

  const handleRefresh = () => {
    void loadFindings({ background: true });
    setAiRefreshSignal((n) => n + 1);
  };

  useEffect(() => {
    void loadFindings();
  }, [loadFindings]);

  const activeScanMeta = useMemo(
    () => recentScans.find((s) => s.id === activeScanId) ?? null,
    [recentScans, activeScanId],
  );

  const visibleFindings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return findings;
    return findings.filter(
      (f) =>
        f.title.toLowerCase().includes(q) ||
        f.ruleId.toLowerCase().includes(q) ||
        f.filePath.toLowerCase().includes(q),
    );
  }, [findings, searchQuery]);

  const selectedFinding = useMemo(
    () => visibleFindings.find((f) => f.id === selectedId) ?? visibleFindings[0] ?? null,
    [visibleFindings, selectedId],
  );

  const hasFilters =
    severity !== 'ALL' ||
    statusFilter !== 'ALL' ||
    filePathFilter.trim().length > 0 ||
    searchQuery.trim().length > 0;

  const clearFilters = () => {
    setSeverity('ALL');
    setStatusFilter('ALL');
    setFilePathFilter('');
    setSearchQuery('');
    setPage(1);
  };

  const handleScanSelect = (nextScanId: string) => {
    setActiveScanId(nextScanId);
    setPage(1);
    setSelectedId(null);
    setMobileDetailOpen(false);
    if (nextScanId) {
      updateUrlParams({ scanId: nextScanId, findingId: null });
    }
  };

  const handleSelectFinding = (findingId: string) => {
    setSelectedId(findingId);
    setMobileDetailOpen(true);
    updateUrlParams({ scanId: activeScanId || null, findingId, aiTab });
  };

  const handleAiTabChange = useCallback(
    (nextTab: AITab) => {
      updateUrlParams({
        scanId: activeScanId || null,
        findingId: selectedFinding?.id ?? null,
        aiTab: nextTab,
      });
    },
    [activeScanId, selectedFinding?.id, updateUrlParams],
  );

  const handleStatusChange = async (findingId: string, nextStatus: FindingStatus) => {
    if (updatingStatus) return;
    setUpdatingStatus(true);
    try {
      const updated = await updateFindingStatus(findingId, nextStatus);
      setFindings((prev) =>
        prev.map((item) => (item.id === findingId ? { ...item, status: updated.status } : item)),
      );
      notify('success', 'Finding updated', `Status changed to ${updated.status}.`);
    } catch (err) {
      notify(
        'error',
        'Could not update finding status',
        err instanceof Error ? err.message : 'PATCH /api/findings/:id failed.',
      );
    } finally {
      setUpdatingStatus(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[30px] font-semibold leading-[1.15] tracking-[-0.025em] text-[#F8FAFC]">
            Findings
          </h1>
          <p className="mt-1.5 text-[15px] text-[#A8B6C9]">
            {activeScanId
              ? `${pagination.total} finding${pagination.total === 1 ? '' : 's'} detected in ${activeScanMeta?.projectName ?? `scan ${shortId(activeScanId)}`}.`
              : 'Select a completed scan to investigate vulnerabilities and generate AI fixes.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {recentScans.length > 0 ? (
            <select
              aria-label="Select scan"
              value={activeScanId}
              onChange={(e) => handleScanSelect(e.target.value)}
              className="h-9 max-w-xs rounded-md border border-slate-400/20 bg-[#111D2E] px-3 text-[13px] font-medium text-[#F8FAFC] focus:border-[#A3E635]/60 focus:outline-none"
            >
              {!recentScans.some((s) => s.id === activeScanId) && activeScanId ? (
                <option value={activeScanId}>Scan {shortId(activeScanId)}</option>
              ) : null}
              {recentScans.map((scan) => (
                <option key={scan.id} value={scan.id}>
                  {scan.projectName ?? 'Project'} — {scan.totalFindings ?? 0} findings (
                  {formatRelativeTime(scan.completedAt ?? scan.createdAt)})
                </option>
              ))}
            </select>
          ) : null}

          {activeScanId ? (
            <Button
              variant="secondary"
              size="md"
              onClick={handleRefresh}
              loading={loading || refreshing}
              icon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
            >
              Refresh
            </Button>
          ) : null}
        </div>
      </div>

      {/* Filters toolbar */}
      {activeScanId ? (
        <div className="grid gap-3 rounded-lg border border-slate-400/14 bg-[#111D2E] p-3.5 sm:grid-cols-2 lg:grid-cols-12">
          <div className="relative lg:col-span-4">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#74849A]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search title, rule ID, or file path..."
              aria-label="Search findings"
              className="h-9 w-full rounded-md border border-slate-400/20 bg-[#0B1220] pr-3 pl-9 text-[13px] text-[#F8FAFC] placeholder:text-[#74849A] focus:border-[#A3E635]/60 focus:outline-none"
            />
          </div>

          <select
            aria-label="Filter by severity"
            value={severity}
            onChange={(e) => {
              setSeverity(e.target.value as FindingSeverity | 'ALL');
              setPage(1);
            }}
            className="h-9 rounded-md border border-slate-400/20 bg-[#0B1220] px-3 text-[13px] text-[#F8FAFC] focus:border-[#A3E635]/60 focus:outline-none lg:col-span-2"
          >
            <option value="ALL">All severities</option>
            <option value="ERROR">Error</option>
            <option value="WARNING">Warning</option>
            <option value="INFO">Info</option>
          </select>

          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as FindingStatus | 'ALL');
              setPage(1);
            }}
            className="h-9 rounded-md border border-slate-400/20 bg-[#0B1220] px-3 text-[13px] text-[#F8FAFC] focus:border-[#A3E635]/60 focus:outline-none lg:col-span-2"
          >
            <option value="ALL">All statuses</option>
            <option value="OPEN">Open</option>
            <option value="RESOLVED">Resolved</option>
            <option value="IGNORED">Ignored</option>
          </select>

          <input
            type="text"
            value={filePathFilter}
            onChange={(e) => {
              setFilePathFilter(e.target.value);
              setPage(1);
            }}
            placeholder="Filter file path..."
            aria-label="Filter by file path"
            className="h-9 rounded-md border border-slate-400/20 bg-[#0B1220] px-3 font-mono text-[13px] text-[#F8FAFC] placeholder:text-[#74849A] focus:border-[#A3E635]/60 focus:outline-none lg:col-span-3"
          />

          <div className="flex items-center justify-end lg:col-span-1">
            {hasFilters ? (
              <button
                type="button"
                onClick={clearFilters}
                title="Clear all filters"
                className="inline-flex h-9 items-center gap-1 rounded-md px-2.5 text-[13px] font-medium text-[#A8B6C9] hover:bg-[#172438] hover:text-[#F8FAFC] cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
                <span className="lg:sr-only">Clear</span>
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Main split-pane content */}
      {!scansLoaded ? (
        <Skeleton className="h-96 w-full" />
      ) : !activeScanId ? (
        <EmptyState
          icon={<ShieldAlert className="h-6 w-6" aria-hidden="true" />}
          title="No completed scans yet"
          description="Upload a Node.js ZIP project to run a Semgrep scan and explore detected vulnerabilities here."
        />
      ) : loading ? (
        <div className="grid gap-5 lg:grid-cols-12">
          <Skeleton className="h-[520px] w-full lg:col-span-4" />
          <Skeleton className="h-[520px] w-full lg:col-span-8" />
        </div>
      ) : error ? (
        <ErrorState
          error={error}
          endpoint={`GET /api/scans/${activeScanId}/findings`}
          onRetry={() => void loadFindings()}
        />
      ) : visibleFindings.length === 0 ? (
        <EmptyState
          icon={<ShieldAlert className="h-6 w-6" aria-hidden="true" />}
          title="No findings match your filters"
          description="This scan either returned zero issues or your active filters excluded all findings."
          action={
            hasFilters ? (
              <Button variant="secondary" size="sm" onClick={clearFilters}>
                Clear filters
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid gap-5 lg:grid-cols-12">
          {/* Left pane: finding navigator */}
          <Panel
            className={cn(
              'flex flex-col overflow-hidden lg:col-span-4',
              mobileDetailOpen ? 'hidden lg:flex' : 'flex',
            )}
          >
            <div className="flex items-center justify-between border-b border-slate-400/14 bg-[#0D1625] px-4 py-3 text-[13px]">
              <span className="font-medium text-[#F8FAFC] tabular-nums">
                {pagination.total} finding{pagination.total === 1 ? '' : 's'}
              </span>
              <span className="text-[#74849A] tabular-nums">
                Page {pagination.page} / {Math.max(1, pagination.totalPages)}
              </span>
            </div>

            <div className="max-h-[760px] divide-y divide-slate-400/12 overflow-y-auto">
              {visibleFindings.map((item) => {
                const isSelected = selectedFinding?.id === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectFinding(item.id)}
                    className={cn(
                      'w-full px-4 py-4 text-left transition-colors cursor-pointer',
                      isSelected
                        ? 'bg-[#172438] border-l-[3px] border-l-[#A3E635]'
                        : 'hover:bg-[#142133] border-l-[3px] border-l-transparent',
                    )}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <SeverityBadge severity={item.severity} />
                      <FindingStatusBadge status={item.status} />
                    </div>
                    <p className="mt-2.5 line-clamp-2 text-[14px] font-semibold leading-snug text-[#F8FAFC]">
                      {item.title}
                    </p>
                    <p className="mt-1.5 truncate font-mono text-[12px] text-[#74849A]">
                      {item.filePath}:{item.lineNumber}
                    </p>
                  </button>
                );
              })}
            </div>

            {pagination.totalPages > 1 ? (
              <div className="flex items-center justify-between border-t border-slate-400/14 bg-[#0D1625] px-3 py-2.5">
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  icon={<ChevronLeft className="h-4 w-4" aria-hidden="true" />}
                >
                  Previous
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={page >= pagination.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
            ) : null}
          </Panel>

          {/* Right pane: investigation details */}
          <div
            className={cn(
              'min-w-0 space-y-5 lg:col-span-8',
              mobileDetailOpen ? 'block' : 'hidden lg:block',
            )}
          >
            {selectedFinding ? (
              <>
                <button
                  type="button"
                  onClick={() => setMobileDetailOpen(false)}
                  className="inline-flex items-center gap-1.5 text-[14px] font-medium text-[#A8B6C9] hover:text-[#F8FAFC] lg:hidden cursor-pointer"
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  Back to findings
                </button>

                <Panel className="space-y-5 p-6">
                  {/* Top summary */}
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <SeverityBadge severity={selectedFinding.severity} />
                      <FindingStatusBadge status={selectedFinding.status} />
                      {selectedFinding.confidence ? (
                        <span className="rounded-full border border-slate-500/30 bg-[#172438] px-2.5 py-0.5 text-[12px] font-medium text-[#A8B6C9]">
                          Confidence: {selectedFinding.confidence}
                        </span>
                      ) : null}
                    </div>

                    <h2 className="text-[22px] font-semibold leading-snug tracking-[-0.015em] text-[#F8FAFC]">
                      {selectedFinding.title}
                    </h2>

                    <p className="break-all font-mono text-[13px] text-[#A3E635]">
                      {selectedFinding.ruleId}
                    </p>
                  </div>

                  {/* Location bar */}
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md border border-slate-400/14 bg-[#0D1625] px-4 py-3 font-mono text-[13px] text-[#E2E8F0]">
                    <span className="inline-flex min-w-0 items-center gap-2 break-all">
                      <FileCode2 className="h-4 w-4 shrink-0 text-[#74849A]" aria-hidden="true" />
                      {selectedFinding.filePath}
                    </span>
                    <span className="text-[#74849A]">
                      Line {selectedFinding.lineNumber}
                      {selectedFinding.endLine &&
                      selectedFinding.endLine !== selectedFinding.lineNumber
                        ? `–${selectedFinding.endLine}`
                        : ''}
                    </span>
                    {activeScanMeta?.projectName ? (
                      <span className="text-[#A8B6C9] font-sans text-[13px]">
                        Project: {activeScanMeta.projectName}
                      </span>
                    ) : null}
                  </div>

                  {/* Semgrep explanation */}
                  <div>
                    <h3 className="text-[13px] font-semibold text-[#A8B6C9]">
                      Semgrep finding details
                    </h3>
                    <p className="mt-1.5 text-[15px] leading-[1.65] text-[#E2E8F0]">
                      {selectedFinding.description}
                    </p>
                  </div>

                  {/* Taxonomy badges */}
                  {selectedFinding.cwe.length > 0 || selectedFinding.owasp.length > 0 ? (
                    <div className="flex flex-wrap gap-2">
                      {selectedFinding.cwe.map((tag) => (
                        <span
                          key={tag}
                          className="rounded-md border border-slate-500/25 bg-[#172438] px-2.5 py-1 text-[12px] font-medium text-[#E2E8F0]"
                        >
                          {tag}
                        </span>
                      ))}
                      {selectedFinding.owasp.map((tag) => (
                        <span
                          key={tag}
                          className="rounded-md border border-slate-500/20 bg-[#0D1625] px-2.5 py-1 text-[12px] text-[#A8B6C9]"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  ) : null}

                  {/* Original code snippet */}
                  {selectedFinding.codeSnippet ? (
                    <CodeViewer
                      code={selectedFinding.codeSnippet}
                      title={`${selectedFinding.filePath}:${selectedFinding.lineNumber}`}
                      startLine={selectedFinding.lineNumber}
                      highlightRange={{
                        start: selectedFinding.lineNumber,
                        end: selectedFinding.endLine ?? selectedFinding.lineNumber,
                      }}
                      tone="danger"
                    />
                  ) : (
                    <div className="rounded-md border border-slate-400/14 bg-[#0D1625] px-4 py-3 text-[13px] text-[#A8B6C9]">
                      Inline snippet is not provided by Semgrep OSS without login. Use{' '}
                      <strong className="text-[#F8FAFC]">AI Explanation</strong> or{' '}
                      <strong className="text-[#F8FAFC]">AI Suggested Fix</strong> below to inspect
                      redacted source context extracted directly from the uploaded project archive.
                    </div>
                  )}

                  {/* Status action bar */}
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-400/14 pt-4">
                    <span className="text-[13px] font-medium text-[#A8B6C9]">
                      Update triage status
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      {selectedFinding.status !== 'RESOLVED' ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          loading={updatingStatus}
                          onClick={() => void handleStatusChange(selectedFinding.id, 'RESOLVED')}
                          icon={
                            <CheckCircle2 className="h-4 w-4 text-[#4ADE80]" aria-hidden="true" />
                          }
                        >
                          Mark Resolved
                        </Button>
                      ) : null}
                      {selectedFinding.status !== 'IGNORED' ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          loading={updatingStatus}
                          onClick={() => void handleStatusChange(selectedFinding.id, 'IGNORED')}
                          icon={<EyeOff className="h-4 w-4" aria-hidden="true" />}
                        >
                          Mark Ignored
                        </Button>
                      ) : null}
                      {selectedFinding.status !== 'OPEN' ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          loading={updatingStatus}
                          onClick={() => void handleStatusChange(selectedFinding.id, 'OPEN')}
                          icon={<RotateCcw className="h-4 w-4" aria-hidden="true" />}
                        >
                          Reopen
                        </Button>
                      ) : null}
                    </div>
                  </div>
                </Panel>

                <AIPanel
                  findingId={selectedFinding.id}
                  activeTab={aiTab}
                  onTabChange={handleAiTabChange}
                  refreshSignal={aiRefreshSignal}
                />
              </>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
