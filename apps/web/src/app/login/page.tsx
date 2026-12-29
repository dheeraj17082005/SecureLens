'use client';

import { Suspense, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlertCircle, ArrowRight } from 'lucide-react';
import { AuthFormCard } from '@/components/auth/AuthFormCard';
import { useAuth } from '@/components/auth/AuthProvider';
import { Button } from '@/components/ui/Button';

function sanitizeNextPath(raw: string | null): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//')) {
    return '/dashboard';
  }
  if (raw === '/login' || raw === '/signup') {
    return '/dashboard';
  }
  return raw;
}

function LoginFormContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = sanitizeNextPath(searchParams.get('next'));
  const { user, loading, login } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && user) {
      router.replace(nextPath);
    }
  }, [loading, user, nextPath, router]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);

    if (!email.trim() || !password) {
      setError('Please enter both your email address and password.');
      return;
    }

    setSubmitting(true);
    try {
      await login({ email: email.trim(), password });
      router.replace(nextPath);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthFormCard
      title="Sign in to SecureLens"
      subtitle="Access your private projects, scans, findings, and AI remediation workspace."
      footer={
        <>
          Don&apos;t have an account?{' '}
          <Link href="/signup" className="font-medium text-[#A3E635] hover:underline">
            Create one
          </Link>
        </>
      }
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4" noValidate>
        {error ? (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-md border border-[#F87171]/35 bg-[#F87171]/10 px-3.5 py-2.5 text-[13px] text-[#FCA5A5]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        ) : null}

        <div>
          <label htmlFor="login-email" className="block text-[13px] font-medium text-[#E2E8F0]">
            Email address
          </label>
          <input
            id="login-email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@company.com"
            className="mt-1.5 h-11 w-full rounded-md border border-slate-400/20 bg-[#0B1220] px-3.5 text-[14px] text-[#F8FAFC] placeholder:text-[#74849A] focus:border-[#A3E635]/70 focus:outline-none"
          />
        </div>

        <div>
          <label htmlFor="login-password" className="block text-[13px] font-medium text-[#E2E8F0]">
            Password
          </label>
          <input
            id="login-password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Enter your password"
            className="mt-1.5 h-11 w-full rounded-md border border-slate-400/20 bg-[#0B1220] px-3.5 text-[14px] text-[#F8FAFC] placeholder:text-[#74849A] focus:border-[#A3E635]/70 focus:outline-none"
          />
        </div>

        <Button
          type="submit"
          variant="primary"
          size="lg"
          loading={submitting}
          className="mt-2 w-full justify-center"
          icon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
        >
          Sign in
        </Button>
      </form>
    </AuthFormCard>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#0B1220]" />}>
      <LoginFormContent />
    </Suspense>
  );
}
