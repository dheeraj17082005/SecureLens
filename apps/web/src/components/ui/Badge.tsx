import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import type {
  AIInsightGenerationStatus,
  FindingSeverity,
  FindingStatus,
  ScanStatus,
} from '@/lib/types/api';

function StatusPill({
  className,
  dotClassName,
  children,
}: {
  className: string;
  dotClassName?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[12px] font-medium leading-5 whitespace-nowrap',
        className,
      )}
    >
      {dotClassName ? (
        <span
          className={cn('h-1.5 w-1.5 rounded-full shrink-0', dotClassName)}
          aria-hidden="true"
        />
      ) : null}
      {children}
    </span>
  );
}

export function SeverityBadge({ severity }: { severity: FindingSeverity }) {
  if (severity === 'ERROR') {
    return (
      <StatusPill
        className="border-[#F87171]/30 bg-[#F87171]/12 text-[#FCA5A5]"
        dotClassName="bg-[#F87171]"
      >
        Error
      </StatusPill>
    );
  }
  if (severity === 'WARNING') {
    return (
      <StatusPill
        className="border-[#FBBF24]/30 bg-[#FBBF24]/12 text-[#FCD34D]"
        dotClassName="bg-[#FBBF24]"
      >
        Warning
      </StatusPill>
    );
  }
  return (
    <StatusPill
      className="border-[#38BDF8]/30 bg-[#38BDF8]/12 text-[#7DD3FC]"
      dotClassName="bg-[#38BDF8]"
    >
      Info
    </StatusPill>
  );
}

export function ScanStatusBadge({ status }: { status: ScanStatus }) {
  switch (status) {
    case 'COMPLETED':
      return (
        <StatusPill
          className="border-[#4ADE80]/30 bg-[#4ADE80]/12 text-[#86EFAC]"
          dotClassName="bg-[#4ADE80]"
        >
          Completed
        </StatusPill>
      );
    case 'RUNNING':
      return (
        <StatusPill
          className="border-[#38BDF8]/30 bg-[#38BDF8]/12 text-[#7DD3FC]"
          dotClassName="bg-[#38BDF8] animate-pulse"
        >
          Running
        </StatusPill>
      );
    case 'PENDING':
      return (
        <StatusPill
          className="border-[#FBBF24]/30 bg-[#FBBF24]/12 text-[#FCD34D]"
          dotClassName="bg-[#FBBF24] animate-pulse"
        >
          Pending
        </StatusPill>
      );
    case 'FAILED':
      return (
        <StatusPill
          className="border-[#F87171]/30 bg-[#F87171]/12 text-[#FCA5A5]"
          dotClassName="bg-[#F87171]"
        >
          Failed
        </StatusPill>
      );
  }
}

export function FindingStatusBadge({ status }: { status: FindingStatus }) {
  switch (status) {
    case 'OPEN':
      return (
        <StatusPill className="border-slate-500/30 bg-[#172438] text-[#E2E8F0]">Open</StatusPill>
      );
    case 'RESOLVED':
      return (
        <StatusPill className="border-[#4ADE80]/30 bg-[#4ADE80]/12 text-[#86EFAC]">
          Resolved
        </StatusPill>
      );
    case 'IGNORED':
      return (
        <StatusPill className="border-slate-600/30 bg-slate-800/60 text-[#A8B6C9]">
          Ignored
        </StatusPill>
      );
  }
}

export function AIStatusBadge({ status }: { status: AIInsightGenerationStatus }) {
  switch (status) {
    case 'COMPLETED':
      return (
        <StatusPill
          className="border-[#4ADE80]/30 bg-[#4ADE80]/12 text-[#86EFAC]"
          dotClassName="bg-[#4ADE80]"
        >
          Ready
        </StatusPill>
      );
    case 'GENERATING':
      return (
        <StatusPill
          className="border-[#38BDF8]/30 bg-[#38BDF8]/12 text-[#7DD3FC]"
          dotClassName="bg-[#38BDF8] animate-pulse"
        >
          Generating
        </StatusPill>
      );
    case 'PENDING':
      return (
        <StatusPill
          className="border-[#FBBF24]/30 bg-[#FBBF24]/12 text-[#FCD34D]"
          dotClassName="bg-[#FBBF24] animate-pulse"
        >
          Queued
        </StatusPill>
      );
    case 'FAILED':
      return (
        <StatusPill
          className="border-[#F87171]/30 bg-[#F87171]/12 text-[#FCA5A5]"
          dotClassName="bg-[#F87171]"
        >
          Failed
        </StatusPill>
      );
    default:
      return (
        <StatusPill className="border-slate-600/30 bg-[#0D1625] text-[#A8B6C9]">
          Not generated
        </StatusPill>
      );
  }
}
