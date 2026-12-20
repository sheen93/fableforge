'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { RefreshCw } from 'lucide-react';

interface RetryRouteButtonProps {
  label?: string;
  className?: string;
}

export function RetryRouteButton({
  label = 'Retry',
  className = '',
}: RetryRouteButtonProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  return (
    <button
      type="button"
      disabled={isPending}
      onClick={() => {
        startTransition(() => {
          router.refresh();
        });
      }}
      className={`inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-60 transition-opacity ${className}`}
    >
      <RefreshCw
        className={`h-4 w-4 ${isPending ? 'animate-spin' : ''}`}
        aria-hidden="true"
      />
      <span>{isPending ? 'Retrying...' : label}</span>
    </button>
  );
}
