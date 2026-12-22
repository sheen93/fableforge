import type {
  OpsDeskSlug,
  StaffCapability,
  StaffRole,
  StaffSessionContext,
} from '@/lib/types/ops-rbac.types';

export const ALL_STAFF_ROLES: readonly StaffRole[] = [
  'super_curator',
  'guild_curator',
  'althing_producer',
  'trust_moderator',
  'infra_finops',
  'support_agent',
];

export const ALL_OPS_DESKS: readonly OpsDeskSlug[] = [
  'guild',
  'althing',
  'safety',
  'system',
  'team',
];

export interface OpsDeskMeta {
  slug: OpsDeskSlug;
  label: string;
  shortLabel: string;
  href: `/curator/${OpsDeskSlug}`;
  description: string;
  requiredReadCapability: StaffCapability;
}

export const OPS_DESK_META: Record<OpsDeskSlug, OpsDeskMeta> = {
  guild: {
    slug: 'guild',
    label: 'Guild & Concierge',
    shortLabel: 'Guild',
    href: '/curator/guild',
    description:
      'People & class ranks, editorial featuring, USCO checks, claim tokens, and Concierge Desk.',
    requiredReadCapability: 'guild:read',
  },
  althing: {
    slug: 'althing',
    label: 'Althing Deals',
    shortLabel: 'Althing',
    href: '/curator/althing',
    description:
      'Inbound Oathring commercial briefs, director assignment, and Althing roster vetting.',
    requiredReadCapability: 'althing:read',
  },
  safety: {
    slug: 'safety',
    label: 'Trust & Safety',
    shortLabel: 'Safety',
    href: '/curator/safety',
    description:
      'Series publication takedowns, Lore Q&A moderation, and media quarantine queue.',
    requiredReadCapability: 'safety:read',
  },
  system: {
    slug: 'system',
    label: 'System & FinOps',
    shortLabel: 'System',
    href: '/curator/system',
    description:
      'Outbound affiliate telemetry, Weekly Creator Digest preview, and schema health.',
    requiredReadCapability: 'system:read',
  },
  team: {
    slug: 'team',
    label: 'Team & Audit',
    shortLabel: 'Team',
    href: '/curator/team',
    description:
      'Plug-and-play staff role provisioning, contractor expiries, and immutable audit trail.',
    requiredReadCapability: 'staff:read',
  },
};

export interface StaffRoleMeta {
  label: string;
  shortLabel: string;
  toneClass: string;
  unlocks: string;
  blocks: string;
}

export const STAFF_ROLE_META: Record<StaffRole, StaffRoleMeta> = {
  super_curator: {
    label: 'Super Curator',
    shortLabel: 'Super',
    toneClass: 'border-[#191817] bg-[#191817] text-[#FAF9F6]',
    unlocks: 'Full authority across all 5 desks, staff RBAC, audit logs, and creator Forge override.',
    blocks: 'Cannot remove founder break-glass lock or last active Super Curator.',
  },
  guild_curator: {
    label: 'Guild Curator',
    shortLabel: 'Guild',
    toneClass: 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]',
    unlocks: 'Class/rank governance, featuring, USCO verification, claim links, bounties, and Concierge Desk.',
    blocks: 'No Oathring deal triage, safety takedowns, migrations, or staff RBAC.',
  },
  althing_producer: {
    label: 'Althing Producer',
    shortLabel: 'Althing',
    toneClass: 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#C84B31]',
    unlocks: 'Inbound Oathring brief triage, Open Althing routing, and director eligibility vetting.',
    blocks: 'No Maker rank promotions, safety takedowns, migrations, or staff RBAC.',
  },
  trust_moderator: {
    label: 'Trust Moderator',
    shortLabel: 'Safety',
    toneClass: 'border-[#C84B31]/25 bg-[#FBF1EE] text-[#191817]',
    unlocks: 'Series takedown/restore, Lore Q&A moderation, and future media quarantine actions.',
    blocks: 'No Oathring briefs, Maker promotions, USCO approvals, FinOps, or private Forge drafts.',
  },
  infra_finops: {
    label: 'Infra & FinOps',
    shortLabel: 'FinOps',
    toneClass: 'border-[#DCD9D0] bg-[#ECE9E1] text-[#191817]',
    unlocks: 'Affiliate telemetry, Weekly Creator Digest previews, schema migration ledger, and GPU FinOps.',
    blocks: 'No user rank edits, Oathring briefs, moderation takedowns, or staff RBAC.',
  },
  support_agent: {
    label: 'Support Agent',
    shortLabel: 'Support',
    toneClass: 'border-[#E2DFD7] bg-[#F1EFEA] text-[#6E6A63]',
    unlocks: 'Read-only assist across Guild Directory, Claim Tokens, and Trust & Safety queues.',
    blocks: 'Zero write/mutation authority across all desks.',
  },
};

const ALL_CAPABILITIES: readonly StaffCapability[] = [
  'guild:read',
  'guild:concierge_create',
  'guild:claim_tokens_read',
  'guild:claim_tokens_write',
  'guild:feature_series',
  'guild:verify_usco',
  'guild:promote_maker',
  'guild:bounties',
  'althing:read',
  'althing:triage_briefs',
  'althing:toggle_eligibility',
  'althing:manage_oathrings',
  'safety:read',
  'safety:toggle_publish',
  'safety:moderate_community',
  'safety:quarantine_media',
  'system:read',
  'system:affiliate_telemetry',
  'system:digest_preview',
  'system:migrations',
  'system:gpu_finops',
  'staff:read',
  'staff:manage',
  'audit:read',
];

