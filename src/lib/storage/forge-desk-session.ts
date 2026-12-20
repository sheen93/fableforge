import type {
  ForgeDeskSessionState,
  ForgeRoomSlug,
  ForgeTopMode,
} from '@/lib/types/phase11-ultimate-forge-ui.types';

export const FORGE_DESK_SESSION_STORAGE_KEY = 'fableforge_forge_desk_session_v1';

const VALID_ROOMS = new Set<ForgeRoomSlug>([
  'arc',
  'world',
  'shots',
  'finish',
  'publish',
]);

export function normalizeForgeModeParam(
  param?: string | null
): ForgeTopMode | null {
  if (typeof param !== 'string') return null;
  const clean = param.trim().toLowerCase();
  if (clean === 'projects') return 'projects';
  if (clean === 'desk') return 'desk';
  if (clean === 'armory' || clean === 'toolkit') return 'armory';
  if (clean === 'bifrost' || clean === 'engines' || clean === 'byok') {
    return 'bifrost';
  }
  if (clean === 'spark') return 'spark';
  return null;
}

function normalizeNullableString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed.slice(0, 128) : null;
}

function normalizeTopMode(value: unknown): ForgeTopMode {
  return normalizeForgeModeParam(typeof value === 'string' ? value : null) ?? 'desk';
}

function normalizeRoomSlug(value: unknown): ForgeRoomSlug {
  return typeof value === 'string' && VALID_ROOMS.has(value as ForgeRoomSlug)
    ? (value as ForgeRoomSlug)
    : 'shots';
}

export function readForgeDeskSession(): ForgeDeskSessionState | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(FORGE_DESK_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return null;
    }
    const rec = parsed as Record<string, unknown>;
    return {
      lastMode: normalizeTopMode(rec.lastMode),
      lastSeriesId: normalizeNullableString(rec.lastSeriesId),
      lastEpisodePlanId: normalizeNullableString(rec.lastEpisodePlanId),
      lastRoom: normalizeRoomSlug(rec.lastRoom),
      lastShotId: normalizeNullableString(rec.lastShotId),
      updatedAt:
        typeof rec.updatedAt === 'string' && rec.updatedAt.trim().length > 0
          ? rec.updatedAt
          : new Date().toISOString(),
    };
  } catch (err) {
    console.warn('[forge-desk-session] failed reading session state:', err);
    return null;
  }
}

export function writeForgeDeskSession(
  partial: Partial<ForgeDeskSessionState>
): ForgeDeskSessionState | null {
  if (typeof window === 'undefined') return null;
  try {
    const current = readForgeDeskSession();
    const next: ForgeDeskSessionState = {
      lastMode:
        partial.lastMode !== undefined
          ? normalizeTopMode(partial.lastMode)
          : current?.lastMode ?? 'desk',
      lastSeriesId:
        partial.lastSeriesId !== undefined
          ? normalizeNullableString(partial.lastSeriesId)
          : current?.lastSeriesId ?? null,
      lastEpisodePlanId:
        partial.lastEpisodePlanId !== undefined
          ? normalizeNullableString(partial.lastEpisodePlanId)
          : current?.lastEpisodePlanId ?? null,
      lastRoom:
        partial.lastRoom !== undefined
          ? normalizeRoomSlug(partial.lastRoom)
          : current?.lastRoom ?? 'shots',
      lastShotId:
        partial.lastShotId !== undefined
          ? normalizeNullableString(partial.lastShotId)
          : current?.lastShotId ?? null,
      updatedAt: new Date().toISOString(),
    };
    window.localStorage.setItem(
      FORGE_DESK_SESSION_STORAGE_KEY,
      JSON.stringify(next)
    );
    return next;
  } catch (err) {
    console.warn('[forge-desk-session] failed writing session state:', err);
    return null;
  }
}

export function clearForgeDeskSession(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(FORGE_DESK_SESSION_STORAGE_KEY);
  } catch (err) {
    console.warn('[forge-desk-session] failed clearing session state:', err);
  }
}
