import type { SupabaseClient, User } from '@supabase/supabase-js';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';

if (typeof window !== 'undefined') {
  throw new Error(
    'src/lib/auth/admin-guard.ts is server-only and must never be imported into client components.'
  );
}

export type AdminGuardFailureCode =
  | 'not_configured'
  | 'unauthenticated'
  | 'forbidden'
  | 'admin_client_unavailable';

export type AdminGuardResult =
  | {
      ok: true;
      user: User;
      email: string;
      adminClient: SupabaseClient;
    }
  | {
      ok: false;
      status: 401 | 403 | 503;
      code: AdminGuardFailureCode;
      message: string;
    };

/**
 * Parses the comma-separated ADMIN_EMAILS environment variable into normalized lowercase addresses.
 */
export function parseAdminEmails(): string[] {
  const raw = process.env.ADMIN_EMAILS ?? '';
  return raw
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.length > 0 && entry.includes('@'));
}

/**
 * Returns true if and only if ADMIN_EMAILS is non-empty and contains the provided email (case-insensitive).
 * Fails closed when ADMIN_EMAILS is unset or empty.
 */
export function isUserAdmin(email: string | null | undefined): boolean {
  if (!email) {
    return false;
  }
  const allowedAdmins = parseAdminEmails();
  if (allowedAdmins.length === 0) {
    return false;
  }
  return allowedAdmins.includes(email.trim().toLowerCase());
}

/**
 * Verifies the current SSR / Route Handler request belongs to an authenticated founder listed in ADMIN_EMAILS
 * and returns a privileged service-role Supabase client for control-room mutations.
 */
export async function requireAdminContext(): Promise<AdminGuardResult> {
  if (!isSupabaseConfigured()) {
    return {
      ok: false,
      status: 503,
      code: 'not_configured',
      message: 'Supabase authentication is not configured in this environment.',
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user || !user.email) {
    return {
      ok: false,
      status: 401,
      code: 'unauthenticated',
      message: 'Sign in with your founder Google account to enter the Control Room.',
    };
  }

  if (!isUserAdmin(user.email)) {
    return {
      ok: false,
      status: 403,
      code: 'forbidden',
      message: 'This account is not authorized in ADMIN_EMAILS.',
    };
  }

  const adminClient = createAdminClient();
  if (!adminClient) {
    return {
      ok: false,
      status: 503,
      code: 'admin_client_unavailable',
      message:
        'SUPABASE_SERVICE_ROLE_KEY is missing or invalid; service-role mutations cannot run.',
    };
  }

  return {
    ok: true,
    user,
    email: user.email,
    adminClient,
  };
}

/**
 * Resolves the canonical public origin for generating shareable creator claim links and metadata.
 */
const ALLOWED_CANONICAL_HOST_RE =
  /^(?:localhost|127\.0\.0\.1)(?::\d{1,5})?$|^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.vercel\.app$|^fableforge\.(?:tv|app)$/i;

export function resolveCanonicalOrigin(requestHeaders?: Headers): string {
  const configuredSiteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (configuredSiteUrl) {
    try {
      const parsed = new URL(configuredSiteUrl);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.origin;
      }
    } catch (err) {
      console.warn('[admin-guard] malformed NEXT_PUBLIC_SITE_URL, falling back:', err);
    }
  }

  const hostHeader =
    requestHeaders?.get('x-forwarded-host')?.split(',')[0]?.trim() ||
    requestHeaders?.get('host')?.split(',')[0]?.trim() ||
    '';

  const isLocalHost =
    /^(?:localhost|127\.0\.0\.1)(?::\d{1,5})?$/i.test(hostHeader);

  if (process.env.NODE_ENV === 'development' && isLocalHost) {
    return `http://${hostHeader}`;
  }

  const vercelUrl = process.env.VERCEL_URL?.trim();
  if (vercelUrl) {
    const cleanVercelHost = vercelUrl.replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
    if (ALLOWED_CANONICAL_HOST_RE.test(cleanVercelHost)) {
      return `https://${cleanVercelHost}`;
    }
  }

  if (hostHeader && ALLOWED_CANONICAL_HOST_RE.test(hostHeader)) {
    return isLocalHost ? `http://${hostHeader}` : `https://${hostHeader}`;
  }

  return 'http://localhost:3000';
}
