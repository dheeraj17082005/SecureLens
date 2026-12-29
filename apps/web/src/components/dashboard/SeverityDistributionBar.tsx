import type { SeverityBreakdown } from '@/lib/types/api';

export function SeverityDistributionBar({ breakdown }: { breakdown?: Partial<SeverityBreakdown> }) {
  const error = breakdown?.ERROR ?? 0;
  const warning = breakdown?.WARNING ?? 0;
  const info = breakdown?.INFO ?? 0;
  const total = error + warning + info;

  const pct = (value: number) => (total === 0 ? 0 : Math.round((value / total) * 100));

  if (total === 0) {
    return (
      <div className="space-y-3">
        <div className="h-3 w-full overflow-hidden rounded-full bg-[#172438]" />
        <p className="text-[14px] text-[#74849A]">
          No findings recorded yet. Upload a project archive to generate a severity breakdown.
        </p>
      </div>
    );
  }

  const rows = [
    { label: 'Error', value: error, color: 'bg-[#F87171]', text: 'text-[#FCA5A5]' },
    { label: 'Warning', value: warning, color: 'bg-[#FBBF24]', text: 'text-[#FCD34D]' },
    { label: 'Info', value: info, color: 'bg-[#38BDF8]', text: 'text-[#7DD3FC]' },
  ];

  return (
    <div className="space-y-5">
      <div
        className="flex h-3 w-full overflow-hidden rounded-full bg-[#172438] gap-0.5"
        role="img"
        aria-label={`Severity distribution: ${error} errors, ${warning} warnings, ${info} info`}
      >
        {rows.map((row) =>
          row.value > 0 ? (
            <div
              key={row.label}
              className={`h-full transition-all duration-300 ${row.color}`}
              style={{ width: `${(row.value / total) * 100}%` }}
              title={`${row.label}: ${row.value} (${pct(row.value)}%)`}
            />
          ) : null,
        )}
      </div>

      <div className="divide-y divide-slate-400/12">
        {rows.map((row) => (
          <div key={row.label} className="flex items-center justify-between py-2.5 text-[14px]">
            <div className="flex items-center gap-2.5">
              <span className={`h-2.5 w-2.5 rounded-full ${row.color}`} aria-hidden="true" />
              <span className="font-medium text-[#F8FAFC]">{row.label}</span>
            </div>
            <div className="flex items-baseline gap-3 tabular-nums">
              <span className={`font-semibold ${row.value > 0 ? row.text : 'text-[#74849A]'}`}>
                {row.value.toLocaleString()}
              </span>
              <span className="w-10 text-right text-[13px] text-[#74849A]">{pct(row.value)}%</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
