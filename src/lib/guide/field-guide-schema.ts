export type GuideCardNumber = 1 | 2 | 3 | 4;

export type GuideTabId = 'cards' | 'lookup';

export type GuideCueId =
  | 'theater'
  | 'forge'
  | 'bible'
  | 'odin'
  | 'armory'
  | 'bifrost'
  | 'bounties'
  | 'althing'
  | 'vault'
  | 'wallet'
  | 'keys'
  | 'launch'
  | 'takes'
  | 'shots'
  | 'desk'
  | 'guild';

export interface GuideCueStep {
  readonly index: 1 | 2;
  readonly anchorId: string;
  readonly fallbackSelectors: readonly string[];
  readonly title: string;
  readonly hint: string;
}

export interface GuideDestination {
  readonly id: GuideCueId;
  readonly cardNum: GuideCardNumber;
  readonly buttonLabel: string;
  readonly title: string;
  readonly badge: string;
  readonly summary: string;
  readonly keywords: readonly string[];
  readonly href: string;
  readonly cues: readonly GuideCueStep[];
}

export interface GuideCardMeta {
  readonly cardNum: GuideCardNumber;
  readonly jumpLabel: string;
  readonly eyebrow: string;
  readonly title: string;
}

export interface GuideFiveRoomStep {
  readonly stepNumber: 1 | 2 | 3 | 4 | 5;
  readonly name: string;
  readonly role: string;
}

export interface GuideBifrostRail {
  readonly id: 'wallet' | 'keys' | 'launch';
  readonly accent: 'terracotta' | 'sage' | 'ink';
  readonly iconSymbol: string;
  readonly title: string;
  readonly badge: string;
  readonly description: string;
  readonly launcherId: 'wallet' | 'keys' | 'launch';
}

export interface GuideCostTier {
  readonly resolution: string;
  readonly tierLabel: string;
  readonly sparkCost: string;
  readonly usdEstimate: string;
}

export interface GuideGuardrailTile {
  readonly id: 'takes' | 'shots' | 'desk' | 'guild';
  readonly title: string;
  readonly badge: string;
  readonly description: string;
  readonly launcherId: 'takes' | 'shots' | 'desk' | 'guild';
}

export interface GuideReturnSnapshot {
  open: true;
  tab: GuideTabId;
  cardNum: GuideCardNumber;
  scrollTop: number;
  query: string;
  sourceRoute: string;
  restoreRequested?: boolean;
  ts: number;
}

export const GUIDE_RETURN_STORAGE_KEY = 'ff_field_guide_return_v14';
export const GUIDE_RETURN_MAX_AGE_MS = 30 * 60 * 1000;
export const GUIDE_OPEN_EVENT = 'ff:open-field-guide';
export const GUIDE_RESTORE_EVENT = 'ff:restore-field-guide';
export const GUIDE_ORIGIN_HISTORY_KEY = 'ffFieldGuideOrigin';

export const FIELD_GUIDE_CARDS: readonly GuideCardMeta[] = [
  {
    cardNum: 1,
    jumpLabel: '01',
    eyebrow: '01 / 04 · THE STUDIO LOOP',
    title: 'Shot-by-Shot AI Cinema',
  },
  {
    cardNum: 2,
    jumpLabel: '02',
    eyebrow: '02 / 04 · NORDIC DECODER',
    title: 'Six Signature Studio Names',
  },
  {
    cardNum: 3,
    jumpLabel: '03',
    eyebrow: '03 / 04 · THE BIFROST',
    title: 'Three Ways to Render Video',
  },
  {
    cardNum: 4,
    jumpLabel: '04',
    eyebrow: '04 / 04 · PRO HABITS',
    title: 'Four Non-Obvious Guardrails',
  },
] as const;

