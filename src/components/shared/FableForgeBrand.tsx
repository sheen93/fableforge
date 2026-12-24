export const DOUBLE_F_LEFT_PATH =
  'M 188 240 L 240 188 L 738 188 L 634 292 L 292 292 L 292 450 L 352.2 450 A 156 156 0 0 0 352.2 550 L 292 550 L 292 708 L 188 812 Z';

export const DOUBLE_F_RIGHT_PATH =
  'M 812 760 L 760 812 L 262 812 L 366 708 L 708 708 L 708 550 L 647.8 550 A 156 156 0 0 0 647.8 450 L 708 450 L 708 292 L 812 188 Z';

export type BrandVariant = 'stacked' | 'mark';
export type BrandTone = 'dark' | 'light';
export type BrandSize = 'sm' | 'md' | 'lg';

interface FableForgeMarkSvgProps {
  tone?: BrandTone;
  className?: string;
  title?: string;
}

export function FableForgeMarkSvg({
  tone = 'dark',
  className = 'h-8 w-8',
  title,
}: FableForgeMarkSvgProps) {
  const inkFill = tone === 'light' ? '#FAF9F6' : '#191817';

  return (
    <svg
      viewBox="0 0 1000 1000"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      {title ? <title>{title}</title> : null}
      <path d={DOUBLE_F_LEFT_PATH} fill={inkFill} />
      <path d={DOUBLE_F_RIGHT_PATH} fill={inkFill} />
      <circle cx="500" cy="500" r="105" fill="#C84B31" />
    </svg>
  );
}

interface FableForgeBrandProps {
  variant?: BrandVariant;
  tone?: BrandTone;
  size?: BrandSize;
  vectorOnly?: boolean;
  className?: string;
  alt?: string;
}

const STACKED_SIZE_CLASSES: Record<BrandSize, string> = {
  sm: 'h-7 w-auto',
  md: 'h-8 lg:h-9 w-auto',
  lg: 'h-11 sm:h-12 w-auto',
};

const MARK_SIZE_CLASSES: Record<BrandSize, string> = {
  sm: 'h-7 w-7',
  md: 'h-9 w-9',
  lg: 'h-12 w-12',
};

export function FableForgeBrand({
  variant = 'stacked',
  tone = 'dark',
  size = 'md',
  vectorOnly = false,
  className = '',
  alt = 'FableForge',
}: FableForgeBrandProps) {
  if (variant === 'mark' && vectorOnly) {
    return (
      <FableForgeMarkSvg
        tone={tone}
        title={alt}
        className={`${MARK_SIZE_CLASSES[size]} shrink-0 select-none ${className}`.trim()}
      />
    );
  }

  if (variant === 'mark') {
    const src =
      tone === 'light'
        ? '/brand/logo-mark-light.png'
        : '/brand/logo-mark-dark.png';
    return (
      /* eslint-disable-next-line @next/next/no-img-element */
      <img
        src={src}
        alt={alt}
        width={256}
        height={256}
        decoding="async"
        className={`${MARK_SIZE_CLASSES[size]} shrink-0 object-contain select-none ${className}`.trim()}
      />
    );
  }

  const src =
    tone === 'light'
      ? '/brand/logo-stacked-light.png'
      : '/brand/logo-stacked-dark.png';
  const intrinsicWidth = tone === 'light' ? 364 : 365;

  return (
    /* eslint-disable-next-line @next/next/no-img-element */
    <img
      src={src}
      alt={alt}
      width={intrinsicWidth}
      height={160}
      decoding="async"
      className={`${STACKED_SIZE_CLASSES[size]} shrink-0 object-contain select-none ${className}`.trim()}
    />
  );
}
