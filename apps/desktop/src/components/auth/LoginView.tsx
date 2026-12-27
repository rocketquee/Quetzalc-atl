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
import quetzalcoatlHeroImg from '../../assets/quetzalcoatl-hero.png';
import { QuetzalcoatlLogo } from '../brand/BrandMarks.tsx';
import { BrandIcon } from '../brand/BrandIcon.tsx';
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
            <QuetzalcoatlLogo className="h-8 w-8 shrink-0" variant="dark" />
            Quetzalcóatl
          </div>

          <div className="hero-stage" aria-hidden="true">
            <img
              src={quetzalcoatlHeroImg}
              alt="Ilustración de Quetzalcóatl"
              className="hero-img"
            />
          </div>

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
                    <BrandIcon brand="google" size={18} />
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
                    <BrandIcon brand="github" size={18} />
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
