import { BrandIcon } from './BrandIcon.tsx';

export type BrandProviderId =
  | 'openai'
  | 'nvidia'
  | 'anthropic'
  | 'gemini'
  | 'groq'
  | 'openrouter'
  | 'mistral'
  | 'deepseek'
  | 'xai'
  | 'perplexity'
  | 'cohere'
  | 'ollama'
  | 'lmstudio'
  | 'github'
  | 'render'
  | 'aiven'
  | 'supabase'
  | 'vercel'
  | 'custom';

interface QuetzalcoatlLogoProps {
  className?: string;
  variant?: 'dark' | 'light';
}

/**
 * Quetzalcoatl / Ehecatl wind-glyph emblem (logo-generator spec).
 * Fluid feathered-serpent spiral rendered cleanly from 20px to 64px+.
 */
export function QuetzalcoatlLogo({
  className = 'h-7 w-7',
  variant = 'dark',
}: QuetzalcoatlLogoProps) {
  const tileBg = variant === 'dark' ? '#111D1A' : '#0A1210';
  const strokeMain = '#22D3EE';
  const strokeJade = '#0F5C5C';
  const coreGold = '#F59E0B';

  return (
    <svg
      viewBox="0 0 100 100"
      className={className}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="Quetzalcóatl"
    >
      <rect width="100" height="100" rx="24" fill={tileBg} />
      {/* Subtle codex corner frame */}
      <path
        d="M18 30V18H30M82 70V82H70"
        stroke="rgba(255,255,255,0.16)"
        strokeWidth="3"
        strokeLinecap="square"
      />
      {/* Sweeping crest plume arcs (back layer) */}
      <path
        d="M27 42C30 25 46 17 64 21C76 24 83 34 81 47"
        stroke={strokeJade}
        strokeWidth="7.5"
        strokeLinecap="round"
      />
      {/* Lower coiled feathered tail */}
      <path
        d="M78 55C76 72 62 82 44 80C27 78 18 65 22 50"
        stroke={strokeMain}
        strokeWidth="7.5"
        strokeLinecap="round"
      />
      {/* Inner Ehecatl wind spiral */}
      <path
        d="M35 55C33 43 42 34 54 35C64 36 69 44 66 53C63 60 55 63 49 60"
        stroke="#F2F7F6"
        strokeWidth="6.5"
        strokeLinecap="round"
      />
      {/* Cempasuchil gold eye / wind anchor */}
      <circle cx="52" cy="49" r="7.5" fill={coreGold} />
    </svg>
  );
}

interface ProviderMarkProps {
  provider: BrandProviderId;
  className?: string;
}

/**
 * Framed official brand badge delegating to BrandIcon.
 */
export function ProviderMark({
  provider,
  className = 'h-9 w-9',
}: ProviderMarkProps) {
  const iconSize = className.includes('h-10')
    ? 22
    : className.includes('h-7')
      ? 16
      : 20;

  return (
    <BrandIcon
      brand={provider}
      framed
      size={iconSize}
      containerClassName={className}
    />
  );
}
