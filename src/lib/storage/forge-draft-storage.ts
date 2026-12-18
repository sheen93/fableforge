import type {
  BountyWorldKitHandoff,
  ForgeEpisodePlan,
  ForgeShotCard,
  ForgeWorldAsset,
} from '@/lib/types/phase5-episodic-forge.types';

export interface ForgeDraftSnapshot {
  worldAssets: ForgeWorldAsset[];
  episodePlans: ForgeEpisodePlan[];
  shotCards: ForgeShotCard[];
  updatedAt: string;
}

const DRAFT_KEY_PREFIX = 'fableforge_forge_os_v1_';
const BOUNTY_HANDOFF_KEY = 'fableforge_bounty_kit_handoff_v1';

export function readForgeDraft(seriesId: string): ForgeDraftSnapshot | null {
  if (typeof window === 'undefined' || !seriesId) return null;
  try {
    const raw = window.localStorage.getItem(`${DRAFT_KEY_PREFIX}${seriesId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ForgeDraftSnapshot>;
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      worldAssets: Array.isArray(parsed.worldAssets) ? parsed.worldAssets : [],
      episodePlans: Array.isArray(parsed.episodePlans) ? parsed.episodePlans : [],
      shotCards: Array.isArray(parsed.shotCards) ? parsed.shotCards : [],
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch (err) {
    console.warn('[forge-draft-storage] Failed to read local Forge draft:', err);
    return null;
  }
}

export function writeForgeDraft(
  seriesId: string,
  draft: Omit<ForgeDraftSnapshot, 'updatedAt'>
): void {
  if (typeof window === 'undefined' || !seriesId) return;
  try {
    const payload: ForgeDraftSnapshot = {
      worldAssets: draft.worldAssets,
      episodePlans: draft.episodePlans,
      shotCards: draft.shotCards,
      updatedAt: new Date().toISOString(),
    };
    window.localStorage.setItem(`${DRAFT_KEY_PREFIX}${seriesId}`, JSON.stringify(payload));
  } catch (err) {
    console.warn('[forge-draft-storage] Failed to persist local Forge draft:', err);
  }
}

export function clearForgeDraft(seriesId: string): void {
  if (typeof window === 'undefined' || !seriesId) return;
  try {
    window.localStorage.removeItem(`${DRAFT_KEY_PREFIX}${seriesId}`);
  } catch (err) {
    console.warn('[forge-draft-storage] Failed to clear local Forge draft:', err);
  }
}

export function writeBountyWorldKitHandoff(handoff: BountyWorldKitHandoff): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(BOUNTY_HANDOFF_KEY, JSON.stringify(handoff));
  } catch (err) {
    console.warn('[forge-draft-storage] Failed to write bounty handoff payload:', err);
  }
}

export function readBountyWorldKitHandoff(): BountyWorldKitHandoff | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(BOUNTY_HANDOFF_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<BountyWorldKitHandoff>;
    if (!parsed || typeof parsed !== 'object' || !parsed.seriesId || !parsed.seriesSlug) {
      return null;
    }
    return {
      seriesId: String(parsed.seriesId),
      seriesSlug: String(parsed.seriesSlug),
      seriesTitle: String(parsed.seriesTitle ?? ''),
      requiredAspectRatio: parsed.requiredAspectRatio ?? '16:9',
      worldRulesMarkdown: String(parsed.worldRulesMarkdown ?? ''),
      promptBriefSuggestion: String(parsed.promptBriefSuggestion ?? ''),
      lockedCharacterSeeds: Array.isArray(parsed.lockedCharacterSeeds)
        ? parsed.lockedCharacterSeeds
        : [],
      exportedAt: String(parsed.exportedAt ?? new Date().toISOString()),
    };
  } catch (err) {
    console.warn('[forge-draft-storage] Failed to read bounty handoff payload:', err);
    return null;
  }
}

export function clearBountyWorldKitHandoff(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(BOUNTY_HANDOFF_KEY);
  } catch (err) {
    console.warn('[forge-draft-storage] Failed to clear bounty handoff payload:', err);
  }
}
