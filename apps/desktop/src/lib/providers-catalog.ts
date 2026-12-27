import type { AIProvider, CatalogModel } from '@quetzalcoatl/contracts';
import type { BrandProviderId } from '../components/brand/BrandMarks.tsx';

export type ProviderCategory = 'cloud_llm' | 'local_llm' | 'infra';
export type CustomAuthType = 'bearer' | 'x-api-key' | 'custom_header' | 'none';

export interface ExtendedProviderItem {
  id: string;
  brandId: BrandProviderId;
  name: string;
  category: ProviderCategory;
  backendByokId?: AIProvider;
  description: string;
  defaultBaseUrl: string;
  requiresSecret: boolean;
  models: string[];
  probePath: string;
  authStyle: 'bearer' | 'x-api-key' | 'none' | 'custom';
  defaultPinned?: boolean;
}

export interface CustomProviderConfig {
  id: string;
  name: string;
  baseUrl: string;
  authType: CustomAuthType;
  customHeaderName?: string;
  defaultModel: string;
  category: ProviderCategory;
  maskedHint?: string;
  enabled: boolean;
}

export interface ProviderWorkspacePrefs {
  enabled: Record<string, boolean>;
  defaultModel: Record<string, string>;
  favorites: string[];
}

export interface ProviderProbeResult {
  status: 'connected' | 'auth_error' | 'no_key' | 'offline' | 'disabled';
  latencyMs?: number;
  label: string;
  detail: string;
  checkedAt: string;
}

export interface SyncedProviderCacheEntry {
  models: CatalogModel[];
  totalCount: number;
  filteredOutCount: number;
  recommendedModelId: string | null;
  latencyMs: number;
  syncedAt: string;
}

const PROVIDERS_PREFS_SLOT = 'qtz_prov_v2';
const CUSTOM_PROVIDERS_SLOT = 'qtz_custom_v2';
const SYNCED_MODELS_CACHE_SLOT = 'qtz_synced_models_v1';

