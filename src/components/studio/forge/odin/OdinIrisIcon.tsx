interface OdinIrisIconProps {
  className?: string;
  size?: number;
}

export function OdinIrisIcon({ className, size = 20 }: OdinIrisIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className ? `shrink-0 ${className}` : 'shrink-0 text-[#191817]'}
    >
      {/* Dual-curve cinema aperture eye frame */}
      <path
        d="M2.5 12C5.2 6.8 8.7 4.75 12 4.75C15.3 4.75 18.8 6.8 21.5 12C18.8 17.2 15.3 19.25 12 19.25C8.7 19.25 5.2 17.2 2.5 12Z"
        stroke="currentColor"
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Precision iris barrel */}
      <circle
        cx="12"
        cy="12"
        r="4.5"
        stroke="currentColor"
        strokeWidth={1.5}
      />
      {/* Cardinal & diagonal aperture ticks */}
      <path
        d="M12 5.3V7.1M12 16.9V18.7M5.3 12H7.1M16.9 12H18.7"
        stroke="currentColor"
        strokeWidth={1.25}
        strokeLinecap="round"
      />
      <path
        d="M8.45 8.45L9.55 9.55M15.55 8.45L14.45 9.55M8.45 15.55L9.55 14.45M15.55 15.55L14.45 14.45"
        stroke="currentColor"
        strokeOpacity={0.55}
        strokeWidth={1.15}
        strokeLinecap="round"
      />
      {/* Cinema Terracotta focal pupil dot */}
      <circle cx="12" cy="12" r="2.1" fill="#C84B31" />
    </svg>
  );
}