export const FIELD_GUIDE_FIVE_ROOMS: readonly GuideFiveRoomStep[] = [
  { stepNumber: 1, name: 'Arc', role: 'Outline' },
  { stepNumber: 2, name: 'World', role: 'Cast' },
  { stepNumber: 3, name: 'Shots', role: 'Takes' },
  { stepNumber: 4, name: 'Finish', role: 'Grade' },
  { stepNumber: 5, name: 'Publish', role: 'Master' },
] as const;

export const FIELD_GUIDE_BIFROST_RAILS: readonly GuideBifrostRail[] = [
  {
    id: 'wallet',
    accent: 'terracotta',
    iconSymbol: '⚡',
    title: 'Spark Credits',
    badge: 'Zero Keys',
    description:
      'Claim free starter Spark or top up anytime. Failed renders auto-refund to your balance.',
    launcherId: 'wallet',
  },
  {
    id: 'keys',
    accent: 'sage',
    iconSymbol: '🔑',
    title: 'Cloud BYOK & 1-Key fal.ai',
    badge: 'At Cost',
    description:
      'Add your own studio API key or one fal.ai Hub key to unlock Seedance, Kling, Luma, and Hailuo.',
    launcherId: 'keys',
  },
  {
    id: 'launch',
    accent: 'ink',
    iconSymbol: '↗',
    title: 'Web Launchpad + Local GPU',
    badge: '$0 Relay',
    description:
      'Copy native prompts straight into studio web apps or route shots to ComfyUI on your desktop GPU.',
    launcherId: 'launch',
  },
] as const;

export const FIELD_GUIDE_COST_TIERS: readonly GuideCostTier[] = [
  {
    resolution: '360p',
    tierLabel: 'Draft',
    sparkCost: '~12 ⚡',
    usdEstimate: '($0.12)',
  },
  {
    resolution: '720p',
    tierLabel: 'Cut',
    sparkCost: '~35 ⚡',
    usdEstimate: '($0.35)',
  },
  {
    resolution: '1080p',
    tierLabel: 'Master',
    sparkCost: '~52 ⚡',
    usdEstimate: '($0.52)',
  },
] as const;

export const FIELD_GUIDE_GUARDRAILS: readonly GuideGuardrailTile[] = [
  {
    id: 'takes',
    title: '⬇ 48-Hour .mp4 Rule',
    badge: 'Take Bin',
    description:
      'External provider video links expire fast. Download crowned clips inside 48 hours and host on YouTube or Vimeo.',
    launcherId: 'takes',
  },
  {
    id: 'shots',
    title: 'S01 ⇄ S02 Match-Cut',
    badge: 'Continuity',
    description:
      'Chain the last frame of shot one into shot two so faces, outfits, and lighting hold across cuts.',
    launcherId: 'shots',
  },
  {
    id: 'desk',
    title: '360p · ▶ Animatic · 8s',
    badge: 'Draft First',
    description:
      'Test timing inside the browser Animatic before spending credits. Keep dual-frame shots at 8s or under.',
    launcherId: 'desk',
  },
  {
    id: 'guild',
    title: 'Lv. 1 → Lv. 5 Unlocks',
    badge: 'Guild Ladder',
    description:
      'Start clean as an Apprentice, then unlock .otio exports, monetized splits, Local GPU dispatch, and Canon hosting.',
    launcherId: 'guild',
  },
] as const;

