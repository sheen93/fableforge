/**
 * Pure, zero-dependency, client+server safe Phase 20 module:
 * Odin Audio Soundstage — Gemini 3.8 Flash TTS Character Voice Lock,
 * 44-byte RIFF/WAVE PCM Normalizer, Google Lyria 3-Clip / Lyria 4 OST Co-Producer,
 * Verified Audio Magic-Byte Guard, and verbatim MIGRATION_0018_SQL.
 * ZERO node:* or server-only imports.
 */
import { validateGeminiInteractionId } from '@/lib/forge/gemini-omni-protocol';

export const ODIN_TTS_MODEL_CHAIN = [
  'gemini-3.8-flash-tts',
  'gemini-3.8-flash-lite-tts',
  'gemini-2.5-flash-preview-tts',
] as const;

export type OdinTtsModelSlug = (typeof ODIN_TTS_MODEL_CHAIN)[number];

export const ODIN_LYRIA_MODELS = [
  'lyria-3-clip-preview',
  'lyria-4',
] as const;

export type OdinLyriaModelSlug = (typeof ODIN_LYRIA_MODELS)[number];

export const ODIN_TTS_SPARK_COST = 1;
export const ODIN_LYRIA_CLIP_SPARK_COST = 2;
export const ODIN_LYRIA_FULL_SPARK_COST = 3;
export const ODIN_MAX_UPLOAD_AUDIO_BYTES = 15 * 1024 * 1024;
export const ODIN_AUDIO_BUCKET = 'forge-audio';

export interface OdinPrebuiltVoiceOption {
  name: string;
  archetype: string;
  toneSummary: string;
}

export const ODIN_PREBUILT_VOICES: ReadonlyArray<OdinPrebuiltVoiceOption> = [
  { name: 'Kore', archetype: 'Firm Lead', toneSummary: 'Crisp, composed protagonist register' },
  { name: 'Puck', archetype: 'Wry & Agile', toneSummary: 'Dry wit, quick anime banter cadence' },
  { name: 'Charon', archetype: 'Steady Narrator', toneSummary: 'Calm grounded documentary baritone' },
  { name: 'Fenrir', archetype: 'Intense Rival', toneSummary: 'Sharp low grit for high-stakes clashes' },
  { name: 'Aoede', archetype: 'Lyrical Alto', toneSummary: 'Warm expressive voice for inner monologues' },
  { name: 'Leda', archetype: 'Youthful Clear', toneSummary: 'Bright earnest tone for apprentice leads' },
  { name: 'Orus', archetype: 'Stoic Veteran', toneSummary: 'Deep deliberate mentor authority' },
  { name: 'Zephyr', archetype: 'Airy Deadpan', toneSummary: 'Soft detached cadence ideal for telepathy' },
  { name: 'Callirrhoe', archetype: 'Measured Warm', toneSummary: 'Natural conversational agency delivery' },
  { name: 'Enceladus', archetype: 'Whispered Noir', toneSummary: 'Close-mic hushed tension and mystery' },
  { name: 'Iapetus', archetype: 'Dry Intellectual', toneSummary: 'Precise deadpan analytical timing' },
  { name: 'Umbriel', archetype: 'Cool Enigmatic', toneSummary: 'Smooth poised antagonist restraint' },
];

export interface OdinOstPreset {
  id: string;
  label: string;
  category: 'Anime' | 'Cinema' | 'Genre';
  bpm: number;
  musicalKey: string;
  recommendedModel: OdinLyriaModelSlug;
  prompt: string;
}

