'use client';

import { useState } from 'react';
import {
  Layers,
  Users,
  Terminal,
  BookOpen,
  ShieldCheck,
  ExternalLink,
  Copy,
  Check,
  Clock,
} from 'lucide-react';
import type { ShowBible } from '@/lib/types/database.types';

interface ShowBibleTabsProps {
  showBible: ShowBible | null;
  seriesSlug: string;
  creatorHandle: string;
  uscoVerified: boolean;
  onSeekToTimestamp: (seconds: number) => void;
}

type TabKey = 'stack' | 'characters' | 'prompts' | 'lore' | 'usco';

function parseTimestampToSeconds(timestamp: string): number {
  const parts = timestamp.split(':').map((n) => Number.parseInt(n, 10));
  if (parts.some((n) => Number.isNaN(n))) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] ?? 0;
}

export function ShowBibleTabs({
  showBible,
  seriesSlug,
  creatorHandle,
  uscoVerified,
  onSeekToTimestamp,
}: ShowBibleTabsProps) {
  const [activeTab, setActiveTab] = useState<TabKey>('stack');
  const [copiedToken, setCopiedToken] = useState<string | null>(null);

  const copyText = async (value: string, labelKey: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedToken(labelKey);
      window.setTimeout(() => setCopiedToken(null), 1800);
    } catch {
      // Clipboard API unavailable in non-HTTPS context
    }
  };

  const tabs: { key: TabKey; label: string; icon: typeof Layers }[] = [
    { key: 'stack', label: 'Stack', icon: Layers },
    { key: 'characters', label: 'Cast', icon: Users },
    { key: 'prompts', label: 'Prompts', icon: Terminal },
    { key: 'lore', label: 'Lore', icon: BookOpen },
    { key: 'usco', label: 'USCO IP', icon: ShieldCheck },
  ];

  return (
    <aside className="flex flex-col rounded-xl border border-[#1E2433] bg-[#12151E] overflow-hidden">
      <div className="border-b border-[#1E2433] bg-[#090A0F]/60 px-4 py-3 flex items-center justify-between">
        <div>
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#F59E0B]">
            Interactive Show Bible
          </span>
          <h3 className="text-sm font-semibold text-[#F8FAFC]">
            Production Pipeline & Provenance
          </h3>
        </div>
        {uscoVerified && (
          <span className="inline-flex items-center gap-1 rounded-full bg-[#10B981]/15 border border-[#10B981]/40 px-2.5 py-1 text-xs font-medium text-[#10B981]">
            <ShieldCheck className="h-3.5 w-3.5" />
            Human-Guided
          </span>
        )}
      </div>

      <div
        role="tablist"
        aria-label="Show Bible Sections"
        className="grid grid-cols-5 border-b border-[#1E2433] bg-[#090A0F]/30"
      >
        {tabs.map(({ key, label, icon: Icon }) => {
          const selected = activeTab === key;
          return (
            <button
              key={key}
              role="tab"
              type="button"
              aria-selected={selected}
              onClick={() => setActiveTab(key)}
              className={`flex min-h-12 flex-col items-center justify-center gap-1 px-1 py-2 text-[11px] font-medium transition border-b-2 ${
                selected
                  ? 'border-[#F59E0B] text-[#F8FAFC] bg-[#12151E]'
                  : 'border-transparent text-[#94A3B8] hover:text-[#F8FAFC]'
              }`}
            >
              <Icon className={`h-3.5 w-3.5 ${selected ? 'text-[#F59E0B]' : ''}`} />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      <div role="tabpanel" className="p-4 space-y-3 max-h-[640px] overflow-y-auto">
        {!showBible ? (
          <p className="text-sm text-[#94A3B8] py-6 text-center">
            Show Bible metadata has not been attached to this series yet.
          </p>
        ) : (
          <>
            {activeTab === 'stack' && (
              <div className="space-y-3">
                <p className="text-xs text-[#94A3B8]">
                  Models and post-production tools verified for this series:
                </p>
                {showBible.generation_stack.length === 0 ? (
                  <p className="text-sm text-[#94A3B8]">No generation tools logged yet.</p>
                ) : (
                  showBible.generation_stack.map((item, index) => (
                    <div
                      key={`${item.tool_slug}-${index}`}
                      className="rounded-lg border border-[#1E2433] bg-[#090A0F] p-3.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <span className="text-[11px] uppercase tracking-wider text-[#94A3B8]">
                            {item.category}
                          </span>
                          <h4 className="text-sm font-semibold text-[#F8FAFC]">
                            {item.tool_name}
                          </h4>
                        </div>
                        <a
                          href={`/api/out?tool=${encodeURIComponent(item.tool_slug)}&series=${encodeURIComponent(seriesSlug)}&creator=${encodeURIComponent(creatorHandle)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-[#F59E0B]/15 border border-[#F59E0B]/40 px-3 py-1.5 text-xs font-semibold text-[#F59E0B] hover:bg-[#F59E0B] hover:text-[#090A0F] transition"
                        >
                          Try Tool
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </div>
                      {item.notes && (
                        <p className="mt-2 text-xs text-[#94A3B8] leading-relaxed">{item.notes}</p>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}

            {activeTab === 'characters' && (
              <div className="space-y-3">
                {showBible.character_sheets.length === 0 ? (
                  <p className="text-sm text-[#94A3B8]">No character sheets published yet.</p>
                ) : (
                  showBible.character_sheets.map((char, idx) => (
                    <div
                      key={`${char.name}-${idx}`}
                      className="rounded-lg border border-[#1E2433] bg-[#090A0F] p-3.5 space-y-2.5"
                    >
                      <div className="flex items-center justify-between">
                        <h4 className="text-sm font-semibold text-[#F8FAFC]">{char.name}</h4>
                        {char.lora_url && (
                          <a
                            href={char.lora_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs text-[#F59E0B] hover:underline inline-flex items-center gap-1"
                          >
                            LoRA Weights <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>

                      {char.turnaround_img && (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={char.turnaround_img}
                          alt={`${char.name} turnaround sheet`}
                          loading="lazy"
                          className="w-full rounded-md border border-[#1E2433] object-cover max-h-44"
                        />
                      )}

                      <div className="flex flex-wrap gap-2">
                        {char.seed && (
                          <button
                            type="button"
                            onClick={() => copyText(char.seed, `seed-${idx}`)}
                            className="inline-flex min-h-9 items-center gap-1.5 rounded border border-[#1E2433] bg-[#12151E] px-2.5 py-1 text-xs font-mono text-[#F8FAFC] hover:border-[#F59E0B]/50"
                          >
                            <span>Seed: {char.seed}</span>
                            {copiedToken === `seed-${idx}` ? (
                              <Check className="h-3.5 w-3.5 text-[#10B981]" />
                            ) : (
                              <Copy className="h-3.5 w-3.5 text-[#94A3B8]" />
                            )}
                          </button>
                        )}
                        {char.sref_code && (
                          <button
                            type="button"
                            onClick={() => copyText(char.sref_code!, `sref-${idx}`)}
                            className="inline-flex min-h-9 items-center gap-1.5 rounded border border-[#1E2433] bg-[#12151E] px-2.5 py-1 text-xs font-mono text-[#F8FAFC] hover:border-[#F59E0B]/50"
                          >
                            <span>{char.sref_code}</span>
                            {copiedToken === `sref-${idx}` ? (
                              <Check className="h-3.5 w-3.5 text-[#10B981]" />
                            ) : (
                              <Copy className="h-3.5 w-3.5 text-[#94A3B8]" />
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {activeTab === 'prompts' && (
              <div className="space-y-3">
                <p className="text-xs text-[#94A3B8]">
                  Click a shot timestamp to jump the cinema player directly to that frame:
                </p>
                {showBible.prompt_ledger.length === 0 ? (
                  <p className="text-sm text-[#94A3B8]">No shot prompts recorded yet.</p>
                ) : (
                  showBible.prompt_ledger.map((shot, idx) => (
                    <div
                      key={`${shot.shot_timestamp}-${idx}`}
                      className="rounded-lg border border-[#1E2433] bg-[#090A0F] p-3.5 space-y-2"
                    >
                      <div className="flex items-center justify-between">
                        <button
                          type="button"
                          onClick={() =>
                            onSeekToTimestamp(parseTimestampToSeconds(shot.shot_timestamp))
                          }
                          className="inline-flex min-h-8 items-center gap-1.5 rounded bg-[#F59E0B]/15 px-2.5 py-1 font-mono text-xs font-semibold text-[#F59E0B] hover:bg-[#F59E0B] hover:text-[#090A0F] transition"
                        >
                          <Clock className="h-3 w-3" />
                          {shot.shot_timestamp}
                        </button>
                        <div className="text-[11px] font-mono text-[#94A3B8]">
                          {shot.sampler && <span>{shot.sampler}</span>}
                          {shot.cfg !== undefined && <span> • CFG {shot.cfg}</span>}
                        </div>
                      </div>
                      <p className="text-xs text-[#F8FAFC] font-mono leading-relaxed bg-[#12151E] p-2.5 rounded border border-[#1E2433]">
                        {shot.positive_prompt}
                      </p>
                      {shot.negative_prompt && (
                        <p className="text-[11px] text-[#94A3B8] font-mono">
                          <span className="text-red-400">Neg:</span> {shot.negative_prompt}
                        </p>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}

            {activeTab === 'lore' && (
              <div className="space-y-4 text-sm text-[#F8FAFC]">
                {showBible.world_lore_markdown ? (
                  <div className="rounded-lg border border-[#1E2433] bg-[#090A0F] p-3.5 whitespace-pre-line text-xs leading-relaxed text-[#F8FAFC]">
                    {showBible.world_lore_markdown}
                  </div>
                ) : (
                  <p className="text-sm text-[#94A3B8]">No world lore notes added yet.</p>
                )}

                {showBible.timeline_rules_markdown && (
                  <div className="rounded-lg border border-[#1E2433] bg-[#090A0F] p-3.5 whitespace-pre-line text-xs leading-relaxed text-[#94A3B8]">
                    <h4 className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-[#F59E0B]">
                      Timeline Canon
                    </h4>
                    {showBible.timeline_rules_markdown}
                  </div>
                )}
              </div>
            )}

            {activeTab === 'usco' && (
              <div className="space-y-3">
                <div className="rounded-lg border border-[#10B981]/30 bg-[#10B981]/5 p-3.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#10B981]">
                    <ShieldCheck className="h-4 w-4" />
                    U.S. Copyright Office Evidentiary Ledger
                  </div>
                  <p className="mt-1 text-xs text-[#94A3B8] leading-relaxed">
                    Documents human creative selection, arrangement, inpainting, and post-production
                    modification alongside AI generation assets.
                  </p>
                </div>

                <dl className="space-y-2.5 text-xs">
                  {showBible.human_authorship_log.script_author && (
                    <div className="rounded-lg border border-[#1E2433] bg-[#090A0F] p-3">
                      <dt className="text-[#94A3B8] uppercase text-[10px] tracking-wider">
                        Screenplay & Direction
                      </dt>
                      <dd className="mt-1 font-medium text-[#F8FAFC]">
                        {showBible.human_authorship_log.script_author}
                      </dd>
                    </div>
                  )}
                  {showBible.human_authorship_log.nle_editor && (
                    <div className="rounded-lg border border-[#1E2433] bg-[#090A0F] p-3">
                      <dt className="text-[#94A3B8] uppercase text-[10px] tracking-wider">
                        NLE & Manual Inpainting Hours
                      </dt>
                      <dd className="mt-1 font-medium text-[#F8FAFC]">
                        {showBible.human_authorship_log.nle_editor}
                        {showBible.human_authorship_log.manual_inpainting_hours !== undefined &&
                          ` • ${showBible.human_authorship_log.manual_inpainting_hours} hrs logged`}
                      </dd>
                    </div>
                  )}
                  {showBible.human_authorship_log.compositing_notes && (
                    <div className="rounded-lg border border-[#1E2433] bg-[#090A0F] p-3">
                      <dt className="text-[#94A3B8] uppercase text-[10px] tracking-wider">
                        Human Compositing & Arrangement
                      </dt>
                      <dd className="mt-1 text-[#F8FAFC] leading-relaxed">
                        {showBible.human_authorship_log.compositing_notes}
                      </dd>
                    </div>
                  )}
                  {showBible.human_authorship_log.voice_provenance && (
                    <div className="rounded-lg border border-[#1E2433] bg-[#090A0F] p-3">
                      <dt className="text-[#94A3B8] uppercase text-[10px] tracking-wider">
                        Voice & Audio Provenance
                      </dt>
                      <dd className="mt-1 text-[#F8FAFC] leading-relaxed">
                        {showBible.human_authorship_log.voice_provenance}
                      </dd>
                    </div>
                  )}
                </dl>
              </div>
            )}
          </>
        )}
      </div>
    </aside>
  );
}
