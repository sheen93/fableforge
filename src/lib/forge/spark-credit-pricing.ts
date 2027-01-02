/**
 * Pure isomorphic Spark Credits pricing, pack catalog & trial-wallet policy engine.
 * ZERO server imports — safe for both client UI components and API route handlers.
 */
import type {
  NidavellirPassType,
  SequenceTopologyMode,
} from '@/lib/types/phase6-odin-bridge.types';
import type {
  SparkCostCalculation,
  SparkCostCalculationInput,
  SparkCreditPack,
  SparkManagedEngineSlug,
  SparkPackSlug,
  TrialPolicyInput,
  TrialPolicyResult,
} from '@/lib/types/spark-credits.types';

export const WELCOME_SPARK_GRANT = 40;
export const ODIN_WATCH_SPARK_COST = 1;
export const ODIN_RESEARCH_SPARK_COST = 2;
export const ODIN_COUNSEL_FREE_DAILY_TURNS = 6;
export const ODIN_COUNSEL_FAST_SPARK_COST = 1;
export const ODIN_COUNSEL_DEEP_SPARK_COST = 2;
export const WORLD_ASSET_STYLIZE_SPARK_COST = 10;

export const NIDAVELLIR_PASS_SPARK_COSTS: Record<NidavellirPassType, number> = {
  parallax_2_5d: 5,
  lipsync_dub: 6,
  upscale_4k: 8,
  masked_inpaint: 14,
  motion_transfer: 15,
};

export function calculateNidavellirPassSparkCost(
  passType: NidavellirPassType
): number {
  return NIDAVELLIR_PASS_SPARK_COSTS[passType] ?? 8;
}

export const CALIBRATED_2027_MANAGED_SPARK_RATES_PER_SEC = {
  vertex_veo_lite_720p_silent: 6,
  vertex_veo_lite_1080p_silent: 9,
  runware_seedance_2_6_flash_720p: 16,
  fal_seedance_flash_1080p: 55,
  kling_1080p_audio_off: 18,
  kling_1080p_audio_on: 32,
} as const;

export const SPARK_CREDIT_PACKS: ReadonlyArray<SparkCreditPack> = [
  {
    slug: 'spark_starter_10',
    label: 'Starter Pack',
    priceCents: 1000,
    priceUsdLabel: '$10',
    credits: 1000,
    bonusLabel: null,
    shotYieldLabel: '~50–66 draft 5s shots',
  },
  {
    slug: 'spark_director_25',
    label: 'Director Pack',
    priceCents: 2500,
    priceUsdLabel: '$25',
    credits: 2750,
    bonusLabel: '+10% Bonus',
    shotYieldLabel: '+10% Bonus · ~137–183 draft shots',
    badgeText: 'Most Popular',
  },
  {
    slug: 'spark_showrunner_50',
    label: 'Showrunner Pack',
    priceCents: 5000,
    priceUsdLabel: '$50',
    credits: 6000,
    bonusLabel: '+20% Bonus',
    shotYieldLabel: '+20% Bonus · ~300–400 draft shots',
    badgeText: 'Best Value',
  },
];

const SPARK_PACK_MAP: Record<SparkPackSlug, SparkCreditPack> = {
  spark_starter_10: SPARK_CREDIT_PACKS[0],
  spark_director_25: SPARK_CREDIT_PACKS[1],
  spark_showrunner_50: SPARK_CREDIT_PACKS[2],
};

export function isValidSparkPackSlug(raw: unknown): raw is SparkPackSlug {
  return (
    typeof raw === 'string' &&
    Object.prototype.hasOwnProperty.call(SPARK_PACK_MAP, raw)
  );
}

export function getSparkCreditPack(slug: unknown): SparkCreditPack | null {
  if (!isValidSparkPackSlug(slug)) return null;
  return SPARK_PACK_MAP[slug];
}

export function normalizeSparkEngineSlug(
  raw: string | null | undefined
): SparkManagedEngineSlug | null {
  const normalized = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (normalized === 'veo' || normalized === 'gemini_veo' || normalized === 'gemini') {
    return 'gemini_veo';
  }
  if (normalized === 'seedance') {
    return 'seedance';
  }
  if (normalized === 'odin_counsel') {
    return 'odin_counsel';
  }
  if (normalized === 'world_asset_stylize' || normalized === 'stylize') {
    return 'world_asset_stylize';
  }
  return null;
}

