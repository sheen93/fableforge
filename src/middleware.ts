import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

const OPS_SUBDOMAIN_DESKS = [
  '/guild',
  '/althing',
  '/safety',
  '/system',
  '/team',
  '/concierge',
  '/odin-foundry',
] as const;

function resolveOpsSubdomainRewritePath(reqPath: string): string | null {
  if (
    reqPath === '/api' ||
    reqPath.startsWith('/api/') ||
    reqPath.startsWith('/_next/') ||
    reqPath === '/login' ||
    reqPath.startsWith('/auth/') ||
    reqPath === '/privacy' ||
    reqPath === '/terms' ||
    reqPath === '/curator' ||
    reqPath.startsWith('/curator/')
  ) {
    return null;
  }

  if (reqPath === '/') {
    return '/curator';
  }

  for (const deskPrefix of OPS_SUBDOMAIN_DESKS) {
    if (reqPath === deskPrefix || reqPath.startsWith(`${deskPrefix}/`)) {
      return `/curator${reqPath}`;
    }
  }

  return null;
}

function applyPrivateOdinApiHeaders(
  response: NextResponse,
  isPrivateOdinApi: boolean
): NextResponse {
  if (isPrivateOdinApi) {
    response.headers.set('Cache-Control', 'private, no-store');
    response.headers.set('X-Robots-Tag', 'noindex, nofollow');
  }
  return response;
}

export async function middleware(request: NextRequest) {
  const reqPath = request.nextUrl.pathname;
  const isPrivateOdinApi =
    reqPath === '/api/forge/odin' ||
    reqPath.startsWith('/api/forge/odin/') ||
    reqPath === '/api/forge/odin/chat' ||
    reqPath.startsWith('/api/forge/odin/chat/') ||
    reqPath === '/api/forge/odin/memory' ||
    reqPath.startsWith('/api/forge/odin/memory/') ||
    reqPath === '/api/forge/r2-vault' ||
    reqPath.startsWith('/api/forge/r2-vault/') ||
    reqPath === '/api/forge/nidavellir' ||
    reqPath.startsWith('/api/forge/nidavellir/') ||
    reqPath === '/api/odin' ||
    reqPath.startsWith('/api/odin/') ||
    reqPath === '/api/curator/odin-platform-kb' ||
    reqPath.startsWith('/api/curator/odin-platform-kb/');

  if (
    reqPath === '/launch' ||
    reqPath === '/sitemap.xml' ||
    reqPath === '/robots.txt' ||
    reqPath === '/api/forge/finish/clip-proxy' ||
    reqPath.startsWith('/api/badge/') ||
    reqPath.startsWith('/api/webhooks/') ||
    /\/(?:opengraph-image|twitter-image)(?:-[^/]+)?$/.test(reqPath)
  ) {
    return NextResponse.next({ request });
  }

  if (
    reqPath === '/admin' ||
    reqPath === '/admin/' ||
    reqPath === '/admin/concierge' ||
    reqPath === '/admin/concierge/'
  ) {
    const redirectUrl = request.nextUrl.clone();
    redirectUrl.pathname = reqPath.startsWith('/admin/concierge')
      ? '/curator/concierge'
      : '/curator';
    return NextResponse.redirect(redirectUrl);
  }

  let supabaseResponse = NextResponse.next({ request });

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '';

  const isConfigured =
    supabaseUrl.startsWith('http') &&
    !supabaseUrl.includes('your-project-ref') &&
    supabaseAnonKey.length > 20 &&
    !supabaseAnonKey.includes('your-public-anon-key');

  if (!isConfigured) {
    return applyPrivateOdinApiHeaders(supabaseResponse, isPrivateOdinApi);
  }

  const opsHost = process.env.OPS_SUBDOMAIN_HOST?.trim().toLowerCase() ?? '';
  const requestHost = (request.headers.get('host') ?? '').split(':')[0].trim().toLowerCase();
  const isOpsSubdomain = opsHost.length > 0 && requestHost === opsHost;
  const opsRewritePath = isOpsSubdomain ? resolveOpsSubdomainRewritePath(reqPath) : null;

  const hasSupabaseCookie = request.cookies
    .getAll()
    .some((cookie) => cookie.name.startsWith('sb-'));
  const isProtectedRoute =
    reqPath.startsWith('/forge') ||
    reqPath.startsWith('/studio') ||
    reqPath.startsWith('/library') ||
    reqPath.startsWith('/vault') ||
    reqPath.startsWith('/curator') ||
    reqPath.startsWith('/admin') ||
    Boolean(opsRewritePath);

  // Fast-Path A: zero Supabase network calls when visitor carries no auth cookie
  if (!hasSupabaseCookie) {
    if (isProtectedRoute) {
      const loginUrl = request.nextUrl.clone();
      loginUrl.pathname = '/login';
      const nextPath = `${reqPath}${request.nextUrl.search}`;
      loginUrl.searchParams.set('next', nextPath);
      return NextResponse.redirect(loginUrl);
    }
    return applyPrivateOdinApiHeaders(supabaseResponse, isPrivateOdinApi);
  }

  // Fast-Path B: never block router prefetches on public routes with auth refresh RPCs
  const isPrefetch =
    request.headers.get('purpose') === 'prefetch' ||
    request.headers.get('next-router-prefetch') === '1';
  if (isPrefetch && !isProtectedRoute) {
    return applyPrivateOdinApiHeaders(supabaseResponse, isPrivateOdinApi);
  }

  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        supabaseResponse = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          supabaseResponse.cookies.set(name, value, options)
        );
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (isProtectedRoute && !user) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = '/login';
    const nextPath = `${reqPath}${request.nextUrl.search}`;
    loginUrl.searchParams.set('next', nextPath);
    return NextResponse.redirect(loginUrl);
  }

  if (opsRewritePath) {
    const rewriteUrl = request.nextUrl.clone();
    rewriteUrl.pathname = opsRewritePath;
    const rewriteResponse = NextResponse.rewrite(rewriteUrl, { request });
    for (const cookie of supabaseResponse.cookies.getAll()) {
      rewriteResponse.cookies.set(cookie);
    }
    return rewriteResponse;
  }

  return applyPrivateOdinApiHeaders(supabaseResponse, isPrivateOdinApi);
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon\\.ico|sw\\.js|manifest\\.webmanifest|sitemap\\.xml|robots\\.txt|api/badge/|api/webhooks/|brand/|apple-touch-icon\\.png|icons/|icon|apple-icon|launch(?:/|$)|privacy|terms|auth/|.*(?:opengraph-image|twitter-image).*|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)',
  ],
};
