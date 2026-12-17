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
        setErrorTip(data.error ?? 'Could not update saved vault.');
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
        aria-label={saved ? 'Remove from Vault' : 'Save to Vault'}
        title={errorTip ?? (saved ? 'Saved in Vault' : 'Save to Vault')}
        className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition-colors duration-150 disabled:opacity-60 ${
          variant === 'icon' ? 'min-w-[44px] px-2.5' : ''
        } ${
          saved
            ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
            : 'border-[#E2DFD7] bg-white text-[#191817] hover:bg-[#ECE9E1]'
        }`}
      >
        <Bookmark
          className="h-4 w-4"
          strokeWidth={1.9}
          fill={saved ? 'currentColor' : 'none'}
        />
        {variant === 'pill' && <span>{saved ? 'Saved' : 'Save'}</span>}
      </button>
      {errorTip && (
        <span className="mt-1 max-w-[200px] text-[11px] text-[#C84B31]" role="alert">
          {errorTip}
        </span>
      )}
    </div>
  );
}
