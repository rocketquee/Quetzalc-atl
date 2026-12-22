import { useState } from 'react';
import { ArrowLeft, KeyRound } from 'lucide-react';
import type { AuthSessionResponse } from '@quetzalcoatl/contracts';
import { api } from '../../lib/api.ts';

interface WorkspaceOnboardingViewProps {
  session: AuthSessionResponse;
  initialCode?: string;
  onJoined: (membership: AuthSessionResponse['memberships'][number]) => void;
  onCancel?: () => void;
  onLogout: () => void;
}

export function WorkspaceOnboardingView({
  session,
  initialCode = '',
  onJoined,
  onCancel,
  onLogout,
}: WorkspaceOnboardingViewProps) {
  const [code, setCode] = useState(initialCode);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleRedeem(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await api.redeemInvitation(session.accessToken, code.trim().toUpperCase());
      onJoined(res.membership);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'No se pudo canjear el código.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--surface-subtle)] p-6">
      <div className="w-full max-w-[420px] space-y-5 rounded-2xl border border-[var(--border-default)] bg-[var(--surface-canvas)] p-7">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--accent-primary)]">
              <KeyRound className="h-3.5 w-3.5" />
              Unirse a un workspace
            </div>
            <h1 className="mt-1 text-lg font-semibold text-[var(--text-primary)]">
              Ingresa tu código de invitación
            </h1>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Sesión activa como <strong>{session.user.email}</strong>. Pide un código{' '}
              <code className="rounded border border-[var(--border-default)] bg-[var(--surface-subtle)] px-1 py-0.5 text-[11px]">
                QTZ-XXXX-XXXX
              </code>{' '}
              al administrador del workspace.
            </p>
          </div>
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="rounded-lg border border-[var(--border-default)] p-1.5 text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]"
              title="Volver"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <form onSubmit={handleRedeem} className="space-y-3">
          <input
            type="text"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder="QTZ-XXXX-XXXX"
            required
            className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--surface-subtle)] px-3.5 py-2.5 text-center font-mono text-sm tracking-widest text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
          />
          {error && (
            <div className="rounded-lg border border-[var(--status-fail-border)] bg-[var(--status-fail-bg)] px-3 py-2 text-xs text-[var(--status-fail)]">
              {error}
            </div>
          )}
          <button
            type="submit"
            disabled={submitting || !code.trim()}
            className="w-full rounded-lg bg-[var(--button-primary-bg)] px-4 py-2.5 text-xs font-medium text-white hover:bg-[var(--button-primary-hover)] disabled:opacity-60"
          >
            {submitting ? 'Validando código…' : 'Canjear y entrar al workspace'}
          </button>
        </form>

        <div className="flex items-center justify-between border-t border-[var(--border-default)] pt-3 text-[11px] text-[var(--text-secondary)]">
          <span>El rol se asigna automáticamente desde el código.</span>
          <button
            type="button"
            onClick={onLogout}
            className="font-medium text-[var(--status-fail)] hover:underline"
          >
            Cerrar sesión
          </button>
        </div>
      </div>
    </div>
  );
}
