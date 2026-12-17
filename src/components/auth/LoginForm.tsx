'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Sparkles,
  Mail,
  Lock,
  ArrowRight,
  CheckCircle2,
  AlertCircle,
  LogOut,
  Clapperboard,
  Bookmark,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';

type AuthMode = 'signin' | 'signup' | 'magic';

interface LoginFormProps {
  nextPath: string;
  initialError?: string;
  currentUserEmail: string | null;
  creatorHandle: string | null;
}

const ERROR_COPY: Record<string, string> = {
  callback_failed: 'Your sign-in link expired or was already used. Please request a new one.',
  missing_auth_code: 'Authentication code missing. Please try signing in again.',
  supabase_not_configured: 'Supabase environment variables are not configured.',
};

export function LoginForm({
  nextPath,
  initialError,
  currentUserEmail,
  creatorHandle,
}: LoginFormProps) {
  const router = useRouter();
  const [mode, setMode] = useState<AuthMode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(
    initialError ? (ERROR_COPY[initialError] ?? 'Authentication failed. Please try again.') : null
  );
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleSignOut = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.signOut();
      if (error) {
        setErrorMsg(error.message);
      } else {
        router.refresh();
      }
    } catch (err) {
      console.error('[LoginForm] signOut error:', err);
      setErrorMsg('Unable to sign out cleanly. Please refresh and try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setErrorMsg('Please enter your email address.');
      return;
    }

    if (mode !== 'magic' && password.length < 6) {
      setErrorMsg('Password must be at least 6 characters.');
      return;
    }

    setLoading(true);
    try {
      const supabase = createClient();

      if (mode === 'signin') {
        const { error } = await supabase.auth.signInWithPassword({
          email: trimmedEmail,
          password,
        });
        if (error) {
          setErrorMsg(error.message);
          return;
        }
        router.push(nextPath);
        router.refresh();
        return;
      }

      if (mode === 'signup') {
        const redirectTo = `${window.location.origin}/auth/callback?next=${encodeURIComponent(nextPath)}`;
        const { data, error } = await supabase.auth.signUp({
          email: trimmedEmail,
          password,
          options: {
            emailRedirectTo: redirectTo,
          },
        });
        if (error) {
          setErrorMsg(error.message);
          return;
        }

        if (data.session) {
          router.push(nextPath);
          router.refresh();
          return;
        }

        setSuccessMsg(
          'Account created! Check your inbox for a confirmation link, or sign in directly if email confirmation is disabled.'
        );
        return;
      }

      // Magic link flow
      const redirectTo = `${window.location.origin}/auth/callback?next=${encodeURIComponent(nextPath)}`;
      const { error } = await supabase.auth.signInWithOtp({
        email: trimmedEmail,
        options: {
          emailRedirectTo: redirectTo,
        },
      });
      if (error) {
        setErrorMsg(error.message);
        return;
      }
      setSuccessMsg(`Magic link sent to ${trimmedEmail}. Open it on this device to continue.`);
    } catch (err) {
      console.error('[LoginForm] auth error:', err);
      setErrorMsg('Unexpected authentication error. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  if (currentUserEmail) {
    return (
      <div className="mx-auto max-w-md rounded-2xl border border-[#E2DFD7] bg-white p-6 sm:p-8 shadow-[0_8px_30px_rgba(25,24,23,0.08)] space-y-6">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]">
            <CheckCircle2 className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#3B6E5C]">
              Signed In
            </p>
            <p className="truncate font-serif text-lg font-medium text-[#191817]">
              {currentUserEmail}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2.5">
          <Link
            href={nextPath}
            className="flex min-h-[44px] items-center justify-between rounded-full bg-[#191817] px-5 py-2.5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
          >
            <span>Continue to {nextPath === '/' ? 'Discovery Feed' : nextPath}</span>
            <ArrowRight className="h-4 w-4" />
          </Link>

          <Link
            href="/studio"
            className="flex min-h-[44px] items-center justify-between rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-5 py-2.5 text-xs font-medium text-[#191817] hover:bg-[#ECE9E1] transition-colors"
          >
            <span className="inline-flex items-center gap-2">
              <Clapperboard className="h-4 w-4 text-[#191817]" />
              Creator Studio {creatorHandle ? `(@${creatorHandle})` : ''}
            </span>
            <ArrowRight className="h-4 w-4 text-[#6E6A63]" />
          </Link>

          <Link
            href="/library"
            className="flex min-h-[44px] items-center justify-between rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-5 py-2.5 text-xs font-medium text-[#191817] hover:bg-[#ECE9E1] transition-colors"
          >
            <span className="inline-flex items-center gap-2">
              <Bookmark className="h-4 w-4 text-[#191817]" />
              Personal Vault
            </span>
            <ArrowRight className="h-4 w-4 text-[#6E6A63]" />
          </Link>
        </div>

        <button
          type="button"
          onClick={handleSignOut}
          disabled={loading}
          className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full border border-[#E2DFD7] bg-white px-4 py-2 text-xs font-medium text-[#C84B31] hover:bg-[#C84B31]/8 transition-colors disabled:opacity-50"
        >
          <LogOut className="h-4 w-4" />
          {loading ? 'Signing Out...' : 'Sign Out'}
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md rounded-2xl border border-[#E2DFD7] bg-white p-6 sm:p-8 shadow-[0_8px_30px_rgba(25,24,23,0.08)] space-y-6">
      <div className="space-y-2.5">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#ECE9E1] px-3 py-1 text-xs font-semibold text-[#191817]">
          <Sparkles className="h-3.5 w-3.5 text-[#C84B31]" />
          FableForge Passport
        </span>
        <h1 className="font-serif text-2xl sm:text-3xl font-medium tracking-[-0.02em] text-[#191817]">
          {mode === 'signin'
            ? 'Welcome back to the theater'
            : mode === 'signup'
              ? 'Create your FableForge account'
              : 'Passwordless Magic Link'}
        </h1>
        <p className="text-xs sm:text-sm text-[#6E6A63]">
          Save series and prompt stacks to your Vault, rate shows 1–10 stars, follow auteurs, and
          publish in Creator Studio.
        </p>
      </div>

      <div
        role="tablist"
        aria-label="Authentication Mode"
        className="grid grid-cols-3 rounded-full bg-[#ECE9E1] p-1"
      >
        {(
          [
            { key: 'signin', label: 'Sign In' },
            { key: 'signup', label: 'Sign Up' },
            { key: 'magic', label: 'Magic Link' },
          ] as const
        ).map((tab) => {
          const active = mode === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setMode(tab.key);
                setErrorMsg(null);
                setSuccessMsg(null);
              }}
              className={`min-h-[44px] rounded-full px-2 text-xs font-semibold transition-colors ${
                active
                  ? 'bg-white text-[#191817] shadow-sm'
                  : 'text-[#6E6A63] hover:text-[#191817]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-[#C84B31]/30 bg-[#C84B31]/8 p-3.5 text-xs text-[#C84B31]"
        >
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-xl border border-[#3B6E5C]/30 bg-[#E6EFEA] p-3.5 text-xs text-[#3B6E5C]"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{successMsg}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <label htmlFor="auth-email" className="block text-xs font-medium text-[#6E6A63]">
            Email Address
          </label>
          <div className="relative">
            <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6E6A63]" />
            <input
              id="auth-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="auteur@studio.io"
              className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#ECE9E1]/70 pl-10 pr-4 py-2.5 text-sm text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:bg-white focus:outline-none"
            />
          </div>
        </div>

        {mode !== 'magic' && (
          <div className="space-y-1.5">
            <label htmlFor="auth-password" className="block text-xs font-medium text-[#6E6A63]">
              Password
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6E6A63]" />
              <input
                id="auth-password"
                type="password"
                required
                minLength={6}
                autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 6 characters"
                className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#ECE9E1]/70 pl-10 pr-4 py-2.5 text-sm text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:bg-white focus:outline-none"
              />
            </div>
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full bg-[#191817] px-5 py-3 text-sm font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity disabled:opacity-50"
        >
          {loading
            ? 'Authenticating...'
            : mode === 'signin'
              ? 'Sign In'
              : mode === 'signup'
                ? 'Create Account'
                : 'Send Magic Link'}
          <ArrowRight className="h-4 w-4" />
        </button>
      </form>
    </div>
  );
}
