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
      <div className="mx-auto max-w-md rounded-2xl border border-[#1E2433] bg-[#12151E] p-6 sm:p-8 shadow-2xl space-y-6">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#10B981]/15 border border-[#10B981]/40 text-[#10B981]">
            <CheckCircle2 className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#10B981]">
              Signed In
            </p>
            <p className="truncate text-sm font-medium text-[#F8FAFC]">{currentUserEmail}</p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3">
          <Link
            href={nextPath}
            className="flex min-h-11 items-center justify-between rounded-xl bg-[#F59E0B] px-4 py-3 text-sm font-semibold text-[#090A0F] hover:bg-[#F59E0B]/90 transition"
          >
            <span>Continue to {nextPath === '/' ? 'Discovery Feed' : nextPath}</span>
            <ArrowRight className="h-4 w-4" />
          </Link>

          <Link
            href="/studio"
            className="flex min-h-11 items-center justify-between rounded-xl border border-[#1E2433] bg-[#161B26] px-4 py-3 text-sm font-medium text-[#F8FAFC] hover:border-[#F59E0B]/50 transition"
          >
            <span className="inline-flex items-center gap-2">
              <Clapperboard className="h-4 w-4 text-[#F59E0B]" />
              Creator Studio {creatorHandle ? `(@${creatorHandle})` : ''}
            </span>
            <ArrowRight className="h-4 w-4 text-[#94A3B8]" />
          </Link>

          <Link
            href="/library"
            className="flex min-h-11 items-center justify-between rounded-xl border border-[#1E2433] bg-[#161B26] px-4 py-3 text-sm font-medium text-[#F8FAFC] hover:border-[#F59E0B]/50 transition"
          >
            <span className="inline-flex items-center gap-2">
              <Bookmark className="h-4 w-4 text-[#F59E0B]" />
              My Saved Library
            </span>
            <ArrowRight className="h-4 w-4 text-[#94A3B8]" />
          </Link>
        </div>

        <button
          type="button"
          onClick={handleSignOut}
          disabled={loading}
          className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-[#1E2433] bg-[#090A0F] px-4 py-2.5 text-sm font-medium text-[#94A3B8] hover:text-[#F8FAFC] hover:border-red-500/40 transition disabled:opacity-50"
        >
          <LogOut className="h-4 w-4" />
          {loading ? 'Signing Out...' : 'Sign Out'}
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md rounded-2xl border border-[#1E2433] bg-[#12151E] p-6 sm:p-8 shadow-2xl space-y-6">
      <div className="space-y-2">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F59E0B]/15 border border-[#F59E0B]/30 px-3 py-1 text-xs font-semibold text-[#F59E0B]">
          <Sparkles className="h-3.5 w-3.5" />
          FableForge Passport
        </span>
        <h1 className="text-2xl font-bold tracking-tight text-[#F8FAFC]">
          {mode === 'signin'
            ? 'Welcome back to the theater'
            : mode === 'signup'
              ? 'Create your FableForge account'
              : 'Passwordless Magic Link'}
        </h1>
        <p className="text-xs sm:text-sm text-[#94A3B8]">
          Save series to your vault, rate shows 1–10 stars, follow auteurs, and publish your own
          playlists in Creator Studio.
        </p>
      </div>

      <div
        role="tablist"
        aria-label="Authentication Mode"
        className="grid grid-cols-3 rounded-xl border border-[#1E2433] bg-[#090A0F] p-1"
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
              className={`min-h-11 rounded-lg px-2 text-xs font-semibold transition ${
                active
                  ? 'bg-[#161B26] text-[#F59E0B] border border-[#1E2433]'
                  : 'text-[#94A3B8] hover:text-[#F8FAFC]'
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
          className="flex items-start gap-2.5 rounded-xl border border-red-500/40 bg-red-500/10 p-3.5 text-xs text-red-200"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-red-400 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-xl border border-[#10B981]/40 bg-[#10B981]/10 p-3.5 text-xs text-[#10B981]"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{successMsg}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <label htmlFor="auth-email" className="block text-xs font-medium text-[#94A3B8]">
            Email Address
          </label>
          <div className="relative">
            <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
            <input
              id="auth-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="auteur@studio.io"
              className="min-h-11 w-full rounded-xl border border-[#1E2433] bg-[#090A0F] pl-10 pr-4 py-2.5 text-sm text-[#F8FAFC] placeholder:text-[#94A3B8]/50 focus:border-[#F59E0B] focus:outline-none"
            />
          </div>
        </div>

        {mode !== 'magic' && (
          <div className="space-y-1.5">
            <label htmlFor="auth-password" className="block text-xs font-medium text-[#94A3B8]">
              Password
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
              <input
                id="auth-password"
                type="password"
                required
                minLength={6}
                autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 6 characters"
                className="min-h-11 w-full rounded-xl border border-[#1E2433] bg-[#090A0F] pl-10 pr-4 py-2.5 text-sm text-[#F8FAFC] placeholder:text-[#94A3B8]/50 focus:border-[#F59E0B] focus:outline-none"
              />
            </div>
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#F59E0B] px-5 py-3 text-sm font-bold text-[#090A0F] hover:bg-[#F59E0B]/90 transition disabled:opacity-50"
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
