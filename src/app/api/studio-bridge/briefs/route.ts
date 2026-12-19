import { NextRequest, NextResponse } from 'next/server';
import { isUserAdmin } from '@/lib/auth/admin-guard';
import { resolveForgeCapabilities } from '@/lib/constants/classes';
import {
  generateBriefReferenceCode,
  isValidWorkEmail,
  maskWorkEmail,
} from '@/lib/studio-bridge/roster-compiler';
import { createAdminClient } from '@/lib/supabase/admin';
import { getReadableSupabaseError, isMissingSchemaError } from '@/lib/supabase/errors';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import type { Creator } from '@/lib/types/database.types';
import type {
  BriefBudgetBand,
  BriefTimelineWindow,
  MakerVisibleBrief,
  StudioProjectBrief,
} from '@/lib/types/phase9-studio-bridge.types';
import { isSafeExternalHttpUrl } from '@/lib/video/providers';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const VALID_BUDGET_BANDS = new Set<BriefBudgetBand>([
  '1000_to_2500',
  '2500_to_5000',
  '5000_to_15000',
  '15000_plus',
  'retainer_tbd',
]);

const VALID_TIMELINE_WINDOWS = new Set<BriefTimelineWindow>([
  'rush_72h',
  '1_week',
  '2_weeks',
  '1_month_plus',
  'flexible',
]);

const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT_MAX_SUBMISSIONS = 5;
const RATE_LIMIT_MAX_KEYS = 1000;
const submissionTimestampsByIp = new Map<string, number[]>();

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function extractClientIp(request: NextRequest): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) {
      return first.slice(0, 128);
    }
  }
  const realIp = request.headers.get('x-real-ip')?.trim();
  if (realIp) {
    return realIp.slice(0, 128);
  }
  return 'unknown';
}

function checkBriefSubmissionRateLimit(ip: string, nowMs: number): boolean {
  const cutoff = nowMs - RATE_LIMIT_WINDOW_MS;
  const existing = submissionTimestampsByIp.get(ip) ?? [];
  const active = existing.filter((ts) => ts > cutoff);

  if (active.length >= RATE_LIMIT_MAX_SUBMISSIONS) {
    submissionTimestampsByIp.set(ip, active);
    return false;
  }

  if (
    submissionTimestampsByIp.size >= RATE_LIMIT_MAX_KEYS &&
    !submissionTimestampsByIp.has(ip)
  ) {
    for (const [key, timestamps] of submissionTimestampsByIp.entries()) {
      const pruned = timestamps.filter((ts) => ts > cutoff);
      if (pruned.length === 0) {
        submissionTimestampsByIp.delete(key);
      } else {
        submissionTimestampsByIp.set(key, pruned);
      }
    }
    while (submissionTimestampsByIp.size >= RATE_LIMIT_MAX_KEYS) {
      const oldestKey = submissionTimestampsByIp.keys().next().value;
      if (oldestKey === undefined) break;
      submissionTimestampsByIp.delete(oldestKey);
    }
  }

  active.push(nowMs);
  submissionTimestampsByIp.set(ip, active);
  return true;
}