export const ODIN_OST_PRESETS: ReadonlyArray<OdinOstPreset> = [
  {
    id: 'sakuga-guitar-taiko',
    label: 'Sakuga Guitar & Taiko',
    category: 'Anime',
    bpm: 138,
    musicalKey: 'D minor',
    recommendedModel: 'lyria-4',
    prompt:
      'High-energy 2D anime sakuga action cue at 138 BPM in D minor, tight overdriven rhythm guitar riffs, punchy taiko percussion hits, crisp brass stabs, rising tension arc. Instrumental only, no vocals.',
  },
  {
    id: 'psychic-synth-deadpan',
    label: 'Psychic Deadpan Synth',
    category: 'Anime',
    bpm: 96,
    musicalKey: 'F minor',
    recommendedModel: 'lyria-3-clip-preview',
    prompt:
      'Dry deadpan anime comedy-action cue at 96 BPM in F minor, muted analog bass ostinato, quirky detuned celesta plucks, sparse dry rimshots, sudden comedic drop-outs. Instrumental only, no vocals.',
  },
  {
    id: 'ova-90s-orchestral',
    label: '90s Cel Orchestral Swell',
    category: 'Anime',
    bpm: 112,
    musicalKey: 'C minor',
    recommendedModel: 'lyria-4',
    prompt:
      'Classic 1990s hand-inked OVA orchestral swell at 112 BPM in C minor, warm vinyl tape saturation, soaring French horns, tremolo strings, dramatic timpani build. Instrumental only, no vocals.',
  },
  {
    id: 'noir-jazz-bass',
    label: 'Noir Upright Bass',
    category: 'Cinema',
    bpm: 82,
    musicalKey: 'G minor',
    recommendedModel: 'lyria-3-clip-preview',
    prompt:
      '35mm neo-noir jazz underscore at 82 BPM in G minor, smoky walking upright bass, brushed snare whisper, distant muted Rhodes chords, rainy alley stillness. Instrumental only, no vocals.',
  },
  {
    id: 'desert-70mm-drone',
    label: 'Anamorphic Desert Drone',
    category: 'Cinema',
    bpm: 74,
    musicalKey: 'A minor',
    recommendedModel: 'lyria-4',
    prompt:
      'Monumental 70mm desert cinema drone at 74 BPM in A minor, sub-bass bowed brass, wind-swept harmonic pads, sparse low frame-drum pulses across wide horizons. Instrumental only, no vocals.',
  },
  {
    id: 'cyberpunk-pulse',
    label: 'Cyberpunk Rain Pulse',
    category: 'Genre',
    bpm: 118,
    musicalKey: 'E minor',
    recommendedModel: 'lyria-3-clip-preview',
    prompt:
      'Halation-soaked cyberpunk synth pulse at 118 BPM in E minor, warm analog Juno arpeggios, saturated sub kick, shimmering rain-like tape delay textures. Instrumental only, no vocals.',
  },
  {
    id: 'archival-piano-nocturne',
    label: 'Archival Piano Nocturne',
    category: 'Cinema',
    bpm: 68,
    musicalKey: 'Bb major',
    recommendedModel: 'lyria-3-clip-preview',
    prompt:
      'Intimate 16mm documentary felt-piano nocturne at 68 BPM in Bb major, soft mechanical hammer clicks, gentle solo cello sustain, warm nostalgic room air. Instrumental only, no vocals.',
  },
  {
    id: 'cold-thriller-sub',
    label: 'Cold Thriller Sub-Pulse',
    category: 'Genre',
    bpm: 102,
    musicalKey: 'C# minor',
    recommendedModel: 'lyria-4',
    prompt:
      'Surgical modern thriller underscore at 102 BPM in C# minor, taut ticking percussion, clinical glass marimba ostinato, low bowed sub-bass drone with slow dread buildup. Instrumental only, no vocals.',
  },
  {
    id: 'watercolor-woodwind',
    label: 'Watercolor Woodwind',
    category: 'Anime',
    bpm: 88,
    musicalKey: 'F major',
    recommendedModel: 'lyria-3-clip-preview',
    prompt:
      'Warm pastoral anime slice-of-life cue at 88 BPM in F major, intimate wooden flute melody, fingerpicked nylon guitar, light pizzicato strings, gentle afternoon breeze mood. Instrumental only, no vocals.',
  },
  {
    id: 'macro-minimal-pulse',
    label: 'Commercial Studio Macro',
    category: 'Genre',
    bpm: 124,
    musicalKey: 'A minor',
    recommendedModel: 'lyria-3-clip-preview',
    prompt:
      'Precision Swiss commercial product spot bed at 124 BPM in A minor, crisp micro-percussion clicks, clean muted synth bass, subtle airy glass chords, confident modern finish. Instrumental only, no vocals.',
  },
];

export interface BuildGeminiTtsPayloadParams {
  transcript: string;
  voiceName?: string | null;
  actingStyleCue?: string | null;
  speakerName?: string | null;
  model?: string | null;
  includeSpeechMetadata?: boolean;
}

export interface GeminiTtsSpeechMetadata {
  speaker?: string;
  style?: string;
}

export interface GeminiTtsGenerateContentPayload {
  contents: Array<{
    role: 'user';
    parts: Array<{ text: string }>;
  }>;
  speech_metadata?: GeminiTtsSpeechMetadata;
  generationConfig: {
    responseModalities: ['AUDIO'];
    speechConfig: {
      voiceConfig: {
        prebuiltVoiceConfig: {
          voiceName: string;
        };
      };
    };
  };
}

const VALID_VOICE_NAME_RE = /^[A-Za-z0-9._-]{2,64}$/;

const TTS_LEADING_DIRECTION_RE =
  /^(?:say|speak|deliver|read|perform)\b[^:\r\n]{0,72}:\s*/i;

const TTS_LEADING_STYLE_LABEL_RE =
  /^(?:whisper(?:ing|ed)?|deadpan|monotone|shout(?:ing|ed)?|yell(?:ing|ed)?|scream(?:ing|ed)?|cheerful(?:ly)?|calm(?:ly)?|urgent(?:ly)?|soft(?:ly)?|quiet(?:ly)?|angry|angrily|sad(?:ly)?|sarcastic(?:ally)?|dry(?:ly)?|breathless(?:ly)?|excited(?:ly)?|nervous(?:ly)?|cold(?:ly)?|warm(?:ly)?|serious(?:ly)?|dramatic(?:ally)?|laughing|sighing|crying|narrator|speaker(?:\s*\d+)?|voiceover|vo|telepathy|internal\s+monologue)\s*:\s*/i;

