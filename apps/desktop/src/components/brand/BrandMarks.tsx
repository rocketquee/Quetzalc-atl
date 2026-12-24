export type BrandProviderId =
  | 'openai'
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
  const tileBg = variant === 'dark' ? '#101A1E' : '#0B1215';
  const strokeMain = '#22D3EE';
  const strokeJade = '#0D9488';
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
 * Recognizable inline SVG brand badges for Cloud LLMs, Local runners,
 * Infrastructure services, and Custom OpenAI-compatible endpoints.
 */
export function ProviderMark({
  provider,
  className = 'h-9 w-9',
}: ProviderMarkProps) {
  switch (provider) {
    case 'openai':
      return (
        <svg viewBox="0 0 40 40" className={className} fill="none" aria-hidden="true">
          <rect width="40" height="40" rx="11" fill="#0B1215" />
          <path
            d="M20 11a9 9 0 0 1 8.1 5.1M28.1 16.1a9 9 0 0 1-3.3 11.4M24.8 27.5a9 9 0 0 1-11.9-2.8M12.9 24.7a9 9 0 0 1 2.7-12.1"
            stroke="#FFFFFF"
            strokeWidth="2.3"
            strokeLinecap="round"
          />
          <circle cx="20" cy="20" r="3.4" stroke="#FFFFFF" strokeWidth="2.1" />
        </svg>
      );

    case 'anthropic':
      return (
        <svg viewBox="0 0 40 40" className={className} fill="none" aria-hidden="true">
          <rect width="40" height="40" rx="11" fill="#F6EDE4" />
          <path
            d="M12.5 28L18.6 12H21.4L27.5 28M15 22.8H25"
            stroke="#B45309"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'gemini':
      return (
        <svg viewBox="0 0 40 40" className={className} fill="none" aria-hidden="true">
          <rect width="40" height="40" rx="11" fill="#ECFEFF" />
          <path
            d="M20 9.5C21.3 15.8 24.2 18.7 30.5 20C24.2 21.3 21.3 24.2 20 30.5C18.7 24.2 15.8 21.3 9.5 20C15.8 18.7 18.7 15.8 20 9.5Z"
            fill="#0891B2"
          />
        </svg>
      );

    case 'groq':
      return (
        <svg viewBox="0 0 40 40" className={className} fill="none" aria-hidden="true">
          <rect width="40" height="40" rx="11" fill="#FFF1F2" />
          <path
            d="M25.2 14.5H17.5a5.5 5.5 0 0 0 0 11h7.7v-5.3H20"
            stroke="#E11D48"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'openrouter':
      return (
        <svg viewBox="0 0 40 40" className={className} fill="none" aria-hidden="true">
          <rect width="40" height="40" rx="11" fill="#F0FDFA" />
          <path
            d="M11.5 20H18.5L26.5 13M18.5 20L26.5 27"
            stroke="#0F1C20"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="11.5" cy="20" r="2.7" fill="#0D9488" />
          <circle cx="27" cy="13" r="2.3" fill="#06B6D4" />
          <circle cx="27" cy="27" r="2.3" fill="#0F766E" />
        </svg>
      );

    case 'mistral':
      return (
        <svg viewBox="0 0 40 40" className={className} fill="none" aria-hidden="true">
          <rect width="40" height="40" rx="11" fill="#FFFBEB" />
          <rect x="10.5" y="11" width="4.8" height="4.8" rx="1" fill="#F59E0B" />
          <rect x="24.7" y="11" width="4.8" height="4.8" rx="1" fill="#F59E0B" />
          <rect x="10.5" y="16.4" width="9.4" height="4.8" rx="1" fill="#EA580C" />
          <rect x="20.1" y="16.4" width="9.4" height="4.8" rx="1" fill="#EA580C" />
          <rect x="10.5" y="21.8" width="4.8" height="6.8" rx="1" fill="#D97706" />
          <rect x="17.6" y="21.8" width="4.8" height="6.8" rx="1" fill="#B45309" />
          <rect x="24.7" y="21.8" width="4.8" height="6.8" rx="1" fill="#D97706" />
        </svg>
      );

    case 'deepseek':
      return (
        <svg viewBox="0 0 40 40" className={className} fill="none" aria-hidden="true">
          <rect width="40" height="40" rx="11" fill="#EBF5FF" />
          <path
            d="M11 22c2.5-6 8.5-9.5 14-7.5 2.5.9 4 3 4.5 5-2 4.5-6.5 7.5-12 7.5-3.2 0-5.4-1.2-6.5-5Z"
            fill="#1D4ED8"
          />
          <circle cx="24" cy="18.2" r="1.6" fill="#FFFFFF" />
        </svg>
      );

    case 'xai':
      return (
        <svg viewBox="0 0 40 40" className={className} fill="none" aria-hidden="true">
          <rect width="40" height="40" rx="11" fill="#101A1E" />
          <path
            d="M13 13l14 14M27 13L13 27"
            stroke="#FFFFFF"
            strokeWidth="2.8"
            strokeLinecap="round"
          />
        </svg>
      );

    case 'perplexity':
      return (
        <svg viewBox="0 0 40 40" className={className} fill="none" aria-hidden="true">
          <rect width="40" height="40" rx="11" fill="#ECFEFF" />
          <path
            d="M20 10.5v19M13 16l7 4 7-4M13 24l7-4 7 4M14 12.5v15h12v-15"
            stroke="#0E7490"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'cohere':
      return (
        <svg viewBox="0 0 40 40" className={className} fill="none" aria-hidden="true">
          <rect width="40" height="40" rx="11" fill="#F0FDFA" />
          <rect x="11" y="13" width="14" height="6.5" rx="3.2" fill="#0F766E" />
          <circle cx="26.5" cy="23.5" r="3.6" fill="#E11D48" />
          <rect x="11" y="21.5" width="9.5" height="6.2" rx="3.1" fill="#0D9488" />
        </svg>
      );

    case 'ollama':
      return (
        <svg viewBox="0 0 40 40" className={className} fill="none" aria-hidden="true">
          <rect width="40" height="40" rx="11" fill="#F4F7F6" stroke="#DCE4E2" />
          <ellipse cx="20" cy="22.5" rx="7.5" ry="6.8" stroke="#0F1C20" strokeWidth="2.1" />
          <path
            d="M15 16.5V12.5a1.5 1.5 0 0 1 2.6-1l1.2 1.8M25 16.5V12.5a1.5 1.5 0 0 0-2.6-1l-1.2 1.8"
            stroke="#0F1C20"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <circle cx="17.2" cy="21.5" r="1.3" fill="#0F1C20" />
          <circle cx="22.8" cy="21.5" r="1.3" fill="#0F1C20" />
        </svg>
      );

    case 'lmstudio':
      return (
        <svg viewBox="0 0 40 40" className={className} fill="none" aria-hidden="true">
          <rect width="40" height="40" rx="11" fill="#17252B" />
          <path
            d="M11 16h12M11 20h17M11 24h14M11 28h10"
            stroke="#22D3EE"
            strokeWidth="2.6"
            strokeLinecap="round"
          />
        </svg>
      );

    case 'github':
      return (
        <svg viewBox="0 0 40 40" className={className} fill="none" aria-hidden="true">
          <rect width="40" height="40" rx="11" fill="#0B1215" />
          <circle cx="14.5" cy="13.5" r="2.6" stroke="#F2F7F6" strokeWidth="2" />
          <circle cx="14.5" cy="26.5" r="2.6" stroke="#F2F7F6" strokeWidth="2" />
          <circle cx="25.8" cy="19.5" r="2.6" stroke="#22D3EE" strokeWidth="2" />
          <path
            d="M14.5 16.2v7.6M17.2 13.5c4 0 5 2.5 6.1 4.6"
            stroke="#F2F7F6"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      );

    case 'render':
      return (
        <svg viewBox="0 0 40 40" className={className} fill="none" aria-hidden="true">
          <rect width="40" height="40" rx="11" fill="#F0FDFA" />
          <path
            d="M13 27V13.5h8.2a4.4 4.4 0 0 1 0 8.8H17.5L26 27"
            stroke="#0F766E"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="26.5" cy="13.5" r="2.3" fill="#0D9488" />
        </svg>
      );

    case 'aiven':
      return (
        <svg viewBox="0 0 40 40" className={className} fill="none" aria-hidden="true">
          <rect width="40" height="40" rx="11" fill="#FFF1F2" />
          <ellipse cx="20" cy="14" rx="8" ry="3.2" stroke="#BE123C" strokeWidth="2.1" />
          <path
            d="M12 14v6c0 1.8 3.6 3.2 8 3.2s8-1.4 8-3.2v-6"
            stroke="#BE123C"
            strokeWidth="2.1"
          />
          <path
            d="M12 20v6c0 1.8 3.6 3.2 8 3.2s8-1.4 8-3.2v-6"
            stroke="#BE123C"
            strokeWidth="2.1"
          />
        </svg>
      );

    case 'supabase':
      return (
        <svg viewBox="0 0 40 40" className={className} fill="none" aria-hidden="true">
          <rect width="40" height="40" rx="11" fill="#ECFDF5" />
          <path
            d="M21.8 10.5L11.5 22.5h8.6l-1.9 7 10.3-12h-8.6l1.9-7Z"
            fill="#059669"
          />
        </svg>
      );

    case 'vercel':
      return (
        <svg viewBox="0 0 40 40" className={className} fill="none" aria-hidden="true">
          <rect width="40" height="40" rx="11" fill="#0B1215" />
          <path d="M20 12L29 27H11L20 12Z" fill="#FFFFFF" />
        </svg>
      );

    case 'custom':
      return (
        <svg viewBox="0 0 40 40" className={className} fill="none" aria-hidden="true">
          <rect width="40" height="40" rx="11" fill="#FFFBEB" />
          <path
            d="M15.5 14l-5 6 5 6M24.5 14l5 6-5 6M21.5 12.5l-3 15"
            stroke="#D97706"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
  }
}