export const STAFF_ROLE_CAPABILITIES: Record<StaffRole, readonly StaffCapability[]> = {
  super_curator: ALL_CAPABILITIES,
  guild_curator: [
    'guild:read',
    'guild:concierge_create',
    'guild:claim_tokens_read',
    'guild:claim_tokens_write',
    'guild:feature_series',
    'guild:verify_usco',
    'guild:promote_maker',
    'guild:bounties',
  ],
  althing_producer: [
    'althing:read',
    'althing:triage_briefs',
    'althing:toggle_eligibility',
    'althing:manage_oathrings',
  ],
  trust_moderator: [
    'safety:read',
    'safety:toggle_publish',
    'safety:moderate_community',
    'safety:quarantine_media',
  ],
  infra_finops: [
    'system:read',
    'system:affiliate_telemetry',
    'system:digest_preview',
    'system:migrations',
    'system:gpu_finops',
  ],
  support_agent: ['guild:read', 'guild:claim_tokens_read', 'safety:read'],
};

const STAFF_ROLE_SET = new Set<string>(ALL_STAFF_ROLES);

export function isStaffRole(value: unknown): value is StaffRole {
  return typeof value === 'string' && STAFF_ROLE_SET.has(value);
}

export function resolveCapabilitiesFromRoles(roles: readonly StaffRole[]): StaffCapability[] {
  const capSet = new Set<StaffCapability>();
  for (const role of roles) {
    if (!isStaffRole(role)) continue;
    for (const cap of STAFF_ROLE_CAPABILITIES[role]) {
      capSet.add(cap);
    }
  }
  return Array.from(capSet);
}

export function resolveAccessibleDesks(
  capabilities: readonly StaffCapability[]
): OpsDeskSlug[] {
  const capSet = new Set<StaffCapability>(capabilities);
  return ALL_OPS_DESKS.filter((desk) =>
    capSet.has(OPS_DESK_META[desk].requiredReadCapability)
  );
}

function extractCapabilityList(
  sessionOrCaps: StaffSessionContext | readonly StaffCapability[] | null | undefined
): readonly StaffCapability[] {
  if (!sessionOrCaps) return [];
  if (Array.isArray(sessionOrCaps)) {
    return sessionOrCaps;
  }
  return (sessionOrCaps as StaffSessionContext).capabilities;
}

export function hasCapability(
  sessionOrCaps: StaffSessionContext | readonly StaffCapability[] | null | undefined,
  capability: StaffCapability
): boolean {
  const list = extractCapabilityList(sessionOrCaps);
  return list.includes(capability);
}

export function hasAnyCapability(
  sessionOrCaps: StaffSessionContext | readonly StaffCapability[] | null | undefined,
  capabilities: readonly StaffCapability[]
): boolean {
  if (capabilities.length === 0) return false;
  const list = extractCapabilityList(sessionOrCaps);
  const owned = new Set<StaffCapability>(list);
  return capabilities.some((cap) => owned.has(cap));
}

export function parseBreakGlassEmails(raw: string | null | undefined): Set<string> {
  const result = new Set<string>();
  if (!raw) return result;
  for (const entry of raw.split(',')) {
    const normalized = entry.trim().toLowerCase();
    if (normalized.length > 3 && normalized.includes('@')) {
      result.add(normalized);
    }
  }
  return result;
}

const REDACTED_KEY_RE = /secret|token|password|key|cipher/i;
const MAX_METADATA_DEPTH = 4;
const MAX_METADATA_STRING_LEN = 400;

function sanitizeMetadataValue(value: unknown, depth: number): unknown {
  if (value === null || value === undefined) return value ?? null;
  if (typeof value === 'boolean' || typeof value === 'number') {
    return typeof value === 'number' && !Number.isFinite(value) ? null : value;
  }
  if (typeof value === 'string') {
    return value.length > MAX_METADATA_STRING_LEN
      ? `${value.slice(0, MAX_METADATA_STRING_LEN)}…`
      : value;
  }
  if (depth >= MAX_METADATA_DEPTH) {
    return '[TRUNCATED]';
  }
  if (Array.isArray(value)) {
    return value.slice(0, 30).map((item) => sanitizeMetadataValue(item, depth + 1));
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const sanitized: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(record)) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      if (REDACTED_KEY_RE.test(k)) {
        sanitized[k] = '[REDACTED]';
      } else {
        sanitized[k] = sanitizeMetadataValue(v, depth + 1);
      }
    }
    return sanitized;
  }
  return String(value).slice(0, MAX_METADATA_STRING_LEN);
}

export function sanitizeAuditMetadata(input: unknown): Record<string, unknown> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return {};
  }
  const sanitized = sanitizeMetadataValue(input, 0);
  if (typeof sanitized === 'object' && sanitized !== null && !Array.isArray(sanitized)) {
    return sanitized as Record<string, unknown>;
  }
  return {};
}