export function calculateOdinCounselSparkCost(input: {
  gear: 'instant_reflex' | 'fast_flash' | 'deep_think' | 'agentic_tools_multimodal';
  freeManagedTurnsRemaining: number;
  hasByokKey: boolean;
}): { credits: number; billingMode: 'byok' | 'free_daily' | 'spark_credits' | 'offline_reflex' } {
  if (input.gear === 'instant_reflex') {
    return { credits: 0, billingMode: 'offline_reflex' };
  }
  if (input.hasByokKey) {
    return { credits: 0, billingMode: 'byok' };
  }
  if (input.gear === 'fast_flash' && input.freeManagedTurnsRemaining > 0) {
    return { credits: 0, billingMode: 'free_daily' };
  }
  if (input.gear === 'fast_flash') {
    return { credits: ODIN_COUNSEL_FAST_SPARK_COST, billingMode: 'spark_credits' };
  }
  return { credits: ODIN_COUNSEL_DEEP_SPARK_COST, billingMode: 'spark_credits' };
}

interface RateEntry {
  ratePerSecond: number;
  wholesaleUsdPerSecond: number;
  normalizedResolution: string;
  normalizedVariant: string;
}

function resolveSparkRate(input: SparkCostCalculationInput): RateEntry {
  const rawRes = typeof input.resolution === 'string' ? input.resolution.trim().toLowerCase() : '';

  if (input.engineSlug === 'seedance') {
    const isLite = input.variant === 'seedance_lite';
    if (isLite) {
      if (rawRes === '480p') {
        return {
          ratePerSecond: 3,
          wholesaleUsdPerSecond: 0.016,
          normalizedResolution: '480p',
          normalizedVariant: 'seedance_lite',
        };
      }
      if (rawRes === '1080p') {
        return {
          ratePerSecond: 12,
          wholesaleUsdPerSecond: 0.072,
          normalizedResolution: '1080p',
          normalizedVariant: 'seedance_lite',
        };
      }
      return {
        ratePerSecond: 6,
        wholesaleUsdPerSecond: 0.036,
        normalizedResolution: '720p',
        normalizedVariant: 'seedance_lite',
      };
    }

    // seedance_pro
    if (rawRes === '480p') {
      return {
        ratePerSecond: 7,
        wholesaleUsdPerSecond: 0.042,
        normalizedResolution: '480p',
        normalizedVariant: 'seedance_pro',
      };
    }
    if (rawRes === '1080p') {
      return {
        ratePerSecond: 20,
        wholesaleUsdPerSecond: 0.12,
        normalizedResolution: '1080p',
        normalizedVariant: 'seedance_pro',
      };
    }
    return {
      ratePerSecond: 11,
      wholesaleUsdPerSecond: 0.064,
      normalizedResolution: '720p',
      normalizedVariant: 'seedance_pro',
    };
  }

  if (input.engineSlug === 'odin_counsel') {
    const isDeep = rawRes === 'deep_think' || rawRes === 'agentic_tools_multimodal';
    return {
      ratePerSecond: isDeep ? ODIN_COUNSEL_DEEP_SPARK_COST : ODIN_COUNSEL_FAST_SPARK_COST,
      wholesaleUsdPerSecond: isDeep ? 0.015 : 0.002,
      normalizedResolution: isDeep ? 'deep_think' : 'fast_flash',
      normalizedVariant: isDeep ? 'odin_counsel_deep' : 'odin_counsel_fast',
    };
  }

  if (input.engineSlug === 'world_asset_stylize') {
    return {
      ratePerSecond: WORLD_ASSET_STYLIZE_SPARK_COST,
      wholesaleUsdPerSecond: 0.04,
      normalizedResolution: '1024px',
      normalizedVariant: 'world_asset_stylize',
    };
  }

  // gemini_veo (Gemini Omni 1.2 Flash)
  if (rawRes === '360p' || rawRes === '480p') {
    return {
      ratePerSecond: 4,
      wholesaleUsdPerSecond: 0.023,
      normalizedResolution: '360p',
      normalizedVariant: 'gemini_omni_360p',
    };
  }
  if (rawRes === '1080p') {
    return {
      ratePerSecond: 18,
      wholesaleUsdPerSecond: 0.104,
      normalizedResolution: '1080p',
      normalizedVariant: 'gemini_omni_1080p',
    };
  }
  return {
    ratePerSecond: 12,
    wholesaleUsdPerSecond: 0.07,
    normalizedResolution: '720p',
    normalizedVariant: 'gemini_omni_720p',
  };
}

