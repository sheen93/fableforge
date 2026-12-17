import {
  normalizeShowBible,
  type AspectRatio,
  type RawShowBibleRow,
  type SeriesAspectRatio,
  type SeriesFormat,
  type ShowBible,
  type VideoProvider,
} from '@/lib/types/database.types';

export const PROVENANCE_SCHEMA_VERSION = 'FF-PROV-1.0' as const;

export interface ProvenanceSeriesInput {
  slug: string;
  title: string;
  format_type: SeriesFormat | string;
  primary_aspect_ratio: SeriesAspectRatio | string;
  usco_human_authorship_verified: boolean;
}

export interface ProvenanceEpisodeInput {
  season_number: number;
  episode_number: number;
  video_provider: VideoProvider | string;
  video_external_id: string;
  aspect_ratio: AspectRatio | string;
}

export interface ComputeProvenanceInput {
  series: ProvenanceSeriesInput;
  creatorHandle: string;
  episodes: ProvenanceEpisodeInput[];
  showBible: ShowBible | RawShowBibleRow | null | undefined;
}

export interface ProvenanceFingerprintResult {
  schemaVersion: typeof PROVENANCE_SCHEMA_VERSION;
  sha256: string;
  shortHash: string;
  canonicalByteLength: number;
  episodeCount: number;
  stackToolCount: number;
  promptEntryCount: number;
  humanHoursLogged: number;
  uscoVerified: boolean;
}

export interface HeadlessProvenanceSnippets {
  youtubeDescription: string;
  socialBioOrPost: string;
  markdownBadge: string;
  htmlBadge: string;
}

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr(value: number, shift: number): number {
  return (value >>> shift) | (value << (32 - shift));
}

/**
 * Pure TypeScript FIPS 180-4 SHA-256 implementation (returns lowercase 64-char hex).
 * Universal across Node.js runtimes and browser/client bundles without Node polyfills.
 */