export const EXTENDED_PROVIDERS_CATALOG: ExtendedProviderItem[] = [
  // LLMs Cloud (10)
  {
    id: 'openai',
    brandId: 'openai',
    name: 'OpenAI',
    category: 'cloud_llm',
    backendByokId: 'openai',
    description: 'Modelos GPT-4.1, o3 y generación de imágenes vía API oficial.',
    defaultBaseUrl: 'https://api.openai.com/v1',
    requiresSecret: true,
    models: ['gpt-4.1', 'gpt-4o', 'gpt-4o-mini', 'o3-mini'],
    probePath: '/models',
    authStyle: 'bearer',
    defaultPinned: true,
  },
  {
    id: 'nvidia',
    brandId: 'nvidia',
    name: 'NVIDIA NIM',
    category: 'cloud_llm',
    backendByokId: 'nvidia',
    description:
      'Catálogo OpenAI-compatible de NVIDIA: Llama 3.3, Nemotron y DeepSeek R1.',
    defaultBaseUrl: 'https://integrate.api.nvidia.com/v1',
    requiresSecret: true,
    models: [
      'deepseek-ai/deepseek-r1',
      'nvidia/llama-3.3-nemotron-super-49b-v1',
      'meta/llama-4-maverick-17b-128e-instruct',
    ],
    probePath: '/models',
    authStyle: 'bearer',
    defaultPinned: true,
  },
  {
    id: 'anthropic',
    brandId: 'anthropic',
    name: 'Anthropic (Claude)',
    category: 'cloud_llm',
    backendByokId: 'anthropic',
    description: 'Familia Claude Sonnet y Opus para código, auditoría y razonamiento.',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    requiresSecret: true,
    models: [
      'claude-sonnet-4-20250514',
      'claude-3-7-sonnet-latest',
      'claude-3-5-haiku-latest',
    ],
    probePath: '/models',
    authStyle: 'x-api-key',
    defaultPinned: true,
  },
  {
    id: 'gemini',
    brandId: 'gemini',
    name: 'Google Gemini',
    category: 'cloud_llm',
    backendByokId: 'gemini',
    description: 'Gemini 2.5 Pro/Flash, multimodal y contexto extenso.',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    requiresSecret: true,
    models: ['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-2.5-flash'],
    probePath: '/models',
    authStyle: 'custom',
    defaultPinned: true,
  },
  {
    id: 'groq',
    brandId: 'groq',
    name: 'Groq',
    category: 'cloud_llm',
    backendByokId: 'groq',
    description: 'Inferencia ultrarrápida para Llama, Mixtral y modelos open-weights.',
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    requiresSecret: true,
    models: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'qwen-qwq-32b'],
    probePath: '/models',
    authStyle: 'bearer',
  },
  {
    id: 'openrouter',
    brandId: 'openrouter',
    name: 'OpenRouter',
    category: 'cloud_llm',
    backendByokId: 'openrouter',
    description: 'Router unificado para decenas de proveedores, chat e imagen.',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    requiresSecret: true,
    models: [
      'openai/gpt-4.1',
      'anthropic/claude-sonnet-4',
      'google/gemini-2.5-pro',
      'deepseek/deepseek-r1',
    ],
    probePath: '/models',
    authStyle: 'bearer',
    defaultPinned: true,
  },
  {
    id: 'mistral',
    brandId: 'mistral',
    name: 'Mistral AI',
    category: 'cloud_llm',
    backendByokId: 'mistral',
    description: 'Modelos europeos eficientes y especializados en código (Codestral).',
    defaultBaseUrl: 'https://api.mistral.ai/v1',
    requiresSecret: true,
    models: ['mistral-large-latest', 'codestral-latest', 'mistral-small-latest'],
    probePath: '/models',
    authStyle: 'bearer',
  },
  {
    id: 'deepseek',
    brandId: 'deepseek',
    name: 'DeepSeek',
    category: 'cloud_llm',
    backendByokId: 'deepseek',
    description: 'Modelos de razonamiento y programación de alto rendimiento.',
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    requiresSecret: true,
    models: ['deepseek-reasoner', 'deepseek-chat'],
    probePath: '/models',
    authStyle: 'bearer',
  },
  {
    id: 'xai',
    brandId: 'xai',
    name: 'xAI (Grok)',
    category: 'cloud_llm',
    backendByokId: 'xai',
    description: 'Modelos Grok compatibles con el estándar OpenAI.',
    defaultBaseUrl: 'https://api.x.ai/v1',
    requiresSecret: true,
    models: ['grok-3', 'grok-3-mini', 'grok-2-latest'],
    probePath: '/models',
    authStyle: 'bearer',
  },
  {
    id: 'perplexity',
    brandId: 'perplexity',
    name: 'Perplexity',
    category: 'cloud_llm',
    backendByokId: 'perplexity',
    description: 'Búsqueda en línea con citas y síntesis técnica (Sonar).',
    defaultBaseUrl: 'https://api.perplexity.ai',
    requiresSecret: true,
    models: ['sonar-reasoning-pro', 'sonar-pro', 'sonar'],
    probePath: '/models',
    authStyle: 'bearer',
  },
  {
    id: 'cohere',
    brandId: 'cohere',
    name: 'Cohere',
    category: 'cloud_llm',
    description: 'Modelos Command A y Rerank orientados a RAG empresarial.',
    defaultBaseUrl: 'https://api.cohere.com/v2',
    requiresSecret: true,
    models: ['command-a-03-2025', 'command-r-plus-08-2024', 'rerank-v3.5'],
    probePath: '/models',
    authStyle: 'bearer',
  },

  // Modelos Locales (2)
  {
    id: 'ollama',
    brandId: 'ollama',
    name: 'Ollama',
    category: 'local_llm',
    backendByokId: 'ollama',
    description: 'Inferencia local privada en tu equipo sin costo por token.',
    defaultBaseUrl: 'http://127.0.0.1:11434',
    requiresSecret: false,
    models: ['qwen2.5-coder:7b', 'llama3.2:latest', 'deepseek-r1:8b'],
    probePath: '/api/tags',
    authStyle: 'none',
  },
  {
    id: 'lmstudio',
    brandId: 'lmstudio',
    name: 'LM Studio',
    category: 'local_llm',
    backendByokId: 'lmstudio',
    description: 'Servidor local compatible con OpenAI para modelos GGUF.',
    defaultBaseUrl: 'http://127.0.0.1:1234/v1',
    requiresSecret: false,
    models: ['local-model', 'qwen2.5-coder-7b-instruct'],
    probePath: '/models',
    authStyle: 'none',
  },

  // Infraestructura & DevTools (5)
  {
    id: 'github',
    brandId: 'github',
    name: 'GitHub',
    category: 'infra',
    description: 'OAuth, repositorios, ramas ai/<id>, PRs y webhooks HMAC.',
    defaultBaseUrl: 'https://api.github.com',
    requiresSecret: false,
    models: [],
    probePath: '',
    authStyle: 'bearer',
    defaultPinned: true,
  },
  {
    id: 'render',
    brandId: 'render',
    name: 'Render',
    category: 'infra',
    description: 'Hosting del Control Plane (apps/api) en quetzalc-atl.onrender.com.',
    defaultBaseUrl: 'https://quetzalc-atl.onrender.com',
    requiresSecret: false,
    models: [],
    probePath: '/health',
    authStyle: 'none',
    defaultPinned: true,
  },
  {
    id: 'aiven',
    brandId: 'aiven',
    name: 'Aiven (PostgreSQL)',
    category: 'infra',
    description: 'Base de datos PostgreSQL + pgvector + cola pg-boss.',
    defaultBaseUrl: 'https://api.aiven.io/v1',
    requiresSecret: false,
    models: [],
    probePath: '',
    authStyle: 'bearer',
    defaultPinned: true,
  },
  {
    id: 'supabase',
    brandId: 'supabase',
    name: 'Supabase',
    category: 'infra',
    description: 'Conector opcional de Postgres, Storage o Edge Functions.',
    defaultBaseUrl: 'https://api.supabase.com/v1',
    requiresSecret: true,
    models: [],
    probePath: '/projects',
    authStyle: 'bearer',
  },
  {
    id: 'vercel',
    brandId: 'vercel',
    name: 'Vercel',
    category: 'infra',
    description: 'Seguimiento de previews y despliegues de interfaces web.',
    defaultBaseUrl: 'https://api.vercel.com/v2',
    requiresSecret: true,
    models: [],
    probePath: '/user',
    authStyle: 'bearer',
  },
];