const TTS_LEADING_ALL_CAPS_SPEAKER_RE = /^[A-Z][A-Z0-9 _.'-]{1,24}:\s+/;

const TTS_DISALLOWED_HTML_TAG_RE =
  /<(?!\/?(?:sigh|laugh|cough|breath|short pause)>)[a-z][^>]*>/gi;

function escapeTtsRegExp(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function sanitizeGeminiTtsVerbatimTranscript(
  rawTranscript: string,
  speakerName?: string | null
): string {
  let clean = (rawTranscript ?? '').trim().slice(0, 1400);
  if (!clean) return '';

  const speaker = typeof speakerName === 'string' ? speakerName.trim() : '';
  const speakerPrefixRe =
    speaker.length >= 2 && speaker.length <= 40
      ? new RegExp(`^${escapeTtsRegExp(speaker)}\\s*:\\s*`, 'i')
      : null;

  for (let pass = 0; pass < 2; pass += 1) {
    const before = clean;
    clean = clean.replace(TTS_LEADING_DIRECTION_RE, '');
    clean = clean.replace(TTS_LEADING_STYLE_LABEL_RE, '');
    if (speakerPrefixRe) {
      clean = clean.replace(speakerPrefixRe, '');
    }
    clean = clean.replace(TTS_LEADING_ALL_CAPS_SPEAKER_RE, '');
    clean = clean.trim();
    if (clean === before) break;
  }

  return clean
    .replace(TTS_DISALLOWED_HTML_TAG_RE, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, 1200);
}

export function normalizeOdinVoiceName(raw: string | null | undefined): string {
  const clean = typeof raw === 'string' ? raw.trim() : '';
  if (!clean) return 'Kore';
  const matched = ODIN_PREBUILT_VOICES.find(
    (v) => v.name.toLowerCase() === clean.toLowerCase()
  );
  if (matched) return matched.name;
  return VALID_VOICE_NAME_RE.test(clean) ? clean : 'Kore';
}

export function buildGeminiTtsGenerateContentPayload(
  params: BuildGeminiTtsPayloadParams
): GeminiTtsGenerateContentPayload {
  const cleanSpeaker =
    typeof params.speakerName === 'string'
      ? params.speakerName.trim().replace(/[\r\n]+/g, ' ').slice(0, 64)
      : '';
  const cleanCue =
    typeof params.actingStyleCue === 'string'
      ? params.actingStyleCue.trim().replace(/[\r\n]+/g, ' ').slice(0, 240)
      : '';
  const text = sanitizeGeminiTtsVerbatimTranscript(
    params.transcript,
    cleanSpeaker
  );
  const voiceName = normalizeOdinVoiceName(params.voiceName);

  const shouldIncludeMetadata =
    params.includeSpeechMetadata !== undefined
      ? params.includeSpeechMetadata
      : !(
          typeof params.model === 'string' &&
          params.model.trim().toLowerCase().startsWith('gemini-2.5')
        );

  const speechMetadata: GeminiTtsSpeechMetadata = {};
  if (cleanSpeaker) speechMetadata.speaker = cleanSpeaker;
  if (cleanCue) speechMetadata.style = cleanCue;
  const hasMetadata = Boolean(speechMetadata.speaker || speechMetadata.style);

  return {
    contents: [
      {
        role: 'user',
        parts: [{ text }],
      },
    ],
    ...(shouldIncludeMetadata && hasMetadata
      ? { speech_metadata: speechMetadata }
      : {}),
    generationConfig: {
      responseModalities: ['AUDIO'],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: {
            voiceName,
          },
        },
      },
    },
  };
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function extractGeminiTtsInlineAudio(raw: unknown): {
  base64Data: string | null;
  mimeType: string;
} {
  if (!isPlainRecord(raw)) {
    return { base64Data: null, mimeType: 'audio/L16;rate=24000' };
  }
  const candidates = Array.isArray(raw.candidates) ? raw.candidates : [];
  for (const cand of candidates) {
    if (!isPlainRecord(cand) || !isPlainRecord(cand.content)) continue;
    const parts = Array.isArray(cand.content.parts) ? cand.content.parts : [];
    for (const part of parts) {
      if (!isPlainRecord(part)) continue;
      const inlineCamel = isPlainRecord(part.inlineData) ? part.inlineData : null;
      const inlineSnake = isPlainRecord(part.inline_data) ? part.inline_data : null;
      const node = inlineCamel ?? inlineSnake;
      if (!node) continue;
      const data = typeof node.data === 'string' ? node.data.trim() : '';
      if (!data) continue;
      const mimeType =
        (typeof node.mimeType === 'string' && node.mimeType.trim()) ||
        (typeof node.mime_type === 'string' && node.mime_type.trim()) ||
        'audio/L16;rate=24000';
      return { base64Data: data, mimeType };
    }
  }
  return { base64Data: null, mimeType: 'audio/L16;rate=24000' };
}

function parseSampleRateFromMime(mimeType: string, fallback: number): number {
  const match = /rate=(\d{4,6})/i.exec(mimeType);
  if (!match?.[1]) return fallback;
  const rate = Number.parseInt(match[1], 10);
  if (!Number.isFinite(rate) || rate < 8000 || rate > 96000) return fallback;
  return rate;
}

/**
 * Checks whether rawBytes already carry a valid RIFF/WAVE header.
 * If already headered, returns rawBytes verbatim (no double-wrapping).
 * Otherwise prepends a 44-byte little-endian PCM RIFF/WAVE header (default 24 kHz, 16-bit mono).
 */
export function ensureRiffWavBuffer(
  rawBytes: Uint8Array,
  sampleRateOrMime: number | string = 24000,
  numChannelsOrRate = 1,
  bitsPerSample = 16
): Uint8Array {
  if (
    rawBytes.byteLength >= 12 &&
    rawBytes[0] === 0x52 && // R
    rawBytes[1] === 0x49 && // I
    rawBytes[2] === 0x46 && // F
    rawBytes[3] === 0x46 && // F
    rawBytes[8] === 0x57 && // W
    rawBytes[9] === 0x41 && // A
    rawBytes[10] === 0x56 && // V
    rawBytes[11] === 0x45 // E
  ) {
    return rawBytes;
  }

  let sampleRate = 24000;
  let numChannels = 1;
  let safeBits = 16;

  if (typeof sampleRateOrMime === 'string') {
    const fallbackRate =
      typeof numChannelsOrRate === 'number' && numChannelsOrRate >= 8000
        ? numChannelsOrRate
        : 24000;
    sampleRate = parseSampleRateFromMime(sampleRateOrMime, fallbackRate);
    numChannels = 1;
    safeBits = 16;
  } else {
    sampleRate =
      Number.isFinite(sampleRateOrMime) && sampleRateOrMime >= 8000 && sampleRateOrMime <= 96000
        ? Math.round(sampleRateOrMime)
        : 24000;
    numChannels =
      Number.isFinite(numChannelsOrRate) && numChannelsOrRate >= 1 && numChannelsOrRate <= 2
        ? Math.round(numChannelsOrRate)
        : 1;
    safeBits =
      bitsPerSample === 8 || bitsPerSample === 16 || bitsPerSample === 24 || bitsPerSample === 32
        ? bitsPerSample
        : 16;
  }

  const dataByteLength = rawBytes.byteLength;
  const blockAlign = (numChannels * safeBits) / 8;
  const byteRate = sampleRate * blockAlign;
  const wavBuffer = new Uint8Array(44 + dataByteLength);
  const view = new DataView(wavBuffer.buffer);

  // "RIFF"
  wavBuffer[0] = 0x52;
  wavBuffer[1] = 0x49;
  wavBuffer[2] = 0x46;
  wavBuffer[3] = 0x46;
  view.setUint32(4, 36 + dataByteLength, true);
  // "WAVE"
  wavBuffer[8] = 0x57;
  wavBuffer[9] = 0x41;
  wavBuffer[10] = 0x56;
  wavBuffer[11] = 0x45;
  // "fmt "
  wavBuffer[12] = 0x66;
  wavBuffer[13] = 0x6d;
  wavBuffer[14] = 0x74;
  wavBuffer[15] = 0x20;
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format = 1
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, safeBits, true);
  // "data"
  wavBuffer[36] = 0x64;
  wavBuffer[37] = 0x61;
  wavBuffer[38] = 0x74;
  wavBuffer[39] = 0x61;
  view.setUint32(40, dataByteLength, true);

  wavBuffer.set(rawBytes, 44);
  return wavBuffer;
}