export const FIELD_GUIDE_DESTINATIONS: Readonly<Record<GuideCueId, GuideDestination>> = {
  theater: {
    id: 'theater',
    cardNum: 1,
    buttonLabel: 'Theater ↗',
    title: 'Fable + Live X-Ray',
    badge: 'Watch & Peek',
    summary:
      'Screen serialized AI cinema while Live X-Ray highlights the active shot framing, cast, and tool stack in real time.',
    keywords: ['fable', 'theater', 'x-ray', 'xray', 'watch', 'series', 'player', 'cinema'],
    href: '/series/chronicles-of-synthetica?cue=theater',
    cues: [
      {
        index: 1,
        anchorId: 'xray-bar',
        fallbackSelectors: ['[aria-label="Live Shot X-Ray Stage Bar"]', 'main section'],
        title: 'Live Shot X-Ray Bar',
        hint: 'Toggle X-Ray beneath the screening frame to track shot slates, characters, and tools as scenes play.',
      },
      {
        index: 2,
        anchorId: 'theater-hero',
        fallbackSelectors: ['main article', 'main h1'],
        title: 'Serialized Screening Stage',
        hint: 'Jump between episodes directly from the chapter strip and bookmark series to your Vault.',
      },
    ],
  },
  forge: {
    id: 'forge',
    cardNum: 1,
    buttonLabel: 'Forge ↗',
    title: '5-Room Studio Desk',
    badge: 'Create',
    summary:
      'Move sequentially from Arc outline to World cast vault, Shots sequencer, Finish color grade, and Publish Show Bible.',
    keywords: ['forge', 'desk', 'arc', 'world', 'shots', 'finish', 'publish', 'rooms', 'loop'],
    href: '/forge?mode=desk&cue=forge',
    cues: [
      {
        index: 1,
        anchorId: 'forge-rooms',
        fallbackSelectors: ['[aria-label="Forge Desk Sections"]', 'main nav'],
        title: 'Five Sequential Forge Rooms',
        hint: 'Work left to right through Arc, World, Shots, Finish, and Publish so continuity stays locked.',
      },
      {
        index: 2,
        anchorId: 'forge-odin',
        fallbackSelectors: ['[aria-label="Eye of Odin · AI Director"]'],
        title: 'Eye of Odin Continuity Medallion',
        hint: 'Tap the center iris anytime to expand beats into shots and audit cross-episode continuity.',
      },
    ],
  },
  bible: {
    id: 'bible',
    cardNum: 1,
    buttonLabel: 'Bible ↗',
    title: 'Automatic Show Bible',
    badge: 'SHA-256 Proof',
    summary:
      'Every compiled series generates a public 5-module prompt ledger, character lock sheet, and SHA-256 authorship dossier.',
    keywords: ['bible', 'show bible', 'sha-256', 'usco', 'provenance', 'dossier', 'blueprint'],
    href: '/series/chronicles-of-synthetica?cue=bible',
    cues: [
      {
        index: 1,
        anchorId: 'bible-tabs',
        fallbackSelectors: ['[aria-label="Behind the Shot Blueprint Sections"]', 'main section'],
        title: 'Behind the Shot Show Bible',
        hint: 'Inspect character seeds, prompt ledgers, and before-and-after human craft proof sliders here.',
      },
      {
        index: 2,
        anchorId: 'xray-bar',
        fallbackSelectors: ['[aria-label="Live Shot X-Ray Stage Bar"]', 'main h1'],
        title: 'Synced Shot-to-Bible Cueing',
        hint: 'Scrub the shot timeline above to highlight the matching prompt blueprint automatically.',
      },
    ],
  },
  odin: {
    id: 'odin',
    cardNum: 2,
    buttonLabel: 'Odin ↗',
    title: 'Eye of Odin',
    badge: 'AI Director',
    summary:
      'Reads your full season outline, cast seeds, and shot chain to spot drift, rewrite dialect prompts, and plan costs.',
    keywords: ['odin', 'eye of odin', 'iris', 'ai director', 'continuity', 'audit', 'dialect'],
    href: '/forge?mode=desk&cue=odin',
    cues: [
      {
        index: 1,
        anchorId: 'forge-odin',
        fallbackSelectors: ['[aria-label="Eye of Odin · AI Director"]'],
        title: 'Center Eye of Odin Trigger',
        hint: 'Open the Odin drawer to expand outlines into shots, check continuity scores, and route engines.',
      },
      {
        index: 2,
        anchorId: 'forge-rooms',
        fallbackSelectors: ['[aria-label="Forge Desk Sections"]', 'main nav'],
        title: 'Full-Season Context Input',
        hint: 'Odin reads every card across Arc, World, and Shots together before suggesting prompt fixes.',
      },
    ],
  },
  armory: {
    id: 'armory',
    cardNum: 2,
    buttonLabel: 'Armory ↗',
    title: 'Armory',
    badge: 'Presets & Kit',
    summary:
      'Store reusable lighting recipes, SREF seeds, LoRA checkpoints, and favorite tool presets to stamp directly into shots.',
    keywords: ['armory', 'presets', 'kit', 'sref', 'lora', 'recipes', 'stamp', 'toolkit'],
    href: '/forge?mode=armory&cue=armory',
    cues: [
      {
        index: 1,
        anchorId: 'forge-armory',
        fallbackSelectors: ['[data-guide-anchor="forge-armory"]'],
        title: 'Armory Mode Toggle',
        hint: 'Switch here inside Forge whenever you want to grab saved seeds, SREF looks, or LoRA notes.',
      },
      {
        index: 2,
        anchorId: 'armory-header',
        fallbackSelectors: ['[data-guide-anchor="armory-header"]', 'main header'],
        title: 'Personal Craft Kit Rack',
        hint: 'Add custom presets once and stamp them directly onto active shot cards in Room 3.',
      },
    ],
  },
  bifrost: {
    id: 'bifrost',
    cardNum: 2,
    buttonLabel: 'Bifrost ↗',
    title: 'The Bifrost',
    badge: 'Engines & Keys',
    summary:
      'Connects your shots to 8 video engines via Spark Credits, personal BYOK keys, Web Launchpads, or Local ComfyUI GPUs.',
    keywords: ['bifrost', 'engines', 'keys', 'bridge', 'render', 'studios', 'mesh'],
    href: '/forge?mode=bifrost&cue=bifrost',
    cues: [
      {
        index: 1,
        anchorId: 'forge-bifrost',
        fallbackSelectors: ['[data-guide-anchor="forge-bifrost"]'],
        title: 'The Bifrost Switch',
        hint: 'Open The Bifrost from the sticky Forge bar to inspect every connected cloud engine and GPU.',
      },
      {
        index: 2,
        anchorId: 'bifrost-wallet',
        fallbackSelectors: ['[data-testid="bifrost-spark-wallet"]', 'main section'],
        title: 'Unified Zero-Markup Mesh',
        hint: 'Use Spark Credits for instant renders or bring your own API keys at zero platform markup.',
      },
    ],
  },
  bounties: {
    id: 'bounties',
    cardNum: 2,
    buttonLabel: 'Bounties ↗',
    title: 'Open-Canon Bounties',
    badge: 'Short Briefs',
    summary:
      'Direct a short vignette inside a shared world using locked seeds to earn Guild XP and official canon credit.',
    keywords: ['bounties', 'open-canon', 'canon', 'brief', 'xp', 'apprentice', 'artisan', 'challenge'],
    href: '/bounties?cue=bounties',
    cues: [
      {
        index: 1,
        anchorId: 'bounties-filter',
        fallbackSelectors: ['[aria-label="Filter Open-Canon Bounties"]', 'main h1'],
        title: 'Open-Canon Bounty Filters',
        hint: 'Filter briefs by status, genre, or aspect ratio to find an active world kit to practice on.',
      },
      {
        index: 2,
        anchorId: 'bounties-list',
        fallbackSelectors: ['[aria-label="Open-Canon Bounties List"]', 'main section'],
        title: 'Locked Canon World Kits',
        hint: 'Open any brief to copy its locked character seeds and submit an external video vignette.',
      },
    ],
  },
  althing: {
    id: 'althing',
    cardNum: 2,
    buttonLabel: 'Althing ↗',
    title: 'Althing',
    badge: 'Hiring Roster',
    summary:
      'Curated assembly where studios, agencies, and private patrons review clearance-ready Lv. 4–5 directors and send briefs.',
    keywords: ['althing', 'roster', 'hiring', 'oathring', 'pitch', 'commercial', 'directors', 'studios'],
    href: '/roster?cue=althing',
    cues: [
      {
        index: 1,
        anchorId: 'althing-filter',
        fallbackSelectors: ['[aria-label="Filter director roster"]', 'main h1'],
        title: 'Verified Director Filters',
        hint: 'Narrow vetted directors by turnaround window, starting budget, specialty, or verified AI pipeline.',
      },
      {
        index: 2,
        anchorId: 'althing-cards',
        fallbackSelectors: ['[aria-label="Verified director roster cards"]', 'main section'],
        title: 'Pitch Sheets & Oathrings',
        hint: 'Open any director card for a print-ready 1-page pitch sheet and direct commercial brief modal.',
      },
    ],
  },
  vault: {
    id: 'vault',
    cardNum: 2,
    buttonLabel: 'Vault ↗',
    title: 'World Vault vs Bottom Vault',
    badge: 'Two Vaults',
    summary:
      'Bottom Vault stores series and playlists you watch. Forge Room 2 World Vault locks your own series cast and locations.',
    keywords: ['vault', 'library', 'shelves', 'world vault', 'bookmarks', 'tastemaker', 'reels', 'saved'],
    href: '/library?cue=vault',
    cues: [
      {
        index: 1,
        anchorId: 'vault-header',
        fallbackSelectors: ['[data-guide-anchor="vault-header"]', 'main header', 'main h1'],
        title: 'Your Viewing Vault',
        hint: 'Search saved series, resume watching, and create custom shelves right from this personal library.',
      },
      {
        index: 2,
        anchorId: 'vault-shelves',
        fallbackSelectors: ['[data-guide-anchor="vault-shelves"]', 'main section'],
        title: 'Public Tastemaker Reels',
        hint: 'Toggle any shelf public to share a curated reel. For your own cast seeds, open Forge Room 2 World.',
      },
    ],
  },
  wallet: {
    id: 'wallet',
    cardNum: 3,
    buttonLabel: 'Wallet ↗',
    title: 'Spark Credits Wallet',
    badge: 'Zero Keys',
    summary:
      'Prepaid studio balance powering Gemini Omni 1.2 and Seedance with zero setup and automatic refunds on failed renders.',
    keywords: ['spark', 'wallet', 'credits', 'top up', 'refund', 'stripe', '360p', 'draft', 'price'],
    href: '/forge?mode=bifrost&cue=wallet',
    cues: [
      {
        index: 1,
        anchorId: 'bifrost-wallet',
        fallbackSelectors: ['[data-testid="bifrost-spark-wallet"]', 'main section'],
        title: 'Bifrost Spark Wallet',
        hint: 'Check your live balance, claim welcome credits, or top up Spark for instant key-free renders.',
      },
      {
        index: 2,
        anchorId: 'forge-bifrost',
        fallbackSelectors: ['[data-guide-anchor="forge-bifrost"]'],
        title: 'Sticky Bifrost Access',
        hint: 'Return to Bifrost anytime from the Forge bar to review held credits and ledger activity.',
      },
    ],
  },
  keys: {
    id: 'keys',
    cardNum: 3,
    buttonLabel: 'Keys ↗',
    title: 'Cloud BYOK & 1-Key fal.ai',
    badge: 'At Cost',
    summary:
      'Save your own Gemini, Runway, Higgsfield, or fal.ai Hub key encrypted with AES-256-GCM to bill providers directly at cost.',
    keywords: ['byok', 'keys', 'api', 'fal.ai', 'fal', 'seedance', 'kling', 'luma', 'hailuo', 'gemini', 'runway'],
    href: '/forge?mode=bifrost&cue=keys',
    cues: [
      {
        index: 1,
        anchorId: 'bifrost-keys',
        fallbackSelectors: ['[data-guide-anchor="bifrost-keys"]', 'main section'],
        title: 'One-Key fal.ai Hub Accelerator',
        hint: 'Paste a single fal.ai key to unlock Seedance, Kling, Luma, and Hailuo together at direct API cost.',
      },
      {
        index: 2,
        anchorId: 'bifrost-launch',
        fallbackSelectors: ['[data-guide-anchor="bifrost-launch"]'],
        title: 'Per-Engine Direct Keys',
        hint: 'Expand any studio card below to attach a dedicated Gemini, Runway, or Higgsfield key.',
      },
    ],
  },
  launch: {
    id: 'launch',
    cardNum: 3,
    buttonLabel: 'Launch ↗',
    title: 'Web Launchpad + Local GPU',
    badge: '$0 Relay',
    summary:
      'Copy formatted prompts straight to studio web interfaces or dispatch ComfyUI API graphs directly to 127.0.0.1.',
    keywords: ['launch', 'launchpad', 'web', 'comfyui', 'local gpu', 'gpu', '127.0.0.1', 'workflow', 'json'],
    href: '/forge?mode=bifrost&cue=launch',
    cues: [
      {
        index: 1,
        anchorId: 'bifrost-launch',
        fallbackSelectors: ['[data-guide-anchor="bifrost-launch"]', 'main section'],
        title: 'Engine Mesh & Local GPU Cards',
        hint: 'Filter to Local GPU for ComfyUI browser WebSocket dispatch or open any studio via Web Launchpad.',
      },
      {
        index: 2,
        anchorId: 'forge-bifrost',
        fallbackSelectors: ['[data-guide-anchor="forge-bifrost"]'],
        title: 'Zero Server Relay Costs',
        hint: 'Local GPU jobs stream straight from your browser to your workstation with no upload fees.',
      },
    ],
  },
  takes: {
    id: 'takes',
    cardNum: 4,
    buttonLabel: 'Takes ↗',
    title: '48-Hour .mp4 Rule',
    badge: 'Take Bin',
    summary:
      'Generated video links expire on provider servers. Download winning .mp4 clips promptly and publish via YouTube or Vimeo.',
    keywords: ['takes', 'take bin', 'mp4', 'download', '48', 'expire', 'crown', 'winner', 'storage'],
    href: '/forge?mode=desk&room=shots&cue=takes',
    cues: [
      {
        index: 1,
        anchorId: 'forge-shots',
        fallbackSelectors: ['[data-guide-anchor="forge-shots"]', '[data-guide-anchor="forge-rooms"]'],
        title: 'Room 3 Shots & Take Bin',
        hint: 'Open any shot inside Room 3 to crown a winning take and download its .mp4 before links expire.',
      },
      {
        index: 2,
        anchorId: 'forge-rooms',
        fallbackSelectors: ['[aria-label="Forge Desk Sections"]'],
        title: 'Zero Raw Hosting Workflow',
        hint: 'Keep files light by hosting final masters on YouTube or Vimeo and linking them in Room 5.',
      },
    ],
  },
  shots: {
    id: 'shots',
    cardNum: 4,
    buttonLabel: 'Shots ↗',
    title: 'S01 ⇄ S02 Match-Cut',
    badge: 'Continuity',
    summary:
      'Anchor shot two using the closing frame of shot one so subjects, wardrobes, and room geometry stay aligned across cuts.',
    keywords: ['shots', 'match-cut', 'match cut', 'filmstrip', 'chain', 'first frame', 'last frame', 's01', 's02'],
    href: '/forge?mode=desk&room=shots&cue=shots',
    cues: [
      {
        index: 1,
        anchorId: 'forge-shots',
        fallbackSelectors: ['[data-guide-anchor="forge-shots"]', '[data-guide-anchor="forge-rooms"]'],
        title: 'Filmstrip Shot Sequencer',
        hint: 'Select consecutive shots along the 35mm filmstrip to link last-frame to first-frame match cuts.',
      },
      {
        index: 2,
        anchorId: 'forge-animatic',
        fallbackSelectors: ['[data-guide-anchor="forge-animatic"]'],
        title: 'Check Cuts in Motion',
        hint: 'Tap Animatic right after chaining shots to review cut pacing before rendering high-res video.',
      },
    ],
  },
  desk: {
    id: 'desk',
    cardNum: 4,
    buttonLabel: 'Desk ↗',
    title: '360p · ▶ Animatic · 8s',
    badge: 'Draft First',
    summary:
      'Preview full timing in the browser Animatic first, draft cheaply at 360p, and cap dual-frame shots at 8 seconds.',
    keywords: ['desk', 'animatic', '360p', '8s', 'duration', 'timing', 'pacing', 'preview', 'draft'],
    href: '/forge?mode=desk&room=shots&cue=desk',
    cues: [
      {
        index: 1,
        anchorId: 'forge-animatic',
        fallbackSelectors: ['[data-guide-anchor="forge-animatic"]'],
        title: 'Browser Animatic Pacing Player',
        hint: 'Run Animatic to watch sequenced keyframes at exact duration before spending Spark or API credits.',
      },
      {
        index: 2,
        anchorId: 'forge-shots',
        fallbackSelectors: ['[data-guide-anchor="forge-shots"]'],
        title: '8-Second Dual-Frame Guardrail',
        hint: 'Two-frame match-cut renders stay safest at 8s or shorter so upstream engines accept every call.',
      },
    ],
  },
  guild: {
    id: 'guild',
    cardNum: 4,
    buttonLabel: 'Guild ↗',
    title: 'Lv. 1 → Lv. 5 Unlocks',
    badge: 'Guild Ladder',
    summary:
      'Track Apprentice through Master ranks, claim earned XP milestones, and unlock .otio export, splits, Local GPU, and Canon.',
    keywords: ['guild', 'levels', 'lv 1', 'lv 2', 'lv 3', 'lv 4', 'lv 5', 'otio', 'ranks', 'unlocks', 'apprentice', 'master'],
    href: '/maker?tab=guild&cue=guild',
    cues: [
      {
        index: 1,
        anchorId: 'guild-tab',
        fallbackSelectors: ['[data-guide-anchor="guild-tab"]', '#tab-guild'],
        title: 'Guild Rank & XP Tab',
        hint: 'Inspect your current tier, claim newly earned ranks, and review every upcoming capability unlock.',
      },
      {
        index: 2,
        anchorId: 'maker-header',
        fallbackSelectors: ['main header', 'main h1'],
        title: 'Maker Progression Overview',
        hint: 'Lv. 2 unlocks .otio exports, Lv. 4 unlocks Local GPU dispatch and Althing, and Lv. 5 hosts Canon.',
      },
    ],
  },
};

