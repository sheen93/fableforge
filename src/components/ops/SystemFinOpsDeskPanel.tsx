'use client';

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import {
  Activity,
  AlertCircle,
  BarChart3,
  Check,
  CheckCircle2,
  Cloud,
  Copy,
  Database,
  ExternalLink,
  Eye,
  Loader2,
  Lock,
  Mail,
  RefreshCw,
  Server,
  ShieldAlert,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import { hasCapability } from '@/lib/auth/staff-capabilities';
import { MIGRATION_0010_SQL } from '@/lib/community/reels-and-digest-engine';
import { MIGRATION_0003_SQL } from '@/lib/constants/classes';
import { MIGRATION_0005_SQL } from '@/lib/forge/bible-compiler';
import { MIGRATION_0014_SQL } from '@/lib/forge/ffmpeg-worker-pricing';
import { MIGRATION_0008_SQL } from '@/lib/forge/finishing-look-engine';
import { MIGRATION_0023_SQL } from '@/lib/forge/nidavellir-contract';
import { MIGRATION_0018_SQL } from '@/lib/forge/odin-audio-studio';
import { MIGRATION_0006_SQL } from '@/lib/forge/odin-continuity-auditor';
import { MIGRATION_0019_SQL } from '@/lib/forge/odin-counsel-engine';
import {
  MIGRATION_0016_SQL,
  type OdinKnowledgeRune,
} from '@/lib/forge/odin-directory-guardrails';
import { MIGRATION_0017_SQL } from '@/lib/forge/odin-foundry-cartridge';
import { MIGRATION_0015_SQL } from '@/lib/forge/odin-semantic-linter';
import { MIGRATION_0021_SQL } from '@/lib/forge/odin-sequence-compiler';
import {
  MIGRATION_0022_SQL,
  formatR2VaultMegabytes,
} from '@/lib/forge/r2-vault-contract';
import { MIGRATION_0020_SQL } from '@/lib/odin/app-operations-registry';
import { formatSparkCredits } from '@/lib/forge/spark-credit-pricing';
import { MIGRATION_0004_SQL } from '@/lib/progression/guild-progression';
import { MIGRATION_0009_SQL } from '@/lib/studio-bridge/roster-compiler';
import {
  MIGRATION_0011_SQL,
  MIGRATION_0012_SQL,
  type MigrationHealthMap,
  type SystemFinOpsDeskPanelProps,
} from '@/lib/types/ops-rbac.types';
import type { HookedDigestRunReport } from '@/lib/types/phase10-community-pilots-hooks.types';
import {
  MIGRATION_0013_SPARK_CREDITS_SQL,
  type CuratorSparkFinOpsSnapshot,
  type CuratorSparkRecentHoldRow,
  type CuratorSparkRecentPurchaseRow,
  type SparkPaymentProvider,
} from '@/lib/types/spark-credits.types';
import { MIGRATION_0007_SQL } from '@/lib/xray/timeline-cue-engine';

interface MigrationEntry {
  number: string;
  title: string;
  description: string;
  healthKey: keyof MigrationHealthMap;
  sql: string;
}

interface ActionBanner {
  tone: 'success' | 'error';
  message: string;
}

const MIGRATION_CATALOG: readonly MigrationEntry[] = [
  {
    number: '0003',
    title: 'Class & Governance',
    description: 'Collector, Patron, and Maker ranks plus governance flags.',
    healthKey: 'schema0003Applied',
    sql: MIGRATION_0003_SQL,
  },
  {
    number: '0004',
    title: 'Armory & Bounties',
    description: 'Maker progression, canon bounties, and Armory records.',
    healthKey: 'schema0004Applied',
    sql: MIGRATION_0004_SQL,
  },
  {
    number: '0005',
    title: 'Forge Desk & World Vault',
    description: 'Episodic Show Bibles, world vault lore, and Forge drafts.',
    healthKey: 'schema0005Applied',
    sql: MIGRATION_0005_SQL,
  },
  {
    number: '0006',
    title: 'Eye of Odin & Take Bin',
    description: 'Continuity audits, visual checks, and take bin versioning.',
    healthKey: 'schema0006Applied',
    sql: MIGRATION_0006_SQL,
  },
  {
    number: '0007',
    title: 'ComfyUI Bridge & X-Ray',
    description: 'Timeline cue sync, Bifrost workflows, and X-Ray metadata.',
    healthKey: 'schema0007Applied',
    sql: MIGRATION_0007_SQL,
  },
  {
    number: '0008',
    title: 'Finishing & Craft Proof',
    description: 'Finishing look presets and raw-to-craft authorship logs.',
    healthKey: 'schema0008Applied',
    sql: MIGRATION_0008_SQL,
  },
  {
    number: '0009',
    title: 'Althing & Oathrings',
    description: 'Commercial roster profiles and inbound Oathring project briefs.',
    healthKey: 'schema0009Applied',
    sql: MIGRATION_0009_SQL,
  },
  {
    number: '0010',
    title: 'Vault Reels & Lore',
    description: 'Public reels, Lore Q&A threads, pilots, and digest preferences.',
    healthKey: 'schema0010Applied',
    sql: MIGRATION_0010_SQL,
  },
  {
    number: '0011',
    title: 'Staff RBAC & Audit',
    description: 'Scoped staff role assignments and append-only audit ledger.',
    healthKey: 'schema0011Applied',
    sql: MIGRATION_0011_SQL,
  },
  {
    number: '0012',
    title: 'Bifrost Multi-Engine Mesh',
    description:
      'Expands provider checks for Seedance/Kling/Luma/Hailuo plus config & key health columns.',
    healthKey: 'schema0012Applied',
    sql: MIGRATION_0012_SQL,
  },
  {
    number: '0013',
    title: 'Bifrost Spark Credits',
    description:
      'Pre-paid Spark wallet, hold/refund saga RPCs, webhook idempotency & take billing columns.',
    healthKey: 'schema0013Applied',
    sql: MIGRATION_0013_SPARK_CREDITS_SQL,
  },
  {
    number: '0014',
    title: 'Cloud FFmpeg Episode Renders',
    description:
      'Tracks Cloud Run FFmpeg master .mp4 jobs, Spark holds, 48h R2 download URLs, and SHA-256 digests.',
    healthKey: 'schema0014Applied',
    sql: MIGRATION_0014_SQL,
  },
  {
    number: '0015',
    title: 'Semantic Odin, Per-Character States & Keyframes',
    description:
      'Adds per-character state map, telepathy vocal delivery modes, and Compact I2V prompt density controls.',
    healthKey: 'schema0015Applied',
    sql: MIGRATION_0015_SQL,
  },
  {
    number: '0016',
    title: 'Odin Multimodal Directory & 5-Gate Guardrails',
    description:
      'Active multimodal take autopsies, grounded web research Runes, 5-gate golden evals, and SHA-256 audit ledger.',
    healthKey: 'schema0016Applied',
    sql: MIGRATION_0016_SQL,
  },
  {
    number: '0017',
    title: 'Odin Cortex pgvector & Motion Blueprint Studio',
    description:
      'pgvector 768-dim Shot DNA memory, Visual Motion Blueprints, multi-angle @Element reference sheets, tempo pacing, and take preference pairs.',
    healthKey: 'schema0017Applied',
    sql: MIGRATION_0017_SQL,
  },
  {
    number: '0018',
    title: 'Surgical Video Edit, Voice Lock & A3 Lyria Soundstage',
    description:
      'Stateful video edit lineage, Character Voice Lock profiles, shot A1 audio stems, A3 Lyria OST score controls, and the audio asset ledger.',
    healthKey: 'schema0018Applied',
    sql: MIGRATION_0018_SQL,
  },
  {
    number: '0019',
    title: 'Odin Counsel Chat & Muninn Consent Memory',
    description:
      'Stateful written co-director threads, multi-gear compute telemetry, and explicit consent-gated 768-dim pgvector Muninn memory engrams.',
    healthKey: 'schema0019Applied',
    sql: MIGRATION_0019_SQL,
  },
  {
    number: '0020',
    title: 'Odin Global Platform KB, Per-Project Vaults & Two-Shot Schema',
    description:
      'Global pgvector 768-dim app operations knowledge base, per-project isolated knowledge vaults, thread scope routing columns, and two_shot / medium_close_up widening on forge_shot_cards.shot_type.',
    healthKey: 'schema0020Applied',
    sql: MIGRATION_0020_SQL,
  },
  {
    number: '0021',
    title: 'Sequence Compiler, 2D @Element Stylizer & Graphic Soundstage',
    description:
      '4-mode sequence topologies, 3-panel stylized @Element sheets, anatomy tiers, beat-role VFX envelopes, master spine coverage, silence drops, 2-frame B&W impact flashes, spot-Foley cues, audio policy, static paper texture, and 60s Spark credit hold widening.',
    healthKey: 'schema0021Applied',
    sql: MIGRATION_0021_SQL,
  },
  {
    number: '0022',
    title: 'Sovereign R2 Shot Vault & Orphan Outbox',
    description:
      'Adds private R2 object vault columns and pinning to shot takes, episode auto-prune preferences, and trigger-backed orphan delete outbox cleanup.',
    healthKey: 'schema0022Applied',
    sql: MIGRATION_0022_SQL,
  },
  {
    number: '0023',
    title: 'FinOps Waterfall & Nidavellir Studio Passes',
    description:
      'Adds driving motion slots, keyframe motion vectors, economy waterfall overrides, take pass lineage, extended R2 orphan triggers, Runware/Vertex/Groq provider slugs, MAGI-2 Omni EDL topology, and the Nidavellir GPU render jobs queue.',
    healthKey: 'schema0023Applied',
    sql: MIGRATION_0023_SQL,
  },
];

const SPARK_GRANT_PRESETS: readonly number[] = [40, 250, 1000];
const EMAIL_FORMAT_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const EMPTY_SPARK_SNAPSHOT: CuratorSparkFinOpsSnapshot = {
  schemaApplied: false,
  totalAvailableCredits: 0,
  totalHeldCredits: 0,
  totalCreditsInCirculation: 0,
  spentCredits7d: 0,
  wholesaleCostUsd7d: 0,
  packRevenueCents7d: 0,
  activeHoldsCount: 0,
  readiness: {
    managedGeminiAvailable: false,
    managedSeedanceAvailable: false,
    checkoutConfigured: false,
    webhookConfigured: false,
    paymentProvider: 'none',
    stripeWebhookConfigured: false,
    isSandboxMode: false,
    ffmpegWorkerAvailable: false,
  },
  recentHolds: [],
  recentPurchases: [],
};

const USD_FORMATTER = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const SHORT_DATE_FORMATTER = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

function formatUsd(value: number): string {
  return USD_FORMATTER.format(Number.isFinite(value) ? value : 0);
}

function formatShortTimestamp(iso: string): string {
  const parsedMs = Date.parse(iso);
  if (!Number.isFinite(parsedMs)) {
    return iso;
  }
  return SHORT_DATE_FORMATTER.format(new Date(parsedMs));
}

function formatMediumTagLabel(tag: string): string {
  switch (tag) {
    case '2d_anime':
      return '2D Anime';
    case '2_5d_illustrated':
      return '2.5D Illustrated';
    case '3d_cgi':
      return '3D CGI';
    case 'live_action_cinema':
      return 'Live-Action';
    case 'archival_documentary':
      return 'Archival Doc';
    case 'all':
      return 'All Mediums';
    default:
      return formatToolSlugLabel(tag);
  }
}

function formatEngineShortLabel(slug: string): string {
  if (slug === 'gemini_veo') return 'Gemini Omni';
  if (slug === 'vertex_veo') return 'Vertex Veo Lite';
  if (slug === 'runware') return 'Runware Hub';
  if (slug === 'fal_queue') return 'fal.ai Flash Queue';
  if (slug === 'nidavellir_pass') return 'Nidavellir Studio Pass';
  if (slug === 'seedance') return 'Seedance';
  if (slug === 'ffmpeg_assemble') return 'Cloud FFmpeg Press';
  if (slug === 'keyframe_still') return 'Keyframe Studio';
  if (slug === 'odin_watch') return 'Odin Take Autopsy';
  if (slug === 'odin_research') return 'Odin Web Research';
  if (slug === 'odin_tts') return 'Odin TTS';
  if (slug === 'odin_lyria') return 'Odin Lyria';
  if (slug === 'odin_counsel') return 'Odin Counsel Chat';
  return formatToolSlugLabel(slug);
}

function formatWebhookEventLabel(eventName: string): string {
  if (eventName === 'checkout.session.completed') return 'Spark Pack Checkout';
  if (eventName === 'charge.refunded') return 'Charge Refund';
  if (eventName === 'order_created') return 'Spark Pack Order';
  if (eventName === 'order_refunded') return 'Order Refund';
  return formatToolSlugLabel(eventName);
}

function toSafeNumber(value: unknown, fallback = 0): number {
  const num = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(num) ? num : fallback;
}

function parseSparkHoldRow(raw: unknown): CuratorSparkRecentHoldRow | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return null;
  }
  const rec = raw as Record<string, unknown>;
  if (typeof rec.id !== 'string' || typeof rec.user_id !== 'string') {
    return null;
  }
  const status: CuratorSparkRecentHoldRow['status'] =
    rec.status === 'settled' || rec.status === 'released' ? rec.status : 'held';
  return {
    id: rec.id,
    user_id: rec.user_id,
    engine_slug: typeof rec.engine_slug === 'string' ? rec.engine_slug : 'seedance',
    model_variant: typeof rec.model_variant === 'string' ? rec.model_variant : '',
    resolution: typeof rec.resolution === 'string' ? rec.resolution : '',
    duration_seconds: toSafeNumber(rec.duration_seconds),
    credits_held: Math.max(0, Math.round(toSafeNumber(rec.credits_held))),
    estimated_wholesale_usd: Math.max(0, toSafeNumber(rec.estimated_wholesale_usd)),
    status,
    release_reason: typeof rec.release_reason === 'string' ? rec.release_reason : null,
    created_at: typeof rec.created_at === 'string' ? rec.created_at : '',
    resolved_at: typeof rec.resolved_at === 'string' ? rec.resolved_at : null,
  };
}