export interface BuildLyriaPayloadParams {
  prompt: string;
  model?: OdinLyriaModelSlug | string | null;
  previousInteractionId?: string | null;
  outputWav?: boolean;
}

export interface LyriaInteractionPayload {
  model: OdinLyriaModelSlug;
  input: Array<{ type: 'text'; text: string }>;
  store: true;
  previous_interaction_id?: string;
}

export function normalizeLyriaModel(
  raw: string | null | undefined
): OdinLyriaModelSlug {
  const clean = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (clean === 'lyria-4') return 'lyria-4';
  if (clean === 'lyria-3-clip-preview') return 'lyria-3-clip-preview';
  return 'lyria-3-clip-preview';
}

export function getLyriaSparkCost(model: OdinLyriaModelSlug): number {
  return model === 'lyria-4' ? ODIN_LYRIA_FULL_SPARK_COST : ODIN_LYRIA_CLIP_SPARK_COST;
}

/**
 * Builds a strict Google Lyria 3-Clip / Lyria 4 /v1beta/interactions payload.
 * Guarantees ZERO system_instruction, thinking_level, thinking_summaries, or tools keys.
 */
export function buildLyriaInteractionPayload(
  params: BuildLyriaPayloadParams
): LyriaInteractionPayload {
  const rawModel = typeof params.model === 'string' ? params.model.trim().toLowerCase() : '';
  if (rawModel === 'lyria-realtime-exp') {
    throw new Error('lyria-realtime-exp is discontinued. Use lyria-3-clip-preview or lyria-4.');
  }
  const model = normalizeLyriaModel(rawModel);
  let cleanPrompt = (params.prompt ?? '').trim().slice(0, 1200);
  if (!/\b(?:instrumental|no\s+vocals?|vocal[- ]free|vocals?|singing|lyrics?|choir)\b/i.test(cleanPrompt)) {
    cleanPrompt = `${cleanPrompt} Instrumental only, no vocals.`.trim();
  }
  if (params.outputWav && !/\bwav\b/i.test(cleanPrompt)) {
    cleanPrompt = `${cleanPrompt} Deliver clean stereo WAV master quality.`.trim();
  }
  const validPrevId = validateGeminiInteractionId(params.previousInteractionId);

  return {
    model,
    input: [{ type: 'text', text: cleanPrompt }],
    store: true,
    ...(validPrevId ? { previous_interaction_id: validPrevId } : {}),
  };
}

