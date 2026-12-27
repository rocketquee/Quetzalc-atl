import { Code2 } from 'lucide-react';
import {
  siGoogledocs,
  siGooglesheets,
  siPostgresql,
  siRender,
  type SimpleIcon,
} from 'simple-icons';

// Official AI provider SVGs from @lobehub/icons-static-svg (MIT, zero UI framework deps)
import openaiSvg from '@lobehub/icons-static-svg/icons/openai.svg';
import nvidiaColorSvg from '@lobehub/icons-static-svg/icons/nvidia-color.svg';
import claudeColorSvg from '@lobehub/icons-static-svg/icons/claude-color.svg';
import geminiColorSvg from '@lobehub/icons-static-svg/icons/gemini-color.svg';
import groqSvg from '@lobehub/icons-static-svg/icons/groq.svg';
import openrouterColorSvg from '@lobehub/icons-static-svg/icons/openrouter-color.svg';
import mistralColorSvg from '@lobehub/icons-static-svg/icons/mistral-color.svg';
import deepseekColorSvg from '@lobehub/icons-static-svg/icons/deepseek-color.svg';
import grokSvg from '@lobehub/icons-static-svg/icons/grok.svg';
import perplexityColorSvg from '@lobehub/icons-static-svg/icons/perplexity-color.svg';
import cohereColorSvg from '@lobehub/icons-static-svg/icons/cohere-color.svg';
import ollamaSvg from '@lobehub/icons-static-svg/icons/ollama.svg';
import lmstudioSvg from '@lobehub/icons-static-svg/icons/lmstudio.svg';

// Official multicolor extension / auth / infra SVGs
import googleSvg from '../../assets/brands/google.svg';
import gmailSvg from '../../assets/brands/gmail.svg';
import googleDriveSvg from '../../assets/brands/google-drive.svg';
import googleCalendarSvg from '../../assets/brands/google-calendar.svg';
import slackSvg from '../../assets/brands/slack.svg';
import notionSvg from '../../assets/brands/notion.svg';
import githubSvg from '../../assets/brands/github.svg';
import supabaseSvg from '../../assets/brands/supabase.svg';
import vercelSvg from '../../assets/brands/vercel.svg';
import discordSvg from '../../assets/brands/discord.svg';
import linearSvg from '../../assets/brands/linear.svg';

export type BrandId =
  // AI Providers
  | 'openai'
  | 'nvidia'
  | 'anthropic'
  | 'claude'
  | 'gemini'
  | 'groq'
  | 'openrouter'
  | 'mistral'
  | 'deepseek'
  | 'xai'
  | 'grok'
  | 'perplexity'
  | 'cohere'
  | 'ollama'
  | 'lmstudio'
  | 'custom'
  // Extensions & Auth
  | 'google'
  | 'google_workspace'
  | 'gmail'
  | 'drive'
  | 'google_drive'
  | 'calendar'
  | 'google_calendar'
  | 'google_docs'
  | 'google_sheets'
  | 'github'
  | 'notion'
  | 'slack'
  | 'discord'
  | 'linear'
  // Infrastructure
  | 'render'
  | 'aiven'
  | 'supabase'
  | 'vercel';

export interface BrandIconProps {
  brand: BrandId;
  size?: number;
  framed?: boolean;
  containerClassName?: string;
  className?: string;
}

const IMAGE_SOURCES: Partial<Record<BrandId, string>> = {
  // AI providers (@lobehub/icons-static-svg)
  openai: openaiSvg,
  nvidia: nvidiaColorSvg,
  anthropic: claudeColorSvg,
  claude: claudeColorSvg,
  gemini: geminiColorSvg,
  groq: groqSvg,
  openrouter: openrouterColorSvg,
  mistral: mistralColorSvg,
  deepseek: deepseekColorSvg,
  xai: grokSvg,
  grok: grokSvg,
  perplexity: perplexityColorSvg,
  cohere: cohereColorSvg,
  ollama: ollamaSvg,
  lmstudio: lmstudioSvg,
  // Extensions & Auth (official multicolor SVGs)
  google: googleSvg,
  google_workspace: googleSvg,
  gmail: gmailSvg,
  drive: googleDriveSvg,
  google_drive: googleDriveSvg,
  calendar: googleCalendarSvg,
  google_calendar: googleCalendarSvg,
  slack: slackSvg,
  notion: notionSvg,
  github: githubSvg,
  supabase: supabaseSvg,
  vercel: vercelSvg,
  discord: discordSvg,
  linear: linearSvg,
};

const SIMPLE_ICONS: Partial<Record<BrandId, SimpleIcon>> = {
  render: siRender,
  aiven: siPostgresql,
  google_docs: siGoogledocs,
  google_sheets: siGooglesheets,
};

const VALID_BRAND_IDS: ReadonlySet<string> = new Set<BrandId>([
  'openai',
  'nvidia',
  'anthropic',
  'claude',
  'gemini',
  'groq',
  'openrouter',
  'mistral',
  'deepseek',
  'xai',
  'grok',
  'perplexity',
  'cohere',
  'ollama',
  'lmstudio',
  'custom',
  'google',
  'google_workspace',
  'gmail',
  'drive',
  'google_drive',
  'calendar',
  'google_calendar',
  'google_docs',
  'google_sheets',
  'github',
  'notion',
  'slack',
  'discord',
  'linear',
  'render',
  'aiven',
  'supabase',
  'vercel',
]);

export function resolveBrandId(raw?: string | null): BrandId | null {
  if (!raw) return null;
  const key = raw.trim().toLowerCase();
  if (key.startsWith('custom:') || key.startsWith('custom-')) return 'custom';
  if (key === 'gpt' || key === 'chatgpt') return 'openai';
  if (key === 'nvidia-nim' || key === 'nvidia_nim') return 'nvidia';
  if (key === 'google_gemini') return 'gemini';
  if (key === 'groq_openrouter') return 'openrouter';
  if (key === 'docs') return 'google_docs';
  if (key === 'sheets') return 'google_sheets';
  if (VALID_BRAND_IDS.has(key)) return key as BrandId;
  return null;
}

export function BrandIcon({
  brand,
  size = 20,
  framed = false,
  containerClassName,
  className = '',
}: BrandIconProps) {
  const imgSrc = IMAGE_SOURCES[brand];
  const si = SIMPLE_ICONS[brand];

  let node: React.ReactNode;
  if (imgSrc) {
    node = (
      <img
        src={imgSrc}
        alt=""
        aria-hidden="true"
        width={size}
        height={size}
        style={{ width: size, height: size }}
        className={`shrink-0 select-none object-contain ${className}`}
      />
    );
  } else if (si) {
    node = (
      <svg
        viewBox="0 0 24 24"
        width={size}
        height={size}
        fill={`#${si.hex}`}
        aria-hidden="true"
        className={`shrink-0 ${className}`}
      >
        <path d={si.path} />
      </svg>
    );
  } else {
    node = (
      <Code2
        aria-hidden="true"
        style={{ width: size, height: size }}
        className={`shrink-0 text-[#0F5C5C] ${className}`}
      />
    );
  }

  if (!framed) return node;

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-xl border border-[#E5E7EB] bg-white shadow-[0_1px_2px_rgba(10,18,16,0.04)] ${containerClassName ?? 'h-9 w-9'}`}
    >
      {node}
    </span>
  );
}
