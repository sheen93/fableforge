import { NextRequest, NextResponse } from 'next/server';
import { isUserAdmin } from '@/lib/auth/admin-guard';
import { CACHE_TAGS, revalidateCatalogTags } from '@/lib/cache/tags';
import { resolveForgeCapabilities } from '@/lib/constants/classes';
import { UUID_RE } from '@/lib/forge/ownership';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import { getReadableSupabaseError } from '@/lib/supabase/errors';
import { isSafeExternalHttpUrl } from '@/lib/video/providers';
import {
  normalizeShowBible,
  type CharacterSheetItem,
  type Creator,
  type GenerationStackItem,
  type HumanAuthorshipLog,
  type PromptLedgerItem,
  type RawShowBibleRow,
} from '@/lib/types/database.types';

interface ShowBiblePayload {
  seriesId?: unknown;
  generation_stack?: unknown;
  character_sheets?: unknown;
  prompt_ledger?: unknown;
  world_lore_markdown?: unknown;
  timeline_rules_markdown?: unknown;
  human_authorship_log?: unknown;
}

export async function PUT(request: NextRequest) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ error: 'Supabase is not configured.' }, { status: 503 });
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }

  let body: ShowBiblePayload;
  try {
    const parsed: unknown = await request.json();
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return NextResponse.json({ error: 'JSON body must be an object.' }, { status: 400 });
    }
    body = parsed as ShowBiblePayload;
  } catch (err) {
    console.warn('[api/studio/show-bible PUT] invalid JSON:', err);
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const seriesId = typeof body.seriesId === 'string' ? body.seriesId.trim() : '';
  if (!seriesId || !UUID_RE.test(seriesId)) {
    return NextResponse.json({ error: 'A valid seriesId UUID is required.' }, { status: 400 });
  }

  const { data: creator } = await supabase
    .from('creators')
    .select('*')
    .eq('auth_user_id', user.id)
    .maybeSingle();

  const { data: series } = await supabase
    .from('series')
    .select('id, creator_id')
    .eq('id', seriesId)
    .maybeSingle();

  if (!creator || !series || series.creator_id !== creator.id) {
    return NextResponse.json(
      { error: 'You do not have permission to edit this Show Bible.' },
      { status: 403 }
    );
  }

  const capabilities = resolveForgeCapabilities(
    creator as Creator,
    isUserAdmin(user.email ?? null)
  );
  if (!capabilities.canUseAdvancedForge) {
    return NextResponse.json(
      {
        error:
          'Advanced Forge (Show Bibles) unlocks at Maker Level 2 (Artisan) with an active Maker Badge.',
      },
      { status: 403 }
    );
  }

  const generationStack: GenerationStackItem[] = Array.isArray(body.generation_stack)
    ? body.generation_stack
        .filter((x): x is GenerationStackItem => typeof x === 'object' && x !== null)
        .map((x) => ({
          category: String(x.category ?? 'AI Tool'),
          tool_slug: String(x.tool_slug ?? ''),
          tool_name: String(x.tool_name ?? ''),
          notes: typeof x.notes === 'string' && x.notes.trim() ? x.notes.trim() : undefined,
        }))
        .filter((x) => x.tool_slug.length > 0 && x.tool_name.length > 0)
    : [];

  const characterSheets: CharacterSheetItem[] = Array.isArray(body.character_sheets)
    ? body.character_sheets
        .filter((x): x is CharacterSheetItem => typeof x === 'object' && x !== null)
        .map((x) => ({
          name: String(x.name ?? '').trim(),
          seed: String(x.seed ?? '').trim(),
          sref_code:
            typeof x.sref_code === 'string' && x.sref_code.trim() ? x.sref_code.trim() : undefined,
          lora_url:
            typeof x.lora_url === 'string' && isSafeExternalHttpUrl(x.lora_url)
              ? x.lora_url.trim()
              : undefined,
        }))
        .filter((x) => x.name.length > 0)
    : [];

  const promptLedger: PromptLedgerItem[] = Array.isArray(body.prompt_ledger)
    ? body.prompt_ledger
        .filter((x): x is PromptLedgerItem => typeof x === 'object' && x !== null)
        .map((x) => ({
          shot_timestamp: String(x.shot_timestamp ?? '00:00').trim() || '00:00',
          positive_prompt: String(x.positive_prompt ?? '').trim(),
          negative_prompt:
            typeof x.negative_prompt === 'string' && x.negative_prompt.trim()
              ? x.negative_prompt.trim()
              : undefined,
          sampler:
            typeof x.sampler === 'string' && x.sampler.trim() ? x.sampler.trim() : undefined,
          cfg: typeof x.cfg === 'number' && Number.isFinite(x.cfg) ? x.cfg : undefined,
        }))
        .filter((x) => x.positive_prompt.length > 0)
    : [];

  const logInput =
    typeof body.human_authorship_log === 'object' && body.human_authorship_log !== null
      ? (body.human_authorship_log as Record<string, unknown>)
      : {};

  const humanAuthorshipLog: HumanAuthorshipLog = {
    script_author:
      typeof logInput.script_author === 'string' && logInput.script_author.trim()
        ? logInput.script_author.trim()
        : undefined,
    manual_inpainting_hours:
      typeof logInput.manual_inpainting_hours === 'number' &&
      Number.isFinite(logInput.manual_inpainting_hours)
        ? Math.max(0, logInput.manual_inpainting_hours)
        : undefined,
    nle_editor:
      typeof logInput.nle_editor === 'string' && logInput.nle_editor.trim()
        ? logInput.nle_editor.trim()
        : undefined,
    compositing_notes:
      typeof logInput.compositing_notes === 'string' && logInput.compositing_notes.trim()
        ? logInput.compositing_notes.trim()
        : undefined,
    voice_provenance:
      typeof logInput.voice_provenance === 'string' && logInput.voice_provenance.trim()
        ? logInput.voice_provenance.trim()
        : undefined,
  };

  const worldLoreMarkdown =
    typeof body.world_lore_markdown === 'string' ? body.world_lore_markdown.trim() || null : null;
  const timelineRulesMarkdown =
    typeof body.timeline_rules_markdown === 'string'
      ? body.timeline_rules_markdown.trim() || null
      : null;

  const { data: existingBible } = await supabase
    .from('show_bibles')
    .select('id')
    .eq('series_id', seriesId)
    .is('episode_id', null)
    .maybeSingle();

  const payload = {
    series_id: seriesId,
    episode_id: null,
    generation_stack: generationStack,
    character_sheets: characterSheets,
    prompt_ledger: promptLedger,
    world_lore_markdown: worldLoreMarkdown,
    timeline_rules_markdown: timelineRulesMarkdown,
    human_authorship_log: humanAuthorshipLog,
    updated_at: new Date().toISOString(),
  };

  const result = existingBible?.id
    ? await supabase
        .from('show_bibles')
        .update(payload)
        .eq('id', existingBible.id)
        .select('*')
        .single()
    : await supabase.from('show_bibles').insert(payload).select('*').single();

  if (result.error) {
    return NextResponse.json(
      { error: getReadableSupabaseError(result.error, 'Unable to save Show Bible.') },
      { status: 400 }
    );
  }

  const hasHumanProvenance = Boolean(
    humanAuthorshipLog.script_author ||
      humanAuthorshipLog.nle_editor ||
      humanAuthorshipLog.compositing_notes
  );

  await supabase
    .from('series')
    .update({ usco_human_authorship_verified: hasHumanProvenance })
    .eq('id', seriesId);

  revalidateCatalogTags([CACHE_TAGS.FEED, CACHE_TAGS.EXPLORE, CACHE_TAGS.SERIES]);

  return NextResponse.json({
    showBible: normalizeShowBible(result.data as RawShowBibleRow),
    uscoVerified: hasHumanProvenance,
  });
}
