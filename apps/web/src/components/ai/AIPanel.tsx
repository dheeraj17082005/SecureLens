'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { AIStatusBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/Panel';
import { useToast } from '@/components/ui/Toast';
import { getFindingAI, requestFindingExplanation, requestFindingFix } from '@/lib/api/securelens';
import type { AIInsightDTO } from '@/lib/types/api';
import { cn, formatDateTime } from '@/lib/utils';
import { CodeViewer, DiffBlock } from './CodeViewer';

export type AITab = 'explanation' | 'fix';

const FIRST_POLL_DELAY_MS = 1000;
const POLL_INTERVAL_MS = 1500;
const MAX_POLL_DURATION_MS = 90_000;
const MAX_CONSECUTIVE_POLL_ERRORS = 3;

function isPending(status: AIInsightDTO['explanationStatus']): boolean {
  return status === 'PENDING' || status === 'GENERATING';
}

export function AIPanel({
  findingId,
  activeTab,
  onTabChange,
  refreshSignal = 0,
}: {
  findingId: string;
  activeTab?: AITab;
  onTabChange?: (tab: AITab) => void;
  refreshSignal?: number;
}) {
  const { notify } = useToast();
  const [internalTab, setInternalTab] = useState<AITab>(activeTab ?? 'explanation');
  const tab: AITab = activeTab ?? internalTab;

  const setTab = useCallback(
    (nextTab: AITab) => {
      if (onTabChange) {
        onTabChange(nextTab);
      } else {
        setInternalTab(nextTab);
      }
    },
    [onTabChange],
  );

  const [insight, setInsight] = useState<AIInsightDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [submitting, setSubmitting] = useState<AITab | null>(null);
  const [pollTimedOut, setPollTimedOut] = useState(false);

  const currentFindingIdRef = useRef(findingId);
  currentFindingIdRef.current = findingId;
  const pollStartedAtRef = useRef<number | null>(null);
  const pollErrorsRef = useRef(0);
  const prevStatusesRef = useRef<{
    explanation: AIInsightDTO['explanationStatus'];
    fix: AIInsightDTO['fixStatus'];
  } | null>(null);

  const fetchInsight = useCallback(
    async (targetFindingId: string, options?: { showInitialLoader?: boolean }) => {
      if (options?.showInitialLoader) {
        setLoading(true);
      }
      try {
        const data = await getFindingAI(targetFindingId);
        // Ignore stale responses if the user already switched to a different finding.
        if (currentFindingIdRef.current !== targetFindingId) {
          return null;
        }
        setInsight(data);
        setError(null);
        pollErrorsRef.current = 0;

        // Notify once when an in-flight operation transitions to a terminal state.
        const prev = prevStatusesRef.current;
        if (prev) {
          if (isPending(prev.explanation) && data.explanationStatus === 'COMPLETED') {
            notify('success', 'AI explanation ready');
          } else if (isPending(prev.explanation) && data.explanationStatus === 'FAILED') {
            notify(
              'error',
              'AI explanation failed',
              data.explanationErrorMessage ?? 'Please retry.',
            );
          }
          if (isPending(prev.fix) && data.fixStatus === 'COMPLETED') {
            notify('success', 'AI fix suggestion ready');
          } else if (isPending(prev.fix) && data.fixStatus === 'FAILED') {
            notify('error', 'AI fix failed', data.fixErrorMessage ?? 'Please retry.');
          }
        }
        prevStatusesRef.current = {
          explanation: data.explanationStatus,
          fix: data.fixStatus,
        };

        return data;
      } catch (err) {
        if (currentFindingIdRef.current !== targetFindingId) {
          return null;
        }
        setError(err);
        return null;
      } finally {
        if (currentFindingIdRef.current === targetFindingId) {
          setLoading(false);
        }
      }
    },
    [notify],
  );

  // Initial load whenever the selected finding changes.
  useEffect(() => {
    setInsight(null);
    setError(null);
    setPollTimedOut(false);
    pollStartedAtRef.current = null;
    pollErrorsRef.current = 0;
    prevStatusesRef.current = null;
    void fetchInsight(findingId, { showInitialLoader: true });
  }, [findingId, fetchInsight]);

  // Re-fetch in-place when the user clicks the parent workspace Refresh button
  // (does not unmount AIPanel or reset the selected tab).
  useEffect(() => {
    if (refreshSignal === 0) return;
    setPollTimedOut(false);
    pollStartedAtRef.current = null;
    pollErrorsRef.current = 0;
    void fetchInsight(findingId);
  }, [refreshSignal, findingId, fetchInsight]);

  const hasPendingOperation = Boolean(
    insight && (isPending(insight.explanationStatus) || isPending(insight.fixStatus)),
  );

  // Dedicated polling loop that starts automatically whenever either AI operation enters
  // PENDING/GENERATING (including immediately after clicking Generate/Retry) and stops
  // cleanly on COMPLETED, FAILED, timeout, finding switch, or unmount.
  useEffect(() => {
    if (!hasPendingOperation || pollTimedOut) {
      pollStartedAtRef.current = null;
      pollErrorsRef.current = 0;
      return;
    }

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (pollStartedAtRef.current === null) {
      pollStartedAtRef.current = Date.now();
    }

    const scheduleNext = (delayMs: number) => {
      timer = setTimeout(() => {
        void runPoll();
      }, delayMs);
    };

    const runPoll = async () => {
      if (cancelled || currentFindingIdRef.current !== findingId) {
        return;
      }

      const startedAt = pollStartedAtRef.current ?? Date.now();
      if (Date.now() - startedAt >= MAX_POLL_DURATION_MS) {
        setPollTimedOut(true);
        return;
      }

      try {
        const latest = await fetchInsight(findingId);
        if (cancelled || currentFindingIdRef.current !== findingId) {
          return;
        }
        if (!latest) {
          pollErrorsRef.current += 1;
          if (pollErrorsRef.current >= MAX_CONSECUTIVE_POLL_ERRORS) {
            return;
          }
          scheduleNext(POLL_INTERVAL_MS);
          return;
        }
        if (isPending(latest.explanationStatus) || isPending(latest.fixStatus)) {
          scheduleNext(POLL_INTERVAL_MS);
        }
      } catch {
        pollErrorsRef.current += 1;
        if (!cancelled && pollErrorsRef.current < MAX_CONSECUTIVE_POLL_ERRORS) {
          scheduleNext(POLL_INTERVAL_MS);
        }
      }
    };

    scheduleNext(FIRST_POLL_DELAY_MS);

    return () => {
      cancelled = true;
      if (timer) {
        clearTimeout(timer);
      }
    };
  }, [hasPendingOperation, pollTimedOut, findingId, fetchInsight]);

  const handleManualStatusCheck = () => {
    setPollTimedOut(false);
    pollStartedAtRef.current = Date.now();
    pollErrorsRef.current = 0;
    void fetchInsight(findingId);
  };

  const handleTrigger = async (kind: AITab) => {
    if (submitting) return;
    setSubmitting(kind);
    setPollTimedOut(false);
    pollStartedAtRef.current = Date.now();
    pollErrorsRef.current = 0;

    try {
      const accepted =
        kind === 'explanation'
          ? await requestFindingExplanation(findingId)
          : await requestFindingFix(findingId);

      // Update local state immediately on 202 so the Queued/Generating state and automatic
      // polling loop activate right away without waiting for an extra round-trip.
      if (!accepted.cached && isPending(accepted.status)) {
        setInsight((prev) => {
          if (!prev) return prev;
          const next = {
            ...prev,
            generationStatus: accepted.status,
            ...(kind === 'explanation'
              ? {
                  explanationStatus: accepted.status,
                  explanationErrorCode: null,
                  explanationErrorMessage: null,
                }
              : {
                  fixStatus: accepted.status,
                  fixErrorCode: null,
                  fixErrorMessage: null,
                }),
          };
          prevStatusesRef.current = {
            explanation: next.explanationStatus,
            fix: next.fixStatus,
          };
          return next;
        });
      }

      notify(
        accepted.cached ? 'info' : 'success',
        accepted.cached
          ? 'Loaded cached AI insight'
          : kind === 'explanation'
            ? 'AI explanation queued'
            : 'AI fix suggestion queued',
      );

      // Fetch persisted state right away if cached (or to sync server-assigned status).
      if (accepted.cached) {
        await fetchInsight(findingId);
      }
    } catch (err) {
      notify(
        'error',
        `Unable to generate AI ${kind}`,
        err instanceof Error ? err.message : 'Request failed.',
      );
    } finally {
      setSubmitting(null);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4 rounded-lg border border-slate-400/14 bg-[#111D2E] p-6">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-28 w-full" />
      </div>
    );
  }

  if (error || !insight) {
    return (
      <div
        role="alert"
        className="rounded-lg border border-[#F87171]/30 bg-[#111D2E] p-5 text-[14px]"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="flex items-center gap-2 font-semibold text-[#FCA5A5]">
            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            Unable to load AI insights
          </span>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void fetchInsight(findingId)}
            icon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            Retry
          </Button>
        </div>
        <p className="mt-2 text-[#A8B6C9]">
          {error instanceof Error ? error.message : 'Unexpected error loading AI insights.'}
        </p>
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-lg border border-slate-400/14 bg-[#111D2E]">
      {/* Header & Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-400/14 bg-[#0D1625] px-5 py-3">
        <div
          className="flex flex-wrap items-center gap-1.5"
          role="tablist"
          aria-label="AI insights"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'explanation'}
            onClick={() => setTab('explanation')}
            className={cn(
              'inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-[14px] font-medium transition-colors cursor-pointer',
              tab === 'explanation'
                ? 'bg-[#172438] text-[#F8FAFC]'
                : 'text-[#A8B6C9] hover:text-[#F8FAFC]',
            )}
          >
            <Sparkles className="h-4 w-4 text-[#A3E635]" aria-hidden="true" />
            AI Explanation
            <AIStatusBadge status={insight.explanationStatus} />
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={tab === 'fix'}
            onClick={() => setTab('fix')}
            className={cn(
              'inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-[14px] font-medium transition-colors cursor-pointer',
              tab === 'fix' ? 'bg-[#172438] text-[#F8FAFC]' : 'text-[#A8B6C9] hover:text-[#F8FAFC]',
            )}
          >
            <Wrench className="h-4 w-4 text-[#38BDF8]" aria-hidden="true" />
            AI Suggested Fix
            <AIStatusBadge status={insight.fixStatus} />
          </button>
        </div>

        <span className="inline-flex items-center gap-1.5 text-[12px] text-[#74849A]">
          <Bot className="h-3.5 w-3.5" aria-hidden="true" />
          AI-generated suggestion — review before applying
        </span>
      </div>

      {!insight.aiAvailable ? (
        <div className="border-b border-[#FBBF24]/25 bg-[#FBBF24]/8 px-5 py-3 text-[13px] text-[#FCD34D]">
          Gemini AI is currently unconfigured on the server (
          <code className="font-mono">GEMINI_API_KEY</code> missing). Cached insights remain
          readable; new requests are disabled until configured.
        </div>
      ) : null}

      <div className="p-6">
        {tab === 'explanation' ? (
          <div className="space-y-5">
            {insight.explanationStatus === 'COMPLETED' && insight.explanation ? (
              <>
                <div className="space-y-5">
                  <div>
                    <h4 className="text-[13px] font-semibold text-[#A8B6C9]">
                      Plain-language explanation
                    </h4>
                    <p className="mt-1.5 text-[15px] leading-[1.65] text-[#F8FAFC]">
                      {insight.explanation}
                    </p>
                  </div>

                  {insight.contextAnalysis ? (
                    <div className="rounded-lg border border-slate-400/14 bg-[#0D1625] p-4">
                      <h4 className="text-[13px] font-semibold text-[#A8B6C9]">
                        Why this code is risky
                      </h4>
                      <p className="mt-1.5 text-[14px] leading-[1.65] text-[#E2E8F0]">
                        {insight.contextAnalysis}
                      </p>
                    </div>
                  ) : null}

                  <div className="grid gap-4 md:grid-cols-2">
                    {insight.attackScenario ? (
                      <div className="rounded-lg border border-slate-400/14 bg-[#0D1625] p-4">
                        <h4 className="text-[13px] font-semibold text-[#FCD34D]">
                          Potential exploitation scenario
                        </h4>
                        <p className="mt-1.5 text-[14px] leading-[1.6] text-[#E2E8F0]">
                          {insight.attackScenario}
                        </p>
                      </div>
                    ) : null}
                    {insight.impact ? (
                      <div className="rounded-lg border border-slate-400/14 bg-[#0D1625] p-4">
                        <h4 className="text-[13px] font-semibold text-[#FCA5A5]">
                          Security impact
                        </h4>
                        <p className="mt-1.5 text-[14px] leading-[1.6] text-[#E2E8F0]">
                          {insight.impact}
                        </p>
                      </div>
                    ) : null}
                  </div>

                  {insight.recommendation ? (
                    <div className="rounded-lg border border-[#4ADE80]/25 bg-[#4ADE80]/8 p-4">
                      <h4 className="flex items-center gap-2 text-[13px] font-semibold text-[#86EFAC]">
                        <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                        Recommended mitigation
                      </h4>
                      <p className="mt-1.5 text-[14px] leading-[1.6] text-[#F8FAFC]">
                        {insight.recommendation}
                      </p>
                    </div>
                  ) : null}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-400/14 pt-4 text-[12px] text-[#74849A]">
                  <span>
                    {insight.provider ?? 'gemini'} · {insight.model ?? 'configured model'}
                    {insight.secretsRedactedCount > 0
                      ? ` · ${insight.secretsRedactedCount} secret(s) redacted before request`
                      : ''}
                  </span>
                  <span>Generated {formatDateTime(insight.explanationGeneratedAt)}</span>
                </div>
              </>
            ) : isPending(insight.explanationStatus) ? (
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-[#38BDF8]/30 bg-[#38BDF8]/8 p-5 text-[14px] text-[#BAE6FD]">
                <div className="flex items-center gap-3.5">
                  <Loader2
                    className={`h-5 w-5 shrink-0 text-[#38BDF8] ${pollTimedOut ? '' : 'animate-spin'}`}
                    aria-hidden="true"
                  />
                  <div>
                    <p className="font-semibold text-[#F8FAFC]">
                      {insight.explanationStatus === 'GENERATING'
                        ? 'Generating vulnerability explanation...'
                        : 'Queued for AI explanation...'}
                    </p>
                    <p className="mt-0.5 text-[13px] text-[#A8B6C9]">
                      {pollTimedOut
                        ? 'Generation is taking longer than expected. Click Check status to refresh.'
                        : 'Code context is secret-redacted before contacting Gemini. Checking automatically.'}
                    </p>
                  </div>
                </div>
                {pollTimedOut ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={handleManualStatusCheck}
                    icon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
                  >
                    Check status
                  </Button>
                ) : null}
              </div>
            ) : insight.explanationStatus === 'FAILED' ? (
              <div className="space-y-3 rounded-lg border border-[#F87171]/30 bg-[#F87171]/10 p-5">
                <p className="text-[14px] font-semibold text-[#FCA5A5]">
                  Explanation generation failed
                  {insight.explanationErrorCode ? ` (${insight.explanationErrorCode})` : ''}
                </p>
                <p className="text-[14px] text-[#E2E8F0]">
                  {insight.explanationErrorMessage ||
                    'An error occurred while generating the AI explanation.'}
                </p>
                <Button
                  variant="secondary"
                  size="sm"
                  loading={submitting === 'explanation'}
                  disabled={!insight.aiAvailable}
                  onClick={() => void handleTrigger('explanation')}
                  icon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
                >
                  Retry explanation
                </Button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-dashed border-slate-400/20 bg-[#0D1625] p-6">
                <div>
                  <p className="text-[15px] font-semibold text-[#F8FAFC]">
                    No explanation generated yet
                  </p>
                  <p className="mt-1 text-[14px] text-[#A8B6C9]">
                    Generate a plain-language, context-specific analysis with Gemini.
                  </p>
                </div>
                <Button
                  variant="primary"
                  size="md"
                  loading={submitting === 'explanation'}
                  disabled={!insight.aiAvailable}
                  onClick={() => void handleTrigger('explanation')}
                  icon={<Sparkles className="h-4 w-4" aria-hidden="true" />}
                >
                  Generate explanation
                </Button>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-5">
            {insight.fixStatus === 'COMPLETED' && insight.fixedCode ? (
              <>
                {insight.changes && insight.changes.length > 0 ? (
                  <div className="space-y-4">
                    {insight.changes.map((change, idx) => (
                      <DiffBlock key={idx} before={change.before} after={change.after} />
                    ))}
                  </div>
                ) : (
                  <CodeViewer
                    code={insight.fixedCode}
                    title="Suggested secure code"
                    tone="success"
                  />
                )}

                {insight.fixRationale ? (
                  <div className="rounded-lg border border-slate-400/14 bg-[#0D1625] p-4">
                    <h4 className="text-[13px] font-semibold text-[#A8B6C9]">Why this fix works</h4>
                    <p className="mt-1.5 text-[14px] leading-[1.6] text-[#E2E8F0]">
                      {insight.fixRationale}
                    </p>
                  </div>
                ) : null}

                {insight.additionalNotes ? (
                  <div className="rounded-lg border border-[#FBBF24]/25 bg-[#FBBF24]/8 p-4">
                    <h4 className="text-[13px] font-semibold text-[#FCD34D]">Additional notes</h4>
                    <p className="mt-1.5 text-[14px] leading-[1.6] text-[#E2E8F0]">
                      {insight.additionalNotes}
                    </p>
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-400/14 pt-4 text-[12px] text-[#74849A]">
                  <span>Original project files are never modified automatically.</span>
                  <span>Generated {formatDateTime(insight.fixGeneratedAt)}</span>
                </div>
              </>
            ) : isPending(insight.fixStatus) ? (
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-[#38BDF8]/30 bg-[#38BDF8]/8 p-5 text-[14px] text-[#BAE6FD]">
                <div className="flex items-center gap-3.5">
                  <Loader2
                    className={`h-5 w-5 shrink-0 text-[#38BDF8] ${pollTimedOut ? '' : 'animate-spin'}`}
                    aria-hidden="true"
                  />
                  <div>
                    <p className="font-semibold text-[#F8FAFC]">
                      {insight.fixStatus === 'GENERATING'
                        ? 'Generating suggested fix...'
                        : 'Queued for AI fix suggestion...'}
                    </p>
                    <p className="mt-0.5 text-[13px] text-[#A8B6C9]">
                      {pollTimedOut
                        ? 'Generation is taking longer than expected. Click Check status to refresh.'
                        : 'Fixes are recommendations only and never alter uploaded source archives. Checking automatically.'}
                    </p>
                  </div>
                </div>
                {pollTimedOut ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={handleManualStatusCheck}
                    icon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
                  >
                    Check status
                  </Button>
                ) : null}
              </div>
            ) : insight.fixStatus === 'FAILED' ? (
              <div className="space-y-3 rounded-lg border border-[#F87171]/30 bg-[#F87171]/10 p-5">
                <p className="text-[14px] font-semibold text-[#FCA5A5]">
                  Fix generation failed
                  {insight.fixErrorCode ? ` (${insight.fixErrorCode})` : ''}
                </p>
                <p className="text-[14px] text-[#E2E8F0]">
                  {insight.fixErrorMessage ||
                    'An error occurred while generating the fix suggestion.'}
                </p>
                <Button
                  variant="secondary"
                  size="sm"
                  loading={submitting === 'fix'}
                  disabled={!insight.aiAvailable}
                  onClick={() => void handleTrigger('fix')}
                  icon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
                >
                  Retry fix
                </Button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-dashed border-slate-400/20 bg-[#0D1625] p-6">
                <div>
                  <p className="text-[15px] font-semibold text-[#F8FAFC]">
                    No suggested fix generated yet
                  </p>
                  <p className="mt-1 text-[14px] text-[#A8B6C9]">
                    Generate a minimal before/after remediation patch for human review.
                  </p>
                </div>
                <Button
                  variant="primary"
                  size="md"
                  loading={submitting === 'fix'}
                  disabled={!insight.aiAvailable}
                  onClick={() => void handleTrigger('fix')}
                  icon={<Wrench className="h-4 w-4" aria-hidden="true" />}
                >
                  Generate fix
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
