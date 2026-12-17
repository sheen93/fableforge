'use client';

import { useState, type FormEvent } from 'react';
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
} from 'lucide-react';
import { AFFILIATE_TOOLS } from '@/lib/affiliate-config';
import type {
  CharacterSheetItem,
  GenerationStackItem,
  PromptLedgerItem,
  ShowBible,
} from '@/lib/types/database.types';

interface ShowBibleDrawerProps {
  seriesId: string;
  initialShowBible: ShowBible | null;
  onSaved: (bible: ShowBible, uscoVerified: boolean) => void;
}

export function ShowBibleDrawer({
  seriesId,
  initialShowBible,
  onSaved,
}: ShowBibleDrawerProps) {
  const [open, setOpen] = useState(false);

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
      setSuccessMsg('Show Bible & AI Stack metadata saved!');
    } catch (err) {
      console.error('[ShowBibleDrawer] save error:', err);
      setErrorMsg('Network error saving Show Bible.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-2xl border border-[#1E2433] bg-[#090A0F] overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        className="flex min-h-14 w-full items-center justify-between gap-3 px-4 sm:px-5 py-3 text-left hover:bg-[#12151E]/60 transition"
      >
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#F59E0B]/15 text-[#F59E0B]">
            <BookOpen className="h-4 w-4" />
          </span>
          <div>
            <span className="block text-xs sm:text-sm font-bold text-[#F8FAFC]">
              Optional: Show Bible, AI Stack & USCO Ledger
            </span>
            <span className="block text-[11px] text-[#94A3B8]">
              {selectedTools.length} tools • {characters.length} characters • {prompts.length}{' '}
              shot prompts (expand anytime)
            </span>
          </div>
        </div>
        {open ? (
          <ChevronUp className="h-5 w-5 text-[#94A3B8]" />
        ) : (
          <ChevronDown className="h-5 w-5 text-[#94A3B8]" />
        )}
      </button>

      {open && (
        <form onSubmit={handleSubmit} className="border-t border-[#1E2433] p-4 sm:p-5 space-y-6">
          {errorMsg && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-200"
            >
              <AlertCircle className="h-4 w-4 shrink-0 text-red-400 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div
              role="status"
              className="flex items-start gap-2 rounded-xl border border-[#10B981]/40 bg-[#10B981]/10 p-3 text-xs text-[#10B981]"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* 1. AI Tools Checkboxes */}
          <div className="space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-[#F59E0B]">
              1. AI Generation Tools Used
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {allToolOptions.map((tool) => {
                const picked = selectedTools.find((t) => t.tool_slug === tool.slug);
                return (
                  <div
                    key={tool.slug}
                    className={`rounded-xl border p-3 space-y-2 ${
                      picked
                        ? 'border-[#F59E0B]/60 bg-[#12151E]'
                        : 'border-[#1E2433] bg-[#12151E]/40'
                    }`}
                  >
                    <label className="flex min-h-8 items-center gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(picked)}
                        onChange={() => toggleTool(tool.slug, tool.name)}
                        className="h-4 w-4 accent-[#F59E0B]"
                      />
                      <span className="text-xs font-semibold text-[#F8FAFC]">{tool.name}</span>
                    </label>
                    {picked && (
                      <input
                        type="text"
                        value={picked.notes ?? ''}
                        onChange={(e) => updateToolNotes(tool.slug, e.target.value)}
                        placeholder="Optional workflow notes..."
                        className="min-h-9 w-full rounded-lg border border-[#1E2433] bg-[#090A0F] px-2.5 text-xs text-[#F8FAFC]"
                      />
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* 2. Character Seeds */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold uppercase tracking-wider text-[#F59E0B]">
                2. Character Consistency Seeds
              </h4>
              <button
                type="button"
                onClick={() =>
                  setCharacters((prev) => [...prev, { name: '', seed: '', sref_code: '' }])
                }
                className="inline-flex min-h-10 items-center gap-1 rounded-xl border border-[#1E2433] bg-[#12151E] px-3 text-xs font-semibold text-[#F59E0B]"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Character
              </button>
            </div>

            {characters.map((char, idx) => (
              <div
                key={idx}
                className="grid grid-cols-1 sm:grid-cols-4 gap-2 rounded-xl border border-[#1E2433] bg-[#12151E] p-3"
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
                  className="min-h-10 rounded-lg border border-[#1E2433] bg-[#090A0F] px-2.5 text-xs text-[#F8FAFC]"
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
                  className="min-h-10 rounded-lg border border-[#1E2433] bg-[#090A0F] px-2.5 font-mono text-xs text-[#F8FAFC]"
                />
                <input
                  type="text"
                  value={char.sref_code ?? ''}
                  onChange={(e) =>
                    setCharacters((prev) =>
                      prev.map((c, i) => (i === idx ? { ...c, sref_code: e.target.value } : c))
                    )
                  }
                  placeholder="--sref / LoRA note"
                  className="min-h-10 rounded-lg border border-[#1E2433] bg-[#090A0F] px-2.5 font-mono text-xs text-[#F8FAFC]"
                />
                <button
                  type="button"
                  onClick={() =>
                    setCharacters((prev) => prev.filter((_, i) => i !== idx))
                  }
                  aria-label="Remove character"
                  className="inline-flex min-h-10 items-center justify-center rounded-lg border border-[#1E2433] text-xs text-red-300 hover:bg-red-500/10"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>

          {/* 3. Timestamped Shot Prompts */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold uppercase tracking-wider text-[#F59E0B]">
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
                className="inline-flex min-h-10 items-center gap-1 rounded-xl border border-[#1E2433] bg-[#12151E] px-3 text-xs font-semibold text-[#F59E0B]"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Shot Prompt
              </button>
            </div>

            {prompts.map((shot, idx) => (
              <div
                key={idx}
                className="space-y-2 rounded-xl border border-[#1E2433] bg-[#12151E] p-3"
              >
                <div className="flex items-center gap-2">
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
                    className="min-h-10 w-24 rounded-lg border border-[#1E2433] bg-[#090A0F] px-2.5 font-mono text-xs text-[#F59E0B]"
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
                    className="min-h-10 flex-1 rounded-lg border border-[#1E2433] bg-[#090A0F] px-2.5 text-xs text-[#F8FAFC]"
                  />
                  <button
                    type="button"
                    onClick={() => setPrompts((prev) => prev.filter((_, i) => i !== idx))}
                    aria-label="Remove shot prompt"
                    className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg border border-[#1E2433] text-red-300"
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
                  className="min-h-9 w-full rounded-lg border border-[#1E2433] bg-[#090A0F] px-2.5 text-xs text-[#94A3B8]"
                />
              </div>
            ))}
          </div>

          {/* 4. World Lore & USCO */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#94A3B8]">
                World Lore Notes (Markdown)
              </label>
              <textarea
                rows={3}
                value={worldLore}
                onChange={(e) => setWorldLore(e.target.value)}
                placeholder="Canon rules of your universe..."
                className="w-full rounded-xl border border-[#1E2433] bg-[#12151E] p-3 text-xs text-[#F8FAFC]"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#94A3B8]">
                Timeline Rules (Markdown)
              </label>
              <textarea
                rows={3}
                value={timelineRules}
                onChange={(e) => setTimelineRules(e.target.value)}
                placeholder="Key chronological events..."
                className="w-full rounded-xl border border-[#1E2433] bg-[#12151E] p-3 text-xs text-[#F8FAFC]"
              />
            </div>
          </div>

          <div className="rounded-xl border border-[#10B981]/30 bg-[#10B981]/5 p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-[#10B981]">
              <ShieldCheck className="h-4 w-4" />
              USCO Human Authorship Provenance (Optional)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="text"
                value={scriptAuthor}
                onChange={(e) => setScriptAuthor(e.target.value)}
                placeholder="Human Screenplay Author"
                className="min-h-10 rounded-lg border border-[#1E2433] bg-[#090A0F] px-3 text-xs text-[#F8FAFC]"
              />
              <input
                type="text"
                value={nleEditor}
                onChange={(e) => setNleEditor(e.target.value)}
                placeholder="NLE (e.g. DaVinci Resolve 19)"
                className="min-h-10 rounded-lg border border-[#1E2433] bg-[#090A0F] px-3 text-xs text-[#F8FAFC]"
              />
              <input
                type="number"
                step="0.5"
                min="0"
                value={inpaintHours}
                onChange={(e) => setInpaintHours(e.target.value)}
                placeholder="Manual Edit Hours"
                className="min-h-10 rounded-lg border border-[#1E2433] bg-[#090A0F] px-3 text-xs text-[#F8FAFC]"
              />
            </div>
            <input
              type="text"
              value={compositingNotes}
              onChange={(e) => setCompositingNotes(e.target.value)}
              placeholder="Manual compositing, rotoscoping, or arrangement notes..."
              className="min-h-10 w-full rounded-lg border border-[#1E2433] bg-[#090A0F] px-3 text-xs text-[#F8FAFC]"
            />
            <input
              type="text"
              value={voiceProvenance}
              onChange={(e) => setVoiceProvenance(e.target.value)}
              placeholder="Voice & audio provenance (e.g. Live human vocal performance)..."
              className="min-h-10 w-full rounded-lg border border-[#1E2433] bg-[#090A0F] px-3 text-xs text-[#F8FAFC]"
            />
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#F59E0B] px-5 text-xs font-bold text-[#090A0F] hover:bg-[#F59E0B]/90 disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              {saving ? 'Saving Show Bible...' : 'Save Show Bible'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