function parseSparkPurchaseRow(raw: unknown): CuratorSparkRecentPurchaseRow | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return null;
  }
  const rec = raw as Record<string, unknown>;
  if (typeof rec.event_id !== 'string' || typeof rec.event_name !== 'string') {
    return null;
  }
  return {
    event_id: rec.event_id,
    event_name: rec.event_name,
    user_id: typeof rec.user_id === 'string' ? rec.user_id : null,
    pack_slug: typeof rec.pack_slug === 'string' ? rec.pack_slug : null,
    credits_delta: Math.round(toSafeNumber(rec.credits_delta)),
    amount_cents: Math.max(0, Math.round(toSafeNumber(rec.amount_cents))),
    is_test_mode: Boolean(rec.is_test_mode),
    processed_at: typeof rec.processed_at === 'string' ? rec.processed_at : '',
  };
}

function parseSparkSnapshotPayload(
  parsed: Record<string, unknown>
): CuratorSparkFinOpsSnapshot | null {
  if (typeof parsed.schemaApplied !== 'boolean') {
    return null;
  }
  const rawReadiness =
    typeof parsed.readiness === 'object' &&
    parsed.readiness !== null &&
    !Array.isArray(parsed.readiness)
      ? (parsed.readiness as Record<string, unknown>)
      : {};
  const rawHolds = Array.isArray(parsed.recentHolds) ? parsed.recentHolds : [];
  const rawPurchases = Array.isArray(parsed.recentPurchases)
    ? parsed.recentPurchases
    : [];

  const paymentProvider: SparkPaymentProvider =
    rawReadiness.paymentProvider === 'stripe' ||
    rawReadiness.paymentProvider === 'lemonsqueezy'
      ? rawReadiness.paymentProvider
      : 'none';

  return {
    schemaApplied: parsed.schemaApplied,
    totalAvailableCredits: Math.max(
      0,
      Math.round(toSafeNumber(parsed.totalAvailableCredits))
    ),
    totalHeldCredits: Math.max(0, Math.round(toSafeNumber(parsed.totalHeldCredits))),
    totalCreditsInCirculation: Math.max(
      0,
      Math.round(toSafeNumber(parsed.totalCreditsInCirculation))
    ),
    spentCredits7d: Math.max(0, Math.round(toSafeNumber(parsed.spentCredits7d))),
    wholesaleCostUsd7d: Math.max(0, toSafeNumber(parsed.wholesaleCostUsd7d)),
    packRevenueCents7d: Math.round(toSafeNumber(parsed.packRevenueCents7d)),
    activeHoldsCount: Math.max(0, Math.round(toSafeNumber(parsed.activeHoldsCount))),
    readiness: {
      managedGeminiAvailable: Boolean(rawReadiness.managedGeminiAvailable),
      managedSeedanceAvailable: Boolean(rawReadiness.managedSeedanceAvailable),
      checkoutConfigured: Boolean(rawReadiness.checkoutConfigured),
      webhookConfigured: Boolean(rawReadiness.webhookConfigured),
      paymentProvider,
      stripeWebhookConfigured: Boolean(rawReadiness.stripeWebhookConfigured),
      isSandboxMode: Boolean(rawReadiness.isSandboxMode),
      ffmpegWorkerAvailable: Boolean(rawReadiness.ffmpegWorkerAvailable),
    },
    recentHolds: rawHolds
      .map(parseSparkHoldRow)
      .filter((row): row is CuratorSparkRecentHoldRow => row !== null),
    recentPurchases: rawPurchases
      .map(parseSparkPurchaseRow)
      .filter((row): row is CuratorSparkRecentPurchaseRow => row !== null),
  };
}

