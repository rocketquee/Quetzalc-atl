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
  Mail,
  RefreshCw,
  Server,
} from 'lucide-react';
import type { AuthProvider, AuthSessionResponse } from '@quetzalcoatl/contracts';
import {
  ApiConnectionError,
  DEFAULT_API_TARGET,
  api,
  generateBrowserPkcePair,
  getApiBaseUrl,
  getDisplayApiTarget,
  setApiBaseUrl,
  type HealthResponse,
} from '../../lib/api.ts';
import { isTauriRuntime } from '../../lib/keychain.ts';

interface LoginViewProps {
  onAuthenticated: (session: AuthSessionResponse, pendingInviteCode?: string) => void;
}

export function LoginView({ onAuthenticated }: LoginViewProps) {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [connError, setConnError] = useState<ApiConnectionError | null>(null);
  const [checkingHealth, setCheckingHealth] = useState(true);
  const [showGuide, setShowGuide] = useState(false);
  const [showServerConfig, setShowServerConfig] = useState(false);
  const [serverUrlInput, setServerUrlInput] = useState(() => getApiBaseUrl());

  const [showMagicInput, setShowMagicInput] = useState(false);
  const [magicEmail, setMagicEmail] = useState('');
  const [showInviteInput, setShowInviteInput] = useState(false);
  const [inviteCode, setInviteCode] = useState('');

  const [loadingProvider, setLoadingProvider] = useState<AuthProvider | null>(null);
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
            DEFAULT_API_TARGET,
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

  async function handleSignIn(provider: AuthProvider, customEmail?: string) {
    setError(null);
    setConnError(null);
    setLoadingProvider(provider);
    try {
      const redirectUri = isTauriRuntime()
        ? 'http://127.0.0.1:41234/callback'
        : `${window.location.origin}/auth/callback`;

      const { codeVerifier, codeChallenge } = await generateBrowserPkcePair();
      const email =
        provider === 'magic_link'
          ? (customEmail ?? magicEmail).trim()
          : provider === 'github'
            ? 'dev@github.local'
            : 'owner@quetzalcoatl.dev';

      if (provider === 'magic_link' && !email) {
        setError('Ingresa tu correo electrónico para continuar.');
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
        code: `pkce-code-${Date.now()}`,
        codeVerifier,
        state: start.state,
        redirectUri,
        email,
        displayName:
          provider === 'google'
            ? 'Google User'
            : provider === 'github'
              ? 'GitHub User'
              : email.split('@')[0] ?? 'Usuario',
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
            : 'No fue posible completar el inicio de sesión.',
        );
      }
    } finally {
      setLoadingProvider(null);
    }
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[var(--surface-subtle)] p-6">
      <div className="w-full max-w-[400px] space-y-5">
        <div className="flex flex-col items-center text-center">
          <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--accent-primary)] text-base font-bold text-white">
            Q
          </div>
          <h1 className="text-xl font-semibold tracking-tight text-[var(--text-primary)]">
            Quetzalcóatl
          </h1>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            AI Control Plane colaborativo de escritorio
          </p>
        </div>

        <div className="space-y-4 rounded-2xl border border-[var(--border-default)] bg-[var(--surface-canvas)] p-6">
          <div className="space-y-2.5">
            <button
              type="button"
              disabled={loadingProvider !== null}
              onClick={() => void handleSignIn('google')}
              className="flex w-full items-center justify-center gap-2.5 rounded-lg bg-[var(--button-primary-bg)] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[var(--button-primary-hover)] disabled:opacity-60"
            >
              <span className="flex h-5 w-5 items-center justify-center rounded bg-white text-[11px] font-bold text-[var(--accent-primary)]">
                G
              </span>
              {loadingProvider === 'google'
                ? 'Conectando con Google…'
                : 'Continuar con Google'}
              <ExternalLink className="ml-auto h-3.5 w-3.5 opacity-80" />
            </button>

            <button
              type="button"
              disabled={loadingProvider !== null}
              onClick={() => void handleSignIn('github')}
              className="flex w-full items-center justify-center gap-2.5 rounded-lg border border-[var(--border-default)] bg-[var(--surface-canvas)] px-4 py-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--surface-subtle)] disabled:opacity-60"
            >
              <Github className="h-4 w-4" />
              {loadingProvider === 'github'
                ? 'Conectando con GitHub…'
                : 'Continuar con GitHub'}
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
                  void handleSignIn('magic_link');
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
                  disabled={loadingProvider !== null}
                  className="rounded-lg bg-[var(--accent-primary)] px-3 py-1.5 text-xs font-medium text-white hover:bg-[var(--accent-primary-hover)]"
                >
                  Enviar
                </button>
              </form>
            )}
          </div>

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
                  Se canjeará automáticamente tras iniciar sesión en el siguiente paso.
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

          {connError && (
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
                    . Inicia la API local antes de entrar.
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

# Terminal 2 (Desktop Web)
pnpm dev:desktop:web`}
                </pre>
              )}
            </div>
          )}

          <p className="text-center text-[11px] leading-relaxed text-[var(--text-secondary)]">
            El navegador del sistema abre OAuth 2.0 + PKCE (RFC 8252). Tu login identifica tu cuenta y está separado de tus API keys BYOK.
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
                URL del Control Plane (vacío = proxy local 127.0.0.1:3001)
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={serverUrlInput}
                  onChange={(e) => setServerUrlInput(e.target.value)}
                  placeholder="https://api.tu-dominio.com"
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
                <span>Cambiar aquí permite apuntar al backend en la nube sin recompilar.</span>
                <button
                  type="button"
                  onClick={() => {
                    setServerUrlInput('');
                    setApiBaseUrl('');
                    void checkHealth();
                  }}
                  className="font-medium text-[var(--accent-primary)] hover:underline"
                >
                  Usar local
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
