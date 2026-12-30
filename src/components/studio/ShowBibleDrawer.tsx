'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  Plus,
  Trash2,
  Save,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
  Sparkles,
  ExternalLink,
} from 'lucide-react';
import { AFFILIATE_TOOLS } from '@/lib/affiliate-config';
import type { ParsedPngMetadata } from '@/lib/comfy-png-parser';
import type {
  CharacterSheetItem,
  GenerationStackItem,
  PromptLedgerItem,
  ShowBible,
} from '@/lib/types/database.types';

export interface ImportedPngPayload {
  nonce: number;
  fileName: string;
  data: ParsedPngMetadata;
}

interface ShowBibleDrawerProps {
  seriesId: string;
  seriesSlug?: string;
  initialShowBible: ShowBible | null;
  importedPng?: ImportedPngPayload | null;
  defaultOpen?: boolean;
  onSaved: (bible: ShowBible, uscoVerified: boolean) => void;
}

export function ShowBibleDrawer({
  seriesId,
  seriesSlug,
  initialShowBible,
  importedPng,
  defaultOpen = false,
  onSaved,
}: ShowBibleDrawerProps) {
  const [open, setOpen] = useState(defaultOpen);

  const [selectedTools, setSelectedTools] = useState<GenerationStackItem[]>(
    initialShowBible?.generation_stack ?? []
  );
  const [characters, setCharacters] = useState<CharacterSheetItem[]>(
    initialShowBible?.character_sheets ?? []
  );
  const [prompts, setPrompts] = useState<PromptLedgerItem[]>(
    initialShowBible?.prompt_ledger ?? []
  );
  const [worldLore, setWorldLore] = useState(
    initialShowBible?.world_lore_markdown ?? ''
  );
  const [timelineRules, setTimelineRules] = useState(
    initialShowBible?.timeline_rules_markdown ?? ''
  );
  const [scriptAuthor, setScriptAuthor] = useState(
    initialShowBible?.human_authorship_log.script_author ?? ''
  );
  const [nleEditor, setNleEditor] = useState(
    initialShowBible?.human_authorship_log.nle_editor ?? ''
  );
  const [inpaintHours, setInpaintHours] = useState(
    initialShowBible?.human_authorship_log.manual_inpainting_hours !== undefined
      ? String(initialShowBible.human_authorship_log.manual_inpainting_hours)
      : ''
  );
  const [compositingNotes, setCompositingNotes] = useState(
    initialShowBible?.human_authorship_log.compositing_notes ?? ''
  );
  const [voiceProvenance, setVoiceProvenance] = useState(
    initialShowBible?.human_authorship_log.voice_provenance ?? ''
  );

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [pngImportNotice, setPngImportNotice] = useState<string | null>(null);

  const lastHandledNonceRef = useRef<number | null>(null);

  useEffect(() => {
    if (!importedPng || importedPng.nonce === lastHandledNonceRef.current) {
      return;
    }
    lastHandledNonceRef.current = importedPng.nonce;

    const { data, fileName } = importedPng;
    setOpen(true);
    setErrorMsg(null);

    setPrompts((prev) => [
      ...prev,
      {
        shot_timestamp: `00:${String(prev.length * 10).padStart(2, '0')}`,
        positive_prompt:
          data.positivePrompt || `Frame metadata imported from ${fileName}`,
        negative_prompt: data.negativePrompt,
        sampler: data.sampler,
        cfg: data.cfg,
      },
    ]);

    if (data.seed) {
      const cleanName = fileName.replace(/\.png$/i, '').slice(0, 36) || 'Imported Frame';
      setCharacters((prev) => [
        ...prev,
        {
          name: cleanName,
          seed: data.seed!,
          sref_code: data.model ? `Model: ${data.model}` : undefined,
        },
      ]);
    }

    const parts: string[] = [];
    if (data.source === 'comfyui') parts.push('ComfyUI graph');
    else if (data.source === 'automatic1111') parts.push('A1111 parameters');
    if (data.seed) parts.push(`Seed ${data.seed}`);
    if (data.sampler) parts.push(data.sampler);
    if (data.model) parts.push(data.model);

    setPngImportNotice(
      `Imported metadata from "${fileName}"${parts.length > 0 ? ` (${parts.join(' · ')})` : ''}. Review below and save your Blueprint.`
    );
  }, [importedPng]);

  const allToolOptions = Object.values(AFFILIATE_TOOLS);

  const toggleTool = (slug: string, name: string) => {
    setSelectedTools((prev) => {
      const exists = prev.some((t) => t.tool_slug === slug);
      if (exists) {
        return prev.filter((t) => t.tool_slug !== slug);
      }
      return [...prev, { category: 'AI Pipeline', tool_slug: slug, tool_name: name, notes: '' }];
    });
  };

  const updateToolNotes = (slug: string, notes: string) => {
    setSelectedTools((prev) =>
      prev.map((t) => (t.tool_slug === slug ? { ...t, notes } : t))
    );
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    setSaving(true);

    try {
      const parsedHours = Number.parseFloat(inpaintHours);
      const response = await fetch('/api/studio/show-bible', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          seriesId,
          generation_stack: selectedTools,
          character_sheets: characters,
          prompt_ledger: prompts,
          world_lore_markdown: worldLore,
          timeline_rules_markdown: timelineRules,
          human_authorship_log: {
            script_author: scriptAuthor,
            nle_editor: nleEditor,
            manual_inpainting_hours: Number.isFinite(parsedHours) ? parsedHours : undefined,
            compositing_notes: compositingNotes,
            voice_provenance: voiceProvenance,
          },
        }),
      });

      const data = (await response.json()) as {
        showBible?: ShowBible;
        uscoVerified?: boolean;
        error?: string;
      };
      if (!response.ok || !data.showBible) {
        setErrorMsg(data.error ?? 'Unable to save Show Bible.');
        return;
      }

      onSaved(data.showBible, Boolean(data.uscoVerified));
      setSuccessMsg('Behind the Shot Blueprint & AI Stack saved!');
    } catch (err) {
      console.error('[ShowBibleDrawer] save error:', err);
      setErrorMsg('Network error saving Show Bible.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-2xl border border-[#E2DFD7] bg-white overflow-hidden shadow-[0_4px_16px_rgba(25,24,23,0.04)]">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        className="flex min-h-[56px] w-full items-center justify-between gap-3 px-4 sm:px-5 py-3 text-left hover:bg-[#F6F4EF]/70 transition-colors"
      >
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#ECE9E1] text-[#191817]">
            <BookOpen className="h-4 w-4" />
          </span>
          <div>
            <span className="block font-serif text-base font-medium text-[#191817]">
              Behind the Shot Blueprint &amp; USCO Ledger
            </span>
            <span className="block text-[11px] font-medium text-[#57534E] tabular-nums">
              Advanced Forge · {selectedTools.length} tools · {characters.length} characters ·{' '}
              {prompts.length} shot prompts
            </span>
          </div>
        </div>
        {open ? (
          <ChevronUp className="h-5 w-5 text-[#57534E]" />
        ) : (
          <ChevronDown className="h-5 w-5 text-[#57534E]" />
        )}
      </button>

      {open && (
        <form onSubmit={handleSubmit} className="border-t border-[#E2DFD7] p-4 sm:p-5 space-y-6">
          {pngImportNotice && (
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-xl border border-[#3B6E5C]/30 bg-[#E6EFEA] p-3.5 text-xs text-[#3B6E5C]"
            >
              <Sparkles className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{pngImportNotice}</span>
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-[#C84B31]/30 bg-[#C84B31]/8 p-3 text-xs text-[#A63A22]"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div
              role="status"
              className="flex items-start gap-2 rounded-xl border border-[#3B6E5C]/30 bg-[#E6EFEA] p-3 text-xs text-[#3B6E5C]"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* 1. AI Tools Checkboxes */}
          <div className="space-y-3">
            <h4 className="text-[11px] font-semibold uppercase tracking-wider text-[#57534E]">
              1. AI Generation Tools Used
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {allToolOptions.map((tool) => {
                const picked = selectedTools.find((t) => t.tool_slug === tool.slug);
                return (
                  <div
                    key={tool.slug}
                    className={`rounded-xl border p-3 space-y-2 transition-colors ${
                      picked
                        ? 'border-[#191817] bg-[#F6F4EF]'
                        : 'border-[#E2DFD7] bg-white'
                    }`}
                  >
                    <label className="flex min-h-[44px] items-center gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(picked)}
                        onChange={() => toggleTool(tool.slug, tool.name)}
                        className="h-4 w-4 accent-[#191817]"
                      />
                      <span className="text-xs font-semibold text-[#191817]">{tool.name}</span>
                    </label>
                    {picked && (
                      <input
                        type="text"
                        value={picked.notes ?? ''}
                        onChange={(e) => updateToolNotes(tool.slug, e.target.value)}
                        placeholder="Optional workflow notes..."
                        className="min-h-[44px] w-full rounded-lg border border-[#DCD9D0] bg-white px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                      />
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* 2. Character Seeds */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-[11px] font-semibold uppercase tracking-wider text-[#57534E]">
                2. Character Consistency Seeds
              </h4>
              <button
                type="button"
                onClick={() =>
                  setCharacters((prev) => [...prev, { name: '', seed: '', sref_code: '' }])
                }
                className="inline-flex min-h-[44px] shrink-0 whitespace-nowrap items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#E2DFD7]"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Character
              </button>
            </div>

            {characters.map((char, idx) => (
              <div
                key={idx}
                className="grid grid-cols-1 sm:grid-cols-4 gap-2 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3"
              >
                <input
                  type="text"
                  value={char.name}
                  onChange={(e) =>
                    setCharacters((prev) =>
                      prev.map((c, i) => (i === idx ? { ...c, name: e.target.value } : c))
                    )
                  }
                  placeholder="Character Name"
                  className="min-h-[44px] rounded-lg border border-[#DCD9D0] bg-white px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                />
                <input
                  type="text"
                  value={char.seed}
                  onChange={(e) =>
                    setCharacters((prev) =>
                      prev.map((c, i) => (i === idx ? { ...c, seed: e.target.value } : c))
                    )
                  }
                  placeholder="Seed (e.g. 384920194)"
                  className="min-h-[44px] rounded-lg border border-[#DCD9D0] bg-white px-3 text-base sm:text-xs tabular-nums text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                />
                <input
                  type="text"
                  value={char.sref_code ?? ''}
                  onChange={(e) =>
                    setCharacters((prev) =>
                      prev.map((c, i) => (i === idx ? { ...c, sref_code: e.target.value } : c))
                    )
                  }
                  placeholder="--sref / LoRA / Model"
                  className="min-h-[44px] rounded-lg border border-[#DCD9D0] bg-white px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() =>
                    setCharacters((prev) => prev.filter((_, i) => i !== idx))
                  }
                  aria-label="Remove character"
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-[#DCD9D0] bg-white text-xs text-[#A63A22] hover:bg-[#C84B31]/8"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>

          {/* 3. Timestamped Shot Prompts */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-[11px] font-semibold uppercase tracking-wider text-[#57534E]">
                3. Shot Prompts
              </h4>
              <button
                type="button"
                onClick={() =>
                  setPrompts((prev) => [
                    ...prev,
                    { shot_timestamp: '00:00', positive_prompt: '', negative_prompt: '' },
                  ])
                }
                className="inline-flex min-h-[44px] shrink-0 whitespace-nowrap items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#E2DFD7]"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Shot Prompt
              </button>
            </div>

            {prompts.map((shot, idx) => (
              <div
                key={idx}
                className="space-y-2 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3 min-w-0"
              >
                <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 min-w-0">
                  <input
                    type="text"
                    value={shot.shot_timestamp}
                    onChange={(e) =>
                      setPrompts((prev) =>
                        prev.map((p, i) =>
                          i === idx ? { ...p, shot_timestamp: e.target.value } : p
                        )
                      )
                    }
                    placeholder="00:14"
                    className="order-1 min-h-[44px] w-24 shrink-0 rounded-lg border border-[#DCD9D0] bg-white px-2.5 text-base sm:text-xs tabular-nums text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                  />
                  <input
                    type="text"
                    value={shot.positive_prompt}
                    onChange={(e) =>
                      setPrompts((prev) =>
                        prev.map((p, i) =>
                          i === idx ? { ...p, positive_prompt: e.target.value } : p
                        )
                      )
                    }
                    placeholder="Positive prompt..."
                    className="order-3 sm:order-2 min-h-[44px] w-full basis-full sm:basis-auto sm:flex-1 min-w-0 rounded-lg border border-[#DCD9D0] bg-white px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setPrompts((prev) => prev.filter((_, i) => i !== idx))}
                    aria-label="Remove shot prompt"
                    className="order-2 sm:order-3 ml-auto sm:ml-0 inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg border border-[#DCD9D0] bg-white text-[#A63A22] hover:bg-[#C84B31]/8"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
                <input
                  type="text"
                  value={shot.negative_prompt ?? ''}
                  onChange={(e) =>
                    setPrompts((prev) =>
                      prev.map((p, i) =>
                        i === idx ? { ...p, negative_prompt: e.target.value } : p
                      )
                    )
                  }
                  placeholder="Optional negative prompt..."
                  className="min-h-[44px] w-full rounded-lg border border-[#DCD9D0] bg-white px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                />
                {(shot.sampler || shot.cfg !== undefined) && (
                  <p className="text-[11px] font-medium text-[#57534E] tabular-nums">
                    {shot.sampler ? `Sampler: ${shot.sampler}` : ''}
                    {shot.sampler && shot.cfg !== undefined ? ' · ' : ''}
                    {shot.cfg !== undefined ? `CFG: ${shot.cfg}` : ''}
                  </p>
                )}
              </div>
            ))}
          </div>

          {/* 4. World Lore & USCO */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#57534E]">
                World Lore Notes (Markdown)
              </label>
              <textarea
                rows={3}
                value={worldLore}
                onChange={(e) => setWorldLore(e.target.value)}
                placeholder="Canon rules of your universe..."
                className="w-full rounded-xl border border-[#DCD9D0] bg-[#ECE9E1]/70 p-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#57534E]">
                Timeline Rules (Markdown)
              </label>
              <textarea
                rows={3}
                value={timelineRules}
                onChange={(e) => setTimelineRules(e.target.value)}
                placeholder="Key chronological events..."
                className="w-full rounded-xl border border-[#DCD9D0] bg-[#ECE9E1]/70 p-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          <div className="rounded-xl border border-[#3B6E5C]/30 bg-[#E6EFEA]/65 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#3B6E5C]">
                <ShieldCheck className="h-4 w-4" />
                USCO Human Authorship Provenance (Optional)
              </div>
              {seriesSlug && (
                <Link
                  href={`/series/${seriesSlug}/certificate`}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#3B6E5C]/30 bg-white px-3.5 text-xs font-semibold text-[#3B6E5C] hover:bg-[#FAF9F6] transition-colors"
                >
                  <span>USCO SHA-256 Certificate</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </Link>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="text"
                value={scriptAuthor}
                onChange={(e) => setScriptAuthor(e.target.value)}
                placeholder="Human Screenplay Author"
                className="min-h-[44px] rounded-lg border border-[#DCD9D0] bg-white px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
              />
              <input
                type="text"
                value={nleEditor}
                onChange={(e) => setNleEditor(e.target.value)}
                placeholder="NLE (e.g. DaVinci Resolve 19)"
                className="min-h-[44px] rounded-lg border border-[#DCD9D0] bg-white px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
              />
              <input
                type="number"
                step="0.5"
                min="0"
                value={inpaintHours}
                onChange={(e) => setInpaintHours(e.target.value)}
                placeholder="Manual Edit Hours"
                className="min-h-[44px] rounded-lg border border-[#DCD9D0] bg-white px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
              />
            </div>
            <input
              type="text"
              value={compositingNotes}
              onChange={(e) => setCompositingNotes(e.target.value)}
              placeholder="Manual compositing, rotoscoping, or arrangement notes..."
              className="min-h-[44px] w-full rounded-lg border border-[#DCD9D0] bg-white px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
            />
            <input
              type="text"
              value={voiceProvenance}
              onChange={(e) => setVoiceProvenance(e.target.value)}
              placeholder="Voice & audio provenance (e.g. Live human vocal performance)..."
              className="min-h-[44px] w-full rounded-lg border border-[#DCD9D0] bg-white px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
            />
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-6 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              {saving ? 'Saving Blueprint...' : 'Save Blueprint'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
