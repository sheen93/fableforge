'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Sparkles,
  Mail,
  Lock,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  AlertCircle,
  LogOut,
  Clapperboard,
  Bookmark,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { FableForgeBrand } from '@/components/shared/FableForgeBrand';

type AuthMode = 'signin' | 'signup' | 'magic';

interface LoginFormProps {
  nextPath: string;
  initialError?: string;
  currentUserEmail: string | null;
  creatorHandle: string | null;
}

const ERROR_COPY: Record<string, string> = {
  auth_callback_failed: 'Google or email authentication could not be completed. Please try again.',
  callback_failed: 'Your sign-in link expired or was already used. Please request a new one.',
  missing_auth_code: 'Authentication code missing. Please try signing in again.',
  supabase_not_configured: 'Supabase environment variables are not configured.',
};

function getContinueLabel(path: string): string {
  if (path === '/') return 'Continue to Feed';
  if (path === '/library') return 'Continue to Vault';
  if (path === '/forge') return 'Continue to Forge';
  if (path === '/maker') return 'Continue to Maker Hub';
  if (path === '/roster') return 'Continue to The Althing';
  return 'Continue';
}

function GoogleGLogo() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-[18px] w-[18px] shrink-0"
      aria-hidden="true"
    >
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.3 0 6.08-1.09 8.105-2.96l-3.88-3.05c-1.09.73-2.49 1.16-4.225 1.16-3.24 0-5.99-2.19-6.97-5.14H1.02v3.14C3.04 21.15 7.21 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.03 14.01c-.25-.73-.39-1.51-.39-2.31s.14-1.58.39-2.31V6.25H1.02C.37 7.55 0 9.01 0 11.7s.37 4.15 1.02 5.45l4.01-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.8 0 3.41.62 4.68 1.84l3.51-3.51C18.075 1.19 15.295 0 12 0 7.21 0 3.04 2.85 1.02 6.85l4.01 3.14c.98-2.95 3.73-5.24 6.97-5.24Z"
      />
    </svg>
  );
}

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
  const [oauthLoading, setOauthLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(
    initialError ? (ERROR_COPY[initialError] ?? 'Authentication failed. Please try again.') : null
  );
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const isBusy = loading || oauthLoading;

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setOauthLoading(true);
    try {
      const supabase = createClient();
      const targetNext = nextPath || '/';
      const nextQuery = encodeURIComponent(targetNext);
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: `${window.location.origin}/auth/callback?next=${nextQuery}`,
        },
      });
      if (error) {
        setErrorMsg(error.message);
        setOauthLoading(false);
      }
    } catch (err) {
      console.error('[LoginForm] Google OAuth error:', err);
      setErrorMsg('Unable to start Google sign-in. Please try again.');
      setOauthLoading(false);
    }
  };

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
        <FableForgeBrand variant="stacked" tone="dark" size="lg" />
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
            <span>{getContinueLabel(nextPath)}</span>
            <ArrowRight className="h-4 w-4" />
          </Link>

          <Link
            href="/forge"
            className="flex min-h-[44px] items-center justify-between rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-5 py-2.5 text-xs font-medium text-[#191817] hover:bg-[#ECE9E1] transition-colors"
          >
            <span className="inline-flex items-center gap-2">
              <Clapperboard className="h-4 w-4 text-[#191817]" />
              Open Forge {creatorHandle ? `(@${creatorHandle})` : ''}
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
          className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full border border-[#E2DFD7] bg-white px-4 py-2 text-xs font-medium text-[#A63A22] hover:bg-[#C84B31]/8 transition-colors disabled:opacity-50"
        >
          <LogOut className="h-4 w-4" />
          {loading ? 'Signing Out...' : 'Sign Out'}
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md rounded-2xl border border-[#E2DFD7] bg-white p-3.5 sm:p-8 shadow-[0_8px_30px_rgba(25,24,23,0.08)] space-y-2.5 sm:space-y-6">
      <div className="flex items-center gap-2 sm:hidden">
        <Link
          href="/"
          aria-label="Back to Discovery Stream"
          className="-ml-2 inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full text-[#191817] hover:bg-[#ECE9E1] transition-colors"
        >
          <ArrowLeft className="h-5 w-5" aria-hidden="true" />
        </Link>
        <FableForgeBrand variant="mark" tone="dark" size="sm" />
        <h1 className="min-w-0 truncate font-serif text-lg font-medium leading-tight tracking-[-0.02em] text-[#191817]">
          {mode === 'signin'
            ? 'Welcome back'
            : mode === 'signup'
              ? 'Create account'
              : 'Magic Link'}
        </h1>
      </div>

      <div className="hidden sm:block">
        <FableForgeBrand variant="stacked" tone="dark" size="lg" />
      </div>
      <div className="hidden sm:block space-y-2.5">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#ECE9E1] px-3 py-1 text-xs font-semibold text-[#191817]">
          <Sparkles className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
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
          publish in Forge.
        </p>
      </div>

      <div
        role="tablist"
        aria-label="Authentication Mode"
        className="grid grid-cols-3 rounded-full bg-[#ECE9E1] p-0.5 sm:p-1"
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
                  : 'text-[#57534E] hover:text-[#191817]'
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
          className="flex items-start gap-2.5 rounded-xl border border-[#C84B31]/30 bg-[#C84B31]/8 p-3.5 text-xs text-[#A63A22]"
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

      <div className="flex flex-col gap-2.5 sm:gap-4">
        <div className="order-2 sm:order-1 flex flex-col gap-2 sm:gap-4">
          <button
            type="button"
            onClick={handleGoogleSignIn}
            disabled={isBusy}
            className="order-2 sm:order-1 flex min-h-[44px] sm:min-h-[48px] w-full items-center justify-center gap-3 rounded-full border border-[#DCD9D0] bg-white px-5 py-2 sm:py-2.5 text-sm font-semibold text-[#191817] shadow-[0_1px_4px_rgba(25,24,23,0.05)] hover:bg-[#F6F4EF] transition-colors disabled:opacity-50"
          >
            <GoogleGLogo />
            <span>{oauthLoading ? 'Connecting to Google...' : 'Continue with Google'}</span>
          </button>

          <div className="order-1 sm:order-2 relative flex items-center py-0 sm:py-0.5">
            <div className="grow border-t border-[#E2DFD7]" />
            <span className="shrink-0 px-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
              <span className="sm:hidden">or</span>
              <span className="hidden sm:inline">or continue with email</span>
            </span>
            <div className="grow border-t border-[#E2DFD7]" />
          </div>
        </div>

        <form onSubmit={handleSubmit} className="order-1 sm:order-2 space-y-3 sm:space-y-4">
        <div className="space-y-1 sm:space-y-1.5">
          <label htmlFor="auth-email" className="block text-xs font-medium text-[#6E6A63]">
            Email Address
          </label>
          <div className="relative">
            <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#57534E]" />
            <input
              id="auth-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              onFocus={(e) => e.currentTarget.scrollIntoView({ block: 'nearest' })}
              placeholder="auteur@studio.io"
              className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#ECE9E1]/70 pl-10 pr-4 py-2.5 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
            />
          </div>
        </div>

        {mode !== 'magic' && (
          <div className="space-y-1 sm:space-y-1.5">
            <label htmlFor="auth-password" className="block text-xs font-medium text-[#6E6A63]">
              Password
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#57534E]" />
              <input
                id="auth-password"
                type="password"
                required
                minLength={6}
                autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onFocus={(e) => e.currentTarget.scrollIntoView({ block: 'nearest' })}
                placeholder="At least 6 characters"
                className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#ECE9E1]/70 pl-10 pr-4 py-2.5 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
              />
            </div>
            {mode === 'signin' && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setMode('magic');
                    setErrorMsg(null);
                    setSuccessMsg(null);
                  }}
                  className="inline-flex min-h-[44px] items-center text-xs font-medium text-[#6E6A63] hover:text-[#A63A22] transition-colors"
                >
                  Forgot password? Use Magic Link →
                </button>
              </div>
            )}
          </div>
        )}

        <button
          type="submit"
          disabled={isBusy}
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

      <div className="flex flex-wrap items-center justify-center gap-2 border-t border-[#E2DFD7] pt-3 text-center text-[11px] leading-relaxed text-[#6E6A63]">
        <span>By continuing, you agree to FableForge&apos;s</span>
        <Link
          href="/terms"
          className="inline-flex min-h-[44px] items-center px-2 font-medium text-[#191817] underline underline-offset-2"
        >
          Terms of Service
        </Link>
        <span>and</span>
        <Link
          href="/privacy"
          className="inline-flex min-h-[44px] items-center px-2 font-medium text-[#191817] underline underline-offset-2"
        >
          Privacy Policy
        </Link>
      </div>
    </div>
  );
}
