import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import type { AuthProvider, AuthSessionResponse } from '@quetzalcoatl/contracts';
import {
  ApiConnectionError,
  api,
  generateBrowserPkcePair,
  getServerWakeState,
  onServerWakeState,
  type HealthResponse,
  type ServerWakeState,
} from '../../lib/api.ts';
import { isTauriRuntime } from '../../lib/keychain.ts';
import {
  cancelDesktopOAuth,
  openBrowserAndWaitCallback,
  reserveDesktopLoopback,
} from '../../lib/oauth-native.ts';
import './LoginView.css';

const PENDING_AUTH_SLOT = 'qtz_pending_auth';

interface PendingWebOAuth {
  provider: AuthProvider;
  state: string;
  codeVerifier: string;
  redirectUri: string;
  pendingInviteCode?: string;
}

interface PendingEmailAuth {
  state: string;
  codeVerifier: string;
  redirectUri: string;
  email: string;
  displayName?: string;
}

interface LoginViewProps {
  onAuthenticated: (
    session: AuthSessionResponse,
    pendingInviteCode?: string,
  ) => void;
}

function formatInviteCode(raw: string): string {
  let clean = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (clean.startsWith('QTZ')) clean = clean.slice(3);
  const parts = clean.slice(0, 8).match(/.{1,4}/g);
  return parts ? `QTZ-${parts.join('-')}` : '';
}

function GoogleGlyph() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}

function GitHubGlyph() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2z" />
    </svg>
  );
}

