import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  KeyRound,
  Loader2,
  Lock,
  PlugZap,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Star,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import type {
  AIProtocol,
  AIProvider,
  ByokScope,
  ByokStorageMode,
  CustomProviderRecord,
  MaskedProviderKey,
  WorkspaceModelsResponse,
  WorkspaceRole,
} from '@quetzalcoatl/contracts';
import {
  api,
  formatApiError,
  getDisplayApiTarget,
  isRemoteHost,
  type HealthResponse,
} from '../lib/api.ts';
import { keychainDelete, keychainGet, keychainSet } from '../lib/keychain.ts';
import {
  EXTENDED_PROVIDERS_CATALOG,
  probeExternalProvider,
  type ExtendedProviderItem,
  type ProviderCategory,
  type ProviderProbeResult,
  type ProviderWorkspacePrefs,
  type SyncedProviderCacheEntry,
} from '../lib/providers-catalog.ts';
import { BrandIcon, resolveBrandId } from '../components/brand/BrandIcon.tsx';
import { ProviderMark } from '../components/brand/BrandMarks.tsx';

interface Props {
  workspaceId: string;
  token: string;
  role: WorkspaceRole;
  keys: MaskedProviderKey[];
  modelCatalog: WorkspaceModelsResponse | null;
  health: HealthResponse | null;
  providerPrefs: ProviderWorkspacePrefs;
  customProviders: CustomProviderRecord[];
  onToggleProvider: (id: string) => void;
  onToggleFavorite: (id: string) => void;
  onUpdateDefaultModel: (id: string, model: string) => void;
  onAddCustomProvider: (config: CustomProviderRecord) => void;
  onUpdateCustomProvider: (config: CustomProviderRecord) => void;
  onDeleteCustomProvider: (providerId: string) => Promise<void>;
  onKeysChange: (keys: MaskedProviderKey[]) => void;
  onModelsRefresh: () => Promise<void>;
  syncedModelsCache?: Record<string, SyncedProviderCacheEntry>;
  onSyncedProviderCacheUpdate?: (
    providerId: string,
    entry: SyncedProviderCacheEntry,
  ) => void;
}

const CATEGORY_TABS: Array<{
  id: 'all' | ProviderCategory | 'custom';
  label: string;
}> = [
  { id: 'all', label: 'Todos' },
  { id: 'cloud_llm', label: 'LLMs Cloud' },
  { id: 'local_llm', label: 'Modelos Locales' },
  { id: 'infra', label: 'Infraestructura & DevTools' },
  { id: 'custom', label: 'Personalizados' },
];

const CATEGORY_BADGE: Record<ProviderCategory, string> = {
  cloud_llm: 'LLM Cloud',
  local_llm: 'Local',
  infra: 'Infra',
};

const PROTOCOL_OPTIONS: Array<{ id: AIProtocol; label: string }> = [
  { id: 'openai-compatible', label: 'OpenAI-Compatible' },
  { id: 'google-gemini', label: 'Google Gemini' },
  { id: 'anthropic', label: 'Anthropic Claude' },
  { id: 'ollama', label: 'Ollama (local)' },
];

interface HeaderPair {
  key: string;
  value: string;
}

