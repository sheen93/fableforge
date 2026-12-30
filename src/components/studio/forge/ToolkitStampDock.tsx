'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ArrowRight, Check, Search, X } from 'lucide-react';
import { AFFILIATE_TOOLS } from '@/lib/affiliate-config';
import type {
  MakerToolkitCategory,
  MakerToolkitItem,
} from '@/lib/types/phase4-bounties-maker.types';
import type {
  ToolkitCategoryFilter,
  ToolkitStampDockProps,
} from '@/lib/types/phase11-ultimate-forge-ui.types';

const CATEGORY_FILTER_PILLS: ReadonlyArray<{
  key: ToolkitCategoryFilter;
  label: string;
}> = [
  { key: 'all', label: 'All' },
  { key: 'video', label: 'Video' },
  { key: 'image_lora', label: 'Image & LoRA' },
  { key: 'voice_sfx', label: 'Voice & SFX' },
  { key: 'presets', label: 'Presets' },
];

const CATEGORY_SHORT_LABELS: Record<MakerToolkitCategory, string> = {
  video_model: 'Video',
  image_model: 'Image',
  lora_checkpoint: 'LoRA · Comfy',
  audio_voice: 'Voice & SFX',
  editing_nle: 'Editing',
  prompt_preset: 'Preset',
};

const STARTER_RECIPES: ReadonlyArray<MakerToolkitItem> = [
  {
    id: 'dock-starter-anamorphic-night',
    tool_name: 'Anamorphic 35mm Night',
    category: 'video_model',
    tool_slug: 'higgsfield',
    external_url: AFFILIATE_TOOLS.higgsfield?.baseUrl ?? 'https://higgsfield.ai/',
    preset_notes:
      '35mm anamorphic lens, subtle halation on sodium streetlights, wet asphalt reflections, slow dolly push-in at 24fps, natural film grain.',
    is_pinned: false,
    created_at: '2026-01-01T00:00:00.000Z',
    source: 'local',
  },
  {
    id: 'dock-starter-dialogue-closeup',
    tool_name: 'Dialogue Close-Up',
    category: 'video_model',
    tool_slug: 'veo',
    external_url:
      AFFILIATE_TOOLS.veo?.baseUrl ?? 'https://labs.google/fx/tools/flow',
    preset_notes:
      '85mm shallow depth close-up, steady locked-off tripod, quiet interior room tone, crisp lip sync for quoted dialogue with subtle eye-line shift.',
    is_pinned: false,
    created_at: '2026-01-01T00:00:00.000Z',
    source: 'local',
  },
  {
    id: 'dock-starter-character-lookbook',
    tool_name: 'Character Seed Lookbook',
    category: 'image_model',
    tool_slug: 'flux',
    external_url: 'https://blackforestlabs.ai/',
    preset_notes:
      'Three-quarter portrait reference sheet, neutral warm gallery backdrop, soft diffused key light, locked wardrobe texture and facial proportions. --seed 448102',
    is_pinned: false,
    created_at: '2026-01-01T00:00:00.000Z',
    source: 'local',
  },
  {
    id: 'dock-starter-foley-bed',
    tool_name: 'Foley & Rain Bed',
    category: 'audio_voice',
    tool_slug: 'elevenlabs',
    external_url: AFFILIATE_TOOLS.elevenlabs?.baseUrl ?? 'https://elevenlabs.io/',
    preset_notes:
      'Layered soft rain tapping slate glass, distant muffled harbor horn, subtle analog tape hiss room tone, warm natural stereo width.',
    is_pinned: false,
    created_at: '2026-01-01T00:00:00.000Z',
    source: 'local',
  },
];

function matchesCategoryFilter(
  category: MakerToolkitCategory,
  filter: ToolkitCategoryFilter
): boolean {
  if (filter === 'all') return true;
  if (filter === 'video') return category === 'video_model';
  if (filter === 'image_lora') {
    return category === 'image_model' || category === 'lora_checkpoint';
  }
  if (filter === 'voice_sfx') return category === 'audio_voice';
  return category === 'prompt_preset' || category === 'editing_nle';
}

