import type { Metadata } from 'next';
import { PwaForgeSplash } from '@/components/pwa/PwaForgeSplash';

export const dynamic = 'force-static';

export const metadata: Metadata = {
  title: 'FableForge',
  robots: { index: false, follow: true },
};

export default function LaunchPage() {
  return (
    <div className="min-h-screen w-full bg-[#F6F4EF]">
      <PwaForgeSplash mode="launch-route" />
    </div>
  );
}
