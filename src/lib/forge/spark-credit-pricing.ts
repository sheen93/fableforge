/**
 * Pure isomorphic Spark Credits pricing, pack catalog & trial-wallet policy engine.
 * ZERO server imports — safe for both client UI components and API route handlers.
 */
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
  return null;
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

export function formatSparkCredits(value: number): string {
  const safe = Number.isFinite(value) ? Math.round(value) : 0;
  return safe.toLocaleString('en-US');
}
