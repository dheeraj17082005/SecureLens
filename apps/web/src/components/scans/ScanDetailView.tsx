'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Loader2,
  RefreshCw,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { SeverityDistributionBar } from '@/components/dashboard/SeverityDistributionBar';
import { ScanStatusBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Panel, PanelHeader, Skeleton } from '@/components/ui/Panel';
import { ErrorState } from '@/components/ui/States';
import { getProject, getScan, listScanFindings } from '@/lib/api/securelens';
import type { ScanDTO, SeverityBreakdown } from '@/lib/types/api';
import { cn, formatDateTime, formatDuration } from '@/lib/utils';

const POLL_INTERVAL_MS = 3000;

function isTerminal(status: ScanDTO['status']): boolean {
  return status === 'COMPLETED' || status === 'FAILED';
}

export function ScanDetailView({ scanId }: { scanId: string }) {
  const [scan, setScan] = useState<ScanDTO | null>(null);
  const [projectName, setProjectName] = useState<string | null>(null);
  const [breakdown, setBreakdown] = useState<SeverityBreakdown | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  const fetchScan = useCallback(async () => {
    try {
      const data = await getScan(scanId);
      setScan(data);
      setError(null);

      getProject(data.projectId)
        .then((proj) => setProjectName(proj.name))
        .catch(() => undefined);

      if (data.status === 'COMPLETED') {
        const [errRes, warnRes, infoRes] = await Promise.all([
          listScanFindings(scanId, { severity: 'ERROR', limit: 1, page: 1 }),
          listScanFindings(scanId, { severity: 'WARNING', limit: 1, page: 1 }),
          listScanFindings(scanId, { severity: 'INFO', limit: 1, page: 1 }),
        ]);
        setBreakdown({
          ERROR: errRes.pagination.total,
          WARNING: warnRes.pagination.total,
          INFO: infoRes.pagination.total,
        });
      }
      return data;
    } catch (err) {
      setError(err);
      return null;
    } finally {
      setLoading(false);
    }
  }, [scanId]);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const run = async () => {
      const latest = await fetchScan();
      if (!active || !latest || isTerminal(latest.status)) {
        return;
      }
      timer = setTimeout(() => {
        void run();
      }, POLL_INTERVAL_MS);
    };

    void run();

    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [fetchScan]);

  if (loading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-36 w-full" />
        <Skeleton className="h-56 w-full" />
      </div>
    );
  }

  if (error || !scan) {
    return (
      <ErrorState
        error={error ?? new Error('Scan not found.')}
        endpoint={`GET /api/scans/${scanId}`}
        onRetry={() => void fetchScan()}
      />
    );
  }

  const stages = [
    {
      key: 'PENDING',
      label: 'Queued',
      detail: 'Archive verified and waiting for worker pickup',
      done: scan.status !== 'PENDING',
      active: scan.status === 'PENDING',
      failed: false,
    },
    {
      key: 'RUNNING',
      label: 'Scanning',
      detail: 'Extracting source securely and executing Semgrep rules',
      done: scan.status === 'COMPLETED',
      active: scan.status === 'RUNNING',
      failed: scan.status === 'FAILED',
    },
    {
      key: 'TERMINAL',
      label: scan.status === 'FAILED' ? 'Failed' : 'Completed',
      detail:
        scan.status === 'FAILED'
          ? 'Review the error details below'
          : scan.status === 'COMPLETED'
            ? `${scan.totalFindings} finding${scan.totalFindings === 1 ? '' : 's'} saved to PostgreSQL`
            : 'Waiting for scan completion',
      done: scan.status === 'COMPLETED',
      active: false,
      failed: scan.status === 'FAILED',
    },
  ];

  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-[28px] font-semibold leading-tight tracking-[-0.025em] text-[#F8FAFC]">
              {projectName ?? 'Scan details'}
            </h1>
            <ScanStatusBadge status={scan.status} />
            {!isTerminal(scan.status) ? (
              <span className="inline-flex items-center gap-1.5 text-[13px] text-[#A8B6C9]">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#38BDF8]" aria-hidden="true" />
                Updating automatically
              </span>
            ) : null}
          </div>
          <p className="mt-1.5 break-all font-mono text-[13px] text-[#74849A]">
            Scan ID: <span className="text-[#A8B6C9]">{scan.id}</span> ·{' '}
            <Link
              href={`/projects/${scan.projectId}`}
              className="text-[#A3E635] hover:text-[#B5EF52]"
            >
              View project
            </Link>
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <Button
            variant="secondary"
            size="md"
            onClick={() => void fetchScan()}
            icon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
          >
            Refresh
          </Button>
          {scan.status === 'COMPLETED' ? (
            <Link
              href={`/findings?scanId=${encodeURIComponent(scan.id)}`}
              className="inline-flex h-9 items-center gap-2 rounded-md bg-[#A3E635] px-4 text-[14px] font-semibold text-[#0B1220] hover:bg-[#B5EF52]"
            >
              Inspect findings
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          ) : null}
        </div>
      </div>

      {/* Honest execution lifecycle */}
      <Panel className="p-5 sm:p-6">
        <h2 className="mb-4 text-[14px] font-semibold text-[#A8B6C9]">Execution lifecycle</h2>
        <ol className="grid gap-3 md:grid-cols-3">
          {stages.map((stage) => (
            <li
              key={stage.key}
              className={cn(
                'rounded-md border p-4',
                stage.failed
                  ? 'border-[#F87171]/35 bg-[#F87171]/8'
                  : stage.done
                    ? 'border-[#4ADE80]/30 bg-[#4ADE80]/8'
                    : stage.active
                      ? 'border-[#38BDF8]/35 bg-[#38BDF8]/8'
                      : 'border-slate-400/14 bg-[#0D1625]',
              )}
            >
              <div className="flex items-center gap-2.5">
                {stage.failed ? (
                  <XCircle className="h-5 w-5 text-[#F87171]" aria-hidden="true" />
                ) : stage.done ? (
                  <CheckCircle2 className="h-5 w-5 text-[#4ADE80]" aria-hidden="true" />
                ) : stage.active ? (
                  <Loader2 className="h-5 w-5 animate-spin text-[#38BDF8]" aria-hidden="true" />
                ) : (
                  <Clock className="h-5 w-5 text-[#74849A]" aria-hidden="true" />
                )}
                <span className="text-[15px] font-semibold text-[#F8FAFC]">{stage.label}</span>
              </div>
              <p className="mt-2 text-[13px] leading-relaxed text-[#A8B6C9]">{stage.detail}</p>
            </li>
          ))}
        </ol>
      </Panel>

      {scan.status === 'FAILED' ? (
        <div role="alert" className="rounded-lg border border-[#F87171]/35 bg-[#F87171]/10 p-5">
          <div className="flex items-center gap-2.5 text-[15px] font-semibold text-[#FCA5A5]">
            <AlertTriangle className="h-5 w-5 shrink-0" aria-hidden="true" />
            Scan failed during processing
          </div>
          <p className="mt-2 font-mono text-[13px] leading-relaxed text-[#FECACA]">
            {scan.errorMessage || 'No error message was recorded by the worker.'}
          </p>
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-12">
        <Panel className="lg:col-span-5">
          <PanelHeader title="Scan metadata" />
          <dl className="divide-y divide-slate-400/12 px-5 text-[14px]">
            {[
              { label: 'Created', value: formatDateTime(scan.createdAt) },
              { label: 'Started', value: formatDateTime(scan.startedAt) },
              { label: 'Completed', value: formatDateTime(scan.completedAt) },
              { label: 'Duration', value: formatDuration(scan.startedAt, scan.completedAt) },
              { label: 'Total findings', value: String(scan.totalFindings) },
            ].map((row) => (
              <div key={row.label} className="flex items-center justify-between gap-3 py-3.5">
                <dt className="text-[#A8B6C9]">{row.label}</dt>
                <dd className="tabular-nums font-medium text-[#F8FAFC]">{row.value}</dd>
              </div>
            ))}
          </dl>
        </Panel>

        <Panel className="lg:col-span-7">
          <PanelHeader
            title="Severity breakdown"
            subtitle="Live counts queried from persisted findings"
            action={
              scan.status === 'COMPLETED' ? (
                <Link
                  href={`/findings?scanId=${encodeURIComponent(scan.id)}`}
                  className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#A3E635] hover:text-[#B5EF52]"
                >
                  <ShieldAlert className="h-4 w-4" aria-hidden="true" />
                  Open findings
                </Link>
              ) : null
            }
          />
          <div className="p-5">
            {scan.status === 'COMPLETED' ? (
              <SeverityDistributionBar breakdown={breakdown} />
            ) : (
              <p className="text-[14px] text-[#A8B6C9]">
                {scan.status === 'FAILED'
                  ? 'No severity breakdown is available for failed scans.'
                  : 'Severity counts will appear automatically once the scan finishes.'}
              </p>
            )}
          </div>
        </Panel>
      </div>
    </div>
  );
}