export const FIELD_GUIDE_LOOKUP_ITEMS: readonly GuideDestination[] = [
  FIELD_GUIDE_DESTINATIONS.theater,
  FIELD_GUIDE_DESTINATIONS.forge,
  FIELD_GUIDE_DESTINATIONS.bible,
  FIELD_GUIDE_DESTINATIONS.odin,
  FIELD_GUIDE_DESTINATIONS.armory,
  FIELD_GUIDE_DESTINATIONS.bifrost,
  FIELD_GUIDE_DESTINATIONS.bounties,
  FIELD_GUIDE_DESTINATIONS.althing,
  FIELD_GUIDE_DESTINATIONS.vault,
  FIELD_GUIDE_DESTINATIONS.wallet,
  FIELD_GUIDE_DESTINATIONS.keys,
  FIELD_GUIDE_DESTINATIONS.launch,
  FIELD_GUIDE_DESTINATIONS.takes,
  FIELD_GUIDE_DESTINATIONS.shots,
  FIELD_GUIDE_DESTINATIONS.desk,
  FIELD_GUIDE_DESTINATIONS.guild,
] as const;

export function isValidGuideCueId(value: string | null | undefined): value is GuideCueId {
  if (!value) {
    return false;
  }
  return Object.prototype.hasOwnProperty.call(FIELD_GUIDE_DESTINATIONS, value);
}