function formatToolSlugLabel(slug: string): string {
  return slug
    .replace(/[-_]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((word) => word.length > 0)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

function parseJsonRecord(text: string): Record<string, unknown> | null {
  if (!text) return null;
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return null;
  } catch (err) {
    console.warn('[SystemFinOpsDeskPanel] Non-JSON API response received:', err);
    return null;
  }
}

export function SystemFinOpsDeskPanel({
  session,
  telemetryTools,
  telemetrySeries,
  totalClicks,
  migrationHealth,
  initialDigestReport = null,
  initialSparkFinOps = null,
  initialOdinRunes = [],
  r2VaultHealth,
  phase26RailReadiness,
}: SystemFinOpsDeskPanelProps) {
  const canPreviewDigest = hasCapability(session, 'system:digest_preview');
  const canViewMigrations = hasCapability(session, 'system:migrations');
  const canGrantSparkCredits =
    hasCapability(session, 'system:gpu_finops') ||
    hasCapability(session, 'guild:promote_maker');

  const [sparkSnapshot, setSparkSnapshot] = useState<CuratorSparkFinOpsSnapshot>(
    initialSparkFinOps ?? EMPTY_SPARK_SNAPSHOT
  );
  const [grantEmail, setGrantEmail] = useState('');
  const [grantAmount, setGrantAmount] = useState('250');
  const [grantNote, setGrantNote] = useState('');
  const [isGrantingSpark, setIsGrantingSpark] = useState(false);
  const [isRefreshingSpark, setIsRefreshingSpark] = useState(false);
  const [sparkBanner, setSparkBanner] = useState<ActionBanner | null>(null);

  const [digestReport, setDigestReport] = useState<HookedDigestRunReport | null>(
    initialDigestReport
  );
  const [isDigestRunning, setIsDigestRunning] = useState(false);
  const [digestBanner, setDigestBanner] = useState<ActionBanner | null>(null);

  const [copiedMigration, setCopiedMigration] = useState<string | null>(null);
  const [showAllMigrations, setShowAllMigrations] = useState(false);
  const [migrationBanner, setMigrationBanner] = useState<ActionBanner | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  const [odinRunes, setOdinRunes] = useState<OdinKnowledgeRune[]>(initialOdinRunes);
  const [showAllRunes, setShowAllRunes] = useState(false);
  const [moderatingRuneId, setModeratingRuneId] = useState<string | null>(null);
  const [odinModerationBanner, setOdinModerationBanner] = useState<ActionBanner | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
  }, []);

  const parsedGrantAmount = Number(grantAmount);
  const readinessItems = useMemo(() => {
    const readiness = sparkSnapshot.readiness;
    const provider: SparkPaymentProvider = readiness.paymentProvider ?? 'none';

    const checkoutPill =
      provider === 'stripe'
        ? {
            label: readiness.checkoutConfigured
              ? readiness.isSandboxMode
                ? 'Stripe Checkout · Ready (Sandbox)'
                : 'Stripe Checkout · Live'
              : 'Stripe Checkout · Standby',
            ok: readiness.checkoutConfigured,
          }
        : provider === 'lemonsqueezy'
          ? {
              label: readiness.checkoutConfigured
                ? 'Lemon Squeezy Checkout · Ready'
                : 'Lemon Squeezy Checkout · Standby',
              ok: readiness.checkoutConfigured,
            }
          : {
              label: 'Checkout · Standby',
              ok: false,
            };

    const webhookPill =
      provider === 'stripe'
        ? {
            label: readiness.stripeWebhookConfigured
              ? 'Stripe Webhook · Ready'
              : 'Stripe Webhook · Standby',
            ok: Boolean(readiness.stripeWebhookConfigured),
          }
        : provider === 'lemonsqueezy'
          ? {
              label: readiness.webhookConfigured
                ? 'Lemon Squeezy Webhook · Ready'
                : 'Lemon Squeezy Webhook · Standby',
              ok: readiness.webhookConfigured,
            }
          : {
              label: 'Webhook · Standby',
              ok: false,
            };

    return [
      {
        label: readiness.managedGeminiAvailable
          ? 'Managed Gemini · Ready'
          : 'Managed Gemini · Standby',
        ok: readiness.managedGeminiAvailable,
      },
      {
        label: readiness.managedSeedanceAvailable
          ? 'Managed Seedance · Ready'
          : 'Managed Seedance · Standby',
        ok: readiness.managedSeedanceAvailable,
      },
      checkoutPill,
      webhookPill,
      {
        label: sparkSnapshot.readiness.ffmpegWorkerAvailable
          ? 'Cloud FFmpeg Press · Connected'
          : 'Cloud FFmpeg Press · Standby',
        ok: Boolean(sparkSnapshot.readiness.ffmpegWorkerAvailable),
      },
    ];
  }, [sparkSnapshot.readiness]);

  async function refreshSparkSnapshot(
    options: { silentSuccess?: boolean } = {}
  ): Promise<boolean> {
    setIsRefreshingSpark(true);
    try {
      const res = await fetch('/api/curator/spark-credits', {
        method: 'GET',
        cache: 'no-store',
      });
      const rawText = await res.text();
      const parsed = parseJsonRecord(rawText);

      if (!res.ok || parsed?.ok !== true) {
        const message =
          typeof parsed?.error === 'string' && parsed.error.trim().length > 0
            ? parsed.error
            : 'Unable to refresh live Spark Credits telemetry.';
        if (!options.silentSuccess) {
          setSparkBanner({ tone: 'error', message });
        } else {
          console.warn('[SystemFinOpsDeskPanel] Post-grant snapshot refresh failed:', message);
        }
        return false;
      }

      const nextSnapshot = parseSparkSnapshotPayload(parsed);
      if (!nextSnapshot) {
        if (!options.silentSuccess) {
          setSparkBanner({
            tone: 'error',
            message: 'Received an unexpected Spark Credits telemetry payload.',
          });
        }
        return false;
      }

      setSparkSnapshot(nextSnapshot);
      return true;
    } catch (err) {
      console.error('[SystemFinOpsDeskPanel] Spark snapshot refresh failed:', err);
      if (!options.silentSuccess) {
        setSparkBanner({
          tone: 'error',
          message: 'Network error while refreshing Spark Credits telemetry.',
        });
      }
      return false;
    } finally {
      setIsRefreshingSpark(false);
    }
  }

  async function handleGrantSparkCredits(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canGrantSparkCredits || !sparkSnapshot.schemaApplied || isGrantingSpark) {
      return;
    }

    const trimmedEmail = grantEmail.trim().toLowerCase();
    if (!EMAIL_FORMAT_RE.test(trimmedEmail)) {
      setSparkBanner({
        tone: 'error',
        message: 'Enter a valid target account email address.',
      });
      return;
    }

    const creditsDelta = Math.trunc(Number(grantAmount));
    if (
      !Number.isFinite(creditsDelta) ||
      creditsDelta !== Number(grantAmount) ||
      creditsDelta < 10 ||
      creditsDelta > 10000
    ) {
      setSparkBanner({
        tone: 'error',
        message: 'Grant amount must be a whole number between 10 and 10,000 Spark credits.',
      });
      return;
    }

    const trimmedNote = grantNote.trim();
    if (trimmedNote.length > 240) {
      setSparkBanner({
        tone: 'error',
        message: 'Reason note must be 240 characters or fewer.',
      });
      return;
    }

    setIsGrantingSpark(true);
    setSparkBanner(null);

    try {
      const payload: { email: string; creditsDelta: number; note?: string } = {
        email: trimmedEmail,
        creditsDelta,
      };
      if (trimmedNote.length > 0) {
        payload.note = trimmedNote;
      }

      const res = await fetch('/api/curator/spark-credits', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify(payload),
      });
      const rawText = await res.text();
      const parsed = parseJsonRecord(rawText);

      if (!res.ok || parsed?.ok !== true) {
        const message =
          typeof parsed?.error === 'string' && parsed.error.trim().length > 0
            ? parsed.error
            : 'Unable to grant Spark credits.';
        setSparkBanner({ tone: 'error', message });
        return;
      }

      const grantedDelta = Math.round(toSafeNumber(parsed.creditsDelta, creditsDelta));
      const recipientLabel =
        typeof parsed.targetEmail === 'string' && parsed.targetEmail.trim().length > 0
          ? parsed.targetEmail.trim()
          : trimmedEmail;
      const availableAfter = Math.max(0, Math.round(toSafeNumber(parsed.availableCredits)));
      const heldAfter = Math.max(0, Math.round(toSafeNumber(parsed.heldCredits)));

      setGrantNote('');
      const refreshed = await refreshSparkSnapshot({ silentSuccess: true });
      setSparkBanner({
        tone: 'success',
        message: refreshed
          ? `Granted ${formatSparkCredits(grantedDelta)} ⚡ to ${recipientLabel}. Updated balance: ${formatSparkCredits(availableAfter)} ⚡ available · ${formatSparkCredits(heldAfter)} ⚡ held.`
          : `Granted ${formatSparkCredits(grantedDelta)} ⚡ to ${recipientLabel} (${formatSparkCredits(availableAfter)} ⚡ available). Live totals will refresh on reload.`,
      });
    } catch (err) {
      console.error('[SystemFinOpsDeskPanel] Spark credit grant failed:', err);
      setSparkBanner({
        tone: 'error',
        message: 'Network error while issuing Spark credits.',
      });
    } finally {
      setIsGrantingSpark(false);
    }
  }

  const sortedTools = useMemo(
    () => telemetryTools.slice().sort((a, b) => b.clicks - a.clicks),
    [telemetryTools]
  );

  const sortedSeries = useMemo(
    () => telemetrySeries.slice().sort((a, b) => b.clicks - a.clicks),
    [telemetrySeries]
  );

  const maxToolClicks = useMemo(
    () => sortedTools.reduce((max, row) => Math.max(max, row.clicks), 0),
    [sortedTools]
  );

  const maxSeriesClicks = useMemo(
    () => sortedSeries.reduce((max, row) => Math.max(max, row.clicks), 0),
    [sortedSeries]
  );

  const appliedMigrationsCount = useMemo(
    () =>
      MIGRATION_CATALOG.filter((entry) => Boolean(migrationHealth[entry.healthKey]))
        .length,
    [migrationHealth]
  );

  const pendingMigrationsCount = MIGRATION_CATALOG.length - appliedMigrationsCount;
  const migration0022Entry =
    MIGRATION_CATALOG.find((entry) => entry.number === '0022') ?? null;
  const migration0023Entry =
    MIGRATION_CATALOG.find((entry) => entry.number === '0023') ?? null;
  const r2VaultSnapshot = r2VaultHealth ?? {
    configured: false,
    pendingOutboxCount: 0,
    vaultedTakesCount: 0,
    totalVaultedBytes: 0,
  };
  const railReadiness = phase26RailReadiness ?? {
    runwareHub: false,
    vertexVeoLite: false,
    freeLlmRail: false,
    modalGpuPod: false,
    r2ShotVault: r2VaultSnapshot.configured,
  };
  const computeRailItems = [
    {
      id: 'runware-hub',
      label: 'Runware Hub',
      summary: 'Wholesale multi-shot & cast hub',
      ready: railReadiness.runwareHub,
    },
    {
      id: 'vertex-veo-lite',
      label: 'Vertex Veo Lite',
      summary: 'Silent HD 720p / 1080p workhorse',
      ready: railReadiness.vertexVeoLite,
    },
    {
      id: 'free-llm-rail',
      label: 'Free LLM Rail',
      summary: 'Fast text brain failover',
      ready: railReadiness.freeLlmRail,
    },
    {
      id: 'modal-gpu-pod',
      label: 'Modal GPU Pod',
      summary: 'T4 / L40S studio post-passes',
      ready: railReadiness.modalGpuPod,
    },
    {
      id: 'r2-shot-vault',
      label: 'R2 Shot Vault',
      summary: 'Private zero-egress clip vault',
      ready: railReadiness.r2ShotVault,
    },
  ];
  const readyRailsCount = computeRailItems.filter((item) => item.ready).length;
  const is0022Copied = copiedMigration === '0022';
  const is0023Copied = copiedMigration === '0023';

  async function handlePreviewDigest() {
    if (!canPreviewDigest || isDigestRunning) return;
    setIsDigestRunning(true);
    setDigestBanner(null);

    try {
      const res = await fetch('/api/cron/hooked-digest?dryRun=true', {
        method: 'GET',
        cache: 'no-store',
      });
      const rawText = await res.text();
      const parsed = parseJsonRecord(rawText);

      if (!res.ok || parsed?.ok !== true) {
        const message =
          typeof parsed?.error === 'string' && parsed.error.trim().length > 0
            ? parsed.error
            : 'Unable to run Weekly Creator Digest dry-run preview.';
        setDigestBanner({ tone: 'error', message });
        return;
      }

      const report = parsed as unknown as HookedDigestRunReport;
      setDigestReport(report);
      setDigestBanner({
        tone: 'success',
        message: `Dry-run completed across ${report.evaluatedCreators} creator${report.evaluatedCreators === 1 ? '' : 's'}. No emails were dispatched.`,
      });
    } catch (err) {
      console.error('[SystemFinOpsDeskPanel] Digest preview failed:', err);
      setDigestBanner({
        tone: 'error',
        message: 'Network error while generating Weekly Creator Digest preview.',
      });
    } finally {
      setIsDigestRunning(false);
    }
  }

  async function handleCopyMigrationSql(entry: MigrationEntry) {
    if (!canViewMigrations) return;
    try {
      await navigator.clipboard.writeText(entry.sql);
      setCopiedMigration(entry.number);
      setMigrationBanner({
        tone: 'success',
        message: `Copied migration ${entry.number} (${entry.title}) SQL to clipboard.`,
      });
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null;
        setCopiedMigration((current) => (current === entry.number ? null : current));
      }, 2400);
    } catch (err) {
      console.warn('[SystemFinOpsDeskPanel] Clipboard copy failed:', err);
      setMigrationBanner({
        tone: 'error',
        message: `Clipboard access was denied while copying migration ${entry.number}.`,
      });
    }
  }

  async function handleModerateOdinRune(
    rune: OdinKnowledgeRune,
    action: 'promote_to_global' | 'revert_quarantine'
  ) {
    if (!canViewMigrations || moderatingRuneId) return;
    setModeratingRuneId(rune.id);
    setOdinModerationBanner(null);

    try {
      const res = await fetch('/api/forge/odin/directory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({
          action,
          runeId: rune.id,
        }),
      });
      const rawText = await res.text();
      const parsed = parseJsonRecord(rawText);

      if (!res.ok || parsed?.ok !== true) {
        const message =
          typeof parsed?.error === 'string' && parsed.error.trim().length > 0
            ? parsed.error
            : action === 'promote_to_global'
              ? 'Unable to promote Rune to Global Canon.'
              : 'Unable to quarantine Rune.';
        setOdinModerationBanner({ tone: 'error', message });
        return;
      }

      const returnedRune =
        typeof parsed.rune === 'object' &&
        parsed.rune !== null &&
        !Array.isArray(parsed.rune)
          ? (parsed.rune as unknown as OdinKnowledgeRune)
          : null;

      setOdinRunes((prev) => {
        if (returnedRune && typeof returnedRune.id === 'string') {
          if (returnedRune.id === rune.id) {
            return prev.map((item) => (item.id === rune.id ? returnedRune : item));
          }
          return [
            returnedRune,
            ...prev.filter((item) => item.id !== returnedRune.id),
          ];
        }
        return prev.map((item) => {
          if (item.id !== rune.id) return item;
          if (action === 'promote_to_global') {
            return {
              ...item,
              scope: 'global',
              status: 'active',
              quarantine_reason: null,
              updated_at: new Date().toISOString(),
            };
          }
          return {
            ...item,
            status: 'quarantined',
            updated_at: new Date().toISOString(),
          };
        });
      });

      setOdinModerationBanner({
        tone: 'success',
        message:
          action === 'promote_to_global'
            ? `Promoted "${rune.title}" to Global Canon.`
            : `Quarantined "${rune.title}".`,
      });
    } catch (err) {
      console.error('[SystemFinOpsDeskPanel] Odin Rune moderation failed:', err);
      setOdinModerationBanner({
        tone: 'error',
        message: 'Network error while updating Odin Rune status.',
      });
    } finally {
      setModeratingRuneId(null);
    }
  }

  return (
    <div className="space-y-3 sm:space-y-6 min-w-0">
      <section
        aria-label="System and FinOps Summary"
        data-primary-work-stage="true"
        className="grid grid-cols-1 min-[420px]:grid-cols-3 gap-1.5 sm:gap-3 min-w-0"
      >
        <div className="min-w-0 rounded-xl sm:rounded-2xl border border-[#E2DFD7] bg-white p-2.5 sm:p-4">
          <div className="flex items-center justify-between gap-1.5">
            <p className="text-[11px] sm:text-xs font-medium uppercase tracking-[0.04em] sm:tracking-[0.08em] text-[#57534E] leading-tight">
              <span className="sm:hidden">Clicks</span>
              <span className="hidden sm:inline">Total Outbound Clicks</span>
            </p>
            <Activity className="hidden h-4 w-4 text-[#C84B31] sm:block" aria-hidden="true" />
          </div>
          <p className="mt-1 sm:mt-2 text-lg sm:text-3xl font-semibold text-[#191817] tabular-nums">
            {totalClicks.toLocaleString('en-US')}
          </p>
          <p className="mt-1 hidden text-xs text-[#57534E] sm:block">
            Tracked via /api/out affiliate redirects
          </p>
        </div>

        <div className="min-w-0 rounded-xl sm:rounded-2xl border border-[#E2DFD7] bg-white p-2.5 sm:p-4">
          <div className="flex items-center justify-between gap-1.5">
            <p className="text-[11px] sm:text-xs font-medium uppercase tracking-[0.04em] sm:tracking-[0.08em] text-[#57534E] leading-tight">
              <span className="sm:hidden">Schema</span>
              <span className="hidden sm:inline">Schema Health</span>
            </p>
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${
                pendingMigrationsCount > 0 ? 'bg-[#C84B31]' : 'bg-[#3B6E5C]'
              }`}
              aria-hidden="true"
            />
          </div>
          <p className="mt-1 sm:mt-2 text-lg sm:text-3xl font-semibold text-[#191817] tabular-nums">
            {appliedMigrationsCount}/{MIGRATION_CATALOG.length}
          </p>
          <p className="mt-1 hidden text-xs text-[#57534E] sm:block">
            {pendingMigrationsCount === 0
              ? 'All tracked migrations applied'
              : `${pendingMigrationsCount} migration${pendingMigrationsCount === 1 ? '' : 's'} pending`}
          </p>
        </div>

        <div className="min-w-0 rounded-xl sm:rounded-2xl border border-[#E2DFD7] bg-white p-2.5 sm:p-4">
          <div className="flex items-center justify-between gap-1.5">
            <p className="text-[11px] sm:text-xs font-medium uppercase tracking-[0.04em] sm:tracking-[0.08em] text-[#57534E] leading-tight">
              <span className="sm:hidden">Digest</span>
              <span className="hidden sm:inline">Digest Delivery Status</span>
            </p>
            <Mail className="hidden h-4 w-4 text-[#57534E] sm:block" aria-hidden="true" />
          </div>
          <p className="mt-1 sm:mt-2 text-xs leading-tight sm:text-xl font-semibold text-[#191817] break-words">
            {digestReport
              ? digestReport.resendConfigured
                ? 'Provider Ready'
                : 'Dry-Run Standby'
              : 'Not Previewed'}
          </p>
          <p className="mt-1 hidden text-xs text-[#57534E] sm:block">
            Weekly Creator Digest previewer
          </p>
        </div>
      </section>

      <section
        aria-label="Bifrost Spark Credits FinOps and Margin"
        className="space-y-3.5 sm:space-y-5 rounded-2xl border border-[#E2DFD7] bg-white p-3.5 sm:p-5 min-w-0"
      >
        <div className="flex flex-col gap-3 border-b border-[#E2DFD7] pb-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Zap className="h-4 w-4 text-[#C84B31]" aria-hidden="true" />
              <h2 className="text-base font-semibold text-[#191817]">
                Bifrost Spark Credits · FinOps &amp; Margin
              </h2>
            </div>
            <p className="mt-1 text-xs text-[#6E6A63]">
              Pre-paid Spark treasury balance, 7-day render burn, estimated wholesale spend, pack revenue, and bonus grants.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <span className="inline-flex min-h-[44px] items-center rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-3.5 text-xs font-semibold text-[#191817] tabular-nums">
              {sparkSnapshot.activeHoldsCount} Active Hold
              {sparkSnapshot.activeHoldsCount === 1 ? '' : 's'}
            </span>
            <button
              type="button"
              onClick={() => {
                void refreshSparkSnapshot();
              }}
              disabled={isRefreshingSpark}
              className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-[#E2DFD7] bg-white px-4 text-xs font-semibold text-[#191817] transition hover:bg-[#ECE9E1] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isRefreshingSpark ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{isRefreshingSpark ? 'Refreshing...' : 'Refresh'}</span>
            </button>
          </div>
        </div>

        {!sparkSnapshot.schemaApplied && (
          <div className="flex items-start gap-2.5 rounded-xl border border-[#C84B31]/25 bg-[#FBF1EE] px-4 py-3 text-xs leading-relaxed text-[#191817]">
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0 text-[#C84B31]"
              aria-hidden="true"
            />
            <span className="min-w-0">
              Migration 0013 is pending. Copy and apply Migration 0013 in the Unified Postgres Migration Health Ledger below to activate Spark Credit wallets, holds, and bonus grants.
            </span>
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 min-w-0">
          <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-4">
            <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-[#57534E]">
              Total Spark in Circulation
            </p>
            <p className="mt-2 text-2xl font-semibold text-[#191817] tabular-nums">
              {formatSparkCredits(sparkSnapshot.totalCreditsInCirculation)} ⚡
            </p>
            <p className="mt-1 text-xs text-[#57534E] tabular-nums">
              {formatSparkCredits(sparkSnapshot.totalAvailableCredits)} available ·{' '}
              {formatSparkCredits(sparkSnapshot.totalHeldCredits)} held
            </p>
          </div>

          <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-4">
            <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-[#57534E]">
              7-Day Spark Burned
            </p>
            <p className="mt-2 text-2xl font-semibold text-[#191817] tabular-nums">
              {formatSparkCredits(sparkSnapshot.spentCredits7d)} ⚡
            </p>
            <p className="mt-1 text-xs text-[#57534E]">
              Settled renders (last 7 days)
            </p>
          </div>

          <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-4">
            <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-[#57534E]">
              Est. 7-Day Wholesale Cost
            </p>
            <p className="mt-2 text-2xl font-semibold text-[#191817] tabular-nums">
              {formatUsd(sparkSnapshot.wholesaleCostUsd7d)}
            </p>
            <p className="mt-1 text-xs text-[#57534E]">
              Estimated provider render cost
            </p>
          </div>

          <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-4">
            <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-[#57534E]">
              7-Day Pack Revenue
            </p>
            <p className="mt-2 text-2xl font-semibold text-[#191817] tabular-nums">
              {formatUsd(sparkSnapshot.packRevenueCents7d / 100)}
            </p>
            <p className="mt-1 text-xs text-[#57534E]">
              Net of refunds (last 7 days)
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] px-4 py-3">
          <span className="mr-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#57534E]">
            Rail Readiness
          </span>
          {readinessItems.map((item) => (
            <span
              key={item.label}
              className={`inline-flex max-w-full items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold leading-snug ${
                item.ok
                  ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                  : 'border-[#E2DFD7] bg-[#ECE9E1] text-[#57534E]'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                  item.ok ? 'bg-[#3B6E5C]' : 'bg-[#57534E]'
                }`}
                aria-hidden="true"
              />
              <span>{item.label}</span>
            </span>
          ))}
        </div>

        <div className="space-y-3 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-4 min-w-0">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-[#191817]">
              Grant Bonus / Test Spark Credits
            </h3>
            <p className="mt-0.5 text-xs text-[#57534E]">
              Issue bonus or test Spark credits directly to any creator wallet (10–10,000 ⚡ per grant).
            </p>
          </div>

          {!canGrantSparkCredits ? (
            <div className="flex items-center gap-2 rounded-xl border border-[#E2DFD7] bg-[#ECE9E1]/60 px-4 py-3 text-xs text-[#57534E]">
              <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                Read-only view. Your staff role cannot issue bonus or test Spark Credit grants.
              </span>
            </div>
          ) : (
            <form onSubmit={handleGrantSparkCredits} className="space-y-4 min-w-0">
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 min-w-0">
                <div className="min-w-0 space-y-1.5">
                  <label
                    htmlFor="spark-grant-email"
                    className="block text-xs font-semibold text-[#191817]"
                  >
                    Target Account Email
                  </label>
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <input
                      id="spark-grant-email"
                      type="email"
                      required
                      value={grantEmail}
                      onChange={(e) => setGrantEmail(e.target.value)}
                      placeholder="creator@example.com"
                      disabled={!sparkSnapshot.schemaApplied || isGrantingSpark}
                      className="min-h-[44px] w-full min-w-0 flex-1 rounded-xl border border-[#E2DFD7] bg-[#ECE9E1] px-3.5 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (session.email) {
                          setGrantEmail(session.email);
                        }
                      }}
                      disabled={
                        !session.email || !sparkSnapshot.schemaApplied || isGrantingSpark
                      }
                      className="inline-flex min-h-[44px] shrink-0 items-center justify-center whitespace-nowrap rounded-full border border-[#E2DFD7] bg-white px-4 text-xs font-semibold text-[#191817] transition hover:bg-[#ECE9E1] disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      Use my email
                    </button>
                  </div>
                </div>

                <div className="min-w-0 space-y-1.5">
                  <label
                    htmlFor="spark-grant-amount"
                    className="block text-xs font-semibold text-[#191817]"
                  >
                    Spark Credit Amount (10–10,000)
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    {SPARK_GRANT_PRESETS.map((preset) => {
                      const isSelected = parsedGrantAmount === preset;
                      return (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setGrantAmount(String(preset))}
                          disabled={!sparkSnapshot.schemaApplied || isGrantingSpark}
                          className={`inline-flex min-h-[44px] items-center justify-center whitespace-nowrap rounded-full border px-3.5 text-xs font-semibold tabular-nums transition disabled:cursor-not-allowed disabled:opacity-45 ${
                            isSelected
                              ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                              : 'border-[#E2DFD7] bg-[#ECE9E1] text-[#191817] hover:bg-white'
                          }`}
                        >
                          {formatSparkCredits(preset)} ⚡
                        </button>
                      );
                    })}
                    <input
                      id="spark-grant-amount"
                      type="number"
                      min={10}
                      max={10000}
                      step={1}
                      required
                      value={grantAmount}
                      onChange={(e) => setGrantAmount(e.target.value)}
                      disabled={!sparkSnapshot.schemaApplied || isGrantingSpark}
                      className="min-h-[44px] w-28 min-w-[6.5rem] flex-1 rounded-xl border border-[#E2DFD7] bg-[#ECE9E1] px-3.5 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] tabular-nums focus:border-[#191817] focus:bg-white focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                    />
                  </div>
                </div>
              </div>

              <div className="min-w-0 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="spark-grant-note"
                    className="block text-xs font-semibold text-[#191817]"
                  >
                    Reason Note (optional)
                  </label>
                  <span className="text-[11px] text-[#57534E] tabular-nums">
                    {grantNote.length}/240
                  </span>
                </div>
                <input
                  id="spark-grant-note"
                  type="text"
                  maxLength={240}
                  value={grantNote}
                  onChange={(e) => setGrantNote(e.target.value)}
                  placeholder="e.g., QA render smoke test or creator support credit"
                  disabled={!sparkSnapshot.schemaApplied || isGrantingSpark}
                  className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#ECE9E1] px-3.5 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-[#57534E]">
                  Bonus grants are logged as curator adjustments and do not inflate paid pack revenue.
                </p>
                <button
                  type="submit"
                  disabled={!sparkSnapshot.schemaApplied || isGrantingSpark}
                  className="inline-flex min-h-[44px] w-full max-w-full items-center justify-center gap-2 rounded-full bg-[#191817] px-5 py-2 text-center text-xs font-semibold leading-snug text-[#FAF9F6] transition hover:bg-[#2E2C29] disabled:cursor-not-allowed disabled:opacity-45 sm:w-auto"
                >
                  {isGrantingSpark ? (
                    <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
                  ) : (
                    <Zap className="h-4 w-4 shrink-0" aria-hidden="true" />
                  )}
                  <span>
                    {isGrantingSpark
                      ? 'Granting Spark...'
                      : 'Grant Bonus / Test Spark Credits'}
                  </span>
                </button>
              </div>
            </form>
          )}

          {sparkBanner && (
            <div
              role="status"
              className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-sm ${
                sparkBanner.tone === 'success'
                  ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                  : 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#A63A22]'
              }`}
            >
              {sparkBanner.tone === 'success' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span className="min-w-0 break-words">{sparkBanner.message}</span>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 min-w-0">
          <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-4 space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-[#57534E]">
              Recent Spark Holds (Latest 10)
            </h3>
            {sparkSnapshot.recentHolds.length === 0 ? (
              <p className="text-xs text-[#57534E]">
                No managed render holds have been recorded yet.
              </p>
            ) : (
              <ul className="divide-y divide-[#E2DFD7]">
                {sparkSnapshot.recentHolds.map((hold) => (
                  <li key={hold.id} className="min-w-0 py-2.5 first:pt-0 last:pb-0">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#191817]">
                        {formatEngineShortLabel(hold.engine_slug)} · {hold.resolution} ·{' '}
                        {hold.duration_seconds}s
                      </span>
                      <span
                        className={`inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold capitalize ${
                          hold.status === 'settled'
                            ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                            : hold.status === 'released'
                              ? 'border-[#E2DFD7] bg-[#ECE9E1] text-[#57534E]'
                              : 'border-[#C84B31]/30 bg-[#FBF1EE] text-[#A63A22]'
                        }`}
                      >
                        {hold.status}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#57534E] tabular-nums">
                      <span>
                        {formatSparkCredits(hold.credits_held)} ⚡ · est.{' '}
                        {formatUsd(hold.estimated_wholesale_usd)}
                        {hold.release_reason ? ` · ${hold.release_reason}` : ''}
                      </span>
                      <span>{formatShortTimestamp(hold.created_at)}</span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-4 space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-[#57534E]">
              Recent Pack Events (Latest 10)
            </h3>
            {sparkSnapshot.recentPurchases.length === 0 ? (
              <p className="text-xs text-[#57534E]">
                No Spark pack purchase or refund events have been recorded yet.
              </p>
            ) : (
              <ul className="divide-y divide-[#E2DFD7]">
                {sparkSnapshot.recentPurchases.map((ev) => {
                  const isRefund =
                    ev.event_name === 'order_refunded' ||
                    ev.event_name === 'charge.refunded';
                  const signedCents = isRefund ? -ev.amount_cents : ev.amount_cents;
                  return (
                    <li
                      key={ev.event_id}
                      className="min-w-0 py-2.5 first:pt-0 last:pb-0"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                          <span className="text-xs font-semibold text-[#191817]">
                            {formatWebhookEventLabel(ev.event_name)}
                          </span>
                          {ev.pack_slug && (
                            <span className="text-xs text-[#57534E]">
                              · {formatToolSlugLabel(ev.pack_slug)}
                            </span>
                          )}
                          {ev.is_test_mode && (
                            <span className="inline-flex items-center rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-2 py-0.5 text-[10px] font-semibold text-[#57534E]">
                              Test
                            </span>
                          )}
                        </div>
                        <span
                          className={`shrink-0 text-xs font-semibold tabular-nums ${
                            isRefund ? 'text-[#A63A22]' : 'text-[#3B6E5C]'
                          }`}
                        >
                          {formatUsd(signedCents / 100)}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#57534E] tabular-nums">
                        <span>
                          {ev.credits_delta >= 0 ? '+' : ''}
                          {formatSparkCredits(ev.credits_delta)} ⚡
                        </span>
                        <span>{formatShortTimestamp(ev.processed_at)}</span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      </section>

      <section
        aria-label="Compute Rail Readiness"
        className="space-y-3 sm:space-y-4 rounded-2xl border border-[#E2DFD7] bg-white p-3.5 sm:p-5 min-w-0"
      >
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E2DFD7] pb-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Server className="h-4 w-4 shrink-0 text-[#C84B31]" aria-hidden="true" />
              <h2 className="text-base font-semibold text-[#191817]">
                Compute Rail Readiness
              </h2>
            </div>
            <p className="mt-1 text-xs text-[#6E6A63]">
              Boolean readiness across the Twin-Rail Economy Waterfall, failover text brain, serverless GPU passes, and private shot vault.
            </p>
          </div>
          <span
            className={`inline-flex min-h-[44px] shrink-0 items-center rounded-full border px-3.5 text-xs font-semibold tabular-nums ${
              readyRailsCount === computeRailItems.length
                ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                : 'border-[#E2DFD7] bg-[#ECE9E1] text-[#191817]'
            }`}
          >
            {readyRailsCount}/{computeRailItems.length} Ready
          </span>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5 min-w-0">
          {computeRailItems.map((item) => (
            <div
              key={item.id}
              className={`flex min-h-[44px] min-w-0 flex-col justify-between gap-2 rounded-xl border px-3.5 py-3 ${
                item.ready
                  ? 'border-[#3B6E5C]/30 bg-[#E6EFEA]'
                  : 'border-[#E2DFD7] bg-[#FAF9F6]'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                <span className="text-xs font-semibold text-[#191817] leading-snug">
                  {item.label}
                </span>
                <span
                  className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                    item.ready
                      ? 'border-[#3B6E5C]/30 bg-white/80 text-[#3B6E5C]'
                      : 'border-[#E2DFD7] bg-[#ECE9E1] text-[#57534E]'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                      item.ready ? 'bg-[#3B6E5C]' : 'bg-[#57534E]'
                    }`}
                    aria-hidden="true"
                  />
                  <span>{item.ready ? 'Ready' : 'Standby'}</span>
                </span>
              </div>
              <p className="text-[11px] leading-snug text-[#57534E]">
                {item.summary}
              </p>
            </div>
          ))}
        </div>

        {!migrationHealth.schema0023Applied && (
          <div className="flex flex-col gap-3 rounded-xl border border-[#C84B31]/25 bg-[#FBF1EE] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2.5 text-xs leading-relaxed text-[#191817] min-w-0">
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0 text-[#C84B31]"
                aria-hidden="true"
              />
              <span className="min-w-0">
                Migration 0023 is pending. Apply it in the Postgres Migration Health Ledger below to persist economy waterfall overrides, motion vectors, take pass lineage, and Nidavellir GPU render jobs.
              </span>
            </div>
            {migration0023Entry && canViewMigrations ? (
              <button
                type="button"
                onClick={() => handleCopyMigrationSql(migration0023Entry)}
                className={`inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full border px-4 py-2 text-xs font-semibold transition ${
                  is0023Copied
                    ? 'border-[#3B6E5C]/40 bg-[#E6EFEA] text-[#3B6E5C]'
                    : 'border-[#E2DFD7] bg-white text-[#191817] hover:bg-[#ECE9E1]'
                }`}
              >
                {is0023Copied ? (
                  <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                )}
                <span>{is0023Copied ? 'Copied 0023 SQL' : 'Copy 0023 SQL'}</span>
              </button>
            ) : null}
          </div>
        )}
      </section>

      <section
        aria-label="Affiliate Redirect Telemetry"
        className="space-y-3 sm:space-y-4 rounded-2xl border border-[#E2DFD7] bg-white p-3.5 sm:p-5 min-w-0"
      >
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E2DFD7] pb-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-[#C84B31]" aria-hidden="true" />
              <h2 className="text-base font-semibold text-[#191817]">
                /api/out Affiliate Telemetry
              </h2>
            </div>
            <p className="mt-1 text-xs text-[#6E6A63]">
              Aggregate outbound tool and series referral clicks with proportional share bars.
            </p>
          </div>
          <span className="inline-flex items-center rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-3 py-1 text-xs font-semibold text-[#191817] tabular-nums">
            {totalClicks.toLocaleString('en-US')} total clicks
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 min-w-0">
          <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-4">
            <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-[#57534E]">
              Top Clicked Tools
            </h3>
            {sortedTools.length === 0 ? (
              <p className="mt-4 text-xs text-[#57534E]">
                No affiliate tool clicks have been recorded yet.
              </p>
            ) : (
              <ul className="mt-3 space-y-3">
                {sortedTools.map((row) => {
                  const pct =
                    maxToolClicks > 0
                      ? Math.max(4, Math.round((row.clicks / maxToolClicks) * 100))
                      : 0;
                  return (
                    <li key={row.toolSlug} className="min-w-0 space-y-1.5">
                      <div className="flex items-center justify-between gap-3 text-sm">
                        <span className="truncate font-medium text-[#191817]">
                          {formatToolSlugLabel(row.toolSlug)}
                        </span>
                        <span className="shrink-0 font-semibold text-[#191817] tabular-nums">
                          {row.clicks.toLocaleString('en-US')}
                        </span>
                      </div>
                      <div
                        className="h-1.5 w-full overflow-hidden rounded-full bg-[#ECE9E1]"
                        aria-hidden="true"
                      >
                        <div
                          className="h-full rounded-full bg-[#C84B31] transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-4">
            <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-[#57534E]">
              Top Clicked Series
            </h3>
            {sortedSeries.length === 0 ? (
              <p className="mt-4 text-xs text-[#57534E]">
                No series-attributed referral clicks have been recorded yet.
              </p>
            ) : (
              <ul className="mt-3 space-y-3">
                {sortedSeries.map((row) => {
                  const pct =
                    maxSeriesClicks > 0
                      ? Math.max(4, Math.round((row.clicks / maxSeriesClicks) * 100))
                      : 0;
                  return (
                    <li key={row.seriesId} className="min-w-0 space-y-1.5">
                      <div className="flex items-center justify-between gap-3 text-sm">
                        <Link
                          href={`/series/${row.seriesSlug}`}
                          className="inline-flex min-h-[44px] min-w-0 items-center gap-1.5 py-2 font-medium text-[#191817] underline decoration-[#E2DFD7] underline-offset-2 hover:text-[#3B6E5C]"
                        >
                          <span className="truncate">{row.seriesTitle}</span>
                          <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                        </Link>
                        <span className="shrink-0 font-semibold text-[#191817] tabular-nums">
                          {row.clicks.toLocaleString('en-US')}
                        </span>
                      </div>
                      <div
                        className="h-1.5 w-full overflow-hidden rounded-full bg-[#ECE9E1]"
                        aria-hidden="true"
                      >
                        <div
                          className="h-full rounded-full bg-[#C84B31] transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      </section>

      <section
        aria-label="Weekly Creator Digest Dry-Run Previewer"
        className="space-y-3 sm:space-y-4 rounded-2xl border border-[#E2DFD7] bg-white p-3.5 sm:p-5 min-w-0"
      >
        <div className="flex flex-col gap-3 border-b border-[#E2DFD7] pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Mail className="h-4 w-4 text-[#191817]" aria-hidden="true" />
              <h2 className="text-base font-semibold text-[#191817]">
                Weekly Creator Digest Dry-Run Previewer
              </h2>
            </div>
            <p className="mt-1 text-xs text-[#6E6A63]">
              Evaluate opted-in creators and inspect their 7-day metric summaries without sending live emails.
            </p>
          </div>

          <button
            type="button"
            onClick={handlePreviewDigest}
            disabled={!canPreviewDigest || isDigestRunning}
            className="inline-flex min-h-[44px] w-full max-w-full items-center justify-center gap-2 whitespace-nowrap rounded-full bg-[#191817] px-5 py-2 text-center text-xs font-semibold leading-snug text-[#FAF9F6] transition hover:bg-[#2E2C29] disabled:cursor-not-allowed disabled:opacity-45 sm:w-auto"
          >
            {isDigestRunning ? (
              <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
            ) : (
              <Mail className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            {isDigestRunning ? (
              <span>Running Preview...</span>
            ) : (
              <>
                <span className="sm:hidden">Preview Weekly Digest</span>
                <span className="hidden sm:inline">
                  Preview Weekly Creator Digest (Dry Run)
                </span>
              </>
            )}
          </button>
        </div>

        {!canPreviewDigest && (
          <div className="flex items-center gap-2 rounded-xl border border-[#E2DFD7] bg-[#ECE9E1]/60 px-4 py-3 text-xs text-[#57534E]">
            <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              Read-only view. Your staff role cannot trigger Weekly Creator Digest dry runs.
            </span>
          </div>
        )}

        {digestBanner && (
          <div
            role="status"
            className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-sm ${
              digestBanner.tone === 'success'
                ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                : 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#A63A22]'
            }`}
          >
            {digestBanner.tone === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span className="min-w-0 break-words">{digestBanner.message}</span>
          </div>
        )}

        {digestReport ? (
          <div className="space-y-4 min-w-0">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 min-w-0">
              <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] px-3.5 py-2.5">
                <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-[#57534E]">
                  Evaluated Creators
                </p>
                <p className="mt-1 text-xl font-semibold text-[#191817] tabular-nums">
                  {digestReport.evaluatedCreators}
                </p>
              </div>
              <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] px-3.5 py-2.5">
                <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-[#57534E]">
                  Queued / Previewed
                </p>
                <p className="mt-1 text-xl font-semibold text-[#191817] tabular-nums">
                  {digestReport.queuedOrSentCount}
                </p>
              </div>
              <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] px-3.5 py-2.5">
                <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-[#57534E]">
                  Skipped
                </p>
                <p className="mt-1 text-xl font-semibold text-[#191817] tabular-nums">
                  {digestReport.skippedCount}
                </p>
              </div>
              <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] px-3.5 py-2.5">
                <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-[#57534E]">
                  Email Provider
                </p>
                <p className="mt-1 text-sm font-semibold text-[#191817]">
                  {digestReport.resendConfigured
                    ? 'Resend Configured'
                    : 'Not Configured (Dry Run)'}
                </p>
              </div>
            </div>

            {!digestReport.schema0010Applied && (
              <div className="rounded-xl border border-[#C84B31]/25 bg-[#FBF1EE] px-4 py-3 text-xs text-[#191817]">
                Migration 0010 is pending, so digest opt-out logs and community tables are summarized in degraded mode.
              </div>
            )}

            {digestReport.previews.length === 0 ? (
              <p className="rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] px-4 py-6 text-center text-xs text-[#57534E]">
                No opted-in creators were queued in this dry-run snapshot.
              </p>
            ) : (
              <div className="space-y-3">
                {digestReport.previews.map((preview) => (
                  <article
                    key={`${preview.creatorHandle}-${preview.subject}`}
                    className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-sm font-semibold text-[#191817] break-words">
                          {preview.creatorDisplayName}{' '}
                          <span className="font-normal text-[#57534E]">
                            @{preview.creatorHandle}
                          </span>
                        </p>
                        <p className="text-xs font-medium text-[#191817] break-words">
                          Subject: {preview.subject}
                        </p>
                      </div>
                      <span
                        className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                          preview.deliveryMode === 'resend_live'
                            ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                            : 'border-[#E2DFD7] bg-[#ECE9E1] text-[#57534E]'
                        }`}
                      >
                        {preview.deliveryMode === 'resend_live' ? 'Live Send' : 'Dry Run'}
                      </span>
                    </div>

                    <div className="rounded-lg border border-[#E2DFD7] bg-white p-3">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                        7-Day Digest HTML Summary
                      </p>
                      <p className="mt-1.5 text-xs leading-relaxed text-[#191817] tabular-nums">
                        This week @{preview.creatorHandle} logged{' '}
                        <span className="font-semibold">{preview.metrics.affiliateClicks7d}</span>{' '}
                        tool clicks,{' '}
                        <span className="font-semibold">{preview.metrics.endorsements7d}</span>{' '}
                        craft endorsements,{' '}
                        <span className="font-semibold">{preview.metrics.newSubscribers7d}</span>{' '}
                        new followers,{' '}
                        <span className="font-semibold">{preview.metrics.lorePosts7d}</span>{' '}
                        Lore Q&amp;A notes, and{' '}
                        <span className="font-semibold">{preview.metrics.pilotGreenlights7d}</span>{' '}
                        pilot greenlights.
                      </p>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] px-4 py-8 text-center">
            <p className="text-xs text-[#57534E]">
              Run a dry-run preview to inspect recipient counts, email subjects, and 7-day metric summaries before scheduling live delivery.
            </p>
          </div>
        )}
      </section>

      <section
        aria-label="Unified Postgres Migration Health Ledger"
        className="space-y-3 sm:space-y-4 rounded-2xl border border-[#E2DFD7] bg-white p-3.5 sm:p-5 min-w-0"
      >
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E2DFD7] pb-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Database className="h-4 w-4 text-[#191817]" aria-hidden="true" />
              <h2 className="text-base font-semibold text-[#191817]">
                Unified Postgres Migration Health Ledger (0003–0023)
              </h2>
            </div>
            <p className="mt-1 text-xs text-[#6E6A63]">
              Live additive migration verification across FableForge schemas.
            </p>
          </div>
          <span
            className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold tabular-nums ${
              pendingMigrationsCount === 0
                ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                : 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#A63A22]'
            }`}
          >
            {appliedMigrationsCount} Applied · {pendingMigrationsCount} Pending
          </span>
        </div>

        {migrationBanner && (
          <div
            role="status"
            className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-sm ${
              migrationBanner.tone === 'success'
                ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                : 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#A63A22]'
            }`}
          >
            {migrationBanner.tone === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span className="min-w-0 break-words">{migrationBanner.message}</span>
          </div>
        )}

        {/* Sovereign R2 Shot Vault Status Card (Phase 25) */}
        <article
          aria-label="R2 Shot Vault Status"
          className="space-y-3 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-4 min-w-0"
        >
          <div className="flex flex-wrap items-start justify-between gap-2.5">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <Cloud className="h-4 w-4 shrink-0 text-[#C84B31]" aria-hidden="true" />
                <h3 className="text-sm font-semibold text-[#191817]">
                  R2 Shot Vault Status
                </h3>
                <span
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                    r2VaultSnapshot.configured
                      ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                      : 'border-[#E2DFD7] bg-[#ECE9E1] text-[#57534E]'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                      r2VaultSnapshot.configured ? 'bg-[#3B6E5C]' : 'bg-[#57534E]'
                    }`}
                    aria-hidden="true"
                  />
                  <span>
                    {r2VaultSnapshot.configured ? 'Connected' : 'Not Configured'}
                  </span>
                </span>
              </div>
              <p className="text-xs leading-relaxed text-[#57534E]">
                Private object storage health for vaulted shot clips, auto-pruned takes, and orphan cleanup outbox entries.
              </p>
            </div>

            {migration0022Entry && canViewMigrations ? (
              <button
                type="button"
                onClick={() => handleCopyMigrationSql(migration0022Entry)}
                className={`inline-flex min-h-[44px] max-w-full shrink-0 items-center justify-center gap-2 rounded-full border px-4 py-2 text-center text-xs font-semibold leading-snug transition ${
                  is0022Copied
                    ? 'border-[#3B6E5C]/40 bg-[#E6EFEA] text-[#3B6E5C]'
                    : 'border-[#E2DFD7] bg-white text-[#191817] hover:bg-[#ECE9E1]'
                }`}
              >
                {is0022Copied ? (
                  <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                )}
                <span>
                  {is0022Copied
                    ? 'Copied 0022 SQL'
                    : 'Copy 0022 SQL (Sovereign R2 Shot Vault & Orphan Outbox)'}
                </span>
              </button>
            ) : (
              <div className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#ECE9E1]/60 px-3.5 text-xs text-[#57534E]">
                <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>SQL copy restricted</span>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 min-w-0">
            <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-white px-3.5 py-2.5">
              <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-[#57534E]">
                Vaulted Clips
              </p>
              <p className="mt-1 text-xl font-semibold text-[#191817] tabular-nums">
                {r2VaultSnapshot.vaultedTakesCount.toLocaleString('en-US')}
              </p>
              <p className="mt-0.5 text-[11px] text-[#57534E]">
                {migrationHealth.schema0022Applied
                  ? 'Synced shot takes stored privately'
                  : 'Apply Migration 0022 to track'}
              </p>
            </div>

            <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-white px-3.5 py-2.5">
              <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-[#57534E]">
                Vault Footprint
              </p>
              <p className="mt-1 text-xl font-semibold text-[#191817] tabular-nums">
                {formatR2VaultMegabytes(r2VaultSnapshot.totalVaultedBytes)}
              </p>
              <p className="mt-0.5 text-[11px] text-[#57534E]">
                Zero-egress private object storage
              </p>
            </div>

            <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-white px-3.5 py-2.5">
              <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-[#57534E]">
                Pending Delete Outbox
              </p>
              <p className="mt-1 text-xl font-semibold text-[#191817] tabular-nums">
                {r2VaultSnapshot.pendingOutboxCount.toLocaleString('en-US')}
              </p>
              <p className="mt-0.5 text-[11px] text-[#57534E]">
                Queued orphan cleanup jobs
              </p>
            </div>
          </div>

          {!migrationHealth.schema0022Applied && (
            <div className="flex items-start gap-2 rounded-xl border border-[#C84B31]/25 bg-[#FBF1EE] px-3.5 py-2.5 text-xs leading-relaxed text-[#191817]">
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0 text-[#C84B31]"
                aria-hidden="true"
              />
              <span className="min-w-0">
                Migration 0022 is pending. Copy and run the 0022 SQL above to enable durable R2 vault tracking, episode auto-prune toggles, and the orphan delete outbox.
              </span>
            </div>
          )}
        </article>

        {appliedMigrationsCount > 0 && (
          <button
            type="button"
            aria-expanded={showAllMigrations}
            onClick={() => setShowAllMigrations((prev) => !prev)}
            className="inline-flex min-h-[44px] w-full items-center justify-center whitespace-nowrap rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-4 py-2 text-center text-xs font-semibold leading-snug text-[#191817] transition hover:bg-[#ECE9E1] md:hidden"
          >
            {showAllMigrations ? (
              'Collapse applied migrations'
            ) : (
              <>
                <span className="sm:hidden">
                  Show all {MIGRATION_CATALOG.length} SQL migrations
                </span>
                <span className="hidden sm:inline">
                  Show all {MIGRATION_CATALOG.length} SQL migrations (Copy 0003–0023)
                </span>
              </>
            )}
          </button>
        )}

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3 min-w-0">
          {MIGRATION_CATALOG.map((entry) => {
            const isApplied = Boolean(migrationHealth[entry.healthKey]);
            const isCopied = copiedMigration === entry.number;
            const visibilityClass =
              isApplied && !showAllMigrations ? 'hidden md:flex' : 'flex';

            return (
              <article
                key={entry.number}
                className={`${visibilityClass} min-w-0 flex-col justify-between gap-3 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-4`}
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#57534E] tabular-nums">
                      Migration {entry.number}
                    </span>
                    <span
                      className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                        isApplied
                          ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                          : 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#A63A22]'
                      }`}
                    >
                      {isApplied ? 'Applied' : 'Pending'}
                    </span>
                  </div>
                  <h3 className="text-sm font-semibold text-[#191817]">
                    {entry.title}
                  </h3>
                  <p className="text-xs leading-relaxed text-[#57534E]">
                    {entry.description}
                  </p>
                </div>

                {canViewMigrations ? (
                  <button
                    type="button"
                    aria-label={`Copy ${entry.number} SQL (${entry.title})`}
                    onClick={() => handleCopyMigrationSql(entry)}
                    className={`inline-flex min-h-[44px] w-full items-center justify-center gap-2 whitespace-nowrap rounded-full border px-3 py-2 text-xs font-semibold transition ${
                      isCopied
                        ? 'border-[#3B6E5C]/40 bg-[#E6EFEA] text-[#3B6E5C]'
                        : 'border-[#E2DFD7] bg-white text-[#191817] hover:bg-[#ECE9E1]'
                    }`}
                  >
                    {isCopied ? (
                      <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    ) : (
                      <Copy className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    )}
                    <span>
                      {isCopied
                        ? `Copied ${entry.number} SQL`
                        : `Copy ${entry.number} SQL`}
                    </span>
                  </button>
                ) : (
                  <div className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#ECE9E1]/60 px-3 py-2 text-xs text-[#57534E]">
                    <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>SQL copy restricted</span>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      </section>

      {canViewMigrations && (
        <section
          aria-label="Odin Global Canon Moderation"
          className="space-y-3 sm:space-y-4 rounded-2xl border border-[#E2DFD7] bg-white p-3.5 sm:p-5 min-w-0"
        >
          <div className="flex flex-col gap-3 border-b border-[#E2DFD7] pb-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Eye className="h-4 w-4 shrink-0 text-[#C84B31]" aria-hidden="true" />
                <h2 className="text-base font-semibold text-[#191817]">
                  Odin Global Canon Moderation
                </h2>
              </div>
              <p className="mt-1 text-xs text-[#6E6A63]">
                Review recent golden-evaluated and quarantined Eye of Odin Runes before promoting rules to Global Canon across all workspaces.
              </p>
            </div>
            <span className="inline-flex shrink-0 self-start items-center rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-3 py-1 text-xs font-semibold text-[#191817] tabular-nums">
              {odinRunes.length} {odinRunes.length === 1 ? 'Rune' : 'Runes'}
            </span>
          </div>

          {!migrationHealth.schema0016Applied ? (
            <div className="flex items-start gap-2.5 rounded-xl border border-[#C84B31]/25 bg-[#FBF1EE] px-4 py-3 text-xs leading-relaxed text-[#191817]">
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0 text-[#C84B31]"
                aria-hidden="true"
              />
              <span className="min-w-0">
                Migration 0016 is pending. Copy and apply Migration 0016 in the Unified Postgres Migration Health Ledger above to enable Odin Knowledge Directory moderation.
              </span>
            </div>
          ) : null}

          {odinModerationBanner && (
            <div
              role="status"
              className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-sm ${
                odinModerationBanner.tone === 'success'
                  ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                  : 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#A63A22]'
              }`}
            >
              {odinModerationBanner.tone === 'success' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span className="min-w-0 break-words">
                {odinModerationBanner.message}
              </span>
            </div>
          )}

          {migrationHealth.schema0016Applied && odinRunes.length === 0 ? (
            <div className="rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] px-4 py-8 text-center">
              <p className="text-xs text-[#57534E]">
                No golden-evaluated or quarantined Odin Runes have been recorded yet.
              </p>
            </div>
          ) : null}

          {odinRunes.length > 0 ? (
            <div className="space-y-3 min-w-0">
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 min-w-0">
                {(showAllRunes ? odinRunes : odinRunes.slice(0, 3)).map((rune) => {
                  const isBusy = moderatingRuneId === rune.id;
                  const isGlobalActive =
                    rune.scope === 'global' && rune.status === 'active';
                  const isQuarantined = rune.status === 'quarantined';
                  const canPromote =
                    !isBusy && !isGlobalActive && Boolean(rune.golden_eval_passed);
                  const canQuarantine = !isBusy && !isQuarantined;

                  return (
                    <article
                      key={rune.id}
                      className="flex min-w-0 flex-col justify-between gap-3 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-4"
                    >
                      <div className="space-y-2 min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                          <span
                            className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold capitalize ${
                              rune.scope === 'global'
                                ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                                : 'border-[#E2DFD7] bg-[#ECE9E1] text-[#191817]'
                            }`}
                          >
                            {rune.scope}
                          </span>
                          <span
                            className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold capitalize ${
                              rune.status === 'active'
                                ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                                : rune.status === 'quarantined'
                                  ? 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#A63A22]'
                                  : 'border-[#E2DFD7] bg-[#ECE9E1] text-[#57534E]'
                            }`}
                          >
                            {rune.status}
                          </span>
                          <span
                            className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                              rune.golden_eval_passed
                                ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                                : 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#A63A22]'
                            }`}
                          >
                            {rune.golden_eval_passed ? 'Golden Eval Passed' : 'Golden Eval Failed'}
                          </span>
                        </div>

                        <h3 className="text-sm font-semibold text-[#191817] break-words">
                          {rune.title}
                        </h3>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#57534E] tabular-nums">
                          <span className="font-semibold text-[#191817]">
                            Crowned {rune.crowned_count} / {rune.applied_count}
                          </span>
                          <span>{formatEngineShortLabel(rune.target_engine)}</span>
                          {rune.medium_tags.length > 0 && (
                            <span className="break-words">
                              {rune.medium_tags.map(formatMediumTagLabel).join(', ')}
                            </span>
                          )}
                          <span>{formatShortTimestamp(rune.updated_at)}</span>
                        </div>

                        {rune.quarantine_reason ? (
                          <p className="rounded-lg border border-[#C84B31]/20 bg-[#FBF1EE] px-2.5 py-1.5 text-[11px] leading-relaxed text-[#A63A22] break-words">
                            {rune.quarantine_reason}
                          </p>
                        ) : null}
                      </div>

                      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap min-w-0">
                        <button
                          type="button"
                          disabled={!canPromote}
                          onClick={() => {
                            void handleModerateOdinRune(rune, 'promote_to_global');
                          }}
                          title={
                            isGlobalActive
                              ? 'Already active in Global Canon'
                              : !rune.golden_eval_passed
                                ? 'Rune must pass Golden Eval before Global Canon promotion'
                                : `Promote "${rune.title}" to Global Canon`
                          }
                          className="inline-flex min-h-[44px] min-w-0 flex-1 items-center justify-center gap-1.5 rounded-full bg-[#191817] px-4 py-2 text-center text-xs font-semibold leading-snug text-[#FAF9F6] transition hover:bg-[#2E2C29] disabled:cursor-not-allowed disabled:opacity-45"
                        >
                          {isBusy ? (
                            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
                          ) : (
                            <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          )}
                          <span>
                            {isGlobalActive ? 'Global Canon Active' : 'Promote to Global Canon'}
                          </span>
                        </button>
                        <button
                          type="button"
                          disabled={!canQuarantine}
                          onClick={() => {
                            void handleModerateOdinRune(rune, 'revert_quarantine');
                          }}
                          title={
                            isQuarantined
                              ? 'Already quarantined'
                              : `Quarantine "${rune.title}"`
                          }
                          className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-[#C84B31]/35 bg-white px-4 py-2 text-xs font-semibold text-[#A63A22] transition hover:bg-[#F9ECE8] disabled:cursor-not-allowed disabled:opacity-45"
                        >
                          <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>{isQuarantined ? 'Quarantined' : 'Quarantine'}</span>
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>

              {odinRunes.length > 3 && (
                <button
                  type="button"
                  aria-expanded={showAllRunes}
                  onClick={() => setShowAllRunes((prev) => !prev)}
                  className="inline-flex min-h-[44px] w-full items-center justify-center rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-4 py-2 text-xs font-semibold text-[#191817] transition hover:bg-[#ECE9E1] sm:w-auto"
                >
                  {showAllRunes ? 'Show fewer Runes' : `Show all ${odinRunes.length} Runes`}
                </button>
              )}
            </div>
          ) : null}
        </section>
      )}

      <section
        data-slot="NidavellirFleetSlot"
        aria-label="Sovereign Storage and GPU Render Queue Adapter"
        className="rounded-2xl border border-dashed border-[#D8D3C8] bg-[#FAF9F6] p-3.5 sm:p-5"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 space-y-1.5">
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-[#C84B31]" aria-hidden="true" />
              <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#57534E]">
                Ready Plug-In · Adapter Slot
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Server className="h-4 w-4 shrink-0 text-[#191817]" aria-hidden="true" />
              <h3 className="text-base font-semibold text-[#191817]">
                Ready Plug-In · Sovereign R2 Storage &amp; Nidavellir GPU Render Queue
              </h3>
            </div>
            <p className="max-w-3xl text-sm leading-relaxed text-[#57534E]">
              Reserved infrastructure console for worker pool telemetry, object storage egress tracking, burst capacity budgets, and Bifrost render job queue controls.
            </p>
          </div>
          <span
            className={`inline-flex shrink-0 items-center self-start rounded-full border px-3 py-1 text-[11px] font-semibold ${
              railReadiness.modalGpuPod
                ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                : 'border-[#E2DFD7] bg-[#ECE9E1] text-[#57534E]'
            }`}
          >
            {railReadiness.modalGpuPod ? 'Pod Connected' : 'Standby Slot'}
          </span>
        </div>
      </section>
    </div>
  );
}
