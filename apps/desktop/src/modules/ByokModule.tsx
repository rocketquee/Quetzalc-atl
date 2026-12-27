import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  KeyRound,
  Loader2,
  Lock,
  PlugZap,
  Plus,
  Search,
  ShieldAlert,
  Star,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import type {
  AIProvider,
  ByokScope,
  ByokStorageMode,
  MaskedProviderKey,
  WorkspaceModelsResponse,
  WorkspaceRole,
} from '@quetzalcoatl/contracts';
import { api, type HealthResponse } from '../lib/api.ts';
import { keychainDelete, keychainGet, keychainSet } from '../lib/keychain.ts';
import {
  EXTENDED_PROVIDERS_CATALOG,
  probeExternalProvider,
  type CustomAuthType,
  type CustomProviderConfig,
  type ExtendedProviderItem,
  type ProviderCategory,
  type ProviderProbeResult,
  type ProviderWorkspacePrefs,
} from '../lib/providers-catalog.ts';
import { ProviderMark } from '../components/brand/BrandMarks.tsx';
import { BrandIcon, resolveBrandId } from '../components/brand/BrandIcon.tsx';

interface Props {
  workspaceId: string;
  token: string;
  role: WorkspaceRole;
  keys: MaskedProviderKey[];
  modelCatalog: WorkspaceModelsResponse | null;
  health: HealthResponse | null;
  providerPrefs: ProviderWorkspacePrefs;
  customProviders: CustomProviderConfig[];
  onToggleProvider: (id: string) => void;
  onToggleFavorite: (id: string) => void;
  onUpdateDefaultModel: (id: string, model: string) => void;
  onAddCustomProvider: (config: CustomProviderConfig) => void;
  onDeleteCustomProvider: (id: string) => void;
  onKeysChange: (keys: MaskedProviderKey[]) => void;
  onModelsRefresh: () => Promise<void>;
}

