import { NextRequest, NextResponse } from 'next/server';
import { quarantineAndSanitizeUntrustedText } from '@/lib/forge/odin-directory-guardrails';
import { isRecord } from '@/lib/forge/ownership';
import { searchLocalAppOperationsKb } from '@/lib/odin/app-operations-registry';
import { isMissingSchemaError } from '@/lib/supabase/errors';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import type { OdinWayfinderGuestResponse } from '@/lib/types/phase21-odin-counsel.types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_BODY_BYTES = 16_384;
const MAX_MESSAGE_CHARS = 1_000;
const RATE_LIMIT_MAX = 25;
const RATE_LIMIT_WINDOW_MS = 5 * 60 * 1000;
const MAX_RATE_MAP_KEYS = 2_000;

const PRIVATE_ODIN_HEADERS: Readonly<Record<string, string>> = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
};

const ipRateTimestamps = new Map<string, number[]>();

function pruneRateMap(cutoff: number): void {
  if (ipRateTimestamps.size <= MAX_RATE_MAP_KEYS) return;
  for (const [key, timestamps] of ipRateTimestamps.entries()) {
    const fresh = timestamps.filter((ts) => ts > cutoff);
    if (fresh.length === 0) {
      ipRateTimestamps.delete(key);
    } else {
      ipRateTimestamps.set(key, fresh);
    }
  }
}

function resolveClientIp(request: NextRequest): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const firstHop = forwarded.split(',')[0]?.trim() ?? '';
    if (firstHop) return firstHop.slice(0, 64);
  }
  const realIp = request.headers.get('x-real-ip')?.trim() ?? '';
  if (realIp) return realIp.slice(0, 64);
  return 'unknown';
}

function checkIpRateLimit(ip: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const cutoff = now - RATE_LIMIT_WINDOW_MS;
  pruneRateMap(cutoff);
  const fresh = (ipRateTimestamps.get(ip) ?? []).filter((ts) => ts > cutoff);
  if (fresh.length >= RATE_LIMIT_MAX) {
    const oldest = fresh[0] ?? now;
    const retryAfterSec = Math.max(
      1,
      Math.ceil((oldest + RATE_LIMIT_WINDOW_MS - now) / 1000)
    );
    ipRateTimestamps.set(ip, fresh);
    return { allowed: false, retryAfterSec };
  }
  fresh.push(now);
  ipRateTimestamps.set(ip, fresh);
  return { allowed: true, retryAfterSec: 0 };
}

function jsonWayfinder(
  payload: OdinWayfinderGuestResponse,
  status = 200,
  extraHeaders?: Record<string, string>
): NextResponse<OdinWayfinderGuestResponse> {
  return NextResponse.json<OdinWayfinderGuestResponse>(payload, {
    status,
    headers: {
      ...PRIVATE_ODIN_HEADERS,
      ...(extraHeaders ?? {}),
    },
  });
}

function emptyErrorResponse(
  error: string,
  status: number,
  extraHeaders?: Record<string, string>
): NextResponse<OdinWayfinderGuestResponse> {
  return jsonWayfinder(
    {
      ok: false,
      replyMarkdown: '',
      wayfinderActions: [],
      recalledTitles: [],
      matchedRoutes: [],
      billingMode: 'offline_reflex',
      sparkCreditsCharged: 0,
      signInPromptRecommended: false,
      error,
    },
    status,
    extraHeaders
  );
}

