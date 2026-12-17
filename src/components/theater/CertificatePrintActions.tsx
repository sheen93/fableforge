'use client';

import Link from 'next/link';
import { ArrowLeft, Printer } from 'lucide-react';

interface CertificatePrintActionsProps {
  seriesSlug: string;
  seriesTitle: string;
}

export function CertificatePrintActions({
  seriesSlug,
  seriesTitle,
}: CertificatePrintActionsProps) {
  return (
    <div className="print:hidden flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E2DFD7] bg-white px-4 py-3 shadow-[0_2px_12px_rgba(25,24,23,0.04)]">
      <Link
        href={`/series/${seriesSlug}`}
        className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-4 text-xs font-medium text-[#191817] hover:bg-[#ECE9E1] transition-colors"
      >
        <ArrowLeft className="h-4 w-4" />
        <span>Back to {seriesTitle}</span>
      </Link>

      <button
        type="button"
        onClick={() => window.print()}
        className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:bg-[#191817]/90 transition-colors"
      >
        <Printer className="h-4 w-4" />
        <span>Print / Save Official PDF</span>
      </button>
    </div>
  );
}
