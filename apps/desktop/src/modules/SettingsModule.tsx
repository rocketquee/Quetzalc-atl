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
  const [note, setNote] = useState('');
  const [lastCreatedCode, setLastCreatedCode] = useState<string | null>(null);
  const [redeemCode, setRedeemCode] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleCreateInvite(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    try {
      const res = await api.createInvitation(workspaceId, token, {
        role: invRole,
        maxUses,
        expiresInHours,
        note: note || undefined,
      });
      setLastCreatedCode(res.code);
      setNote('');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error creando código');
    }
  }

  async function handleRedeem(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    try {
      await api.redeemInvitation(token, redeemCode);
      setFeedback('Código canjeado correctamente.');
      setRedeemCode('');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Código inválido');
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
    <div className="space-y-6">
      <div className="border-b border-[#E2E8F0] pb-4">
        <h1 className="text-xl font-semibold text-[#0F172A]">Configuración / GitHub</h1>
        <p className="mt-1 text-sm text-[#475569]">
          Auth extensible (Google OAuth PKCE principal + GitHub / Magic Link), códigos de invitación <code className="text-xs">QTZ-XXXX-XXXX</code> y offboarding inmediato.
        </p>
      </div>

      {error && (
        <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#DC2626]">
          {error}
        </div>
      )}
      {feedback && (
        <div className="rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] px-3 py-2 text-xs text-[#16A34A]">
          {feedback}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="space-y-4 rounded-xl border border-[#E2E8F0] bg-white p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#0F172A]">
            <Key className="h-4 w-4 text-[#2563EB]" />
            Códigos de invitación (QTZ-XXXX-XXXX)
          </div>

          {isAdmin ? (
            <form onSubmit={handleCreateInvite} className="space-y-3">
              <div className="grid grid-cols-3 gap-2">
                <select
                  value={invRole}
                  onChange={(e) => setInvRole(e.target.value as 'member' | 'admin')}
                  className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-2 text-xs"
                >
                  <option value="member">Rol: member</option>
                  <option value="admin">Rol: admin</option>
                </select>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={maxUses}
                  onChange={(e) => setMaxUses(Number(e.target.value))}
                  className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-2 text-xs"
                  placeholder="Usos"
                />
                <input
                  type="number"
                  min={1}
                  max={720}
                  value={expiresInHours}
                  onChange={(e) => setExpiresInHours(Number(e.target.value))}
                  className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-2 text-xs"
                  placeholder="Horas"
                />
              </div>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Nota opcional (ej. Nuevo integrante frontend)"
                className="w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-medium text-white hover:bg-[#1D4ED8]"
              >
                <UserPlus className="h-3.5 w-3.5" />
                Generar código
              </button>
            </form>
          ) : (
            <p className="text-xs text-[#475569]">
              Solo <strong>owner</strong> o <strong>admin</strong> pueden generar o revocar códigos de invitación.
            </p>
          )}

          {lastCreatedCode && (
            <div className="flex items-center justify-between rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] p-3">
              <div>
                <div className="text-[11px] text-[#1E40AF]">
                  Código generado (compártelo una sola vez):
                </div>
                <div className="font-mono text-sm font-semibold text-[#0F172A]">
                  {lastCreatedCode}
                </div>
              </div>
              <button
                type="button"
                onClick={() => navigator.clipboard?.writeText(lastCreatedCode)}
                className="inline-flex items-center gap-1 rounded border border-[#BFDBFE] bg-white px-2.5 py-1 text-xs text-[#2563EB]"
              >
                <Copy className="h-3 w-3" />
                Copiar
              </button>
            </div>
          )}

          {isAdmin && invitations.length > 0 && (
            <ul className="divide-y divide-[#E2E8F0] rounded-lg border border-[#E2E8F0]">
              {invitations.map((inv) => (
                <li
                  key={inv.id}
                  className="flex items-center justify-between px-3 py-2 text-xs"
                >
                  <div>
                    <code className="font-semibold text-[#0F172A]">{inv.codeHint}</code>{' '}
                    <span className="text-[#475569]">
                      ({inv.role} · {inv.usedCount}/{inv.maxUses} usos)
                    </span>
                  </div>
                  {inv.revokedAt ? (
                    <span className="text-[11px] text-[#DC2626]">Revocado</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleRevokeInvite(inv.id)}
                      className="text-[11px] text-[#DC2626] hover:underline"
                    >
                      Revocar
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}

          <form onSubmit={handleRedeem} className="flex gap-2 border-t border-[#E2E8F0] pt-3">
            <input
              type="text"
              value={redeemCode}
              onChange={(e) => setRedeemCode(e.target.value.toUpperCase())}
              placeholder="Canjear código QTZ-XXXX-XXXX"
              className="flex-1 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 font-mono text-xs"
            />
            <button
              type="submit"
              className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC]"
            >
              Canjear
            </button>
          </form>
        </section>

        <section className="space-y-4 rounded-xl border border-[#E2E8F0] bg-white p-5">
          <h2 className="text-sm font-semibold text-[#0F172A]">
            Miembros del workspace y Offboarding
          </h2>
          <ul className="divide-y divide-[#E2E8F0] rounded-lg border border-[#E2E8F0]">
            {members.map((m) => (
              <li
                key={m.userId}
                className="flex items-center justify-between gap-3 px-3 py-2.5 text-xs"
              >
                <div>
                  <div className="font-medium text-[#0F172A]">
                    {m.displayName}{' '}
                    <span className="rounded bg-[#F8FAFC] px-1.5 py-0.5 text-[10px] border border-[#E2E8F0] text-[#475569]">
                      {m.role}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#475569]">{m.email}</div>
                </div>
                {m.status === 'revoked' ? (
                  <span className="text-[11px] font-medium text-[#DC2626]">
                    Acceso revocado
                  </span>
                ) : isAdmin && m.userId !== currentUserId ? (
                  <button
                    type="button"
                    onClick={() => handleRevokeMember(m.userId)}
                    className="inline-flex items-center gap-1 rounded border border-[#FECACA] px-2 py-1 text-[11px] text-[#DC2626] hover:bg-[#FEF2F2]"
                  >
                    <UserMinus className="h-3 w-3" />
                    Revocar
                  </button>
                ) : null}
              </li>
            ))}
          </ul>

          <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-xs text-[#475569]">
            <strong>Integración GitHub App (Fase 2):</strong> el conector de ramas <code className="text-[11px]">ai/&lt;id&gt;</code>, Pull Requests, Branch Protection y webhooks HMAC-SHA256 se vincularán aquí.
          </div>
        </section>
      </div>
    </div>
  );
}