export function LoginView({ onAuthenticated }: LoginViewProps) {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [connUnavailable, setConnUnavailable] = useState(false);
  const [wakeState, setWakeState] = useState<ServerWakeState>(() =>
    getServerWakeState(),
  );

  const [isSignUp, setIsSignUp] = useState(false);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteCode, setInviteCode] = useState('');

  const [step, setStep] = useState<'auth' | 'check'>('auth');
  const [otp, setOtp] = useState<string[]>(['', '', '', '', '', '']);
  const [cooldownSec, setCooldownSec] = useState(0);
  const [statusMsg, setStatusMsg] = useState('');
  const [statusIsError, setStatusIsError] = useState(false);
  const [emailSubmitting, setEmailSubmitting] = useState(false);
  const [pendingEmailAuth, setPendingEmailAuth] =
    useState<PendingEmailAuth | null>(null);

  const [waitingProvider, setWaitingProvider] = useState<AuthProvider | null>(
    null,
  );
  const [socialBusy, setSocialBusy] = useState<AuthProvider | null>(null);
  const [authError, setAuthError] = useState('');

  const emailRef = useRef<HTMLInputElement | null>(null);
  const inviteRef = useRef<HTMLInputElement | null>(null);
  const otpRefs = useRef<Array<HTMLInputElement | null>>([]);
  const cooldownRef = useRef<number | null>(null);

  const clearCooldown = useCallback(() => {
    if (cooldownRef.current !== null) {
      window.clearInterval(cooldownRef.current);
      cooldownRef.current = null;
    }
  }, []);

  const startCooldown = useCallback(() => {
    clearCooldown();
    setCooldownSec(30);
    cooldownRef.current = window.setInterval(() => {
      setCooldownSec((prev) => {
        if (prev <= 1) {
          clearCooldown();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  }, [clearCooldown]);

  useEffect(() => clearCooldown, [clearCooldown]);

  const checkHealth = useCallback(async () => {
    setConnUnavailable(false);
    try {
      const next = await api.health();
      setHealth(next);
    } catch {
      setHealth(null);
      setConnUnavailable(true);
    }
  }, []);

  useEffect(() => {
    void checkHealth();
  }, [checkHealth]);

  useEffect(() => {
    return onServerWakeState(setWakeState);
  }, []);

  // Handle redirect callback when previewed in a browser tab
  useEffect(() => {
    if (isTauriRuntime()) return;
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    const returnedState = params.get('state');
    const oauthErr = params.get('error');
    if (!code && !oauthErr) return;

    const rawPending = window.sessionStorage.getItem(PENDING_AUTH_SLOT);
    window.sessionStorage.removeItem(PENDING_AUTH_SLOT);
    window.history.replaceState({}, document.title, '/');

    if (oauthErr) {
      setAuthError('Se canceló el inicio de sesión.');
      return;
    }
    if (!rawPending || !code || !returnedState) {
      setAuthError('No pudimos completar tu acceso. Intenta de nuevo.');
      return;
    }

    const pending = JSON.parse(rawPending) as PendingWebOAuth;
    if (pending.state !== returnedState) {
      setAuthError('No pudimos validar tu sesión. Intenta de nuevo.');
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
      .catch(() => {
        setAuthError('No pudimos iniciar tu sesión. Intenta de nuevo.');
      })
      .finally(() => setWaitingProvider(null));
  }, [onAuthenticated]);

  const googleConfigured = Boolean(health?.oauthProviders?.google);
  const githubConfigured = Boolean(health?.oauthProviders?.github);
  const devAuthEnabled = Boolean(health?.allowDevAuth);

  const cleanedInvite = inviteCode.trim()
    ? inviteCode.trim().toUpperCase()
    : undefined;

  async function handleCancelWaiting() {
    if (isTauriRuntime()) {
      await cancelDesktopOAuth().catch(() => {});
    }
    setWaitingProvider(null);
    setSocialBusy(null);
    setAuthError('Inicio de sesión cancelado.');
  }

  async function handleSocial(provider: 'google' | 'github') {
    setAuthError('');
    setConnUnavailable(false);

    const isConfigured =
      provider === 'google' ? googleConfigured : githubConfigured;

    if (!isConfigured) {
      if (devAuthEnabled) {
        setSocialBusy(provider);
        try {
          const { codeVerifier, codeChallenge } = await generateBrowserPkcePair();
          const redirectUri = 'http://127.0.0.1:41234/callback';
          const targetEmail = email.trim() || 'owner@quetzalcoatl.dev';
          const start = await api.pkceStart({
            provider,
            redirectUri,
            codeChallenge,
            email: targetEmail,
          });
          const session = await api.pkceExchange({
            provider,
            code: `dev-${Date.now()}`,
            codeVerifier,
            state: start.state,
            redirectUri,
            email: targetEmail,
            displayName: fullName.trim() || targetEmail.split('@')[0] || 'Usuario',
          });
          onAuthenticated(session, cleanedInvite);
        } catch (err) {
          if (err instanceof ApiConnectionError) {
            setConnUnavailable(true);
          } else {
            setAuthError('No pudimos iniciar sesión en este momento.');
          }
        } finally {
          setSocialBusy(null);
        }
        return;
      }

      setAuthError(
        `El acceso con ${provider === 'google' ? 'Google' : 'GitHub'} no está disponible por el momento.`,
      );
      return;
    }

    setSocialBusy(provider);
    setWaitingProvider(provider);

    try {
      const { codeVerifier, codeChallenge } = await generateBrowserPkcePair();

      if (isTauriRuntime()) {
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
          throw new Error('cancelled');
        }
        if (!callback.code || !callback.state || callback.state !== start.state) {
          throw new Error('invalid_callback');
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
          PENDING_AUTH_SLOT,
          JSON.stringify(pending),
        );
        window.location.assign(start.authorizationUrl);
      }
    } catch (err) {
      if (err instanceof ApiConnectionError) {
        setConnUnavailable(true);
      } else if (
        err === 'oauth_cancelled' ||
        (err instanceof Error &&
          (err.message === 'oauth_cancelled' || err.message === 'cancelled'))
      ) {
        setAuthError('Inicio de sesión cancelado.');
      } else if (
        err === 'oauth_timeout' ||
        (err instanceof Error && err.message === 'oauth_timeout')
      ) {
        setAuthError('Se agotó el tiempo de espera. Intenta de nuevo.');
      } else {
        setAuthError('No pudimos completar el acceso. Intenta de nuevo.');
      }
    } finally {
      setSocialBusy(null);
      if (isTauriRuntime()) {
        setWaitingProvider(null);
      }
    }
  }

  async function requestEmailAccess(isResend: boolean): Promise<boolean> {
    const trimmedEmail = email.trim();
    if (!trimmedEmail) return false;

    setEmailSubmitting(true);
    setAuthError('');
    setStatusIsError(false);

    try {
      const { codeVerifier } = await generateBrowserPkcePair();
      const redirectUri = isTauriRuntime()
        ? 'http://127.0.0.1:41234/callback'
        : `${window.location.origin}/auth/callback`;

      const start = await api.pkceStart({
        provider: 'magic_link',
        redirectUri,
        email: trimmedEmail,
      });

      setPendingEmailAuth({
        state: start.state,
        codeVerifier,
        redirectUri,
        email: trimmedEmail,
        displayName: fullName.trim() || undefined,
      });
      setStatusMsg(isResend ? 'Te enviamos un correo nuevo.' : '');
      return true;
    } catch (err) {
      setPendingEmailAuth(null);
      if (err instanceof ApiConnectionError) {
        setConnUnavailable(true);
        if (isResend) {
          setStatusIsError(true);
          setStatusMsg('No pudimos contactar el servidor. Intenta en un momento.');
        } else {
          setAuthError('No pudimos contactar tu espacio. Intenta de nuevo.');
        }
      } else {
        const message =
          'El acceso por correo aún no está habilitado. Usa Google o GitHub mientras tanto.';
        if (isResend) {
          setStatusIsError(true);
          setStatusMsg(message);
        } else {
          setStatusMsg(message);
          setStatusIsError(false);
        }
      }
      return true;
    } finally {
      setEmailSubmitting(false);
    }
  }

  async function handleEmailSubmit(e: FormEvent) {
    e.preventDefault();
    if (!email.trim()) return;
    setOtp(['', '', '', '', '', '']);
    const proceed = await requestEmailAccess(false);
    if (!proceed) return;
    setStep('check');
    startCooldown();
    window.setTimeout(() => otpRefs.current[0]?.focus(), 30);
  }

  async function handleResend() {
    if (cooldownSec > 0) return;
    startCooldown();
    await requestEmailAccess(true);
  }

  function handleUseOtherEmail() {
    clearCooldown();
    setCooldownSec(0);
    setStep('auth');
    setStatusMsg('');
    setStatusIsError(false);
    window.setTimeout(() => emailRef.current?.focus(), 30);
  }

  async function completeOtp(digits: string) {
    if (!pendingEmailAuth) {
      setStatusIsError(false);
      setStatusMsg(
        'Abre el enlace enviado a tu correo o entra con Google o GitHub.',
      );
      return;
    }
    setStatusIsError(false);
    setStatusMsg('Código completo. Ya puedes volver a tu espacio.');
    try {
      const session = await api.pkceExchange({
        provider: 'magic_link',
        code: digits,
        codeVerifier: pendingEmailAuth.codeVerifier,
        state: pendingEmailAuth.state,
        redirectUri: pendingEmailAuth.redirectUri,
        email: pendingEmailAuth.email,
        displayName:
          pendingEmailAuth.displayName ||
          pendingEmailAuth.email.split('@')[0] ||
          'Usuario',
      });
      onAuthenticated(session, cleanedInvite);
    } catch {
      setStatusIsError(true);
      setStatusMsg('El código no es válido o expiró. Solicita un correo nuevo.');
    }
  }

  function fillOtp(rawText: string, startIndex: number) {
    const digits = rawText.replace(/\D/g, '').slice(0, 6 - startIndex);
    setOtp((prev) => {
      const next = [...prev];
      next[startIndex] = '';
      digits.split('').forEach((d, offset) => {
        next[startIndex + offset] = d;
      });
      if (next.every((v) => v.length === 1)) {
        void completeOtp(next.join(''));
      } else {
        setStatusMsg('');
        setStatusIsError(false);
      }
      return next;
    });
    if (digits.length > 0) {
      const target = Math.min(startIndex + digits.length, 5);
      otpRefs.current[target]?.focus();
    }
  }

  function handleOtpKeyDown(e: KeyboardEvent<HTMLInputElement>, idx: number) {
    if (e.key === 'Backspace' && !otp[idx] && idx > 0) {
      setOtp((prev) => {
        const next = [...prev];
        next[idx - 1] = '';
        return next;
      });
      otpRefs.current[idx - 1]?.focus();
    }
  }

  function handleOtpPaste(e: ClipboardEvent<HTMLInputElement>, idx: number) {
    e.preventDefault();
    fillOtp(e.clipboardData.getData('text'), idx);
  }

  function toggleInvite() {
    setInviteOpen((prev) => {
      const next = !prev;
      if (next) {
        window.setTimeout(() => inviteRef.current?.focus(), 20);
      }
      return next;
    });
  }

  const wakeProgressPct = Math.min(
    100,
    Math.round((wakeState.attempt / Math.max(1, wakeState.maxAttempts)) * 100),
  );

  return (
    <div className="qtz-login-root">
      <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
        <symbol id="qtz-iso" viewBox="0 0 64 64">
          <path
            d="M32 34a4 4 0 0 1 4-4 7 7 0 0 1 0 14 11 11 0 0 1-11-11 15 15 0 0 1 15-15 19 19 0 0 1 0 38 23 23 0 0 1-30-22A23 23 0 0 1 26 9"
            fill="none"
            stroke="#14B8A6"
            strokeWidth="4"
            strokeLinecap="round"
          />
          <path d="M25 9 37 2l-3 8 12-3-9 9-12-1z" fill="#06B6D4" />
          <circle cx="30" cy="11" r="2.2" fill="#F59E0B" />
        </symbol>
      </svg>

      <main className="qtz-login-app">
        <section className="brand">
          <svg className="fret" aria-hidden="true">
            <defs>
              <pattern
                id="qtz-greca"
                width="64"
                height="64"
                patternUnits="userSpaceOnUse"
              >
                <path
                  d="M0 56h8V8h48v40H24V24h16v8h-8v8h16V16H16v48M56 56h8"
                  fill="none"
                  stroke="#2DD4BF"
                  strokeWidth="1.5"
                />
              </pattern>
            </defs>
            <rect width="100%" height="100%" fill="url(#qtz-greca)" />
          </svg>

          <div className="name">
            <svg width="34" height="34" aria-hidden="true">
              <use href="#qtz-iso" />
            </svg>
            Quetzalcóatl
          </div>

          <svg className="hero" viewBox="0 0 64 64" aria-hidden="true">
            <use href="#qtz-iso" />
          </svg>

          <div>
            <h1>Tu trabajo, con espacio para volar.</h1>
            <p>Un escritorio sereno para concentrarte en lo que de verdad importa.</p>
          </div>
        </section>

        <section className="side">
          <div className="box">
            {wakeState.status === 'waking' && (
              <div className="qtz-wake-pill" role="status">
                Conectando con tu espacio… reintento en {wakeState.nextRetryInSec} s
                <div className="qtz-wake-bar">
                  <span style={{ width: `${wakeProgressPct}%` }} />
                </div>
              </div>
            )}

            {waitingProvider ? (
              <div className="qtz-check-enter">
                <svg
                  className="mail"
                  width="64"
                  height="56"
                  viewBox="0 0 64 56"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <rect x="6" y="14" width="52" height="36" rx="6" />
                  <path className="flap" d="m8 18 24 18 24-18" />
                  <circle cx="56" cy="12" r="6" fill="#F59E0B" stroke="none" />
                </svg>
                <h2>Confirma en tu navegador</h2>
                <p className="sub">
                  Elige tu cuenta de{' '}
                  <strong>
                    {waitingProvider === 'google' ? 'Google' : 'GitHub'}
                  </strong>{' '}
                  en la pestaña que acabamos de abrir para volver aquí.
                </p>
                <div className="row">
                  <button
                    type="button"
                    className="link"
                    onClick={() => void handleCancelWaiting()}
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    className="link"
                    onClick={() =>
                      void handleSocial(
                        waitingProvider === 'github' ? 'github' : 'google',
                      )
                    }
                  >
                    Volver a abrir
                  </button>
                </div>
              </div>
            ) : step === 'auth' ? (
              <div id="auth">
                <div className="tabs" role="tablist">
                  <button
                    type="button"
                    role="tab"
                    id="t-in"
                    aria-selected={!isSignUp}
                    onClick={() => {
                      setIsSignUp(false);
                      setAuthError('');
                    }}
                  >
                    Iniciar sesión
                  </button>
                  <button
                    type="button"
                    role="tab"
                    id="t-up"
                    aria-selected={isSignUp}
                    onClick={() => {
                      setIsSignUp(true);
                      setAuthError('');
                    }}
                  >
                    Crear cuenta
                  </button>
                </div>

                <h2>{isSignUp ? 'Crea tu cuenta' : 'Qué gusto verte'}</h2>
                <p className="sub">
                  {isSignUp
                    ? 'Solo toma un momento.'
                    : 'Entra para continuar donde lo dejaste.'}
                </p>

                <button
                  type="button"
                  className="btn social"
                  disabled={socialBusy !== null}
                  onClick={() => void handleSocial('google')}
                >
                  <span className="logo" aria-hidden="true">
                    <GoogleGlyph />
                  </span>
                  Continuar con Google
                </button>
                <button
                  type="button"
                  className="btn social"
                  disabled={socialBusy !== null}
                  onClick={() => void handleSocial('github')}
                >
                  <span className="logo" aria-hidden="true">
                    <GitHubGlyph />
                  </span>
                  Continuar con GitHub
                </button>

                <div className="sep">o continúa con tu correo</div>

                <form onSubmit={(e) => void handleEmailSubmit(e)}>
                  <div hidden={!isSignUp}>
                    <label htmlFor="nombre">Nombre completo</label>
                    <input
                      className="field"
                      id="nombre"
                      autoComplete="name"
                      placeholder="Ana López"
                      required={isSignUp}
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                    />
                  </div>
                  <label htmlFor="correo">Correo electrónico</label>
                  <input
                    ref={emailRef}
                    className="field"
                    id="correo"
                    type="email"
                    autoComplete="email"
                    placeholder="tu@correo.com"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                  <button
                    type="submit"
                    className="btn main"
                    disabled={emailSubmitting || socialBusy !== null}
                  >
                    {isSignUp ? 'Crear cuenta' : 'Continuar'}
                  </button>
                </form>

                <div className="invite">
                  <button
                    type="button"
                    className="link"
                    aria-expanded={inviteOpen}
                    aria-controls="code"
                    onClick={toggleInvite}
                  >
                    ¿Tienes un código de invitación?
                  </button>
                  <input
                    ref={inviteRef}
                    className="field"
                    id="code"
                    aria-label="Código de invitación"
                    placeholder="QTZ-XXXX-XXXX"
                    maxLength={13}
                    hidden={!inviteOpen}
                    value={inviteCode}
                    onChange={(e) =>
                      setInviteCode(formatInviteCode(e.target.value))
                    }
                  />
                </div>

                {(authError || (connUnavailable && wakeState.status !== 'waking')) && (
                  <p className="msg err" role="status">
                    {authError || 'No pudimos conectar con tu espacio.'}{' '}
                    {connUnavailable && wakeState.status !== 'waking' && (
                      <button
                        type="button"
                        className="link"
                        onClick={() => void checkHealth()}
                      >
                        Reintentar
                      </button>
                    )}
                  </p>
                )}
              </div>
            ) : (
              <div id="check" className="qtz-check-enter">
                <svg
                  className="mail"
                  width="64"
                  height="56"
                  viewBox="0 0 64 56"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <rect x="6" y="14" width="52" height="36" rx="6" />
                  <path className="flap" d="m8 18 24 18 24-18" />
                  <circle cx="56" cy="12" r="6" fill="#F59E0B" stroke="none" />
                </svg>
                <h2>Revisa tu correo</h2>
                <p className="sub">
                  Escribe el código de 6 dígitos que enviamos a{' '}
                  <strong>{email}</strong> o abre el enlace del mensaje.
                </p>
                <div className="otp">
                  {otp.map((digit, idx) => (
                    <input
                      key={idx}
                      ref={(el) => {
                        otpRefs.current[idx] = el;
                      }}
                      inputMode="numeric"
                      autoComplete={idx === 0 ? 'one-time-code' : 'off'}
                      aria-label={`Dígito ${idx + 1}`}
                      value={digit}
                      onFocus={(e) => e.currentTarget.select()}
                      onChange={(e) => fillOtp(e.target.value, idx)}
                      onKeyDown={(e) => handleOtpKeyDown(e, idx)}
                      onPaste={(e) => handleOtpPaste(e, idx)}
                    />
                  ))}
                </div>
                <p
                  className={`msg${statusIsError ? ' err' : ''}`}
                  role="status"
                >
                  {statusMsg}
                </p>
                <div className="row">
                  <button
                    type="button"
                    className="link"
                    disabled={cooldownSec > 0 || emailSubmitting}
                    onClick={() => void handleResend()}
                  >
                    {cooldownSec > 0
                      ? `Reenviar en ${cooldownSec} s`
                      : 'Reenviar correo'}
                  </button>
                  <button
                    type="button"
                    className="link"
                    onClick={handleUseOtherEmail}
                  >
                    Usar otro correo
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
