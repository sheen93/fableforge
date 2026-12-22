import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { resolveCanonicalOrigin } from '@/lib/auth/admin-guard';
import { logStaffAudit, requireStaffCapability } from '@/lib/auth/staff-rbac';
import { renderWeeklyCreatorDigestEmail } from '@/lib/community/reels-and-digest-engine';
import { createAdminClient } from '@/lib/supabase/admin';
import { isMissingSchemaError } from '@/lib/supabase/errors';
import { isSupabaseConfigured } from '@/lib/supabase/server';
import type { StaffSessionContext } from '@/lib/types/ops-rbac.types';
import type {
  CreatorWeeklyDigestSummary,
  HookedDigestRunReport,
} from '@/lib/types/phase10-community-pilots-hooks.types';

const RESEND_ENDPOINT = 'https://api.resend.com/emails';
const DEFAULT_FROM_EMAIL = 'FableForge Studio Pulse <pulse@fableforge.app>';

interface CreatorDigestRow {
  id: string;
  auth_user_id: string | null;
  handle: string;
  display_name: string;
  digest_opt_in?: boolean | null;
}

interface SeriesMinimalRow {
  id: string;
  creator_id: string;
  slug: string;
  title: string;
}

function verifyBearerCronSecret(request: NextRequest): boolean {
  const configuredSecret = process.env.CRON_SECRET ?? '';
  if (configuredSecret.length < 16) {
    return false;
  }
  const authHeader = request.headers.get('authorization') ?? '';
  if (!authHeader.startsWith('Bearer ')) {
    return false;
  }
  const providedToken = authHeader.slice('Bearer '.length).trim();
  if (!providedToken) {
    return false;
  }
  const expectedBuf = Buffer.from(configuredSecret, 'utf8');
  const providedBuf = Buffer.from(providedToken, 'utf8');
  if (expectedBuf.length !== providedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

function buildPeriodLabel(sinceDate: Date, nowDate: Date): string {
  const fmt = new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
  return `${fmt.format(sinceDate)} – ${fmt.format(nowDate)} UTC`;
}

async function runHookedDigest(
  request: NextRequest,
  adminClient: ReturnType<typeof createAdminClient>,
  staffSession: StaffSessionContext | null
): Promise<NextResponse> {
  const resendApiKey = (process.env.RESEND_API_KEY ?? '').trim();
  const resendConfigured = resendApiKey.length > 0;
  const dryRunParam = request.nextUrl.searchParams.get('dryRun');
  const dryRun = dryRunParam === 'true' || dryRunParam === '1' || !resendConfigured;

  if (!isSupabaseConfigured() || !adminClient) {
    const emptyReport: HookedDigestRunReport = {
      ok: true,
      dryRun,
      resendConfigured,
      schema0010Applied: false,
      evaluatedCreators: 0,
      queuedOrSentCount: 0,
      skippedCount: 0,
      previews: [],
    };
    return NextResponse.json(emptyReport);
  }

  const now = new Date();
  const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const sinceIso = sevenDaysAgo.toISOString();
  const periodLabel = buildPeriodLabel(sevenDaysAgo, now);
  const origin = resolveCanonicalOrigin(request.headers);

  let schema0010Applied = true;

  // Fetch creators (gracefully degrade if digest_opt_in column is not installed yet).
  let creators: CreatorDigestRow[] = [];
  const fullCreatorsRes = await adminClient
    .from('creators')
    .select('id, auth_user_id, handle, display_name, digest_opt_in')
    .limit(500);

  if (fullCreatorsRes.error) {
    if (isMissingSchemaError(fullCreatorsRes.error)) {
      schema0010Applied = false;
      const fallbackCreatorsRes = await adminClient
        .from('creators')
        .select('id, auth_user_id, handle, display_name')
        .limit(500);
      creators = (fallbackCreatorsRes.data ?? []) as CreatorDigestRow[];
    } else {
      return NextResponse.json(
        { ok: false, error: 'Unable to load creators for digest.' },
        { status: 500 }
      );
    }
  } else {
    creators = (fullCreatorsRes.data ?? []) as CreatorDigestRow[];
  }

  const optedInCreators = creators.filter((c) => c.digest_opt_in !== false);

  const [seriesRes, clicksRes, endorsementsRes, subsRes, loreRes, greenlightsRes] =
    await Promise.all([
      adminClient.from('series').select('id, creator_id, slug, title').eq('is_published', true),
      adminClient
        .from('affiliate_clicks')
        .select('creator_id, series_id')
        .gte('clicked_at', sinceIso),
      adminClient
        .from('series_endorsements')
        .select('series_id')
        .gte('created_at', sinceIso),
      adminClient
        .from('series_subscriptions')
        .select('series_id')
        .eq('is_active', true)
        .gte('created_at', sinceIso),
      adminClient
        .from('series_lore_posts')
        .select('series_id')
        .gte('created_at', sinceIso),
      adminClient
        .from('episode_pilot_greenlights')
        .select('series_id')
        .gte('created_at', sinceIso),
    ]);

  if (
    (endorsementsRes.error && isMissingSchemaError(endorsementsRes.error)) ||
    (subsRes.error && isMissingSchemaError(subsRes.error)) ||
    (loreRes.error && isMissingSchemaError(loreRes.error)) ||
    (greenlightsRes.error && isMissingSchemaError(greenlightsRes.error))
  ) {
    schema0010Applied = false;
  }

  const seriesById = new Map<string, SeriesMinimalRow>();
  const primarySeriesByCreator = new Map<string, SeriesMinimalRow>();
  for (const s of (seriesRes.data ?? []) as SeriesMinimalRow[]) {
    seriesById.set(s.id, s);
    if (!primarySeriesByCreator.has(s.creator_id)) {
      primarySeriesByCreator.set(s.creator_id, s);
    }
  }

  const bump = (map: Map<string, number>, key: string | null | undefined) => {
    if (!key) return;
    map.set(key, (map.get(key) ?? 0) + 1);
  };

  const clicksByCreator = new Map<string, number>();
  for (const row of (clicksRes.data ?? []) as Array<{ creator_id: string | null; series_id: string | null }>) {
    const resolvedCreatorId =
      row.creator_id ?? (row.series_id ? seriesById.get(row.series_id)?.creator_id : null);
    bump(clicksByCreator, resolvedCreatorId);
  }

  const endorsementsByCreator = new Map<string, number>();
  if (!endorsementsRes.error) {
    for (const row of (endorsementsRes.data ?? []) as Array<{ series_id: string }>) {
      bump(endorsementsByCreator, seriesById.get(row.series_id)?.creator_id);
    }
  }

  const subsByCreator = new Map<string, number>();
  if (!subsRes.error) {
    for (const row of (subsRes.data ?? []) as Array<{ series_id: string }>) {
      bump(subsByCreator, seriesById.get(row.series_id)?.creator_id);
    }
  }

  const loreByCreator = new Map<string, number>();
  if (!loreRes.error) {
    for (const row of (loreRes.data ?? []) as Array<{ series_id: string }>) {
      bump(loreByCreator, seriesById.get(row.series_id)?.creator_id);
    }
  }

  const greenlightsByCreator = new Map<string, number>();
  if (!greenlightsRes.error) {
    for (const row of (greenlightsRes.data ?? []) as Array<{ series_id: string }>) {
      bump(greenlightsByCreator, seriesById.get(row.series_id)?.creator_id);
    }
  }

  const previews: HookedDigestRunReport['previews'] = [];
  let queuedOrSentCount = 0;
  let skippedCount = creators.length - optedInCreators.length;
  const fromEmail = process.env.DIGEST_FROM_EMAIL?.trim() || DEFAULT_FROM_EMAIL;

  for (const creator of optedInCreators) {
    const primarySeries = primarySeriesByCreator.get(creator.id) ?? null;
    const affiliateClicks7d = clicksByCreator.get(creator.id) ?? 0;
    const endorsements7d = endorsementsByCreator.get(creator.id) ?? 0;
    const newSubscribers7d = subsByCreator.get(creator.id) ?? 0;
    const lorePosts7d = loreByCreator.get(creator.id) ?? 0;
    const pilotGreenlights7d = greenlightsByCreator.get(creator.id) ?? 0;

    // Look up email server-side ONLY when sending live — never include in report output.
    let recipientEmail: string | null = null;
    if (!dryRun && creator.auth_user_id) {
      try {
        const userRes = await adminClient.auth.admin.getUserById(creator.auth_user_id);
        recipientEmail = userRes.data?.user?.email ?? null;
      } catch (err) {
        console.warn('[cron/hooked-digest] user email lookup warning:', err);
      }
    }

    const summary: CreatorWeeklyDigestSummary = {
      creatorId: creator.id,
      recipientUserId: creator.auth_user_id,
      recipientEmail,
      creatorHandle: creator.handle,
      creatorDisplayName: creator.display_name,
      seriesTitle: primarySeries?.title ?? null,
      seriesSlug: primarySeries?.slug ?? null,
      periodLabel,
      affiliateClicks7d,
      endorsements7d,
      newSubscribers7d,
      lorePosts7d,
      pilotGreenlights7d,
      unsubscribeToken: crypto.randomUUID(),
    };

    const rendered = renderWeeklyCreatorDigestEmail(summary, origin);
    let deliveryMode: 'resend_live' | 'dry_run_logged' = 'dry_run_logged';

    if (!dryRun && recipientEmail) {
      try {
        const resendRes = await fetch(RESEND_ENDPOINT, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${resendApiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: fromEmail,
            to: [recipientEmail],
            subject: rendered.subject,
            html: rendered.html,
            text: rendered.text,
          }),
        });
        if (resendRes.ok) {
          deliveryMode = 'resend_live';
        } else {
          console.warn('[cron/hooked-digest] Resend API returned non-OK:', resendRes.status);
          skippedCount += 1;
          continue;
        }
      } catch (err) {
        console.warn('[cron/hooked-digest] Resend network error:', err);
        skippedCount += 1;
        continue;
      }
    }

    if (schema0010Applied) {
      const { error: logErr } = await adminClient.from('notification_digest_logs').insert({
        digest_kind: 'weekly_creator_stats',
        recipient_user_id: creator.auth_user_id,
        series_id: primarySeries?.id ?? null,
        delivery_mode: deliveryMode,
        subject: rendered.subject,
        metrics_snapshot: {
          affiliateClicks7d,
          endorsements7d,
          newSubscribers7d,
          lorePosts7d,
          pilotGreenlights7d,
        },
      });
      if (logErr) {
        if (isMissingSchemaError(logErr)) {
          schema0010Applied = false;
        } else {
          console.warn('[cron/hooked-digest] digest log insert warning:', logErr.message);
        }
      }
    }

    queuedOrSentCount += 1;
    previews.push({
      creatorHandle: creator.handle,
      creatorDisplayName: creator.display_name,
      subject: rendered.subject,
      deliveryMode,
      metrics: {
        affiliateClicks7d,
        endorsements7d,
        newSubscribers7d,
        lorePosts7d,
        pilotGreenlights7d,
      },
    });
  }

  const report: HookedDigestRunReport = {
    ok: true,
    dryRun,
    resendConfigured,
    schema0010Applied,
    evaluatedCreators: optedInCreators.length,
    queuedOrSentCount,
    skippedCount,
    previews,
  };

  if (staffSession) {
    await logStaffAudit(
      staffSession,
      {
        capabilityUsed: 'system:digest_preview',
        action: 'system.digest_preview',
        targetType: 'notification_digest',
        targetId: null,
        metadata: {
          dryRun,
          evaluatedCreators: report.evaluatedCreators,
          queuedOrSentCount: report.queuedOrSentCount,
          skippedCount: report.skippedCount,
        },
      },
      adminClient
    );
  }

  return NextResponse.json(report);
}

export async function GET(request: NextRequest) {
  let adminClient = createAdminClient();
  let staffSession: StaffSessionContext | null = null;
  if (!verifyBearerCronSecret(request)) {
    const guard = await requireStaffCapability('system:digest_preview');
    if (!guard.ok) {
      return guard.response;
    }
    adminClient = guard.adminClient;
    staffSession = guard.session;
  }
  return runHookedDigest(request, adminClient, staffSession);
}

export async function POST(request: NextRequest) {
  let adminClient = createAdminClient();
  let staffSession: StaffSessionContext | null = null;
  if (!verifyBearerCronSecret(request)) {
    const guard = await requireStaffCapability('system:digest_preview');
    if (!guard.ok) {
      return guard.response;
    }
    adminClient = guard.adminClient;
    staffSession = guard.session;
  }
  return runHookedDigest(request, adminClient, staffSession);
}
