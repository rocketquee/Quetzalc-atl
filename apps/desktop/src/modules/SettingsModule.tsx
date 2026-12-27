import { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Key,
  Keyboard,
  Loader2,
  RefreshCw,
  SlidersHorizontal,
  UserMinus,
  UserPlus,
  Users,
} from 'lucide-react';
import { isTauriRuntime } from '../lib/keychain.ts';
import type { AvailableAppUpdate } from '../lib/updater.ts';
import { BrandIcon } from '../components/brand/BrandIcon.tsx';
import type {
  InvitationSummary,
  WorkspaceMember,
  WorkspaceRole,
} from '@quetzalcoatl/contracts';
import {
  api,
  getDisplayApiTarget,
  PRODUCTION_API_TARGET,
  type HealthResponse,
} from '../lib/api.ts';
import type { BackendHealthState } from './OverviewModule.tsx';

export type UiDensity = 'comfortable' | 'compact';

interface Props {
  workspaceId: string;
  token: string;
  role: WorkspaceRole;
  currentUserId: string;
  invitations: InvitationSummary[];
  members: WorkspaceMember[];
  health: HealthResponse | null;
  healthState: BackendHealthState;
  uiDensity: UiDensity;
  onUiDensityChange: (next: UiDensity) => void;
  onRefresh: () => Promise<void>;
  appVersion?: string;
  availableUpdate?: AvailableAppUpdate | null;
  checkingUpdate?: boolean;
  lastUpdateCheckedAt?: string | null;
  updateStatusNote?: string | null;
  onCheckUpdates?: () => void;
  onOpenUpdateModal?: () => void;
}

