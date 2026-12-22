import { useState } from 'react';
import { Copy, Key, UserMinus, UserPlus } from 'lucide-react';
import type {
  InvitationSummary,
  WorkspaceMember,
  WorkspaceRole,
} from '@quetzalcoatl/contracts';
import { api } from '../lib/api.ts';

interface Props {
  workspaceId: string;
  token: string;
  role: WorkspaceRole;
  currentUserId: string;
  invitations: InvitationSummary[];
  members: WorkspaceMember[];
  onRefresh: () => Promise<void>;
}

export function SettingsModule({
  workspaceId,
  token,
  role,
  currentUserId,
  invitations,
  members,
  onRefresh,
}: Props) {
  const isAdmin = role === 'owner' || role === 'admin';
  const [invRole, setInvRole] = useState<'member' | 'admin'>('member');
  const [maxUses, setMaxUses] = useState(1);
  const [expiresInHours, setExpiresInHours] = useState(72);
  const [lastCreatedCode, setLastCreatedCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleCreateInvite(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const res = await api.createInvitation(workspaceId, token, {
        role: invRole,
        maxUses,
        expiresInHours,
      });
      setLastCreatedCode(res.code);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error creando código');
    }
  }

  async function handleRevokeInvite(id: string) {
    await api.revokeInvitation(workspaceId, id, token);
    await onRefresh();
  }

  async function handleRevokeMember(userId: string) {
    setError(null);
    try {
      await api.revokeMember(workspaceId, userId, token);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo revocar');
    }
  }

  return (
    <div className="h-full overflow-y-auto px-6 py-5">
      <div className="mx-auto max-w-4xl space-y-4">
        <div>
          <h1 className="text-lg font-semibold text-[var(--text-primary)]">
            Configuración / GitHub
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Códigos de invitación <code className="font-mono">QTZ-XXXX-XXXX</code>, offboarding inmediato y GitHub App.
          </p>
        </div>

        {error && (
          <div className="rounded-lg border border-[var(--status-fail-border)] bg-[var(--status-fail-bg)] px-3 py-2 text-xs text-[var(--status-fail)]">
            {error}
          </div>
        )}

        <div className="grid gap-4 lg:grid-cols-2">
          <section className="space-y-3 rounded-xl border border-[var(--border-default)] bg-[var(--surface-canvas)] p-4">
            <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
              <Key className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
              Invitaciones por código
            </div>

            {isAdmin ? (
              <form onSubmit={handleCreateInvite} className="flex flex-wrap gap-2">
                <select
                  value={invRole}
                  onChange={(e) => setInvRole(e.target.value as 'member' | 'admin')}
                  className="rounded-lg border border-[var(--border-default)] bg-[var(--surface-subtle)] px-2 py-1.5 text-xs"
                >
                  <option value="member">member</option>
                  <option value="admin">admin</option>
                </select>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={maxUses}
                  onChange={(e) => setMaxUses(Number(e.target.value))}
                  className="w-16 rounded-lg border border-[var(--border-default)] bg-[var(--surface-subtle)] px-2 py-1.5 text-xs"
                  title="Usos máximos"
                />
                <input
                  type="number"
                  min={1}
                  max={720}
                  value={expiresInHours}
                  onChange={(e) => setExpiresInHours(Number(e.target.value))}
                  className="w-16 rounded-lg border border-[var(--border-default)] bg-[var(--surface-subtle)] px-2 py-1.5 text-xs"
                  title="Expira en horas"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 rounded-lg bg-[var(--button-primary-bg)] px-3 py-1.5 text-xs font-medium text-white"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  Generar
                </button>
              </form>
            ) : (
              <p className="text-xs text-[var(--text-secondary)]">
                Solo owner/admin pueden emitir códigos de invitación.
              </p>
            )}

            {lastCreatedCode && (
              <div className="flex items-center justify-between rounded-lg border border-[var(--accent-border)] bg-[var(--accent-soft)] px-3 py-2">
                <code className="font-mono text-xs font-semibold text-[var(--text-primary)]">
                  {lastCreatedCode}
                </code>
                <button
                  type="button"
                  onClick={() => navigator.clipboard?.writeText(lastCreatedCode)}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent-primary)]"
                >
                  <Copy className="h-3 w-3" />
                  Copiar
                </button>
              </div>
            )}

            {isAdmin && invitations.length > 0 && (
              <ul className="divide-y divide-[var(--border-default)] rounded-lg border border-[var(--border-default)]">
                {invitations.map((inv) => (
                  <li
                    key={inv.id}
                    className="flex items-center justify-between px-3 py-1.5 text-[11px]"
                  >
                    <span>
                      <code className="font-semibold">{inv.codeHint}</code>{' '}
                      <span className="text-[var(--text-secondary)]">
                        {inv.role} · {inv.usedCount}/{inv.maxUses}
                      </span>
                    </span>
                    {inv.revokedAt ? (
                      <span className="text-[var(--status-fail)]">Revocado</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleRevokeInvite(inv.id)}
                        className="text-[var(--status-fail)] hover:underline"
                      >
                        Revocar
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="space-y-3 rounded-xl border border-[var(--border-default)] bg-[var(--surface-canvas)] p-4">
            <h2 className="text-xs font-semibold text-[var(--text-primary)]">
              Miembros y Offboarding
            </h2>
            <ul className="divide-y divide-[var(--border-default)] rounded-lg border border-[var(--border-default)]">
              {members.map((m) => (
                <li
                  key={m.userId}
                  className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium text-[var(--text-primary)]">
                      {m.displayName}{' '}
                      <span className="rounded border border-[var(--border-default)] bg-[var(--surface-subtle)] px-1 py-0.5 text-[10px] text-[var(--text-secondary)]">
                        {m.role}
                      </span>
                    </div>
                    <div className="truncate text-[10px] text-[var(--text-secondary)]">
                      {m.email}
                    </div>
                  </div>
                  {m.status === 'revoked' ? (
                    <span className="text-[10px] text-[var(--status-fail)]">Revocado</span>
                  ) : isAdmin && m.userId !== currentUserId ? (
                    <button
                      type="button"
                      onClick={() => void handleRevokeMember(m.userId)}
                      className="inline-flex items-center gap-1 rounded border border-[var(--status-fail-border)] px-2 py-0.5 text-[10px] text-[var(--status-fail)]"
                    >
                      <UserMinus className="h-3 w-3" />
                      Revocar
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
            <div className="rounded-lg border border-[var(--border-default)] bg-[var(--surface-subtle)] p-2.5 text-[11px] text-[var(--text-secondary)]">
              GitHub App (ramas <code className="font-mono">ai/&lt;id&gt;</code>, Branch Protection y webhooks HMAC) se activa en Fase 2.
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
