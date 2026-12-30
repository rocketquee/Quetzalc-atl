import {
  ANTHROPIC_DEFAULT_BASE,
  ANTHROPIC_DEFAULT_MODELS,
  createAnthropicAdapter,
} from './adapters/anthropic.js';
import {
  createGeminiAdapter,
  GEMINI_DEFAULT_BASE,
  GEMINI_DEFAULT_MODELS,
  GEMINI_IMAGE_MODELS,
} from './adapters/gemini.js';
import { createOllamaAdapter } from './adapters/ollama.js';
import { createOpenAICompatibleAdapter } from './adapters/openai-compatible.js';
import { fetchWithTimeout, PROVIDER_TIMEOUTS_MS } from './http-utils.js';
import {
  ProviderHttpError,
  type AIProviderAdapter,
  type ProviderAdapterDefinition,
} from './types.js';

const OPENROUTER_HEADERS = {
  'HTTP-Referer': 'https://github.com/rocketquee/Quetzalc-atl',
  'X-Title': 'Quetzalcoatl AI Control Plane',
};

export const BUILTIN_PROVIDER_DEFINITIONS: readonly ProviderAdapterDefinition[] = [
  {
    id: 'openai',
    displayName: 'OpenAI (ChatGPT)',
    protocol: 'openai-compatible',
    baseUrl: 'https://api.openai.com/v1',
    requiresApiKey: true,
    capabilities: {
      supportsStreaming: true,
      supportsVision: true,
      supportsTools: true,
      supportsReasoning: true,
    },
    priority: 10,
    defaultModels: [
      {
        id: 'gpt-4.1',
        label: 'GPT-4.1',
        provider: 'openai',
        brand: 'OpenAI',
        modality: 'multimodal',
        supportsPromptCaching: true,
      },
      {
        id: 'o3-mini',
        label: 'o3-mini',
        provider: 'openai',
        brand: 'OpenAI',
        modality: 'chat',
        supportsPromptCaching: false,
      },
      {
        id: 'gpt-4o',
        label: 'GPT-4o',
        provider: 'openai',
        brand: 'OpenAI',
        modality: 'multimodal',
        supportsPromptCaching: true,
      },
      {
        id: 'gpt-4o-mini',
        label: 'GPT-4o mini',
        provider: 'openai',
        brand: 'OpenAI',
        modality: 'chat',
        supportsPromptCaching: true,
      },
    ],
    imageModels: [
      {
        id: 'gpt-image-1',
        label: 'GPT Image 1',
        provider: 'openai',
        brand: 'OpenAI',
        modality: 'image',
        supportsPromptCaching: false,
      },
      {
        id: 'dall-e-3',
        label: 'DALL·E 3',
        provider: 'openai',
        brand: 'OpenAI',
        modality: 'image',
        supportsPromptCaching: false,
      },
    ],
  },
  {
    id: 'nvidia',
    displayName: 'NVIDIA NIM',
    protocol: 'openai-compatible',
    baseUrl: 'https://integrate.api.nvidia.com/v1',
    requiresApiKey: true,
    capabilities: {
      supportsStreaming: true,
      supportsVision: false,
      supportsTools: true,
      supportsReasoning: true,
    },
    priority: 15,
    defaultModels: [
      {
        id: 'deepseek-ai/deepseek-r1',
        label: 'DeepSeek · R1',
        provider: 'nvidia',
        brand: 'DeepSeek',
        modality: 'chat',
        supportsPromptCaching: false,
      },
      {
        id: 'nvidia/llama-3.3-nemotron-super-49b-v1',
        label: 'NVIDIA · Llama 3.3 Nemotron Super 49B',
        provider: 'nvidia',
        brand: 'NVIDIA',
        modality: 'chat',
        supportsPromptCaching: false,
      },
      {
        id: 'meta/llama-4-maverick-17b-128e-instruct',
        label: 'Meta · Llama 4 Maverick',
        provider: 'nvidia',
        brand: 'Meta',
        modality: 'chat',
        supportsPromptCaching: false,
      },
    ],
  },
  {
    id: 'gemini',
    displayName: 'Google Gemini API',
    protocol: 'google-gemini',
    baseUrl: GEMINI_DEFAULT_BASE,
    requiresApiKey: true,
    capabilities: {
      supportsStreaming: true,
      supportsVision: true,
      supportsTools: true,
      supportsReasoning: true,
    },
    priority: 20,
    defaultModels: GEMINI_DEFAULT_MODELS,
    imageModels: GEMINI_IMAGE_MODELS,
  },
  {
    id: 'anthropic',
    displayName: 'Anthropic (Claude)',
    protocol: 'anthropic',
    baseUrl: ANTHROPIC_DEFAULT_BASE,
    requiresApiKey: true,
    capabilities: {
      supportsStreaming: true,
      supportsVision: true,
      supportsTools: true,
      supportsReasoning: true,
    },
    priority: 25,
    defaultModels: ANTHROPIC_DEFAULT_MODELS,
  },
  {
    id: 'groq',
    displayName: 'Groq',
    protocol: 'openai-compatible',
    baseUrl: 'https://api.groq.com/openai/v1',
    requiresApiKey: true,
    capabilities: {
      supportsStreaming: true,
      supportsVision: false,
      supportsTools: true,
      supportsReasoning: false,
    },
    priority: 30,
    defaultModels: [
      {
        id: 'llama-3.3-70b-versatile',
        label: 'Llama 3.3 70B Versatile',
        provider: 'groq',
        brand: 'Meta',
        modality: 'chat',
        supportsPromptCaching: false,
      },
      {
        id: 'llama-3.1-8b-instant',
        label: 'Llama 3.1 8B Instant',
        provider: 'groq',
        brand: 'Meta',
        modality: 'chat',
        supportsPromptCaching: false,
      },
    ],
  },
  {
    id: 'openrouter',
    displayName: 'OpenRouter',
    protocol: 'openai-compatible',
    baseUrl: 'https://openrouter.ai/api/v1',
    requiresApiKey: true,
    extraHeaders: OPENROUTER_HEADERS,
    capabilities: {
      supportsStreaming: true,
      supportsVision: true,
      supportsTools: true,
      supportsReasoning: true,
    },
    priority: 35,
    defaultModels: [
      {
        id: 'google/gemini-2.5-pro',
        label: 'Google · Gemini 2.5 Pro',
        provider: 'openrouter',
        brand: 'Google',
        modality: 'multimodal',
        supportsPromptCaching: false,
      },
      {
        id: 'deepseek/deepseek-r1',
        label: 'DeepSeek · R1',
        provider: 'openrouter',
        brand: 'DeepSeek',
        modality: 'chat',
        supportsPromptCaching: false,
      },
      {
        id: 'anthropic/claude-sonnet-4',
        label: 'Anthropic · Claude Sonnet 4',
        provider: 'openrouter',
        brand: 'Anthropic',
        modality: 'chat',
        supportsPromptCaching: false,
      },
      {
        id: 'moonshotai/kimi-k2',
        label: 'Moonshot · Kimi K2',
        provider: 'openrouter',
        brand: 'Moonshot',
        modality: 'chat',
        supportsPromptCaching: false,
      },
      {
        id: 'openai/gpt-4o',
        label: 'OpenAI · GPT-4o',
        provider: 'openrouter',
        brand: 'OpenAI',
        modality: 'multimodal',
        supportsPromptCaching: false,
      },
      {
        id: 'google/gemini-2.5-flash',
        label: 'Google · Gemini 2.5 Flash',
        provider: 'openrouter',
        brand: 'Google',
        modality: 'multimodal',
        supportsPromptCaching: false,
      },
      {
        id: 'openai/gpt-4o-mini',
        label: 'OpenAI · GPT-4o mini',
        provider: 'openrouter',
        brand: 'OpenAI',
        modality: 'chat',
        supportsPromptCaching: false,
      },
    ],
    imageModels: [
      {
        id: 'google/gemini-2.5-flash-image-preview',
        label: 'Google · Gemini 2.5 Flash Image',
        provider: 'openrouter',
        brand: 'Google',
        modality: 'image',
        supportsPromptCaching: false,
      },
      {
        id: 'openai/gpt-image-1',
        label: 'OpenAI · GPT Image 1',
        provider: 'openrouter',
        brand: 'OpenAI',
        modality: 'image',
        supportsPromptCaching: false,
      },
      {
        id: 'black-forest-labs/flux-1.1-pro',
        label: 'FLUX · 1.1 Pro',
        provider: 'openrouter',
        brand: 'FLUX',
        modality: 'image',
        supportsPromptCaching: false,
      },
    ],
  },
  {
    id: 'deepseek',
    displayName: 'DeepSeek',
    protocol: 'openai-compatible',
    baseUrl: 'https://api.deepseek.com/v1',
    requiresApiKey: true,
    capabilities: {
      supportsStreaming: true,
      supportsVision: false,
      supportsTools: true,
      supportsReasoning: true,
    },
    priority: 40,
    defaultModels: [
      {
        id: 'deepseek-reasoner',
        label: 'DeepSeek Reasoner',
        provider: 'deepseek',
        brand: 'DeepSeek',
        modality: 'chat',
        supportsPromptCaching: false,
      },
      {
        id: 'deepseek-chat',
        label: 'DeepSeek Chat',
        provider: 'deepseek',
        brand: 'DeepSeek',
        modality: 'chat',
        supportsPromptCaching: false,
      },
    ],
  },
  {
    id: 'xai',
    displayName: 'xAI (Grok)',
    protocol: 'openai-compatible',
    baseUrl: 'https://api.x.ai/v1',
    requiresApiKey: true,
    capabilities: {
      supportsStreaming: true,
      supportsVision: true,
      supportsTools: true,
      supportsReasoning: true,
    },
    priority: 45,
    defaultModels: [
      {
        id: 'grok-3',
        label: 'Grok 3',
        provider: 'xai',
        brand: 'xAI',
        modality: 'chat',
        supportsPromptCaching: false,
      },
      {
        id: 'grok-3-mini',
        label: 'Grok 3 Mini',
        provider: 'xai',
        brand: 'xAI',
        modality: 'chat',
        supportsPromptCaching: false,
      },
    ],
  },
  {
    id: 'mistral',
    displayName: 'Mistral AI',
    protocol: 'openai-compatible',
    baseUrl: 'https://api.mistral.ai/v1',
    requiresApiKey: true,
    capabilities: {
      supportsStreaming: true,
      supportsVision: false,
      supportsTools: true,
      supportsReasoning: false,
    },
    priority: 50,
    defaultModels: [
      {
        id: 'mistral-large-latest',
        label: 'Mistral Large',
        provider: 'mistral',
        brand: 'Mistral',
        modality: 'chat',
        supportsPromptCaching: false,
      },
      {
        id: 'codestral-latest',
        label: 'Codestral',
        provider: 'mistral',
        brand: 'Mistral',
        modality: 'chat',
        supportsPromptCaching: false,
      },
    ],
  },
  {
    id: 'perplexity',
    displayName: 'Perplexity',
    protocol: 'openai-compatible',
    baseUrl: 'https://api.perplexity.ai',
    requiresApiKey: true,
    capabilities: {
      supportsStreaming: true,
      supportsVision: false,
      supportsTools: false,
      supportsReasoning: true,
    },
    priority: 55,
    defaultModels: [
      {
        id: 'sonar-pro',
        label: 'Sonar Pro',
        provider: 'perplexity',
        brand: 'Perplexity',
        modality: 'chat',
        supportsPromptCaching: false,
      },
      {
        id: 'sonar',
        label: 'Sonar',
        provider: 'perplexity',
        brand: 'Perplexity',
        modality: 'chat',
        supportsPromptCaching: false,
      },
    ],
  },
  {
    id: 'ollama',
    displayName: 'Ollama',
    protocol: 'ollama',
    baseUrl: 'http://127.0.0.1:11434',
    requiresApiKey: false,
    capabilities: {
      supportsStreaming: true,
      supportsVision: false,
      supportsTools: false,
      supportsReasoning: true,
    },
    priority: 80,
    defaultModels: [
      {
        id: 'qwen2.5-coder:7b',
        label: 'Qwen 2.5 Coder 7B',
        provider: 'ollama',
        brand: 'Ollama',
        modality: 'chat',
        supportsPromptCaching: false,
      },
      {
        id: 'llama3.2:latest',
        label: 'Llama 3.2',
        provider: 'ollama',
        brand: 'Ollama',
        modality: 'chat',
        supportsPromptCaching: false,
      },
      {
        id: 'deepseek-r1:8b',
        label: 'DeepSeek R1 8B',
        provider: 'ollama',
        brand: 'DeepSeek',
        modality: 'chat',
        supportsPromptCaching: false,
      },
    ],
  },
  {
    id: 'lmstudio',
    displayName: 'LM Studio',
    protocol: 'openai-compatible',
    baseUrl: 'http://127.0.0.1:1234/v1',
    requiresApiKey: false,
    capabilities: {
      supportsStreaming: true,
      supportsVision: false,
      supportsTools: false,
      supportsReasoning: true,
    },
    priority: 85,
    defaultModels: [
      {
        id: 'local-model',
        label: 'Local Model',
        provider: 'lmstudio',
        brand: 'LM Studio',
        modality: 'chat',
        supportsPromptCaching: false,
      },
    ],
  },
];