const CATEGORY_TABS: Array<{ id: 'all' | ProviderCategory | 'custom'; label: string }> = [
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
  onDeleteCustomProvider,
  onKeysChange,
  onModelsRefresh,
}: Props) {
  const canManageWorkspace = role === 'owner' || role === 'admin';

  const [categoryFilter, setCategoryFilter] = useState<
    'all' | ProviderCategory | 'custom'
  >('all');
  const [search, setSearch] = useState('');
  const [testingId, setTestingId] = useState<string | null>(null);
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
  const [storageMode, setStorageMode] = useState<ByokStorageMode>('server_vault');
  const [secretLabel, setSecretLabel] = useState('');
  const [secretValue, setSecretValue] = useState('');
  const [savingSecret, setSavingSecret] = useState(false);

  // Custom provider modal
  const [showCustomModal, setShowCustomModal] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customBaseUrl, setCustomBaseUrl] = useState('');
  const [customAuthType, setCustomAuthType] = useState<CustomAuthType>('bearer');
  const [customHeaderName, setCustomHeaderName] = useState('');
  const [customDefaultModel, setCustomDefaultModel] = useState('');
  const [customSecret, setCustomSecret] = useState('');

  const visibleBuiltIn = useMemo(() => {
    if (categoryFilter === 'custom') return [];
    const needle = search.trim().toLowerCase();
    return EXTENDED_PROVIDERS_CATALOG.filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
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
        c.baseUrl.toLowerCase().includes(needle)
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
    if (clean.length < 6) {
      setGlobalError('Ingresa una credencial válida (mínimo 6 caracteres).');
      return;
    }

    setSavingSecret(true);
    setGlobalError(null);
    try {
      if (configTarget.backendByokId) {
        if (storageMode === 'local_keychain') {
          await keychainSet(`byok:${configTarget.backendByokId}`, clean);
          const { key } = await api.createKey(workspaceId, token, {
            provider: configTarget.backendByokId,
            scope: 'personal',
            storageMode: 'local_keychain',
            label: secretLabel.trim() || configTarget.name,
            last4Hint: clean.slice(-4),
          });
          onKeysChange([...keys, key]);
        } else {
          const { key } = await api.createKey(workspaceId, token, {
            provider: configTarget.backendByokId,
            scope,
            storageMode: 'server_vault',
            label: secretLabel.trim() || configTarget.name,
            apiKey: clean,
          });
          onKeysChange([...keys, key]);
        }
        await onModelsRefresh();
      } else {
        await keychainSet(`byok:ext:${configTarget.id}`, clean);
        setLocalHintMap((prev) => ({
          ...prev,
          [configTarget.id]: `...${clean.slice(-4)}`,
        }));
      }
      setConfigTarget(null);
      setSecretValue('');
    } catch (err) {
      setGlobalError(
        err instanceof Error ? err.message : 'No se pudo guardar la llave.',
      );
    } finally {
      setSavingSecret(false);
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
      setGlobalError(
        err instanceof Error ? err.message : 'No se pudo eliminar la llave.',
      );
    }
  }

  async function handleTestBuiltIn(item: ExtendedProviderItem) {
    setTestingId(item.id);
    setGlobalError(null);
    const checkedAt = new Date().toISOString();

    try {
      if (item.id === 'render' || item.id === 'aiven') {
        const started = performance.now();
        const res = await api.health();
        const latencyMs = Math.round(performance.now() - started);
        const ok =
          item.id === 'render'
            ? res.status === 'ok'
            : res.storeMode === 'postgres';
        setProbeResults((prev) => ({
          ...prev,
          [item.id]: {
            status: ok ? 'connected' : 'offline',
            latencyMs,
            label: ok ? `Conectado · ${latencyMs} ms` : 'Pendiente DB',
            detail:
              item.id === 'render'
                ? `Control Plane activo (${res.queueEngine})`
                : `Modo almacenamiento: ${res.storeMode}`,
            checkedAt,
          },
        }));
        return;
      }

      if (item.id === 'github') {
        setProbeResults((prev) => ({
          ...prev,
          [item.id]: {
            status: health?.oauthProviders?.github ? 'connected' : 'no_key',
            label: health?.oauthProviders?.github
              ? 'OAuth activo'
              : 'OAuth pendiente',
            detail: health?.oauthProviders?.github
              ? 'Integración GitHub disponible en /health.'
              : 'Configura GITHUB_APP_ID / OAuth en Render.',
            checkedAt,
          },
        }));
        return;
      }

      if (item.backendByokId) {
        const localSecret = await keychainGet(`byok:${item.backendByokId}`);
        const res = await api.testProviderKey(
          workspaceId,
          token,
          { provider: item.backendByokId },
          localSecret,
        );
        const v = res.validation;
        setProbeResults((prev) => ({
          ...prev,
          [item.id]: {
            status: v.valid
              ? 'connected'
              : v.statusLabel?.includes('401')
                ? 'auth_error'
                : 'offline',
            latencyMs: v.latencyMs,
            label: v.valid
              ? `Conectado${v.latencyMs !== undefined ? ` · ${v.latencyMs} ms` : ''}`
              : (v.statusLabel ?? 'Error de auth'),
            detail: v.reason ?? 'Verificación completada en el Control Plane.',
            checkedAt: v.checkedAt,
          },
        }));
        return;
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
    } catch (err) {
      setProbeResults((prev) => ({
        ...prev,
        [item.id]: {
          status: 'offline',
          label: 'Sin conexión',
          detail:
            err instanceof Error ? err.message : 'Error probando conexión.',
          checkedAt,
        },
      }));
    } finally {
      setTestingId(null);
    }
  }

  async function handleTestCustom(config: CustomProviderConfig) {
    setTestingId(config.id);
    try {
      const secret =
        config.authType === 'none'
          ? null
          : await keychainGet(`byok:ext:${config.id}`);
      const result = await probeExternalProvider({
        baseUrl: config.baseUrl,
        probePath: '/models',
        authType: config.authType,
        customHeaderName: config.customHeaderName,
        credential: secret,
        requiresSecret: config.authType !== 'none',
      });
      setProbeResults((prev) => ({ ...prev, [config.id]: result }));
    } finally {
      setTestingId(null);
    }
  }

  async function handleCreateCustom(e: React.FormEvent) {
    e.preventDefault();
    if (!customName.trim() || !customBaseUrl.trim()) return;
    const id = `custom-${Date.now()}`;
    let maskedHint: string | undefined;
    if (customSecret.trim()) {
      await keychainSet(`byok:ext:${id}`, customSecret.trim());
      maskedHint = `...${customSecret.trim().slice(-4)}`;
    }
    const created: CustomProviderConfig = {
      id,
      name: customName.trim(),
      baseUrl: customBaseUrl.trim().replace(/\/+$/, ''),
      authType: customAuthType,
      customHeaderName: customHeaderName.trim() || undefined,
      defaultModel: customDefaultModel.trim() || 'custom-model',
      category: 'cloud_llm',
      maskedHint,
      enabled: true,
    };
    onAddCustomProvider(created);
    setCustomName('');
    setCustomBaseUrl('');
    setCustomHeaderName('');
    setCustomDefaultModel('');
    setCustomSecret('');
    setShowCustomModal(false);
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
          label: 'Error de auth',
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
              Catálogo unificado de LLMs en la nube, modelos locales e infraestructura. Tus llaves se cifran con <code className="rounded bg-white/80 px-1.5 py-0.5 font-mono text-[11px] text-[#0B4747]">AES-256-GCM</code> o se quedan en el OS Keychain.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowCustomModal(true)}
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#0F5C5C] px-4 text-[13px] font-medium text-white shadow-[0_8px_20px_-8px_rgba(13,148,136,0.55)] transition-colors hover:bg-[#0B4747] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F5C5C]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Agregar proveedor personalizado
          </button>
        </div>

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
            Tu login OAuth es independiente de tus API keys
          </span>
        </div>

        {globalError && (
          <div className="rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-4 py-2.5 text-[12.5px] text-[#BE123C]">
            {globalError}
          </div>
        )}

        {/* Filter bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-white/75 p-1 backdrop-blur-sm">
            {CATEGORY_TABS.map((tab) => {
              const active = categoryFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setCategoryFilter(tab.id)}
                  className={`rounded-lg px-3 py-1.5 text-[12px] font-medium transition-colors ${
                    active
                      ? 'bg-[#0A1210] text-white'
                      : 'text-[#43565C] hover:text-[#0A1210]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="flex min-w-[240px] items-center gap-2 rounded-xl border border-[#E5E7EB] bg-white/80 px-3 py-2 focus-within:border-[#0F5C5C]">
            <Search className="h-4 w-4 shrink-0 text-[#647980]" aria-hidden="true" />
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
            const selectedModel =
              providerPrefs.defaultModel[item.id] ?? item.models[0] ?? '';
            const avail = item.backendByokId
              ? modelCatalog?.providers.find((x) => x.provider === item.backendByokId)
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
                      <ProviderMark provider={item.brandId} className="h-10 w-10 shrink-0" />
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
                        title={pinned ? 'Quitar de Overview' : 'Fijar en Overview'}
                        aria-label={pinned ? 'Quitar de Overview' : 'Fijar en Overview'}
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

                  {enabled && item.models.length > 0 && (
                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-[#43565C]">
                        Modelo predeterminado
                      </label>
                      <select
                        value={selectedModel}
                        onChange={(e) => onUpdateDefaultModel(item.id, e.target.value)}
                        className="w-full rounded-lg border border-[#E5E7EB] bg-white/90 px-2.5 py-1.5 font-mono text-[11px] text-[#0A1210] focus:border-[#0F5C5C] focus:outline-none"
                      >
                        {item.models.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {probe?.detail && (
                    <p className="text-[11px] text-[#647980]">{probe.detail}</p>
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
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <PlugZap className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    {isTesting ? 'Probando...' : 'Probar conexión'}
                  </button>
                  {item.requiresSecret && (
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
            const probe = probeResults[cfg.id];
            const status = renderStatusBadge(
              cfg.enabled,
              Boolean(cfg.maskedHint || localHintMap[cfg.id]),
              cfg.authType !== 'none',
              probe,
            );
            const isTesting = testingId === cfg.id;

            return (
              <article
                key={cfg.id}
                className="qtz-glass-card qtz-glass-card-interactive flex flex-col justify-between gap-4 rounded-2xl p-5"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-3">
                      <ProviderMark provider="custom" className="h-10 w-10 shrink-0" />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <h2 className="truncate font-display text-[15px] font-semibold text-[#0A1210]">
                            {cfg.name}
                          </h2>
                          <span className="rounded-md bg-[#FFFBEB] px-1.5 py-0.5 text-[10px] font-medium text-[#92400E]">
                            Custom
                          </span>
                        </div>
                        <div className="truncate font-mono text-[10.5px] text-[#647980]">
                          {cfg.baseUrl}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeleteCustomProvider(cfg.id)}
                      title="Eliminar proveedor personalizado"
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
                    <code className="rounded bg-[#EBF1EF] px-1.5 py-0.5 font-mono text-[10px] text-[#43565C]">
                      {cfg.defaultModel}
                    </code>
                  </div>
                  {probe?.detail && (
                    <p className="text-[11px] text-[#647980]">{probe.detail}</p>
                  )}
                </div>

                <div className="flex items-center gap-2 border-t border-[#E5E7EB]/80 pt-3">
                  <button
                    type="button"
                    disabled={isTesting}
                    onClick={() => void handleTestCustom(cfg)}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-white/90 px-3 py-1.5 text-[12px] font-medium text-[#0A1210] hover:border-[#0F5C5C]"
                  >
                    {isTesting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <PlugZap className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    Probar conexión
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      openKeyConfig({
                        id: cfg.id,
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
          <div className="flex items-center justify-between border-b border-[#E5E7EB]/80 px-5 py-3.5">
            <h2 className="font-display text-[14px] font-semibold text-[#0A1210]">
              Llaves registradas en la bóveda ({keys.length})
            </h2>
            <span className="text-[11px] text-[#647980]">
              Los valores completos nunca se muestran ni se exportan
            </span>
          </div>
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
                    <ProviderMark provider={k.provider} className="h-7 w-7" />
                    <span className="font-semibold text-[#0A1210]">{k.label}</span>
                    <code className="rounded bg-[#EBF1EF] px-1.5 py-0.5 font-mono text-[10.5px] text-[#0A1210]">
                      {k.maskedPreview}
                    </code>
                    <span className="rounded-full bg-[#EFF7F6] px-2 py-0.5 text-[10.5px] font-medium text-[#0B4747]">
                      {k.storageMode === 'server_vault' ? 'Bóveda KMS' : 'OS Keychain'} · {k.scope}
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
                      : resolveBrandId(
                          configTarget.backendByokId ?? configTarget.id,
                        ) ?? 'custom'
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

            {configTarget.backendByokId ? (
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
                    disabled={storageMode === 'local_keychain' || !canManageWorkspace}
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
                Se guardará únicamente en el <strong>OS Keychain</strong> local (nunca en texto plano ni en el servidor).
              </div>
            )}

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
              Compatible con cualquier API OpenAI-compatible o endpoint REST personalizado.
            </p>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-[#43565C]">Nombre</label>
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
                  Modelo por defecto
                </label>
                <input
                  value={customDefaultModel}
                  onChange={(e) => setCustomDefaultModel(e.target.value)}
                  placeholder="meta-llama/Llama-3.3-70B"
                  className="w-full rounded-xl border border-[#E5E7EB] bg-[#F8FAFA] px-3 py-2 font-mono text-[11.5px] focus:border-[#0F5C5C] focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-medium text-[#43565C]">Base URL</label>
              <input
                required
                value={customBaseUrl}
                onChange={(e) => setCustomBaseUrl(e.target.value)}
                placeholder="https://api.tu-proveedor.com/v1"
                className="w-full rounded-xl border border-[#E5E7EB] bg-[#F8FAFA] px-3 py-2 font-mono text-[12px] focus:border-[#0F5C5C] focus:bg-white focus:outline-none"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-[#43565C]">
                  Tipo de autenticación
                </label>
                <select
                  value={customAuthType}
                  onChange={(e) => setCustomAuthType(e.target.value as CustomAuthType)}
                  className="w-full rounded-xl border border-[#E5E7EB] bg-[#F8FAFA] px-2.5 py-2 text-[12px]"
                >
                  <option value="bearer">Bearer Token</option>
                  <option value="x-api-key">Header x-api-key</option>
                  <option value="custom_header">Header personalizado</option>
                  <option value="none">Sin autenticación</option>
                </select>
              </div>
              {customAuthType === 'custom_header' && (
                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-[#43565C]">
                    Nombre del Header
                  </label>
                  <input
                    value={customHeaderName}
                    onChange={(e) => setCustomHeaderName(e.target.value)}
                    placeholder="X-Custom-Auth"
                    className="w-full rounded-xl border border-[#E5E7EB] bg-[#F8FAFA] px-3 py-2 font-mono text-[12px]"
                  />
                </div>
              )}
            </div>

            {customAuthType !== 'none' && (
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-[#43565C]">
                  API Key (opcional, guardada en OS Keychain)
                </label>
                <input
                  type="password"
                  value={customSecret}
                  onChange={(e) => setCustomSecret(e.target.value)}
                  autoComplete="off"
                  className="w-full rounded-xl border border-[#E5E7EB] bg-[#F8FAFA] px-3 py-2 font-mono text-[12px]"
                />
              </div>
            )}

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
                className="rounded-xl bg-[#0F5C5C] px-4 py-2 text-[12px] font-medium text-white hover:bg-[#0B4747]"
              >
                Registrar proveedor
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
