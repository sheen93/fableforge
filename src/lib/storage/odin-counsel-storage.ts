/**
 * Pure SSR-safe browser persistence helpers for Phase 21: Odin Counsel.
 * Stores desktop split-dock preference, voice register, compute override,
 * memory consent mode, and pre-0019 local thread/message/engram fallbacks.
 * ZERO server-only imports.
 */
import type {
  OdinChatMessageRecord,
  OdinChatThreadRecord,
  OdinComputeOverrideMode,
  OdinDockDisplayMode,
  OdinLensMode,
  OdinMemoryConsentMode,
  OdinMemoryEngramRecord,
  OdinProjectKnowledgeDocRecord,
  OdinVoiceRegister,
} from '@/lib/types/phase21-odin-counsel.types';

export const ODIN_DOCK_MODE_STORAGE_KEY = 'fableforge:odin-dock-mode:v21';
export const ODIN_VOICE_REGISTER_STORAGE_KEY = 'fableforge:odin-voice-register:v21';
export const ODIN_COMPUTE_OVERRIDE_STORAGE_KEY = 'fableforge:odin-compute-override:v21';
export const ODIN_MEMORY_CONSENT_STORAGE_KEY = 'fableforge:odin-memory-consent:v21';
export const ODIN_LAST_LENS_MODE_STORAGE_KEY = 'fableforge:odin-last-lens-mode:v22';
export const ODIN_GLOBAL_THREAD_STORAGE_KEY = 'app_guide_global';
const ODIN_LOCAL_MESSAGES_PREFIX = 'fableforge:odin-local-messages:v21:';
const ODIN_LOCAL_MEMORIES_KEY = 'fableforge:odin-local-memories:v21';
const ODIN_LOCAL_THREAD_PREFIX = 'fableforge:odin-local-thread:v21:';
const ODIN_LOCAL_PROJECT_DOCS_PREFIX = 'fableforge:odin-local-project-docs:v22:';
const ODIN_MAX_LOCAL_PROJECT_DOCS = 15;
const ODIN_MAX_LOCAL_PROJECT_DOC_CHARS = 32_000;

function safeReadLocalItem(key: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(key);
  } catch (err) {
    console.warn(`[odin-counsel-storage] Unable to read ${key}:`, err);
    return null;
  }
}

function safeWriteLocalItem(key: string, value: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, value);
  } catch (err) {
    console.warn(`[odin-counsel-storage] Unable to write ${key}:`, err);
  }
}

export function readOdinDockMode(): OdinDockDisplayMode {
  const raw = safeReadLocalItem(ODIN_DOCK_MODE_STORAGE_KEY);
  return raw === 'docked' ? 'docked' : 'drawer';
}

export function writeOdinDockMode(mode: OdinDockDisplayMode): void {
  safeWriteLocalItem(ODIN_DOCK_MODE_STORAGE_KEY, mode);
}

export function readOdinVoiceRegister(): OdinVoiceRegister {
  const raw = safeReadLocalItem(ODIN_VOICE_REGISTER_STORAGE_KEY);
  if (raw === 'chief_sakkan' || raw === 'allfather_architect') return raw;
  return 'norse_showrunner';
}

export function writeOdinVoiceRegister(register: OdinVoiceRegister): void {
  safeWriteLocalItem(ODIN_VOICE_REGISTER_STORAGE_KEY, register);
}

export function readOdinComputeOverride(): OdinComputeOverrideMode {
  const raw = safeReadLocalItem(ODIN_COMPUTE_OVERRIDE_STORAGE_KEY);
  if (raw === 'deep_think' || raw === 'web_docs' || raw === 'python_math') {
    return raw;
  }
  return 'auto';
}

export function writeOdinComputeOverride(mode: OdinComputeOverrideMode): void {
  safeWriteLocalItem(ODIN_COMPUTE_OVERRIDE_STORAGE_KEY, mode);
}

export function readOdinMemoryConsentMode(): OdinMemoryConsentMode {
  const raw = safeReadLocalItem(ODIN_MEMORY_CONSENT_STORAGE_KEY);
  if (raw === 'auto_with_undo' || raw === 'off') return raw;
  return 'ask_every_time';
}

export function writeOdinMemoryConsentMode(mode: OdinMemoryConsentMode): void {
  safeWriteLocalItem(ODIN_MEMORY_CONSENT_STORAGE_KEY, mode);
}

export function readLocalOdinThread(seriesId: string): OdinChatThreadRecord | null {
  const raw = safeReadLocalItem(`${ODIN_LOCAL_THREAD_PREFIX}${seriesId}`);
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return null;
    }
    return parsed as OdinChatThreadRecord;
  } catch (err) {
    console.warn('[odin-counsel-storage] Failed parsing local thread:', err);
    return null;
  }
}