export function getGuideDestination(cueId: GuideCueId): GuideDestination {
  return FIELD_GUIDE_DESTINATIONS[cueId];
}

function isGuideCardNumber(value: unknown): value is GuideCardNumber {
  return value === 1 || value === 2 || value === 3 || value === 4;
}

function isGuideTabId(value: unknown): value is GuideTabId {
  return value === 'cards' || value === 'lookup';
}

export function saveGuideReturnSnapshot(snapshot: GuideReturnSnapshot): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    const safeScrollTop =
      Number.isFinite(snapshot.scrollTop) && snapshot.scrollTop >= 0
        ? Math.round(snapshot.scrollTop)
        : 0;
    const payload: GuideReturnSnapshot = {
      open: true,
      tab: isGuideTabId(snapshot.tab) ? snapshot.tab : 'cards',
      cardNum: isGuideCardNumber(snapshot.cardNum) ? snapshot.cardNum : 1,
      scrollTop: safeScrollTop,
      query: typeof snapshot.query === 'string' ? snapshot.query.slice(0, 120) : '',
      sourceRoute:
        typeof snapshot.sourceRoute === 'string' && snapshot.sourceRoute.startsWith('/')
          ? snapshot.sourceRoute
          : '/',
      restoreRequested: Boolean(snapshot.restoreRequested),
      ts: Number.isFinite(snapshot.ts) ? snapshot.ts : Date.now(),
    };
    window.sessionStorage.setItem(GUIDE_RETURN_STORAGE_KEY, JSON.stringify(payload));
  } catch (err) {
    console.warn('[field-guide] failed saving return snapshot:', err);
  }
}