export function calculateShotSparkCost(
  input: SparkCostCalculationInput
): SparkCostCalculation {
  if (input.engineSlug === 'odin_counsel' || input.engineSlug === 'world_asset_stylize') {
    const rate = resolveSparkRate(input);
    return {
      credits: rate.ratePerSecond,
      ratePerSecond: rate.ratePerSecond,
      wholesaleUsdPerSecond: rate.wholesaleUsdPerSecond,
      estimatedWholesaleUsd: Number(rate.wholesaleUsdPerSecond.toFixed(4)),
      clampedDurationSeconds: 1,
      normalizedResolution: rate.normalizedResolution,
      normalizedVariant: rate.normalizedVariant,
    };
  }
  const safeDurationRaw = Number.isFinite(input.durationSeconds)
    ? input.durationSeconds
    : 5;
  const clampedDurationSeconds = Math.min(15, Math.max(3, Math.round(safeDurationRaw)));
  const rate = resolveSparkRate(input);
  const credits = Math.max(1, Math.ceil(rate.ratePerSecond * clampedDurationSeconds));
  const estimatedWholesaleUsd = Number(
    (rate.wholesaleUsdPerSecond * clampedDurationSeconds).toFixed(4)
  );

  return {
    credits,
    ratePerSecond: rate.ratePerSecond,
    wholesaleUsdPerSecond: rate.wholesaleUsdPerSecond,
    estimatedWholesaleUsd,
    clampedDurationSeconds,
    normalizedResolution: rate.normalizedResolution,
    normalizedVariant: rate.normalizedVariant,
  };
}

export const TRIAL_UPGRADE_REASON =
  'Free trial Spark supports Draft renders (Seedance Lite 480p or Gemini 360p up to 5s). Top up any Spark pack to unlock 720p/1080p HD and 10s takes.';

export function validateTrialWalletRenderPolicy(
  input: TrialPolicyInput
): TrialPolicyResult {
  if (input.isCurator || input.lifetimePurchasedCredits > 0) {
    return { allowed: true, upgradeRequired: false };
  }
  if (input.engineSlug === 'odin_counsel' || input.engineSlug === 'world_asset_stylize') {
    return { allowed: true, upgradeRequired: false };
  }

  const duration = Number.isFinite(input.durationSeconds)
    ? Math.round(input.durationSeconds)
    : 5;
  const rawRes = typeof input.resolution === 'string' ? input.resolution.trim().toLowerCase() : '';

  if (duration > 5) {
    return {
      allowed: false,
      upgradeRequired: true,
      reason: TRIAL_UPGRADE_REASON,
    };
  }

  if (input.engineSlug === 'seedance') {
    const isLite = input.variant === 'seedance_lite';
    if (isLite && rawRes === '480p') {
      return { allowed: true, upgradeRequired: false };
    }
    return {
      allowed: false,
      upgradeRequired: true,
      reason: TRIAL_UPGRADE_REASON,
    };
  }

  // gemini_veo
  if (rawRes === '360p') {
    return { allowed: true, upgradeRequired: false };
  }

  return {
    allowed: false,
    upgradeRequired: true,
    reason: TRIAL_UPGRADE_REASON,
  };
}

export interface SequenceSparkCostInput {
  mode: SequenceTopologyMode;
  engineSlug: string;
  totalDurationSeconds: number;
  shotDurations?: ReadonlyArray<number>;
  hasNativeAudio?: boolean;
}

export interface SequenceSparkCostResult {
  credits: number;
  mode: SequenceTopologyMode;
  engineSlug: string;
  billableSeconds: number;
  ratePerSecond: number;
  estimatedWholesaleUsd: number;
  audioSurchargeCredits: number;
  stitchCredits: number;
}