function sanitizePathname(raw: unknown): string {
  if (typeof raw !== 'string') return '/';
  const trimmed = raw.trim().slice(0, 160);
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return '/';
  return trimmed.split(/[?#]/)[0] || '/';
}

async function fetchPublicPlatformKbTitles(query: string): Promise<string[]> {
  if (!isSupabaseConfigured()) return [];
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc('match_odin_platform_kb', {
      query_embedding: null,
      query_text: query,
      allowed_scopes: ['public'],
      match_limit: 3,
    });

    if (error) {
      if (!isMissingSchemaError(error)) {
        console.warn('[api/odin/wayfinder] public KB lookup warning:', error.message);
      }
      return [];
    }

    if (!Array.isArray(data)) return [];

    const titles: string[] = [];
    for (const row of data) {
      if (!isRecord(row)) continue;
      if (row.audience_scope !== 'public') continue;
      const score = typeof row.score === 'number' ? row.score : 0;
      if (score <= 0) continue;
      const docTitle = typeof row.doc_title === 'string' ? row.doc_title.trim() : '';
      const sectionTitle = typeof row.section_title === 'string' ? row.section_title.trim() : '';
      const combined = [docTitle, sectionTitle].filter(Boolean).join(' — ');
      if (!combined) continue;
      const safeTitle = quarantineAndSanitizeUntrustedText(combined, {
        stripUrls: true,
      }).sanitizedText.slice(0, 140);
      if (safeTitle) titles.push(safeTitle);
    }
    return titles;
  } catch (err) {
    console.warn(
      '[api/odin/wayfinder] public KB enrichment skipped:',
      err instanceof Error ? err.message : 'unknown error'
    );
    return [];
  }
}

export async function POST(request: NextRequest) {
  const ip = resolveClientIp(request);
  const rate = checkIpRateLimit(ip);
  if (!rate.allowed) {
    return emptyErrorResponse(
      'Wayfinder rate limit reached (25 requests per 5 minutes). Please wait briefly and try again.',
      429,
      { 'Retry-After': String(rate.retryAfterSec) }
    );
  }

  const contentLengthHeader = request.headers.get('content-length');
  if (contentLengthHeader) {
    const declared = Number.parseInt(contentLengthHeader, 10);
    if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
      return emptyErrorResponse('Request payload exceeds the 16 KB limit.', 413);
    }
  }

  let rawText = '';
  try {
    rawText = await request.text();
  } catch (err) {
    console.warn(
      '[api/odin/wayfinder] failed to read body:',
      err instanceof Error ? err.message : 'read error'
    );
    return emptyErrorResponse('Unable to read request body.', 400);
  }

  if (Buffer.byteLength(rawText, 'utf8') > MAX_BODY_BYTES) {
    return emptyErrorResponse('Request payload exceeds the 16 KB limit.', 413);
  }

  if (!rawText.trim()) {
    return emptyErrorResponse('JSON request body is required.', 400);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    console.warn(
      '[api/odin/wayfinder] invalid JSON body:',
      err instanceof Error ? err.message : 'parse error'
    );
    return emptyErrorResponse('Invalid JSON request body.', 400);
  }

  if (!isRecord(parsed)) {
    return emptyErrorResponse('Request body must be a JSON object.', 400);
  }

  const rawMessage = typeof parsed.message === 'string' ? parsed.message.trim() : '';
  if (!rawMessage || rawMessage.length > MAX_MESSAGE_CHARS) {
    return emptyErrorResponse(
      `Message must be between 1 and ${MAX_MESSAGE_CHARS.toLocaleString('en-US')} characters.`,
      400
    );
  }

  const cleanMessage =
    quarantineAndSanitizeUntrustedText(rawMessage, { stripUrls: false }).sanitizedText.trim() ||
    rawMessage;
  const currentPathname = sanitizePathname(parsed.currentPathname);
  const viewport = parsed.viewport === 'mobile' ? 'mobile' : 'desktop';

  const kbResult = searchLocalAppOperationsKb({
    query: cleanMessage,
    currentPathname,
    viewport,
    includeStaffOps: false,
    userSessionSummary: { isAuthenticated: false },
  });

  const dbTitles = await fetchPublicPlatformKbTitles(cleanMessage);
  const recalledTitles = Array.from(
    new Set([...kbResult.recalledTitles, ...dbTitles])
  ).slice(0, 6);

  return jsonWayfinder({
    ok: true,
    replyMarkdown: kbResult.replyMarkdown,
    wayfinderActions: kbResult.wayfinderActions,
    recalledTitles,
    matchedRoutes: kbResult.matchedRoutes.map((route) => route.routePattern),
    billingMode: 'offline_reflex',
    sparkCreditsCharged: 0,
    signInPromptRecommended: kbResult.signInPromptRecommended,
  });
}
