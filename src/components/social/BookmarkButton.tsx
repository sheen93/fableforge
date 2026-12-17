'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Bookmark } from 'lucide-react';

interface BookmarkButtonProps {
  seriesId: string;
  initialBookmarked: boolean;
  isAuthenticated: boolean;
  variant?: 'icon' | 'pill';
  onToggle?: (saved: boolean) => void;
}

export function BookmarkButton({
  seriesId,
  initialBookmarked,
  isAuthenticated,
  variant = 'pill',
  onToggle,
}: BookmarkButtonProps) {
  const router = useRouter();
  const [saved, setSaved] = useState(initialBookmarked);
  const [pending, setPending] = useState(false);
  const [errorTip, setErrorTip] = useState<string | null>(null);

  const handleClick = async () => {
    setErrorTip(null);
    if (!isAuthenticated) {
      const next =
        typeof window !== 'undefined'
          ? `${window.location.pathname}${window.location.search}`
          : '/';
      router.push(`/login?next=${encodeURIComponent(next)}`);
      return;
    }

    if (pending) return;
    const optimisticNext = !saved;
    setSaved(optimisticNext);
    setPending(true);

    try {
      const response = await fetch('/api/library', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ seriesId }),
      });

      if (response.status === 401) {
        setSaved(saved);
        router.push('/login');
        return;
      }

      const data = (await response.json()) as { saved?: boolean; error?: string };
      if (!response.ok) {
        setSaved(saved);
        setErrorTip(data.error ?? 'Could not update saved library.');
        return;
      }

      const finalSaved = Boolean(data.saved);
      setSaved(finalSaved);
      onToggle?.(finalSaved);
      router.refresh();
    } catch (err) {
      console.error('[BookmarkButton] toggle failed:', err);
      setSaved(saved);
      setErrorTip('Network error updating bookmark.');
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="relative inline-flex flex-col">
      <button
        type="button"
        onClick={handleClick}
        disabled={pending}
        aria-pressed={saved}
        aria-label={saved ? 'Remove from Saved Library' : 'Save to Library'}
        title={errorTip ?? (saved ? 'Saved in Library' : 'Save to Library')}
        className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition disabled:opacity-60 ${
          variant === 'icon' ? 'min-w-11 px-2.5' : ''
        } ${
          saved
            ? 'border-[#F59E0B]/60 bg-[#F59E0B]/15 text-[#F59E0B]'
            : 'border-[#1E2433] bg-[#161B26] text-[#94A3B8] hover:text-[#F8FAFC] hover:border-[#F59E0B]/40'
        }`}
      >
        <Bookmark className={`h-4 w-4 ${saved ? 'fill-[#F59E0B] text-[#F59E0B]' : ''}`} />
        {variant === 'pill' && <span>{saved ? 'Saved' : 'Save'}</span>}
      </button>
      {errorTip && (
        <span className="mt-1 max-w-[200px] text-[10px] text-red-300" role="alert">
          {errorTip}
        </span>
      )}
    </div>
  );
}