export const DEFAULT_PINNED_PROVIDERS = EXTENDED_PROVIDERS_CATALOG.filter(
  (p) => p.defaultPinned,
).map((p) => p.id);

export function defaultProviderPrefs(): ProviderWorkspacePrefs {
  const enabled: Record<string, boolean> = {};
  const defaultModel: Record<string, string> = {};
  for (const item of EXTENDED_PROVIDERS_CATALOG) {
    enabled[item.id] = Boolean(item.defaultPinned);
    if (item.models[0]) {
      defaultModel[item.id] = item.models[0];
    }
  }
  return {
    enabled,
    defaultModel,
    favorites: [...DEFAULT_PINNED_PROVIDERS],
  };
}

export function loadProviderPrefs(workspaceId: string): ProviderWorkspacePrefs {
  const fallback = defaultProviderPrefs();
  try {
    const raw = window.localStorage.getItem(`${PROVIDERS_PREFS_SLOT}.${workspaceId}`);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<ProviderWorkspacePrefs>;
    return {
      enabled: { ...fallback.enabled, ...(parsed.enabled ?? {}) },
      defaultModel: { ...fallback.defaultModel, ...(parsed.defaultModel ?? {}) },
      favorites:
        Array.isArray(parsed.favorites) && parsed.favorites.length > 0
          ? parsed.favorites
          : fallback.favorites,
    };
  } catch {
    return fallback;
  }
}

export function saveProviderPrefs(
  workspaceId: string,
  prefs: ProviderWorkspacePrefs,
): void {
  try {
    window.localStorage.setItem(
      `${PROVIDERS_PREFS_SLOT}.${workspaceId}`,
      JSON.stringify(prefs),
    );
  } catch {
    // ignore storage quota errors
  }
}