export function ByokModule({
  workspaceId,
  token,
  role,
  keys,
  modelCatalog,
  health,
  providerPrefs,
  customProviders,
  onToggleProvider,
  onToggleFavorite,
  onUpdateDefaultModel,
  onAddCustomProvider,
  onUpdateCustomProvider,
  onDeleteCustomProvider,
  onKeysChange,
  onModelsRefresh,
  syncedModelsCache = {},
  onSyncedProviderCacheUpdate,
}: Props) {
  const canManageWorkspace = role === 'owner' || role === 'admin';

  const [categoryFilter, setCategoryFilter] = useState<
    'all' | ProviderCategory | 'custom'
  >('all');
  const [search, setSearch] = useState('');
  const [testingId, setTestingId] = useState<string | null>(null);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [syncedModels, setSyncedModels] = useState<Record<string, string[]>>(() => {
    const init: Record<string, string[]> = {};
    for (const [provId, entry] of Object.entries(syncedModelsCache)) {
      if (entry.models.length > 0) {
        init[provId] = entry.models.map((m) => m.id);
      }
    }
    return init;
  });
  const [syncedMeta, setSyncedMeta] = useState<
    Record<
      string,
      {
        count: number;
        totalCount: number;
        filteredOutCount: number;
        latencyMs: number;
        recommendedModelId?: string | null;
      }
    >
  >(() => {
    const init: Record<
      string,
      {
        count: number;
        totalCount: number;
        filteredOutCount: number;
        latencyMs: number;
        recommendedModelId?: string | null;
      }
    > = {};
    for (const [provId, entry] of Object.entries(syncedModelsCache)) {
      init[provId] = {
        count: entry.models.length,
        totalCount: entry.totalCount,
        filteredOutCount: entry.filteredOutCount,
        latencyMs: entry.latencyMs,
        recommendedModelId: entry.recommendedModelId,
      };
    }
    return init;
  });
  const [refreshingAll, setRefreshingAll] = useState(false);
  const [refreshAllSummary, setRefreshAllSummary] = useState<string | null>(null);
  const [dedupingKeys, setDedupingKeys] = useState(false);
  const [dedupeNotice, setDedupeNotice] = useState<string | null>(null);
  const autoSyncedWorkspaceRef = useRef<string | null>(null);
  const [syncNotice, setSyncNotice] = useState<Record<string, string>>({});
  const [syncError, setSyncError] = useState<Record<string, string>>({});
  const [showAllModels, setShowAllModels] = useState<Record<string, boolean>>({});
  const [manualModelEdit, setManualModelEdit] = useState<Record<string, boolean>>(
    {},
  );
  const [probeResults, setProbeResults] = useState<
    Record<string, ProviderProbeResult>
  >({});
  const [localHintMap, setLocalHintMap] = useState<Record<string, string>>({});
  const [globalError, setGlobalError] = useState<string | null>(null);

  // Configure / edit secret modal
  const [configTarget, setConfigTarget] = useState<{
    id: string;
    name: string;
    backendByokId?: AIProvider;
    isCustom?: boolean;
  } | null>(null);
  const [scope, setScope] = useState<ByokScope>('personal');
  const [storageMode, setStorageMode] =
    useState<ByokStorageMode>('server_vault');
  const [secretLabel, setSecretLabel] = useState('');
  const [secretValue, setSecretValue] = useState('');
  const [savingSecret, setSavingSecret] = useState(false);

  // Custom provider modal
  const [showCustomModal, setShowCustomModal] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customProtocol, setCustomProtocol] =
    useState<AIProtocol>('openai-compatible');
  const [customBaseUrl, setCustomBaseUrl] = useState('');
  const [customDefaultModel, setCustomDefaultModel] = useState('');
  const [customScope, setCustomScope] = useState<ByokScope>('personal');
  const [customSecret, setCustomSecret] = useState('');
  const [customHeaders, setCustomHeaders] = useState<HeaderPair[]>([]);
  const [creatingCustom, setCreatingCustom] = useState(false);
  const [customError, setCustomError] = useState<string | null>(null);

  const visibleBuiltIn = useMemo(() => {
    if (categoryFilter === 'custom') return [];
    const needle = search.trim().toLowerCase();
    return EXTENDED_PROVIDERS_CATALOG.filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) {
        return false;
      }
      if (!needle) return true;
      return (
        item.name.toLowerCase().includes(needle) ||
        item.description.toLowerCase().includes(needle)
      );
    });
  }, [categoryFilter, search]);

  const visibleCustom = useMemo(() => {
    if (categoryFilter !== 'all' && categoryFilter !== 'custom') return [];
    const needle = search.trim().toLowerCase();
    return customProviders.filter((c) => {
      if (!needle) return true;
      return (
        c.name.toLowerCase().includes(needle) ||
        c.baseUrl.toLowerCase().includes(needle) ||
        c.defaultModel.toLowerCase().includes(needle)
      );
    });
  }, [categoryFilter, search, customProviders]);

  function openKeyConfig(target: {
    id: string;
    name: string;
    backendByokId?: AIProvider;
    isCustom?: boolean;
  }) {
    setConfigTarget(target);
    setGlobalError(null);
    setSecretLabel(`${target.name} Principal`);
    setSecretValue('');
    setStorageMode(target.backendByokId ? 'server_vault' : 'local_keychain');
    setScope('personal');
  }

  async function handleSaveSecret(e: React.FormEvent) {
    e.preventDefault();
    if (!configTarget) return;
    const clean = secretValue.trim();
    const minLen =
      configTarget.backendByokId || configTarget.isCustom ? 8 : 6;
    if (clean.length < minLen) {
      setGlobalError(
        `Ingresa una API key válida (mínimo ${minLen} caracteres).`,
      );
      return;
    }

    const target = configTarget;
    const currentStorageMode = storageMode;
    const isNewKeyForProvider = !keys.some(
      (k) =>
        k.provider === (target.backendByokId ?? target.id) &&
        k.status === 'active',
    );

    setSavingSecret(true);
    setGlobalError(null);
    let savedProviderForSync: AIProvider | null = null;
    try {
      if (target.isCustom) {
        const res = await api.updateCustomProvider(
          workspaceId,
          target.id,
          token,
          { apiKey: clean },
        );
        onUpdateCustomProvider(res.provider);
        savedProviderForSync = res.provider.providerId;
      } else if (target.backendByokId) {
        if (currentStorageMode === 'local_keychain') {
          await keychainSet(`byok:${target.backendByokId}`, clean);
          const { key } = await api.createKey(workspaceId, token, {
            provider: target.backendByokId,
            scope: 'personal',
            storageMode: 'local_keychain',
            label: secretLabel.trim() || target.name,
            last4Hint: clean.slice(-4),
          });
          onKeysChange([...keys.filter((item) => item.id !== key.id), key]);
        } else {
          const { key } = await api.createKey(workspaceId, token, {
            provider: target.backendByokId,
            scope,
            storageMode: 'server_vault',
            label: secretLabel.trim() || target.name,
            apiKey: clean,
          });
          onKeysChange([...keys.filter((item) => item.id !== key.id), key]);
        }
        savedProviderForSync = target.backendByokId;
      } else {
        await keychainSet(`byok:ext:${target.id}`, clean);
        setLocalHintMap((prev) => ({
          ...prev,
          [target.id]: `...${clean.slice(-4)}`,
        }));
      }
      setConfigTarget(null);
      setSecretValue('');
    } catch (err) {
      setGlobalError(formatApiError(err, 'No se pudo guardar la llave.'));
      return;
    } finally {
      setSavingSecret(false);
    }

    if (!target.isCustom && !providerPrefs.enabled[target.id]) {
      onToggleProvider(target.id);
    }

    if (savedProviderForSync) {
      void onModelsRefresh().catch(() => {});
      void handleSyncModels(target.id, savedProviderForSync, {
        autoSelectBest: isNewKeyForProvider,
        freshLocalKey:
          currentStorageMode === 'local_keychain' ? clean : undefined,
      });
    }
  }

  async function handleDeleteVaultKey(k: MaskedProviderKey) {
    try {
      await api.deleteKey(workspaceId, k.id, token);
      if (k.storageMode === 'local_keychain') {
        await keychainDelete(`byok:${k.provider}`);
      }
      onKeysChange(keys.filter((item) => item.id !== k.id));
      await onModelsRefresh();
    } catch (err) {
      setGlobalError(formatApiError(err, 'No se pudo eliminar la llave.'));
    }
  }

  async function handleDeduplicateKeys() {
    setDedupingKeys(true);
    setGlobalError(null);
    setDedupeNotice(null);
    try {
      const res = await api.deduplicateKeys(workspaceId, token);
      onKeysChange(res.keys);
      setDedupeNotice(
        res.removedCount > 0
          ? `Se eliminaron ${res.removedCount} llave(s) duplicada(s).`
          : 'La bóveda ya está limpia (sin llaves duplicadas).',
      );
      void onModelsRefresh().catch(() => {});
    } catch (err) {
      setGlobalError(
        formatApiError(err, 'No se pudieron limpiar los duplicados.'),
      );
    } finally {
      setDedupingKeys(false);
    }
  }

  function mapValidationToProbe(v: {
    valid: boolean;
    checkedAt: string;
    latencyMs?: number;
    statusLabel?: string;
    statusCode?: number;
    errorCode?: string;
    reason?: string;
    levels?: { authNetwork: string; inference: string };
  }): ProviderProbeResult {
    const levelNote = v.levels
      ? ` [Nivel 1: ${v.levels.authNetwork.toUpperCase()} · Nivel 2: ${v.levels.inference.toUpperCase()}]`
      : '';
    return {
      status: v.valid
        ? 'connected'
        : v.statusCode === 401 ||
            v.statusCode === 403 ||
            v.errorCode === 'AUTH_401' ||
            v.errorCode === 'FORBIDDEN_403'
          ? 'auth_error'
          : 'offline',
      latencyMs: v.latencyMs,
      label: v.valid
        ? `Conectado${v.latencyMs !== undefined ? ` · ${v.latencyMs} ms` : ''}`
        : (v.statusLabel ?? 'Error de conexión'),
      detail: `${v.reason ?? 'Verificación completada.'}${levelNote}`,
      checkedAt: v.checkedAt,
    };
  }

  async function handleTestBuiltIn(item: ExtendedProviderItem): Promise<boolean> {
    setTestingId(item.id);
    setGlobalError(null);
    const checkedAt = new Date().toISOString();

    try {
      if (
        item.id === 'render' ||
        item.id === 'aiven' ||
        item.id === 'github' ||
        item.id === 'supabase' ||
        item.id === 'vercel' ||
        item.id === 'cohere'
      ) {
        const extSecret =
          item.id === 'github' ||
          item.id === 'supabase' ||
          item.id === 'vercel' ||
          item.id === 'cohere'
            ? await keychainGet(`byok:ext:${item.id}`)
            : null;
        const res = await api.testInfraService(
          workspaceId,
          token,
          item.id,
          extSecret,
        );
        const isAuth =
          res.statusCode === 401 ||
          res.statusCode === 403 ||
          res.errorCode === 'AUTH_401' ||
          res.errorCode === 'FORBIDDEN_403';
        const isMissingKey = res.errorCode === 'MISSING_CREDENTIAL';
        setProbeResults((prev) => ({
          ...prev,
          [item.id]: {
            status: res.ok
              ? 'connected'
              : isMissingKey
                ? 'no_key'
                : isAuth
                  ? 'auth_error'
                  : 'offline',
            latencyMs: res.latencyMs,
            label: res.label,
            detail: res.ok
              ? res.detail
              : `[${res.statusCode > 0 ? `HTTP ${res.statusCode}` : (res.errorCode ?? 'ERROR')}] ${res.url} — ${res.detail}`,
            checkedAt: res.checkedAt,
          },
        }));
        return res.ok;
      }

      if (item.category === 'local_llm' && isRemoteHost(getDisplayApiTarget())) {
        const result = await probeExternalProvider({
          baseUrl: item.defaultBaseUrl,
          probePath: item.probePath,
          authType: 'none',
          requiresSecret: false,
        });
        setProbeResults((prev) => ({ ...prev, [item.id]: result }));
        return result.status === 'connected';
      }

      if (item.backendByokId) {
        const localSecret = await keychainGet(`byok:${item.backendByokId}`);
        const selectedModel =
          providerPrefs.defaultModel[item.id] ?? item.models[0];
        const res = await api.testProviderKey(
          workspaceId,
          token,
          {
            provider: item.backendByokId,
            modelId: selectedModel,
          },
          localSecret,
        );
        if (
          res.validation.valid &&
          res.validation.testedModelId &&
          res.validation.fallbackApplied
        ) {
          onUpdateDefaultModel(item.id, res.validation.testedModelId);
          setSyncNotice((prev) => ({
            ...prev,
            [item.id]: `Modelo actualizado automáticamente a ${res.validation.testedModelId}`,
          }));
        }
        setProbeResults((prev) => ({
          ...prev,
          [item.id]: mapValidationToProbe(res.validation),
        }));
        return res.validation.valid;
      }

      const extSecret = item.requiresSecret
        ? await keychainGet(`byok:ext:${item.id}`)
        : null;
      const result = await probeExternalProvider({
        baseUrl: item.defaultBaseUrl,
        probePath: item.probePath,
        authType:
          item.authStyle === 'x-api-key'
            ? 'x-api-key'
            : item.authStyle === 'none'
              ? 'none'
              : 'bearer',
        credential: extSecret,
        requiresSecret: item.requiresSecret,
      });
      setProbeResults((prev) => ({ ...prev, [item.id]: result }));
      return result.status === 'connected';
    } catch (err) {
      setProbeResults((prev) => ({
        ...prev,
        [item.id]: {
          status: 'offline',
          label: 'Error',
          detail: formatApiError(err, 'Error probando conexión.'),
          checkedAt,
        },
      }));
      return false;
    } finally {
      setTestingId(null);
    }
  }

  async function handleSyncModels(
    id: string,
    providerId: AIProvider,
    options?: {
      includeAll?: boolean;
      autoSelectBest?: boolean;
      freshLocalKey?: string;
    },
  ) {
    setSyncingId(id);
    setSyncError((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    const includeAll = options?.includeAll ?? Boolean(showAllModels[id]);
    try {
      const localSecret =
        options?.freshLocalKey ?? (await keychainGet(`byok:${providerId}`));
      const res = await api.syncProviderModels(
        workspaceId,
        token,
        { provider: providerId, includeAll },
        localSecret,
      );
      const ids = res.models.map((m) => m.id);
      const cacheEntry: SyncedProviderCacheEntry = {
        models: res.models,
        totalCount: res.totalCount ?? res.count,
        filteredOutCount: res.filteredOutCount ?? 0,
        recommendedModelId: res.recommendedModelId ?? ids[0] ?? null,
        latencyMs: res.latencyMs,
        syncedAt: res.syncedAt,
      };
      setSyncedModels((prev) => ({
        ...prev,
        [id]: ids,
      }));
      setSyncedMeta((prev) => ({
        ...prev,
        [id]: {
          count: res.count,
          totalCount: cacheEntry.totalCount,
          filteredOutCount: cacheEntry.filteredOutCount,
          latencyMs: res.latencyMs,
          recommendedModelId: cacheEntry.recommendedModelId,
        },
      }));
      onSyncedProviderCacheUpdate?.(providerId, cacheEntry);
      const hiddenNote =
        !includeAll && (res.filteredOutCount ?? 0) > 0
          ? ` · ${res.filteredOutCount} ocultos (no-chat)`
          : '';
      setSyncNotice((prev) => ({
        ...prev,
        [id]: `${res.count} modelos disponibles (${res.latencyMs} ms)${hiddenNote}`,
      }));
      const bestModel = res.recommendedModelId ?? ids[0];
      if (bestModel && options?.autoSelectBest) {
        onUpdateDefaultModel(id, bestModel);
      }
      void onModelsRefresh().catch(() => {});
      return res.count;
    } catch (err) {
      setSyncError((prev) => ({
        ...prev,
        [id]: formatApiError(err, 'No se pudieron sincronizar los modelos.'),
      }));
      return 0;
    } finally {
      setSyncingId(null);
    }
  }

  async function handleRefreshAll() {
    if (refreshingAll) return;
    setRefreshingAll(true);
    setGlobalError(null);
    setRefreshAllSummary(null);
    try {
      const configuredBuiltIn = EXTENDED_PROVIDERS_CATALOG.filter((item) => {
        if (!item.backendByokId) return false;
        const avail = modelCatalog?.providers.find(
          (x) => x.provider === item.backendByokId,
        );
        return avail !== undefined && avail.activeSource !== 'none';
      });
      const configuredCustom = customProviders.filter(
        (cfg) => Boolean(cfg.maskedPreview) || !cfg.requiresApiKey,
      );

      let syncedProvidersCount = 0;
      let totalModelsLoaded = 0;
      let failedChecksCount = 0;

      const syncTasks = [
        ...configuredBuiltIn.map(async (item) => {
          const count = await handleSyncModels(item.id, item.backendByokId!);
          if (count > 0) {
            syncedProvidersCount += 1;
            totalModelsLoaded += count;
          }
        }),
        ...configuredCustom.map(async (cfg) => {
          const count = await handleSyncModels(cfg.providerId, cfg.providerId);
          if (count > 0) {
            syncedProvidersCount += 1;
            totalModelsLoaded += count;
          }
        }),
      ];

      const infraTargets = EXTENDED_PROVIDERS_CATALOG.filter(
        (item) =>
          item.id === 'render' ||
          item.id === 'aiven' ||
          item.id === 'github',
      );
      const testTasks = [
        ...configuredBuiltIn.map(async (item) => {
          const ok = await handleTestBuiltIn(item);
          if (!ok) failedChecksCount += 1;
        }),
        ...configuredCustom.map(async (cfg) => {
          const ok = await handleTestCustom(cfg);
          if (!ok) failedChecksCount += 1;
        }),
        ...infraTargets.map(async (item) => {
          const ok = await handleTestBuiltIn(item);
          if (!ok) failedChecksCount += 1;
        }),
      ];

      await Promise.allSettled([...syncTasks, ...testTasks]);
      await onModelsRefresh().catch(() => {});

      const failNote =
        failedChecksCount > 0 ? ` · ${failedChecksCount} con error` : '';
      setRefreshAllSummary(
        `Actualizados: ${syncedProvidersCount} proveedor(es) · ${totalModelsLoaded} modelos cargados · Infraestructura verificada${failNote}`,
      );
    } finally {
      setRefreshingAll(false);
    }
  }

  // Hydrate persisted synced model lists when workspace changes
  useEffect(() => {
    const nextModels: Record<string, string[]> = {};
    const nextMeta: typeof syncedMeta = {};
    for (const [provId, entry] of Object.entries(syncedModelsCache)) {
      if (entry.models.length > 0) {
        nextModels[provId] = entry.models.map((m) => m.id);
        nextMeta[provId] = {
          count: entry.models.length,
          totalCount: entry.totalCount,
          filteredOutCount: entry.filteredOutCount,
          latencyMs: entry.latencyMs,
          recommendedModelId: entry.recommendedModelId,
        };
      }
    }
    if (Object.keys(nextModels).length > 0) {
      setSyncedModels((prev) => ({ ...nextModels, ...prev }));
      setSyncedMeta((prev) => ({ ...nextMeta, ...prev }));
    }
  }, [workspaceId, syncedModelsCache]);

  // Background auto-sync once per workspace open for all configured providers
  useEffect(() => {
    if (!workspaceId || !modelCatalog) return;
    if (autoSyncedWorkspaceRef.current === workspaceId) return;
    const configuredBuiltIn = EXTENDED_PROVIDERS_CATALOG.filter((item) => {
      if (!item.backendByokId) return false;
      const avail = modelCatalog.providers.find(
        (x) => x.provider === item.backendByokId,
      );
      return avail !== undefined && avail.activeSource !== 'none';
    });
    const configuredCustom = customProviders.filter(
      (cfg) => Boolean(cfg.maskedPreview) || !cfg.requiresApiKey,
    );
    if (configuredBuiltIn.length === 0 && configuredCustom.length === 0) return;

    autoSyncedWorkspaceRef.current = workspaceId;
    void Promise.allSettled([
      ...configuredBuiltIn.map((item) =>
        handleSyncModels(item.id, item.backendByokId!),
      ),
      ...configuredCustom.map((cfg) =>
        handleSyncModels(cfg.providerId, cfg.providerId),
      ),
    ]);
  }, [workspaceId, modelCatalog, customProviders]);

  async function handleTestCustom(cfg: CustomProviderRecord): Promise<boolean> {
    setTestingId(cfg.providerId);
    setGlobalError(null);
    const checkedAt = new Date().toISOString();
    try {
      const selectedModel =
        providerPrefs.defaultModel[cfg.providerId] ?? cfg.defaultModel;
      const res = await api.testProviderKey(workspaceId, token, {
        provider: cfg.providerId,
        modelId: selectedModel,
      });
      if (
        res.validation.valid &&
        res.validation.testedModelId &&
        res.validation.fallbackApplied
      ) {
        onUpdateDefaultModel(cfg.providerId, res.validation.testedModelId);
        setSyncNotice((prev) => ({
          ...prev,
          [cfg.providerId]: `Modelo actualizado automáticamente a ${res.validation.testedModelId}`,
        }));
      }
      setProbeResults((prev) => ({
        ...prev,
        [cfg.providerId]: mapValidationToProbe(res.validation),
      }));
      return res.validation.valid;
    } catch (err) {
      setProbeResults((prev) => ({
        ...prev,
        [cfg.providerId]: {
          status: 'offline',
          label: 'Error',
          detail: formatApiError(err, 'Error probando proveedor.'),
          checkedAt,
        },
      }));
      return false;
    } finally {
      setTestingId(null);
    }
  }

  async function handleCreateCustom(e: React.FormEvent) {
    e.preventDefault();
    setCustomError(null);
    if (!customName.trim() || !customBaseUrl.trim() || !customDefaultModel.trim()) {
      setCustomError('Completa nombre, Base URL y modelo por defecto.');
      return;
    }

    const extraHeaders: Record<string, string> = {};
    for (const pair of customHeaders) {
      const k = pair.key.trim();
      const v = pair.value.trim();
      if (k) extraHeaders[k] = v;
    }

    setCreatingCustom(true);
    try {
      const res = await api.createCustomProvider(workspaceId, token, {
        name: customName.trim(),
        protocol: customProtocol,
        baseUrl: customBaseUrl.trim(),
        defaultModel: customDefaultModel.trim(),
        scope: canManageWorkspace ? customScope : 'personal',
        apiKey: customSecret.trim() || undefined,
        extraHeaders,
      });
      onAddCustomProvider(res.provider);
      setCustomName('');
      setCustomProtocol('openai-compatible');
      setCustomBaseUrl('');
      setCustomDefaultModel('');
      setCustomScope('personal');
      setCustomSecret('');
      setCustomHeaders([]);
      setShowCustomModal(false);
      void onModelsRefresh().catch(() => {});
      void handleSyncModels(res.provider.providerId, res.provider.providerId, {
        autoSelectBest: false,
      });
    } catch (err) {
      setCustomError(
        formatApiError(err, 'No se pudo registrar el proveedor personalizado.'),
      );
    } finally {
      setCreatingCustom(false);
    }
  }

  function renderStatusBadge(
    enabled: boolean,
    hasSecret: boolean,
    requiresSecret: boolean,
    probe?: ProviderProbeResult,
  ) {
    if (!enabled) {
      return {
        label: 'Desactivado',
        classes: 'border-[#E5E7EB] bg-[#F8FAFA] text-[#647980]',
      };
    }
    if (probe) {
      if (probe.status === 'connected') {
        return {
          label: probe.label,
          classes: 'border-[#B8DADA] bg-[#EFF7F6] text-[#0B4747]',
        };
      }
      if (probe.status === 'auth_error') {
        return {
          label: probe.label,
          classes: 'border-[#FECDD3] bg-[#FFF1F2] text-[#BE123C]',
        };
      }
      if (probe.status === 'no_key') {
        return {
          label: 'Sin llave',
          classes: 'border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]',
        };
      }
      return {
        label: probe.label,
        classes: 'border-[#FECDD3] bg-[#FFF1F2] text-[#BE123C]',
      };
    }
    if (requiresSecret && !hasSecret) {
      return {
        label: 'Sin llave',
        classes: 'border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]',
      };
    }
    if (hasSecret) {
      return {
        label: 'Llave lista',
        classes: 'border-[#B8DADA] bg-[#EFF7F6] text-[#0B4747]',
      };
    }
    return {
      label: 'Listo para probar',
      classes: 'border-[#A5F3FC] bg-[#ECFEFF] text-[#0E7490]',
    };
  }

  return (
    <div className="qtz-enter h-full overflow-y-auto px-6 py-6">
      <div className="mx-auto max-w-[1440px] space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-[24px] font-semibold tracking-tight text-[#0A1210]">
              Proveedores y API Keys (BYOK)
            </h1>
            <p className="mt-1 text-[13px] text-[#43565C]">
              Arquitectura unificada por protocolo (OpenAI-Compatible, Gemini, Anthropic y Ollama). Tus llaves se cifran con{' '}
              <code className="rounded bg-white/80 px-1.5 py-0.5 font-mono text-[11px] text-[#0B4747]">
                AES-256-GCM
              </code>{' '}
              o se quedan en el OS Keychain.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={refreshingAll}
              onClick={() => void handleRefreshAll()}
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-[#E5E7EB] bg-white/90 px-4 text-[13px] font-medium text-[#0A1210] transition-colors hover:border-[#0F5C5C] hover:text-[#0B4747] disabled:opacity-60"
            >
              {refreshingAll ? (
                <Loader2 className="h-4 w-4 animate-spin text-[#0F5C5C]" aria-hidden="true" />
              ) : (
                <RefreshCw className="h-4 w-4 text-[#0F5C5C]" aria-hidden="true" />
              )}
              {refreshingAll ? 'Actualizando...' : 'Actualizar todo'}
            </button>
            <button
              type="button"
              onClick={() => {
                setCustomError(null);
                setShowCustomModal(true);
              }}
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#0F5C5C] px-4 text-[13px] font-medium text-white shadow-[0_8px_20px_-8px_rgba(13,148,136,0.55)] transition-colors hover:bg-[#0B4747] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F5C5C]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Agregar proveedor personalizado
            </button>
          </div>
        </div>

        {refreshAllSummary && (
          <div className="flex items-center justify-between rounded-xl border border-[#B8DADA] bg-[#EFF7F6] px-4 py-2.5 text-[12.5px] font-medium text-[#0B4747]">
            <span>{refreshAllSummary}</span>
            <button
              type="button"
              onClick={() => setRefreshAllSummary(null)}
              className="rounded p-0.5 hover:bg-[#CCFBF1]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Precedence strip */}
        <div className="qtz-glass-card flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3 text-[12px] text-[#43565C]">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-[#0A1210]">Precedencia activa:</span>
            <code className="rounded-md bg-[#EFF7F6] px-2 py-0.5 font-mono text-[11px] text-[#0B4747]">
              local_keychain
            </code>
            <span>→</span>
            <code className="rounded-md bg-[#ECFEFF] px-2 py-0.5 font-mono text-[11px] text-[#0E7490]">
              personal_vault
            </code>
            <span>→</span>
            <code className="rounded-md bg-[#FFFBEB] px-2 py-0.5 font-mono text-[11px] text-[#92400E]">
              workspace_vault
            </code>
          </div>
          <span className="inline-flex items-center gap-1.5 font-medium text-[#92400E]">
            <ShieldAlert className="h-4 w-4 text-[#D97706]" aria-hidden="true" />
            Login ≠ API Keys (diagnóstico real en 2 niveles)
          </span>
        </div>

        {globalError && (
          <div className="flex items-center justify-between rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-4 py-2.5 text-[12.5px] text-[#BE123C]">
            <span>{globalError}</span>
            <button
              type="button"
              onClick={() => setGlobalError(null)}
              className="rounded p-0.5 hover:bg-[#FFE4E6]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Filters & Search */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {CATEGORY_TABS.map((tab) => {
              const active = categoryFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setCategoryFilter(tab.id)}
                  className={`rounded-xl border px-3 py-1.5 text-[12px] font-medium transition-colors ${
                    active
                      ? 'border-[#0F5C5C] bg-[#0F5C5C] text-white'
                      : 'border-[#E5E7EB] bg-white/80 text-[#43565C] hover:border-[#0F5C5C] hover:text-[#0A1210]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
          <div className="flex h-9 w-full items-center gap-2 rounded-xl border border-[#E5E7EB] bg-white/85 px-3 sm:w-64">
            <Search className="h-3.5 w-3.5 text-[#647980]" aria-hidden="true" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar proveedor o servicio..."
              className="w-full bg-transparent text-[13px] text-[#0A1210] placeholder-[#647980] focus:outline-none"
            />
          </div>
        </div>

        {/* Built-in & Custom Grid */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {visibleBuiltIn.map((item) => {
            const enabled = providerPrefs.enabled[item.id] ?? false;
            const pinned = providerPrefs.favorites.includes(item.id);
            const modelOptions = Array.from(
              new Set([
                ...(syncedModels[item.id] ?? []),
                ...item.models,
              ]),
            );
            const selectedModel =
              providerPrefs.defaultModel[item.id] ?? item.models[0] ?? '';
            const avail = item.backendByokId
              ? modelCatalog?.providers.find(
                  (x) => x.provider === item.backendByokId,
                )
              : undefined;
            const hasBackendSecret =
              avail !== undefined && avail.activeSource !== 'none';
            const hasLocalExt = Boolean(localHintMap[item.id]);
            const hasSecret =
              hasBackendSecret ||
              hasLocalExt ||
              (item.id === 'render' && health?.status === 'ok') ||
              (item.id === 'aiven' && health?.storeMode === 'postgres');
            const probe = probeResults[item.id];
            const status = renderStatusBadge(
              enabled,
              hasSecret,
              item.requiresSecret,
              probe,
            );
            const isTesting = testingId === item.id;
            const isSyncing = syncingId === item.id;

            return (
              <article
                key={item.id}
                className={`qtz-glass-card qtz-glass-card-interactive flex flex-col justify-between gap-4 rounded-2xl p-5 ${
                  enabled ? '' : 'opacity-80'
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-3">
                      <ProviderMark
                        provider={item.brandId}
                        className="h-10 w-10 shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <h2 className="truncate font-display text-[15px] font-semibold text-[#0A1210]">
                            {item.name}
                          </h2>
                          <span className="shrink-0 rounded-md bg-[#EBF1EF] px-1.5 py-0.5 text-[10px] font-medium text-[#43565C]">
                            {CATEGORY_BADGE[item.category]}
                          </span>
                        </div>
                        <div className="truncate font-mono text-[10.5px] text-[#647980]">
                          {item.defaultBaseUrl.replace(/^https?:\/\//, '')}
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onToggleFavorite(item.id)}
                        title={
                          pinned ? 'Quitar de Overview' : 'Fijar en Overview'
                        }
                        aria-label={
                          pinned ? 'Quitar de Overview' : 'Fijar en Overview'
                        }
                        className={`rounded-lg p-1.5 transition-colors ${
                          pinned
                            ? 'text-[#D97706] hover:bg-[#FFFBEB]'
                            : 'text-[#647980] hover:bg-[#EBF1EF]'
                        }`}
                      >
                        <Star
                          className="h-4 w-4"
                          fill={pinned ? '#F59E0B' : 'none'}
                          aria-hidden="true"
                        />
                      </button>

                      <button
                        type="button"
                        role="switch"
                        aria-checked={enabled}
                        aria-label={`Activar ${item.name}`}
                        onClick={() => onToggleProvider(item.id)}
                        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                          enabled ? 'bg-[#0F5C5C]' : 'bg-[#C2CECB]'
                        }`}
                      >
                        <span
                          className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform ${
                            enabled ? 'translate-x-4.5' : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </div>
                  </div>

                  <p className="text-[12.5px] leading-relaxed text-[#43565C]">
                    {item.description}
                  </p>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium tabular-nums ${status.classes}`}
                    >
                      {probe?.status === 'connected' ? (
                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      ) : probe?.status === 'auth_error' ? (
                        <XCircle className="h-3 w-3" aria-hidden="true" />
                      ) : null}
                      {status.label}
                    </span>
                    {avail && avail.activeSource !== 'none' && (
                      <code className="rounded bg-[#EBF1EF] px-1.5 py-0.5 font-mono text-[10px] text-[#43565C]">
                        {avail.activeSource}
                      </code>
                    )}
                    {localHintMap[item.id] && (
                      <code className="rounded bg-[#EBF1EF] px-1.5 py-0.5 font-mono text-[10px] text-[#43565C]">
                        {localHintMap[item.id]}
                      </code>
                    )}
                  </div>

                  {enabled && item.backendByokId && (() => {
                    const isAll = Boolean(showAllModels[item.id]);
                    const isManual = Boolean(manualModelEdit[item.id]);
                    const meta = syncedMeta[item.id];
                    const orderedOptions = selectedModel && !modelOptions.includes(selectedModel)
                      ? [selectedModel, ...modelOptions]
                      : modelOptions;
                    const recommendedId = meta?.recommendedModelId ?? modelOptions[0];
                    return (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <label className="text-[11px] font-medium text-[#43565C]">
                              Modelo activo
                            </label>
                            <span className="shrink-0 rounded-full bg-[#EFF7F6] px-1.5 py-0.5 text-[10px] font-medium text-[#0B4747] tabular-nums">
                              {modelOptions.length} modelos disponibles
                            </span>
                          </div>
                          <button
                            type="button"
                            disabled={isSyncing}
                            onClick={() =>
                              void handleSyncModels(item.id, item.backendByokId!)
                            }
                            className="inline-flex shrink-0 items-center gap-1 text-[10.5px] font-medium text-[#0F5C5C] hover:underline disabled:opacity-50"
                          >
                            {isSyncing ? (
                              <Loader2
                                className="h-3 w-3 animate-spin"
                                aria-hidden="true"
                              />
                            ) : (
                              <RefreshCw className="h-3 w-3" aria-hidden="true" />
                            )}
                            Sincronizar
                          </button>
                        </div>

                        {isManual ? (
                          <input
                            type="text"
                            value={selectedModel}
                            onChange={(e) =>
                              onUpdateDefaultModel(item.id, e.target.value)
                            }
                            placeholder="Escribe un ID de modelo manual"
                            className="w-full rounded-lg border border-[#E5E7EB] bg-white/90 px-2.5 py-1.5 font-mono text-[11px] text-[#0A1210] focus:border-[#0F5C5C] focus:outline-none"
                          />
                        ) : (
                          <select
                            value={selectedModel}
                            onChange={(e) =>
                              onUpdateDefaultModel(item.id, e.target.value)
                            }
                            className="w-full rounded-lg border border-[#E5E7EB] bg-white/90 px-2.5 py-1.5 font-mono text-[11px] text-[#0A1210] focus:border-[#0F5C5C] focus:outline-none"
                          >
                            {orderedOptions.map((m) => (
                              <option key={m} value={m}>
                                {m === recommendedId ? `${m} · Recomendado` : m}
                              </option>
                            ))}
                          </select>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-[#647980]">
                          <label className="inline-flex cursor-pointer items-center gap-1.5 select-none">
                            <input
                              type="checkbox"
                              checked={isAll}
                              onChange={(e) => {
                                const nextAll = e.target.checked;
                                setShowAllModels((prev) => ({
                                  ...prev,
                                  [item.id]: nextAll,
                                }));
                                if (hasSecret || !item.requiresSecret) {
                                  void handleSyncModels(
                                    item.id,
                                    item.backendByokId!,
                                    { includeAll: nextAll },
                                  );
                                }
                              }}
                              className="h-3 w-3 accent-[#0F5C5C]"
                            />
                            <span>
                              Ver todos
                              {!isAll && meta && meta.filteredOutCount > 0
                                ? ` (+${meta.filteredOutCount})`
                                : ''}
                            </span>
                          </label>
                          <button
                            type="button"
                            onClick={() =>
                              setManualModelEdit((prev) => ({
                                ...prev,
                                [item.id]: !isManual,
                              }))
                            }
                            className="font-medium text-[#43565C] hover:text-[#0F5C5C] hover:underline"
                          >
                            {isManual ? 'Usar selector' : 'ID manual'}
                          </button>
                        </div>

                        {syncNotice[item.id] && !syncError[item.id] && (
                          <div className="text-[10.5px] text-[#0B4747]">
                            {syncNotice[item.id]}
                          </div>
                        )}
                        {syncError[item.id] && (
                          <div className="text-[10.5px] text-[#BE123C]">
                            Llave guardada, pero falló la carga de modelos: {syncError[item.id]}
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {probe?.detail && (
                    <p
                      className={`break-words text-[11px] ${
                        probe.status === 'connected'
                          ? 'text-[#0B4747]'
                          : 'text-[#BE123C]'
                      }`}
                    >
                      {probe.detail}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2 border-t border-[#E5E7EB]/80 pt-3">
                  <button
                    type="button"
                    disabled={isTesting}
                    onClick={() => void handleTestBuiltIn(item)}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-white/90 px-3 py-1.5 text-[12px] font-medium text-[#0A1210] transition-colors hover:border-[#0F5C5C] hover:text-[#0B4747] disabled:opacity-50"
                  >
                    {isTesting ? (
                      <Loader2
                        className="h-3.5 w-3.5 animate-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <PlugZap className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    {isTesting ? 'Probando...' : 'Probar conexión'}
                  </button>
                  {(item.requiresSecret || item.id === 'github') && (
                    <button
                      type="button"
                      onClick={() =>
                        openKeyConfig({
                          id: item.id,
                          name: item.name,
                          backendByokId: item.backendByokId,
                        })
                      }
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0A1210] px-3 py-1.5 text-[12px] font-medium text-white transition-colors hover:bg-[#0F5C5C]"
                    >
                      <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                      {hasSecret ? 'Editar' : 'Configurar'}
                    </button>
                  )}
                </div>
              </article>
            );
          })}

          {visibleCustom.map((cfg) => {
            const probe = probeResults[cfg.providerId];
            const modelOptions = Array.from(
              new Set([
                ...(syncedModels[cfg.providerId] ?? []),
                cfg.defaultModel,
                ...cfg.cachedModels.map((m) => m.id),
              ]),
            );
            const selectedModel =
              providerPrefs.defaultModel[cfg.providerId] ?? cfg.defaultModel;
            const status = renderStatusBadge(
              true,
              Boolean(cfg.maskedPreview),
              cfg.requiresApiKey,
              probe,
            );
            const isTesting = testingId === cfg.providerId;
            const isSyncing = syncingId === cfg.providerId;

            return (
              <article
                key={cfg.id}
                className="qtz-glass-card qtz-glass-card-interactive flex flex-col justify-between gap-4 rounded-2xl p-5"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-3">
                      <ProviderMark
                        provider="custom"
                        className="h-10 w-10 shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <h2 className="truncate font-display text-[15px] font-semibold text-[#0A1210]">
                            {cfg.name}
                          </h2>
                          <span className="rounded-md bg-[#FFFBEB] px-1.5 py-0.5 text-[10px] font-medium text-[#92400E]">
                            {cfg.protocol}
                          </span>
                        </div>
                        <div className="truncate font-mono text-[10.5px] text-[#647980]">
                          {cfg.baseUrl}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void onDeleteCustomProvider(cfg.providerId)}
                      title="Eliminar proveedor personalizado (conserva historiales de chat)"
                      className="rounded-lg p-1.5 text-[#647980] hover:bg-[#FFF1F2] hover:text-[#BE123C]"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-medium tabular-nums ${status.classes}`}
                    >
                      {status.label}
                    </span>
                    {cfg.maskedPreview && (
                      <code className="rounded bg-[#EBF1EF] px-1.5 py-0.5 font-mono text-[10px] text-[#0A1210]">
                        {cfg.maskedPreview}
                      </code>
                    )}
                    <span className="rounded-full bg-[#EFF7F6] px-2 py-0.5 text-[10px] text-[#0B4747]">
                      {cfg.scope}
                    </span>
                  </div>

                  {(() => {
                    const isAll = Boolean(showAllModels[cfg.providerId]);
                    const isManual = Boolean(manualModelEdit[cfg.providerId]);
                    const meta = syncedMeta[cfg.providerId];
                    const orderedOptions = selectedModel && !modelOptions.includes(selectedModel)
                      ? [selectedModel, ...modelOptions]
                      : modelOptions;
                    const recommendedId = meta?.recommendedModelId ?? modelOptions[0];
                    return (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <label className="text-[11px] font-medium text-[#43565C]">
                              Modelo activo
                            </label>
                            <span className="shrink-0 rounded-full bg-[#EFF7F6] px-1.5 py-0.5 text-[10px] font-medium text-[#0B4747] tabular-nums">
                              {modelOptions.length} modelos disponibles
                            </span>
                          </div>
                          <button
                            type="button"
                            disabled={isSyncing}
                            onClick={() =>
                              void handleSyncModels(cfg.providerId, cfg.providerId)
                            }
                            className="inline-flex shrink-0 items-center gap-1 text-[10.5px] font-medium text-[#0F5C5C] hover:underline disabled:opacity-50"
                          >
                            {isSyncing ? (
                              <Loader2
                                className="h-3 w-3 animate-spin"
                                aria-hidden="true"
                              />
                            ) : (
                              <RefreshCw className="h-3 w-3" aria-hidden="true" />
                            )}
                            Sincronizar
                          </button>
                        </div>

                        {isManual ? (
                          <input
                            type="text"
                            value={selectedModel}
                            onChange={(e) =>
                              onUpdateDefaultModel(cfg.providerId, e.target.value)
                            }
                            className="w-full rounded-lg border border-[#E5E7EB] bg-white/90 px-2.5 py-1.5 font-mono text-[11px] text-[#0A1210] focus:border-[#0F5C5C] focus:outline-none"
                          />
                        ) : (
                          <select
                            value={selectedModel}
                            onChange={(e) =>
                              onUpdateDefaultModel(cfg.providerId, e.target.value)
                            }
                            className="w-full rounded-lg border border-[#E5E7EB] bg-white/90 px-2.5 py-1.5 font-mono text-[11px] text-[#0A1210] focus:border-[#0F5C5C] focus:outline-none"
                          >
                            {orderedOptions.map((m) => (
                              <option key={m} value={m}>
                                {m === recommendedId ? `${m} · Recomendado` : m}
                              </option>
                            ))}
                          </select>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-[#647980]">
                          <label className="inline-flex cursor-pointer items-center gap-1.5 select-none">
                            <input
                              type="checkbox"
                              checked={isAll}
                              onChange={(e) => {
                                const nextAll = e.target.checked;
                                setShowAllModels((prev) => ({
                                  ...prev,
                                  [cfg.providerId]: nextAll,
                                }));
                                void handleSyncModels(
                                  cfg.providerId,
                                  cfg.providerId,
                                  { includeAll: nextAll },
                                );
                              }}
                              className="h-3 w-3 accent-[#0F5C5C]"
                            />
                            <span>
                              Ver todos
                              {!isAll && meta && meta.filteredOutCount > 0
                                ? ` (+${meta.filteredOutCount})`
                                : ''}
                            </span>
                          </label>
                          <button
                            type="button"
                            onClick={() =>
                              setManualModelEdit((prev) => ({
                                ...prev,
                                [cfg.providerId]: !isManual,
                              }))
                            }
                            className="font-medium text-[#43565C] hover:text-[#0F5C5C] hover:underline"
                          >
                            {isManual ? 'Usar selector' : 'ID manual'}
                          </button>
                        </div>

                        {syncNotice[cfg.providerId] && !syncError[cfg.providerId] && (
                          <div className="text-[10.5px] text-[#0B4747]">
                            {syncNotice[cfg.providerId]}
                          </div>
                        )}
                        {syncError[cfg.providerId] && (
                          <div className="text-[10.5px] text-[#BE123C]">
                            Error al sincronizar modelos: {syncError[cfg.providerId]}
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {probe?.detail && (
                    <p
                      className={`break-words text-[11px] ${
                        probe.status === 'connected'
                          ? 'text-[#0B4747]'
                          : 'text-[#BE123C]'
                      }`}
                    >
                      {probe.detail}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2 border-t border-[#E5E7EB]/80 pt-3">
                  <button
                    type="button"
                    disabled={isTesting}
                    onClick={() => void handleTestCustom(cfg)}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-white/90 px-3 py-1.5 text-[12px] font-medium text-[#0A1210] hover:border-[#0F5C5C] disabled:opacity-50"
                  >
                    {isTesting ? (
                      <Loader2
                        className="h-3.5 w-3.5 animate-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <PlugZap className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    {isTesting ? 'Probando...' : 'Probar conexión'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      openKeyConfig({
                        id: cfg.providerId,
                        name: cfg.name,
                        isCustom: true,
                      })
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#0A1210] px-3 py-1.5 text-[12px] font-medium text-white hover:bg-[#0F5C5C]"
                  >
                    <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                    Llave
                  </button>
                </div>
              </article>
            );
          })}
        </div>

        {/* Saved Server Vault & Keychain Table */}
        <section className="qtz-glass-card overflow-hidden rounded-2xl">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E7EB]/80 px-5 py-3.5">
            <h2 className="font-display text-[14px] font-semibold text-[#0A1210]">
              Llaves registradas en la bóveda ({keys.length})
            </h2>
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-[11px] text-[#647980]">
                Los valores completos nunca se muestran ni se exportan
              </span>
              {keys.length > 1 && (
                <button
                  type="button"
                  disabled={dedupingKeys}
                  onClick={() => void handleDeduplicateKeys()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1 text-[11.5px] font-medium text-[#0A1210] transition-colors hover:border-[#0F5C5C] hover:text-[#0B4747] disabled:opacity-50"
                >
                  {dedupingKeys ? (
                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                  ) : (
                    <Trash2 className="h-3 w-3" aria-hidden="true" />
                  )}
                  Limpiar duplicados
                </button>
              )}
            </div>
          </div>
          {dedupeNotice && (
            <div className="flex items-center justify-between border-b border-[#B8DADA] bg-[#EFF7F6] px-5 py-2 text-[12px] text-[#0B4747]">
              <span>{dedupeNotice}</span>
              <button
                type="button"
                onClick={() => setDedupeNotice(null)}
                className="rounded p-0.5 hover:bg-[#CCFBF1]"
              >
                <X className="h-3 w-3" aria-hidden="true" />
              </button>
            </div>
          )}
          {keys.length === 0 ? (
            <div className="px-5 py-6 text-center text-[12.5px] text-[#647980]">
              Aún no hay llaves en la bóveda del workspace. Pulsa «Configurar» en cualquier proveedor LLM.
            </div>
          ) : (
            <div className="divide-y divide-[#E5E7EB]/70">
              {keys.map((k) => (
                <div
                  key={k.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-[12px]"
                >
                  <div className="flex flex-wrap items-center gap-2.5">
                    <BrandIcon
                      brand={resolveBrandId(k.provider) ?? 'custom'}
                      framed
                      size={16}
                      containerClassName="h-7 w-7"
                    />
                    <span className="font-semibold text-[#0A1210]">{k.label}</span>
                    <code className="rounded bg-[#EBF1EF] px-1.5 py-0.5 font-mono text-[10.5px] text-[#0A1210]">
                      {k.maskedPreview}
                    </code>
                    <span className="rounded-full bg-[#EFF7F6] px-2 py-0.5 text-[10.5px] font-medium text-[#0B4747]">
                      {k.storageMode === 'server_vault'
                        ? 'Bóveda KMS'
                        : 'OS Keychain'}{' '}
                      · {k.scope}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDeleteVaultKey(k)}
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11.5px] font-medium text-[#BE123C] hover:bg-[#FFF1F2]"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Eliminar
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Configure Secret Modal */}
      {configTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A1210]/50 p-6 backdrop-blur-[2px]"
          onClick={() => setConfigTarget(null)}
        >
          <form
            onSubmit={handleSaveSecret}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md space-y-4 rounded-2xl border border-[#E5E7EB] bg-white p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2.5">
                <BrandIcon
                  brand={
                    configTarget.isCustom
                      ? 'custom'
                      : (resolveBrandId(
                          configTarget.backendByokId ?? configTarget.id,
                        ) ?? 'custom')
                  }
                  framed
                  size={20}
                  containerClassName="h-9 w-9 shrink-0"
                />
                <h3 className="truncate font-display text-[16px] font-semibold text-[#0A1210]">
                  Configurar {configTarget.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setConfigTarget(null)}
                className="rounded-lg p-1 text-[#647980] hover:bg-[#F8FAFA]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {configTarget.backendByokId && !configTarget.isCustom ? (
              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-[#43565C]">
                    Almacenamiento
                  </label>
                  <select
                    value={storageMode}
                    onChange={(e) => {
                      const next = e.target.value as ByokStorageMode;
                      setStorageMode(next);
                      if (next === 'local_keychain') setScope('personal');
                    }}
                    className="w-full rounded-xl border border-[#E5E7EB] bg-[#F8FAFA] px-2.5 py-2 text-[12px]"
                  >
                    <option value="server_vault">Bóveda KMS (servidor)</option>
                    <option value="local_keychain">Solo OS Keychain</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-[#43565C]">
                    Alcance
                  </label>
                  <select
                    value={scope}
                    onChange={(e) => setScope(e.target.value as ByokScope)}
                    disabled={
                      storageMode === 'local_keychain' || !canManageWorkspace
                    }
                    className="w-full rounded-xl border border-[#E5E7EB] bg-[#F8FAFA] px-2.5 py-2 text-[12px] disabled:opacity-60"
                  >
                    <option value="personal">Personal</option>
                    {canManageWorkspace && storageMode === 'server_vault' && (
                      <option value="workspace">Workspace (equipo)</option>
                    )}
                  </select>
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-[#B8DADA] bg-[#EFF7F6] px-3 py-2 text-[11.5px] text-[#0B4747]">
                {configTarget.isCustom
                  ? 'La nueva API key se cifrará con AES-256-GCM en la bóveda del backend.'
                  : 'Se guardará únicamente en el OS Keychain local.'}
              </div>
            )}

            {!configTarget.isCustom && (
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-[#43565C]">
                  Etiqueta
                </label>
                <input
                  type="text"
                  value={secretLabel}
                  onChange={(e) => setSecretLabel(e.target.value)}
                  className="w-full rounded-xl border border-[#E5E7EB] bg-[#F8FAFA] px-3 py-2 text-[12.5px] focus:border-[#0F5C5C] focus:bg-white focus:outline-none"
                />
              </div>
            )}

            <div className="space-y-1">
              <label className="text-[11px] font-medium text-[#43565C]">
                API Key / Token
              </label>
              <input
                type="password"
                value={secretValue}
                onChange={(e) => setSecretValue(e.target.value)}
                placeholder="Pega tu llave aquí"
                autoComplete="off"
                className="w-full rounded-xl border border-[#E5E7EB] bg-[#F8FAFA] px-3 py-2 font-mono text-[12px] focus:border-[#0F5C5C] focus:bg-white focus:outline-none"
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfigTarget(null)}
                className="rounded-xl border border-[#E5E7EB] bg-white px-4 py-2 text-[12px] font-medium text-[#0A1210]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingSecret}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F5C5C] px-4 py-2 text-[12px] font-medium text-white hover:bg-[#0B4747] disabled:opacity-50"
              >
                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                {savingSecret ? 'Guardando...' : 'Guardar seguro'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add Custom Provider Modal */}
      {showCustomModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A1210]/50 p-6 backdrop-blur-[2px]"
          onClick={() => setShowCustomModal(false)}
        >
          <form
            onSubmit={handleCreateCustom}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg space-y-4 rounded-2xl border border-[#E5E7EB] bg-white p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-[16px] font-semibold text-[#0A1210]">
                Agregar proveedor personalizado
              </h3>
              <button
                type="button"
                onClick={() => setShowCustomModal(false)}
                className="rounded-lg p-1 text-[#647980] hover:bg-[#F8FAFA]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <p className="text-[12px] text-[#43565C]">
              Compatible con Together AI, Fireworks, vLLM, LiteLLM o cualquier endpoint propio. Se protege contra SSRF y se cifra en la bóveda del backend.
            </p>

            {customError && (
              <div className="rounded-lg border border-[#FECDD3] bg-[#FFF1F2] px-3 py-2 text-[11.5px] text-[#BE123C]">
                {customError}
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-[#43565C]">
                  Nombre
                </label>
                <input
                  required
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  placeholder="Ej. Together AI / vLLM"
                  className="w-full rounded-xl border border-[#E5E7EB] bg-[#F8FAFA] px-3 py-2 text-[12.5px] focus:border-[#0F5C5C] focus:bg-white focus:outline-none"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-[#43565C]">
                  Protocolo
                </label>
                <select
                  value={customProtocol}
                  onChange={(e) =>
                    setCustomProtocol(e.target.value as AIProtocol)
                  }
                  className="w-full rounded-xl border border-[#E5E7EB] bg-[#F8FAFA] px-2.5 py-2 text-[12px]"
                >
                  {PROTOCOL_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-medium text-[#43565C]">
                Base URL (https:// o http://localhost / 127.0.0.1)
              </label>
              <input
                required
                value={customBaseUrl}
                onChange={(e) => setCustomBaseUrl(e.target.value)}
                placeholder="https://api.together.xyz/v1"
                className="w-full rounded-xl border border-[#E5E7EB] bg-[#F8FAFA] px-3 py-2 font-mono text-[12px] focus:border-[#0F5C5C] focus:bg-white focus:outline-none"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-[#43565C]">
                  Modelo por defecto
                </label>
                <input
                  required
                  value={customDefaultModel}
                  onChange={(e) => setCustomDefaultModel(e.target.value)}
                  placeholder="meta-llama/Llama-3.3-70B-Instruct-Turbo"
                  className="w-full rounded-xl border border-[#E5E7EB] bg-[#F8FAFA] px-3 py-2 font-mono text-[11.5px] focus:border-[#0F5C5C] focus:bg-white focus:outline-none"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-[#43565C]">
                  Alcance
                </label>
                <select
                  value={customScope}
                  onChange={(e) => setCustomScope(e.target.value as ByokScope)}
                  disabled={!canManageWorkspace}
                  className="w-full rounded-xl border border-[#E5E7EB] bg-[#F8FAFA] px-2.5 py-2 text-[12px] disabled:opacity-60"
                >
                  <option value="personal">Personal</option>
                  {canManageWorkspace && (
                    <option value="workspace">Workspace (equipo)</option>
                  )}
                </select>
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-medium text-[#43565C]">
                API Key (opcional para servidores locales, cifrada en bóveda)
              </label>
              <input
                type="password"
                value={customSecret}
                onChange={(e) => setCustomSecret(e.target.value)}
                autoComplete="off"
                placeholder="Dejar vacío si el servidor no requiere auth"
                className="w-full rounded-xl border border-[#E5E7EB] bg-[#F8FAFA] px-3 py-2 font-mono text-[12px]"
              />
            </div>

            {/* Extra HTTP Headers */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-medium text-[#43565C]">
                  Headers HTTP extra (opcional)
                </label>
                <button
                  type="button"
                  onClick={() =>
                    setCustomHeaders((prev) => [...prev, { key: '', value: '' }])
                  }
                  className="text-[11px] font-medium text-[#0F5C5C] hover:underline"
                >
                  + Agregar header
                </button>
              </div>
              {customHeaders.map((pair, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <input
                    value={pair.key}
                    onChange={(e) =>
                      setCustomHeaders((prev) =>
                        prev.map((h, i) =>
                          i === idx ? { ...h, key: e.target.value } : h,
                        ),
                      )
                    }
                    placeholder="X-Custom-Header"
                    className="w-1/2 rounded-lg border border-[#E5E7EB] bg-[#F8FAFA] px-2.5 py-1.5 font-mono text-[11px]"
                  />
                  <input
                    value={pair.value}
                    onChange={(e) =>
                      setCustomHeaders((prev) =>
                        prev.map((h, i) =>
                          i === idx ? { ...h, value: e.target.value } : h,
                        ),
                      )
                    }
                    placeholder="valor"
                    className="w-1/2 rounded-lg border border-[#E5E7EB] bg-[#F8FAFA] px-2.5 py-1.5 font-mono text-[11px]"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setCustomHeaders((prev) =>
                        prev.filter((_, i) => i !== idx),
                      )
                    }
                    className="rounded p-1 text-[#647980] hover:bg-[#FFF1F2] hover:text-[#BE123C]"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowCustomModal(false)}
                className="rounded-xl border border-[#E5E7EB] bg-white px-4 py-2 text-[12px] font-medium text-[#0A1210]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={creatingCustom}
                className="rounded-xl bg-[#0F5C5C] px-4 py-2 text-[12px] font-medium text-white hover:bg-[#0B4747] disabled:opacity-50"
              >
                {creatingCustom ? 'Guardando...' : 'Registrar proveedor'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