export interface ParsedLyriaInteractionResult {
  status: 'running' | 'succeeded' | 'failed';
  interactionId: string | null;
  audioBase64: string | null;
  audioMimeType: string | null;
  audioUri: string | null;
  songPlanText: string | null;
  errorMessage: string | null;
}

function isAudioNode(node: Record<string, unknown>): boolean {
  const t = typeof node.type === 'string' ? node.type.trim().toLowerCase() : '';
  if (t === 'audio' || isPlainRecord(node.audio)) return true;
  const mime =
    (typeof node.mime_type === 'string' ? node.mime_type : '') ||
    (typeof node.mimeType === 'string' ? node.mimeType : '') ||
    (isPlainRecord(node.inline_data) && typeof node.inline_data.mime_type === 'string'
      ? node.inline_data.mime_type
      : '') ||
    (isPlainRecord(node.inlineData) && typeof node.inlineData.mimeType === 'string'
      ? node.inlineData.mimeType
      : '');
  return mime.trim().toLowerCase().startsWith('audio/');
}

function readAudioFromNode(node: Record<string, unknown>): {
  audioBase64: string | null;
  audioMimeType: string | null;
  audioUri: string | null;
} {
  const audioSub = isPlainRecord(node.audio) ? node.audio : null;
  const inlineSnake = isPlainRecord(node.inline_data) ? node.inline_data : null;
  const inlineCamel = isPlainRecord(node.inlineData) ? node.inlineData : null;

  const rawMime =
    (typeof node.mime_type === 'string' ? node.mime_type : null) ??
    (typeof node.mimeType === 'string' ? node.mimeType : null) ??
    (audioSub && typeof audioSub.mime_type === 'string' ? audioSub.mime_type : null) ??
    (audioSub && typeof audioSub.mimeType === 'string' ? audioSub.mimeType : null) ??
    (inlineSnake && typeof inlineSnake.mime_type === 'string' ? inlineSnake.mime_type : null) ??
    (inlineCamel && typeof inlineCamel.mimeType === 'string' ? inlineCamel.mimeType : null) ??
    'audio/mpeg';
  const safeMime = rawMime.split(';')[0]?.trim().toLowerCase() || 'audio/mpeg';

  const uriCandidate =
    (typeof node.uri === 'string' && node.uri.trim()) ||
    (typeof node.url === 'string' && node.url.trim()) ||
    (typeof node.file_uri === 'string' && node.file_uri.trim()) ||
    (typeof node.fileUri === 'string' && node.fileUri.trim()) ||
    (audioSub && typeof audioSub.uri === 'string' && audioSub.uri.trim()) ||
    (audioSub && typeof audioSub.url === 'string' && audioSub.url.trim()) ||
    null;

  if (uriCandidate) {
    return {
      audioBase64: null,
      audioMimeType: safeMime.startsWith('audio/') ? safeMime : 'audio/mpeg',
      audioUri: uriCandidate,
    };
  }

  const dataCandidate =
    (typeof node.data === 'string' && node.data.trim()) ||
    (audioSub && typeof audioSub.data === 'string' && audioSub.data.trim()) ||
    (inlineSnake && typeof inlineSnake.data === 'string' && inlineSnake.data.trim()) ||
    (inlineCamel && typeof inlineCamel.data === 'string' && inlineCamel.data.trim()) ||
    null;

  if (dataCandidate) {
    return {
      audioBase64: dataCandidate,
      audioMimeType: safeMime.startsWith('audio/') ? safeMime : 'audio/mpeg',
      audioUri: null,
    };
  }

  return { audioBase64: null, audioMimeType: null, audioUri: null };
}