export function ToolkitStampDock({
  isOpen,
  onClose,
  activeShotLabel,
  items,
  onStamp,
  onOpenFullToolkit,
}: ToolkitStampDockProps) {
  const titleId = useId();
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] =
    useState<ToolkitCategoryFilter>('all');
  const [stampedId, setStampedId] = useState<string | null>(null);

  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);

  useEffect(() => {
    return () => {
      for (const timer of timersRef.current) {
        clearTimeout(timer);
      }
      timersRef.current = [];
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', handleKeyDown, true);

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [isOpen, onClose]);

  const usingStarters = items.length === 0;

  const filteredItems = useMemo(() => {
    const source = usingStarters ? STARTER_RECIPES : items;
    const query = searchQuery.trim().toLowerCase();

    return source.filter((item) => {
      if (!matchesCategoryFilter(item.category, activeFilter)) {
        return false;
      }
      if (!query) return true;
      const categoryLabel = CATEGORY_SHORT_LABELS[item.category].toLowerCase();
      return (
        item.tool_name.toLowerCase().includes(query) ||
        (item.preset_notes ?? '').toLowerCase().includes(query) ||
        (item.tool_slug ?? '').toLowerCase().includes(query) ||
        categoryLabel.includes(query)
      );
    });
  }, [activeFilter, items, searchQuery, usingStarters]);

  if (!isOpen) {
    return null;
  }

  const handleStampRow = (item: MakerToolkitItem) => {
    const promptSnippet = item.preset_notes?.trim() || item.tool_name;
    onStamp({
      label: item.tool_name,
      promptSnippet,
      toolSlug: item.tool_slug ?? undefined,
      category: item.category,
    });
    setStampedId(item.id);
    const timer = setTimeout(() => {
      timersRef.current = timersRef.current.filter((t) => t !== timer);
      setStampedId((curr) => (curr === item.id ? null : curr));
    }, 1500);
    timersRef.current.push(timer);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:p-4">
      {/* Backdrop */}
      <button
        type="button"
        aria-label="Close Armory stamp dock"
        onClick={onClose}
        className="fixed inset-0 bg-[#191817]/40 backdrop-blur-[2px] cursor-default"
      />

      {/* Slide-Up Sheet */}
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative z-10 flex max-h-[82vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl border border-[#E2DFD7] bg-[#F6F4EF] shadow-2xl sm:rounded-2xl"
      >
        {/* Drag Handle */}
        <div className="flex justify-center pt-2.5 sm:hidden" aria-hidden="true">
          <span className="h-1 w-10 rounded-full bg-[#DCD9D0]" />
        </div>

        {/* Header */}
        <header className="flex items-start justify-between gap-3 border-b border-[#E2DFD7] bg-[#FFFFFF] px-4 py-3.5 sm:px-5">
          <div className="min-w-0 space-y-0.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#57534E]">
              Armory · Stamp Into Active Shot
            </p>
            <h2
              id={titleId}
              className="truncate font-serif text-xl font-medium text-[#191817]"
            >
              {activeShotLabel}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Armory Stamp Dock"
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full border border-[#DCD9D0] bg-[#FFFFFF] text-[#191817] hover:bg-[#ECE9E1] transition-colors"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        {/* Search & Category Controls */}
        <div className="space-y-2.5 border-b border-[#E2DFD7] bg-[#FFFFFF] px-4 py-3 sm:px-5">
          <div className="flex items-center gap-2 min-w-0">
            <div className="relative flex-1 min-w-0">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#57534E]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Search Armory presets"
                placeholder="Search Armory presets, seeds, lenses, or recipes..."
                className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F1EFEA] pl-9 pr-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-[#FFFFFF] focus:outline-none"
              />
            </div>
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full border border-[#E2DFD7] bg-[#F6F4EF] text-[#57534E] hover:text-[#191817] transition-colors"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          <div
            role="tablist"
            aria-label="Filter presets by category"
            className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5 min-w-0"
          >
            {CATEGORY_FILTER_PILLS.map((pill) => {
              const isActive = activeFilter === pill.key;
              return (
                <button
                  key={pill.key}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setActiveFilter(pill.key)}
                  className={`inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full px-3.5 text-xs font-medium transition-colors ${
                    isActive
                      ? 'bg-[#191817] text-[#FAF9F6]'
                      : 'border border-[#E2DFD7] bg-[#FFFFFF] text-[#57534E] hover:text-[#191817]'
                  }`}
                >
                  {pill.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Scrollable Preset Rows */}
        <div className="flex-1 overflow-y-auto px-4 py-3 sm:px-5 space-y-2.5">
          {usingStarters && (
            <p className="text-xs text-[#57534E]">
              Showing starter recipes until you pin presets in your Armory.
            </p>
          )}

          {filteredItems.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#DCD9D0] bg-[#FFFFFF] px-4 py-8 text-center">
              <p className="font-serif text-base font-medium text-[#191817]">
                No matching presets
              </p>
              <p className="mt-1 text-xs text-[#57534E]">
                Try clearing your search or switching categories.
              </p>
            </div>
          ) : (
            filteredItems.map((item) => {
              const isStamped = stampedId === item.id;
              return (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-3.5 min-w-0"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      <span className="truncate font-serif text-[16px] font-medium leading-snug text-[#191817]">
                        {item.tool_name}
                      </span>
                      <span className="shrink-0 rounded-full bg-[#F1EFEA] px-2 py-0.5 text-[11px] text-[#57534E]">
                        {CATEGORY_SHORT_LABELS[item.category]}
                      </span>
                    </div>
                    <p className="line-clamp-2 text-xs text-[#57534E]">
                      {item.preset_notes?.trim() || 'Tap Stamp to insert into this shot prompt.'}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleStampRow(item)}
                    className={`inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1 rounded-full px-4 text-xs font-semibold transition-colors ${
                      isStamped
                        ? 'bg-[#E6EFEA] text-[#3B6E5C]'
                        : 'bg-[#FBF1EE] text-[#A63A22] hover:bg-[#F5E2DC]'
                    }`}
                  >
                    {isStamped ? (
                      <>
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Stamped</span>
                      </>
                    ) : (
                      <span>Stamp</span>
                    )}
                  </button>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <footer className="flex items-center justify-between gap-3 border-t border-[#E2DFD7] bg-[#FFFFFF] px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5 sm:pb-3">
          <span className="text-[11px] text-[#57534E] tabular-nums">
            {filteredItems.length} {filteredItems.length === 1 ? 'preset' : 'presets'}
          </span>

          {onOpenFullToolkit ? (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenFullToolkit();
              }}
              className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center gap-1.5 rounded-full bg-[#ECE9E1] px-4 text-xs font-semibold text-[#191817] hover:bg-[#E2DFD7] transition-colors"
            >
              <span>Open Full Armory</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center rounded-full bg-[#ECE9E1] px-4 text-xs font-semibold text-[#191817] hover:bg-[#E2DFD7] transition-colors"
            >
              Done
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}
