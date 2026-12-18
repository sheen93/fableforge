export interface NavTabIconProps {
  active: boolean;
  className?: string;
}

/**
 * Home / Living Storyboard icon (`Fable`).
 * Inactive renders a crisp 1.75px outline; active renders a solid #191817 house with #FAF9F6 arched doorway cutout.
 */
export function FableNavIcon({ active, className = 'h-[19px] w-[19px]' }: NavTabIconProps) {
  if (active) {
    return (
      <svg
        viewBox="0 0 24 24"
        width={24}
        height={24}
        fill="none"
        aria-hidden="true"
        className={className}
      >
        <path
          d="M3 10.25C3 9.85 3.19 9.48 3.51 9.25L11.26 3.54C11.7 3.22 12.3 3.22 12.74 3.54L20.49 9.25C20.81 9.48 21 9.85 21 10.25V19.5C21 20.33 20.33 21 19.5 21H4.5C3.67 21 3 20.33 3 19.5V10.25Z"
          fill="currentColor"
        />
        <path
          d="M9.6 21V14.6C9.6 13.27 10.67 12.2 12 12.2C13.33 12.2 14.4 13.27 14.4 14.6V21H9.6Z"
          fill="#FAF9F6"
        />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 24 24"
      width={24}
      height={24}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d="M3.5 10.4L12 3.75L20.5 10.4V19.25C20.5 19.94 19.94 20.5 19.25 20.5H4.75C4.06 20.5 3.5 19.94 3.5 19.25V10.4Z" />
      <path d="M9.75 20.5V14.6C9.75 13.36 10.76 12.35 12 12.35C13.24 12.35 14.25 13.36 14.25 14.6V20.5" />
    </svg>
  );
}

/**
 * Discovery / Worlds icon (`Explore`).
 * Inactive renders a crisp 1.75px compass outline; active renders a solid #191817 compass with #FAF9F6 4-point tilted needle cutout.
 */
export function ExploreNavIcon({ active, className = 'h-[19px] w-[19px]' }: NavTabIconProps) {
  if (active) {
    return (
      <svg
        viewBox="0 0 24 24"
        width={24}
        height={24}
        fill="none"
        aria-hidden="true"
        className={className}
      >
        <circle cx="12" cy="12" r="9.25" fill="currentColor" />
        <polygon
          points="16.4 7.6 13.7 13.7 7.6 16.4 10.3 10.3"
          fill="#FAF9F6"
        />
        <circle cx="12" cy="12" r="1.05" fill="currentColor" />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 24 24"
      width={24}
      height={24}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <circle cx="12" cy="12" r="9" />
      <polygon points="15.8 8.2 13.5 13.5 8.2 15.8 10.5 10.5" />
    </svg>
  );
}

/**
 * Creator Studio / Publish icon (`Forge`).
 * Inactive renders a crisp 1.75px circle + cross outline; active renders a solid #191817 badge with 2.2px #FAF9F6 '+' cutout.
 */
export function ForgeNavIcon({ active, className = 'h-[19px] w-[19px]' }: NavTabIconProps) {
  if (active) {
    return (
      <svg
        viewBox="0 0 24 24"
        width={24}
        height={24}
        fill="none"
        aria-hidden="true"
        className={className}
      >
        <circle cx="12" cy="12" r="9.25" fill="currentColor" />
        <path
          d="M12 8.2V15.8M8.2 12H15.8"
          stroke="#FAF9F6"
          strokeWidth={2.2}
          strokeLinecap="round"
        />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 24 24"
      width={24}
      height={24}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M12 8.5V15.5M8.5 12H15.5" />
    </svg>
  );
}

/**
 * Personal Library icon (`Vault`).
 * Inactive renders a crisp 1.75px bookmark outline; active renders a solid #191817 bookmark ribbon silhouette.
 */
export function VaultNavIcon({ active, className = 'h-[19px] w-[19px]' }: NavTabIconProps) {
  if (active) {
    return (
      <svg
        viewBox="0 0 24 24"
        width={24}
        height={24}
        fill="none"
        aria-hidden="true"
        className={className}
      >
        <path
          d="M6.25 4.75C6.25 3.78 7.03 3 8 3H16C16.97 3 17.75 3.78 17.75 4.75V20.25C17.75 20.85 17.08 21.2 16.59 20.86L12 17.65L7.41 20.86C6.92 21.2 6.25 20.85 6.25 20.25V4.75Z"
          fill="currentColor"
        />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 24 24"
      width={24}
      height={24}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d="M6.5 4.75C6.5 3.92 7.17 3.25 8 3.25H16C16.83 3.25 17.5 3.92 17.5 4.75V20L12 16.4L6.5 20V4.75Z" />
    </svg>
  );
}

/**
 * Maker Guild Passport icon (`Maker`).
 * Inactive renders a crisp 1.75px medallion & twin tails outline; active renders a solid #191817 seal with #FAF9F6 guild star cutout.
 */
export function MakerNavIcon({ active, className = 'h-[19px] w-[19px]' }: NavTabIconProps) {
  if (active) {
    return (
      <svg
        viewBox="0 0 24 24"
        width={24}
        height={24}
        fill="none"
        aria-hidden="true"
        className={className}
      >
        <path
          d="M8.5 13.2L7.05 20.9C6.97 21.35 7.47 21.68 7.84 21.41L11.4 18.8C11.76 18.54 12.24 18.54 12.6 18.8L16.16 21.41C16.53 21.68 17.03 21.35 16.95 20.9L15.5 13.2"
          fill="currentColor"
        />
        <circle cx="12" cy="8.5" r="6" fill="currentColor" />
        <path
          d="M12 4.85L12.95 7.55L15.65 8.5L12.95 9.45L12 12.15L11.05 9.45L8.35 8.5L11.05 7.55Z"
          fill="#FAF9F6"
        />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 24 24"
      width={24}
      height={24}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <circle cx="12" cy="8.5" r="5.75" />
      <path d="M8.7 13.3L7.25 20.6C7.17 21.02 7.64 21.33 7.99 21.08L11.42 18.6C11.77 18.35 12.23 18.35 12.58 18.6L16.01 21.08C16.36 21.33 16.83 21.02 16.75 20.6L15.3 13.3" />
    </svg>
  );
}
