'use client';

import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { cn } from '@/lib/utils';

const JS_KEYWORDS = new Set([
  'const',
  'let',
  'var',
  'function',
  'return',
  'async',
  'await',
  'try',
  'catch',
  'finally',
  'if',
  'else',
  'for',
  'while',
  'import',
  'export',
  'from',
  'new',
  'throw',
  'class',
  'extends',
  'default',
  'true',
  'false',
  'null',
  'undefined',
  'require',
  'module',
]);

function highlightLine(line: string) {
  const commentIndex = line.indexOf('//');
  const codePart = commentIndex >= 0 ? line.slice(0, commentIndex) : line;
  const commentPart = commentIndex >= 0 ? line.slice(commentIndex) : null;

  const tokens = codePart.split(/("[^"]*"|'[^']*'|`[^`]*`|\b[A-Za-z_][A-Za-z0-9_]*\b)/g);

  return (
    <>
      {tokens.map((token, idx) => {
        if (!token) return null;
        if (
          (token.startsWith('"') && token.endsWith('"')) ||
          (token.startsWith("'") && token.endsWith("'")) ||
          (token.startsWith('`') && token.endsWith('`'))
        ) {
          return (
            <span key={idx} className="text-[#A3E635]">
              {token}
            </span>
          );
        }
        if (JS_KEYWORDS.has(token)) {
          return (
            <span key={idx} className="text-[#7DD3FC]">
              {token}
            </span>
          );
        }
        return <span key={idx}>{token}</span>;
      })}
      {commentPart ? <span className="text-[#74849A]">{commentPart}</span> : null}
    </>
  );
}

export function CodeViewer({
  code,
  title,
  startLine = 1,
  highlightRange,
  tone = 'neutral',
  className,
}: {
  code: string;
  title?: string;
  startLine?: number;
  highlightRange?: { start: number; end: number };
  tone?: 'neutral' | 'danger' | 'success';
  className?: string;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be blocked in restricted browser contexts.
    }
  };

  const lines = code.split(/\r?\n/);

  return (
    <div
      className={cn(
        'overflow-hidden rounded-lg border bg-[#0B1220]',
        tone === 'danger'
          ? 'border-[#F87171]/35'
          : tone === 'success'
            ? 'border-[#4ADE80]/35'
            : 'border-slate-400/18',
        className,
      )}
    >
      <div
        className={cn(
          'flex items-center justify-between gap-2 border-b px-4 py-2.5',
          tone === 'danger'
            ? 'border-[#F87171]/25 bg-[#F87171]/10'
            : tone === 'success'
              ? 'border-[#4ADE80]/25 bg-[#4ADE80]/10'
              : 'border-slate-400/14 bg-[#0D1625]',
        )}
      >
        <span className="truncate font-mono text-[12px] font-medium text-[#E2E8F0]">
          {title ?? 'Code snippet'}
        </span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          aria-label="Copy code snippet"
          title="Copy code"
          className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[12px] font-medium text-[#A8B6C9] hover:bg-[#172438] hover:text-[#F8FAFC] transition-colors cursor-pointer"
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-[#4ADE80]" aria-hidden="true" />
              Copied
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              Copy
            </>
          )}
        </button>
      </div>
      <div className="overflow-x-auto py-3 font-mono text-[13px] leading-[1.65] text-[#F8FAFC]">
        {lines.map((line, idx) => {
          const lineNo = startLine + idx;
          const isHighlighted =
            highlightRange && lineNo >= highlightRange.start && lineNo <= highlightRange.end;
          return (
            <div
              key={idx}
              className={cn(
                'flex min-w-max gap-5 px-4',
                isHighlighted && tone === 'danger' && 'bg-[#F87171]/15',
                isHighlighted && tone === 'success' && 'bg-[#4ADE80]/12',
                isHighlighted && tone === 'neutral' && 'bg-[#172438]',
              )}
            >
              <span className="w-8 shrink-0 select-none text-right tabular-nums text-[#74849A]">
                {lineNo}
              </span>
              <span className="whitespace-pre">{highlightLine(line)}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function DiffBlock({ before, after }: { before: string; after: string }) {
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <CodeViewer code={before} title="Original (vulnerable)" tone="danger" />
      <CodeViewer code={after} title="Suggested fix" tone="success" />
    </div>
  );
}
