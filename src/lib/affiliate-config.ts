export interface AffiliateToolConfig {
  slug: string;
  name: string;
  baseUrl: string;
  referralParam: string;
  platformCode: string;
}

export const AFFILIATE_TOOLS: Record<string, AffiliateToolConfig> = {
  kling: {
    slug: 'kling',
    name: 'Kling AI',
    baseUrl: 'https://klingai.com/',
    referralParam: 'via',
    platformCode: process.env.AFFILIATE_KLING_CODE ?? 'fableforge',
  },
  'kling-1-6': {
    slug: 'kling-1-6',
    name: 'Kling AI',
    baseUrl: 'https://klingai.com/',
    referralParam: 'via',
    platformCode: process.env.AFFILIATE_KLING_CODE ?? 'fableforge',
  },
  higgsfield: {
    slug: 'higgsfield',
    name: 'Higgsfield Cinema Studio',
    baseUrl: 'https://higgsfield.ai/',
    referralParam: 'via',
    platformCode: process.env.AFFILIATE_HIGGSFIELD_CODE ?? 'fableforge',
  },
  runway: {
    slug: 'runway',
    name: 'Runway',
    baseUrl: 'https://runwayml.com/',
    referralParam: 'via',
    platformCode: process.env.AFFILIATE_RUNWAY_CODE ?? 'fableforge',
  },
  veo: {
    slug: 'veo',
    name: 'Google Veo / Flow',
    baseUrl: 'https://labs.google/fx/tools/flow',
    referralParam: 'utm_source',
    platformCode: process.env.AFFILIATE_VEO_CODE ?? 'fableforge',
  },
  'veo-3': {
    slug: 'veo-3',
    name: 'Google Veo',
    baseUrl: 'https://deepmind.google/technologies/veo/',
    referralParam: 'utm_source',
    platformCode: process.env.AFFILIATE_VEO_CODE ?? 'fableforge',
  },
  elevenlabs: {
    slug: 'elevenlabs',
    name: 'ElevenLabs',
    baseUrl: 'https://elevenlabs.io/',
    referralParam: 'from',
    platformCode: process.env.AFFILIATE_ELEVENLABS_CODE ?? 'fableforge',
  },
  midjourney: {
    slug: 'midjourney',
    name: 'Midjourney',
    baseUrl: 'https://www.midjourney.com/',
    referralParam: 'utm_source',
    platformCode: 'fableforge',
  },
  luma: {
    slug: 'luma',
    name: 'Luma Dream Machine',
    baseUrl: 'https://lumalabs.ai/dream-machine',
    referralParam: 'via',
    platformCode: process.env.AFFILIATE_LUMA_CODE ?? 'fableforge',
  },
  fal: {
    slug: 'fal',
    name: 'fal.ai Multi-Model Cloud',
    baseUrl: 'https://fal.ai/',
    referralParam: 'via',
    platformCode: process.env.AFFILIATE_FAL_CODE ?? 'fableforge',
  },
  seedance: {
    slug: 'seedance',
    name: 'ByteDance Seedance',
    baseUrl: 'https://seed.bytedance.com/en/tech/seedance1_0',
    referralParam: 'utm_source',
    platformCode: process.env.AFFILIATE_SEEDANCE_CODE ?? 'fableforge',
  },
  hailuo: {
    slug: 'hailuo',
    name: 'Hailuo AI (MiniMax)',
    baseUrl: 'https://hailuoai.video/',
    referralParam: 'utm_source',
    platformCode: process.env.AFFILIATE_HAILUO_CODE ?? 'fableforge',
  },
  wan: {
    slug: 'wan',
    name: 'Wan Video',
    baseUrl: 'https://wan.video/',
    referralParam: 'utm_source',
    platformCode: process.env.AFFILIATE_WAN_CODE ?? 'fableforge',
  },
  comfyui: {
    slug: 'comfyui',
    name: 'ComfyUI / Flux Local',
    baseUrl: 'https://www.comfy.org/',
    referralParam: 'utm_source',
    platformCode: 'fableforge',
  },
  'curious-refuge': {
    slug: 'curious-refuge',
    name: 'Curious Refuge',
    baseUrl: 'https://curiousrefuge.com/',
    referralParam: 'via',
    platformCode: process.env.AFFILIATE_CURIOUS_REFUGE_CODE ?? 'fableforge',
  },
  curious_refuge: {
    slug: 'curious_refuge',
    name: 'Curious Refuge',
    baseUrl: 'https://curiousrefuge.com/',
    referralParam: 'via',
    platformCode: process.env.AFFILIATE_CURIOUS_REFUGE_CODE ?? 'fableforge',
  },
};

export function buildAffiliateRedirectUrl(
  toolSlug: string,
  creatorOverrideCode?: string
): string | null {
  if (!Object.prototype.hasOwnProperty.call(AFFILIATE_TOOLS, toolSlug)) {
    return null;
  }
  const tool = AFFILIATE_TOOLS[toolSlug];
  if (!tool) return null;

  const target = new URL(tool.baseUrl);
  const referralCode =
    creatorOverrideCode && creatorOverrideCode.trim().length > 0
      ? creatorOverrideCode.trim()
      : tool.platformCode;

  target.searchParams.set(tool.referralParam, referralCode);
  target.searchParams.set('utm_medium', 'show_bible');
  return target.toString();
}
