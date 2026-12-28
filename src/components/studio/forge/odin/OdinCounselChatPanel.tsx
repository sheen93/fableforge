'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import {
  AlertCircle,
  ArrowDown,
  BookmarkCheck,
  Brain,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  ExternalLink,
  Film,
  Globe,
  ImagePlus,
  KeyRound,
  Loader2,
  Paperclip,
  Plus,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { OdinIrisIcon } from '@/components/studio/forge/odin/OdinIrisIcon';
import {
  VOICE_REGISTER_META,
  computeMemoryEngramSha256,
  runDeterministicOfflineOdinCounsel,
} from '@/lib/forge/odin-counsel-engine';
import {
  inferSeriesMediumTag,
  isSafeOdinCitationHttpsUrl,
} from '@/lib/forge/odin-directory-guardrails';
import { ODIN_COUNSEL_FREE_DAILY_TURNS } from '@/lib/forge/spark-credit-pricing';
import { dispatchSparkWalletUpdated } from '@/lib/forge/use-spark-wallet';
import {
  BYOK_UPDATED_EVENT,
  getBestOdinLlmByokHeader,
} from '@/lib/storage/byok-vault';
import {
  readLocalOdinMemories,
  readLocalOdinMessages,
  readLocalOdinThread,
  readOdinComputeOverride,
  readOdinMemoryConsentMode,
  readOdinVoiceRegister,
  writeLocalOdinMemories,
  writeLocalOdinMessages,
  writeLocalOdinThread,
  writeOdinComputeOverride,
  writeOdinMemoryConsentMode,
  writeOdinVoiceRegister,
} from '@/lib/storage/odin-counsel-storage';
import type { ForgeShotCard, ForgeShotType } from '@/lib/types/phase5-episodic-forge.types';
import type { ForgeShotTake } from '@/lib/types/phase6-odin-bridge.types';
import type {
  OdinChatMessageRecord,
  OdinChatThreadRecord,
  OdinComputeOverrideMode,
  OdinComputeTelemetry,
  OdinCounselChatPanelProps,
  OdinCounselGetResponse,
  OdinCounselMediaAttachment,
  OdinCounselTurnRequest,
  OdinCounselTurnResponse,
  OdinCounselWorkspaceAction,
  OdinEngramKind,
  OdinMemoryApiResponse,
  OdinMemoryConsentMode,
  OdinMemoryEngramRecord,
  OdinMemoryProposal,
  OdinVoiceRegister,
} from '@/lib/types/phase21-odin-counsel.types';

const VOICE_REGISTERS: ReadonlyArray<OdinVoiceRegister> = [
  'norse_showrunner',
  'chief_sakkan',
  'allfather_architect',
];

const COMPUTE_OVERRIDE_OPTIONS: ReadonlyArray<{
  id: OdinComputeOverrideMode;
  label: string;
  shortLabel: string;
}> = [
  { id: 'auto', label: 'Auto', shortLabel: 'Auto' },
  { id: 'deep_think', label: 'Deep Think', shortLabel: 'Deep' },
  { id: 'web_docs', label: 'Web & Docs', shortLabel: 'Web' },
  { id: 'python_math', label: 'Frame Math', shortLabel: 'Math' },
];

const CONSENT_MODE_OPTIONS: ReadonlyArray<{
  id: OdinMemoryConsentMode;
  label: string;
  hint: string;
}> = [
  {
    id: 'ask_every_time',
    label: 'Ask First',
    hint: 'Odin asks before saving any preference or canon fact.',
  },
  {
    id: 'auto_with_undo',
    label: 'Auto + Undo',
    hint: 'Durable facts save immediately with a 1-tap Undo pill.',
  },
  {
    id: 'off',
    label: 'Off',
    hint: 'Muninn will not stage or save new memory proposals.',
  },
];

const ENGRAM_KIND_LABELS: Record<OdinEngramKind, string> = {
  taste_preference: 'Director Taste',
  series_canon_fact: 'Series Canon',
  workflow_habit: 'Workflow Habit',
  correction_lesson: 'Correction Lesson',
};

const SHOT_TYPE_SHORT: Record<ForgeShotType, string> = {
  establishing: 'Establishing',
  wide: 'Wide',
  medium: 'Medium',
  close_up: 'Close-Up',
  extreme_close_up: 'ECU',
  insert: 'Insert',
  over_shoulder: 'OTS',
  pov: 'POV',
};

const ACTION_KIND_LABELS: Record<OdinCounselWorkspaceAction['kind'], string> = {
  patch_shot_card: 'Shot Patch',
  apply_motion_blueprint: 'Motion Rig',
  draft_world_asset: 'World Asset',
  append_shot_cards: 'Append Shots',
  recommend_finishing_grade: 'LUT Grade',
  stage_keyframe_pair: 'Keyframe Pair',
  stage_surgical_take_edit: 'Surgical Edit',
  stage_tts_dialogue: 'TTS Dialogue',
  stage_lyria_ost: 'Lyria OST',
};

async function readJsonSafely<T>(response: Response): Promise<T | null> {
  try {
    return (await response.json()) as T;
  } catch (err) {
    console.warn('[OdinCounselChatPanel] Failed parsing JSON response:', err);
    return null;
  }
}

function formatShotCode(shotNumber: number): string {
  return `S${String(shotNumber).padStart(2, '0')}`;
}

function formatShotChipLabel(shot: ForgeShotCard): string {
  const duration = Number.isFinite(shot.duration_seconds)
    ? `${Number(shot.duration_seconds.toFixed(1))}s`
    : '4s';
  return `${formatShotCode(shot.shot_number)} · ${SHOT_TYPE_SHORT[shot.shot_type]} · ${duration}`;
}

function formatGearLabel(telemetry: OdinComputeTelemetry): string {
  switch (telemetry.gear) {
    case 'instant_reflex':
      return 'Gear 0 · Instant';
    case 'fast_flash':
      return 'Gear 1 · Flash';
    case 'deep_think':
      return 'Gear 2 · Deep Think';
    case 'agentic_tools_multimodal': {
      const tools = telemetry.subToolsUsed ?? [];
      if (tools.includes('code_execution')) return 'Gear 3 · Python Math';
      if (tools.includes('google_search') || tools.includes('url_context')) {
        return 'Gear 3 · Grounded Web';
      }
      if (tools.includes('multimodal_sight')) return 'Gear 3 · Vision Sight';
      return 'Gear 3 · Agentic';
    }
    default:
      return 'Gear 1 · Flash';
  }
}

function formatBillingChip(
  billingMode: OdinChatMessageRecord['billing_mode'],
  sparkCreditsCharged: number
): string {
  if (billingMode === 'byok') return 'BYOK · $0';
  if (billingMode === 'free_daily') return 'Free Turn';
  if (billingMode === 'offline_reflex') return 'Offline · $0';
  if (sparkCreditsCharged > 0) return `${sparkCreditsCharged} ⚡`;
  return '$0';
}

function renderInlineMarkdown(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const tokenRe = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null = tokenRe.exec(text);
  let idx = 0;

  while (match !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**') && token.length > 4) {
      nodes.push(
        <strong
          key={`${keyPrefix}-b-${idx}`}
          className="font-semibold text-[#191817]"
        >
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('`') && token.endsWith('`') && token.length > 2) {
      nodes.push(
        <span
          key={`${keyPrefix}-c-${idx}`}
          className="inline-block rounded-md border border-[#DCD9D0] bg-[#ECE9E1] px-1.5 py-0.5 text-[12px] font-medium text-[#191817] break-words [overflow-wrap:anywhere]"
        >
          {token.slice(1, -1)}
        </span>
      );
    } else {
      nodes.push(token);
    }
    lastIndex = match.index + token.length;
    idx += 1;
    match = tokenRe.exec(text);
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

function SafeCounselMarkdown({ content }: { content: string }) {
  const blocks = useMemo(() => {
    const rawBlocks = content
      .replace(/\r\n/g, '\n')
      .split(/\n{2,}/)
      .map((chunk) => chunk.trim())
      .filter(Boolean);

    return rawBlocks.map((block, blockIndex) => {
      const lines = block.split('\n').map((line) => line.trim()).filter(Boolean);
      const isUnordered =
        lines.length > 0 && lines.every((line) => /^[-*•]\s+/.test(line));
      const isOrdered =
        lines.length > 0 && lines.every((line) => /^\d+[.)]\s+/.test(line));

      if (isUnordered) {
        return {
          key: `ul-${blockIndex}`,
          kind: 'ul' as const,
          items: lines.map((line) => line.replace(/^[-*•]\s+/, '')),
        };
      }

      if (isOrdered) {
        return {
          key: `ol-${blockIndex}`,
          kind: 'ol' as const,
          items: lines.map((line) => line.replace(/^\d+[.)]\s+/, '')),
        };
      }

      return {
        key: `p-${blockIndex}`,
        kind: 'p' as const,
        items: lines,
      };
    });
  }, [content]);

  return (
    <div className="min-w-0 max-w-full space-y-2 text-[13px] leading-relaxed text-[#191817] break-words [overflow-wrap:anywhere]">
      {blocks.map((block) => {
        if (block.kind === 'ul') {
          return (
            <ul
              key={block.key}
              className="list-disc space-y-1 pl-4 text-[13px] leading-relaxed text-[#191817]"
            >
              {block.items.map((item, idx) => (
                <li key={`${block.key}-${idx}`}>
                  {renderInlineMarkdown(item, `${block.key}-${idx}`)}
                </li>
              ))}
            </ul>
          );
        }

        if (block.kind === 'ol') {
          return (
            <ol
              key={block.key}
              className="list-decimal space-y-1 pl-4 text-[13px] leading-relaxed text-[#191817]"
            >
              {block.items.map((item, idx) => (
                <li key={`${block.key}-${idx}`}>
                  {renderInlineMarkdown(item, `${block.key}-${idx}`)}
                </li>
              ))}
            </ol>
          );
        }

        return (
          <p key={block.key} className="whitespace-pre-wrap">
            {block.items.map((line, idx) => (
              <span key={`${block.key}-${idx}`}>
                {idx > 0 && <br />}
                {renderInlineMarkdown(line, `${block.key}-${idx}`)}
              </span>
            ))}
          </p>
        );
      })}
    </div>
  );
}

function isYoutubeUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === 'https:' &&
      /(?:^|\.)youtube\.com$|(?:^|\.)youtu\.be$/i.test(parsed.hostname)
    );
  } catch (err) {
    console.warn('[OdinCounselChatPanel] Invalid attachment URL check:', err);
    return false;
  }
}

function resolveTakeAttachmentUrl(take: ForgeShotTake): {
  kind: 'take_video' | 'youtube_url';
  url: string;
} | null {
  if (take.preview_video_url && isSafeOdinCitationHttpsUrl(take.preview_video_url)) {
    return {
      kind: isYoutubeUrl(take.preview_video_url) ? 'youtube_url' : 'take_video',
      url: take.preview_video_url,
    };
  }
  if (take.embed_provider === 'youtube' && take.embed_external_id) {
    const cleanId = take.embed_external_id.trim();
    if (/^[a-zA-Z0-9_-]{6,20}$/.test(cleanId)) {
      return {
        kind: 'youtube_url',
        url: `https://www.youtube.com/watch?v=${cleanId}`,
      };
    }
  }
  return null;
}

