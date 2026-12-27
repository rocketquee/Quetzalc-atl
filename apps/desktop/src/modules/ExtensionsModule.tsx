import { useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Unplug,
} from 'lucide-react';
import {
  GOOGLE_WORKSPACE_SCOPE_PRESETS,
  type IntegrationProvider,
  type UserIntegrationSummary,
} from '@quetzalcoatl/contracts';
import { api, generateBrowserPkcePair } from '../lib/api.ts';
import { BrandIcon, type BrandId } from '../components/brand/BrandIcon.tsx';
import { isTauriRuntime } from '../lib/keychain.ts';
import {
  openBrowserAndWaitCallback,
  reserveDesktopLoopback,
} from '../lib/oauth-native.ts';

interface Props {
  workspaceId: string;
  token: string;
  integrations: UserIntegrationSummary[];
  googleOAuthConfigured: boolean;
  onRefresh: () => Promise<void>;
}

const PROVIDER_META: Record<
  IntegrationProvider,
  {
    name: string;
    subtitle: string;
    hint: string;
    placeholder: string;
  }
> = {
  google_workspace: {
    name: 'Google Workspace',
    subtitle: 'Gmail, Google Drive, Docs/Sheets y Calendar',
    hint: 'Autorización incremental independiente del login básico.',
    placeholder: '',
  },
  github: {
    name: 'GitHub',
    subtitle: 'Repositorios, issues y creación directa de tickets',
    hint: 'Personal Access Token (classic o fine-grained).',
    placeholder: 'Token de acceso de GitHub',
  },
  notion: {
    name: 'Notion',
    subtitle: 'Búsqueda de páginas, bases de datos y lectura de bloques',
    hint: 'Internal Integration Token con acceso a tus páginas.',
    placeholder: 'Token de integración de Notion',
  },
  slack: {
    name: 'Slack',
    subtitle: 'Listado de canales y envío de mensajes',
    hint: 'Bot User OAuth Token con scopes channels:read y chat:write.',
    placeholder: 'Bot Token de Slack',
  },
};

