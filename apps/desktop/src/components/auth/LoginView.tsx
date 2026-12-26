import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Github,
  KeyRound,
  Loader2,
  Mail,
  RefreshCw,
  Server,
  X,
} from 'lucide-react';
import type { AuthProvider, AuthSessionResponse } from '@quetzalcoatl/contracts';
import {
  ApiConnectionError,
  DEFAULT_API_TARGET,
  api,
  generateBrowserPkcePair,
  getApiBaseUrl,
  getDisplayApiTarget,
  getServerWakeState,
  onServerWakeState,
  setApiBaseUrl,
  type HealthResponse,
  type ServerWakeState,
} from '../../lib/api.ts';
import { QuetzalcoatlLogo } from '../brand/BrandMarks.tsx';
import { isTauriRuntime } from '../../lib/keychain.ts';
import {
  cancelDesktopOAuth,
  openBrowserAndWaitCallback,
  reserveDesktopLoopback,
} from '../../lib/oauth-native.ts';

const WEB_PKCE_STORAGE_KEY = 'quetzalcoatl.pendingOAuth';

interface PendingWebOAuth {
  provider: AuthProvider;
  state: string;
  codeVerifier: string;
  redirectUri: string;
  pendingInviteCode?: string;
}

interface LoginViewProps {
  onAuthenticated: (
    session: AuthSessionResponse,
    pendingInviteCode?: string,
  ) => void;
}

