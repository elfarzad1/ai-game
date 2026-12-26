import type { StoryTone } from '../engine/types';

interface ToneEmblemProps {
  tone: StoryTone;
  size?: number;
}

export function ToneEmblem({ tone, size = 40 }: ToneEmblemProps) {
  if (tone === 'horror') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 48 48"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        <circle cx="24" cy="24" r="21" stroke="currentColor" strokeWidth="1.5" strokeOpacity="0.35" />
        <path
          d="M24 8C17.5 8 13 13 13 19.2C13 24.4 16.4 28.4 19 30.2V37C19 38.6 20.4 40 22 40H26C27.6 40 29 38.6 29 37V30.2C31.6 28.4 35 24.4 35 19.2C35 13 30.5 8 24 8Z"
          stroke="currentColor"
          strokeWidth="1.8"
        />
        <circle cx="24" cy="19" r="3.5" fill="var(--accent)" />
        <path d="M24 22.5L26 28H22L24 22.5Z" fill="var(--accent)" />
      </svg>
    );
  }

  if (tone === 'comedy') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 48 48"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect x="3" y="3" width="42" height="42" rx="14" stroke="currentColor" strokeWidth="1.5" strokeOpacity="0.3" />
        <path
          d="M17 16H31L29 29C28.5 32.2 26.2 34 24 34C21.8 34 19.5 32.2 19 29L17 16Z"
          stroke="currentColor"
          strokeWidth="1.8"
          fill="var(--accent-soft)"
        />
        <path d="M19 38H29" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        <path d="M24 34V38" stroke="currentColor" strokeWidth="1.8" />
        <path d="M24 10V13" stroke="var(--accent)" strokeWidth="2.2" strokeLinecap="round" />
        <circle cx="21" cy="22" r="1.6" fill="currentColor" />
        <circle cx="27" cy="22" r="1.6" fill="currentColor" />
        <path d="M20.5 26.5C22 28.5 26 28.5 27.5 26.5" stroke="var(--accent)" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    );
  }

  // Detective / Noir emblem: Dossier keyhole & lens
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <path d="M8 14L24 6L40 14V34L24 42L8 34V14Z" stroke="currentColor" strokeWidth="1.5" strokeOpacity="0.38" />
      <circle cx="22" cy="22" r="8.5" stroke="currentColor" strokeWidth="1.8" fill="var(--accent-soft)" />
      <path d="M28.2 28.2L35 35" stroke="var(--accent)" strokeWidth="2.6" strokeLinecap="round" />
      <circle cx="22" cy="22" r="2.6" fill="var(--accent)" />
    </svg>
  );
}
