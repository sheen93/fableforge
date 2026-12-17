'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { UserPlus, UserCheck } from 'lucide-react';

interface FollowCreatorButtonProps {
  creatorId: string;
  initialFollowing: boolean;
  isAuthenticated: boolean;
  onToggle?: (following: boolean) => void;
}

export function FollowCreatorButton({
  creatorId,
  initialFollowing,
  isAuthenticated,
  onToggle,
}: FollowCreatorButtonProps) {
  const router = useRouter();
  const [following, setFollowing] = useState(initialFollowing);
  const [pending, setPending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleClick = async () => {
    setErrorMsg(null);
    if (!isAuthenticated) {
      const next =
        typeof window !== 'undefined'
          ? `${window.location.pathname}${window.location.search}`
          : '/';
      router.push(`/login?next=${encodeURIComponent(next)}`);
      return;
    }

    if (pending) return;
    const optimisticNext = !following;
    setFollowing(optimisticNext);
    setPending(true);

    try {
      const response = await fetch('/api/library', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ followedCreatorId: creatorId }),
      });

      if (response.status === 401) {
        setFollowing(following);
        router.push('/login');
        return;
      }

      const data = (await response.json()) as { saved?: boolean; error?: string };
      if (!response.ok) {
        setFollowing(following);
        setErrorMsg(data.error ?? 'Could not update follow state.');
        return;
      }

      const finalState = Boolean(data.saved);
      setFollowing(finalState);
      onToggle?.(finalState);
      router.refresh();
    } catch (err) {
      console.error('[FollowCreatorButton] toggle failed:', err);
      setFollowing(following);
      setErrorMsg('Network error updating follow state.');
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="inline-flex flex-col items-start">
      <button
        type="button"
        onClick={handleClick}
        disabled={pending}
        aria-pressed={following}
        className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 text-xs font-bold transition disabled:opacity-60 ${
          following
            ? 'border border-[#10B981]/50 bg-[#10B981]/15 text-[#10B981] hover:bg-[#10B981]/25'
            : 'bg-[#F59E0B] text-[#090A0F] hover:bg-[#F59E0B]/90'
        }`}
      >
        {following ? (
          <>
            <UserCheck className="h-4 w-4" />
            Following
          </>
        ) : (
          <>
            <UserPlus className="h-4 w-4" />
            Follow Creator
          </>
        )}
      </button>
      {errorMsg && (
        <span className="mt-1 text-[11px] text-red-300" role="alert">
          {errorMsg}
        </span>
      )}
    </div>
  );
}