export function parseLyriaInteractionAudioResponse(
  raw: unknown
): ParsedLyriaInteractionResult {
  if (!isPlainRecord(raw)) {
    return {
      status: 'failed',
      interactionId: null,
      audioBase64: null,
      audioMimeType: null,
      audioUri: null,
      songPlanText: null,
      errorMessage: 'Unexpected response payload from Google Lyria API.',
    };
  }

  const interactionId =
    validateGeminiInteractionId(typeof raw.id === 'string' ? raw.id : null) ??
    validateGeminiInteractionId(typeof raw.name === 'string' ? raw.name : null);

  const rawStatus = typeof raw.status === 'string' ? raw.status.trim().toLowerCase() : '';
  if (
    rawStatus === 'failed' ||
    rawStatus === 'cancelled' ||
    rawStatus === 'error' ||
    rawStatus === 'incomplete'
  ) {
    const errorsArr = Array.isArray(raw.errors) ? raw.errors : [];
    const firstErr = isPlainRecord(errorsArr[0]) ? errorsArr[0] : null;
    const errorObj = isPlainRecord(raw.error) ? raw.error : null;
    const msg =
      (firstErr && typeof firstErr.message === 'string' ? firstErr.message : null) ??
      (errorObj && typeof errorObj.message === 'string' ? errorObj.message : null) ??
      (typeof raw.message === 'string' ? raw.message : null) ??
      `Lyria score generation ${rawStatus}.`;
    return {
      status: 'failed',
      interactionId,
      audioBase64: null,
      audioMimeType: null,
      audioUri: null,
      songPlanText: null,
      errorMessage: msg.trim(),
    };
  }

  const collectedNodes: Record<string, unknown>[] = [];
  const textNotes: string[] = [];

  const pushContainer = (container: unknown): void => {
    if (!isPlainRecord(container)) return;
    if (Array.isArray(container.content)) {
      for (const item of container.content) {
        if (isPlainRecord(item)) collectedNodes.push(item);
      }
    } else if (isPlainRecord(container.content)) {
      collectedNodes.push(container.content);
    }
    if (Array.isArray(container.parts)) {
      for (const part of container.parts) {
        if (isPlainRecord(part)) collectedNodes.push(part);
      }
    }
    collectedNodes.push(container);
  };

  if (Array.isArray(raw.steps)) {
    for (const step of raw.steps) {
      if (!isPlainRecord(step)) continue;
      const stepType = typeof step.type === 'string' ? step.type.trim().toLowerCase() : '';
      if (stepType === 'thought') continue;
      pushContainer(step);
    }
  }
  if (Array.isArray(raw.outputs)) {
    for (const out of raw.outputs) pushContainer(out);
  }
  pushContainer(raw.output_audio);
  pushContainer(raw.outputAudio);
  if (isPlainRecord(raw.response)) {
    if (Array.isArray(raw.response.steps)) {
      for (const step of raw.response.steps) {
        if (!isPlainRecord(step)) continue;
        const stepType = typeof step.type === 'string' ? step.type.trim().toLowerCase() : '';
        if (stepType === 'thought') continue;
        pushContainer(step);
      }
    }
    if (Array.isArray(raw.response.outputs)) {
      for (const out of raw.response.outputs) pushContainer(out);
    }
    pushContainer(raw.response.output_audio);
  }

  let audioResult: {
    audioBase64: string | null;
    audioMimeType: string | null;
    audioUri: string | null;
  } = { audioBase64: null, audioMimeType: null, audioUri: null };

  for (const node of collectedNodes) {
    if (isAudioNode(node)) {
      const candidate = readAudioFromNode(node);
      if (candidate.audioBase64 || candidate.audioUri) {
        audioResult = candidate;
        break;
      }
    }
  }

  for (const node of collectedNodes) {
    const t = typeof node.type === 'string' ? node.type.trim().toLowerCase() : '';
    if (t === 'text' && typeof node.text === 'string' && node.text.trim()) {
      textNotes.push(node.text.trim());
    }
  }

  const songPlanText = textNotes.length > 0 ? textNotes.join(' ').slice(0, 600) : null;

  if (audioResult.audioBase64 || audioResult.audioUri) {
    return {
      status: 'succeeded',
      interactionId,
      audioBase64: audioResult.audioBase64,
      audioMimeType: audioResult.audioMimeType,
      audioUri: audioResult.audioUri,
      songPlanText,
      errorMessage: null,
    };
  }

  if (rawStatus === 'completed' || rawStatus === 'succeeded' || rawStatus === 'done') {
    return {
      status: 'failed',
      interactionId,
      audioBase64: null,
      audioMimeType: null,
      audioUri: null,
      songPlanText,
      errorMessage: 'Lyria finished without returning an audio track.',
    };
  }

  return {
    status: 'running',
    interactionId,
    audioBase64: null,
    audioMimeType: null,
    audioUri: null,
    songPlanText,
    errorMessage: null,
  };
}

