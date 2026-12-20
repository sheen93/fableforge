'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Bell, BellRing, BookmarkCheck, BookmarkPlus, Layers } from 'lucide-react';
import type {
  CraftEndorsementBarProps,
  EndorsementCategory,
} from '@/lib/types/phase10-community-pilots-hooks.types';

const ENDORSEMENT_PILLS: ReadonlyArray<{
  category: EndorsementCategory;
  label: string;
}> = [
  { category: 'consistency', label: 'Visual Consistency' },
  { category: 'lore', label: 'Lore & Worldbuilding' },
  { category: 'sound', label: 'Sound Design' },
];

export function CraftEndorsementBar({
  seriesId,
  seriesSlug,
  nextEpisodeNumber,
  showBible,
  initialEndorsements,
  initialStackSaved,
  initialSubscribed,
  isAuthenticated,
  isCurator = false,
  schema0010Applied,
}: CraftEndorsementBarProps) {
  const [counts, setCounts] = useState<Record<EndorsementCategory, number>>({
    consistency: initialEndorsements.consistency,
    lore: initialEndorsements.lore,
    sound: initialEndorsements.sound,
  });
  const [endorsedSet, setEndorsedSet] = useState<Set<EndorsementCategory>>(
    () => new Set(initialEndorsements.viewerEndorsedCategories)
  );
  const [busyCategory, setBusyCategory] = useState<EndorsementCategory | null>(null);

  const [stackSaved, setStackSaved] = useState(initialStackSaved);
  const [stackBusy, setStackBusy] = useState(false);

  const [subscribed, setSubscribed] = useState(initialSubscribed);
  const [subBusy, setSubBusy] = useState(false);

  const [notice, setNotice] = useState<{
    tone: 'auth' | 'neutral' | 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    setCounts({
      consistency: initialEndorsements.consistency,
      lore: initialEndorsements.lore,
      sound: initialEndorsements.sound,
    });
    setEndorsedSet(new Set(initialEndorsements.viewerEndorsedCategories));
  }, [initialEndorsements]);

  useEffect(() => {
    setStackSaved(initialStackSaved);
  }, [initialStackSaved]);

  useEffect(() => {
    setSubscribed(initialSubscribed);
  }, [initialSubscribed]);

  const loginHref = `/login?next=${encodeURIComponent(`/series/${seriesSlug}`)}`;

  const handleToggleEndorsement = async (category: EndorsementCategory) => {
    if (busyCategory !== null) return;
    if (!isAuthenticated) {
      setNotice({
        tone: 'auth',
        text: 'Sign in to endorse this series and keep your taste signals synced.',
      });
      return;
    }

    const wasEndorsed = endorsedSet.has(category);
    const nextEndorsed = !wasEndorsed;
    const prevCount = counts[category];
    const nextCount = Math.max(0, prevCount + (nextEndorsed ? 1 : -1));

    setBusyCategory(category);
    setNotice(null);
    setEndorsedSet((prev) => {
      const copy = new Set(prev);
      if (nextEndorsed) {
        copy.add(category);
      } else {
        copy.delete(category);
      }
      return copy;
    });
    setCounts((prev) => ({ ...prev, [category]: nextCount }));

    try {
      const res = await fetch('/api/endorse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ seriesId, category }),
      });

      if (res.status === 401) {
        setEndorsedSet((prev) => {
          const copy = new Set(prev);
          if (wasEndorsed) copy.add(category);
          else copy.delete(category);
          return copy;
        });
        setCounts((prev) => ({ ...prev, [category]: prevCount }));
        setNotice({
          tone: 'auth',
          text: 'Sign in to endorse this series.',
        });
        return;
      }

      const payload: unknown = await res.json().catch(() => null);
      const rec =
        payload && typeof payload === 'object' && !Array.isArray(payload)
          ? (payload as Record<string, unknown>)
          : null;

      if (!res.ok) {
        setEndorsedSet((prev) => {
          const copy = new Set(prev);
          if (wasEndorsed) copy.add(category);
          else copy.delete(category);
          return copy;
        });
        setCounts((prev) => ({ ...prev, [category]: prevCount }));
        setNotice({
          tone: 'error',
          text:
            typeof rec?.error === 'string' && rec.error.trim()
              ? rec.error
              : 'Could not save endorsement right now.',
        });
        return;
      }

      if (rec?.migration0010Required === true) {
        setNotice({
          tone: 'neutral',
          text: isCurator
            ? 'Endorsement recorded in preview mode — run migration 0010 to persist across devices.'
            : 'Endorsement recorded in preview mode for this session.',
        });
        return;
      }

      if (typeof rec?.endorsed === 'boolean') {
        setEndorsedSet((prev) => {
          const copy = new Set(prev);
          if (rec.endorsed) copy.add(category);
          else copy.delete(category);
          return copy;
        });
      }

      if (
        rec?.counts &&
        typeof rec.counts === 'object' &&
        !Array.isArray(rec.counts)
      ) {
        const c = rec.counts as Record<string, unknown>;
        setCounts((prev) => ({
          consistency:
            typeof c.consistency === 'number' ? c.consistency : prev.consistency,
          lore: typeof c.lore === 'number' ? c.lore : prev.lore,
          sound: typeof c.sound === 'number' ? c.sound : prev.sound,
        }));
      } else if (typeof rec?.count === 'number') {
        setCounts((prev) => ({ ...prev, [category]: Math.max(0, rec.count as number) }));
      }
    } catch (err) {
      console.warn('[CraftEndorsementBar] endorsement error:', err);
      setEndorsedSet((prev) => {
        const copy = new Set(prev);
        if (wasEndorsed) copy.add(category);
        else copy.delete(category);
        return copy;
      });
      setCounts((prev) => ({ ...prev, [category]: prevCount }));
      setNotice({
        tone: 'error',
        text: 'Network error while updating endorsement.',
      });
    } finally {
      setBusyCategory(null);
    }
  };

  const handleSaveStack = async () => {
    if (!showBible || stackBusy) return;
    if (!isAuthenticated) {
      setNotice({
        tone: 'auth',
        text: 'Sign in to save this Show Bible stack to your Cloud Vault.',
      });
      return;
    }

    const prevSaved = stackSaved;
    setStackBusy(true);
    setNotice(null);
    setStackSaved(true);

    try {
      const res = await fetch('/api/vault/stacks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          seriesId,
          showBibleId: showBible.id,
        }),
      });

      if (res.status === 401) {
        setStackSaved(prevSaved);
        setNotice({
          tone: 'auth',
          text: 'Sign in to save this Show Bible stack to your Cloud Vault.',
        });
        return;
      }

      const payload: unknown = await res.json().catch(() => null);
      const rec =
        payload && typeof payload === 'object' && !Array.isArray(payload)
          ? (payload as Record<string, unknown>)
          : null;

      if (!res.ok) {
        setStackSaved(prevSaved);
        setNotice({
          tone: 'error',
          text:
            typeof rec?.error === 'string' && rec.error.trim()
              ? rec.error
              : 'Could not save stack right now.',
        });
        return;
      }

      if (rec?.migration0010Required === true) {
        setNotice({
          tone: 'neutral',
          text: isCurator
            ? 'Cloud Vault sync activates once migration 0010 is applied.'
            : 'Tool stack bookmarking is temporarily in preview mode.',
        });
        return;
      }

      const serverSaved =
        typeof rec?.saved === 'boolean' ? rec.saved : true;
      setStackSaved(serverSaved);
      setNotice({
        tone: 'success',
        text: serverSaved
          ? 'Show Bible stack saved to your Cloud Vault.'
          : 'Removed stack from your Cloud Vault.',
      });
    } catch (err) {
      console.warn('[CraftEndorsementBar] save stack error:', err);
      setStackSaved(prevSaved);
      setNotice({
        tone: 'error',
        text: 'Network error while saving stack to Cloud Vault.',
      });
    } finally {
      setStackBusy(false);
    }
  };

  const handleToggleSubscription = async () => {
    if (subBusy) return;
    if (!isAuthenticated) {
      setNotice({
        tone: 'auth',
        text: `Sign in to get notified when Episode ${nextEpisodeNumber} drops.`,
      });
      return;
    }

    const prevSubscribed = subscribed;
    const nextSubscribed = !prevSubscribed;
    setSubBusy(true);
    setNotice(null);
    setSubscribed(nextSubscribed);

    try {
      const res = await fetch(
        `/api/series/${encodeURIComponent(seriesSlug)}/community`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'toggle_subscription' }),
        }
      );

      if (res.status === 401) {
        setSubscribed(prevSubscribed);
        setNotice({
          tone: 'auth',
          text: `Sign in to get notified when Episode ${nextEpisodeNumber} drops.`,
        });
        return;
      }

      const payload: unknown = await res.json().catch(() => null);
      const rec =
        payload && typeof payload === 'object' && !Array.isArray(payload)
          ? (payload as Record<string, unknown>)
          : null;

      if (!res.ok) {
        setSubscribed(prevSubscribed);
        setNotice({
          tone: 'error',
          text:
            typeof rec?.error === 'string' && rec.error.trim()
              ? rec.error
              : 'Could not update episode alerts right now.',
        });
        return;
      }

      if (rec?.migration0010Required === true) {
        setNotice({
          tone: 'neutral',
          text: isCurator
            ? 'Episode drop alerts activate once migration 0010 is applied.'
            : 'Episode drop alerts are temporarily in preview mode.',
        });
        return;
      }

      const serverSubscribed =
        typeof rec?.subscribed === 'boolean' ? rec.subscribed : nextSubscribed;
      setSubscribed(serverSubscribed);
      setNotice({
        tone: 'success',
        text: serverSubscribed
          ? `Alerts enabled — you will be notified when Ep ${nextEpisodeNumber} drops.`
          : 'Episode drop alerts paused for this series.',
      });
    } catch (err) {
      console.warn('[CraftEndorsementBar] subscription toggle error:', err);
      setSubscribed(prevSubscribed);
      setNotice({
        tone: 'error',
        text: 'Network error while updating episode alerts.',
      });
    } finally {
      setSubBusy(false);
    }
  };

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-[#E2DFD7] bg-white p-3">
        {/* 3 Tactile Craft Endorsement Pills */}
        <div
          role="group"
          aria-label="Craft endorsements"
          className="flex flex-wrap items-center gap-2 min-w-0"
        >
          {ENDORSEMENT_PILLS.map(({ category, label }) => {
            const isActive = endorsedSet.has(category);
            const displayCount = counts[category];
            const isBusy = busyCategory === category;

            return (
              <button
                key={category}
                type="button"
                onClick={() => void handleToggleEndorsement(category)}
                disabled={isBusy}
                aria-pressed={isActive}
                className={`inline-flex min-h-[44px] items-center gap-2 rounded-full border px-3.5 text-xs font-medium tabular-nums transition-colors duration-150 ${
                  isActive
                    ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                    : 'border-[#E2DFD7] bg-[#F1EFEA]/70 text-[#191817] hover:bg-[#ECE9E1]'
                } disabled:opacity-60`}
              >
                {isActive && (
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#C84B31]"
                    aria-hidden="true"
                  />
                )}
                <span>{label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                    isActive
                      ? 'bg-[#FAF9F6]/15 text-[#FAF9F6]'
                      : 'bg-white text-[#6E6A63]'
                  }`}
                >
                  {displayCount}
                </span>
              </button>
            );
          })}
        </div>

        {/* Cloud Vault Stack Save + Episode Drop Bell */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleSaveStack()}
            disabled={!showBible || stackBusy}
            aria-pressed={stackSaved}
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition-colors duration-150 ${
              !showBible
                ? 'cursor-not-allowed border-[#E2DFD7] bg-[#F1EFEA] text-[#6E6A63]/70'
                : stackSaved
                  ? 'border-[#3B6E5C]/35 bg-[#E6EFEA] text-[#3B6E5C]'
                  : 'border-[#E2DFD7] bg-white text-[#191817] hover:bg-[#ECE9E1]'
            } disabled:opacity-70`}
          >
            {!showBible ? (
              <Layers className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : stackSaved ? (
              <BookmarkCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <BookmarkPlus className="h-3.5 w-3.5 shrink-0 text-[#C84B31]" aria-hidden="true" />
            )}
            <span>
              {!showBible
                ? 'No Show Bible Yet'
                : stackSaved
                  ? 'Tool Stack Saved'
                  : 'Save Tool Stack'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => void handleToggleSubscription()}
            disabled={subBusy}
            aria-pressed={subscribed}
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold tabular-nums transition-colors duration-150 ${
              subscribed
                ? 'border-[#C84B31] bg-[#FBF1EE] text-[#191817]'
                : 'border-[#191817] bg-[#191817] text-[#FAF9F6] hover:bg-[#191817]/90'
            } disabled:opacity-60`}
          >
            {subscribed ? (
              <BellRing className="h-3.5 w-3.5 shrink-0 text-[#C84B31]" aria-hidden="true" />
            ) : (
              <Bell className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
            <span>
              {subscribed
                ? `Alerts On · Ep ${nextEpisodeNumber}`
                : `Notify Me on Ep ${nextEpisodeNumber}`}
            </span>
          </button>
        </div>
      </div>

      {!schema0010Applied && !notice && isCurator && (
        <p className="px-1 text-xs text-[#6E6A63]">
          Preview mode: run migration 0010 to persist endorsements, Cloud Vault stacks, and episode alerts across devices.
        </p>
      )}

      {notice && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-xs ${
            notice.tone === 'error'
              ? 'border-[#C84B31]/35 bg-[#C84B31]/10 text-[#191817]'
              : notice.tone === 'success'
                ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                : 'border-[#E2DFD7] bg-[#F1EFEA] text-[#191817]'
          }`}
        >
          <span className="min-w-0">{notice.text}</span>
          {notice.tone === 'auth' && (
            <Link
              href={loginHref}
              className="inline-flex min-h-[44px] shrink-0 items-center rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:bg-[#191817]/90"
            >
              Sign In
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