export function sha256Hex(message: string): string {
  const inputBytes = new TextEncoder().encode(message);
  const bitLength = inputBytes.length * 8;
  const paddedLength = Math.ceil((inputBytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLength);
  padded.set(inputBytes);
  padded[inputBytes.length] = 0x80;

  const view = new DataView(padded.buffer);
  const highBits = Math.floor(bitLength / 0x100000000);
  const lowBits = bitLength >>> 0;
  view.setUint32(paddedLength - 8, highBits, false);
  view.setUint32(paddedLength - 4, lowBits, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLength; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((word) => word.toString(16).padStart(8, '0'))
    .join('');
}

/**
 * Recursively serializes any JSON-compatible value with sorted object keys, preserved array order,
 * `undefined` normalized to `null`, and trimmed trailing string whitespace.
 */
export function canonicalizeForHash(value: unknown): string {
  if (value === null || value === undefined) {
    return 'null';
  }
  if (typeof value === 'string') {
    return JSON.stringify(value.trimEnd());
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? JSON.stringify(value) : 'null';
  }
  if (typeof value === 'boolean') {
    return value ? 'true' : 'false';
  }
  if (value instanceof Date) {
    return JSON.stringify(value.toISOString());
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalizeForHash(item)).join(',')}]`;
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const sortedKeys = Object.keys(record).sort();
    const pairs = sortedKeys.map((key) => {
      const normalizedKey = JSON.stringify(key);
      const normalizedVal = canonicalizeForHash(record[key]);
      return `${normalizedKey}:${normalizedVal}`;
    });
    return `{${pairs.join(',')}}`;
  }
  return 'null';
}

function isFullShowBible(
  bible: ShowBible | RawShowBibleRow | null | undefined
): bible is ShowBible {
  if (!bible) return false;
  return (
    Array.isArray(bible.generation_stack) &&
    Array.isArray(bible.character_sheets) &&
    Array.isArray(bible.prompt_ledger) &&
    typeof bible.human_authorship_log === 'object' &&
    bible.human_authorship_log !== null
  );
}

/**
 * Deterministically computes the cryptographic FF-PROV-1.0 SHA-256 fingerprint for a series and its Show Bible.
 */
export function computeShowBibleProvenance(
  input: ComputeProvenanceInput
): ProvenanceFingerprintResult {
  const normalizedBible: ShowBible | null = input.showBible
    ? isFullShowBible(input.showBible)
      ? input.showBible
      : normalizeShowBible(input.showBible)
    : null;

  const sortedEpisodes = [...input.episodes].sort((a, b) => {
    if (a.season_number !== b.season_number) {
      return a.season_number - b.season_number;
    }
    return a.episode_number - b.episode_number;
  });

  const canonicalShowBiblePayload = normalizedBible
    ? {
        generation_stack: normalizedBible.generation_stack,
        character_sheets: normalizedBible.character_sheets,
        prompt_ledger: normalizedBible.prompt_ledger,
        world_lore_markdown: normalizedBible.world_lore_markdown,
        timeline_rules_markdown: normalizedBible.timeline_rules_markdown,
        human_authorship_log: normalizedBible.human_authorship_log,
      }
    : null;

  const hashPayload = {
    schemaVersion: PROVENANCE_SCHEMA_VERSION,
    seriesSlug: input.series.slug,
    seriesTitle: input.series.title,
    formatType: input.series.format_type,
    primaryAspectRatio: input.series.primary_aspect_ratio,
    creatorHandle: input.creatorHandle,
    uscoVerified: Boolean(input.series.usco_human_authorship_verified),
    episodes: sortedEpisodes.map((ep) => ({
      season: ep.season_number,
      episode: ep.episode_number,
      provider: ep.video_provider,
      externalId: ep.video_external_id,
      aspectRatio: ep.aspect_ratio,
    })),
    showBible: canonicalShowBiblePayload,
  };

  const canonicalString = canonicalizeForHash(hashPayload);
  const canonicalByteLength = new TextEncoder().encode(canonicalString).byteLength;
  const sha256 = sha256Hex(canonicalString);
  const shortHash = `${sha256.slice(0, 8).toUpperCase()}-${sha256.slice(-4).toUpperCase()}`;

  const rawHours = normalizedBible?.human_authorship_log?.manual_inpainting_hours;
  const humanHoursLogged =
    typeof rawHours === 'number' && Number.isFinite(rawHours) && rawHours >= 0
      ? rawHours
      : 0;

  return {
    schemaVersion: PROVENANCE_SCHEMA_VERSION,
    sha256,
    shortHash,
    canonicalByteLength,
    episodeCount: sortedEpisodes.length,
    stackToolCount: normalizedBible?.generation_stack.length ?? 0,
    promptEntryCount: normalizedBible?.prompt_ledger.length ?? 0,
    humanHoursLogged,
    uscoVerified: Boolean(input.series.usco_human_authorship_verified),
  };
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Generates four copy-ready distribution snippets linking external YouTube/Vimeo uploads and websites
 * back to the canonical FableForge Show Bible and USCO provenance dossier.
 */
export function buildHeadlessProvenanceSnippets(params: {
  siteOrigin: string;
  seriesSlug: string;
  seriesTitle: string;
  creatorDisplayName: string;
  creatorHandle: string;
  toolNames: string[];
  fingerprint: ProvenanceFingerprintResult;
}): HeadlessProvenanceSnippets {
  const cleanOrigin = params.siteOrigin.replace(/\/+$/, '');
  const cleanSlug = encodeURIComponent(params.seriesSlug);
  const seriesUrl = `${cleanOrigin}/series/${cleanSlug}`;
  const certificateUrl = `${cleanOrigin}/series/${cleanSlug}/certificate`;
  const badgeUrl = `${cleanOrigin}/api/badge/${cleanSlug}`;
  const toolsSummary =
    params.toolNames.length > 0
      ? params.toolNames.join(' · ')
      : 'Disclosed inside Show Bible';

  const verificationStatus = params.fingerprint.uscoVerified
    ? 'Verified Human-Guided Authorship Ledger'
    : 'Self-Logged Creator Provenance Ledger';

  const youtubeDescription = [
    `${params.seriesTitle} — Directed by ${params.creatorDisplayName} (@${params.creatorHandle})`,
    `Watch Interactive Series & Show Bible: ${seriesUrl}`,
    `Inspect USCO & EU AI Act Art. 50 Provenance Dossier: ${certificateUrl}`,
    '',
    '— TRANSPARENCY & PROVENANCE DISCLOSURE —',
    `Classification: ${verificationStatus}`,
    `Generation Stack: ${toolsSummary}`,
    `Human Authorship Hours Logged: ${params.fingerprint.humanHoursLogged} hrs`,
    `Schema & Fingerprint (${params.fingerprint.schemaVersion}): ${params.fingerprint.shortHash}`,
    `SHA-256 Digest: ${params.fingerprint.sha256}`,
    '',
    'Published with verifiable creative direction, screenplay, prompt ledger, and editorial assembly logs on FableForge.',
  ].join('\n');

  const socialBioOrPost = `${params.seriesTitle} by @${params.creatorHandle} — interactive Show Bible & USCO provenance (${params.fingerprint.shortHash}) archived on @FableForge: ${seriesUrl}`;

  const markdownBadge = `[![FableForge USCO Provenance — ${params.fingerprint.shortHash}](${badgeUrl})](${certificateUrl})`;

  const safeAlt = escapeHtmlAttr(
    `FableForge USCO Provenance — ${params.seriesTitle} (${params.fingerprint.shortHash})`
  );
  const htmlBadge = `<a href="${escapeHtmlAttr(certificateUrl)}" target="_blank" rel="noopener noreferrer"><img src="${escapeHtmlAttr(badgeUrl)}" alt="${safeAlt}" width="340" height="28" /></a>`;

  return {
    youtubeDescription,
    socialBioOrPost,
    markdownBadge,
    htmlBadge,
  };
}
