'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertCircle, ArrowRight } from 'lucide-react';
import { AuthFormCard } from '@/components/auth/AuthFormCard';
import { useAuth } from '@/components/auth/AuthProvider';
import { Button } from '@/components/ui/Button';

export default function SignupPage() {
  const router = useRouter();
  const { user, loading, register } = useAuth();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && user) {
      router.replace('/dashboard');
    }
  }, [loading, user, router]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);

    const trimmedName = name.trim();
    const trimmedEmail = email.trim();

    if (!trimmedName) {
      setError('Please enter your name.');
      return;
    }
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setError('Please enter a valid email address.');
      return;
    }
    if (password.trim().length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }

    setSubmitting(true);
    try {
      await register({ name: trimmedName, email: trimmedEmail, password });
      router.replace('/dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create account. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthFormCard
      title="Create your account"
      subtitle="Start scanning Node.js projects in your own isolated SecureLens workspace."
      footer={
        <>
          Already have an account?{' '}
          <Link href="/login" className="font-medium text-[#A3E635] hover:underline">
            Sign in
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
          <label htmlFor="signup-name" className="block text-[13px] font-medium text-[#E2E8F0]">
            Full name
          </label>
          <input
            id="signup-name"
            type="text"
            autoComplete="name"
            required
            maxLength={120}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Alex Rivera"
            className="mt-1.5 h-11 w-full rounded-md border border-slate-400/20 bg-[#0B1220] px-3.5 text-[14px] text-[#F8FAFC] placeholder:text-[#74849A] focus:border-[#A3E635]/70 focus:outline-none"
          />
        </div>

        <div>
          <label htmlFor="signup-email" className="block text-[13px] font-medium text-[#E2E8F0]">
            Email address
          </label>
          <input
            id="signup-email"
            type="email"
            autoComplete="email"
            required
            maxLength={254}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@company.com"
            className="mt-1.5 h-11 w-full rounded-md border border-slate-400/20 bg-[#0B1220] px-3.5 text-[14px] text-[#F8FAFC] placeholder:text-[#74849A] focus:border-[#A3E635]/70 focus:outline-none"
          />
        </div>

        <div>
          <label htmlFor="signup-password" className="block text-[13px] font-medium text-[#E2E8F0]">
            Password
          </label>
          <input
            id="signup-password"
            type="password"
            autoComplete="new-password"
            required
            minLength={8}
            maxLength={128}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="At least 8 characters"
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
          Create account
        </Button>
      </form>
    </AuthFormCard>
  );
}