export function SettingsModule({
  workspaceId,
  token,
  role,
  currentUserId,
  invitations,
  members,
  health,
  healthState,
  uiDensity,
  onUiDensityChange,
  onRefresh,
  appVersion = '0.2.0',
  availableUpdate = null,
  checkingUpdate = false,
  lastUpdateCheckedAt = null,
  updateStatusNote = null,
  onCheckUpdates,
  onOpenUpdateModal,
}: Props) {
  const isAdmin = role === 'owner' || role === 'admin';
  const [invRole, setInvRole] = useState<'member' | 'admin'>('member');
  const [maxUses, setMaxUses] = useState(1);
  const [expiresInHours, setExpiresInHours] = useState(72);
  const [lastCreatedCode, setLastCreatedCode] = useState<string | null>(null);
  const [copiedWebhook, setCopiedWebhook] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const webhookUrl = `${PRODUCTION_API_TARGET}/api/webhooks/github`;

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
    <div className="qtz-enter h-full overflow-y-auto px-6 py-6">
      <div className="mx-auto max-w-[1440px] space-y-6">
        <div>
          <h1 className="font-display text-[24px] font-semibold tracking-tight text-[#0A1210]">
            Configuración
          </h1>
          <p className="mt-1 text-[13px] text-[#43565C]">
            Gestión del workspace, invitaciones <code className="rounded bg-white/80 px-1.5 py-0.5 font-mono text-[11px] text-[#0B4747]">QTZ-XXXX-XXXX</code>, integraciones y preferencias de interfaz
          </p>
        </div>

        {error && (
          <div className="rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-4 py-2.5 text-[12.5px] text-[#BE123C]">
            {error}
          </div>
        )}

        {/* Balanced 2x2 Glass Grid */}
        <div className="grid gap-5 lg:grid-cols-2">
          {/* Card 1: Workspace & Invitations */}
          <section className="qtz-glass-card space-y-4 rounded-2xl p-5">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#EFF7F6] text-[#0F5C5C]">
                <Key className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <h2 className="font-display text-[15px] font-semibold text-[#0A1210]">
                  Workspace e invitaciones QTZ
                </h2>
                <p className="text-[11.5px] text-[#647980]">
                  Emite códigos temporales con rol y límite de usos
                </p>
              </div>
            </div>

            {isAdmin ? (
              <form onSubmit={handleCreateInvite} className="flex flex-wrap gap-2">
                <select
                  value={invRole}
                  onChange={(e) => setInvRole(e.target.value as 'member' | 'admin')}
                  className="rounded-xl border border-[#E5E7EB] bg-white px-2.5 py-2 text-[12px]"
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
                  className="w-20 rounded-xl border border-[#E5E7EB] bg-white px-2.5 py-2 text-[12px]"
                  title="Usos máximos"
                />
                <input
                  type="number"
                  min={1}
                  max={720}
                  value={expiresInHours}
                  onChange={(e) => setExpiresInHours(Number(e.target.value))}
                  className="w-20 rounded-xl border border-[#E5E7EB] bg-white px-2.5 py-2 text-[12px]"
                  title="Expira en horas"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F5C5C] px-3.5 py-2 text-[12px] font-medium text-white hover:bg-[#0B4747]"
                >
                  <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                  Generar
                </button>
              </form>
            ) : (
              <p className="text-[12px] text-[#647980]">
                Solo owner/admin pueden emitir códigos de invitación.
              </p>
            )}

            {lastCreatedCode && (
              <div className="flex items-center justify-between rounded-xl border border-[#B8DADA] bg-[#EFF7F6] px-3.5 py-2.5">
                <code className="font-mono text-[13px] font-semibold text-[#0A1210]">
                  {lastCreatedCode}
                </code>
                <button
                  type="button"
                  onClick={() => void navigator.clipboard?.writeText(lastCreatedCode)}
                  className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[#0B4747]"
                >
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  Copiar
                </button>
              </div>
            )}

            {isAdmin && invitations.length > 0 && (
              <ul className="divide-y divide-[#E5E7EB]/80 rounded-xl border border-[#E5E7EB] bg-white/80">
                {invitations.map((inv) => (
                  <li
                    key={inv.id}
                    className="flex items-center justify-between px-3.5 py-2 text-[11.5px]"
                  >
                    <span>
                      <code className="font-mono font-semibold text-[#0A1210]">
                        {inv.codeHint}
                      </code>{' '}
                      <span className="text-[#647980]">
                        {inv.role} · {inv.usedCount}/{inv.maxUses}
                      </span>
                    </span>
                    {inv.revokedAt ? (
                      <span className="text-[#BE123C]">Revocado</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleRevokeInvite(inv.id)}
                        className="font-medium text-[#BE123C] hover:underline"
                      >
                        Revocar
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Card 2: Members & Roles */}
          <section className="qtz-glass-card space-y-4 rounded-2xl p-5">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#ECFEFF] text-[#0891B2]">
                <Users className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <h2 className="font-display text-[15px] font-semibold text-[#0A1210]">
                  Miembros y roles ({members.length})
                </h2>
                <p className="text-[11.5px] text-[#647980]">
                  Control RBAC y offboarding inmediato de sesiones
                </p>
              </div>
            </div>

            <ul className="divide-y divide-[#E5E7EB]/80 rounded-xl border border-[#E5E7EB] bg-white/80">
              {members.map((m) => (
                <li
                  key={m.userId}
                  className="flex items-center justify-between gap-2 px-3.5 py-2.5 text-[12px]"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 truncate font-medium text-[#0A1210]">
                      <span className="truncate">{m.displayName}</span>
                      <span className="rounded-md bg-[#EBF1EF] px-1.5 py-0.5 text-[10px] capitalize text-[#43565C]">
                        {m.role}
                      </span>
                    </div>
                    <div className="truncate text-[11px] text-[#647980]">{m.email}</div>
                  </div>
                  {m.status === 'revoked' ? (
                    <span className="text-[11px] font-medium text-[#BE123C]">Revocado</span>
                  ) : isAdmin && m.userId !== currentUserId ? (
                    <button
                      type="button"
                      onClick={() => void handleRevokeMember(m.userId)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#FECDD3] bg-[#FFF1F2] px-2.5 py-1 text-[11px] font-medium text-[#BE123C]"
                    >
                      <UserMinus className="h-3 w-3" aria-hidden="true" />
                      Revocar
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>

          {/* Card 3: GitHub & Render Integrations */}
          <section className="qtz-glass-card space-y-4 rounded-2xl p-5">
            <div className="flex items-center gap-2.5">
              <div className="flex -space-x-1.5">
                <BrandIcon
                  brand="github"
                  framed
                  size={16}
                  containerClassName="h-8 w-8 rounded-lg"
                />
                <BrandIcon
                  brand="render"
                  framed
                  size={15}
                  containerClassName="h-8 w-8 rounded-lg"
                />
              </div>
              <div>
                <h2 className="font-display text-[15px] font-semibold text-[#0A1210]">
                  Integraciones GitHub y Render
                </h2>
                <p className="text-[11.5px] text-[#647980]">
                  Endpoint activo del Control Plane y Webhook HMAC
                </p>
              </div>
            </div>

            <div className="space-y-3 text-[12px]">
              <div className="flex items-center justify-between gap-2 rounded-xl border border-[#E5E7EB] bg-white/85 px-3.5 py-2.5">
                <div className="flex min-w-0 items-center gap-2.5">
                  <BrandIcon brand="render" size={16} />
                  <div className="min-w-0">
                    <div className="text-[11px] text-[#647980]">API Control Plane</div>
                    <code className="block truncate font-mono text-[11.5px] text-[#0A1210]">
                      {getDisplayApiTarget()}
                    </code>
                  </div>
                </div>
                <span
                  className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10.5px] font-medium ${
                    healthState === 'live'
                      ? 'bg-[#EFF7F6] text-[#0B4747]'
                      : 'bg-[#FFFBEB] text-[#92400E]'
                  }`}
                >
                  {healthState === 'live'
                    ? `Live · ${health?.storeMode ?? 'ok'}`
                    : healthState}
                </span>
              </div>

              <div className="space-y-1.5 rounded-xl border border-[#E5E7EB] bg-white/85 px-3.5 py-2.5">
                <div className="flex items-center gap-1.5 text-[11px] text-[#647980]">
                  <BrandIcon brand="github" size={16} />
                  Webhook URL para tu GitHub App
                </div>
                <div className="flex items-center justify-between gap-2">
                  <code className="truncate font-mono text-[11px] text-[#0A1210]">
                    {webhookUrl}
                  </code>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(webhookUrl);
                      setCopiedWebhook(true);
                      setTimeout(() => setCopiedWebhook(false), 1600);
                    }}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#0A1210] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#0F5C5C]"
                  >
                    {copiedWebhook ? (
                      <Check className="h-3 w-3" aria-hidden="true" />
                    ) : (
                      <Copy className="h-3 w-3" aria-hidden="true" />
                    )}
                    {copiedWebhook ? 'Copiado' : 'Copiar'}
                  </button>
                </div>
              </div>
            </div>
          </section>

          {/* Card 4: UI Preferences */}
          <section className="qtz-glass-card space-y-4 rounded-2xl p-5">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#F8FAFA] text-[#0A1210]">
                <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <h2 className="font-display text-[15px] font-semibold text-[#0A1210]">
                  Preferencias de interfaz
                </h2>
                <p className="text-[11.5px] text-[#647980]">
                  Densidad visual y atajos rápidos de teclado
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-[12px] font-medium text-[#0A1210]">
                Densidad del workspace
              </div>
              <div className="inline-flex w-full rounded-xl border border-[#E5E7EB] bg-[#F8FAFA] p-1 text-[12px]">
                <button
                  type="button"
                  onClick={() => onUiDensityChange('comfortable')}
                  className={`flex-1 rounded-lg py-1.5 font-medium transition-colors ${
                    uiDensity === 'comfortable'
                      ? 'bg-white text-[#0A1210] shadow-sm'
                      : 'text-[#647980]'
                  }`}
                >
                  Cómoda
                </button>
                <button
                  type="button"
                  onClick={() => onUiDensityChange('compact')}
                  className={`flex-1 rounded-lg py-1.5 font-medium transition-colors ${
                    uiDensity === 'compact'
                      ? 'bg-white text-[#0A1210] shadow-sm'
                      : 'text-[#647980]'
                  }`}
                >
                  Compacta
                </button>
              </div>
            </div>

            <div className="space-y-2 rounded-xl border border-[#E5E7EB] bg-white/80 p-3.5 text-[12px]">
              <div className="flex items-center gap-1.5 font-medium text-[#0A1210]">
                <Keyboard className="h-3.5 w-3.5 text-[#0F5C5C]" aria-hidden="true" />
                Atajos de teclado
              </div>
              <div className="flex items-center justify-between text-[#43565C]">
                <span>Paleta de búsqueda rápida</span>
                <kbd className="rounded border border-[#E5E7EB] bg-[#F8FAFA] px-1.5 py-0.5 font-mono text-[10.5px]">
                  Ctrl + K
                </kbd>
              </div>
              <div className="flex items-center justify-between text-[#43565C]">
                <span>Alternar terminal acoplable</span>
                <kbd className="rounded border border-[#E5E7EB] bg-[#F8FAFA] px-1.5 py-0.5 font-mono text-[10.5px]">
                  Ctrl + `
                </kbd>
              </div>
            </div>
          </section>

          {/* Card 5: App Updates */}
          <section className="qtz-glass-card space-y-4 rounded-2xl p-5 lg:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#EFF7F6] text-[#0F5C5C]">
                  <Download className="h-4 w-4" aria-hidden="true" />
                </span>
                <div>
                  <h2 className="font-display text-[15px] font-semibold text-[#0A1210]">
                    Actualizaciones de la aplicación
                  </h2>
                  <p className="text-[11.5px] text-[#647980]">
                    Versión instalada:{' '}
                    <code className="rounded bg-[#EBF1EF] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#0A1210]">
                      v{appVersion}
                    </code>{' '}
                    · {isTauriRuntime() ? 'App de escritorio (Tauri v2)' : 'Vista previa Web (solo lectura)'}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {availableUpdate && onOpenUpdateModal && (
                  <button
                    type="button"
                    onClick={onOpenUpdateModal}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F5C5C] px-3.5 py-2 text-[12px] font-medium text-white hover:bg-[#0B4747]"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    Ver novedades (v{availableUpdate.version})
                  </button>
                )}
                {onCheckUpdates && (
                  <button
                    type="button"
                    disabled={checkingUpdate}
                    onClick={onCheckUpdates}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-white px-3.5 py-2 text-[12px] font-medium text-[#0A1210] transition-colors hover:border-[#0F5C5C] hover:text-[#0B4747] disabled:opacity-50"
                  >
                    {checkingUpdate ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    {checkingUpdate ? 'Comprobando...' : 'Buscar actualizaciones'}
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E5E7EB] bg-white/80 px-4 py-2.5 text-[12px] text-[#43565C]">
              <span>
                {updateStatusNote ??
                  'Las actualizaciones firmadas se descargan y verifican desde GitHub Releases.'}
              </span>
              <span className="font-mono text-[11px] text-[#647980]">
                {lastUpdateCheckedAt
                  ? `Última comprobación: ${new Date(lastUpdateCheckedAt).toLocaleString('es-MX', {
                      dateStyle: 'short',
                      timeStyle: 'short',
                    })}`
                  : 'Sin comprobar aún'}
              </span>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
