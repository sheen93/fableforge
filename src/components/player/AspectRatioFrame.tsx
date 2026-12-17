'use client';

import type { ReactNode } from 'react';
import type { AspectRatio } from '@/lib/types/database.types';

interface AspectRatioFrameProps {
  ratio: AspectRatio;
  children: ReactNode;
}

const RATIO_CLASS_MAP: Record<AspectRatio, string> = {
  '2.35:1': 'w-full aspect-[235/100]',
  '16:9': 'w-full aspect-video',
  '4:3': 'w-full max-w-4xl mx-auto aspect-[4/3]',
  '9:16': 'h-[72vh] max-h-[760px] mx-auto aspect-[9/16]',
  '1:1': 'h-[68vh] max-h-[680px] mx-auto aspect-square',
};

export function AspectRatioFrame({ ratio, children }: AspectRatioFrameProps) {
  return (
    <div className="relative w-full rounded-xl bg-[#090A0F] border border-[#1E2433] p-2 sm:p-3 shadow-2xl overflow-hidden">
      <div
        className={`relative overflow-hidden rounded-lg bg-black transition-all duration-500 ease-out ${RATIO_CLASS_MAP[ratio]}`}
      >
        {children}
      </div>
    </div>
  );
}
