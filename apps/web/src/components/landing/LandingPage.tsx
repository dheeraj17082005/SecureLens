'use client';

import Link from 'next/link';
import {
  ArrowRight,
  FileArchive,
  Lock,
  ScanSearch,
  ShieldCheck,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { useAuth } from '@/components/auth/AuthProvider';
import { SecureLensLogo } from '@/components/layout/SecureLensLogo';

const CAPABILITIES = [
  {
    icon: FileArchive,
    title: 'Hardened archive ingestion',
    description:
      'Streaming ZIP extraction rejects path traversal, symlinks, encrypted archives, and decompression bombs before scanning begins.',
  },
  {
    icon: ScanSearch,
    title: 'Asynchronous Semgrep analysis',
    description:
      'Background Redis/BullMQ workers execute Semgrep with sanitized environments, strict timeouts, and normalized findings stored per scan.',
  },
  {
    icon: Sparkles,
    title: 'AI triage & fix suggestions',
    description:
      'Secrets are redacted before calling Gemini. Explanations and before/after diffs are validated with Zod, cached, and strictly read-only.',
  },
];

export function LandingPage() {
  const { user, loading } = useAuth();

  return (
    <div className="flex min-h-screen flex-col bg-[#0B1220] text-[#F8FAFC]">
      <header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b border-slate-400/14 bg-[#0B1220]/95 px-6 backdrop-blur-sm sm:px-10">
        <Link href="/" className="focus:outline-none">
          <SecureLensLogo />
        </Link>

        <nav className="flex items-center gap-3">
          {!loading && user ? (
            <Link
              href="/dashboard"
              className="inline-flex h-9 items-center gap-2 rounded-md bg-[#A3E635] px-4 text-[13px] font-semibold text-[#0B1220] transition-colors hover:bg-[#B5EF52]"
            >
              <span>Open dashboard</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          ) : (
            <>
              <Link
                href="/login"
                className="rounded-md px-3.5 py-2 text-[13px] font-medium text-[#A8B6C9] transition-colors hover:text-[#F8FAFC]"
              >
                Sign in
              </Link>
              <Link
                href="/signup"
                className="inline-flex h-9 items-center gap-2 rounded-md bg-[#A3E635] px-4 text-[13px] font-semibold text-[#0B1220] transition-colors hover:bg-[#B5EF52]"
              >
                Get started
              </Link>
            </>
          )}
        </nav>
      </header>

      <main className="mx-auto w-full max-w-[1160px] flex-1 px-6 py-16 sm:px-10 lg:py-24">
        <section className="max-w-3xl">
          <div className="inline-flex items-center gap-2 rounded-full border border-[#A3E635]/25 bg-[#A3E635]/10 px-3 py-1 text-[12px] font-medium text-[#A3E635]">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            Static analysis + AI remediation workspace
          </div>

          <h1 className="mt-6 text-[36px] font-semibold leading-[1.12] tracking-tight text-[#F8FAFC] sm:text-[48px]">
            Find Node.js vulnerabilities and understand how to fix them.
          </h1>

          <p className="mt-5 max-w-2xl text-[16px] leading-[1.7] text-[#A8B6C9] sm:text-[17px]">
            SecureLens pairs hardened ZIP scanning and asynchronous Semgrep analysis with
            secret-redacted Gemini explanations and reviewable before/after remediation diffs —
            isolated per user workspace.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            {!loading && user ? (
              <Link
                href="/dashboard"
                className="inline-flex h-11 items-center gap-2 rounded-md bg-[#A3E635] px-5 text-[14px] font-semibold text-[#0B1220] transition-colors hover:bg-[#B5EF52]"
              >
                <span>Go to dashboard</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            ) : (
              <>
                <Link
                  href="/signup"
                  className="inline-flex h-11 items-center gap-2 rounded-md bg-[#A3E635] px-5 text-[14px] font-semibold text-[#0B1220] transition-colors hover:bg-[#B5EF52]"
                >
                  <span>Create free account</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <Link
                  href="/login"
                  className="inline-flex h-11 items-center gap-2 rounded-md border border-slate-400/20 bg-[#111D2E] px-5 text-[14px] font-medium text-[#F8FAFC] transition-colors hover:bg-[#172438]"
                >
                  Sign in to workspace
                </Link>
              </>
            )}
          </div>
        </section>

        <section className="mt-20 grid gap-5 md:grid-cols-3">
          {CAPABILITIES.map((cap) => {
            const Icon = cap.icon;
            return (
              <div
                key={cap.title}
                className="rounded-xl border border-slate-400/14 bg-[#111D2E] p-6"
              >
                <div className="mb-4 inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-400/18 bg-[#0D1625] text-[#A3E635]">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </div>
                <h2 className="text-[17px] font-semibold text-[#F8FAFC]">{cap.title}</h2>
                <p className="mt-2 text-[14px] leading-[1.65] text-[#A8B6C9]">{cap.description}</p>
              </div>
            );
          })}
        </section>

        <section className="mt-16 rounded-xl border border-slate-400/14 bg-[#0D1625] p-6 sm:p-8">
          <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
            <div className="max-w-2xl">
              <div className="flex items-center gap-2 text-[12px] font-medium text-[#38BDF8]">
                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                Security-first design
              </div>
              <h2 className="mt-2 text-[22px] font-semibold text-[#F8FAFC]">
                Built for strict isolation and human review
              </h2>
              <p className="mt-2 text-[14px] leading-[1.65] text-[#A8B6C9]">
                Every project, scan, finding, and AI insight is scoped to your authenticated user
                account at the PostgreSQL query level. Passwords use Argon2id, sessions use HttpOnly
                server-managed cookies with CSRF protection, and suggested fixes never modify your
                uploaded source code.
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2 rounded-lg border border-slate-400/14 bg-[#111D2E] px-4 py-3 font-mono text-[12px] text-[#A8B6C9]">
              <Wrench className="h-4 w-4 text-[#A3E635]" aria-hidden="true" />
              <span>Semgrep · PostgreSQL · Redis · Gemini</span>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-400/14 px-6 py-6 text-center text-[12px] text-[#74849A] sm:px-10">
        SecureLens — AI-Powered Code Security Scanning Platform
      </footer>
    </div>
  );
}
