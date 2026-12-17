'use client';

import type { ReactNode } from 'react';
import type { AspectRatio } from '@/lib/types/database.types';

interface AspectRatioFrameProps {
  ratio: AspectRatio;
  children: ReactNode;
  stageFooter?: ReactNode;
}

const RATIO_CLASS_MAP: Record<AspectRatio, string> = {
  '2.35:1': 'w-full aspect-[235/100]',
  '16:9': 'w-full aspect-video',
  '4:3': 'w-full max-w-4xl mx-auto aspect-[4/3]',
  '9:16': 'h-[72vh] max-h-[760px] max-w-full mx-auto aspect-[9/16]',
  '1:1': 'w-full max-w-[min(68vh,680px)] mx-auto aspect-square',
};

export function AspectRatioFrame({
  ratio,
  children,
  stageFooter,
}: AspectRatioFrameProps) {
  return (
    <div className="relative w-full bg-[#161514] md:rounded-2xl overflow-hidden md:p-2.5 shadow-[0_12px_36px_rgba(25,24,23,0.14)]">
      <div
        className={`relative overflow-hidden bg-black md:rounded-xl transition-all duration-500 ease-out ${RATIO_CLASS_MAP[ratio]}`}
      >
        {children}
      </div>
      {stageFooter}
    </div>
  );
}
