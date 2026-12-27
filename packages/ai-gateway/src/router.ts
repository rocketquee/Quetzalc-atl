import type {
  AIProtocol,
  AIProvider,
  ProviderCapabilities,
} from '@quetzalcoatl/contracts';
import {
  createAdapterFromDefinition,
  createBuiltinAdapters,
} from './registry.js';
import type {
  AIProviderAdapter,
  ModelDescriptor,
  NormalizedChatRequest,
  NormalizedImageRequest,
  NormalizedImageResult,
  ProviderAdapterDefinition,
  StreamChunk,
} from './types.js';

export interface KeyResolutionInput {
  provider: AIProvider;
  localPassThroughKey?: string;
  personalVaultKey?: string;
  workspaceVaultKey?: string;
}

export type KeySource = 'local_keychain' | 'personal_vault' | 'workspace_vault';

export function resolveEffectiveApiKey(input: KeyResolutionInput): {
  apiKey: string;
  source: KeySource;
} | null {
  if (input.localPassThroughKey && input.localPassThroughKey.trim().length > 0) {
    return {
      apiKey: input.localPassThroughKey.trim(),
      source: 'local_keychain',
    };
  }
  if (input.personalVaultKey && input.personalVaultKey.trim().length > 0) {
    return {
      apiKey: input.personalVaultKey.trim(),
      source: 'personal_vault',
    };
  }
  if (input.workspaceVaultKey && input.workspaceVaultKey.trim().length > 0) {
    return {
      apiKey: input.workspaceVaultKey.trim(),
      source: 'workspace_vault',
    };
  }
  return null;
}

export function buildContextSystemPrompt(
  contextVersionId: string,
  contextMarkdown: string,
): string {
  return [
    `Eres un asistente operando dentro de Quetzalcoatl AI Control Plane.`,
    `Debes obedecer estrictamente el contexto maestro versionado (context_version_id: ${contextVersionId}).`,
    `Nunca propongas cambios directos a main ni expongas API keys o secretos.`,
    `--- INICIO CONTEXT.md (${contextVersionId}) ---`,
    contextMarkdown,
    `--- FIN CONTEXT.md ---`,
  ].join('\n');
}

export class MultiAIRouter {
  private readonly adapters: Map<AIProvider, AIProviderAdapter>;

  constructor(customAdapters?: AIProviderAdapter[]) {
    const defaults: AIProviderAdapter[] =
      customAdapters ?? createBuiltinAdapters();
    this.adapters = new Map(defaults.map((adapter) => [adapter.id, adapter]));
  }

  hasAdapter(provider: AIProvider): boolean {
    return this.adapters.has(provider);
  }

  getAdapter(provider: AIProvider): AIProviderAdapter {
    const adapter = this.adapters.get(provider);
    if (!adapter) {
      throw new Error(`Proveedor de IA no soportado: ${provider}`);
    }
    return adapter;
  }

  resolveAdapter(
    provider: AIProvider,
    customDef?: ProviderAdapterDefinition,
  ): AIProviderAdapter {
    if (customDef) {
      return createAdapterFromDefinition(customDef);
    }
    return this.getAdapter(provider);
  }

  listSupportedProviders(): Array<{
    id: AIProvider;
    displayName: string;
    protocol: AIProtocol;
    baseUrl: string;
    requiresApiKey: boolean;
    capabilities: ProviderCapabilities;
    priority: number;
    defaultModels: ModelDescriptor[];
    imageModels: ModelDescriptor[];
    supportsImages: boolean;
  }> {
    return [...this.adapters.values()]
      .sort((a, b) => a.priority - b.priority)
      .map((a) => ({
        id: a.id,
        displayName: a.displayName,
        protocol: a.protocol,
        baseUrl: a.baseUrl,
        requiresApiKey: a.requiresApiKey,
        capabilities: a.capabilities,
        priority: a.priority,
        defaultModels: a.defaultModels,
        imageModels: a.imageModels ?? [],
        supportsImages: typeof a.generateImage === 'function',
      }));
  }

  async generateImage(params: {
    request: NormalizedImageRequest;
    allowedProviders: readonly AIProvider[];
    keys: KeyResolutionInput;
    fetchImpl?: typeof fetch;
  }): Promise<NormalizedImageResult & { source: KeySource }> {
    if (!params.allowedProviders.includes(params.request.provider)) {
      throw new Error(
        `El proveedor ${params.request.provider} no está permitido por la política del workspace.`,
      );
    }

    const resolved = resolveEffectiveApiKey(params.keys);
    if (!resolved) {
      throw new Error(
        `No hay una API key disponible para ${params.request.provider}. Configúrala en API Keys (BYOK) o en OS Keychain.`,
      );
    }

    const adapter = this.getAdapter(params.request.provider);
    if (!adapter.generateImage) {
      throw new Error(
        `El proveedor ${adapter.displayName} no soporta generación de imágenes nativa.`,
      );
    }

    const result = await adapter.generateImage(
      params.request,
      resolved.apiKey,
      params.fetchImpl,
    );
    return { ...result, source: resolved.source };
  }

  async *routeStream(params: {
    request: NormalizedChatRequest;
    allowedProviders: readonly AIProvider[];
    keys: KeyResolutionInput;
    customAdapter?: AIProviderAdapter;
    contextMarkdown?: string;
    fetchImpl?: typeof fetch;
    signal?: AbortSignal;
  }): AsyncIterable<StreamChunk> {
    const adapter = params.customAdapter ?? this.getAdapter(params.request.provider);

    if (
      !params.customAdapter &&
      !params.allowedProviders.includes(params.request.provider)
    ) {
      throw new Error(
        `El proveedor ${params.request.provider} no está permitido por la política del workspace.`,
      );
    }

    const resolved = resolveEffectiveApiKey(params.keys);
    if (!resolved && adapter.requiresApiKey) {
      throw new Error(
        `No hay una API key disponible para ${params.request.provider}. Configúrala en API Keys (BYOK) o en modo solo local OS Keychain.`,
      );
    }

    const systemPrompt =
      params.contextMarkdown && params.request.contextVersionId
        ? buildContextSystemPrompt(
            params.request.contextVersionId,
            params.contextMarkdown,
          )
        : params.request.systemPrompt;

    yield* adapter.streamCompletion(
      {
        ...params.request,
        systemPrompt,
      },
      resolved?.apiKey ?? '',
      params.fetchImpl,
      params.signal,
    );
  }
}