function toMakerVisibleBrief(
  row: StudioProjectBrief,
  audience: 'direct' | 'open_guild_board'
): MakerVisibleBrief {
  const isDirect = audience === 'direct';
  return {
    id: row.id,
    reference_code: row.reference_code,
    audience,
    company_name: row.company_name,
    contact_name: row.contact_name,
    contact_email_display: isDirect
      ? row.work_email
      : maskWorkEmail(row.work_email),
    email_masked: !isDirect,
    company_website: row.company_website,
    project_title: row.project_title,
    project_category: row.project_category,
    brief_summary: row.brief_summary,
    deliverables_spec: row.deliverables_spec,
    preferred_tools: Array.isArray(row.preferred_tools)
      ? row.preferred_tools
      : [],
    budget_band: row.budget_band,
    timeline_window: row.timeline_window,
    requires_usco_dossier: Boolean(row.requires_usco_dossier),
    requires_eu_art50_manifest: Boolean(row.requires_eu_art50_manifest),
    requires_nle_otio_stems: Boolean(row.requires_nle_otio_stems),
    status: row.status,
    maker_response_note: row.maker_response_note,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export async function POST(request: NextRequest) {
  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (!isPlainRecord(parsed)) {
      return NextResponse.json(
        { error: 'JSON request body must be an object.' },
        { status: 400 }
      );
    }
    body = parsed;
  } catch (err) {
    console.warn('[api/studio-bridge/briefs POST] invalid JSON:', err);
    return NextResponse.json(
      { error: 'Invalid JSON request body.' },
      { status: 400 }
    );
  }

  // Silent honeypot and anti-bot submission timing check
  const honeypotTriggered =
    typeof body.website_confirm_hp === 'string' &&
    body.website_confirm_hp.trim().length > 0;
  const timingTriggered =
    typeof body.clientRenderedAtMs === 'number' &&
    Number.isFinite(body.clientRenderedAtMs) &&
    Date.now() - body.clientRenderedAtMs < 1200;

  if (honeypotTriggered || timingTriggered) {
    return NextResponse.json({
      ok: true,
      referenceCode: generateBriefReferenceCode(),
      accepted: true,
    });
  }

  const clientIp = extractClientIp(request);
  if (!checkBriefSubmissionRateLimit(clientIp, Date.now())) {
    return NextResponse.json(
      {
        error:
          'Too many briefs submitted. Please wait 10 minutes before submitting another.',
      },
      { status: 429 }
    );
  }

  if (typeof body.company_name !== 'string') {
    return NextResponse.json(
      { error: 'company_name must be a string.' },
      { status: 400 }
    );
  }
  const companyName = body.company_name.trim();
  if (companyName.length < 2 || companyName.length > 120) {
    return NextResponse.json(
      { error: 'company_name must be between 2 and 120 characters.' },
      { status: 400 }
    );
  }

  if (typeof body.contact_name !== 'string') {
    return NextResponse.json(
      { error: 'contact_name must be a string.' },
      { status: 400 }
    );
  }
  const contactName = body.contact_name.trim();
  if (contactName.length < 2 || contactName.length > 100) {
    return NextResponse.json(
      { error: 'contact_name must be between 2 and 100 characters.' },
      { status: 400 }
    );
  }

  if (typeof body.work_email !== 'string' || !isValidWorkEmail(body.work_email)) {
    return NextResponse.json(
      { error: 'Please provide a valid work_email address.' },
      { status: 400 }
    );
  }
  const workEmail = body.work_email.trim().toLowerCase();

  let companyWebsite: string | null = null;
  if (body.company_website !== undefined && body.company_website !== null) {
    if (typeof body.company_website !== 'string') {
      return NextResponse.json(
        { error: 'company_website must be a string or null.' },
        { status: 400 }
      );
    }
    const trimmedWebsite = body.company_website.trim();
    if (trimmedWebsite) {
      if (
        trimmedWebsite.length > 300 ||
        !isSafeExternalHttpUrl(trimmedWebsite)
      ) {
        return NextResponse.json(
          { error: 'company_website must be a valid http:// or https:// URL.' },
          { status: 400 }
        );
      }
      companyWebsite = trimmedWebsite;
    }
  }

  if (typeof body.project_title !== 'string') {
    return NextResponse.json(
      { error: 'project_title must be a string.' },
      { status: 400 }
    );
  }
  const projectTitle = body.project_title.trim();
  if (projectTitle.length < 4 || projectTitle.length > 140) {
    return NextResponse.json(
      { error: 'project_title must be between 4 and 140 characters.' },
      { status: 400 }
    );
  }

  if (typeof body.project_category !== 'string') {
    return NextResponse.json(
      { error: 'project_category must be a string.' },
      { status: 400 }
    );
  }
  const rawCategory = body.project_category.trim();
  if (rawCategory.length > 80) {
    return NextResponse.json(
      { error: 'project_category must be 80 characters or fewer.' },
      { status: 400 }
    );
  }
  const projectCategory = rawCategory || 'spec-ad-commercial';

  if (typeof body.brief_summary !== 'string') {
    return NextResponse.json(
      { error: 'brief_summary must be a string.' },
      { status: 400 }
    );
  }
  const briefSummary = body.brief_summary.trim();
  if (briefSummary.length < 20 || briefSummary.length > 4000) {
    return NextResponse.json(
      { error: 'brief_summary must be between 20 and 4,000 characters.' },
      { status: 400 }
    );
  }

  let deliverablesSpec = '';
  if (body.deliverables_spec !== undefined && body.deliverables_spec !== null) {
    if (typeof body.deliverables_spec !== 'string') {
      return NextResponse.json(
        { error: 'deliverables_spec must be a string.' },
        { status: 400 }
      );
    }
    deliverablesSpec = body.deliverables_spec.trim();
    if (deliverablesSpec.length > 1500) {
      return NextResponse.json(
        { error: 'deliverables_spec must be 1,500 characters or fewer.' },
        { status: 400 }
      );
    }
  }

  const preferredTools: string[] = [];
  if (body.preferred_tools !== undefined && body.preferred_tools !== null) {
    if (!Array.isArray(body.preferred_tools)) {
      return NextResponse.json(
        { error: 'preferred_tools must be an array of strings.' },
        { status: 400 }
      );
    }
    if (body.preferred_tools.length > 10) {
      return NextResponse.json(
        { error: 'preferred_tools can contain at most 10 entries.' },
        { status: 400 }
      );
    }
    const seenTools = new Set<string>();
    for (const entry of body.preferred_tools) {
      if (typeof entry !== 'string') {
        return NextResponse.json(
          { error: 'preferred_tools entries must be strings.' },
          { status: 400 }
        );
      }
      const trimmedTool = entry.trim();
      if (!trimmedTool) continue;
      if (trimmedTool.length > 40) {
        return NextResponse.json(
          { error: 'Each preferred_tools entry must be 40 characters or fewer.' },
          { status: 400 }
        );
      }
      const key = trimmedTool.toLowerCase();
      if (seenTools.has(key)) continue;
      seenTools.add(key);
      preferredTools.push(trimmedTool);
    }
  }

  if (
    typeof body.budget_band !== 'string' ||
    !VALID_BUDGET_BANDS.has(body.budget_band as BriefBudgetBand)
  ) {
    return NextResponse.json(
      { error: 'Invalid budget_band value.' },
      { status: 400 }
    );
  }
  const budgetBand = body.budget_band as BriefBudgetBand;

  if (
    typeof body.timeline_window !== 'string' ||
    !VALID_TIMELINE_WINDOWS.has(body.timeline_window as BriefTimelineWindow)
  ) {
    return NextResponse.json(
      { error: 'Invalid timeline_window value.' },
      { status: 400 }
    );
  }
  const timelineWindow = body.timeline_window as BriefTimelineWindow;

  if (typeof body.requires_usco_dossier !== 'boolean') {
    return NextResponse.json(
      { error: 'requires_usco_dossier must be a boolean.' },
      { status: 400 }
    );
  }
  if (typeof body.requires_eu_art50_manifest !== 'boolean') {
    return NextResponse.json(
      { error: 'requires_eu_art50_manifest must be a boolean.' },
      { status: 400 }
    );
  }
  if (typeof body.requires_nle_otio_stems !== 'boolean') {
    return NextResponse.json(
      { error: 'requires_nle_otio_stems must be a boolean.' },
      { status: 400 }
    );
  }

  let targetCreatorId: string | null = null;
  if (body.target_creator_id !== undefined && body.target_creator_id !== null) {
    if (typeof body.target_creator_id !== 'string') {
      return NextResponse.json(
        { error: 'target_creator_id must be a UUID string or null.' },
        { status: 400 }
      );
    }
    const trimmedTarget = body.target_creator_id.trim();
    if (trimmedTarget) {
      if (!UUID_PATTERN.test(trimmedTarget)) {
        return NextResponse.json(
          { error: 'target_creator_id must be a valid UUID.' },
          { status: 400 }
        );
      }
      targetCreatorId = trimmedTarget;
    }
  }

  // Softly attach signed-in submitter only if a Supabase auth cookie exists
  let submitterUserId: string | null = null;
  const hasSupabaseCookie = request.cookies
    .getAll()
    .some((cookie) => cookie.name.startsWith('sb-'));
  if (hasSupabaseCookie && isSupabaseConfigured()) {
    try {
      const supabase = await createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      submitterUserId = user?.id ?? null;
    } catch (err) {
      console.warn(
        '[api/studio-bridge/briefs POST] optional auth cookie check skipped:',
        err
      );
    }
  }

  const adminClient = createAdminClient();
  if (!adminClient) {
    return NextResponse.json(
      { error: 'Studio Brief intake is temporarily unavailable.' },
      { status: 503 }
    );
  }

  const insertBase = {
    target_creator_id: targetCreatorId,
    submitter_user_id: submitterUserId,
    company_name: companyName,
    contact_name: contactName,
    work_email: workEmail,
    company_website: companyWebsite,
    project_title: projectTitle,
    project_category: projectCategory,
    brief_summary: briefSummary,
    deliverables_spec: deliverablesSpec,
    preferred_tools: preferredTools,
    budget_band: budgetBand,
    timeline_window: timelineWindow,
    requires_usco_dossier: body.requires_usco_dossier,
    requires_eu_art50_manifest: body.requires_eu_art50_manifest,
    requires_nle_otio_stems: body.requires_nle_otio_stems,
    status: 'pending_curator' as const,
  };

  let referenceCode = generateBriefReferenceCode();
  let insertResult = await adminClient
    .from('studio_project_briefs')
    .insert({ ...insertBase, reference_code: referenceCode })
    .select('reference_code, status')
    .single();

  if (insertResult.error?.code === '23505') {
    referenceCode = generateBriefReferenceCode();
    insertResult = await adminClient
      .from('studio_project_briefs')
      .insert({ ...insertBase, reference_code: referenceCode })
      .select('reference_code, status')
      .single();
  }

  if (insertResult.error || !insertResult.data) {
    if (isMissingSchemaError(insertResult.error)) {
      return NextResponse.json(
        {
          error:
            'Studio Brief intake is activating — migration 0009 pending in Supabase SQL Editor.',
          migration0009Required: true,
        },
        { status: 503 }
      );
    }
    if (insertResult.error?.code === '23503') {
      return NextResponse.json(
        { error: 'Selected target director could not be found.' },
        { status: 400 }
      );
    }
    console.error(
      '[api/studio-bridge/briefs POST] insert failed:',
      insertResult.error
    );
    return NextResponse.json(
      {
        error: getReadableSupabaseError(
          insertResult.error,
          'Unable to submit project brief.'
        ),
      },
      { status: 500 }
    );
  }

  const saved = insertResult.data as { reference_code: string; status: string };
  return NextResponse.json(
    {
      ok: true,
      referenceCode: saved.reference_code,
      status: saved.status,
    },
    { status: 201 }
  );
}

export async function GET() {
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { error: 'Supabase is not configured.' },
      { status: 503 }
    );
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json(
      { error: 'Authentication required.' },
      { status: 401 }
    );
  }

  const { data: creatorRow, error: creatorError } = await supabase
    .from('creators')
    .select('*')
    .eq('auth_user_id', user.id)
    .maybeSingle();

  if (creatorError) {
    console.error(
      '[api/studio-bridge/briefs GET] creator lookup failed:',
      creatorError
    );
    return NextResponse.json(
      {
        error: getReadableSupabaseError(
          creatorError,
          'Unable to load creator profile.'
        ),
      },
      { status: 500 }
    );
  }

  const creator = (creatorRow as Creator | null) ?? null;
  const isCurator = isUserAdmin(user.email ?? null);
  const capabilities = resolveForgeCapabilities(creator, isCurator);

  if (!isCurator && !capabilities.isStudioBridgeEligible) {
    return NextResponse.json(
      {
        error:
          'Studio Bridge briefs access requires Maker Lv. 4 (Auteur) or Curator approval.',
      },
      { status: 403 }
    );
  }

  const db = createAdminClient() ?? supabase;

  const [directRes, openRes] = await Promise.all([
    creator
      ? db
          .from('studio_project_briefs')
          .select('*')
          .eq('target_creator_id', creator.id)
          .in('status', ['dispatched_to_maker', 'in_discussion', 'awarded'])
          .order('created_at', { ascending: false })
      : Promise.resolve({ data: [], error: null }),
    db
      .from('studio_project_briefs')
      .select('*')
      .eq('status', 'open_guild_board')
      .order('created_at', { ascending: false }),
  ]);

  if (
    isMissingSchemaError(directRes.error) ||
    isMissingSchemaError(openRes.error)
  ) {
    return NextResponse.json({
      ok: true,
      schema0009Applied: false,
      briefs: [] as MakerVisibleBrief[],
    });
  }

  if (directRes.error || openRes.error) {
    const queryErr = directRes.error ?? openRes.error;
    console.error('[api/studio-bridge/briefs GET] query failed:', queryErr);
    return NextResponse.json(
      {
        error: getReadableSupabaseError(
          queryErr,
          'Unable to load Studio Bridge briefs.'
        ),
      },
      { status: 500 }
    );
  }

  const directRows = (directRes.data ?? []) as StudioProjectBrief[];
  const openRows = (openRes.data ?? []) as StudioProjectBrief[];

  const seenIds = new Set<string>();
  const briefs: MakerVisibleBrief[] = [];

  for (const row of directRows) {
    seenIds.add(row.id);
    briefs.push(toMakerVisibleBrief(row, 'direct'));
  }

  for (const row of openRows) {
    if (seenIds.has(row.id)) continue;
    seenIds.add(row.id);
    briefs.push(toMakerVisibleBrief(row, 'open_guild_board'));
  }

  briefs.sort((a, b) => {
    const timeA = Date.parse(a.created_at);
    const timeB = Date.parse(b.created_at);
    return (Number.isFinite(timeB) ? timeB : 0) - (Number.isFinite(timeA) ? timeA : 0);
  });

  return NextResponse.json({
    ok: true,
    schema0009Applied: true,
    briefs,
  });
}

