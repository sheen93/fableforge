import { NextRequest, NextResponse } from 'next/server';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';

function getSafeRelativeNext(rawNext: string | null): string {
  if (!rawNext) return '/studio';
  const trimmed = rawNext.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) {
    return '/studio';
  }
  return trimmed;
}

function resolveRedirectOrigin(request: NextRequest): string {
  const forwardedHost = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
  const isLocalEnv = process.env.NODE_ENV === 'development';
  if (!isLocalEnv && forwardedHost && /^[a-zA-Z0-9.-]+(:\d+)?$/.test(forwardedHost)) {
    return `https://${forwardedHost}`;
  }
  return request.nextUrl.origin;
}

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const code = searchParams.get('code');
  const safeNext = getSafeRelativeNext(searchParams.get('next'));
  const redirectOrigin = resolveRedirectOrigin(request);

  if (!isSupabaseConfigured()) {
    return NextResponse.redirect(`${redirectOrigin}/login?error=supabase_not_configured`);
  }

  if (!code) {
    return NextResponse.redirect(`${redirectOrigin}/login?error=auth_callback_failed`);
  }

  try {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);

    if (error) {
      console.error('[auth/callback] code exchange failed:', error.message);
      return NextResponse.redirect(`${redirectOrigin}/login?error=auth_callback_failed`);
    }

    return NextResponse.redirect(`${redirectOrigin}${safeNext}`);
  } catch (err) {
    console.error('[auth/callback] unexpected error:', err);
    return NextResponse.redirect(`${redirectOrigin}/login?error=auth_callback_failed`);
  }
}