export function LoginView({ onAuthenticated }: LoginViewProps) {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [connError, setConnError] = useState<ApiConnectionError | null>(null);
  const [checkingHealth, setCheckingHealth] = useState(true);
  const [wakeState, setWakeState] = useState<ServerWakeState>(() =>
    getServerWakeState(),
  );
  const [showGuide, setShowGuide] = useState(false);
  const [showServerConfig, setShowServerConfig] = useState(false);
  const [serverUrlInput, setServerUrlInput] = useState(() => getApiBaseUrl());

  const [showMagicInput, setShowMagicInput] = useState(false);
  const [magicEmail, setMagicEmail] = useState('');
  const [showInviteInput, setShowInviteInput] = useState(false);
  const [inviteCode, setInviteCode] = useState('');

  const [waitingProvider, setWaitingProvider] = useState<AuthProvider | null>(
    null,
  );
  const [loadingDev, setLoadingDev] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const checkHealth = useCallback(async () => {
    setCheckingHealth(true);
    setConnError(null);
    try {
      const h = await api.health();
      setHealth(h);
    } catch (err) {
      setHealth(null);
      if (err instanceof ApiConnectionError) {
        setConnError(err);
      } else {
        setConnError(
          new ApiConnectionError(
            getDisplayApiTarget(),
            err instanceof Error ? err.message : 'Error de red',
          ),
        );
      }
    } finally {
      setCheckingHealth(false);
    }
  }, []);

  useEffect(() => {
    void checkHealth();
  }, [checkHealth]);

  useEffect(() => {
    return onServerWakeState(setWakeState);
  }, []);

  // Handle OAuth callback redirect when running in Vite web preview (not Tauri native)
  useEffect(() => {
    if (isTauriRuntime()) return;
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    const returnedState = params.get('state');
    const oauthErr = params.get('error');
    if (!code && !oauthErr) return;

    const rawPending = window.sessionStorage.getItem(WEB_PKCE_STORAGE_KEY);
    window.sessionStorage.removeItem(WEB_PKCE_STORAGE_KEY);
    window.history.replaceState({}, document.title, '/');

    if (oauthErr) {
      setError(`El proveedor canceló o rechazó el acceso (${oauthErr}).`);
      return;
    }
    if (!rawPending || !code || !returnedState) {
      setError('No se encontró una sesión OAuth pendiente válida.');
      return;
    }

    const pending = JSON.parse(rawPending) as PendingWebOAuth;
    if (pending.state !== returnedState) {
      setError('El parámetro state de OAuth no coincide (protección CSRF).');
      return;
    }

    setWaitingProvider(pending.provider);
    api
      .pkceExchange({
        provider: pending.provider,
        code,
        codeVerifier: pending.codeVerifier,
        state: pending.state,
        redirectUri: pending.redirectUri,
      })
      .then((session) => {
        onAuthenticated(session, pending.pendingInviteCode);
      })
      .catch((err) => {
        if (err instanceof ApiConnectionError) {
          setConnError(err);
        } else {
          setError(
            err instanceof Error
              ? err.message
              : 'No se pudo intercambiar el código OAuth.',
          );
        }
      })
      .finally(() => setWaitingProvider(null));
  }, [onAuthenticated]);

  const googleConfigured = Boolean(health?.oauthProviders?.google);
  const githubConfigured = Boolean(health?.oauthProviders?.github);
  const devAuthEnabled = Boolean(health?.allowDevAuth);

  async function handleCancelOAuth() {
    if (isTauriRuntime()) {
      await cancelDesktopOAuth().catch(() => {});
    }
    setWaitingProvider(null);
    setError('Inicio de sesión cancelado por el usuario.');
  }

  async function handleRealOAuth(provider: 'google' | 'github') {
    setError(null);
    setConnError(null);

    const isConfigured =
      provider === 'google' ? googleConfigured : githubConfigured;
    if (!isConfigured) {
      const vars =
        provider === 'google'
          ? 'GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET'
          : 'GITHUB_CLIENT_ID y GITHUB_CLIENT_SECRET';
      setError(
        `${provider === 'google' ? 'Google' : 'GitHub'} OAuth aún no está configurado en el backend (${vars} en apps/api/.env). Consulta docs/DEPLOY_ONLINE.md.${devAuthEnabled ? ' También puedes usar "Entrar en modo dev local" abajo.' : ''}`,
      );
      return;
    }

    setWaitingProvider(provider);
    const cleanedInvite = inviteCode.trim()
      ? inviteCode.trim().toUpperCase()
      : undefined;

    try {
      const { codeVerifier, codeChallenge } = await generateBrowserPkcePair();

      if (isTauriRuntime()) {
        // Desktop native flow: reserve loopback socket, open OS default browser, wait asynchronously
        const { redirectUri } = await reserveDesktopLoopback();
        const start = await api.pkceStart({
          provider,
          redirectUri,
          codeChallenge,
        });
        const callback = await openBrowserAndWaitCallback(
          start.authorizationUrl,
        );

        if (callback.error) {
          throw new Error(
            `El proveedor canceló o rechazó el acceso (${callback.error}).`,
          );
        }
        if (!callback.code || !callback.state) {
          throw new Error('No se recibió el código de autorización del navegador.');
        }
        if (callback.state !== start.state) {
          throw new Error(
            'El parámetro state recibido no coincide (protección CSRF).',
          );
        }

        const session = await api.pkceExchange({
          provider,
          code: callback.code,
          codeVerifier,
          state: start.state,
          redirectUri,
        });
        onAuthenticated(session, cleanedInvite);
      } else {
        // Web preview flow: redirect browser to authorizationUrl and complete on /auth/callback
        const redirectUri = `${window.location.origin}/auth/callback`;
        const start = await api.pkceStart({
          provider,
          redirectUri,
          codeChallenge,
        });
        const pending: PendingWebOAuth = {
          provider,
          state: start.state,
          codeVerifier,
          redirectUri,
          pendingInviteCode: cleanedInvite,
        };
        window.sessionStorage.setItem(
          WEB_PKCE_STORAGE_KEY,
          JSON.stringify(pending),
        );
        window.location.assign(start.authorizationUrl);
      }
    } catch (err) {
      if (err instanceof ApiConnectionError) {
        setConnError(err);
      } else if (err === 'oauth_cancelled' || (err instanceof Error && err.message === 'oauth_cancelled')) {
        setError('Inicio de sesión cancelado.');
      } else if (err === 'oauth_timeout' || (err instanceof Error && err.message === 'oauth_timeout')) {
        setError('Se agotó el tiempo esperando confirmación en el navegador.');
      } else {
        setError(
          err instanceof Error
            ? err.message
            : 'No fue posible completar el inicio de sesión.',
        );
      }
    } finally {
      if (isTauriRuntime()) {
        setWaitingProvider(null);
      }
    }
  }

  async function handleDevSignIn(provider: AuthProvider = 'google', emailOverride?: string) {
    setError(null);
    setConnError(null);
    setLoadingDev(true);
    try {
      const { codeVerifier, codeChallenge } = await generateBrowserPkcePair();
      const redirectUri = 'http://127.0.0.1:41234/callback';
      const email =
        emailOverride?.trim() ||
        (provider === 'magic_link'
          ? magicEmail.trim()
          : 'owner@quetzalcoatl.dev');
      if (!email) {
        setError('Ingresa un correo electrónico.');
        return;
      }

      const start = await api.pkceStart({
        provider,
        redirectUri,
        codeChallenge: provider === 'magic_link' ? undefined : codeChallenge,
        email,
      });

      const session = await api.pkceExchange({
        provider,
        code: `dev-code-${Date.now()}`,
        codeVerifier,
        state: start.state,
        redirectUri,
        email,
        displayName: email.split('@')[0] ?? 'Dev User',
      });
      onAuthenticated(
        session,
        inviteCode.trim() ? inviteCode.trim().toUpperCase() : undefined,
      );
    } catch (err) {
      if (err instanceof ApiConnectionError) {
        setConnError(err);
      } else {
        setError(
          err instanceof Error
            ? err.message
            : 'No se pudo iniciar sesión en modo dev.',
        );
      }
    } finally {
      setLoadingDev(false);
    }
  }

  return (
    <div className="qtz-atmosphere flex min-h-screen flex-col items-center justify-center p-6">
      <div className="w-full max-w-[420px] space-y-5">
        <div className="flex flex-col items-center text-center">
          <QuetzalcoatlLogo className="mb-3 h-16 w-16 shadow-[0_14px_32px_-12px_rgba(13,148,136,0.4)]" variant="light" />
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            Quetzalcóatl
          </h1>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            AI Control Plane colaborativo de escritorio (Tauri v2)
          </p>
        </div>

        <div className="qtz-glass-card space-y-4 rounded-2xl p-6">
          {waitingProvider ? (
            <div className="space-y-4 py-3 text-center">
              <Loader2 className="mx-auto h-7 w-7 animate-spin text-[var(--accent-primary)]" />
              <div className="space-y-1">
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  Esperando confirmación en tu navegador…
                </h2>
                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                  Elige tu cuenta de{' '}
                  <strong>
                    {waitingProvider === 'google' ? 'Google' : 'GitHub'}
                  </strong>{' '}
                  en el navegador del sistema. Nunca pedimos tu contraseña dentro de la app.
                </p>
              </div>
              <div className="flex items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => void handleCancelOAuth()}
                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-default)] bg-[var(--surface-canvas)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-subtle)]"
                >
                  <X className="h-3.5 w-3.5" />
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void handleRealOAuth(
                      waitingProvider === 'github' ? 'github' : 'google',
                    )
                  }
                  className="inline-flex items-center gap-1 rounded-lg bg-[var(--button-primary-bg)] px-3 py-1.5 text-xs font-medium text-white hover:bg-[var(--button-primary-hover)]"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Reintentar
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-2.5">
              <button
                type="button"
                disabled={loadingDev}
                onClick={() => void handleRealOAuth('google')}
                className="flex w-full items-center justify-center gap-2.5 rounded-lg bg-[var(--button-primary-bg)] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[var(--button-primary-hover)] disabled:opacity-60"
              >
                <span className="flex h-5 w-5 items-center justify-center rounded bg-white text-[11px] font-bold text-[var(--accent-primary)]">
                  G
                </span>
                Continuar con Google
                <ExternalLink className="ml-auto h-3.5 w-3.5 opacity-80" />
              </button>

              <button
                type="button"
                disabled={loadingDev}
                onClick={() => void handleRealOAuth('github')}
                className="flex w-full items-center justify-center gap-2.5 rounded-lg border border-[var(--border-default)] bg-[var(--surface-canvas)] px-4 py-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--surface-subtle)] disabled:opacity-60"
              >
                <Github className="h-4 w-4" />
                Continuar con GitHub
                <ExternalLink className="ml-auto h-3 w-3 opacity-60" />
              </button>

              <button
                type="button"
                onClick={() => setShowMagicInput((prev) => !prev)}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--surface-canvas)] px-4 py-2 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--text-primary)]"
              >
                <Mail className="h-3.5 w-3.5" />
                Continuar con correo (Magic Link)
              </button>

              {showMagicInput && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (devAuthEnabled) {
                      void handleDevSignIn('magic_link', magicEmail);
                    } else {
                      setError(
                        'Magic Link requiere configurar un proveedor SMTP en producción.',
                      );
                    }
                  }}
                  className="flex gap-2 pt-1"
                >
                  <input
                    type="email"
                    required
                    value={magicEmail}
                    onChange={(e) => setMagicEmail(e.target.value)}
                    placeholder="tu@correo.com"
                    className="flex-1 rounded-lg border border-[var(--border-default)] bg-[var(--surface-subtle)] px-3 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={loadingDev}
                    className="rounded-lg bg-[var(--accent-primary)] px-3 py-1.5 text-xs font-medium text-white hover:bg-[var(--accent-primary-hover)]"
                  >
                    Enviar
                  </button>
                </form>
              )}
            </div>
          )}

          {devAuthEnabled && !googleConfigured && !waitingProvider && (
            <div className="space-y-2 rounded-lg border border-[var(--border-default)] bg-[var(--surface-subtle)] p-3">
              <div className="text-[11px] font-medium text-[var(--text-primary)]">
                Modo desarrollo local (OAuth no configurado)
              </div>
              <p className="text-[10px] leading-relaxed text-[var(--text-secondary)]">
                Configura <code>GOOGLE_CLIENT_ID</code> y{' '}
                <code>GOOGLE_CLIENT_SECRET</code> en <code>apps/api/.env</code> para abrir el selector real de Google en tu navegador.
              </p>
              <button
                type="button"
                disabled={loadingDev}
                onClick={() => void handleDevSignIn('google')}
                className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--surface-canvas)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)] disabled:opacity-60"
              >
                {loadingDev ? 'Entrando…' : 'Entrar en modo dev local (ALLOW_DEV_AUTH)'}
              </button>
            </div>
          )}

          <div className="border-t border-[var(--border-default)] pt-3">
            <button
              type="button"
              onClick={() => setShowInviteInput((prev) => !prev)}
              className="flex w-full items-center justify-between text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--accent-primary)]"
            >
              <span className="inline-flex items-center gap-1.5">
                <KeyRound className="h-3.5 w-3.5" />
                Tengo un código de invitación (QTZ-XXXX-XXXX)
              </span>
              {showInviteInput ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
            </button>
            {showInviteInput && (
              <div className="mt-2 space-y-1">
                <input
                  type="text"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                  placeholder="QTZ-XXXX-XXXX"
                  className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--surface-subtle)] px-3 py-1.5 font-mono text-xs text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                />
                <p className="text-[10px] text-[var(--text-secondary)]">
                  Se canjeará automáticamente tras completar tu sesión en el navegador.
                </p>
              </div>
            )}
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-[var(--status-fail-border)] bg-[var(--status-fail-bg)] p-2.5 text-xs text-[var(--status-fail)]">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {wakeState.status === 'waking' && (
            <div className="space-y-2.5 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3 text-xs text-[#92400E]">
              <div className="flex items-start gap-2">
                <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-[#D97706]" />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="font-semibold text-[#78350F]">
                    Despertando servidor en Render...
                  </div>
                  <p className="text-[11px] leading-relaxed">
                    Intento {wakeState.attempt}/{wakeState.maxAttempts} · reintento automático en{' '}
                    <span className="font-mono font-semibold tabular-nums">
                      {wakeState.nextRetryInSec}s
                    </span>
                    . El primer arranque puede tardar unos segundos.
                  </p>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#FDE68A]/70">
                    <div
                      className="h-full rounded-full bg-[#F59E0B] transition-all duration-500"
                      style={{
                        width: `${Math.min(100, Math.round((wakeState.attempt / Math.max(1, wakeState.maxAttempts)) * 100))}%`,
                      }}
                    />
                  </div>
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => void checkHealth()}
                  className="inline-flex items-center gap-1 rounded-md border border-[#FDE68A] bg-white px-2.5 py-1 text-[11px] font-medium text-[#78350F] hover:bg-[#FEF3C7]"
                >
                  <RefreshCw className="h-3 w-3" />
                  Reintentar ahora
                </button>
              </div>
            </div>
          )}

          {connError && wakeState.status !== 'waking' && (
            <div className="space-y-2 rounded-lg border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] p-3 text-xs text-[var(--status-warn-text)]">
              <div className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-warn)]" />
                <div className="space-y-1">
                  <div className="font-semibold">Control Plane no disponible</div>
                  <p className="text-[11px] leading-relaxed">
                    No hubo respuesta de{' '}
                    <code className="rounded bg-white/80 px-1 py-0.5 font-mono text-[10px]">
                      {connError.targetUrl}
                    </code>
                    . Verifica el estado del servidor o cambia la URL en «Servidor API».
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={() => void checkHealth()}
                  className="inline-flex items-center gap-1 rounded-md border border-[var(--status-warn-border)] bg-white px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--surface-subtle)]"
                >
                  <RefreshCw className="h-3 w-3" />
                  Reintentar
                </button>
                <button
                  type="button"
                  onClick={() => setShowGuide((prev) => !prev)}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent-primary)] hover:underline"
                >
                  <BookOpen className="h-3 w-3" />
                  Guía de arranque local
                </button>
              </div>
              {showGuide && (
                <pre className="overflow-x-auto rounded border border-[var(--border-default)] bg-white p-2 font-mono text-[10px] text-[var(--text-primary)]">
{`# Terminal 1 (API local)
pnpm dev:api

# Terminal 2 (App nativa Tauri v2)
pnpm dev:desktop`}
                </pre>
              )}
            </div>
          )}

          <p className="text-center text-[11px] leading-relaxed text-[var(--text-secondary)]">
            OAuth 2.0 + PKCE (RFC 8252) con <code>prompt=select_account</code> en el navegador del sistema. Tu <code>refresh_token</code> se guarda en el OS Keychain y tu login es independiente de las API keys BYOK.
          </p>
        </div>

        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-center gap-2 text-[11px] text-[var(--text-secondary)]">
            {checkingHealth ? (
              <span>Verificando Control Plane…</span>
            ) : health ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--status-pass-border)] bg-[var(--status-pass-bg)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--status-pass)]">
                <CheckCircle2 className="h-3 w-3" />
                API conectada · {getDisplayApiTarget()} ({health.storeMode})
                {googleConfigured ? ' · Google OAuth OK' : ''}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--status-warn-text)]">
                API desconectada · Esperando backend
              </span>
            )}
            <button
              type="button"
              onClick={() => setShowServerConfig((prev) => !prev)}
              className="inline-flex items-center gap-1 rounded-full border border-[var(--border-default)] bg-[var(--surface-canvas)] px-2.5 py-0.5 text-[11px] text-[var(--text-secondary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)]"
            >
              <Server className="h-3 w-3" />
              Servidor API
            </button>
          </div>

          {showServerConfig && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setApiBaseUrl(serverUrlInput);
                void checkHealth();
              }}
              className="space-y-2 rounded-xl border border-[var(--border-default)] bg-[var(--surface-canvas)] p-3"
            >
              <div className="text-[11px] font-medium text-[var(--text-primary)]">
                URL del Control Plane (vacío = predeterminado: {DEFAULT_API_TARGET})
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={serverUrlInput}
                  onChange={(e) => setServerUrlInput(e.target.value)}
                  placeholder="https://quetzalc-atl.onrender.com"
                  className="flex-1 rounded-lg border border-[var(--border-default)] bg-[var(--surface-subtle)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-[var(--button-primary-bg)] px-3 py-1.5 text-[11px] font-medium text-white"
                >
                  Conectar
                </button>
              </div>
              <div className="flex items-center justify-between text-[10px] text-[var(--text-secondary)]">
                <span>Permite apuntar al backend en línea sin recompilar.</span>
                <button
                  type="button"
                  onClick={() => {
                    setServerUrlInput('');
                    setApiBaseUrl('');
                    void checkHealth();
                  }}
                  className="font-medium text-[var(--accent-primary)] hover:underline"
                >
                  Usar predeterminado
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