export function peekGuideReturnSnapshot(): GuideReturnSnapshot | null {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    const raw = window.sessionStorage.getItem(GUIDE_RETURN_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<GuideReturnSnapshot> | null;
    if (
      !parsed ||
      parsed.open !== true ||
      !isGuideTabId(parsed.tab) ||
      !isGuideCardNumber(parsed.cardNum) ||
      typeof parsed.ts !== 'number' ||
      Date.now() - parsed.ts > GUIDE_RETURN_MAX_AGE_MS
    ) {
      window.sessionStorage.removeItem(GUIDE_RETURN_STORAGE_KEY);
      return null;
    }
    return {
      open: true,
      tab: parsed.tab,
      cardNum: parsed.cardNum,
      scrollTop:
        typeof parsed.scrollTop === 'number' &&
        Number.isFinite(parsed.scrollTop) &&
        parsed.scrollTop >= 0
          ? Math.round(parsed.scrollTop)
          : 0,
      query: typeof parsed.query === 'string' ? parsed.query : '',
      sourceRoute:
        typeof parsed.sourceRoute === 'string' && parsed.sourceRoute.startsWith('/')
          ? parsed.sourceRoute
          : '/',
      restoreRequested: Boolean(parsed.restoreRequested),
      ts: parsed.ts,
    };
  } catch (err) {
    console.warn('[field-guide] failed reading return snapshot:', err);
    return null;
  }
}

export function markGuideReturnRequested(): void {
  const existing = peekGuideReturnSnapshot();
  if (!existing) {
    return;
  }
  saveGuideReturnSnapshot({
    ...existing,
    restoreRequested: true,
    ts: Date.now(),
  });
}

export function consumeGuideReturnSnapshot(): GuideReturnSnapshot | null {
  const snapshot = peekGuideReturnSnapshot();
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.removeItem(GUIDE_RETURN_STORAGE_KEY);
    } catch (err) {
      console.warn('[field-guide] failed clearing return snapshot:', err);
    }
  }
  return snapshot;
}