export function calculateSequenceSparkCost(
  input: SequenceSparkCostInput
): SequenceSparkCostResult {
  const normalizedEngine = (input.engineSlug ?? 'seedance').trim().toLowerCase();
  const baseRate =
    normalizedEngine === 'vertex_veo_lite' || normalizedEngine === 'vertex_veo'
      ? input.hasNativeAudio
        ? 12
        : 6
      : normalizedEngine === 'runware' || normalizedEngine === 'seedance_flash'
        ? 16
        : normalizedEngine === 'veo' ||
            normalizedEngine === 'gemini_veo' ||
            normalizedEngine === 'gemini'
          ? 12
          : normalizedEngine === 'kling'
            ? input.hasNativeAudio
              ? 32
              : 18
            : normalizedEngine === 'runway'
              ? 14
              : normalizedEngine === 'luma'
                ? 10
                : normalizedEngine === 'higgsfield' || input.mode === 'magi2_omni_edl'
                  ? 13
                  : 11; // seedance 720p pro baseline
  const wholesalePerSec = Number((baseRate * 0.0058).toFixed(4));
  const sumShotDurations = Array.isArray(input.shotDurations)
    ? input.shotDurations.reduce(
        (acc, d) => acc + (Number.isFinite(d) && d > 0 ? d : 0),
        0
      )
    : 0;
  const rawTotal =
    Number.isFinite(input.totalDurationSeconds) && input.totalDurationSeconds > 0
      ? input.totalDurationSeconds
      : sumShotDurations > 0
        ? sumShotDurations
        : 15;
  const maxDuration =
    input.mode === 'single_pass_edl' || input.mode === 'magi2_omni_edl'
      ? 30
      : input.mode === 'kling_multi_prompt'
        ? 45
        : 60;
  const billableSeconds = Number(
    Math.min(maxDuration, Math.max(3, rawTotal)).toFixed(2)
  );
  const audioMultiplier =
    normalizedEngine === 'kling' ? 1.0 : input.hasNativeAudio ? 1.15 : 1.0;

  if (input.mode === 'atomic_shots') {
    const perShotCredits =
      Array.isArray(input.shotDurations) && input.shotDurations.length > 0
        ? input.shotDurations.reduce((acc, rawDur) => {
            const clamped = Math.min(15, Math.max(3, Math.round(Number.isFinite(rawDur) ? rawDur : 4)));
            return acc + Math.max(1, Math.ceil(clamped * baseRate * audioMultiplier));
          }, 0)
        : Math.max(1, Math.ceil(billableSeconds * baseRate * audioMultiplier));
    return {
      credits: perShotCredits,
      mode: input.mode,
      engineSlug: normalizedEngine,
      billableSeconds,
      ratePerSecond: baseRate,
      estimatedWholesaleUsd: Number((billableSeconds * wholesalePerSec * audioMultiplier).toFixed(4)),
      audioSurchargeCredits: input.hasNativeAudio
        ? Math.max(0, perShotCredits - Math.ceil(billableSeconds * baseRate))
        : 0,
      stitchCredits: 0,
    };
  }

  if (input.mode === 'single_pass_edl' || input.mode === 'magi2_omni_edl') {
    // 10% single-pass coherence efficiency vs separate atomic takes.
    const discountedRate = Number((baseRate * 0.9).toFixed(2));
    const baseCredits = Math.ceil(billableSeconds * discountedRate);
    const totalCredits = Math.max(1, Math.ceil(baseCredits * audioMultiplier));
    return {
      credits: totalCredits,
      mode: input.mode,
      engineSlug: normalizedEngine,
      billableSeconds,
      ratePerSecond: discountedRate,
      estimatedWholesaleUsd: Number((billableSeconds * wholesalePerSec * 0.9 * audioMultiplier).toFixed(4)),
      audioSurchargeCredits: Math.max(0, totalCredits - baseCredits),
      stitchCredits: 0,
    };
  }

  if (input.mode === 'kling_multi_prompt') {
    const effectiveRate = 11;
    const baseCredits = Math.ceil(billableSeconds * effectiveRate);
    const totalCredits = Math.max(1, Math.ceil(baseCredits * audioMultiplier));
    return {
      credits: totalCredits,
      mode: input.mode,
      engineSlug: normalizedEngine,
      billableSeconds,
      ratePerSecond: effectiveRate,
      estimatedWholesaleUsd: Number((billableSeconds * 0.068 * audioMultiplier).toFixed(4)),
      audioSurchargeCredits: Math.max(0, totalCredits - baseCredits),
      stitchCredits: 0,
    };
  }

  // auto_chain_macro: individual wave takes + Room 4 stitch fee (8-12 credits).
  const shotCount =
    Array.isArray(input.shotDurations) && input.shotDurations.length > 0
      ? input.shotDurations.length
      : Math.max(1, Math.ceil(billableSeconds / 4));
  const stitchCredits = shotCount > 6 ? Math.min(16, 8 + (shotCount - 6)) : 8;
  const baseCredits = Math.ceil(billableSeconds * baseRate);
  const audioSurchargeCredits = input.hasNativeAudio
    ? Math.ceil(baseCredits * 0.15)
    : 0;
  return {
    credits: baseCredits + audioSurchargeCredits + stitchCredits,
    mode: input.mode,
    engineSlug: normalizedEngine,
    billableSeconds,
    ratePerSecond: baseRate,
    estimatedWholesaleUsd: Number(
      ((billableSeconds * wholesalePerSec) * audioMultiplier + 0.015).toFixed(4)
    ),
    audioSurchargeCredits,
    stitchCredits,
  };
}

export function formatSparkCredits(value: number): string {
  const safe = Number.isFinite(value) ? Math.round(value) : 0;
  return safe.toLocaleString('en-US');
}