export interface VerifiedAudioFormatResult {
  ok: true;
  mimeType: 'audio/wav' | 'audio/mpeg' | 'audio/ogg';
  ext: 'wav' | 'mp3' | 'ogg';
}

export interface RejectedAudioFormatResult {
  ok: false;
  error: string;
}

const POLYGLOT_SIGNATURE_RE =
  /<\s*script|<\s*html|<!doctype|<\s*svg|<\?php|javascript:|<\s*iframe/i;

/**
 * Verifies uploaded audio magic bytes (WAV RIFF/WAVE, MP3 ID3/MPEG sync, OGG OggS)
 * and blocks HTML/JS/SVG/PHP polyglots and >15 MB payloads.
 */
export function detectVerifiedAudioMagicBytes(
  bytes: Uint8Array
): VerifiedAudioFormatResult | RejectedAudioFormatResult {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 12) {
    return { ok: false, error: 'Audio file is empty or too short to be valid.' };
  }
  if (bytes.byteLength > ODIN_MAX_UPLOAD_AUDIO_BYTES) {
    return { ok: false, error: 'Audio file exceeds the 15 MB upload limit.' };
  }

  // Inspect leading window (up to 4 KB) for active HTML/JS/PHP polyglot signatures
  const probeLen = Math.min(4096, bytes.byteLength);
  let asciiHead = '';
  for (let i = 0; i < probeLen; i += 1) {
    const code = bytes[i];
    asciiHead += code >= 32 && code <= 126 ? String.fromCharCode(code) : ' ';
  }
  if (POLYGLOT_SIGNATURE_RE.test(asciiHead)) {
    return {
      ok: false,
      error: 'Audio upload rejected: active markup or script signature detected.',
    };
  }

  // WAV: "RIFF" <len> "WAVE"
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x41 &&
    bytes[10] === 0x56 &&
    bytes[11] === 0x45
  ) {
    return { ok: true, mimeType: 'audio/wav', ext: 'wav' };
  }

  // OGG: "OggS"
  if (
    bytes[0] === 0x4f &&
    bytes[1] === 0x67 &&
    bytes[2] === 0x67 &&
    bytes[3] === 0x53
  ) {
    return { ok: true, mimeType: 'audio/ogg', ext: 'ogg' };
  }

  // MP3 ID3v2 tag: "ID3" + valid version bytes (2..4, 0) + synchsafe flags/size
  if (
    bytes[0] === 0x49 &&
    bytes[1] === 0x44 &&
    bytes[2] === 0x33 &&
    bytes[3] >= 2 &&
    bytes[3] <= 4 &&
    bytes[4] === 0x00 &&
    (bytes[6] & 0x80) === 0 &&
    (bytes[7] & 0x80) === 0 &&
    (bytes[8] & 0x80) === 0 &&
    (bytes[9] & 0x80) === 0
  ) {
    return { ok: true, mimeType: 'audio/mpeg', ext: 'mp3' };
  }

  // Raw MPEG-1/2 Layer III frame sync (11 set bits: 0xFF 0xE0..0xFF, valid layer != 00)
  if (
    bytes[0] === 0xff &&
    (bytes[1] & 0xe0) === 0xe0 &&
    (bytes[1] & 0x18) !== 0x08 &&
    (bytes[1] & 0x06) !== 0x00
  ) {
    return { ok: true, mimeType: 'audio/mpeg', ext: 'mp3' };
  }

  return {
    ok: false,
    error: 'Unsupported audio format. Upload a valid .mp3, .wav, or .ogg file.',
  };
}