export function createAdapterFromDefinition(
  def: ProviderAdapterDefinition,
): AIProviderAdapter {
  switch (def.protocol) {
    case 'google-gemini':
      return createGeminiAdapter(def);
    case 'anthropic':
      return createAnthropicAdapter(def);
    case 'ollama':
      return createOllamaAdapter(def);
    case 'openai-compatible':
    default: {
      if (def.id === 'openai') {
        return createOpenAICompatibleAdapter({
          ...def,
          async generateImage(request, _apiKey, fetchImpl, headers) {
            const res = await fetchWithTimeout(
              `${def.baseUrl}/images/generations`,
              {
                method: 'POST',
                headers,
                body: JSON.stringify({
                  model: request.modelId,
                  prompt: request.prompt,
                  n: 1,
                  size: request.size,
                }),
              },
              PROVIDER_TIMEOUTS_MS.inference,
              fetchImpl,
            );
            if (!res.ok) {
              throw new ProviderHttpError('openai', res.status, def.displayName);
            }
            const json = (await res.json()) as {
              data?: Array<{
                url?: string;
                b64_json?: string;
                revised_prompt?: string;
              }>;
            };
            const first = json.data?.[0];
            if (!first?.url && !first?.b64_json) {
              throw new Error('OpenAI no devolvió datos de imagen.');
            }
            return {
              provider: 'openai',
              modelId: request.modelId,
              prompt: request.prompt,
              revisedPrompt: first.revised_prompt ?? null,
              imageUrl: first.url ?? null,
              dataUrl: first.b64_json
                ? `data:image/png;base64,${first.b64_json}`
                : null,
              mimeType: 'image/png',
              estimatedCostUsd: request.modelId === 'dall-e-3' ? 0.04 : 0.03,
            };
          },
        });
      }

      if (def.id === 'openrouter') {
        return createOpenAICompatibleAdapter({
          ...def,
          async generateImage(request, _apiKey, fetchImpl, headers) {
            const res = await fetchWithTimeout(
              `${def.baseUrl}/chat/completions`,
              {
                method: 'POST',
                headers,
                body: JSON.stringify({
                  model: request.modelId,
                  modalities: ['image', 'text'],
                  messages: [{ role: 'user', content: request.prompt }],
                }),
              },
              PROVIDER_TIMEOUTS_MS.inference,
              fetchImpl,
            );
            if (!res.ok) {
              throw new ProviderHttpError(
                'openrouter',
                res.status,
                def.displayName,
              );
            }
            const json = (await res.json()) as {
              choices?: Array<{
                message?: {
                  content?: string | null;
                  images?: Array<{ image_url?: { url?: string } }>;
                };
              }>;
              data?: Array<{
                url?: string;
                b64_json?: string;
                revised_prompt?: string;
              }>;
            };
            const msg = json.choices?.[0]?.message;
            const rawImg =
              msg?.images?.[0]?.image_url?.url ??
              json.data?.[0]?.url ??
              (json.data?.[0]?.b64_json
                ? `data:image/png;base64,${json.data[0].b64_json}`
                : null);

            if (!rawImg) {
              throw new Error('OpenRouter no devolvió una imagen en la respuesta.');
            }
            const isDataUrl = rawImg.startsWith('data:');
            return {
              provider: 'openrouter',
              modelId: request.modelId,
              prompt: request.prompt,
              revisedPrompt:
                typeof msg?.content === 'string' && msg.content.trim().length > 0
                  ? msg.content.trim()
                  : (json.data?.[0]?.revised_prompt ?? null),
              imageUrl: isDataUrl ? null : rawImg,
              dataUrl: isDataUrl ? rawImg : null,
              mimeType: isDataUrl
                ? rawImg.slice(5, rawImg.indexOf(';')) || 'image/png'
                : 'image/png',
              estimatedCostUsd: 0.035,
            };
          },
        });
      }

      return createOpenAICompatibleAdapter(def);
    }
  }
}

export function createBuiltinAdapters(): AIProviderAdapter[] {
  return BUILTIN_PROVIDER_DEFINITIONS.map(createAdapterFromDefinition);
}