export function loadCustomProviders(workspaceId: string): CustomProviderConfig[] {
  try {
    const raw = window.localStorage.getItem(`${CUSTOM_PROVIDERS_SLOT}.${workspaceId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as CustomProviderConfig[]) : [];
  } catch {
    return [];
  }
}

export function saveCustomProviders(
  workspaceId: string,
  list: CustomProviderConfig[],
): void {
  try {
    window.localStorage.setItem(
      `${CUSTOM_PROVIDERS_SLOT}.${workspaceId}`,
      JSON.stringify(list),
    );
  } catch {
    // ignore storage quota errors
  }
}

export function loadSyncedModelsCache(
  workspaceId: string,
): Record<string, SyncedProviderCacheEntry> {
  try {
    const raw = window.localStorage.getItem(
      `${SYNCED_MODELS_CACHE_SLOT}.${workspaceId}`,
    );
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    return parsed as Record<string, SyncedProviderCacheEntry>;
  } catch {
    return {};
  }
}

export function saveSyncedModelsCache(
  workspaceId: string,
  cache: Record<string, SyncedProviderCacheEntry>,
): void {
  try {
    window.localStorage.setItem(
      `${SYNCED_MODELS_CACHE_SLOT}.${workspaceId}`,
      JSON.stringify(cache),
    );
  } catch {
    // ignore storage quota errors
  }
}

export async function probeExternalProvider(params: {
  baseUrl: string;
  probePath: string;
  authType: CustomAuthType;
  customHeaderName?: string;
  credential?: string | null;
  requiresSecret: boolean;
}): Promise<ProviderProbeResult> {
  const checkedAt = new Date().toISOString();
  if (params.requiresSecret && !params.credential) {
    return {
      status: 'no_key',
      label: 'Sin llave',
      detail: 'Vincula una llave local en OS Keychain para probar esta conexión.',
      checkedAt,
    };
  }

  const cleanBase = params.baseUrl.trim().replace(/\/+$/, '');
  const cleanPath = params.probePath
    ? params.probePath.startsWith('/')
      ? params.probePath
      : `/${params.probePath}`
    : '';
  const url = `${cleanBase}${cleanPath}`;

  const headers: Record<string, string> = {};
  if (params.credential) {
    if (params.authType === 'bearer') {
      headers.Authorization = `Bearer ${params.credential}`;
    } else if (params.authType === 'x-api-key') {
      headers['x-api-key'] = params.credential;
    } else if (params.authType === 'custom_header' && params.customHeaderName?.trim()) {
      headers[params.customHeaderName.trim()] = params.credential;
    }
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 7000);
  const started = performance.now();

  try {
    const res = await fetch(url, {
      method: 'GET',
      headers,
      signal: controller.signal,
    });
    const latencyMs = Math.round(performance.now() - started);

    if (res.ok) {
      return {
        status: 'connected',
        latencyMs,
        label: `Conectado · ${latencyMs} ms`,
        detail: `Respuesta HTTP ${res.status} desde ${cleanBase}`,
        checkedAt,
      };
    }
    if (res.status === 401 || res.status === 403) {
      return {
        status: 'auth_error',
        latencyMs,
        label: 'Error de auth',
        detail: `HTTP ${res.status}: revisa la llave o el tipo de cabecera.`,
        checkedAt,
      };
    }
    return {
      status: 'offline',
      latencyMs,
      label: `HTTP ${res.status}`,
      detail: `El endpoint respondió con código ${res.status}.`,
      checkedAt,
    };
  } catch (err) {
    const msg =
      err instanceof DOMException && err.name === 'AbortError'
        ? 'Tiempo de espera agotado (7 s).'
        : 'No se pudo alcanzar el endpoint (CORS, red o servicio apagado).';
    return {
      status: 'offline',
      label: 'Sin conexión',
      detail: msg,
      checkedAt,
    };
  } finally {
    window.clearTimeout(timer);
  }
}