function buildLocalId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function OdinCounselChatPanel({
  seriesId,
  seriesTitle,
  defaultAspectRatio,
  seriesGenres,
  activeEpisodePlan,
  shotCards,
  worldAssets,
  takes,
  finishingProfile = null,
  activeRunes = [],
  motionBlueprints = [],
  matchedShotDna = [],
  makerLevel = 1,
  isCurator = false,
  isDocked = false,
  counselFocus = null,
  onClearCounselFocus,
  onSelectCounselShot,
  onOpenByokVault,
  onKeyboardCompactChange,
  onExecuteCounselAction,
}: OdinCounselChatPanelProps) {
  const [thread, setThread] = useState<OdinChatThreadRecord | null>(null);
  const [messages, setMessages] = useState<OdinChatMessageRecord[]>([]);
  const [activeMemories, setActiveMemories] = useState<OdinMemoryEngramRecord[]>([]);
  const [pendingMemories, setPendingMemories] = useState<OdinMemoryEngramRecord[]>([]);
  const [schema0019Applied, setSchema0019Applied] = useState<boolean>(true);
  const [freeManagedTurnsRemaining, setFreeManagedTurnsRemaining] = useState<number>(
    ODIN_COUNSEL_FREE_DAILY_TURNS
  );
  const [loadingThread, setLoadingThread] = useState<boolean>(true);
  const [sending, setSending] = useState<boolean>(false);

  const [voiceRegister, setVoiceRegister] = useState<OdinVoiceRegister>(() =>
    readOdinVoiceRegister()
  );
  const [computeOverride, setComputeOverride] = useState<OdinComputeOverrideMode>(() =>
    readOdinComputeOverride()
  );
  const [consentMode, setConsentMode] = useState<OdinMemoryConsentMode>(() =>
    readOdinMemoryConsentMode()
  );

  const [focusedShotId, setFocusedShotId] = useState<string | null>(
    counselFocus?.shotId ?? null
  );
  const [focusedTakeId, setFocusedTakeId] = useState<string | null>(
    counselFocus?.takeId ?? null
  );
  const [attachment, setAttachment] = useState<OdinCounselMediaAttachment | null>(null);
  const [customAttachmentUrl, setCustomAttachmentUrl] = useState<string>('');
  const [customAttachmentError, setCustomAttachmentError] = useState<string | null>(
    null
  );

  const [showFocusPicker, setShowFocusPicker] = useState<boolean>(false);
  const [showMemoryLedger, setShowMemoryLedger] = useState<boolean>(false);
  const [memoryFilterTab, setMemoryFilterTab] = useState<'user_global' | 'series_only'>(
    'user_global'
  );
  const [showManualMemoryForm, setShowManualMemoryForm] = useState<boolean>(false);
  const [manualMemoryKind, setManualMemoryKind] =
    useState<OdinEngramKind>('taste_preference');
  const [manualMemoryScope, setManualMemoryScope] = useState<
    'user_global' | 'series_only'
  >('user_global');
  const [manualMemorySummary, setManualMemorySummary] = useState<string>('');
  const [manualMemoryTags, setManualMemoryTags] = useState<string>('');
  const [manualMemoryBusy, setManualMemoryBusy] = useState<boolean>(false);
  const [busyMemoryKey, setBusyMemoryKey] = useState<string | null>(null);
  const [proposalResolution, setProposalResolution] = useState<
    Record<string, 'confirmed' | 'dismissed' | 'undone'>
  >({});

  const [draftText, setDraftText] = useState<string>(counselFocus?.prefillPrompt ?? '');
  const [expandedTelemetryIds, setExpandedTelemetryIds] = useState<
    Record<string, boolean>
  >({});
  const [busyActionIds, setBusyActionIds] = useState<Record<string, boolean>>({});
  const [appliedActionIds, setAppliedActionIds] = useState<Record<string, string>>({});
  const [actionErrors, setActionErrors] = useState<Record<string, string>>({});
  const [promotingActionIds, setPromotingActionIds] = useState<Record<string, boolean>>(
    {}
  );
  const [promotedActionIds, setPromotedActionIds] = useState<Record<string, string>>(
    {}
  );

  const [panelNotice, setPanelNotice] = useState<{
    tone: 'info' | 'success' | 'warning';
    text: string;
  } | null>(null);
  const [hasByokKey, setHasByokKey] = useState<boolean>(false);
  const [isComposerFocused, setIsComposerFocused] = useState<boolean>(false);
  const [isCompactKeyboard, setIsCompactKeyboard] = useState<boolean>(false);
  const [showScrollLatest, setShowScrollLatest] = useState<boolean>(false);
  const [lastFailedTurnText, setLastFailedTurnText] = useState<string | null>(null);

  const mountedRef = useRef<boolean>(true);
  const abortControllersRef = useRef<Set<AbortController>>(new Set());
  const actionTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const turnTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeTurnControllerRef = useRef<AbortController | null>(null);
  const abortedByUserRef = useRef<boolean>(false);
  const userScrolledUpRef = useRef<boolean>(false);
  const prevMessagesLenRef = useRef<number>(0);
  const listScrollRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const lastPrefillRef = useRef<string | null>(counselFocus?.prefillPrompt ?? null);

  const trackAbortController = useCallback((): AbortController => {
    const controller = new AbortController();
    abortControllersRef.current.add(controller);
    return controller;
  }, []);

  const releaseAbortController = useCallback((controller: AbortController): void => {
    abortControllersRef.current.delete(controller);
  }, []);

  const showTimedNotice = useCallback(
    (tone: 'info' | 'success' | 'warning', text: string, durationMs = 5000): void => {
      if (!mountedRef.current) return;
      setPanelNotice({ tone, text });
      if (noticeTimerRef.current) {
        clearTimeout(noticeTimerRef.current);
      }
      noticeTimerRef.current = setTimeout(() => {
        noticeTimerRef.current = null;
        if (mountedRef.current) {
          setPanelNotice(null);
        }
      }, durationMs);
    },
    []
  );

  // Lifecycle cleanup for timers and inflight requests
  useEffect(() => {
    mountedRef.current = true;
    const controllers = abortControllersRef.current;
    const timers = actionTimersRef.current;
    return () => {
      mountedRef.current = false;
      for (const controller of controllers) {
        controller.abort();
      }
      controllers.clear();
      for (const timer of timers.values()) {
        clearTimeout(timer);
      }
      timers.clear();
      if (noticeTimerRef.current) {
        clearTimeout(noticeTimerRef.current);
        noticeTimerRef.current = null;
      }
      if (turnTimeoutRef.current) {
        clearTimeout(turnTimeoutRef.current);
        turnTimeoutRef.current = null;
      }
      activeTurnControllerRef.current = null;
      onKeyboardCompactChange?.(false);
    };
  }, [onKeyboardCompactChange]);

  // Detect compact mobile virtual keyboard height and report to drawer shell
  useEffect(() => {
    if (isDocked) {
      setIsCompactKeyboard(false);
      onKeyboardCompactChange?.(false);
      return;
    }

    const syncCompactKeyboard = () => {
      const vv = window.visualViewport;
      const vh = vv ? vv.height : window.innerHeight;
      const compact = vh > 0 && (vh < 540 || (isComposerFocused && vh < 620));
      setIsCompactKeyboard(compact);
      onKeyboardCompactChange?.(compact);
    };

    syncCompactKeyboard();
    const vv = window.visualViewport;
    vv?.addEventListener('resize', syncCompactKeyboard);
    window.addEventListener('resize', syncCompactKeyboard);
    return () => {
      vv?.removeEventListener('resize', syncCompactKeyboard);
      window.removeEventListener('resize', syncCompactKeyboard);
    };
  }, [isComposerFocused, isDocked, onKeyboardCompactChange]);

  // Track BYOK LLM availability
  useEffect(() => {
    const syncByok = () => {
      const headers = getBestOdinLlmByokHeader();
      setHasByokKey(Boolean(headers['x-ff-byok-key']));
    };
    syncByok();
    window.addEventListener(BYOK_UPDATED_EVENT, syncByok);
    window.addEventListener('focus', syncByok);
    return () => {
      window.removeEventListener(BYOK_UPDATED_EVENT, syncByok);
      window.removeEventListener('focus', syncByok);
    };
  }, []);

  // Sync external counselFocus targets (e.g. "Ask Odin" buttons from inspector/take bin)
  useEffect(() => {
    if (!counselFocus) return;
    if (counselFocus.shotId !== undefined) {
      setFocusedShotId(counselFocus.shotId ?? null);
    }
    if (counselFocus.takeId !== undefined) {
      setFocusedTakeId(counselFocus.takeId ?? null);
      if (counselFocus.takeId) {
        const matchedTake = takes.find((t) => t.id === counselFocus.takeId);
        if (matchedTake) {
          const resolved = resolveTakeAttachmentUrl(matchedTake);
          if (resolved) {
            setAttachment({
              kind: resolved.kind,
              label: `Take #${matchedTake.take_number} (${matchedTake.platform_slug})`,
              url: resolved.url,
              shotId: matchedTake.shot_card_id,
              takeId: matchedTake.id,
            });
          }
        }
      }
    }
    if (
      counselFocus.prefillPrompt &&
      counselFocus.prefillPrompt !== lastPrefillRef.current
    ) {
      lastPrefillRef.current = counselFocus.prefillPrompt;
      setDraftText(counselFocus.prefillPrompt);
      textareaRef.current?.focus();
    }
  }, [counselFocus, takes]);

  const scrollFeedToTop = useCallback(() => {
    const container = listScrollRef.current;
    if (!container) return;
    container.scrollTop = 0;
  }, []);

  const scrollToLatest = useCallback((smooth = true) => {
    const container = listScrollRef.current;
    if (!container) return;
    container.scrollTo({
      top: container.scrollHeight,
      behavior: smooth ? 'smooth' : 'auto',
    });
    userScrolledUpRef.current = false;
    setShowScrollLatest(false);
  }, []);

  const handleFeedScroll = useCallback(() => {
    const container = listScrollRef.current;
    if (!container) return;
    const distanceFromBottom =
      container.scrollHeight - container.scrollTop - container.clientHeight;
    const farFromBottom = distanceFromBottom > 120;
    userScrolledUpRef.current = farFromBottom;
    setShowScrollLatest(farFromBottom);
  }, []);

  // Auto-grow composer textarea
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const maxHeight = isCompactKeyboard ? 84 : 120;
    el.style.height = `${Math.min(maxHeight, Math.max(44, el.scrollHeight))}px`;
  }, [draftText, isCompactKeyboard]);

  // Keep opened Focus/Memory cards immediately visible at the top of the feed
  useEffect(() => {
    if (showMemoryLedger || showFocusPicker) {
      const container = listScrollRef.current;
      if (container) {
        container.scrollTop = 0;
      }
    }
  }, [showFocusPicker, showMemoryLedger]);

  // Scroll message stream container (never main page!) on new message / sending state
  useEffect(() => {
    const container = listScrollRef.current;
    if (!container) return;
    const grew = messages.length > prevMessagesLenRef.current;
    prevMessagesLenRef.current = messages.length;
    if ((grew || sending) && !showMemoryLedger && !showFocusPicker) {
      container.scrollTop = container.scrollHeight;
      userScrolledUpRef.current = false;
      setShowScrollLatest(false);
    }
  }, [messages.length, sending, showFocusPicker, showMemoryLedger]);

  // When keyboard opens, keep latest message visible smoothly if near bottom
  useEffect(() => {
    if (isCompactKeyboard && !userScrolledUpRef.current && !showMemoryLedger && !showFocusPicker) {
      scrollToLatest(true);
    }
  }, [isCompactKeyboard, scrollToLatest, showFocusPicker, showMemoryLedger]);

  const scopedShots = useMemo(() => {
    const filtered = activeEpisodePlan
      ? shotCards.filter((s) => s.episode_plan_id === activeEpisodePlan.id)
      : shotCards;
    return filtered.length > 0 ? filtered : shotCards;
  }, [activeEpisodePlan, shotCards]);

  const shotById = useMemo(
    () => new Map<string, ForgeShotCard>(shotCards.map((s) => [s.id, s])),
    [shotCards]
  );

  const focusedShot = useMemo(
    () => (focusedShotId ? shotById.get(focusedShotId) ?? null : null),
    [focusedShotId, shotById]
  );

  const firstSampleShotCode = useMemo(() => {
    if (focusedShot) return formatShotCode(focusedShot.shot_number);
    const second = scopedShots[1] ?? scopedShots[0];
    return second ? formatShotCode(second.shot_number) : 'S02';
  }, [focusedShot, scopedShots]);

  const starterPrompts = useMemo<ReadonlyArray<string>>(
    () => [
      'Critique my episode pacing',
      `Calculate 24fps X-sheet & cuts for ${firstSampleShotCode}`,
      `Stage ${firstSampleShotCode} for 9:16 sakuga impact`,
      '/audit',
    ],
    [firstSampleShotCode]
  );

  const workspaceAttachmentOptions = useMemo<OdinCounselMediaAttachment[]>(() => {
    const items: OdinCounselMediaAttachment[] = [];
    const candidateShots = focusedShot ? [focusedShot] : scopedShots.slice(0, 6);
    for (const shot of candidateShots) {
      const code = formatShotCode(shot.shot_number);
      if (shot.first_frame_url && isSafeOdinCitationHttpsUrl(shot.first_frame_url)) {
        items.push({
          kind: 'keyframe',
          label: `${code} Start Keyframe`,
          url: shot.first_frame_url,
          shotId: shot.id,
        });
      }
      if (shot.last_frame_url && isSafeOdinCitationHttpsUrl(shot.last_frame_url)) {
        items.push({
          kind: 'keyframe',
          label: `${code} End Keyframe`,
          url: shot.last_frame_url,
          shotId: shot.id,
        });
      }
    }
    const candidateTakes = focusedShot
      ? takes.filter((t) => t.shot_card_id === focusedShot.id)
      : takes.slice(0, 6);
    for (const take of candidateTakes) {
      const resolved = resolveTakeAttachmentUrl(take);
      if (!resolved) continue;
      const shot = take.shot_card_id ? shotById.get(take.shot_card_id) : null;
      const shotPrefix = shot ? `${formatShotCode(shot.shot_number)} · ` : '';
      items.push({
        kind: resolved.kind,
        label: `${shotPrefix}Take #${take.take_number} (${take.platform_slug})`,
        url: resolved.url,
        shotId: take.shot_card_id,
        takeId: take.id,
      });
    }
    return items.slice(0, 12);
  }, [focusedShot, scopedShots, shotById, takes]);

  const filteredActiveMemories = useMemo(() => {
    return activeMemories.filter((engram) =>
      memoryFilterTab === 'user_global'
        ? engram.series_id === null
        : engram.series_id === seriesId
    );
  }, [activeMemories, memoryFilterTab, seriesId]);

  const hydrateFromLocalFallback = useCallback((): void => {
    const localThread = readLocalOdinThread(seriesId);
    const localMessages = readLocalOdinMessages(seriesId);
    const localMemories = readLocalOdinMemories().filter(
      (engram) =>
        engram.status === 'active' &&
        (engram.series_id === null || engram.series_id === seriesId)
    );
    if (!mountedRef.current) return;
    setThread(localThread);
    setMessages(localMessages);
    setActiveMemories(localMemories);
    setPendingMemories([]);
  }, [seriesId]);

  // Hydrate thread, messages & Muninn memories on mount / series change
  useEffect(() => {
    const controller = trackAbortController();
    let active = true;

    const loadCounsel = async () => {
      setLoadingThread(true);
      try {
        const response = await fetch(
          `/api/forge/odin/chat?seriesId=${encodeURIComponent(seriesId)}`,
          {
            method: 'GET',
            cache: 'no-store',
            signal: controller.signal,
          }
        );
        if (!active || !mountedRef.current) return;
        if (!response.ok) {
          setSchema0019Applied(false);
          hydrateFromLocalFallback();
          return;
        }
        const data = await readJsonSafely<OdinCounselGetResponse>(response);
        if (!active || !mountedRef.current) return;
        if (!data?.ok) {
          setSchema0019Applied(false);
          hydrateFromLocalFallback();
          return;
        }

        setSchema0019Applied(Boolean(data.schema0019Applied));
        setFreeManagedTurnsRemaining(
          typeof data.freeManagedTurnsRemaining === 'number'
            ? data.freeManagedTurnsRemaining
            : ODIN_COUNSEL_FREE_DAILY_TURNS
        );

        if (!data.schema0019Applied) {
          hydrateFromLocalFallback();
          return;
        }

        const nextThread = data.thread ?? null;
        const nextMessages = Array.isArray(data.messages) ? data.messages : [];
        const nextActive = Array.isArray(data.activeMemories) ? data.activeMemories : [];
        const nextPending = Array.isArray(data.pendingMemories)
          ? data.pendingMemories
          : [];

        setThread(nextThread);
        setMessages(nextMessages);
        setActiveMemories(nextActive);
        setPendingMemories(nextPending);

        if (nextThread) {
          setVoiceRegister(nextThread.voice_register);
          writeOdinVoiceRegister(nextThread.voice_register);
          setConsentMode(nextThread.memory_consent_mode);
          writeOdinMemoryConsentMode(nextThread.memory_consent_mode);
          setComputeOverride(nextThread.default_compute_mode);
          writeOdinComputeOverride(nextThread.default_compute_mode);
          writeLocalOdinThread(seriesId, nextThread);
        }
        writeLocalOdinMessages(seriesId, nextMessages);
        writeLocalOdinMemories([...nextActive, ...nextPending]);
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return;
        console.warn('[OdinCounselChatPanel] Hydration fallback to localStorage:', err);
        if (!active || !mountedRef.current) return;
        setSchema0019Applied(false);
        hydrateFromLocalFallback();
      } finally {
        releaseAbortController(controller);
        if (active && mountedRef.current) {
          setLoadingThread(false);
        }
      }
    };

    void loadCounsel();

    return () => {
      active = false;
      controller.abort();
      releaseAbortController(controller);
    };
  }, [hydrateFromLocalFallback, releaseAbortController, seriesId, trackAbortController]);

  const patchThreadPreference = useCallback(
    async (patch: {
      voiceRegister?: OdinVoiceRegister;
      memoryConsentMode?: OdinMemoryConsentMode;
      defaultComputeMode?: OdinComputeOverrideMode;
    }): Promise<void> => {
      if (!thread?.id || !schema0019Applied) return;
      const controller = trackAbortController();
      try {
        const response = await fetch('/api/forge/odin/memory', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            threadId: thread.id,
            ...patch,
          }),
        });
        if (!response.ok) return;
        const data = await readJsonSafely<OdinMemoryApiResponse>(response);
        if (mountedRef.current && data?.thread) {
          setThread(data.thread);
          writeLocalOdinThread(seriesId, data.thread);
        }
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return;
        console.warn('[OdinCounselChatPanel] Thread preference sync skipped:', err);
      } finally {
        releaseAbortController(controller);
      }
    },
    [releaseAbortController, schema0019Applied, seriesId, thread?.id, trackAbortController]
  );

  const handleSelectVoiceRegister = useCallback(
    (next: OdinVoiceRegister) => {
      setVoiceRegister(next);
      writeOdinVoiceRegister(next);
      void patchThreadPreference({ voiceRegister: next });
    },
    [patchThreadPreference]
  );

  const handleSelectComputeOverride = useCallback(
    (next: OdinComputeOverrideMode) => {
      setComputeOverride(next);
      writeOdinComputeOverride(next);
      void patchThreadPreference({ defaultComputeMode: next });
    },
    [patchThreadPreference]
  );

  const handleSelectConsentMode = useCallback(
    (next: OdinMemoryConsentMode) => {
      setConsentMode(next);
      writeOdinMemoryConsentMode(next);
      void patchThreadPreference({ memoryConsentMode: next });
    },
    [patchThreadPreference]
  );

  const handleSelectFocusShot = useCallback(
    (nextShotId: string | null) => {
      setFocusedShotId(nextShotId);
      setFocusedTakeId(null);
      onSelectCounselShot?.(nextShotId);
    },
    [onSelectCounselShot]
  );

  const handleAttachCustomUrl = useCallback(() => {
    const clean = customAttachmentUrl.trim();
    if (!clean) {
      setCustomAttachmentError('Paste an HTTPS keyframe, video take, or YouTube URL.');
      return;
    }
    if (!isSafeOdinCitationHttpsUrl(clean)) {
      setCustomAttachmentError('Only public HTTPS URLs are allowed.');
      return;
    }
    setCustomAttachmentError(null);
    const kind: OdinCounselMediaAttachment['kind'] = isYoutubeUrl(clean)
      ? 'youtube_url'
      : /\.(mp4|webm|mov)(\?|$)/i.test(clean)
        ? 'take_video'
        : 'keyframe';
    setAttachment({
      kind,
      label:
        kind === 'youtube_url'
          ? 'YouTube Reference'
          : kind === 'take_video'
            ? 'HTTPS Take Clip'
            : 'HTTPS Keyframe',
      url: clean,
      shotId: focusedShotId,
    });
    setCustomAttachmentUrl('');
  }, [customAttachmentUrl, focusedShotId]);

  const persistLocalMemoriesSnapshot = useCallback(
    (nextActive: OdinMemoryEngramRecord[], nextPending: OdinMemoryEngramRecord[]) => {
      const otherSeries = readLocalOdinMemories().filter(
        (m) => m.series_id !== null && m.series_id !== seriesId
      );
      writeLocalOdinMemories([...nextActive, ...nextPending, ...otherSeries]);
    },
    [seriesId]
  );

  const handleCreateManualMemory = useCallback(async () => {
    const summary = manualMemorySummary.trim();
    if (summary.length < 8) {
      showTimedNotice('warning', 'Write at least 8 characters for Odin to remember.');
      return;
    }
    const triggerTags = manualMemoryTags
      .split(',')
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean)
      .slice(0, 6);
    const targetSeriesId = manualMemoryScope === 'series_only' ? seriesId : null;

    setManualMemoryBusy(true);
    const controller = trackAbortController();
    try {
      const response = await fetch('/api/forge/odin/memory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          action: 'create_manual',
          seriesId: targetSeriesId,
          engramKind: manualMemoryKind,
          scope: manualMemoryScope,
          summary,
          triggerTags,
        }),
      });
      const data = await readJsonSafely<OdinMemoryApiResponse>(response);
      if (!mountedRef.current) return;

      if (!response.ok) {
        showTimedNotice(
          'warning',
          data?.error?.trim() || 'Unable to save memory right now.'
        );
        return;
      }

      if (data?.ok && data.engram && data.schema0019Applied) {
        setSchema0019Applied(true);
        const nextActive = [
          data.engram,
          ...activeMemories.filter((m) => m.id !== data.engram?.id),
        ];
        setActiveMemories(nextActive);
        persistLocalMemoriesSnapshot(nextActive, pendingMemories);
        setMemoryFilterTab(manualMemoryScope);
        setManualMemorySummary('');
        setManualMemoryTags('');
        setShowManualMemoryForm(false);
        showTimedNotice('success', 'Saved to Muninn Memory.');
        return;
      }

      if (data?.schema0019Applied !== false) {
        showTimedNotice(
          'warning',
          data?.error?.trim() || 'Unable to save memory right now.'
        );
        return;
      }

      // Graceful pre-0019 local save
      const nowIso = new Date().toISOString();
      const localEngram: OdinMemoryEngramRecord = {
        id: buildLocalId('mem-local'),
        user_id: thread?.user_id ?? 'local-user',
        series_id: targetSeriesId,
        engram_kind: manualMemoryKind,
        summary,
        trigger_tags: triggerTags,
        source_message_id: null,
        confidence_score: 1,
        applied_count: 0,
        status: 'active',
        sha256_hash: computeMemoryEngramSha256({
          engramKind: manualMemoryKind,
          seriesId: targetSeriesId,
          summary,
        }),
        created_at: nowIso,
        updated_at: nowIso,
      };
      const nextActive = [
        localEngram,
        ...activeMemories.filter((m) => m.sha256_hash !== localEngram.sha256_hash),
      ];
      setActiveMemories(nextActive);
      persistLocalMemoriesSnapshot(nextActive, pendingMemories);
      setMemoryFilterTab(manualMemoryScope);
      setManualMemorySummary('');
      setManualMemoryTags('');
      setShowManualMemoryForm(false);
      showTimedNotice('info', 'Saved locally (apply migration 0019 for cloud sync).');
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return;
      console.warn('[OdinCounselChatPanel] Manual memory save fallback:', err);
      const nowIso = new Date().toISOString();
      const localEngram: OdinMemoryEngramRecord = {
        id: buildLocalId('mem-local'),
        user_id: thread?.user_id ?? 'local-user',
        series_id: targetSeriesId,
        engram_kind: manualMemoryKind,
        summary,
        trigger_tags: triggerTags,
        source_message_id: null,
        confidence_score: 1,
        applied_count: 0,
        status: 'active',
        sha256_hash: computeMemoryEngramSha256({
          engramKind: manualMemoryKind,
          seriesId: targetSeriesId,
          summary,
        }),
        created_at: nowIso,
        updated_at: nowIso,
      };
      const nextActive = [
        localEngram,
        ...activeMemories.filter((m) => m.sha256_hash !== localEngram.sha256_hash),
      ];
      if (mountedRef.current) {
        setActiveMemories(nextActive);
        persistLocalMemoriesSnapshot(nextActive, pendingMemories);
        setManualMemorySummary('');
        setManualMemoryTags('');
        setShowManualMemoryForm(false);
        showTimedNotice('info', 'Saved to local device memory.');
      }
    } finally {
      releaseAbortController(controller);
      if (mountedRef.current) {
        setManualMemoryBusy(false);
      }
    }
  }, [
    activeMemories,
    manualMemoryKind,
    manualMemoryScope,
    manualMemorySummary,
    manualMemoryTags,
    pendingMemories,
    persistLocalMemoriesSnapshot,
    releaseAbortController,
    seriesId,
    showTimedNotice,
    thread?.user_id,
    trackAbortController,
  ]);

  const handleDeleteMemory = useCallback(
    async (engramId: string, proposalKey?: string) => {
      setBusyMemoryKey(proposalKey ?? engramId);
      const isLocalOnly = engramId.startsWith('mem-local-');
      const controller = trackAbortController();
      try {
        if (!isLocalOnly && schema0019Applied) {
          const response = await fetch(
            `/api/forge/odin/memory?id=${encodeURIComponent(engramId)}`,
            {
              method: 'DELETE',
              headers: { 'Content-Type': 'application/json' },
              signal: controller.signal,
              body: JSON.stringify({ id: engramId }),
            }
          );
          if (!response.ok) {
            const errData = await readJsonSafely<OdinMemoryApiResponse>(response);
            showTimedNotice(
              'warning',
              errData?.error ?? 'Could not remove memory right now.'
            );
            return;
          }
        }
        if (!mountedRef.current) return;
        const nextActive = activeMemories.filter((m) => m.id !== engramId);
        const nextPending = pendingMemories.filter((m) => m.id !== engramId);
        setActiveMemories(nextActive);
        setPendingMemories(nextPending);
        persistLocalMemoriesSnapshot(nextActive, nextPending);
        if (proposalKey) {
          setProposalResolution((prev) => ({ ...prev, [proposalKey]: 'undone' }));
        }
        showTimedNotice('success', 'Memory forgotten.');
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return;
        console.warn('[OdinCounselChatPanel] Failed deleting memory:', err);
        showTimedNotice('warning', 'Unable to delete memory right now.');
      } finally {
        releaseAbortController(controller);
        if (mountedRef.current) {
          setBusyMemoryKey(null);
        }
      }
    },
    [
      activeMemories,
      pendingMemories,
      persistLocalMemoriesSnapshot,
      releaseAbortController,
      schema0019Applied,
      showTimedNotice,
      trackAbortController,
    ]
  );

  const handleConfirmMemoryProposal = useCallback(
    async (
      proposal: OdinMemoryProposal,
      sourceMessageId: string | null,
      proposalKey: string
    ) => {
      setBusyMemoryKey(proposalKey);
      const targetSeriesId = proposal.scope === 'series_only' ? seriesId : null;
      const controller = trackAbortController();
      try {
        const response = await fetch('/api/forge/odin/memory', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            action: 'confirm_consent',
            engramId: proposal.engramId ?? null,
            seriesId: targetSeriesId,
            engramKind: proposal.engramKind,
            scope: proposal.scope,
            summary: proposal.summary,
            triggerTags: proposal.triggerTags,
            sourceMessageId,
            sha256Hash: proposal.sha256Hash,
          }),
        });
        const data = await readJsonSafely<OdinMemoryApiResponse>(response);
        if (!mountedRef.current) return;

        if (!response.ok) {
          showTimedNotice(
            'warning',
            data?.error?.trim() || 'Unable to save memory right now.'
          );
          return;
        }

        if (data?.ok && data.engram && data.schema0019Applied) {
          const nextActive = [
            data.engram,
            ...activeMemories.filter((m) => m.id !== data.engram?.id),
          ];
          const nextPending = pendingMemories.filter(
            (m) =>
              m.id !== data.engram?.id && m.sha256_hash !== proposal.sha256Hash
          );
          setActiveMemories(nextActive);
          setPendingMemories(nextPending);
          persistLocalMemoriesSnapshot(nextActive, nextPending);
          setProposalResolution((prev) => ({
            ...prev,
            [proposalKey]: 'confirmed',
          }));
          showTimedNotice('success', 'Saved to Muninn Memory.');
          return;
        }

        if (data?.schema0019Applied !== false) {
          showTimedNotice(
            'warning',
            data?.error?.trim() || 'Unable to save memory right now.'
          );
          return;
        }

        // Local fallback when pre-0019
        const nowIso = new Date().toISOString();
        const localEngram: OdinMemoryEngramRecord = {
          id: buildLocalId('mem-local'),
          user_id: thread?.user_id ?? 'local-user',
          series_id: targetSeriesId,
          engram_kind: proposal.engramKind,
          summary: proposal.summary,
          trigger_tags: proposal.triggerTags,
          source_message_id: sourceMessageId,
          confidence_score: proposal.confidenceScore,
          applied_count: 0,
          status: 'active',
          sha256_hash: proposal.sha256Hash,
          created_at: nowIso,
          updated_at: nowIso,
        };
        const nextActive = [
          localEngram,
          ...activeMemories.filter((m) => m.sha256_hash !== proposal.sha256Hash),
        ];
        setActiveMemories(nextActive);
        persistLocalMemoriesSnapshot(nextActive, pendingMemories);
        setProposalResolution((prev) => ({ ...prev, [proposalKey]: 'confirmed' }));
        showTimedNotice('info', 'Saved locally to Muninn Memory.');
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return;
        console.warn('[OdinCounselChatPanel] Confirm memory failed:', err);
        showTimedNotice('warning', 'Unable to save memory right now.');
      } finally {
        releaseAbortController(controller);
        if (mountedRef.current) {
          setBusyMemoryKey(null);
        }
      }
    },
    [
      activeMemories,
      pendingMemories,
      persistLocalMemoriesSnapshot,
      releaseAbortController,
      seriesId,
      showTimedNotice,
      thread?.user_id,
      trackAbortController,
    ]
  );

  const handleDismissMemoryProposal = useCallback(
    async (proposal: OdinMemoryProposal, proposalKey: string) => {
      setBusyMemoryKey(proposalKey);
      const controller = trackAbortController();
      try {
        if (schema0019Applied) {
          await fetch('/api/forge/odin/memory', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({
              action: 'dismiss_consent',
              engramId: proposal.engramId ?? null,
              sha256Hash: proposal.sha256Hash,
            }),
          });
        }
        if (!mountedRef.current) return;
        const nextPending = pendingMemories.filter(
          (m) => m.id !== proposal.engramId && m.sha256_hash !== proposal.sha256Hash
        );
        setPendingMemories(nextPending);
        persistLocalMemoriesSnapshot(activeMemories, nextPending);
        setProposalResolution((prev) => ({ ...prev, [proposalKey]: 'dismissed' }));
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return;
        console.warn('[OdinCounselChatPanel] Dismiss memory failed:', err);
        if (mountedRef.current) {
          setProposalResolution((prev) => ({ ...prev, [proposalKey]: 'dismissed' }));
        }
      } finally {
        releaseAbortController(controller);
        if (mountedRef.current) {
          setBusyMemoryKey(null);
        }
      }
    },
    [
      activeMemories,
      pendingMemories,
      persistLocalMemoriesSnapshot,
      releaseAbortController,
      schema0019Applied,
      trackAbortController,
    ]
  );

  const handleExecuteAction = useCallback(
    async (action: OdinCounselWorkspaceAction) => {
      if (!onExecuteCounselAction) {
        setActionErrors((prev) => ({
          ...prev,
          [action.actionId]: 'Action dispatch is unavailable in this view.',
        }));
        return;
      }
      setBusyActionIds((prev) => ({ ...prev, [action.actionId]: true }));
      setActionErrors((prev) => {
        const copy = { ...prev };
        delete copy[action.actionId];
        return copy;
      });
      try {
        const result = await onExecuteCounselAction(action);
        if (!mountedRef.current) return;
        if (!result.ok) {
          setActionErrors((prev) => ({
            ...prev,
            [action.actionId]: result.message ?? 'Could not apply this staged action.',
          }));
          return;
        }
        setAppliedActionIds((prev) => ({
          ...prev,
          [action.actionId]: result.message ?? 'Applied & Saved',
        }));
        const existingTimer = actionTimersRef.current.get(action.actionId);
        if (existingTimer) clearTimeout(existingTimer);
        const timer = setTimeout(() => {
          actionTimersRef.current.delete(action.actionId);
          if (mountedRef.current) {
            setAppliedActionIds((prev) => {
              const copy = { ...prev };
              delete copy[action.actionId];
              return copy;
            });
          }
        }, 4500);
        actionTimersRef.current.set(action.actionId, timer);
      } catch (err) {
        console.warn('[OdinCounselChatPanel] Staged action failed:', err);
        if (mountedRef.current) {
          setActionErrors((prev) => ({
            ...prev,
            [action.actionId]:
              err instanceof Error ? err.message : 'Unable to apply action.',
          }));
        }
      } finally {
        if (mountedRef.current) {
          setBusyActionIds((prev) => {
            const copy = { ...prev };
            delete copy[action.actionId];
            return copy;
          });
        }
      }
    },
    [onExecuteCounselAction]
  );

  const handlePromoteGlobalCanon = useCallback(
    async (action: OdinCounselWorkspaceAction) => {
      if (!isCurator) return;
      setPromotingActionIds((prev) => ({ ...prev, [action.actionId]: true }));
      const controller = trackAbortController();
      try {
        const targetShotId =
          'shotId' in action.payload && typeof action.payload.shotId === 'string'
            ? action.payload.shotId
            : focusedShotId;
        const targetShot = targetShotId ? shotById.get(targetShotId) ?? null : null;
        const slugBase =
          action.kind === 'apply_motion_blueprint'
            ? action.payload.blueprintSlug
            : `${action.kind}-${action.title}`;
        const safeSlug = slugBase
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 64) || `counsel-shot-${Date.now()}`;

        const response = await fetch('/api/forge/odin/memory', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            action: 'promote_curator_global',
            seriesId,
            targetKind: 'shot_dna',
            summary: `${action.title} — ${action.afterSummary}`.slice(0, 280),
            shotDnaEntry: {
              slug: safeSlug,
              title: action.title.slice(0, 96),
              sourceLabel: 'Odin Counsel Curator Promotion',
              mediumTag: inferSeriesMediumTag({ seriesGenres, worldAssets }),
              aspectRatio: targetShot?.aspect_ratio ?? defaultAspectRatio,
              shotType: targetShot?.shot_type ?? 'medium',
              cameraMotion: targetShot?.camera_motion ?? 'static',
              tempoPacing:
                action.kind === 'apply_motion_blueprint' && action.payload.tempoPacing
                  ? action.payload.tempoPacing
                  : targetShot?.tempo_pacing ?? 'balanced',
              dnaSummary: (action.afterSummary || action.title).slice(0, 600),
              cameraBlockingRule: (
                action.rationale ||
                action.afterSummary ||
                action.title
              ).slice(0, 400),
              motionBlueprintSlug:
                action.kind === 'apply_motion_blueprint'
                  ? action.payload.blueprintSlug
                  : targetShot?.motion_blueprint_slug ?? null,
            },
          }),
        });
        const data = await readJsonSafely<OdinMemoryApiResponse>(response);
        if (!mountedRef.current) return;
        if (!response.ok || !data?.ok) {
          showTimedNotice(
            'warning',
            data?.error ?? data?.message ?? 'Global canon promotion requires Gate 1–3 clearance.'
          );
          return;
        }
        setPromotedActionIds((prev) => ({
          ...prev,
          [action.actionId]: data.message ?? 'Promoted to Global Canon',
        }));
        showTimedNotice('success', data.message ?? 'Promoted to Global Canon.');
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return;
        console.warn('[OdinCounselChatPanel] Global canon promotion failed:', err);
        showTimedNotice('warning', 'Unable to promote to Global Canon right now.');
      } finally {
        releaseAbortController(controller);
        if (mountedRef.current) {
          setPromotingActionIds((prev) => {
            const copy = { ...prev };
            delete copy[action.actionId];
            return copy;
          });
        }
      }
    },
    [
      defaultAspectRatio,
      focusedShotId,
      isCurator,
      releaseAbortController,
      seriesGenres,
      seriesId,
      shotById,
      showTimedNotice,
      trackAbortController,
      worldAssets,
    ]
  );

  const appendOfflineFallbackReply = useCallback(
    (
      messageText: string,
      optimisticUserMsg: OdinChatMessageRecord,
      priorMessages: OdinChatMessageRecord[],
      warningText?: string
    ) => {
      const offline = runDeterministicOfflineOdinCounsel({
        message: messageText,
        voiceRegister,
        seriesId,
        seriesTitle,
        seriesGenres,
        activeEpisodePlan,
        shotCards: scopedShots,
        worldAssets,
        focusedShotId,
        activeMemories,
        activeRunes,
        motionBlueprints,
        freeManagedTurnsRemaining,
        makerLevel,
        consentMode,
      });
      const nowIso = new Date().toISOString();
      const assistantMsg: OdinChatMessageRecord = {
        id: buildLocalId('msg-offline'),
        thread_id: thread?.id ?? `local-${seriesId}`,
        user_id: thread?.user_id ?? 'local-user',
        role: 'assistant',
        content: offline.replyMarkdown,
        focused_shot_id: focusedShotId,
        focused_take_id: focusedTakeId,
        compute_gear_used: offline.computeTelemetry.gear,
        compute_telemetry_json: offline.computeTelemetry,
        action_proposals_json: offline.workspaceActions,
        memory_proposals_json: offline.memoryProposals,
        recalled_context_json: offline.recalledContext,
        billing_mode: offline.billingMode,
        spark_credits_charged: offline.sparkCreditsCharged,
        model_used: offline.computeTelemetry.modelUsed,
        created_at: nowIso,
      };
      const nextMessages = [...priorMessages, optimisticUserMsg, assistantMsg];
      if (!mountedRef.current) return;
      setMessages(nextMessages);
      writeLocalOdinMessages(seriesId, nextMessages);
      if (warningText) {
        showTimedNotice('info', warningText);
      }
    },
    [
      activeEpisodePlan,
      activeMemories,
      activeRunes,
      consentMode,
      focusedShotId,
      focusedTakeId,
      freeManagedTurnsRemaining,
      makerLevel,
      motionBlueprints,
      scopedShots,
      seriesGenres,
      seriesId,
      seriesTitle,
      showTimedNotice,
      thread?.id,
      thread?.user_id,
      voiceRegister,
      worldAssets,
    ]
  );

  const handleStopTurn = useCallback(() => {
    const controller = activeTurnControllerRef.current;
    if (!controller) return;
    abortedByUserRef.current = true;
    if (turnTimeoutRef.current) {
      clearTimeout(turnTimeoutRef.current);
      turnTimeoutRef.current = null;
    }
    controller.abort();
  }, []);

  const handleSendMessage = useCallback(
    async (explicitText?: string) => {
      const text = (explicitText ?? draftText).trim();
      if (!text || sending) return;

      const priorMessages = messages;
      const nowIso = new Date().toISOString();
      const optimisticUserMsg: OdinChatMessageRecord = {
        id: buildLocalId('msg-user'),
        thread_id: thread?.id ?? `local-${seriesId}`,
        user_id: thread?.user_id ?? 'local-user',
        role: 'user',
        content: text,
        focused_shot_id: focusedShotId,
        focused_take_id: focusedTakeId,
        compute_gear_used: 'instant_reflex',
        compute_telemetry_json: {
          gear: 'instant_reflex',
          subToolsUsed: [],
          modelUsed: 'user-input',
        },
        action_proposals_json: [],
        memory_proposals_json: [],
        recalled_context_json: {
          shotDnaTitles: [],
          runeTitles: [],
          memorySummaries: [],
          crownRigRates: [],
        },
        billing_mode: 'offline_reflex',
        spark_credits_charged: 0,
        model_used: null,
        created_at: nowIso,
      };

      setLastFailedTurnText(null);
      setSending(true);
      setDraftText('');
      setMessages([...priorMessages, optimisticUserMsg]);

      const payload: OdinCounselTurnRequest = {
        seriesId,
        threadId: schema0019Applied ? thread?.id ?? null : null,
        episodePlanId: activeEpisodePlan?.id ?? null,
        message: text,
        voiceRegister,
        computeOverride,
        memoryConsentMode: consentMode,
        focusedShotId,
        focusedTakeId,
        attachment,
        workspaceDigest: {
          seriesTitle,
          seriesGenres: [...(seriesGenres ?? [])],
          mediumTag: inferSeriesMediumTag({ seriesGenres, worldAssets }),
          defaultAspectRatio,
          activeEpisodePlan,
          shotCards: scopedShots.slice(0, 24),
          worldAssets: worldAssets.slice(0, 24),
          takes: takes.slice(0, 24),
          finishingProfile,
          activeRunes: activeRunes.slice(0, 24),
          motionBlueprints: motionBlueprints.slice(0, 32),
          matchedShotDna: matchedShotDna.slice(0, 8),
        },
        localMemories: !schema0019Applied ? activeMemories.slice(0, 12) : undefined,
        localHistory: priorMessages.slice(-8).map((m) => ({
          role: m.role,
          content: m.content.slice(0, 1000),
        })),
      };

      const controller = trackAbortController();
      activeTurnControllerRef.current = controller;
      abortedByUserRef.current = false;
      let timedOut = false;
      if (turnTimeoutRef.current) {
        clearTimeout(turnTimeoutRef.current);
      }
      turnTimeoutRef.current = setTimeout(() => {
        timedOut = true;
        turnTimeoutRef.current = null;
        controller.abort();
      }, 35000);

      try {
        const response = await fetch('/api/forge/odin/chat', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...getBestOdinLlmByokHeader(),
          },
          signal: controller.signal,
          body: JSON.stringify(payload),
        });
        const data = await readJsonSafely<OdinCounselTurnResponse>(response);
        if (!mountedRef.current) return;

        if (!response.ok || !data?.ok) {
          setLastFailedTurnText(text);
          appendOfflineFallbackReply(
            text,
            optimisticUserMsg,
            priorMessages,
            data?.error ?? 'Switched to offline Counsel core while server is unavailable.'
          );
          return;
        }

        if (data.sparkCreditsCharged > 0) {
          dispatchSparkWalletUpdated();
        }
        setFreeManagedTurnsRemaining(data.freeManagedTurnsRemaining);
        setSchema0019Applied(Boolean(data.schema0019Applied));

        if (data.thread) {
          setThread(data.thread);
          writeLocalOdinThread(seriesId, data.thread);
        }

        const resolvedUserMsg = data.userMessage ?? optimisticUserMsg;
        const resolvedAssistantMsg: OdinChatMessageRecord = data.assistantMessage ?? {
          id: buildLocalId('msg-asst'),
          thread_id: data.thread?.id ?? thread?.id ?? `local-${seriesId}`,
          user_id: thread?.user_id ?? 'local-user',
          role: 'assistant',
          content: data.replyMarkdown,
          focused_shot_id: focusedShotId,
          focused_take_id: focusedTakeId,
          compute_gear_used: data.computeTelemetry.gear,
          compute_telemetry_json: data.computeTelemetry,
          action_proposals_json: data.workspaceActions,
          memory_proposals_json: data.memoryProposals,
          recalled_context_json: data.recalledContext,
          billing_mode: data.billingMode,
          spark_credits_charged: data.sparkCreditsCharged,
          model_used: data.computeTelemetry.modelUsed,
          created_at: new Date().toISOString(),
        };

        const nextMessages = [...priorMessages, resolvedUserMsg, resolvedAssistantMsg];
        setMessages(nextMessages);
        writeLocalOdinMessages(seriesId, nextMessages);

        // Reflect auto-saved memories immediately inside Muninn ledger
        const autoSaved = data.memoryProposals.filter((p) => p.status === 'active');
        if (autoSaved.length > 0) {
          const addedEngrams: OdinMemoryEngramRecord[] = autoSaved.map((p) => ({
            id: p.engramId ?? buildLocalId('mem-local'),
            user_id: thread?.user_id ?? 'local-user',
            series_id: p.scope === 'series_only' ? seriesId : null,
            engram_kind: p.engramKind,
            summary: p.summary,
            trigger_tags: p.triggerTags,
            source_message_id: resolvedAssistantMsg.id,
            confidence_score: p.confidenceScore,
            applied_count: 0,
            status: 'active',
            sha256_hash: p.sha256Hash,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          }));
          const existingHashes = new Set(activeMemories.map((m) => m.sha256_hash));
          const merged = [
            ...addedEngrams.filter((e) => !existingHashes.has(e.sha256_hash)),
            ...activeMemories,
          ];
          setActiveMemories(merged);
          persistLocalMemoriesSnapshot(merged, pendingMemories);
        }

        if (data.warning) {
          showTimedNotice('info', data.warning, 6500);
        }
        setAttachment(null);
        setLastFailedTurnText(null);
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') {
          if (!mountedRef.current) return;
          if (timedOut) {
            setMessages(priorMessages);
            setDraftText((prev) => (prev.trim() ? prev : text));
            setLastFailedTurnText(text);
            showTimedNotice(
              'warning',
              'Counsel turn timed out after 35s. Draft restored — tap Retry Turn.',
              8000
            );
            return;
          }
          if (abortedByUserRef.current) {
            setMessages(priorMessages);
            setDraftText((prev) => (prev.trim() ? prev : text));
            setLastFailedTurnText(text);
            showTimedNotice('info', 'Turn stopped. Your draft is restored.', 6500);
            return;
          }
          return;
        }
        console.warn('[OdinCounselChatPanel] Chat POST fallback to offline reflex:', err);
        setDraftText((prev) => (prev.trim() ? prev : text));
        setLastFailedTurnText(text);
        appendOfflineFallbackReply(
          text,
          optimisticUserMsg,
          priorMessages,
          'Offline reflex responded ($0 / 0 ⚡). Check connection for live Gears 1–3.'
        );
      } finally {
        if (turnTimeoutRef.current) {
          clearTimeout(turnTimeoutRef.current);
          turnTimeoutRef.current = null;
        }
        if (activeTurnControllerRef.current === controller) {
          activeTurnControllerRef.current = null;
        }
        releaseAbortController(controller);
        if (mountedRef.current) {
          setSending(false);
        }
      }
    },
    [
      activeEpisodePlan,
      activeMemories,
      activeRunes,
      appendOfflineFallbackReply,
      attachment,
      computeOverride,
      consentMode,
      defaultAspectRatio,
      draftText,
      finishingProfile,
      focusedShotId,
      focusedTakeId,
      matchedShotDna,
      messages,
      motionBlueprints,
      pendingMemories,
      persistLocalMemoriesSnapshot,
      releaseAbortController,
      schema0019Applied,
      scopedShots,
      sending,
      seriesGenres,
      seriesId,
      seriesTitle,
      showTimedNotice,
      takes,
      thread?.id,
      thread?.user_id,
      trackAbortController,
      voiceRegister,
      worldAssets,
    ]
  );

  const handleComposerKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void handleSendMessage();
    }
  };

  const memoryCountTotal = activeMemories.length + pendingMemories.length;

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-[#F6F4EF] text-[#191817] overflow-hidden">
      {/* Single-Row Context Bar */}
      <div
        data-testid="odin-counsel-context-bar"
        className="shrink-0 border-b border-[#E2DFD7] bg-[#FFFFFF] px-2 py-0.5"
      >
        <div className="flex flex-nowrap items-center gap-1.5 min-w-0">
          <button
            type="button"
            onClick={() => {
              const next = !showFocusPicker;
              setShowFocusPicker(next);
              if (next) scrollFeedToTop();
            }}
            aria-expanded={showFocusPicker}
            className="inline-flex min-h-[44px] min-w-0 flex-1 items-center gap-1 rounded-full border border-[#DCD9D0] bg-[#F6F4EF] px-2.5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
          >
            <Film className="h-3.5 w-3.5 shrink-0 text-[#C84B31]" aria-hidden="true" />
            <span className="truncate tabular-nums">
              {focusedShot ? formatShotChipLabel(focusedShot) : 'Episode'}
            </span>
            {showFocusPicker ? (
              <ChevronUp className="h-3.5 w-3.5 shrink-0 text-[#6E6A63]" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#6E6A63]" aria-hidden="true" />
            )}
          </button>

          {/* Written Voice Register Switcher: compact <select> on mobile/docked, 3-pill strip on sm:+ drawer */}
          <select
            aria-label="Odin Written Register"
            value={voiceRegister}
            onChange={(e) =>
              handleSelectVoiceRegister(e.target.value as OdinVoiceRegister)
            }
            className={`min-h-[44px] w-[124px] shrink-0 rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-2.5 text-base sm:text-xs font-semibold text-[#191817] focus:border-[#191817] focus:outline-none ${
              isDocked ? 'block' : 'sm:hidden'
            }`}
          >
            {VOICE_REGISTERS.map((reg) => (
              <option key={reg} value={reg}>
                {VOICE_REGISTER_META[reg].shortLabel}
              </option>
            ))}
          </select>

          {!isDocked && (
            <div
              role="tablist"
              aria-label="Odin Written Voice Register"
              className="hidden sm:inline-flex shrink-0 items-center gap-0.5 rounded-full border border-[#E2DFD7] bg-[#ECE9E1] p-0.5"
            >
              {VOICE_REGISTERS.map((reg) => {
                const active = voiceRegister === reg;
                const meta = VOICE_REGISTER_META[reg];
                return (
                  <button
                    key={reg}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => handleSelectVoiceRegister(reg)}
                    title={meta.subtitle}
                    className={`inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-full px-3 text-xs font-semibold whitespace-nowrap transition-colors ${
                      active
                        ? 'bg-[#191817] text-[#FAF9F6] shadow-[0_1px_3px_rgba(25,24,23,0.12)]'
                        : 'text-[#191817] hover:bg-[#FFFFFF]/70'
                    }`}
                  >
                    {meta.shortLabel}
                  </button>
                );
              })}
            </div>
          )}

          <button
            type="button"
            data-testid="odin-counsel-memory-btn"
            aria-label={`Memory (${memoryCountTotal})`}
            onClick={() => {
              const next = !showMemoryLedger;
              setShowMemoryLedger(next);
              if (next) scrollFeedToTop();
            }}
            aria-expanded={showMemoryLedger}
            className={`inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-full border px-2 text-xs font-semibold whitespace-nowrap transition-colors ${
              showMemoryLedger
                ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                : pendingMemories.length > 0
                  ? 'border-[#C84B31]/40 bg-[#FBF1EE] text-[#C84B31] hover:bg-[#F5E4DE]'
                  : 'border-[#DCD9D0] bg-[#ECE9E1] text-[#191817] hover:bg-[#E2DFD7]'
            }`}
          >
            <Brain className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className={isDocked ? 'tabular-nums' : 'sm:hidden tabular-nums'}>
              Mem ({memoryCountTotal})
            </span>
            {!isDocked && (
              <span className="hidden sm:inline tabular-nums">
                Memory ({memoryCountTotal})
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Scrollable Written Message Stream + Expandable Focus/Memory Cards */}
      <div className="relative flex flex-1 min-h-0 flex-col overflow-hidden">
        <div
          ref={listScrollRef}
          onScroll={handleFeedScroll}
          data-testid="odin-counsel-scroll-feed"
          className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 py-3 space-y-3"
        >
          {/* Expandable Active Focus & Attachment Picker */}
          {showFocusPicker && (
            <div className="rounded-xl border border-[#E2DFD7] bg-[#FFFFFF] p-3 space-y-2.5 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                  Active Focus &amp; Reference
                </p>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      handleSelectFocusShot(null);
                      setAttachment(null);
                      onClearCounselFocus?.();
                    }}
                    className="inline-flex min-h-[44px] items-center rounded-full px-2.5 text-[11px] font-semibold text-[#6E6A63] hover:bg-[#ECE9E1] hover:text-[#191817]"
                  >
                    Reset
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowFocusPicker(false)}
                    aria-label="Close focus picker"
                    className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[#DCD9D0] bg-[#F6F4EF] text-[#191817] hover:bg-[#ECE9E1]"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="odin-counsel-shot-focus"
                  className="block text-[11px] font-semibold text-[#191817]"
                >
                  Focused Shot
                </label>
                <select
                  id="odin-counsel-shot-focus"
                  value={focusedShotId ?? ''}
                  onChange={(e) => handleSelectFocusShot(e.target.value || null)}
                  className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] px-3 text-base sm:text-xs font-semibold text-[#191817] focus:border-[#191817] focus:outline-none"
                >
                  <option value="">Episode Overview ({scopedShots.length} shots)</option>
                  {scopedShots.map((shot) => (
                    <option key={shot.id} value={shot.id}>
                      {formatShotChipLabel(shot)} — {shot.target_model || 'Veo'}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <p className="flex items-center gap-1.5 text-[11px] font-semibold text-[#191817]">
                  <ImagePlus className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
                  <span>Attach Keyframe / Take</span>
                </p>
                {workspaceAttachmentOptions.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {workspaceAttachmentOptions.map((opt) => {
                      const selected = attachment?.url === opt.url;
                      return (
                        <button
                          key={`${opt.kind}-${opt.url}`}
                          type="button"
                          onClick={() => setAttachment(selected ? null : opt)}
                          className={`inline-flex min-h-[44px] max-w-full items-center gap-1.5 rounded-full border px-3 text-[11px] font-semibold transition-colors ${
                            selected
                              ? 'border-[#3B6E5C] bg-[#E6EFEA] text-[#3B6E5C]'
                              : 'border-[#DCD9D0] bg-[#F6F4EF] text-[#191817] hover:bg-[#ECE9E1]'
                          }`}
                        >
                          <Paperclip className="h-3 w-3 shrink-0" aria-hidden="true" />
                          <span className="truncate">{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-1.5 sm:flex-nowrap">
                  <input
                    type="url"
                    value={customAttachmentUrl}
                    onChange={(e) => setCustomAttachmentUrl(e.target.value)}
                    placeholder="https://... keyframe, take .mp4, or YouTube URL"
                    aria-label="Attach HTTPS keyframe, take video, or YouTube URL"
                    className="min-h-[44px] w-full min-w-0 flex-1 rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#6E6A63]/75 focus:border-[#191817] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleAttachCustomUrl}
                    className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-xl bg-[#191817] px-3.5 text-xs font-semibold text-[#FAF9F6] hover:bg-[#191817]/90"
                  >
                    Attach
                  </button>
                </div>
                {customAttachmentError && (
                  <p className="text-[11px] font-medium text-[#C84B31] break-words [overflow-wrap:anywhere]">
                    {customAttachmentError}
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Inline Muninn Memory Ledger (Scrolls naturally inside feed — no nested trap!) */}
          {showMemoryLedger && (
            <section
              aria-label="Muninn Memory Ledger"
              className="rounded-xl border border-[#E2DFD7] bg-[#FFFFFF] p-3 space-y-3 min-w-0"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#191817]">
                    Muninn Memory Ledger
                  </p>
                  <p className="text-[11px] text-[#6E6A63] break-words [overflow-wrap:anywhere]">
                    {
                      CONSENT_MODE_OPTIONS.find((opt) => opt.id === consentMode)
                        ?.hint
                    }
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {!schema0019Applied && (
                    <span className="rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-2 py-0.5 text-[10px] font-semibold text-[#6E6A63]">
                      Local
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowMemoryLedger(false)}
                    aria-label="Close memory ledger"
                    className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[#DCD9D0] bg-[#F6F4EF] text-[#191817] hover:bg-[#ECE9E1]"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {/* Single-Row Consent Mode Pills */}
              <div
                role="radiogroup"
                aria-label="Memory Consent Mode"
                className="flex flex-nowrap items-center gap-1 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-1"
              >
                {CONSENT_MODE_OPTIONS.map((opt) => {
                  const selected = consentMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => handleSelectConsentMode(opt.id)}
                      className={`inline-flex flex-1 min-h-[44px] min-w-0 items-center justify-center rounded-lg px-1.5 text-[11px] font-semibold whitespace-nowrap transition-colors ${
                        selected
                          ? 'bg-[#191817] text-[#FAF9F6]'
                          : 'text-[#191817] hover:bg-[#ECE9E1]'
                      }`}
                    >
                      <span className="truncate">{opt.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Pending Consent Engrams */}
              {pendingMemories.length > 0 && (
                <div className="space-y-2 rounded-xl border border-[#C84B31]/25 bg-[#FBF1EE] p-2.5">
                  <p className="text-[11px] font-semibold text-[#C84B31]">
                    Awaiting Your Approval ({pendingMemories.length})
                  </p>
                  {pendingMemories.map((engram) => {
                    const prop: OdinMemoryProposal = {
                      proposalId: engram.id,
                      engramKind: engram.engram_kind,
                      scope: engram.series_id ? 'series_only' : 'user_global',
                      summary: engram.summary,
                      triggerTags: engram.trigger_tags,
                      confidenceScore: engram.confidence_score,
                      sha256Hash: engram.sha256_hash,
                      status: 'pending_consent',
                      engramId: engram.id,
                    };
                    const busy = busyMemoryKey === engram.id;
                    return (
                      <div
                        key={engram.id}
                        className="rounded-lg border border-[#E2DFD7] bg-[#FFFFFF] p-2.5 space-y-2 min-w-0"
                      >
                        <p className="text-xs text-[#191817] break-words [overflow-wrap:anywhere]">
                          {engram.summary}
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void handleConfirmMemoryProposal(
                                prop,
                                engram.source_message_id,
                                engram.id
                              )
                            }
                            className="inline-flex min-h-[44px] items-center gap-1 rounded-full bg-[#191817] px-3 text-[11px] font-semibold text-[#FAF9F6] hover:bg-[#191817]/90 disabled:opacity-60"
                          >
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Remember This</span>
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void handleDismissMemoryProposal(prop, engram.id)
                            }
                            className="inline-flex min-h-[44px] items-center rounded-full border border-[#DCD9D0] bg-[#FFFFFF] px-3 text-[11px] font-semibold text-[#191817] hover:bg-[#ECE9E1] disabled:opacity-60"
                          >
                            Dismiss
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Filter Tabs */}
              <div className="grid grid-cols-2 gap-1 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-1">
                <button
                  type="button"
                  onClick={() => setMemoryFilterTab('user_global')}
                  className={`inline-flex min-h-[44px] min-w-0 items-center justify-center rounded-lg px-2 text-[11px] font-semibold transition-colors ${
                    memoryFilterTab === 'user_global'
                      ? 'bg-[#191817] text-[#FAF9F6]'
                      : 'text-[#191817] hover:bg-[#ECE9E1]'
                  }`}
                >
                  <span className="truncate">My Director Taste</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMemoryFilterTab('series_only')}
                  className={`inline-flex min-h-[44px] min-w-0 items-center justify-center rounded-lg px-2 text-[11px] font-semibold transition-colors ${
                    memoryFilterTab === 'series_only'
                      ? 'bg-[#191817] text-[#FAF9F6]'
                      : 'text-[#191817] hover:bg-[#ECE9E1]'
                  }`}
                >
                  <span className="truncate">This Series Canon</span>
                </button>
              </div>

              {/* Active Engrams List */}
              {filteredActiveMemories.length === 0 ? (
                <p className="rounded-lg border border-dashed border-[#DCD9D0] bg-[#F6F4EF] p-3 text-xs text-[#6E6A63] break-words [overflow-wrap:anywhere]">
                  No saved memories in this scope yet. Teach Odin a lasting taste or canon rule below.
                </p>
              ) : (
                <ul className="space-y-2">
                  {filteredActiveMemories.map((engram) => {
                    const busy = busyMemoryKey === engram.id;
                    return (
                      <li
                        key={engram.id}
                        className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-2.5 space-y-1.5 min-w-0 max-w-full"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <span className="inline-flex items-center rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2 py-0.5 text-[10px] font-semibold text-[#3B6E5C]">
                            {ENGRAM_KIND_LABELS[engram.engram_kind]}
                          </span>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleDeleteMemory(engram.id)}
                            className="inline-flex min-h-[44px] items-center gap-1 rounded-full border border-[#DCD9D0] bg-[#FFFFFF] px-2.5 text-[11px] font-semibold text-[#C84B31] hover:bg-[#FBF1EE] disabled:opacity-60"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Forget</span>
                          </button>
                        </div>
                        <p className="text-xs leading-relaxed text-[#191817] break-words [overflow-wrap:anywhere]">
                          {engram.summary}
                        </p>
                        {engram.trigger_tags.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {engram.trigger_tags.map((tag) => (
                              <span
                                key={tag}
                                className="rounded-full bg-[#ECE9E1] px-2 py-0.5 text-[10px] font-medium text-[#6E6A63] break-words [overflow-wrap:anywhere]"
                              >
                                {tag}
                              </span>
                            ))}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}

              {/* Manual + Teach Odin Preference Form */}
              {!showManualMemoryForm ? (
                <button
                  type="button"
                  onClick={() => {
                    setManualMemoryScope(memoryFilterTab);
                    setShowManualMemoryForm(true);
                  }}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#F6F4EF] px-3 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1]"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Teach Odin Preference</span>
                </button>
              ) : (
                <div className="rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] p-3 space-y-2.5 min-w-0">
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <select
                      aria-label="Memory kind"
                      value={manualMemoryKind}
                      onChange={(e) =>
                        setManualMemoryKind(e.target.value as OdinEngramKind)
                      }
                      className="min-h-[44px] w-full rounded-lg border border-[#DCD9D0] bg-[#FFFFFF] px-2.5 text-base sm:text-xs font-semibold text-[#191817]"
                    >
                      <option value="taste_preference">Director Taste</option>
                      <option value="series_canon_fact">Series Canon</option>
                      <option value="workflow_habit">Workflow Habit</option>
                      <option value="correction_lesson">Correction Lesson</option>
                    </select>
                    <select
                      aria-label="Memory scope"
                      value={manualMemoryScope}
                      onChange={(e) =>
                        setManualMemoryScope(
                          e.target.value === 'series_only'
                            ? 'series_only'
                            : 'user_global'
                        )
                      }
                      className="min-h-[44px] w-full rounded-lg border border-[#DCD9D0] bg-[#FFFFFF] px-2.5 text-base sm:text-xs font-semibold text-[#191817]"
                    >
                      <option value="user_global">My Director Taste (All Series)</option>
                      <option value="series_only">This Series Canon Only</option>
                    </select>
                  </div>
                  <textarea
                    rows={2}
                    value={manualMemorySummary}
                    onChange={(e) => setManualMemorySummary(e.target.value)}
                    placeholder="e.g., Favor 2-koma holds and desaturated Kodak 2383 shadows on rainy exteriors."
                    aria-label="Preference summary"
                    className="min-h-[44px] w-full rounded-lg border border-[#DCD9D0] bg-[#FFFFFF] px-3 py-2 text-base sm:text-xs text-[#191817] placeholder:text-[#6E6A63]/75 focus:border-[#191817] focus:outline-none"
                  />
                  <input
                    type="text"
                    value={manualMemoryTags}
                    onChange={(e) => setManualMemoryTags(e.target.value)}
                    placeholder="Optional tags: sakuga, pacing, rain"
                    aria-label="Memory trigger tags"
                    className="min-h-[44px] w-full rounded-lg border border-[#DCD9D0] bg-[#FFFFFF] px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#6E6A63]/75 focus:border-[#191817] focus:outline-none"
                  />
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={manualMemoryBusy}
                      onClick={() => void handleCreateManualMemory()}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:bg-[#191817]/90 disabled:opacity-60"
                    >
                      {manualMemoryBusy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <BookmarkCheck className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>Save Preference</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowManualMemoryForm(false)}
                      className="inline-flex min-h-[44px] items-center rounded-full border border-[#DCD9D0] bg-[#FFFFFF] px-3 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1]"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </section>
          )}

          {panelNotice && (
            <div
              role="status"
              className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-xs font-medium min-w-0 ${
                panelNotice.tone === 'success'
                  ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                  : panelNotice.tone === 'warning'
                    ? 'border-[#C84B31]/30 bg-[#FBF1EE] text-[#C84B31]'
                    : 'border-[#DCD9D0] bg-[#ECE9E1] text-[#191817]'
              }`}
            >
              {panelNotice.tone === 'success' ? (
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              )}
              <span className="min-w-0 break-words [overflow-wrap:anywhere]">
                {panelNotice.text}
              </span>
            </div>
          )}

          {lastFailedTurnText && !sending && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#C84B31]/30 bg-[#FBF1EE] px-3 py-2 min-w-0">
              <span className="min-w-0 flex-1 text-xs font-medium text-[#191817] break-words [overflow-wrap:anywhere]">
                Last live turn did not finish.
              </span>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => void handleSendMessage(lastFailedTurnText)}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#191817] px-3.5 text-xs font-semibold text-[#FAF9F6] hover:bg-[#191817]/90 transition-colors"
                >
                  <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Retry Turn</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLastFailedTurnText(null)}
                  aria-label="Dismiss retry prompt"
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-[#6E6A63] hover:bg-[#F5E4DE] hover:text-[#191817]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          {loadingThread ? (
            <div className="flex items-center justify-center rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-6 text-xs font-semibold text-[#6E6A63]">
              <Loader2
                className="mr-2 h-4 w-4 animate-spin text-[#C84B31]"
                aria-hidden="true"
              />
              <span>Opening Counsel Desk…</span>
            </div>
          ) : messages.length === 0 ? (
            <div className="space-y-3">
              <article className="rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-4 shadow-[0_2px_12px_rgba(25,24,23,0.03)] space-y-3">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#E2DFD7] bg-[#F6F4EF]">
                    <OdinIrisIcon size={20} />
                  </span>
                  <div className="min-w-0">
                    <p className="font-serif text-base font-medium text-[#191817]">
                      Odin Counsel · {VOICE_REGISTER_META[voiceRegister].shortLabel}
                    </p>
                    <p className="text-[11px] text-[#6E6A63]">
                      Written Co-Director · Ask First memory · Zero hidden edits
                    </p>
                  </div>
                </div>
                <p className="text-[13px] leading-relaxed text-[#191817]">
                  Bring a pacing problem, a shot framing choice, a 24fps X-sheet calculation, or a fresh take to dissect. I answer in crisp written verdicts and stage 1-tap cards you approve before anything changes on your board.
                </p>
                <div className="flex flex-wrap gap-1.5 text-[11px] font-semibold text-[#6E6A63]">
                  <span className="inline-flex items-center gap-1 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-2.5 py-1">
                    <ShieldCheck className="h-3.5 w-3.5 text-[#3B6E5C]" aria-hidden="true" />
                    <span>{activeRunes.length} Runes Loaded</span>
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-2.5 py-1 tabular-nums">
                    <Sparkles className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
                    <span>{scopedShots.length} Shots in Scope</span>
                  </span>
                </div>
              </article>

              {/* Starter Prompt Chips inside Scroll Feed */}
              <div className="flex flex-wrap gap-1.5">
                {starterPrompts.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => {
                      setDraftText(chip);
                      textareaRef.current?.focus();
                    }}
                    className="inline-flex min-h-[44px] max-w-full items-center rounded-full border border-[#DCD9D0] bg-[#FFFFFF] px-3 text-[11px] font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors text-left"
                  >
                    <span className="truncate">{chip}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => {
              if (msg.role === 'user') {
                const msgShot = msg.focused_shot_id
                  ? shotById.get(msg.focused_shot_id)
                  : null;
                return (
                  <div key={msg.id} className="flex justify-end">
                    <div className="max-w-[90%] rounded-2xl rounded-br-md border border-[#DCD9D0] bg-[#ECE9E1] px-3.5 py-2.5 space-y-1.5 min-w-0">
                      {msgShot && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-[#DCD9D0] bg-[#FFFFFF]/80 px-2 py-0.5 text-[10px] font-semibold tabular-nums text-[#6E6A63]">
                          <Film className="h-3 w-3 shrink-0" aria-hidden="true" />
                          <span>{formatShotCode(msgShot.shot_number)}</span>
                        </span>
                      )}
                      <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-[#191817] break-words [overflow-wrap:anywhere]">
                        {msg.content}
                      </p>
                    </div>
                  </div>
                );
              }

              const telemetry = msg.compute_telemetry_json;
              const recalled = msg.recalled_context_json;
              const recallTotal =
                (recalled?.shotDnaTitles?.length ?? 0) +
                (recalled?.runeTitles?.length ?? 0) +
                (recalled?.memorySummaries?.length ?? 0) +
                (recalled?.crownRigRates?.length ?? 0);
              const telemetryExpanded = Boolean(expandedTelemetryIds[msg.id]);
              const safeCitations = (telemetry?.citations ?? []).filter((c) =>
                isSafeOdinCitationHttpsUrl(c.uri)
              );
              const hasTelemetryDetail = Boolean(
                telemetry?.reasoningSummary ||
                  telemetry?.pythonCodeSnippet ||
                  telemetry?.pythonResultSummary ||
                  telemetry?.shortCircuitReason ||
                  safeCitations.length > 0 ||
                  recallTotal > 0
              );

              return (
                <article
                  key={msg.id}
                  className="rounded-2xl rounded-bl-md border border-[#E2DFD7] bg-[#FFFFFF] p-3.5 shadow-[0_2px_10px_rgba(25,24,23,0.03)] space-y-3 min-w-0 max-w-full"
                >
                  {/* Odin Card Identity Header */}
                  <div className="flex flex-wrap items-center justify-between gap-1.5 min-w-0">
                    <div className="flex items-center gap-2 min-w-0">
                      <OdinIrisIcon size={16} />
                      <span className="text-xs font-semibold text-[#191817]">
                        Odin Counsel
                      </span>
                      <span className="text-[11px] font-medium text-[#6E6A63]">
                        · {VOICE_REGISTER_META[voiceRegister].shortLabel}
                      </span>
                    </div>
                    <span className="inline-flex items-center rounded-full border border-[#DCD9D0] bg-[#F6F4EF] px-2 py-0.5 text-[10px] font-semibold tabular-nums text-[#6E6A63]">
                      {formatBillingChip(msg.billing_mode, msg.spark_credits_charged)}
                    </span>
                  </div>

                  {/* Safe Plain React Markdown Reply */}
                  <SafeCounselMarkdown content={msg.content} />

                  {/* Collapsible Compute & Recall Telemetry Strip */}
                  {telemetry && (
                    <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] overflow-hidden min-w-0 max-w-full">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedTelemetryIds((prev) => ({
                            ...prev,
                            [msg.id]: !prev[msg.id],
                          }))
                        }
                        aria-expanded={telemetryExpanded}
                        className="flex min-h-[44px] w-full flex-wrap items-center justify-between gap-2 px-3 py-1.5 text-left text-[11px] font-semibold text-[#191817] hover:bg-[#ECE9E1]/70 transition-colors"
                      >
                        <span className="inline-flex items-center gap-1.5 min-w-0">
                          {telemetry.subToolsUsed?.includes('google_search') ? (
                            <Globe
                              className="h-3.5 w-3.5 shrink-0 text-[#3B6E5C]"
                              aria-hidden="true"
                            />
                          ) : (
                            <Cpu
                              className="h-3.5 w-3.5 shrink-0 text-[#C84B31]"
                              aria-hidden="true"
                            />
                          )}
                          <span className="truncate">{formatGearLabel(telemetry)}</span>
                        </span>
                        <span className="inline-flex items-center gap-1.5 shrink-0 text-[#6E6A63] tabular-nums">
                          {recallTotal > 0 && <span>{recallTotal} recalled</span>}
                          {hasTelemetryDetail &&
                            (telemetryExpanded ? (
                              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                            ))}
                        </span>
                      </button>

                      {telemetryExpanded && (
                        <div className="border-t border-[#E2DFD7] px-3 py-2.5 space-y-2.5 text-xs min-w-0 max-w-full">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[#6E6A63] min-w-0">
                            <span className="font-semibold text-[#191817] break-words [overflow-wrap:anywhere]">
                              {telemetry.modelUsed}
                            </span>
                            {telemetry.shortCircuitReason && (
                              <span className="break-words [overflow-wrap:anywhere]">
                                · {telemetry.shortCircuitReason}
                              </span>
                            )}
                          </div>

                          {telemetry.reasoningSummary && (
                            <div className="rounded-lg border border-[#E2DFD7] bg-[#FFFFFF] p-2.5 space-y-1 min-w-0">
                              <p className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                                Reasoning Digest
                              </p>
                              <p className="text-xs leading-relaxed text-[#191817] break-words [overflow-wrap:anywhere]">
                                {telemetry.reasoningSummary}
                              </p>
                            </div>
                          )}

                          {(telemetry.pythonCodeSnippet ||
                            telemetry.pythonResultSummary) && (
                            <div className="rounded-lg border border-[#DCD9D0] bg-[#ECE9E1] p-2.5 space-y-1.5 min-w-0 max-w-full">
                              <p className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                                Python X-Sheet &amp; Math Verification
                              </p>
                              {telemetry.pythonCodeSnippet && (
                                <pre className="min-w-0 max-w-full overflow-x-auto whitespace-pre-wrap break-words [overflow-wrap:anywhere] rounded-lg border border-[#DCD9D0] bg-[#F6F4EF] p-2 font-sans text-[11px] leading-relaxed tabular-nums text-[#191817]">
                                  {telemetry.pythonCodeSnippet}
                                </pre>
                              )}
                              {telemetry.pythonResultSummary && (
                                <p className="font-sans text-xs font-semibold tabular-nums text-[#191817] whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                                  Result: {telemetry.pythonResultSummary}
                                </p>
                              )}
                            </div>
                          )}

                          {recallTotal > 0 && (
                            <div className="flex flex-wrap gap-1.5 text-[10px] font-semibold text-[#6E6A63]">
                              {recalled.shotDnaTitles.length > 0 && (
                                <span className="rounded-full border border-[#DCD9D0] bg-[#FFFFFF] px-2 py-0.5 tabular-nums">
                                  {recalled.shotDnaTitles.length} Shot DNA
                                </span>
                              )}
                              {recalled.runeTitles.length > 0 && (
                                <span className="rounded-full border border-[#DCD9D0] bg-[#FFFFFF] px-2 py-0.5 tabular-nums">
                                  {recalled.runeTitles.length} Runes
                                </span>
                              )}
                              {recalled.memorySummaries.length > 0 && (
                                <span className="rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2 py-0.5 tabular-nums text-[#3B6E5C]">
                                  {recalled.memorySummaries.length} Muninn Engrams
                                </span>
                              )}
                              {recalled.crownRigRates.length > 0 && (
                                <span className="rounded-full border border-[#DCD9D0] bg-[#FFFFFF] px-2 py-0.5 tabular-nums">
                                  {recalled.crownRigRates.length} Crown Rig Stats
                                </span>
                              )}
                            </div>
                          )}

                          {safeCitations.length > 0 && (
                            <div className="space-y-1 min-w-0 max-w-full">
                              <p className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                                Grounded Sources
                              </p>
                              <ul className="space-y-1 min-w-0 max-w-full">
                                {safeCitations.map((citation) => (
                                  <li key={citation.uri} className="min-w-0 max-w-full">
                                    <a
                                      href={citation.uri}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex min-h-[44px] min-w-0 max-w-full items-center gap-1.5 rounded-lg border border-[#DCD9D0] bg-[#FFFFFF] px-2.5 text-[11px] font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
                                    >
                                      <ExternalLink
                                        className="h-3.5 w-3.5 shrink-0 text-[#C84B31]"
                                        aria-hidden="true"
                                      />
                                      <span className="min-w-0 truncate break-words [overflow-wrap:anywhere]">
                                        {citation.title || citation.uri}
                                      </span>
                                    </a>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Explicit Memory Consent Cards */}
                  {msg.memory_proposals_json?.length > 0 && (
                    <div className="space-y-2">
                      {msg.memory_proposals_json.map((proposal) => {
                        const proposalKey = `${msg.id}:${proposal.proposalId || proposal.sha256Hash}`;
                        const resolution = proposalResolution[proposalKey];
                        const busy = busyMemoryKey === proposalKey;
                        const matchingActive = activeMemories.find(
                          (m) => m.sha256_hash === proposal.sha256Hash
                        );

                        if (resolution === 'dismissed') {
                          return (
                            <div
                              key={proposalKey}
                              className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3 py-2 text-[11px] font-medium text-[#6E6A63]"
                            >
                              Memory proposal dismissed.
                            </div>
                          );
                        }

                        if (resolution === 'undone') {
                          return (
                            <div
                              key={proposalKey}
                              className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3 py-2 text-[11px] font-medium text-[#6E6A63]"
                            >
                              Removed from Muninn Memory.
                            </div>
                          );
                        }

                        const isSavedActive =
                          proposal.status === 'active' || resolution === 'confirmed';

                        return (
                          <div
                            key={proposalKey}
                            className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3 space-y-2 min-w-0"
                          >
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Brain
                                className="h-3.5 w-3.5 shrink-0 text-[#3B6E5C]"
                                aria-hidden="true"
                              />
                              <span className="text-[11px] font-semibold text-[#191817]">
                                {proposal.scope === 'series_only'
                                  ? 'This Series Canon'
                                  : 'My Director Taste'}
                              </span>
                              <span className="rounded-full border border-[#DCD9D0] bg-[#FFFFFF] px-2 py-0.5 text-[10px] font-semibold text-[#6E6A63]">
                                {ENGRAM_KIND_LABELS[proposal.engramKind]}
                              </span>
                            </div>
                            <p className="text-xs leading-relaxed text-[#191817] break-words [overflow-wrap:anywhere]">
                              {proposal.summary}
                            </p>
                            <div className="flex flex-wrap items-center gap-2">
                              {isSavedActive ? (
                                <>
                                  <span className="inline-flex min-h-[36px] items-center gap-1 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-3 text-[11px] font-semibold text-[#3B6E5C]">
                                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                    <span>Saved to Memory</span>
                                  </span>
                                  {(proposal.engramId || matchingActive?.id) && (
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() =>
                                        void handleDeleteMemory(
                                          proposal.engramId ??
                                            matchingActive?.id ??
                                            '',
                                          proposalKey
                                        )
                                      }
                                      className="inline-flex min-h-[44px] items-center gap-1 rounded-full border border-[#DCD9D0] bg-[#FFFFFF] px-3 text-[11px] font-semibold text-[#191817] hover:bg-[#ECE9E1] disabled:opacity-60"
                                    >
                                      <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
                                      <span>Undo</span>
                                    </button>
                                  )}
                                </>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() =>
                                      void handleConfirmMemoryProposal(
                                        proposal,
                                        msg.id,
                                        proposalKey
                                      )
                                    }
                                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#191817] px-3.5 text-xs font-semibold text-[#FAF9F6] hover:bg-[#191817]/90 disabled:opacity-60"
                                  >
                                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                    <span>Remember This</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() =>
                                      void handleDismissMemoryProposal(
                                        proposal,
                                        proposalKey
                                      )
                                    }
                                    className="inline-flex min-h-[44px] items-center rounded-full border border-[#DCD9D0] bg-[#FFFFFF] px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] disabled:opacity-60"
                                  >
                                    Dismiss
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* 1-Tap Staged Workspace & Media Dispatch Cards */}
                  {msg.action_proposals_json?.length > 0 && (
                    <div className="space-y-2">
                      {msg.action_proposals_json.map((action) => {
                        const isBusy = Boolean(busyActionIds[action.actionId]);
                        const appliedBadge = appliedActionIds[action.actionId];
                        const errText = actionErrors[action.actionId];
                        const isPromoting = Boolean(promotingActionIds[action.actionId]);
                        const promotedText = promotedActionIds[action.actionId];

                        return (
                          <div
                            key={action.actionId}
                            className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3 space-y-2 min-w-0 max-w-full"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                              <span className="inline-flex items-center rounded-full border border-[#DCD9D0] bg-[#FFFFFF] px-2 py-0.5 text-[10px] font-semibold text-[#6E6A63]">
                                {ACTION_KIND_LABELS[action.kind]}
                              </span>
                              {action.estimatedCostLabel && (
                                <span className="inline-flex items-center rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-2 py-0.5 text-[10px] font-semibold tabular-nums text-[#191817]">
                                  {action.estimatedCostLabel}
                                </span>
                              )}
                            </div>

                            <div className="space-y-1">
                              <p className="text-xs font-semibold text-[#191817] break-words [overflow-wrap:anywhere]">
                                {action.title}
                              </p>
                              {action.rationale && (
                                <p className="text-[11px] leading-relaxed text-[#6E6A63] break-words [overflow-wrap:anywhere]">
                                  {action.rationale}
                                </p>
                              )}
                            </div>

                            <div className="rounded-lg border border-[#E2DFD7] bg-[#FFFFFF] p-2 space-y-1 text-[11px] min-w-0 max-w-full">
                              {action.beforeSummary && (
                                <p className="text-[#6E6A63] break-words [overflow-wrap:anywhere]">
                                  <span className="font-semibold text-[#191817]">
                                    Before:
                                  </span>{' '}
                                  {action.beforeSummary}
                                </p>
                              )}
                              <p className="text-[#191817] break-words [overflow-wrap:anywhere]">
                                <span className="font-semibold text-[#3B6E5C]">
                                  After:
                                </span>{' '}
                                {action.afterSummary}
                              </p>
                            </div>

                            {errText && (
                              <p className="text-[11px] font-medium text-[#C84B31] break-words [overflow-wrap:anywhere]">
                                {errText}
                              </p>
                            )}

                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleExecuteAction(action)}
                                className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-colors disabled:opacity-60 ${
                                  appliedBadge
                                    ? 'border border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                                    : 'bg-[#191817] text-[#FAF9F6] hover:bg-[#191817]/90'
                                }`}
                              >
                                {isBusy ? (
                                  <Loader2
                                    className="h-3.5 w-3.5 animate-spin"
                                    aria-hidden="true"
                                  />
                                ) : appliedBadge ? (
                                  <CheckCircle2
                                    className="h-3.5 w-3.5"
                                    aria-hidden="true"
                                  />
                                ) : (
                                  <Sparkles
                                    className="h-3.5 w-3.5"
                                    aria-hidden="true"
                                  />
                                )}
                                <span>{appliedBadge ?? 'Apply & Save'}</span>
                              </button>

                              {isCurator && (
                                <button
                                  type="button"
                                  disabled={isPromoting || Boolean(promotedText)}
                                  onClick={() => void handlePromoteGlobalCanon(action)}
                                  className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full border px-3 text-[11px] font-semibold transition-colors disabled:opacity-60 ${
                                    promotedText
                                      ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                                      : 'border-[#DCD9D0] bg-[#FFFFFF] text-[#191817] hover:bg-[#ECE9E1]'
                                  }`}
                                >
                                  {isPromoting ? (
                                    <Loader2
                                      className="h-3.5 w-3.5 animate-spin"
                                      aria-hidden="true"
                                    />
                                  ) : (
                                    <ShieldCheck
                                      className="h-3.5 w-3.5"
                                      aria-hidden="true"
                                    />
                                  )}
                                  <span>
                                    {promotedText ? 'Promoted' : 'Promote to Global Canon'}
                                  </span>
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </article>
              );
            })
          )}

          {sending && (
            <div className="flex items-center gap-2.5 rounded-2xl rounded-bl-md border border-[#E2DFD7] bg-[#FFFFFF] p-3.5 text-xs font-semibold text-[#6E6A63]">
              <Loader2
                className="h-4 w-4 shrink-0 animate-spin text-[#C84B31]"
                aria-hidden="true"
              />
              <span>
                Odin is drafting a written verdict (
                {
                  COMPUTE_OVERRIDE_OPTIONS.find((opt) => opt.id === computeOverride)
                    ?.label
                }
                )…
              </span>
            </div>
          )}
        </div>

        {/* Floating Jump-to-Latest Pill */}
        {showScrollLatest && (
          <button
            type="button"
            onClick={() => scrollToLatest(true)}
            aria-label="Scroll to latest message"
            className="absolute bottom-3 right-3 z-10 inline-flex min-h-[44px] items-center gap-1 rounded-full border border-[#DCD9D0] bg-[#191817] px-3.5 text-xs font-semibold text-[#FAF9F6] shadow-[0_6px_18px_rgba(25,24,23,0.18)] hover:bg-[#191817]/90 transition-colors"
          >
            <ArrowDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Latest</span>
          </button>
        )}
      </div>

      {/* Pinned Composer */}
      <div
        data-testid="odin-counsel-composer"
        className={`shrink-0 border-t border-[#E2DFD7] bg-[#FFFFFF] px-2.5 space-y-1.5 ${
          isCompactKeyboard
            ? 'pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))]'
            : 'pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))]'
        }`}
      >
        {/* Single-Row 4-Gear Compute Override Bar + Attach Trigger */}
        <div
          data-testid="odin-counsel-compute-bar"
          className="flex flex-nowrap items-center gap-1 min-w-0"
        >
          <div
            role="radiogroup"
            aria-label="Compute Gear Override"
            className="flex flex-1 min-w-0 items-center gap-0.5 rounded-xl border border-[#E2DFD7] bg-[#ECE9E1] p-0.5"
          >
            {COMPUTE_OVERRIDE_OPTIONS.map((opt) => {
              const active = computeOverride === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => handleSelectComputeOverride(opt.id)}
                  className={`inline-flex flex-1 min-h-[44px] min-w-0 items-center justify-center rounded-lg px-1 text-[11px] font-semibold whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-[#191817] text-[#FAF9F6] shadow-[0_1px_3px_rgba(25,24,23,0.12)]'
                      : 'text-[#191817] hover:bg-[#FFFFFF]/70'
                  }`}
                >
                  <span className={isDocked ? 'truncate' : 'sm:hidden truncate'}>
                    {opt.shortLabel}
                  </span>
                  {!isDocked && (
                    <span className="hidden sm:inline truncate">{opt.label}</span>
                  )}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => {
              const next = !showFocusPicker;
              setShowFocusPicker(next);
              if (next) scrollFeedToTop();
            }}
            aria-label="Attach keyframe or take"
            aria-expanded={showFocusPicker}
            className={`inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border transition-colors ${
              attachment || showFocusPicker
                ? 'border-[#3B6E5C] bg-[#E6EFEA] text-[#3B6E5C]'
                : 'border-[#DCD9D0] bg-[#FFFFFF] text-[#191817] hover:bg-[#ECE9E1]'
            }`}
          >
            <Paperclip className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Pending Attachment Pill */}
        {attachment && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-0.5 min-w-0">
            <span className="inline-flex min-w-0 items-center gap-1.5 text-[11px] font-semibold text-[#3B6E5C]">
              <Paperclip className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{attachment.label}</span>
            </span>
            <button
              type="button"
              onClick={() => setAttachment(null)}
              aria-label="Remove attached reference"
              className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full text-[#3B6E5C] hover:bg-[#DCE8E2]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Textarea + Stop / Send CTA */}
        <div className="flex items-end gap-1.5 min-w-0">
          <textarea
            ref={textareaRef}
            data-testid="odin-counsel-textarea"
            rows={1}
            value={draftText}
            onChange={(e) => setDraftText(e.target.value)}
            onKeyDown={handleComposerKeyDown}
            onFocus={() => setIsComposerFocused(true)}
            onBlur={() => setIsComposerFocused(false)}
            placeholder="Ask Odin Counsel… (/audit, /rig, /cost)"
            aria-label="Message Odin Counsel"
            className={`min-h-[44px] w-full min-w-0 flex-1 resize-none rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] px-3 text-base sm:text-[13px] leading-snug text-[#191817] placeholder:text-[#6E6A63]/75 focus:border-[#191817] focus:bg-[#FFFFFF] focus:outline-none ${
              isCompactKeyboard ? 'max-h-[84px] py-2' : 'max-h-[120px] py-2.5'
            }`}
          />
          {sending && (
            <button
              type="button"
              data-testid="odin-counsel-stop-btn"
              onClick={handleStopTurn}
              aria-label="Stop Odin Counsel response"
              className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-[#C84B31]/40 bg-[#FBF1EE] px-2.5 text-xs font-semibold text-[#C84B31] hover:bg-[#F5E4DE] transition-colors"
            >
              <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            data-testid="odin-counsel-send-btn"
            disabled={sending || !draftText.trim()}
            onClick={() => void handleSendMessage()}
            aria-label="Send message to Odin Counsel"
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#191817] px-3 text-xs font-semibold text-[#FAF9F6] hover:bg-[#191817]/90 transition-colors disabled:opacity-45"
          >
            {sending ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Send className="h-4 w-4" aria-hidden="true" />
            )}
            <span className={isDocked ? 'sr-only' : 'hidden sm:inline'}>Send</span>
          </button>
        </div>

        {/* Billing Status Footer (Hidden on Mobile Drawer & Compact Keyboard Mode) */}
        {!isCompactKeyboard && (
          <div
            className={`items-center justify-between gap-2 text-[11px] font-medium text-[#6E6A63] ${
              isDocked ? 'flex' : 'hidden sm:flex'
            }`}
          >
            <span className="tabular-nums truncate">
              {hasByokKey
                ? 'BYOK active ($0 markup)'
                : `Free turns: ${freeManagedTurnsRemaining}/${ODIN_COUNSEL_FREE_DAILY_TURNS} · Gears 0–3`}
            </span>
            <button
              type="button"
              onClick={onOpenByokVault}
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-full px-2 text-[11px] font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
            >
              <KeyRound className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>{hasByokKey ? 'Keys' : 'Connect Key'}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
