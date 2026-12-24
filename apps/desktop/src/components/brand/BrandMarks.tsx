export type BrandProviderId =
  | 'openai'
  | 'anthropic'
  | 'gemini'
  | 'groq'
  | 'openrouter'
  | 'github'
  | 'render'
  | 'aiven';

interface QuetzalcoatlLogoProps {
  className?: string;
  variant?: 'dark' | 'light';
}

/**
 * Quetzalcoatl geometric isotipo (logo-generator spec: viewBox 0 0 100 100,
 * >=40% negative space, rounded primary stroke, single solid focal node).
 */
export function QuetzalcoatlLogo({
  className = 'h-7 w-7',
  variant = 'dark',
}: QuetzalcoatlLogoProps) {
  const tileBg = variant === 'dark' ? '#1C2233' : '#11141D';
  const ringStroke = '#F3F5FA';

  return (
    <svg
      viewBox="0 0 100 100"
      className={className}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="Quetzalcóatl"
    >
      <rect width="100" height="100" rx="22" fill={tileBg} />
      {/* Asymmetric feathered-ring Q arc */}
      <path
        d="M68 31 A24 24 0 1 0 74 53"
        stroke={ringStroke}
        strokeWidth="8.5"
        strokeLinecap="round"
      />
      {/* Precision tail plume */}
      <path
        d="M54 58 L74 78"
        stroke={ringStroke}
        strokeWidth="8.5"
        strokeLinecap="round"
      />
      {/* Control-plane anchor node */}
      <circle cx="71" cy="30" r="8" fill="#635BFF" />
    </svg>
  );
}

interface ProviderMarkProps {
  provider: BrandProviderId;
  className?: string;
}

/**
 * Crisp inline geometric badges for AI providers and infrastructure stack.
 * Avoids broken external raster logos while keeping consistent visual weight.
 */
export function ProviderMark({
  provider,
  className = 'h-8 w-8',
}: ProviderMarkProps) {
  switch (provider) {
    case 'openai':
      return (
        <svg viewBox="0 0 40 40" className={className} fill="none" aria-hidden="true">
          <rect width="40" height="40" rx="10" fill="#101828" />
          <path
            d="M20 11.5 A8.5 8.5 0 0 1 27.6 16.2 M27.6 16.2 A8.5 8.5 0 0 1 24.4 27.3 M24.4 27.3 A8.5 8.5 0 0 1 12.6 24.2 M12.6 24.2 A8.5 8.5 0 0 1 15.6 12.8"
            stroke="#FFFFFF"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          <circle cx="20" cy="20" r="3" stroke="#FFFFFF" strokeWidth="2.2" />
        </svg>
      );

    case 'anthropic':
      return (
        <svg viewBox="0 0 40 40" className={className} fill="none" aria-hidden="true">
          <rect width="40" height="40" rx="10" fill="#F4EDE4" />
          <path
            d="M13 28 L18.8 12 H21.6 L27.4 28 M15.3 22.8 H25.1"
            stroke="#2B2118"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'gemini':
      return (
        <svg viewBox="0 0 40 40" className={className} fill="none" aria-hidden="true">
          <rect width="40" height="40" rx="10" fill="#EEF0FF" />
          <path
            d="M20 9 C21.2 15.5 24.5 18.8 31 20 C24.5 21.2 21.2 24.5 20 31 C18.8 24.5 15.5 21.2 9 20 C15.5 18.8 18.8 15.5 20 9 Z"
            fill="#635BFF"
          />
        </svg>
      );

    case 'groq':
      return (
        <svg viewBox="0 0 40 40" className={className} fill="none" aria-hidden="true">
          <rect width="40" height="40" rx="10" fill="#FFF3ED" />
          <path
            d="M24.5 14.5 H17.5 A5.5 5.5 0 0 0 17.5 25.5 H24.5 V20 H20"
            stroke="#C2410C"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'openrouter':
      return (
        <svg viewBox="0 0 40 40" className={className} fill="none" aria-hidden="true">
          <rect width="40" height="40" rx="10" fill="#F1F3F8" />
          <path
            d="M12 20 H19 L27 13 M19 20 L27 27"
            stroke="#101828"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="12" cy="20" r="2.6" fill="#635BFF" />
          <circle cx="27" cy="13" r="2.4" fill="#101828" />
          <circle cx="27" cy="27" r="2.4" fill="#101828" />
        </svg>
      );

    case 'github':
      return (
        <svg viewBox="0 0 40 40" className={className} fill="none" aria-hidden="true">
          <rect width="40" height="40" rx="10" fill="#141824" />
          <circle cx="15" cy="13.5" r="2.5" stroke="#F3F5FA" strokeWidth="2" />
          <circle cx="15" cy="26.5" r="2.5" stroke="#F3F5FA" strokeWidth="2" />
          <circle cx="26" cy="19.5" r="2.5" stroke="#F3F5FA" strokeWidth="2" />
          <path
            d="M15 16 V24 M17.5 13.5 C21.5 13.5 22.5 16 23.6 18.2"
            stroke="#F3F5FA"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      );

    case 'render':
      return (
        <svg viewBox="0 0 40 40" className={className} fill="none" aria-hidden="true">
          <rect width="40" height="40" rx="10" fill="#ECFDF3" />
          <path
            d="M13 27 V14 H21.5 A4.5 4.5 0 0 1 21.5 23 H17.5 L26 27"
            stroke="#15803D"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="26.5" cy="13.5" r="2.2" fill="#15803D" />
        </svg>
      );

    case 'aiven':
      return (
        <svg viewBox="0 0 40 40" className={className} fill="none" aria-hidden="true">
          <rect width="40" height="40" rx="10" fill="#FEF2F2" />
          <ellipse cx="20" cy="14" rx="8" ry="3.2" stroke="#B91C1C" strokeWidth="2.1" />
          <path
            d="M12 14 V20 C12 21.8 15.6 23.2 20 23.2 C24.4 23.2 28 21.8 28 20 V14"
            stroke="#B91C1C"
            strokeWidth="2.1"
          />
          <path
            d="M12 20 V26 C12 27.8 15.6 29.2 20 29.2 C24.4 29.2 28 27.8 28 26 V20"
            stroke="#B91C1C"
            strokeWidth="2.1"
          />
        </svg>
      );
  }
}
