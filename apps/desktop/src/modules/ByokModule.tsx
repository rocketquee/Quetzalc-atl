import { useState } from 'react';
import { KeyRound, Lock, ShieldAlert, Trash2 } from 'lucide-react';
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

export function ByokModule({
  workspaceId,
  token,
  role,
  providers,
  keys,
  onKeysChange,
}: Props) {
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
    <div className="space-y-6">
      <div className="border-b border-[#E2E8F0] pb-4">
        <h1 className="text-xl font-semibold text-[#0F172A]">API Keys (BYOK)</h1>
        <p className="mt-1 text-sm text-[#475569]">
          El inicio de sesión (Google, GitHub o correo) está separado de las API keys de desarrollador.
        </p>
      </div>

      <div className="flex items-start gap-2.5 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3.5 text-xs text-[#92400E]">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#D97706]" />
        <div>
          <strong>Login ≠ API Keys:</strong> iniciar sesión con tu cuenta de Google no otorga cuota de Gemini API ni reutiliza suscripciones web (ChatGPT Plus / Claude Pro). Configura tu propia llave BYOK o usa una asignada al workspace.
        </div>
      </div>

      <form
        onSubmit={handleSave}
        className="grid gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-5 md:grid-cols-2 lg:grid-cols-3"
      >
        <label className="space-y-1 text-xs font-medium text-[#475569]">
          <span>Proveedor</span>
          <select
            value={provider}
            onChange={(e) => setProvider(e.target.value as AIProvider)}
            className="w-full rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs text-[#0F172A]"
          >
            {providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.displayName}
              </option>
            ))}
          </select>
        </label>

        <label className="space-y-1 text-xs font-medium text-[#475569]">
          <span>Almacenamiento</span>
          <select
            value={storageMode}
            onChange={(e) => {
              const mode = e.target.value as ByokStorageMode;
              setStorageMode(mode);
              if (mode === 'local_keychain') setScope('personal');
            }}
            className="w-full rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs text-[#0F172A]"
          >
            <option value="server_vault">Bóveda cifrada en servidor (AES-256-GCM)</option>
            <option value="local_keychain">Solo local en OS Keychain (sin BD ni workers)</option>
          </select>
        </label>

        <label className="space-y-1 text-xs font-medium text-[#475569]">
          <span>Ámbito</span>
          <select
            value={scope}
            onChange={(e) => setScope(e.target.value as ByokScope)}
            disabled={storageMode === 'local_keychain' || !canManageWorkspace}
            className="w-full rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs text-[#0F172A] disabled:opacity-60"
          >
            <option value="personal">Personal</option>
            {canManageWorkspace && storageMode === 'server_vault' && (
              <option value="workspace">Workspace (compartida)</option>
            )}
          </select>
        </label>

        <label className="space-y-1 text-xs font-medium text-[#475569]">
          <span>Etiqueta</span>
          <input
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Ej. OpenAI Personal"
            className="w-full rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs text-[#0F172A]"
          />
        </label>

        <label className="space-y-1 text-xs font-medium text-[#475569] md:col-span-1 lg:col-span-2">
          <span>API Key (nunca se vuelve a mostrar en texto plano)</span>
          <input
            type="password"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder="sk-..."
            autoComplete="off"
            className="w-full rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 font-mono text-xs text-[#0F172A]"
          />
        </label>

        <div className="flex items-center gap-3 md:col-span-2 lg:col-span-3">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-medium text-white hover:bg-[#1D4ED8] disabled:opacity-50"
          >
            <Lock className="h-3.5 w-3.5" />
            {saving ? 'Guardando…' : 'Guardar de forma segura'}
          </button>
          {error && <span className="text-xs text-[#DC2626]">{error}</span>}
        </div>
      </form>

      <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[#475569]">
            <tr>
              <th className="px-4 py-2.5 font-medium">Etiqueta</th>
              <th className="px-4 py-2.5 font-medium">Proveedor</th>
              <th className="px-4 py-2.5 font-medium">Modo</th>
              <th className="px-4 py-2.5 font-medium">Ámbito</th>
              <th className="px-4 py-2.5 font-medium">Vista segura</th>
              <th className="px-4 py-2.5 font-medium text-right">Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E2E8F0]">
            {keys.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-[#475569]">
                  <KeyRound className="mx-auto mb-2 h-5 w-5 text-[#94A3B8]" />
                  Aún no hay API keys registradas.
                </td>
              </tr>
            ) : (
              keys.map((k) => (
                <tr key={k.id}>
                  <td className="px-4 py-2.5 font-medium text-[#0F172A]">{k.label}</td>
                  <td className="px-4 py-2.5 uppercase text-[#475569]">{k.provider}</td>
                  <td className="px-4 py-2.5 text-[#475569]">
                    {k.storageMode === 'server_vault'
                      ? 'Servidor cifrado'
                      : 'Solo local Keychain'}
                  </td>
                  <td className="px-4 py-2.5 text-[#475569]">{k.scope}</td>
                  <td className="px-4 py-2.5 font-mono text-[#0F172A]">{k.maskedPreview}</td>
                  <td className="px-4 py-2.5 text-right">
                    <button
                      type="button"
                      onClick={() => handleDelete(k)}
                      className="inline-flex items-center gap-1 rounded border border-[#E2E8F0] px-2 py-1 text-[11px] text-[#DC2626] hover:bg-[#FEF2F2]"
                    >
                      <Trash2 className="h-3 w-3" />
                      Eliminar
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
