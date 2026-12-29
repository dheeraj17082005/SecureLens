import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/utils';

export function Panel({ className, children, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn('rounded-lg border border-slate-400/14 bg-[#111D2E]', className)} {...rest}>
      {children}
    </div>
  );
}

export function PanelHeader({
  title,
  subtitle,
  action,
  className,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'flex flex-wrap items-center justify-between gap-3 border-b border-slate-400/14 px-5 py-4',
        className,
      )}
    >
      <div className="min-w-0">
        <h2 className="text-[18px] font-semibold tracking-[-0.015em] text-[#F8FAFC]">{title}</h2>
        {subtitle ? <p className="mt-0.5 text-[13px] text-[#A8B6C9]">{subtitle}</p> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('skeleton-pulse rounded-md', className)} aria-hidden="true" />;
}
