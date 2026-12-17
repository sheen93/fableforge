export interface AffiliateToolConfig {
  slug: string;
  name: string;
  baseUrl: string;
  referralParam: string;
  platformCode: string;
}

export const AFFILIATE_TOOLS: Record<string, AffiliateToolConfig> = {
  'kling-1-6': {
    slug: 'kling-1-6',
    name: 'Kling AI',
    baseUrl: 'https://klingai.com/',
    referralParam: 'via',
    platformCode: process.env.AFFILIATE_KLING_CODE ?? 'fableforge',
  },
  runway: {
    slug: 'runway',
    name: 'Runway',
    baseUrl: 'https://runwayml.com/',
    referralParam: 'via',
    platformCode: process.env.AFFILIATE_RUNWAY_CODE ?? 'fableforge',
  },
  'veo-3': {
    slug: 'veo-3',
    name: 'Google Veo',
    baseUrl: 'https://deepmind.google/technologies/veo/',
    referralParam: 'utm_source',
    platformCode: 'fableforge',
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
  'curious-refuge': {
    slug: 'curious-refuge',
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
