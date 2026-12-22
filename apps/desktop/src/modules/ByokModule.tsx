import { useState } from 'react';
import { Lock, Plus, ShieldAlert, Trash2, X } from 'lucide-react';
import type {
  AIProvider,
  ByokScope,
  ByokStorageMode,
  MaskedProviderKey,
  WorkspaceRole,
} from '@quetzalcoatl/contracts';
import { api, type ProviderInfo } from '../lib/api.ts';
import { keychainDelete, keychainSet } from '../lib/keychain.ts';

interface Props {
  workspaceId: string;
  token: string;
  role: WorkspaceRole;
  providers: ProviderInfo[];
  keys: MaskedProviderKey[];
  onKeysChange: (keys: MaskedProviderKey[]) => void;
}

const PROVIDER_SHORT_LABELS: Record<AIProvider, string> = {
  openai: 'OpenAI',
  gemini: 'Gemini',
  anthropic: 'Anthropic',
  groq: 'Groq',
  openrouter: 'OpenRouter',
};

export function ByokModule({
  workspaceId,
  token,
  role,
  providers,
  keys,
  onKeysChange,
}: Props) {
  const [showAdd, setShowAdd] = useState(false);
  const [provider, setProvider] = useState<AIProvider>('openai');
  const [scope, setScope] = useState<ByokScope>('personal');
  const [storageMode, setStorageMode] = useState<ByokStorageMode>('server_vault');
  const [label, setLabel] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const canManageWorkspace = role === 'owner' || role === 'admin';

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!label.trim() || apiKey.trim().length < 8) {
      setError('Ingresa una etiqueta y una API key válida.');
      return;
    }

    setSaving(true);
    try {
      const cleanKey = apiKey.trim();
      if (storageMode === 'local_keychain') {
        await keychainSet(`byok:${provider}`, cleanKey);
        const { key } = await api.createKey(workspaceId, token, {
          provider,
          scope: 'personal',
          storageMode: 'local_keychain',
          label: label.trim(),
          last4Hint: cleanKey.slice(-4),
        });
        onKeysChange([...keys, key]);
      } else {
        const { key } = await api.createKey(workspaceId, token, {
          provider,
          scope,
          storageMode: 'server_vault',
          label: label.trim(),
          apiKey: cleanKey,
        });
        onKeysChange([...keys, key]);
      }
      setLabel('');
      setApiKey('');
      setShowAdd(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error guardando llave');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(k: MaskedProviderKey) {
    await api.deleteKey(workspaceId, k.id, token);
    if (k.storageMode === 'local_keychain') {
      await keychainDelete(`byok:${k.provider}`);
    }
    onKeysChange(keys.filter((item) => item.id !== k.id));
  }

  return (
    <div className="h-full overflow-y-auto px-6 py-5">
      <div className="mx-auto max-w-4xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold text-[var(--text-primary)]">
              API Keys (BYOK)
            </h1>
            <p className="text-xs text-[var(--text-secondary)]">
              Bóveda dual: servidor cifrado (<code className="font-mono">AES-256-GCM</code>) o modo solo local en OS Keychain.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowAdd((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--button-primary-bg)] px-3 py-1.5 text-xs font-medium text-white hover:bg-[var(--button-primary-hover)]"
          >
            {showAdd ? (
              <>
                <X className="h-3.5 w-3.5" />
                Cerrar
              </>
            ) : (
              <>
                <Plus className="h-3.5 w-3.5" />
                Conectar llave
              </>
            )}
          </button>
        </div>

        <div className="flex items-center gap-2 rounded-lg border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-3 py-2 text-[11px] text-[var(--status-warn-text)]">
          <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-[var(--status-warn)]" />
          <span>
            <strong>Login ≠ API Keys:</strong> tu cuenta Google/GitHub no otorga cuota API ni reutiliza suscripciones web (ChatGPT Plus / Claude Pro).
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {providers.map((p) => {
            const linked = keys.filter((k) => k.provider === p.id);
            return (
              <div
                key={p.id}
                className="flex flex-col justify-between gap-2 rounded-xl border border-[var(--border-default)] bg-[var(--surface-canvas)] p-3.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[var(--text-primary)]">
                    {PROVIDER_SHORT_LABELS[p.id]}
                  </span>
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      linked.length > 0
                        ? 'bg-[var(--status-pass)]'
                        : 'bg-[var(--border-muted)]'
                    }`}
                  />
                </div>
                <div className="text-[10px] text-[var(--text-secondary)]">
                  {linked.length > 0
                    ? `${linked.length} llave(s) activa(s)`
                    : 'Sin configurar'}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setProvider(p.id);
                    setShowAdd(true);
                  }}
                  className="rounded border border-[var(--border-default)] bg-[var(--surface-subtle)] px-2 py-1 text-[10px] font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)]"
                >
                  {linked.length > 0 ? 'Agregar otra' : 'Vincular'}
                </button>
              </div>
            );
          })}
        </div>

        {showAdd && (
          <form
            onSubmit={handleSave}
            className="grid gap-2.5 rounded-xl border border-[var(--border-default)] bg-[var(--surface-subtle)] p-4 md:grid-cols-3"
          >
            <select
              value={provider}
              onChange={(e) => setProvider(e.target.value as AIProvider)}
              className="rounded-lg border border-[var(--border-default)] bg-[var(--surface-canvas)] px-2.5 py-1.5 text-xs"
            >
              {providers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.displayName}
                </option>
              ))}
            </select>
            <select
              value={storageMode}
              onChange={(e) => {
                const mode = e.target.value as ByokStorageMode;
                setStorageMode(mode);
                if (mode === 'local_keychain') setScope('personal');
              }}
              className="rounded-lg border border-[var(--border-default)] bg-[var(--surface-canvas)] px-2.5 py-1.5 text-xs"
            >
              <option value="server_vault">Bóveda cifrada (AES-256-GCM)</option>
              <option value="local_keychain">Solo local en OS Keychain</option>
            </select>
            <select
              value={scope}
              onChange={(e) => setScope(e.target.value as ByokScope)}
              disabled={storageMode === 'local_keychain' || !canManageWorkspace}
              className="rounded-lg border border-[var(--border-default)] bg-[var(--surface-canvas)] px-2.5 py-1.5 text-xs disabled:opacity-60"
            >
              <option value="personal">Personal</option>
              {canManageWorkspace && storageMode === 'server_vault' && (
                <option value="workspace">Workspace (compartida)</option>
              )}
            </select>
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Etiqueta (ej. OpenAI Personal)"
              className="rounded-lg border border-[var(--border-default)] bg-[var(--surface-canvas)] px-2.5 py-1.5 text-xs"
            />
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="API key (sk-...)"
              autoComplete="off"
              className="rounded-lg border border-[var(--border-default)] bg-[var(--surface-canvas)] px-2.5 py-1.5 font-mono text-xs md:col-span-2"
            />
            <div className="flex items-center gap-3 md:col-span-3">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--button-primary-bg)] px-3.5 py-1.5 text-xs font-medium text-white disabled:opacity-50"
              >
                <Lock className="h-3.5 w-3.5" />
                {saving ? 'Guardando…' : 'Guardar de forma segura'}
              </button>
              {error && <span className="text-xs text-[var(--status-fail)]">{error}</span>}
            </div>
          </form>
        )}

        <div className="divide-y divide-[var(--border-default)] overflow-hidden rounded-xl border border-[var(--border-default)] bg-[var(--surface-canvas)]">
          {keys.length === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-[var(--text-secondary)]">
              Sin llaves guardadas todavía. Selecciona un proveedor arriba para vincular tu primera API key.
            </div>
          ) : (
            keys.map((k) => (
              <div
                key={k.id}
                className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs"
              >
                <div className="flex items-center gap-2.5">
                  <span className="font-semibold uppercase text-[var(--text-primary)]">
                    {k.provider}
                  </span>
                  <span className="text-[var(--text-secondary)]">{k.label}</span>
                  <code className="rounded bg-[var(--surface-subtle)] px-1.5 py-0.5 font-mono text-[10px]">
                    {k.maskedPreview}
                  </code>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-[10px] text-[var(--text-secondary)]">
                    {k.storageMode === 'server_vault' ? 'Servidor KMS' : 'OS Keychain'} · {k.scope}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleDelete(k)}
                    className="inline-flex items-center gap-1 text-[11px] text-[var(--status-fail)] hover:underline"
                  >
                    <Trash2 className="h-3 w-3" />
                    Eliminar
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
