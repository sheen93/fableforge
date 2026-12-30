'use client';

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Copy,
  Download,
  FileCode2,
  FileUp,
  Loader2,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  BLUEPRINT_MAX_ARMORY_PRESETS,
  BLUEPRINT_MAX_BYTES,
  SAMPLE_ANIME_BLUEPRINT_MD,
  extractAndParseFableForgeBlueprint,
  previewAndSanitizeBlueprint,
  serializeWorkspaceToBlueprintMarkdown,
  slugifyBlueprintSegment,
  type BlueprintImportApiResponse,
  type BlueprintPreflightSummary,
  type ForgeBlueprintImportExportModalProps,
} from '@/lib/forge/blueprint-io';

type BlueprintTab = 'import' | 'export';
type BlueprintImportMode = 'create_or_upsert_series' | 'merge_into_active_series';

const MAX_KB = Math.round(BLUEPRINT_MAX_BYTES / 1024);

function formatEpisodeCode(seasonNumber: number, episodeNumber: number): string {
  return `S${String(seasonNumber).padStart(2, '0')}E${String(episodeNumber).padStart(2, '0')}`;
}

function formatDurationSeconds(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0s';
  return Number.isInteger(seconds) ? `${seconds}s` : `${seconds.toFixed(1)}s`;
}

function getByteLength(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}

function formatKb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0.0 KB';
  return `${(bytes / 1024).toFixed(1)} KB`;
}

async function readJsonResponseSafe(
  response: Response
): Promise<BlueprintImportApiResponse | null> {
  try {
    return (await response.json()) as BlueprintImportApiResponse;
  } catch (err) {
    console.warn(
      '[ForgeBlueprintImportExportModal] Failed to parse JSON response:',
      err instanceof Error ? err.message : 'invalid JSON'
    );
    return null;
  }
}

