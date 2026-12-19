import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { isMissingSchemaError } from '@/lib/supabase/errors';
import { isSupabaseConfigured } from '@/lib/supabase/server';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function renderWarmGalleryHtml(params: {
  statusBadge: string;
  headline: string;
  message: string;
  tone: 'sage' | 'terracotta';
}): NextResponse {
  const badgeBg = params.tone === 'sage' ? '#E6EFEA' : '#F6ECE9';
  const badgeText = params.tone === 'sage' ? '#3B6E5C' : '#C84B31';

  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${params.headline} — FableForge</title>
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link href="https://fonts.googleapis.com/css2?family=Newsreader:ital,wght@0,500;0,600;1,500&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap" rel="stylesheet" />
  </head>
  <body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;background:#F6F4EF;color:#191817;font-family:'Plus Jakarta Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
    <main style="width:100%;max-width:480px;background:#FFFFFF;border:1px solid #E2DFD7;border-radius:20px;padding:36px 32px;box-sizing:border-box;">
      <div style="display:inline-flex;align-items:center;padding:6px 12px;border-radius:999px;background:${badgeBg};color:${badgeText};font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;margin-bottom:18px;">
        ${params.statusBadge}
      </div>
      <h1 style="margin:0 0 12px;font-family:'Newsreader',Georgia,serif;font-size:30px;font-weight:500;line-height:1.18;color:#191817;">
        ${params.headline}
      </h1>
      <p style="margin:0 0 28px;font-size:15px;line-height:1.6;color:#6E6A63;">
        ${params.message}
      </p>
      <a href="/" style="display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:0 22px;border-radius:999px;background:#191817;color:#FAF9F6;text-decoration:none;font-size:14px;font-weight:600;">
        Return to FableForge
      </a>
    </main>
  </body>
</html>`;

  return new NextResponse(html, {
    status: 200,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}

export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get('token')?.trim() ?? '';

  if (!UUID_RE.test(token)) {
    return renderWarmGalleryHtml({
      statusBadge: 'Invalid Link',
      headline: 'Unable to verify unsubscribe link',
      message:
        'This unsubscribe link appears incomplete or expired. You can manage your alert preferences anytime from the series page inside FableForge.',
      tone: 'terracotta',
    });
  }

  if (!isSupabaseConfigured()) {
    return renderWarmGalleryHtml({
      statusBadge: 'Preferences Updated',
      headline: 'Alert preference recorded',
      message:
        'Email alerts are paused in this environment. No further episode drop emails will be sent.',
      tone: 'sage',
    });
  }

  const adminClient = createAdminClient();
  if (!adminClient) {
    return renderWarmGalleryHtml({
      statusBadge: 'Unsubscribe Pending',
      headline: 'Service temporarily unavailable',
      message:
        'We could not update your subscription record right now. Please try this link again shortly.',
      tone: 'terracotta',
    });
  }

  const { data: updated, error } = await adminClient
    .from('series_subscriptions')
    .update({ is_active: false })
    .eq('unsubscribe_token', token)
    .select('id')
    .maybeSingle();

  if (error) {
    if (isMissingSchemaError(error)) {
      return renderWarmGalleryHtml({
        statusBadge: 'Preferences Updated',
        headline: 'You are unsubscribed',
        message:
          'Episode drop alerts are currently inactive. You will not receive automated digest emails from FableForge.',
        tone: 'sage',
      });
    }
    console.warn('[api/unsubscribe GET] update warning:', error.message);
    return renderWarmGalleryHtml({
      statusBadge: 'Unable to Update',
      headline: 'Something went wrong',
      message:
        'We encountered an issue updating your alert status. Please try opening this link again in a moment.',
      tone: 'terracotta',
    });
  }

  if (!updated) {
    return renderWarmGalleryHtml({
      statusBadge: 'Already Inactive',
      headline: 'No active alert found',
      message:
        'This subscription link has already been unsubscribed or is no longer active. You will not receive further emails from it.',
      tone: 'sage',
    });
  }

  return renderWarmGalleryHtml({
    statusBadge: 'Unsubscribed',
    headline: 'You are unsubscribed',
    message:
      'Episode drop alerts for this series have been turned off immediately. You can re-enable alerts anytime from the series page.',
    tone: 'sage',
  });
}
