/**
 * Server-only KV-cache-stable prompt envelope builder & free-tier text LLM failover router.
 * Routing order for non-search, non-binary-media text turns:
 *   1) User BYOK Groq (`llama-3.3-70b-versatile`)
 *   2) Server GROQ_API_KEY env (`llama-3.3-70b-versatile`)
 *   3) User BYOK OpenRouter (`google/gemma-4-31b-it:free` -> `openrouter/free`)
 *   4) Server OPENROUTER_API_KEY env (`google/gemma-4-31b-it:free` -> `openrouter/free`)
 *   5) Caller falls back cleanly to Gemini Flash.
 */
import { redactSecrets, validateAllowedUpstreamUrl } from '@/lib/forge/byok-crypto';

if (typeof window !== 'undefined') {
  throw new Error(
    'src/lib/odin/odin-llm-router.ts is server-only and must never be imported into client components.'
  );
}

const GROQ_CHAT_URL = 'https://api.groq.com/openai/v1/chat/completions';
const GROQ_DEFAULT_MODEL = 'llama-3.3-70b-versatile';
const OPENROUTER_CHAT_URL = 'https://openrouter.ai/api/v1/chat/completions';
const OPENROUTER_FREE_MODELS: ReadonlyArray<string> = [
  'google/gemma-4-31b-it:free',
  'openrouter/free',
];

export type FreeLlmEngineSource =
  | 'user_byok_groq'
  | 'server_groq_env'
  | 'server_openrouter_env'
  | 'byok_llm';

export interface KvStablePromptEnvelope {
  staticSystemPrefix: string;
  dynamicTailContext: string;
  userPrompt: string;
  systemMessage: string;
  combinedUserContent: string;
  combinedPrompt: string;
}

export interface FreeLlmFailoverResult {
  ok: boolean;
  text: string;
  engineSource: FreeLlmEngineSource | null;
  providerUsed: 'groq' | 'openrouter' | null;
  modelUsed: string | null;
  attemptedErrors: string[];
}

