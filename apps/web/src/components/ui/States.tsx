import type { ReactNode } from 'react';
import { AlertTriangle, RefreshCw, TerminalSquare } from 'lucide-react';
import { ApiClientError } from '@/lib/api/client';
import { Button } from './Button';

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-400/20 bg-[#111D2E]/60 px-6 py-14 text-center">
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-lg border border-slate-400/15 bg-[#172438] text-[#A8B6C9]">
        {icon}
      </div>
      <h3 className="text-[16px] font-semibold text-[#F8FAFC]">{title}</h3>
      <p className="mt-1.5 max-w-md text-[14px] leading-relaxed text-[#A8B6C9]">{description}</p>
      {action ? <div className="mt-6">{action}</div> : null}
    </div>
  );
}

export function ErrorState({
  error,
  title,
  endpoint,
  onRetry,
}: {
  error: unknown;
  title?: string;
  endpoint?: string;
  onRetry?: () => void;
}) {
  const isApiError = error instanceof ApiClientError;
  const isMissingRoute = isApiError && error.isEndpointMissing;
  const heading = title ?? (isMissingRoute ? 'Endpoint not available' : 'Unable to load data');
  const message =
    error instanceof Error
      ? error.message
      : 'An unexpected error occurred while contacting the SecureLens API.';

  return (
    <div role="alert" className="rounded-lg border border-[#F87171]/30 bg-[#111D2E] p-5 text-left">
      <div className="flex items-start gap-3.5">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-[#F87171]/30 bg-[#F87171]/12 text-[#FCA5A5]">
          {isMissingRoute ? (
            <TerminalSquare className="h-5 w-5" aria-hidden="true" />
          ) : (
            <AlertTriangle className="h-5 w-5" aria-hidden="true" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[15px] font-semibold text-[#F8FAFC]">{heading}</h3>
            {isApiError ? (
              <span className="rounded border border-slate-500/30 bg-[#172438] px-2 py-0.5 font-mono text-[12px] text-[#A8B6C9]">
                {error.status > 0 ? `HTTP ${error.status}` : error.code}
              </span>
            ) : null}
          </div>
          <p className="mt-1.5 text-[14px] leading-relaxed text-[#A8B6C9]">{message}</p>
          {endpoint ? (
            <p className="mt-2 font-mono text-[12px] text-[#74849A]">
              Endpoint: <span className="text-[#A8B6C9]">{endpoint}</span>
            </p>
          ) : null}
          {onRetry ? (
            <div className="mt-4">
              <Button
                variant="secondary"
                size="sm"
                icon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
                onClick={onRetry}
              >
                Retry request
              </Button>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
