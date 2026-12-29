'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { Lock } from 'lucide-react';
import { SecureLensLogo } from '@/components/layout/SecureLensLogo';

export function AuthFormCard({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
  footer: ReactNode;
}) {
  return (
    <div className="flex min-h-screen flex-col bg-[#0B1220] text-[#F8FAFC]">
      <header className="flex h-16 items-center justify-between border-b border-slate-400/14 px-6 sm:px-10">
        <Link href="/" className="focus:outline-none">
          <SecureLensLogo />
        </Link>
        <div className="flex items-center gap-3 text-[13px]">
          <Link
            href="/login"
            className="rounded-md px-3 py-1.5 text-[#A8B6C9] transition-colors hover:text-[#F8FAFC]"
          >
            Sign in
          </Link>
          <Link
            href="/signup"
            className="rounded-md border border-slate-400/20 bg-[#111D2E] px-3 py-1.5 font-medium text-[#F8FAFC] transition-colors hover:bg-[#172438]"
          >
            Create account
          </Link>
        </div>
      </header>

      <main className="flex flex-1 items-center justify-center px-5 py-12">
        <div className="w-full max-w-[420px]">
          <div className="rounded-xl border border-slate-400/18 bg-[#111D2E] p-7 sm:p-8">
            <div className="mb-6">
              <div className="mb-4 inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#A3E635]/25 bg-[#A3E635]/10 text-[#A3E635]">
                <Lock className="h-5 w-5" aria-hidden="true" />
              </div>
              <h1 className="text-[26px] font-semibold tracking-tight text-[#F8FAFC]">{title}</h1>
              <p className="mt-1.5 text-[14px] leading-relaxed text-[#A8B6C9]">{subtitle}</p>
            </div>
            {children}
          </div>
          <div className="mt-5 text-center text-[13px] text-[#A8B6C9]">{footer}</div>
        </div>
      </main>
    </div>
  );
}