export function ExtensionsModule({
  workspaceId,
  token,
  integrations,
  googleOAuthConfigured,
  onRefresh,
}: Props) {
  const [selectedScopes, setSelectedScopes] = useState<string[]>(() =>
    GOOGLE_WORKSPACE_SCOPE_PRESETS.map((p) => p.scope),
  );
  const [draftCreds, setDraftCreds] = useState<Record<string, string>>({});
  const [busyProvider, setBusyProvider] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<
    Record<string, { ok: boolean; message: string }>
  >({});
  const [error, setError] = useState<string | null>(null);

  const byProvider = new Map<IntegrationProvider, UserIntegrationSummary>(
    integrations.map((i) => [i.provider, i]),
  );

  function toggleScope(scope: string) {
    setSelectedScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope],
    );
  }

  async function handleConnectGoogle() {
    setError(null);
    if (!googleOAuthConfigured) {
      setError(
        'Configura GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET en el backend para habilitar Google Workspace.',
      );
      return;
    }
    if (!isTauriRuntime()) {
      setError(
        'La conexión OAuth incremental de Google usa el loopback local en la app de escritorio (Tauri v2).',
      );
      return;
    }
    setBusyProvider('google_workspace');
    try {
      const { codeVerifier, codeChallenge } = await generateBrowserPkcePair();
      const { redirectUri } = await reserveDesktopLoopback();
      const start = await api.startGoogleIntegration(token, {
        workspaceId,
        redirectUri,
        codeChallenge,
        scopes: selectedScopes,
      });
      const callback = await openBrowserAndWaitCallback(start.authorizationUrl);
      if (callback.error) {
        throw new Error(`Acceso cancelado (${callback.error}).`);
      }
      if (!callback.code || callback.state !== start.state) {
        throw new Error('Callback OAuth inválido o expirado.');
      }
      await api.completeGoogleIntegration(token, {
        workspaceId,
        code: callback.code,
        codeVerifier,
        state: start.state,
        redirectUri,
      });
      setTestResults((prev) => ({
        ...prev,
        google_workspace: {
          ok: true,
          message: 'Google Workspace conectado y cifrado correctamente.',
        },
      }));
      await onRefresh();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'No se pudo conectar Google Workspace.',
      );
    } finally {
      setBusyProvider(null);
    }
  }

  async function handleConnectToken(
    provider: Exclude<IntegrationProvider, 'google_workspace'>,
  ) {
    const credential = (draftCreds[provider] ?? '').trim();
    if (credential.length < 8) {
      setError('Ingresa un token válido antes de conectar.');
      return;
    }
    setError(null);
    setBusyProvider(provider);
    try {
      await api.connectTokenIntegration(provider, token, {
        workspaceId,
        credential,
      });
      setDraftCreds((prev) => ({ ...prev, [provider]: '' }));
      setTestResults((prev) => ({
        ...prev,
        [provider]: {
          ok: true,
          message: `${PROVIDER_META[provider].name} validado en vivo y guardado cifrado.`,
        },
      }));
      await onRefresh();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : `No se pudo validar ${PROVIDER_META[provider].name}.`,
      );
    } finally {
      setBusyProvider(null);
    }
  }

  async function handleDisconnect(provider: IntegrationProvider) {
    setError(null);
    setBusyProvider(provider);
    try {
      await api.disconnectIntegration(provider, workspaceId, token);
      setTestResults((prev) => {
        const copy = { ...prev };
        delete copy[provider];
        return copy;
      });
      await onRefresh();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'No se pudo desconectar la extensión.',
      );
    } finally {
      setBusyProvider(null);
    }
  }

  async function handleTest(provider: IntegrationProvider) {
    setError(null);
    setBusyProvider(`test-${provider}`);
    try {
      const res = await api.executeIntegrationAction(provider, token, {
        workspaceId,
        action: 'test',
        params: {},
      });
      setTestResults((prev) => ({
        ...prev,
        [provider]: { ok: true, message: res.summary },
      }));
    } catch (err) {
      setTestResults((prev) => ({
        ...prev,
        [provider]: {
          ok: false,
          message:
            err instanceof Error ? err.message : 'Falló la prueba de conexión.',
        },
      }));
    } finally {
      setBusyProvider(null);
    }
  }

  return (
    <div className="qtz-enter h-full overflow-y-auto px-6 py-6">
      <div className="mx-auto max-w-[1280px] space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-[24px] font-semibold tracking-tight text-[#0A1210]">
              Extensiones e integraciones
            </h1>
            <p className="mt-1 text-[13px] text-[#43565C]">
              Conecta Google Workspace, GitHub, Notion y Slack con tokens cifrados (AES-256-GCM) por usuario y úsalos desde el Chat.
            </p>
          </div>
          <div className="inline-flex items-center gap-1.5 rounded-full border border-[#B8DADA] bg-[#EFF7F6] px-3 py-1 text-[11.5px] font-medium text-[#0B4747]">
            <ShieldCheck className="h-3.5 w-3.5" />
            OAuth incremental · Aislado por usuario
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-4 py-2.5 text-[12.5px] text-[#BE123C]">
            {error}
          </div>
        )}

        <div className="grid gap-5 lg:grid-cols-2">
          {(
            ['google_workspace', 'github', 'notion', 'slack'] as IntegrationProvider[]
          ).map((provider) => {
            const meta = PROVIDER_META[provider];
            const info = byProvider.get(provider);
            const connected = info?.status === 'connected';
            const testMsg = testResults[provider];

            return (
              <section
                key={provider}
                className="qtz-glass-card flex flex-col justify-between gap-4 rounded-2xl p-5"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <BrandIcon
                        brand={provider}
                        framed
                        size={22}
                        containerClassName="h-10 w-10 shrink-0"
                      />
                      <div>
                        <h2 className="font-display text-[15.5px] font-semibold text-[#0A1210]">
                          {meta.name}
                        </h2>
                        <p className="text-[12px] text-[#647980]">
                          {meta.subtitle}
                        </p>
                      </div>
                    </div>

                    <span
                      className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                        connected
                          ? 'border-[#B8DADA] bg-[#EFF7F6] text-[#0B4747]'
                          : 'border-[#E5E7EB] bg-white text-[#647980]'
                      }`}
                    >
                      {connected ? (
                        <CheckCircle2 className="h-3 w-3" />
                      ) : null}
                      {connected ? 'Conectado' : 'Desconectado'}
                    </span>
                  </div>

                  {connected && info?.accountLabel && (
                    <div className="rounded-xl border border-[#E5E7EB] bg-[#F8FAFA]/70 px-3 py-2 text-[12px] text-[#0A1210]">
                      Cuenta vinculada: <strong>{info.accountLabel}</strong>
                    </div>
                  )}

                  {provider === 'google_workspace' ? (
                    <div className="space-y-2">
                      <div className="text-[11.5px] font-medium text-[#43565C]">
                        Permisos incrementales a solicitar:
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {GOOGLE_WORKSPACE_SCOPE_PRESETS.map((preset) => {
                          const active = selectedScopes.includes(preset.scope);
                          const scopeBrand: BrandId = preset.id.startsWith('gmail')
                            ? 'gmail'
                            : preset.id.startsWith('drive')
                              ? 'google_drive'
                              : preset.id.startsWith('calendar')
                                ? 'google_calendar'
                                : preset.id.startsWith('docs')
                                  ? 'google_docs'
                                  : preset.id.startsWith('sheets')
                                    ? 'google_sheets'
                                    : 'google';
                          return (
                            <button
                              key={preset.id}
                              type="button"
                              onClick={() => toggleScope(preset.scope)}
                              className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors ${
                                active
                                  ? 'border-[#0F5C5C] bg-[#EFF7F6] text-[#0B4747]'
                                  : 'border-[#E5E7EB] bg-white text-[#647980]'
                              }`}
                            >
                              <BrandIcon brand={scopeBrand} size={14} />
                              {preset.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ) : (
                    !connected && (
                      <div className="space-y-1.5">
                        <p className="text-[11.5px] text-[#647980]">{meta.hint}</p>
                        <input
                          type="password"
                          value={draftCreds[provider] ?? ''}
                          onChange={(e) =>
                            setDraftCreds((prev) => ({
                              ...prev,
                              [provider]: e.target.value,
                            }))
                          }
                          placeholder={meta.placeholder}
                          className="h-9 w-full rounded-xl border border-[#E5E7EB] bg-white px-3 font-mono text-[12px] text-[#0A1210] focus:border-[#0F5C5C] focus:outline-none"
                        />
                      </div>
                    )
                  )}

                  {testMsg && (
                    <div
                      className={`rounded-lg border px-3 py-2 text-[11.5px] ${
                        testMsg.ok
                          ? 'border-[#B8DADA] bg-[#EFF7F6] text-[#0B4747]'
                          : 'border-[#FECDD3] bg-[#FFF1F2] text-[#BE123C]'
                      }`}
                    >
                      {testMsg.message}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#E5E7EB]/70 pt-3">
                  {connected && (
                    <>
                      <button
                        type="button"
                        disabled={busyProvider !== null}
                        onClick={() => void handleTest(provider)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 text-[11.5px] font-medium text-[#0A1210] hover:border-[#0F5C5C] disabled:opacity-50"
                      >
                        {busyProvider === `test-${provider}` ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="h-3.5 w-3.5" />
                        )}
                        Probar conexión
                      </button>
                      <button
                        type="button"
                        disabled={busyProvider !== null}
                        onClick={() => void handleDisconnect(provider)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#FECDD3] bg-[#FFF1F2] px-3 text-[11.5px] font-medium text-[#BE123C] hover:bg-[#FFE4E6] disabled:opacity-50"
                      >
                        <Unplug className="h-3.5 w-3.5" />
                        Desconectar
                      </button>
                    </>
                  )}

                  {provider === 'google_workspace' ? (
                    <button
                      type="button"
                      disabled={busyProvider !== null}
                      onClick={() => void handleConnectGoogle()}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#0F5C5C] px-3.5 text-[11.5px] font-medium text-white hover:bg-[#0B4747] disabled:opacity-50"
                    >
                      {busyProvider === 'google_workspace' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <ExternalLink className="h-3.5 w-3.5" />
                      )}
                      {connected ? 'Actualizar permisos' : 'Conectar con Google'}
                    </button>
                  ) : (
                    !connected && (
                      <button
                        type="button"
                        disabled={busyProvider !== null}
                        onClick={() =>
                          void handleConnectToken(
                            provider as Exclude<
                              IntegrationProvider,
                              'google_workspace'
                            >,
                          )
                        }
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#0F5C5C] px-3.5 text-[11.5px] font-medium text-white hover:bg-[#0B4747] disabled:opacity-50"
                      >
                        {busyProvider === provider && (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        )}
                        Validar y conectar
                      </button>
                    )
                  )}
                </div>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