export function writeLocalOdinThread(
  seriesId: string,
  thread: OdinChatThreadRecord
): void {
  try {
    safeWriteLocalItem(
      `${ODIN_LOCAL_THREAD_PREFIX}${seriesId}`,
      JSON.stringify(thread)
    );
  } catch (err) {
    console.warn('[odin-counsel-storage] Failed serializing local thread:', err);
  }
}

export function readLocalOdinMessages(seriesId: string): OdinChatMessageRecord[] {
  const raw = safeReadLocalItem(`${ODIN_LOCAL_MESSAGES_PREFIX}${seriesId}`);
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(-40) as OdinChatMessageRecord[];
  } catch (err) {
    console.warn('[odin-counsel-storage] Failed parsing local messages:', err);
    return [];
  }
}

export function writeLocalOdinMessages(
  seriesId: string,
  messages: ReadonlyArray<OdinChatMessageRecord>
): void {
  try {
    safeWriteLocalItem(
      `${ODIN_LOCAL_MESSAGES_PREFIX}${seriesId}`,
      JSON.stringify(messages.slice(-40))
    );
  } catch (err) {
    console.warn('[odin-counsel-storage] Failed serializing local messages:', err);
  }
}

export function readLocalOdinMemories(): OdinMemoryEngramRecord[] {
  const raw = safeReadLocalItem(ODIN_LOCAL_MEMORIES_KEY);
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed as OdinMemoryEngramRecord[];
  } catch (err) {
    console.warn('[odin-counsel-storage] Failed parsing local memories:', err);
    return [];
  }
}

export function writeLocalOdinMemories(
  engrams: ReadonlyArray<OdinMemoryEngramRecord>
): void {
  try {
    safeWriteLocalItem(ODIN_LOCAL_MEMORIES_KEY, JSON.stringify(engrams.slice(0, 120)));
  } catch (err) {
    console.warn('[odin-counsel-storage] Failed serializing local memories:', err);
  }
}

export function readOdinLastLensMode(): OdinLensMode {
  const raw = safeReadLocalItem(ODIN_LAST_LENS_MODE_STORAGE_KEY);
  return raw === 'project_focused' ? 'project_focused' : 'app_guide';
}

export function writeOdinLastLensMode(mode: OdinLensMode): void {
  safeWriteLocalItem(ODIN_LAST_LENS_MODE_STORAGE_KEY, mode);
}

export function readLocalOdinProjectDocs(
  seriesId: string
): OdinProjectKnowledgeDocRecord[] {
  const cleanSeriesId = seriesId.trim();
  if (!cleanSeriesId) return [];
  const raw = safeReadLocalItem(`${ODIN_LOCAL_PROJECT_DOCS_PREFIX}${cleanSeriesId}`);
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const filtered: OdinProjectKnowledgeDocRecord[] = [];
    for (const item of parsed) {
      if (typeof item !== 'object' || item === null || Array.isArray(item)) {
        continue;
      }
      const doc = item as Partial<OdinProjectKnowledgeDocRecord>;
      if (
        typeof doc.id !== 'string' ||
        typeof doc.series_id !== 'string' ||
        doc.series_id !== cleanSeriesId ||
        typeof doc.title !== 'string' ||
        typeof doc.content_markdown !== 'string'
      ) {
        continue;
      }
      filtered.push({
        ...(doc as OdinProjectKnowledgeDocRecord),
        content_markdown: doc.content_markdown.slice(0, ODIN_MAX_LOCAL_PROJECT_DOC_CHARS),
      });
      if (filtered.length >= ODIN_MAX_LOCAL_PROJECT_DOCS) break;
    }
    return filtered;
  } catch (err) {
    console.warn('[odin-counsel-storage] Failed parsing local project docs:', err);
    return [];
  }
}

export function writeLocalOdinProjectDocs(
  seriesId: string,
  docs: ReadonlyArray<OdinProjectKnowledgeDocRecord>
): void {
  const cleanSeriesId = seriesId.trim();
  if (!cleanSeriesId) return;
  try {
    const bounded = docs
      .filter((doc) => doc.series_id === cleanSeriesId)
      .slice(0, ODIN_MAX_LOCAL_PROJECT_DOCS)
      .map((doc) => ({
        ...doc,
        content_markdown: doc.content_markdown.slice(0, ODIN_MAX_LOCAL_PROJECT_DOC_CHARS),
      }));
    safeWriteLocalItem(
      `${ODIN_LOCAL_PROJECT_DOCS_PREFIX}${cleanSeriesId}`,
      JSON.stringify(bounded)
    );
  } catch (err) {
    console.warn('[odin-counsel-storage] Failed serializing local project docs:', err);
  }
}