export function ForgeBlueprintImportExportModal({
  isOpen,
  initialTab = 'import',
  activeSeries = null,
  exportAvailable = true,
  activeEpisodePlan = null,
  worldAssets = [],
  shotCards = [],
  finishingProfile = null,
  armoryPresets = [],
  onClose,
  onImportSuccess,
}: ForgeBlueprintImportExportModalProps) {
  const titleId = useId();
  const importTabId = useId();
  const exportTabId = useId();
  const importPanelId = useId();
  const exportPanelId = useId();
  const rawEditorPanelId = useId();
  const rawEditorTextareaId = useId();
  const hygienePanelId = useId();
  const exportPreviewPanelId = useId();

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const importTabRef = useRef<HTMLButtonElement | null>(null);
  const exportTabRef = useRef<HTMLButtonElement | null>(null);
  const createRadioRef = useRef<HTMLButtonElement | null>(null);
  const mergeRadioRef = useRef<HTMLButtonElement | null>(null);
  const wasOpenRef = useRef(false);
  const isMountedRef = useRef(true);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingDownloadRef = useRef<{
    url: string;
    timer: ReturnType<typeof setTimeout>;
  } | null>(null);

  const [activeTab, setActiveTab] = useState<BlueprintTab>(initialTab);
  const [importMode, setImportMode] = useState<BlueprintImportMode>('create_or_upsert_series');
  const [rawText, setRawText] = useState('');
  const [loadedFileName, setLoadedFileName] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [rawEditorOpen, setRawEditorOpen] = useState(false);
  const [hygieneExpanded, setHygieneExpanded] = useState(false);
  const [exportPreviewOpen, setExportPreviewOpen] = useState(false);

  const [fileError, setFileError] = useState<string | null>(null);
  const [clipboardNotice, setClipboardNotice] = useState<{
    tone: 'info' | 'sage' | 'error';
    message: string;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [serverErrors, setServerErrors] = useState<string[]>([]);
  const [copiedExport, setCopiedExport] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  const clearPendingDownload = useCallback(() => {
    if (pendingDownloadRef.current) {
      clearTimeout(pendingDownloadRef.current.timer);
      URL.revokeObjectURL(pendingDownloadRef.current.url);
      pendingDownloadRef.current = null;
    }
  }, []);

  const clearCopyTimer = useCallback(() => {
    if (copyTimerRef.current) {
      clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      clearCopyTimer();
      clearPendingDownload();
    };
  }, [clearCopyTimer, clearPendingDownload]);

  // Sync activeTab when modal transitions from closed -> open
  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      setActiveTab(initialTab ?? 'import');
      setFileError(null);
      setClipboardNotice(null);
      setSubmitError(null);
      setServerErrors([]);
      setExportNotice(null);
      setIsDragging(false);
      setCopiedExport(false);
      clearCopyTimer();
      if (!activeSeries) {
        setImportMode('create_or_upsert_series');
      }
    }
    wasOpenRef.current = isOpen;
  }, [isOpen, initialTab, activeSeries, clearCopyTimer]);

  // Body scroll lock, focus entry/trap/restore & Escape close handler
  useEffect(() => {
    if (!isOpen) return;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusFirstElement = () => {
      const panel = dialogRef.current;
      if (!panel) return;
      const focusable = panel.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      if (focusable.length > 0) {
        focusable[0].focus();
      } else {
        panel.focus();
      }
    };
    const rafId = requestAnimationFrame(focusFirstElement);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        if (!submitting) {
          onClose();
        }
        return;
      }

      if (event.key === 'Tab' && dialogRef.current) {
        const focusable = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        ).filter((el) => el.offsetParent !== null);
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      cancelAnimationFrame(rafId);
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', handleKeyDown, true);
      previousFocusRef.current?.focus();
    };
  }, [isOpen, onClose, submitting]);

  const effectiveImportMode: BlueprintImportMode =
    importMode === 'merge_into_active_series' && activeSeries
      ? 'merge_into_active_series'
      : 'create_or_upsert_series';

  const preflight = useMemo<BlueprintPreflightSummary | null>(() => {
    if (!rawText.trim()) return null;
    const parsed = extractAndParseFableForgeBlueprint(rawText);
    return previewAndSanitizeBlueprint(parsed);
  }, [rawText]);

  const rawTextByteLength = useMemo(
    () => (rawText.length > 0 ? getByteLength(rawText) : 0),
    [rawText]
  );

  const exportedMarkdown = useMemo(() => {
    if (!activeSeries) return '';
    return serializeWorkspaceToBlueprintMarkdown({
      series: {
        title: activeSeries.title,
        slug: activeSeries.slug,
        logline: activeSeries.logline,
        synopsis: activeSeries.synopsis,
        formatType: activeSeries.formatType,
        genreTags: activeSeries.genreTags,
        primaryAspectRatio: activeSeries.primaryAspectRatio,
        coverPosterUrl: activeSeries.coverPosterUrl,
      },
      episodePlan: activeEpisodePlan ?? null,
      worldAssets,
      shotCards,
      finishingProfile: finishingProfile ?? null,
      armoryPresets,
    });
  }, [
    activeSeries,
    activeEpisodePlan,
    worldAssets,
    shotCards,
    finishingProfile,
    armoryPresets,
  ]);

  const exportedByteLength = useMemo(
    () => (exportedMarkdown ? getByteLength(exportedMarkdown) : 0),
    [exportedMarkdown]
  );

  const exportedArmoryCount = useMemo(
    () =>
      armoryPresets
        .filter((item) => item.source !== 'show_bible')
        .slice(0, BLUEPRINT_MAX_ARMORY_PRESETS).length,
    [armoryPresets]
  );

  const exportEpisodeCode = formatEpisodeCode(
    activeEpisodePlan?.season_number ?? 1,
    activeEpisodePlan?.episode_number ?? 1
  );

  const resetImportFeedback = useCallback(() => {
    setFileError(null);
    setClipboardNotice(null);
    setSubmitError(null);
    setServerErrors([]);
  }, []);

  const loadBlueprintFile = useCallback(
    async (file: File) => {
      resetImportFeedback();

      if (file.size > BLUEPRINT_MAX_BYTES) {
        setFileError(
          `File "${file.name}" exceeds the ${MAX_KB} KB safety limit (${formatKb(file.size)} received).`
        );
        return;
      }

      try {
        const text = await file.text();
        if (!isMountedRef.current) return;

        const byteLen = getByteLength(text);
        if (byteLen > BLUEPRINT_MAX_BYTES) {
          setFileError(
            `File "${file.name}" exceeds the ${MAX_KB} KB UTF-8 limit (${formatKb(byteLen)} received).`
          );
          return;
        }

        if (!text.trim()) {
          setFileError(`File "${file.name}" is empty.`);
          return;
        }

        setRawText(text);
        setLoadedFileName(file.name);
        setHygieneExpanded(false);
      } catch (err) {
        console.warn(
          '[ForgeBlueprintImportExportModal] Failed reading uploaded file:',
          err instanceof Error ? err.message : 'read error'
        );
        if (isMountedRef.current) {
          setFileError(
            `Could not read "${file.name}". Please check the file or paste the Blueprint text manually.`
          );
        }
      }
    },
    [resetImportFeedback]
  );

  const handleFileInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) {
      void loadBlueprintFile(file);
    }
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (!isDragging) {
      setIsDragging(true);
    }
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const nextTarget = event.relatedTarget as Node | null;
    if (!nextTarget || !event.currentTarget.contains(nextTarget)) {
      setIsDragging(false);
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) {
      void loadBlueprintFile(file);
    }
  };

  const handlePasteFromClipboard = async () => {
    resetImportFeedback();

    if (typeof navigator === 'undefined' || !navigator.clipboard?.readText) {
      setRawEditorOpen(true);
      setClipboardNotice({
        tone: 'info',
        message:
          'Clipboard reading is unavailable in this browser. Paste your Blueprint directly into the Raw Markdown / JSON Editor below.',
      });
      return;
    }

    try {
      const text = await navigator.clipboard.readText();
      if (!isMountedRef.current) return;

      if (!text.trim()) {
        setRawEditorOpen(true);
        setClipboardNotice({
          tone: 'info',
          message:
            'Your clipboard is empty. Copy a .ff.md Blueprint or paste directly into the editor below.',
        });
        return;
      }

      const byteLen = getByteLength(text);
      if (byteLen > BLUEPRINT_MAX_BYTES) {
        setFileError(
          `Clipboard content exceeds the ${MAX_KB} KB safety limit (${formatKb(byteLen)} received).`
        );
        return;
      }

      setRawText(text);
      setLoadedFileName(null);
      setHygieneExpanded(false);
      setClipboardNotice({
        tone: 'sage',
        message: `Pasted ${formatKb(byteLen)} from clipboard.`,
      });
    } catch (err) {
      console.warn(
        '[ForgeBlueprintImportExportModal] Clipboard read failed:',
        err instanceof Error ? err.message : 'permission denied'
      );
      if (isMountedRef.current) {
        setRawEditorOpen(true);
        setClipboardNotice({
          tone: 'info',
          message:
            'Clipboard permission was denied. Paste your Blueprint directly into the Raw Markdown / JSON Editor below.',
        });
      }
    }
  };

  const handleLoadSample = () => {
    resetImportFeedback();
    setRawText(SAMPLE_ANIME_BLUEPRINT_MD);
    setLoadedFileName('unbothered-legends-s01e01.ff.md');
    setHygieneExpanded(false);
  };

  const handleClearDraft = () => {
    resetImportFeedback();
    setRawText('');
    setLoadedFileName(null);
    setHygieneExpanded(false);
  };

  const handleTabKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault();
      const next: BlueprintTab = activeTab === 'import' ? 'export' : 'import';
      setActiveTab(next);
      if (next === 'import') {
        importTabRef.current?.focus();
      } else {
        exportTabRef.current?.focus();
      }
    } else if (event.key === 'Home') {
      event.preventDefault();
      setActiveTab('import');
      importTabRef.current?.focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      setActiveTab('export');
      exportTabRef.current?.focus();
    }
  };

  const handleImportSubmit = async () => {
    if (!preflight?.valid || submitting) return;

    setSubmitting(true);
    setSubmitError(null);
    setServerErrors([]);

    try {
      const response = await fetch('/api/forge/blueprint/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rawText,
          importMode: effectiveImportMode,
          targetSeriesId:
            effectiveImportMode === 'merge_into_active_series'
              ? activeSeries?.id
              : undefined,
        }),
      });

      const data = await readJsonResponseSafe(response);
      if (!isMountedRef.current) return;

      if (!response.ok || !data?.ok) {
        const returnedPreflightErrors = Array.isArray(data?.preflight?.errors)
          ? data.preflight.errors
          : [];
        setServerErrors(returnedPreflightErrors);
        setSubmitError(
          data?.error ||
            (returnedPreflightErrors.length > 0
              ? 'Blueprint validation failed on the server.'
              : `Could not import Blueprint (status ${response.status}). Please review the payload and try again.`)
        );
        setSubmitting(false);
        return;
      }

      setSubmitting(false);
      onImportSuccess(data);
      onClose();
    } catch (err) {
      console.warn(
        '[ForgeBlueprintImportExportModal] Blueprint import request failed:',
        err instanceof Error ? err.message : 'network error'
      );
      if (isMountedRef.current) {
        setSubmitError(
          'Network error while hydrating workspace. Please check your connection and try again.'
        );
        setSubmitting(false);
      }
    }
  };

  const handleDownloadBlueprint = () => {
    if (!activeSeries || !exportedMarkdown) return;
    setExportNotice(null);

    try {
      clearPendingDownload();
      const safeSlug = slugifyBlueprintSegment(
        activeSeries.slug || activeSeries.title,
        60
      );
      const ss = String(activeEpisodePlan?.season_number ?? 1).padStart(2, '0');
      const ee = String(activeEpisodePlan?.episode_number ?? 1).padStart(2, '0');
      const fileName = `${safeSlug}-s${ss}e${ee}.ff.md`;

      const blob = new Blob([exportedMarkdown], {
        type: 'text/markdown;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = fileName;
      anchor.rel = 'noopener';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();

      const timer = setTimeout(() => {
        URL.revokeObjectURL(url);
        if (pendingDownloadRef.current?.url === url) {
          pendingDownloadRef.current = null;
        }
      }, 1500);
      pendingDownloadRef.current = { url, timer };
    } catch (err) {
      console.warn(
        '[ForgeBlueprintImportExportModal] Download failed:',
        err instanceof Error ? err.message : 'blob error'
      );
      setExportNotice(
        'Could not trigger file download. Expand the preview below to copy the Blueprint manually.'
      );
      setExportPreviewOpen(true);
    }
  };

  const handleCopyBlueprint = async () => {
    if (!exportedMarkdown) return;
    setExportNotice(null);

    if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
      setExportPreviewOpen(true);
      setExportNotice(
        'Clipboard access is unavailable in this browser. Expand the preview below and copy manually.'
      );
      return;
    }

    try {
      await navigator.clipboard.writeText(exportedMarkdown);
      if (!isMountedRef.current) return;

      setCopiedExport(true);
      clearCopyTimer();
      copyTimerRef.current = setTimeout(() => {
        if (isMountedRef.current) {
          setCopiedExport(false);
        }
        copyTimerRef.current = null;
      }, 2000);
    } catch (err) {
      console.warn(
        '[ForgeBlueprintImportExportModal] Clipboard write failed:',
        err instanceof Error ? err.message : 'permission denied'
      );
      if (isMountedRef.current) {
        setExportPreviewOpen(true);
        setExportNotice(
          'Could not copy automatically. Expand the preview below and copy manually.'
        );
      }
    }
  };

  if (!isOpen) return null;

  const bp = preflight?.normalizedBlueprint;
  const epCode = bp
    ? formatEpisodeCode(bp.episodeArc.seasonNumber, bp.episodeArc.episodeNumber)
    : null;

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center sm:items-center sm:p-4">
      {/* Translucent Espresso Scrim */}
      <div
        aria-hidden="true"
        onClick={() => {
          if (!submitting) onClose();
        }}
        className="fixed inset-0 bg-[#161514]/55 backdrop-blur-[2px]"
      />

      {/* Accessible Dialog Panel */}
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative z-10 max-w-2xl w-full max-h-[90dvh] overflow-y-auto min-w-0 rounded-t-3xl sm:rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl focus:outline-none"
      >
        {/* Sticky Header & Segmented Tab Bar */}
        <header className="sticky top-0 z-10 border-b border-[#E2DFD7] bg-[#FFFFFF]/95 px-4 pt-4 pb-3.5 backdrop-blur-sm sm:px-6 space-y-3.5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="inline-flex items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-2.5 py-0.5 text-[11px] font-semibold text-[#57534E]">
                <FileCode2 className="h-3 w-3 shrink-0 text-[#C84B31]" aria-hidden="true" />
                <span>Portable .ff.md Spec</span>
              </div>
              <h2
                id={titleId}
                className="font-serif text-xl sm:text-2xl font-medium tracking-[-0.015em] text-[#191817] leading-tight"
              >
                Production Blueprint
              </h2>
              <p className="text-xs leading-relaxed text-[#57534E]">
                Import or export portable .ff.md episode specs.
              </p>
            </div>

            <button
              type="button"
              onClick={() => {
                if (!submitting) onClose();
              }}
              disabled={submitting}
              aria-label="Close Production Blueprint dialog"
              className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full border border-[#E2DFD7] bg-[#FFFFFF] text-[#191817] hover:bg-[#ECE9E1] disabled:opacity-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#191817]/30"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div
            role="tablist"
            aria-label="Blueprint actions"
            className="grid grid-cols-2 w-full sm:w-auto sm:inline-grid items-center gap-1 rounded-full border border-[#E2DFD7] bg-[#ECE9E1] p-1"
          >
            <button
              ref={importTabRef}
              id={importTabId}
              type="button"
              role="tab"
              aria-selected={activeTab === 'import'}
              aria-controls={importPanelId}
              tabIndex={activeTab === 'import' ? 0 : -1}
              onClick={() => setActiveTab('import')}
              onKeyDown={handleTabKeyDown}
              className={`inline-flex min-h-[44px] items-center justify-center rounded-full px-3 sm:px-4 text-[12px] sm:text-[13px] whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#191817]/30 ${
                activeTab === 'import'
                  ? 'bg-[#FFFFFF] font-semibold text-[#191817] shadow-xs'
                  : 'font-medium text-[#57534E] hover:text-[#191817]'
              }`}
            >
              Import Blueprint
            </button>
            <button
              ref={exportTabRef}
              id={exportTabId}
              type="button"
              role="tab"
              aria-selected={activeTab === 'export'}
              aria-controls={exportPanelId}
              tabIndex={activeTab === 'export' ? 0 : -1}
              onClick={() => setActiveTab('export')}
              onKeyDown={handleTabKeyDown}
              className={`inline-flex min-h-[44px] items-center justify-center rounded-full px-3 sm:px-4 text-[12px] sm:text-[13px] whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#191817]/30 ${
                activeTab === 'export'
                  ? 'bg-[#FFFFFF] font-semibold text-[#191817] shadow-xs'
                  : 'font-medium text-[#57534E] hover:text-[#191817]'
              }`}
            >
              Export .ff.md
            </button>
          </div>
        </header>

        {/* Panel Body */}
        <div className="px-4 pt-4 pb-2 sm:px-6 space-y-4 min-w-0">
          {activeTab === 'import' ? (
            <div
              id={importPanelId}
              role="tabpanel"
              aria-labelledby={importTabId}
              className="space-y-4 min-w-0"
            >
              {/* Dropzone + File Picker */}
              <div
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
                className={`rounded-2xl border-2 border-dashed p-4 sm:p-5 text-center transition-colors min-w-0 ${
                  isDragging
                    ? 'border-[#C84B31] bg-[#FBF1EE]'
                    : 'border-[#E2DFD7] bg-[#F6F4EF] hover:border-[#191817]/30'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  aria-label="Choose Production Blueprint file"
                  tabIndex={-1}
                  accept=".md,.ff.md,.txt,.json"
                  onChange={handleFileInputChange}
                  className="sr-only"
                />

                <div className="flex flex-col items-center gap-2.5">
                  <div
                    className={`inline-flex h-11 w-11 items-center justify-center rounded-full border transition-colors ${
                      isDragging
                        ? 'border-[#C84B31]/40 bg-[#FFFFFF] text-[#A63A22]'
                        : 'border-[#E2DFD7] bg-[#FFFFFF] text-[#191817]'
                    }`}
                  >
                    <FileUp className="h-5 w-5" aria-hidden="true" />
                  </div>

                  <div className="space-y-1 min-w-0">
                    <p className="text-sm font-medium text-[#191817]">
                      {isDragging
                        ? 'Drop your Blueprint file to inspect'
                        : 'Drop a .ff.md or .json Blueprint file here'}
                    </p>
                    <p className="text-xs text-[#57534E] tabular-nums">
                      Accepts .md, .ff.md, .txt, or .json · max {MAX_KB} KB
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#191817]/30"
                  >
                    <FileUp className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Choose File</span>
                  </button>

                  {loadedFileName ? (
                    <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-3 py-1 text-[11px] font-semibold text-[#3B6E5C] break-words [overflow-wrap:anywhere]">
                      <Check className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span className="min-w-0 truncate">
                        Loaded: {loadedFileName}
                      </span>
                      <span className="shrink-0 tabular-nums">
                        · {formatKb(rawTextByteLength)}
                      </span>
                    </span>
                  ) : null}
                </div>
              </div>

              {/* File Error */}
              {fileError ? (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-xl border border-[#C84B31]/40 bg-[#FBF1EE] px-3.5 py-3 text-xs text-[#A63A22] min-w-0"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <p className="min-w-0 break-words [overflow-wrap:anywhere]">{fileError}</p>
                </div>
              ) : null}

              {/* Quick Action Chips */}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void handlePasteFromClipboard()}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-3.5 text-xs font-medium text-[#191817] hover:bg-[#ECE9E1] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#191817]/30"
                >
                  <ClipboardPaste className="h-3.5 w-3.5 shrink-0 text-[#57534E]" aria-hidden="true" />
                  <span>Paste Blueprint from Clipboard</span>
                </button>

                <button
                  type="button"
                  onClick={handleLoadSample}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-3.5 text-xs font-medium text-[#191817] hover:bg-[#ECE9E1] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#191817]/30"
                >
                  <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#C84B31]" aria-hidden="true" />
                  <span>Load Sample 2D Anime Blueprint</span>
                </button>

                {rawText.length > 0 ? (
                  <button
                    type="button"
                    onClick={handleClearDraft}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-3.5 text-xs font-medium text-[#57534E] hover:bg-[#ECE9E1] hover:text-[#191817] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#191817]/30"
                  >
                    <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Clear Draft</span>
                  </button>
                ) : null}
              </div>

              {/* Clipboard Fallback / Feedback Notice */}
              {clipboardNotice ? (
                <div
                  role={clipboardNotice.tone === 'error' ? 'alert' : 'status'}
                  className={`flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs min-w-0 ${
                    clipboardNotice.tone === 'sage'
                      ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                      : clipboardNotice.tone === 'error'
                        ? 'border-[#C84B31]/40 bg-[#FBF1EE] text-[#A63A22]'
                        : 'border-[#E2DFD7] bg-[#F6F4EF] text-[#57534E]'
                  }`}
                >
                  {clipboardNotice.tone === 'sage' ? (
                    <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  ) : (
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  )}
                  <p className="min-w-0 break-words [overflow-wrap:anywhere]">
                    {clipboardNotice.message}
                  </p>
                </div>
              ) : null}

              {/* Collapsible Raw Markdown / JSON Editor */}
              <div className="rounded-2xl border border-[#E2DFD7] bg-[#F6F4EF] overflow-hidden min-w-0">
                <button
                  type="button"
                  aria-expanded={rawEditorOpen}
                  aria-controls={rawEditorPanelId}
                  onClick={() => setRawEditorOpen((prev) => !prev)}
                  className="flex min-h-[44px] w-full items-center justify-between gap-2 px-4 py-2.5 text-left text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#191817]/30"
                >
                  <span className="min-w-0 truncate">Raw Markdown / JSON Editor</span>
                  <span className="flex shrink-0 items-center gap-2 text-[11px] font-medium text-[#57534E] tabular-nums">
                    <span>
                      {rawTextByteLength > 0 ? formatKb(rawTextByteLength) : 'Empty'}
                    </span>
                    {rawEditorOpen ? (
                      <ChevronUp className="h-4 w-4 text-[#191817]" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-[#191817]" aria-hidden="true" />
                    )}
                  </span>
                </button>

                {rawEditorOpen ? (
                  <div id={rawEditorPanelId} className="border-t border-[#E2DFD7] p-3 min-w-0">
                    <label htmlFor={rawEditorTextareaId} className="sr-only">
                      Raw Blueprint Markdown or JSON
                    </label>
                    <textarea
                      id={rawEditorTextareaId}
                      rows={9}
                      spellCheck={false}
                      value={rawText}
                      onChange={(event) => {
                        setRawText(event.target.value);
                        setLoadedFileName(null);
                        setFileError(null);
                        setSubmitError(null);
                        setServerErrors([]);
                      }}
                      placeholder="Paste a .ff.md file with a fenced fableforge-blueprint block, raw blueprint JSON, or # Series / ## Arc / ## World / ## Shots Markdown..."
                      className="w-full min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FFFFFF] p-3 font-sans text-base sm:text-xs leading-relaxed text-[#191817] placeholder:text-[#57534E] break-words [overflow-wrap:anywhere] resize-y focus:border-[#191817] focus:outline-none focus:ring-2 focus:ring-[#191817]/15"
                    />
                  </div>
                ) : null}
              </div>

              {/* Destination Toggle (ONLY when activeSeries exists) */}
              {activeSeries ? (
                <div className="space-y-2 min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                    Import Destination
                  </p>
                  <div
                    role="radiogroup"
                    aria-label="Import destination"
                    className="grid grid-cols-1 sm:grid-cols-2 gap-2"
                  >
                    <button
                      ref={createRadioRef}
                      type="button"
                      role="radio"
                      aria-checked={effectiveImportMode === 'create_or_upsert_series'}
                      tabIndex={effectiveImportMode === 'create_or_upsert_series' ? 0 : -1}
                      onClick={() => setImportMode('create_or_upsert_series')}
                      onKeyDown={(e) => {
                        if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
                          e.preventDefault();
                          setImportMode('merge_into_active_series');
                          mergeRadioRef.current?.focus();
                        }
                      }}
                      className={`flex min-h-[44px] min-w-0 flex-col items-start justify-center rounded-xl border px-3.5 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#191817]/30 ${
                        effectiveImportMode === 'create_or_upsert_series'
                          ? 'border-[#191817] bg-[#ECE9E1] text-[#191817]'
                          : 'border-[#E2DFD7] bg-[#FFFFFF] text-[#191817] hover:bg-[#F6F4EF]'
                      }`}
                    >
                      <span className="flex w-full items-center justify-between gap-2 text-xs font-semibold">
                        <span className="min-w-0 break-words">Create / Upsert Series</span>
                        <span
                          aria-hidden="true"
                          className={`h-3.5 w-3.5 shrink-0 rounded-full border ${
                            effectiveImportMode === 'create_or_upsert_series'
                              ? 'border-[#191817] bg-[#191817] ring-2 ring-inset ring-[#ECE9E1]'
                              : 'border-[#6E6A63]/50 bg-[#FFFFFF]'
                          }`}
                        />
                      </span>
                      <span className="mt-0.5 text-[11px] text-[#57534E] break-words">
                        Matches slug or creates draft
                      </span>
                    </button>

                    <button
                      ref={mergeRadioRef}
                      type="button"
                      role="radio"
                      aria-checked={effectiveImportMode === 'merge_into_active_series'}
                      tabIndex={effectiveImportMode === 'merge_into_active_series' ? 0 : -1}
                      onClick={() => setImportMode('merge_into_active_series')}
                      onKeyDown={(e) => {
                        if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
                          e.preventDefault();
                          setImportMode('create_or_upsert_series');
                          createRadioRef.current?.focus();
                        }
                      }}
                      className={`flex min-h-[44px] min-w-0 flex-col items-start justify-center rounded-xl border px-3.5 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#191817]/30 ${
                        effectiveImportMode === 'merge_into_active_series'
                          ? 'border-[#191817] bg-[#ECE9E1] text-[#191817]'
                          : 'border-[#E2DFD7] bg-[#FFFFFF] text-[#191817] hover:bg-[#F6F4EF]'
                      }`}
                    >
                      <span className="flex w-full items-center justify-between gap-2 text-xs font-semibold">
                        <span className="min-w-0 break-words">Merge Into Active Series</span>
                        <span
                          aria-hidden="true"
                          className={`h-3.5 w-3.5 shrink-0 rounded-full border ${
                            effectiveImportMode === 'merge_into_active_series'
                              ? 'border-[#191817] bg-[#191817] ring-2 ring-inset ring-[#ECE9E1]'
                              : 'border-[#6E6A63]/50 bg-[#FFFFFF]'
                          }`}
                        />
                      </span>
                      <span className="mt-0.5 w-full text-[11px] text-[#57534E] break-words [overflow-wrap:anywhere]">
                        Updates &ldquo;{activeSeries.title}&rdquo;
                      </span>
                    </button>
                  </div>
                </div>
              ) : null}

              {/* Live Client-Side Dry-Run Preflight Preview */}
              {preflight ? (
                <section aria-label="Blueprint preflight preview" className="space-y-3 min-w-0">
                  <div className="rounded-2xl border border-[#E2DFD7] bg-[#F6F4EF] p-4 space-y-3 min-w-0">
                    {bp ? (
                      <>
                        <div className="flex flex-wrap items-start justify-between gap-2 min-w-0">
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {epCode ? (
                                <span className="inline-flex items-center rounded-full bg-[#191817] px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#FAF9F6]">
                                  {epCode}
                                </span>
                              ) : null}
                              <span className="inline-flex items-center rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#57534E]">
                                {bp.series.primaryAspectRatio}
                              </span>
                              {bp.finishing ? (
                                <span className="inline-flex items-center rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-2.5 py-0.5 text-[11px] font-medium tabular-nums text-[#57534E]">
                                  {bp.finishing.fps} fps
                                </span>
                              ) : null}
                            </div>
                            <h3 className="font-serif text-lg font-medium text-[#191817] break-words [overflow-wrap:anywhere]">
                              {bp.series.title}
                            </h3>
                            <p className="text-xs text-[#57534E] break-words [overflow-wrap:anywhere]">
                              {bp.episodeArc.title}
                            </p>
                          </div>

                          <div className="rounded-xl border border-[#E2DFD7] bg-[#FFFFFF] px-3 py-1.5 text-right shrink-0">
                            <p className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                              Target / Est.
                            </p>
                            <p className="text-xs font-semibold tabular-nums text-[#191817]">
                              {formatDurationSeconds(bp.episodeArc.targetDurationSeconds)} /{' '}
                              {formatDurationSeconds(preflight.counts.estimatedDurationSeconds)}
                            </p>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          <div className="rounded-xl border border-[#E2DFD7] bg-[#FFFFFF] px-3 py-2 min-w-0">
                            <p className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                              Armory
                            </p>
                            <p className="text-sm font-semibold tabular-nums text-[#191817]">
                              {preflight.counts.armoryPresets}
                            </p>
                          </div>
                          <div className="rounded-xl border border-[#E2DFD7] bg-[#FFFFFF] px-3 py-2 min-w-0">
                            <p className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                              World
                            </p>
                            <p className="text-sm font-semibold tabular-nums text-[#191817]">
                              {preflight.counts.worldAssets}
                            </p>
                          </div>
                          <div className="rounded-xl border border-[#E2DFD7] bg-[#FFFFFF] px-3 py-2 min-w-0">
                            <p className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                              Shots
                            </p>
                            <p className="text-sm font-semibold tabular-nums text-[#191817]">
                              {preflight.counts.shots}
                            </p>
                          </div>
                          <div className="rounded-xl border border-[#E2DFD7] bg-[#FFFFFF] px-3 py-2 min-w-0">
                            <p className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                              Runtime
                            </p>
                            <p className="text-sm font-semibold tabular-nums text-[#191817]">
                              {formatDurationSeconds(preflight.counts.estimatedDurationSeconds)}
                            </p>
                          </div>
                        </div>
                      </>
                    ) : (
                      <div className="flex items-center gap-2 text-xs font-semibold text-[#191817]">
                        <AlertCircle className="h-4 w-4 shrink-0 text-[#C84B31]" aria-hidden="true" />
                        <span>Blueprint could not be parsed</span>
                      </div>
                    )}
                  </div>

                  {/* Sage Auto-Hygiene Pills */}
                  {preflight.sanitizedFixesApplied.length > 0 ? (
                    <div className="rounded-2xl border border-[#3B6E5C]/30 bg-[#E6EFEA] overflow-hidden min-w-0">
                      <button
                        type="button"
                        aria-expanded={hygieneExpanded}
                        aria-controls={hygienePanelId}
                        onClick={() => setHygieneExpanded((prev) => !prev)}
                        className="flex min-h-[44px] w-full items-center justify-between gap-2 px-3.5 py-2 text-left text-xs font-semibold text-[#3B6E5C] hover:bg-[#3B6E5C]/10 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#3B6E5C]/40"
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span className="min-w-0 break-words tabular-nums">
                            {preflight.sanitizedFixesApplied.length} hygiene{' '}
                            {preflight.sanitizedFixesApplied.length === 1 ? 'fix' : 'fixes'}{' '}
                            applied automatically
                          </span>
                        </span>
                        {hygieneExpanded ? (
                          <ChevronUp className="h-4 w-4 shrink-0" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="h-4 w-4 shrink-0" aria-hidden="true" />
                        )}
                      </button>

                      {hygieneExpanded ? (
                        <ul
                          id={hygienePanelId}
                          className="border-t border-[#3B6E5C]/20 px-4 py-2.5 space-y-1.5 text-xs text-[#191817] list-disc list-inside"
                        >
                          {preflight.sanitizedFixesApplied.map((fix) => (
                            <li key={fix} className="break-words [overflow-wrap:anywhere]">
                              {fix}
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </div>
                  ) : preflight.valid && preflight.warnings.length === 0 ? (
                    <div className="inline-flex items-center gap-1.5 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-3 py-1.5 text-xs font-semibold text-[#3B6E5C]">
                      <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Preflight verified — ready to hydrate</span>
                    </div>
                  ) : null}

                  {/* Blocking Errors */}
                  {preflight.errors.length > 0 ? (
                    <div
                      role="alert"
                      className="rounded-2xl border border-[#C84B31]/40 bg-[#FBF1EE] p-3.5 space-y-2 text-[#A63A22] min-w-0"
                    >
                      <div className="flex items-center gap-2 text-xs font-semibold tabular-nums">
                        <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>
                          Blocking validation{' '}
                          {preflight.errors.length === 1 ? 'issue' : 'issues'} (
                          {preflight.errors.length})
                        </span>
                      </div>
                      <ul className="space-y-1 text-xs leading-relaxed list-disc list-inside">
                        {preflight.errors.map((errMsg, idx) => (
                          <li
                            key={`${idx}-${errMsg}`}
                            className="break-words [overflow-wrap:anywhere]"
                          >
                            {errMsg}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}

                  {/* Non-blocking Warnings */}
                  {preflight.warnings.length > 0 ? (
                    <div
                      role="status"
                      className="rounded-2xl border border-[#C84B31]/25 bg-[#FBF1EE]/70 p-3.5 space-y-2 min-w-0"
                    >
                      <div className="flex items-center gap-2 text-xs font-semibold text-[#A63A22] tabular-nums">
                        <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>
                          Director{' '}
                          {preflight.warnings.length === 1 ? 'advisory' : 'advisories'} (
                          {preflight.warnings.length})
                        </span>
                      </div>
                      <ul className="space-y-1 text-xs leading-relaxed text-[#191817] list-disc list-inside">
                        {preflight.warnings.map((warnMsg, idx) => (
                          <li
                            key={`${idx}-${warnMsg}`}
                            className="break-words [overflow-wrap:anywhere]"
                          >
                            {warnMsg}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </section>
              ) : null}

              {/* Server Submit Error Alert */}
              {submitError ? (
                <div
                  role="alert"
                  className="rounded-2xl border border-[#C84B31]/45 bg-[#FBF1EE] p-3.5 space-y-2 text-[#A63A22] min-w-0"
                >
                  <div className="flex items-start gap-2 text-xs font-semibold">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <p className="min-w-0 break-words [overflow-wrap:anywhere]">{submitError}</p>
                  </div>
                  {serverErrors.length > 0 ? (
                    <ul className="space-y-1 pl-6 text-xs leading-relaxed list-disc">
                      {serverErrors.map((errMsg, idx) => (
                        <li
                          key={`${idx}-${errMsg}`}
                          className="break-words [overflow-wrap:anywhere]"
                        >
                          {errMsg}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ) : null}

              {/* Submit CTA */}
              <div className="pt-1 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                <p className="text-[11px] text-[#57534E]">
                  Imports validate keys, links, and negative-prompt hygiene before saving.
                </p>
                <button
                  type="button"
                  disabled={!preflight?.valid || submitting}
                  onClick={() => void handleImportSubmit()}
                  className="inline-flex min-h-[44px] w-full sm:w-auto shrink-0 items-center justify-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#191817]/40 focus-visible:ring-offset-2 focus-visible:ring-offset-[#FFFFFF]"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" />
                      <span>Hydrating Workspace...</span>
                    </>
                  ) : (
                    <>
                      <span>Hydrate Workspace</span>
                      <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Open Shots</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          ) : (
            <div
              id={exportPanelId}
              role="tabpanel"
              aria-labelledby={exportTabId}
              className="space-y-4 min-w-0"
            >
              {!activeSeries ? (
                <div className="rounded-2xl border border-[#E2DFD7] bg-[#F6F4EF] px-5 py-8 text-center space-y-3">
                  <div className="mx-auto inline-flex h-11 w-11 items-center justify-center rounded-full border border-[#E2DFD7] bg-[#FFFFFF] text-[#57534E]">
                    <FileCode2 className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="space-y-1">
                    <h3 className="font-serif text-lg font-medium text-[#191817]">
                      No active series selected
                    </h3>
                    <p className="mx-auto max-w-sm text-xs leading-relaxed text-[#57534E]">
                      Select or create a series in your Forge workspace first to export its portable
                      .ff.md Blueprint, or import one to start right away.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('import')}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#191817]/40 focus-visible:ring-offset-2 focus-visible:ring-offset-[#F6F4EF]"
                  >
                    <span>Switch to Import Blueprint</span>
                  </button>
                </div>
              ) : !exportAvailable ? (
                <div className="rounded-2xl border border-[#E2DFD7] bg-[#F6F4EF] px-5 py-8 text-center space-y-3">
                  <div className="mx-auto inline-flex h-11 w-11 items-center justify-center rounded-full border border-[#E2DFD7] bg-[#FFFFFF] text-[#57534E]">
                    <FileCode2 className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="space-y-1">
                    <h3 className="font-serif text-lg font-medium text-[#191817]">
                      Open Desk to export this Blueprint
                    </h3>
                    <p className="mx-auto max-w-sm text-xs leading-relaxed text-[#57534E]">
                      Open &ldquo;{activeSeries.title}&rdquo; inside Forge Desk and tap Blueprint to
                      export its full Arc, World Vault, Shot Cards, and Finishing profile.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('import')}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#191817]/40 focus-visible:ring-offset-2 focus-visible:ring-offset-[#F6F4EF]"
                  >
                    <span>Switch to Import Blueprint</span>
                  </button>
                </div>
              ) : (
                <>
                  {/* Active Series Header Card */}
                  <div className="rounded-2xl border border-[#E2DFD7] bg-[#F6F4EF] p-4 space-y-3 min-w-0">
                    <div className="flex flex-wrap items-start justify-between gap-2 min-w-0">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex items-center rounded-full bg-[#191817] px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#FAF9F6]">
                            {exportEpisodeCode}
                          </span>
                          <span className="inline-flex items-center rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#57534E]">
                            {activeSeries.primaryAspectRatio}
                          </span>
                        </div>
                        <h3 className="font-serif text-lg font-medium text-[#191817] break-words [overflow-wrap:anywhere]">
                          {activeSeries.title}
                        </h3>
                        <p className="text-xs text-[#57534E] break-words [overflow-wrap:anywhere]">
                          {activeEpisodePlan?.title ||
                            'Portable snapshot ready for backup or AI co-writing the next episode.'}
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      <div className="rounded-xl border border-[#E2DFD7] bg-[#FFFFFF] px-3 py-2 min-w-0">
                        <p className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                          World Assets
                        </p>
                        <p className="text-sm font-semibold tabular-nums text-[#191817]">
                          {worldAssets.length}
                        </p>
                      </div>
                      <div className="rounded-xl border border-[#E2DFD7] bg-[#FFFFFF] px-3 py-2 min-w-0">
                        <p className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                          Shots
                        </p>
                        <p className="text-sm font-semibold tabular-nums text-[#191817]">
                          {shotCards.length}
                        </p>
                      </div>
                      <div className="rounded-xl border border-[#E2DFD7] bg-[#FFFFFF] px-3 py-2 min-w-0">
                        <p className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                          Armory Presets
                        </p>
                        <p className="text-sm font-semibold tabular-nums text-[#191817]">
                          {exportedArmoryCount}
                        </p>
                      </div>
                      <div className="rounded-xl border border-[#E2DFD7] bg-[#FFFFFF] px-3 py-2 min-w-0">
                        <p className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                          Approx KB
                        </p>
                        <p className="text-sm font-semibold tabular-nums text-[#191817]">
                          {formatKb(exportedByteLength)}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Collapsible Markdown Preview */}
                  <div className="rounded-2xl border border-[#E2DFD7] bg-[#F6F4EF] overflow-hidden min-w-0">
                    <button
                      type="button"
                      aria-expanded={exportPreviewOpen}
                      aria-controls={exportPreviewPanelId}
                      onClick={() => setExportPreviewOpen((prev) => !prev)}
                      className="flex min-h-[44px] w-full items-center justify-between gap-2 px-4 py-2.5 text-left text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#191817]/30"
                    >
                      <span className="min-w-0 truncate">Preview Generated .ff.md</span>
                      <span className="flex shrink-0 items-center gap-2 text-[11px] font-medium text-[#57534E] tabular-nums">
                        <span>{formatKb(exportedByteLength)}</span>
                        {exportPreviewOpen ? (
                          <ChevronUp className="h-4 w-4 text-[#191817]" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="h-4 w-4 text-[#191817]" aria-hidden="true" />
                        )}
                      </span>
                    </button>

                    {exportPreviewOpen ? (
                      <div
                        id={exportPreviewPanelId}
                        className="border-t border-[#E2DFD7] bg-[#F6F4EF] p-3.5 max-h-72 overflow-y-auto min-w-0"
                      >
                        <pre className="m-0 font-sans text-xs leading-relaxed text-[#191817] whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                          {exportedMarkdown}
                        </pre>
                      </div>
                    ) : null}
                  </div>

                  {exportNotice ? (
                    <div
                      role="alert"
                      className="flex items-start gap-2 rounded-xl border border-[#C84B31]/40 bg-[#FBF1EE] px-3.5 py-2.5 text-xs text-[#A63A22] min-w-0"
                    >
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <p className="min-w-0 break-words [overflow-wrap:anywhere]">{exportNotice}</p>
                    </div>
                  ) : null}

                  {/* Action Buttons */}
                  <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={handleDownloadBlueprint}
                      className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#191817]/40 focus-visible:ring-offset-2 focus-visible:ring-offset-[#FFFFFF]"
                    >
                      <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Download .ff.md File</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleCopyBlueprint()}
                      className={`inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-full border px-5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#191817]/30 ${
                        copiedExport
                          ? 'border-[#3B6E5C]/40 bg-[#E6EFEA] text-[#3B6E5C]'
                          : 'border-[#E2DFD7] bg-[#FFFFFF] text-[#191817] hover:bg-[#ECE9E1]'
                      }`}
                    >
                      {copiedExport ? (
                        <>
                          <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span>Copied!</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span>Copy Blueprint for AI Co-Writer</span>
                        </>
                      )}
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