export const MIGRATION_0018_SQL = `-- 0018_odin_surgical_edit_voice_and_ost.sql
-- Additive, idempotent migration for Phase 20:
--   Odin Post-Production & Soundstage Dominance:
--   1. Stateful in-video surgical edit & clip extension lineage on public.forge_shot_takes
--   2. Character Voice Lock (Gemini 3.8 TTS) on public.forge_world_assets
--   3. Shot-level A1 locked TTS/ADR audio stem columns on public.forge_shot_cards
--   4. Episode-level A3 Lyria OST score & auto-ducking controls on public.forge_finishing_profiles
--   5. public.forge_audio_assets ledger (SELECT-only owner RLS; server service_role writes)
--   6. Public forge-audio Supabase Storage bucket (16 MB max, WAV/MP3/OGG) with read policy
-- Safe & idempotent: preserves migrations 0001 through 0017 untouched.

-- 1. STATEFUL IN-VIDEO SURGICAL EDIT & EXTENSION LINEAGE
ALTER TABLE public.forge_shot_takes
  ADD COLUMN IF NOT EXISTS parent_take_id UUID REFERENCES public.forge_shot_takes(id) ON DELETE SET NULL;

ALTER TABLE public.forge_shot_takes
  ADD COLUMN IF NOT EXISTS edit_mode TEXT NOT NULL DEFAULT 'fresh_generate';

ALTER TABLE public.forge_shot_takes
  ADD COLUMN IF NOT EXISTS edit_instruction TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.forge_shot_takes'::regclass
      AND conname = 'forge_shot_takes_edit_mode_check'
  ) THEN
    ALTER TABLE public.forge_shot_takes
      ADD CONSTRAINT forge_shot_takes_edit_mode_check CHECK (
        edit_mode IN ('fresh_generate', 'surgical_edit', 'extend')
      );
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS idx_forge_shot_takes_parent_take
  ON public.forge_shot_takes (parent_take_id)
  WHERE parent_take_id IS NOT NULL;

-- 2. CHARACTER VOICE LOCK PROFILE ON WORLD ASSETS
ALTER TABLE public.forge_world_assets
  ADD COLUMN IF NOT EXISTS voice_profile_json JSONB NOT NULL DEFAULT '{}'::jsonb;

-- 3. SHOT-LEVEL A1 TTS / TELEPATHY / ADR OVERRIDE COLUMNS
ALTER TABLE public.forge_shot_cards
  ADD COLUMN IF NOT EXISTS override_dialogue_audio_url TEXT;

ALTER TABLE public.forge_shot_cards
  ADD COLUMN IF NOT EXISTS dialogue_audio_mode TEXT NOT NULL DEFAULT 'native_video';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.forge_shot_cards'::regclass
      AND conname = 'forge_shot_cards_dialogue_audio_mode_check'
  ) THEN
    ALTER TABLE public.forge_shot_cards
      ADD CONSTRAINT forge_shot_cards_dialogue_audio_mode_check CHECK (
        dialogue_audio_mode IN ('native_video', 'tts_overlay_keep_sfx', 'tts_replace_audio')
      );
  END IF;
END
$$;

-- 4. EPISODE-LEVEL A3 MUSIC / OST SCORE & AUTO-DUCKING ON FINISHING PROFILES
ALTER TABLE public.forge_finishing_profiles
  ADD COLUMN IF NOT EXISTS music_track_url TEXT;

ALTER TABLE public.forge_finishing_profiles
  ADD COLUMN IF NOT EXISTS music_title TEXT;

ALTER TABLE public.forge_finishing_profiles
  ADD COLUMN IF NOT EXISTS music_volume_db NUMERIC(4,1) NOT NULL DEFAULT -14.0;

ALTER TABLE public.forge_finishing_profiles
  ADD COLUMN IF NOT EXISTS music_auto_duck BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE public.forge_finishing_profiles
  ADD COLUMN IF NOT EXISTS music_interaction_id TEXT;

-- 5. GENERATED & UPLOADED AUDIO ASSETS LEDGER
CREATE TABLE IF NOT EXISTS public.forge_audio_assets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  series_id UUID REFERENCES public.series(id) ON DELETE CASCADE,
  shot_id UUID REFERENCES public.forge_shot_cards(id) ON DELETE SET NULL,
  character_asset_id UUID REFERENCES public.forge_world_assets(id) ON DELETE SET NULL,
  audio_kind TEXT NOT NULL CHECK (audio_kind IN ('tts_dialogue', 'lyria_music', 'uploaded_music')),
  title TEXT NOT NULL,
  model_name TEXT,
  voice_name TEXT,
  prompt_or_transcript TEXT,
  storage_path TEXT,
  public_url TEXT NOT NULL,
  mime_type TEXT NOT NULL DEFAULT 'audio/wav',
  duration_seconds NUMERIC(6,2),
  external_interaction_id TEXT,
  sha256_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_forge_audio_assets_user_series_created
  ON public.forge_audio_assets (user_id, series_id, created_at DESC);

ALTER TABLE public.forge_audio_assets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "forge_audio_assets_owner_select" ON public.forge_audio_assets;
CREATE POLICY "forge_audio_assets_owner_select"
  ON public.forge_audio_assets
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

-- Zero client INSERT/UPDATE/DELETE policies; mutations run strictly via server service_role.

-- 6. SUPABASE STORAGE BUCKET FOR SYNTHESIZED TTS & OST AUDIO STEMS (NO RAW VIDEO!)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'forge-audio',
  'forge-audio',
  true,
  16777216,
  ARRAY['audio/wav', 'audio/x-wav', 'audio/mpeg', 'audio/mp3', 'audio/ogg']
)
ON CONFLICT (id) DO NOTHING;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'Public read forge-audio objects'
  ) THEN
    CREATE POLICY "Public read forge-audio objects"
      ON storage.objects
      FOR SELECT
      USING (bucket_id = 'forge-audio');
  END IF;
END
$$;`;
