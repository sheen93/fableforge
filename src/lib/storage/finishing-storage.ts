import type {
  ForgeFinishingProfile,
  SeriesCraftComparison,
} from '@/lib/types/phase8-finishing-nle.types';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function buildFinishingStorageKey(
  seriesId: string,
  episodePlanId: string
): string {
  return `fableforge_finishing_v1_${seriesId}_${episodePlanId}`;
}

export function buildCraftProofStorageKey(seriesId: string): string {
  return `fableforge_craft_proof_v1_${seriesId}`;
}

export function readLocalFinishingProfile(
  seriesId: string,
  episodePlanId: string
): ForgeFinishingProfile | null {
  if (typeof window === 'undefined' || !seriesId || !episodePlanId) return null;
  try {
    const raw = window.localStorage.getItem(
      buildFinishingStorageKey(seriesId, episodePlanId)
    );
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return null;
    if (
      typeof parsed.series_id !== 'string' ||
      typeof parsed.episode_plan_id !== 'string' ||
      !isRecord(parsed.lut_parameters) ||
      !isRecord(parsed.shot_edit_decisions)
    ) {
      return null;
    }
    return parsed as unknown as ForgeFinishingProfile;
  } catch (err) {
    console.warn('[finishing-storage] failed reading finishing profile:', err);
    return null;
  }
}

export function writeLocalFinishingProfile(profile: ForgeFinishingProfile): void {
  if (typeof window === 'undefined' || !profile.series_id || !profile.episode_plan_id) {
    return;
  }
  try {
    window.localStorage.setItem(
      buildFinishingStorageKey(profile.series_id, profile.episode_plan_id),
      JSON.stringify(profile)
    );
  } catch (err) {
    console.warn('[finishing-storage] failed writing finishing profile:', err);
  }
}

export function readLocalCraftComparisons(
  seriesId: string
): SeriesCraftComparison[] {
  if (typeof window === 'undefined' || !seriesId) return [];
  try {
    const raw = window.localStorage.getItem(buildCraftProofStorageKey(seriesId));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (entry): entry is SeriesCraftComparison =>
        isRecord(entry) &&
        typeof entry.id === 'string' &&
        typeof entry.title === 'string' &&
        typeof entry.raw_gen_image_url === 'string' &&
        typeof entry.crafted_final_image_url === 'string'
    );
  } catch (err) {
    console.warn('[finishing-storage] failed reading craft comparisons:', err);
    return [];
  }
}

export function writeLocalCraftComparisons(
  seriesId: string,
  items: SeriesCraftComparison[]
): void {
  if (typeof window === 'undefined' || !seriesId) return;
  try {
    window.localStorage.setItem(
      buildCraftProofStorageKey(seriesId),
      JSON.stringify(items.slice(0, 48))
    );
  } catch (err) {
    console.warn('[finishing-storage] failed writing craft comparisons:', err);
  }
}