export async function PATCH(request: NextRequest) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { error: 'Supabase is not configured.' },
      { status: 503 }
    );
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json(
      { error: 'Authentication required.' },
      { status: 401 }
    );
  }

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (!isPlainRecord(parsed)) {
      return NextResponse.json(
        { error: 'JSON request body must be an object.' },
        { status: 400 }
      );
    }
    body = parsed;
  } catch (err) {
    console.warn('[api/studio-bridge/briefs PATCH] invalid JSON:', err);
    return NextResponse.json(
      { error: 'Invalid JSON request body.' },
      { status: 400 }
    );
  }

  const { data: creatorRow, error: creatorError } = await supabase
    .from('creators')
    .select('*')
    .eq('auth_user_id', user.id)
    .maybeSingle();

  if (creatorError) {
    console.error(
      '[api/studio-bridge/briefs PATCH] creator lookup failed:',
      creatorError
    );
    return NextResponse.json(
      {
        error: getReadableSupabaseError(
          creatorError,
          'Unable to verify creator profile.'
        ),
      },
      { status: 500 }
    );
  }

  const creator = (creatorRow as Creator | null) ?? null;
  const isCurator = isUserAdmin(user.email ?? null);
  const capabilities = resolveForgeCapabilities(creator, isCurator);

  if (!isCurator && !capabilities.isStudioBridgeEligible) {
    return NextResponse.json(
      {
        error:
          'Studio Bridge briefs access requires Maker Lv. 4 (Auteur) or Curator approval.',
      },
      { status: 403 }
    );
  }

  if (!creator) {
    return NextResponse.json(
      { error: 'Creator profile required before responding to briefs.' },
      { status: 400 }
    );
  }

  if (
    typeof body.briefId !== 'string' ||
    !UUID_PATTERN.test(body.briefId.trim())
  ) {
    return NextResponse.json(
      { error: 'briefId must be a valid UUID.' },
      { status: 400 }
    );
  }
  const briefId = body.briefId.trim();

  if (typeof body.maker_response_note !== 'string') {
    return NextResponse.json(
      { error: 'maker_response_note must be a string.' },
      { status: 400 }
    );
  }
  const note = body.maker_response_note.trim();
  if (note.length < 1 || note.length > 2000) {
    return NextResponse.json(
      { error: 'maker_response_note must be between 1 and 2,000 characters.' },
      { status: 400 }
    );
  }

  const db = createAdminClient() ?? supabase;

  const { data: existingData, error: lookupError } = await db
    .from('studio_project_briefs')
    .select('*')
    .eq('id', briefId)
    .maybeSingle();

  if (lookupError) {
    if (isMissingSchemaError(lookupError)) {
      return NextResponse.json(
        {
          error: 'Migration 0009 pending in Supabase SQL Editor.',
          migration0009Required: true,
        },
        { status: 503 }
      );
    }
    console.error('[api/studio-bridge/briefs PATCH] lookup failed:', lookupError);
    return NextResponse.json(
      {
        error: getReadableSupabaseError(
          lookupError,
          'Unable to locate studio brief.'
        ),
      },
      { status: 500 }
    );
  }

  if (!existingData) {
    return NextResponse.json(
      { error: 'Studio brief not found.' },
      { status: 404 }
    );
  }

  const existing = existingData as StudioProjectBrief;
  const nowIso = new Date().toISOString();

  if (
    existing.target_creator_id === creator.id &&
    (existing.status === 'dispatched_to_maker' ||
      existing.status === 'in_discussion')
  ) {
    const { data: updatedData, error: updateError } = await db
      .from('studio_project_briefs')
      .update({
        maker_response_note: note,
        status: 'in_discussion',
        updated_at: nowIso,
      })
      .eq('id', briefId)
      .eq('target_creator_id', creator.id)
      .in('status', ['dispatched_to_maker', 'in_discussion'])
      .select('*')
      .maybeSingle();

    if (updateError) {
      if (isMissingSchemaError(updateError)) {
        return NextResponse.json(
          {
            error: 'Migration 0009 pending in Supabase SQL Editor.',
            migration0009Required: true,
          },
          { status: 503 }
        );
      }
      console.error(
        '[api/studio-bridge/briefs PATCH] direct update failed:',
        updateError
      );
      return NextResponse.json(
        {
          error: getReadableSupabaseError(
            updateError,
            'Unable to save brief response.'
          ),
        },
        { status: 500 }
      );
    }

    if (!updatedData) {
      return NextResponse.json(
        { error: 'Brief status changed concurrently. Refresh and try again.' },
        { status: 409 }
      );
    }

    return NextResponse.json({
      ok: true,
      brief: toMakerVisibleBrief(updatedData as StudioProjectBrief, 'direct'),
    });
  }

  if (existing.status === 'open_guild_board') {
    const pitchLine = `[Maker @${creator.handle} pitch note]: ${note}`;
    const priorNote =
      typeof existing.maker_response_note === 'string'
        ? existing.maker_response_note.trim()
        : '';
    const mergedNote = priorNote ? `${priorNote}\n\n${pitchLine}` : pitchLine;
    const cappedNote =
      mergedNote.length > 4000
        ? mergedNote.slice(mergedNote.length - 4000)
        : mergedNote;

    const { data: updatedData, error: updateError } = await db
      .from('studio_project_briefs')
      .update({
        maker_response_note: cappedNote,
        updated_at: nowIso,
      })
      .eq('id', briefId)
      .eq('status', 'open_guild_board')
      .select('*')
      .maybeSingle();

    if (updateError) {
      if (isMissingSchemaError(updateError)) {
        return NextResponse.json(
          {
            error: 'Migration 0009 pending in Supabase SQL Editor.',
            migration0009Required: true,
          },
          { status: 503 }
        );
      }
      console.error(
        '[api/studio-bridge/briefs PATCH] open guild update failed:',
        updateError
      );
      return NextResponse.json(
        {
          error: getReadableSupabaseError(
            updateError,
            'Unable to submit pitch note.'
          ),
        },
        { status: 500 }
      );
    }

    if (!updatedData) {
      return NextResponse.json(
        { error: 'Brief status changed concurrently. Refresh and try again.' },
        { status: 409 }
      );
    }

    return NextResponse.json({
      ok: true,
      brief: toMakerVisibleBrief(
        updatedData as StudioProjectBrief,
        'open_guild_board'
      ),
    });
  }

  return NextResponse.json(
    { error: 'You are not authorized to respond to this brief.' },
    { status: 403 }
  );
}