interface ChatCompletionCandidate {
  provider: 'groq' | 'openrouter';
  url: string;
  model: string;
  apiKey: string;
  engineSource: FreeLlmEngineSource;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Keeps static persona, schema, and capability manifest tokens byte-identical at byte 0
 * across varying shots/turns for maximal provider KV-cache prefix reuse.
 * Dynamic shot ASTs, RAG context, and memory engrams are appended strictly at the tail.
 */
export function buildKvStablePromptEnvelope(params: {
  staticSystemPrefix: string;
  dynamicTailContext?: string | null;
  userPrompt: string;
}): KvStablePromptEnvelope {
  const staticSystemPrefix = params.staticSystemPrefix.trim();
  const dynamicTailContext = (params.dynamicTailContext ?? '').trim();
  const userPrompt = params.userPrompt.trim();

  const combinedUserContent = [dynamicTailContext, userPrompt]
    .filter(Boolean)
    .join('\n\n');
  const combinedPrompt = [staticSystemPrefix, dynamicTailContext, userPrompt]
    .filter(Boolean)
    .join('\n\n');

  return {
    staticSystemPrefix,
    dynamicTailContext,
    userPrompt,
    systemMessage: staticSystemPrefix,
    combinedUserContent,
    combinedPrompt,
  };
}

function stripBearerPrefix(rawKey: string): string {
  return rawKey.trim().replace(/^Bearer\s+/i, '').trim();
}

export async function runTextLlmWithFreeFailover(params: {
  envelope: KvStablePromptEnvelope;
  userGroqKey?: string | null;
  userOpenRouterKey?: string | null;
  maxTokens?: number;
  timeoutMs?: number;
  jsonMode?: boolean;
  temperature?: number;
}): Promise<FreeLlmFailoverResult> {
  const candidates: ChatCompletionCandidate[] = [];
  const seenKeys = new Set<string>();

  const pushCandidate = (candidate: ChatCompletionCandidate) => {
    const cleanKey = stripBearerPrefix(candidate.apiKey);
    if (cleanKey.length < 10) return;
    const dedupe = `${candidate.provider}:${candidate.model}:${cleanKey}`;
    if (seenKeys.has(dedupe)) return;
    seenKeys.add(dedupe);
    candidates.push({ ...candidate, apiKey: cleanKey });
  };

  if (params.userGroqKey) {
    pushCandidate({
      provider: 'groq',
      url: GROQ_CHAT_URL,
      model: GROQ_DEFAULT_MODEL,
      apiKey: params.userGroqKey,
      engineSource: 'user_byok_groq',
    });
  }

  const envGroqKey = (process.env.GROQ_API_KEY ?? '').trim();
  if (envGroqKey) {
    pushCandidate({
      provider: 'groq',
      url: GROQ_CHAT_URL,
      model: GROQ_DEFAULT_MODEL,
      apiKey: envGroqKey,
      engineSource: 'server_groq_env',
    });
  }

  if (params.userOpenRouterKey) {
    for (const model of OPENROUTER_FREE_MODELS) {
      pushCandidate({
        provider: 'openrouter',
        url: OPENROUTER_CHAT_URL,
        model,
        apiKey: params.userOpenRouterKey,
        engineSource: 'byok_llm',
      });
    }
  }

  const envOpenRouterKey = (process.env.OPENROUTER_API_KEY ?? '').trim();
  if (envOpenRouterKey) {
    for (const model of OPENROUTER_FREE_MODELS) {
      pushCandidate({
        provider: 'openrouter',
        url: OPENROUTER_CHAT_URL,
        model,
        apiKey: envOpenRouterKey,
        engineSource: 'server_openrouter_env',
      });
    }
  }

  if (candidates.length === 0) {
    return {
      ok: false,
      text: '',
      engineSource: null,
      providerUsed: null,
      modelUsed: null,
      attemptedErrors: [],
    };
  }

  const timeoutMs =
    typeof params.timeoutMs === 'number' && Number.isFinite(params.timeoutMs)
      ? Math.max(2000, Math.min(45_000, Math.floor(params.timeoutMs)))
      : 12_000;
  const maxTokens =
    typeof params.maxTokens === 'number' && Number.isFinite(params.maxTokens)
      ? Math.max(64, Math.min(8192, Math.floor(params.maxTokens)))
      : 2048;
  const temperature =
    typeof params.temperature === 'number' && Number.isFinite(params.temperature)
      ? Math.max(0, Math.min(1.5, params.temperature))
      : 0.3;

  const attemptedErrors: string[] = [];

  for (const candidate of candidates) {
    const validatedUrl = validateAllowedUpstreamUrl(candidate.url);
    if (!validatedUrl) {
      attemptedErrors.push(`${candidate.provider}:${candidate.model}: endpoint blocked`);
      continue;
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${candidate.apiKey}`,
    };

    if (candidate.provider === 'openrouter') {
      headers['HTTP-Referer'] =
        process.env.NEXT_PUBLIC_SITE_URL?.trim() || 'https://fableforge-gamma.vercel.app';
      headers['X-Title'] = 'FableForge Eye of Odin';
    }

    const bodyPayload: Record<string, unknown> = {
      model: candidate.model,
      temperature,
      max_tokens: maxTokens,
      messages: [
        { role: 'system', content: params.envelope.systemMessage },
        { role: 'user', content: params.envelope.combinedUserContent },
      ],
    };
    if (params.jsonMode) {
      bodyPayload.response_format = { type: 'json_object' };
    }

    try {
      const response = await fetch(validatedUrl.toString(), {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
        headers,
        body: JSON.stringify(bodyPayload),
      });

      if (!response.ok) {
        const rawErr = await response.text().catch(() => '');
        const scrubbed = redactSecrets(rawErr, [candidate.apiKey]).slice(0, 140);
        attemptedErrors.push(
          `${candidate.provider}:${candidate.model}: HTTP ${response.status}${scrubbed ? ` ${scrubbed}` : ''}`
        );
        continue;
      }

      const json = (await response.json()) as unknown;
      const choices = isPlainRecord(json) && Array.isArray(json.choices) ? json.choices : [];
      const firstChoice = isPlainRecord(choices[0]) ? choices[0] : null;
      const message = firstChoice && isPlainRecord(firstChoice.message) ? firstChoice.message : null;
      const content = message && typeof message.content === 'string' ? message.content.trim() : '';

      if (!content) {
        attemptedErrors.push(`${candidate.provider}:${candidate.model}: empty response`);
        continue;
      }

      return {
        ok: true,
        text: content,
        engineSource: candidate.engineSource,
        providerUsed: candidate.provider,
        modelUsed: candidate.model,
        attemptedErrors,
      };
    } catch (err) {
      const msg = redactSecrets(
        err instanceof Error ? err.message : 'network error',
        [candidate.apiKey]
      ).slice(0, 140);
      attemptedErrors.push(`${candidate.provider}:${candidate.model}: ${msg}`);
    }
  }

  return {
    ok: false,
    text: '',
    engineSource: null,
    providerUsed: null,
    modelUsed: null,
    attemptedErrors,
  };
}
