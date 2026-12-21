import { useCallback, useEffect, useState } from 'react';
import {
  CalendarDays,
  FileSearch,
  KanbanSquare,
  KeyRound,
  LogOut,
  MessageSquare,
  Settings,
  ShieldCheck,
  X,
} from 'lucide-react';
import type {
  AuthProvider,
  AuthSessionResponse,
  ContextSnapshot,
  InvitationSummary,
  KanbanTask,
  MaskedProviderKey,
  WorkspaceMember,
  WorkspaceRole,
} from '@quetzalcoatl/contracts';
import { api, type ProviderInfo } from './lib/api.ts';
import { isTauriRuntime, keychainDelete, keychainSet } from './lib/keychain.ts';
import { AuditModule } from './modules/AuditModule.tsx';
import { ByokModule } from './modules/ByokModule.tsx';
import { CalendarModule } from './modules/CalendarModule.tsx';
import { ChatModule } from './modules/ChatModule.tsx';
import { KanbanModule } from './modules/KanbanModule.tsx';
import { ResearchModule } from './modules/ResearchModule.tsx';
import { SettingsModule } from './modules/SettingsModule.tsx';

type NavId =
  | 'audit'
  | 'kanban'
  | 'chat'
  | 'research'
  | 'calendar'
  | 'byok'
  | 'settings';

const NAV_ITEMS: Array<{ id: NavId; label: string; icon: typeof ShieldCheck }> = [
  { id: 'audit', label: 'Auditoría & Cambios', icon: ShieldCheck },
  { id: 'kanban', label: 'Tablero / Tareas', icon: KanbanSquare },
  { id: 'chat', label: 'Chat Multi-IA', icon: MessageSquare },
  { id: 'research', label: 'Investigaciones', icon: FileSearch },
  { id: 'calendar', label: 'Calendario & Notas', icon: CalendarDays },
  { id: 'byok', label: 'API Keys (BYOK)', icon: KeyRound },
  { id: 'settings', label: 'Configuración / GitHub', icon: Settings },
];

export function App() {
  const [session, setSession] = useState<AuthSessionResponse | null>(null);
  const [activeNav, setActiveNav] = useState<NavId>('kanban');
  const [providers, setProviders] = useState<ProviderInfo[]>([]);
  const [context, setContext] = useState<ContextSnapshot | null>(null);
  const [keys, setKeys] = useState<MaskedProviderKey[]>([]);
  const [tasks, setTasks] = useState<KanbanTask[]>([]);
  const [invitations, setInvitations] = useState<InvitationSummary[]>([]);
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [showContextModal, setShowContextModal] = useState(false);

  // Login form state
  const [loginEmail, setLoginEmail] = useState('owner@quetzalcoatl.dev');
  const [loginName, setLoginName] = useState('Administrador');
  const [loginProvider, setLoginProvider] = useState<AuthProvider>('google');
  const [loginRole, setLoginRole] = useState<WorkspaceRole>('owner');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);

  const activeMembership = session?.memberships[0] ?? null;
  const workspaceId = activeMembership?.workspaceId ?? '';
  const role: WorkspaceRole = activeMembership?.role ?? 'member';

  useEffect(() => {
    api
      .listProviders()
      .then((res) => setProviders(res.providers))
      .catch(() => setProviders([]));
  }, []);

  const loadWorkspaceData = useCallback(async () => {
    if (!session || !workspaceId) return;
    const [ctxRes, keysRes, tasksRes, membersRes] = await Promise.all([
      api.getActiveContext(workspaceId, session.accessToken),
      api.listKeys(workspaceId, session.accessToken),
      api.listTasks(workspaceId, session.accessToken),
      api.listMembers(workspaceId, session.accessToken),
    ]);
    setContext(ctxRes.context);
    setKeys(keysRes.keys);
    setTasks(tasksRes.tasks);
    setMembers(membersRes.members);

    if (role === 'owner' || role === 'admin') {
      const invRes = await api.listInvitations(workspaceId, session.accessToken);
      setInvitations(invRes.invitations);
    } else {
      setInvitations([]);
    }
  }, [session, workspaceId, role]);

  useEffect(() => {
    loadWorkspaceData().catch(() => {});
  }, [loadWorkspaceData]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoggingIn(true);
    setLoginError(null);
    try {
      const res = await api.devLogin({
        email: loginEmail.trim(),
        displayName: loginName.trim(),
        provider: loginProvider,
        preferredRole: loginRole,
      });
      await keychainSet('session:refreshToken', res.refreshToken);
      setSession(res);
    } catch (err) {
      setLoginError(
        err instanceof Error
          ? err.message
          : 'No se pudo conectar con la API local (¿corre pnpm dev:api?).',
      );
    } finally {
      setLoggingIn(false);
    }
  }

  async function handleLogout() {
    await keychainDelete('session:refreshToken');
    setSession(null);
    setContext(null);
    setKeys([]);
    setTasks([]);
    setInvitations([]);
    setMembers([]);
  }

  if (!session) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8FAFC] p-6">
        <div className="w-full max-w-md space-y-6 rounded-2xl border border-[#E2E8F0] bg-white p-8">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#2563EB]">
              <span className="h-2 w-2 rounded-full bg-[#2563EB]" />
              Quetzalcóatl · AI Control Plane
            </div>
            <h1 className="text-2xl font-semibold text-[#0F172A]">
              Iniciar sesión
            </h1>
            <p className="text-sm text-[#475569]">
              Autenticación principal con Google OAuth 2.0 + PKCE (extensible a GitHub y correo). Tu login está separado de tus API keys BYOK.
            </p>
          </div>

          <form onSubmit={handleLogin} className="space-y-3">
            <label className="block space-y-1 text-xs font-medium text-[#475569]">
              <span>Proveedor de cuenta</span>
              <select
                value={loginProvider}
                onChange={(e) => setLoginProvider(e.target.value as AuthProvider)}
                className="w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-sm text-[#0F172A]"
              >
                <option value="google">Google (Gmail / Workspace)</option>
                <option value="github">GitHub OAuth</option>
                <option value="magic_link">Correo (Magic Link)</option>
              </select>
            </label>

            <label className="block space-y-1 text-xs font-medium text-[#475569]">
              <span>Correo</span>
              <input
                type="email"
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                required
                className="w-full rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-sm text-[#0F172A] focus:border-[#2563EB] focus:outline-none"
              />
            </label>

            <label className="block space-y-1 text-xs font-medium text-[#475569]">
              <span>Nombre</span>
              <input
                type="text"
                value={loginName}
                onChange={(e) => setLoginName(e.target.value)}
                required
                className="w-full rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-sm text-[#0F172A] focus:border-[#2563EB] focus:outline-none"
              />
            </label>

            <label className="block space-y-1 text-xs font-medium text-[#475569]">
              <span>Rol de prueba local (dev-login)</span>
              <select
                value={loginRole}
                onChange={(e) => setLoginRole(e.target.value as WorkspaceRole)}
                className="w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-sm text-[#0F172A]"
              >
                <option value="owner">owner</option>
                <option value="admin">admin</option>
                <option value="member">member</option>
              </select>
            </label>

            {loginError && (
              <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#DC2626]">
                {loginError}
              </div>
            )}

            <button
              type="submit"
              disabled={loggingIn}
              className="w-full rounded-lg bg-[#2563EB] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#1D4ED8] disabled:opacity-60"
            >
              {loggingIn ? 'Conectando…' : 'Entrar al Workspace (modo dev local)'}
            </button>
          </form>

          <p className="text-[11px] text-[#475569]">
            Entorno detectado: <strong>{isTauriRuntime() ? 'Tauri v2 Desktop (OS Keychain nativo)' : 'Vista previa Vite (mem-fallback)'}</strong>
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen overflow-hidden bg-white text-[#0F172A]">
      <aside className="flex w-64 shrink-0 flex-col border-r border-[#E2E8F0] bg-[#F8FAFC]">
        <div className="border-b border-[#E2E8F0] px-5 py-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#0F172A]">
            <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[#2563EB] text-xs font-bold text-white">
              Q
            </span>
            Quetzalcóatl
          </div>
          <div className="mt-1 truncate text-xs text-[#475569]">
            {activeMembership?.workspaceName ?? 'Sin workspace'}
          </div>
        </div>

        <nav className="flex-1 space-y-1 p-3">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeNav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveNav(item.id)}
                className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium transition-colors ${
                  active
                    ? 'bg-[#EFF6FF] text-[#2563EB]'
                    : 'text-[#475569] hover:bg-white hover:text-[#0F172A]'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-[#E2E8F0] p-3">
          <div className="flex items-center justify-between gap-2 rounded-lg border border-[#E2E8F0] bg-white px-3 py-2">
            <div className="min-w-0">
              <div className="truncate text-xs font-medium text-[#0F172A]">
                {session.user.displayName}
              </div>
              <div className="truncate text-[11px] text-[#475569]">
                {session.user.primaryProvider} · {role}
              </div>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              title="Cerrar sesión"
              className="rounded p-1 text-[#475569] hover:bg-[#F8FAFC] hover:text-[#DC2626]"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </aside>

      <div className="flex flex-1 flex-col overflow-hidden">
        <header className="flex h-14 shrink-0 items-center justify-between border-b border-[#E2E8F0] bg-white px-6">
          <div className="flex items-center gap-3 text-xs text-[#475569]">
            <button
              type="button"
              onClick={() => setShowContextModal(true)}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1 font-mono text-[11px] text-[#0F172A] hover:border-[#2563EB]"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-[#16A34A]" />
              CONTEXT.md: {context?.contextVersionId ?? 'cargando…'}
            </button>
            <span>Rama protegida: <code className="text-[#0F172A]">main</code></span>
          </div>
          <span className="rounded-full border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-0.5 text-[11px] font-medium capitalize text-[#475569]">
            Rol: {role}
          </span>
        </header>

        <main className="flex-1 overflow-y-auto p-6">
          {activeNav === 'audit' && (
            <AuditModule
              workspaceId={workspaceId}
              token={session.accessToken}
              protectedPaths={context?.protectedPaths ?? []}
            />
          )}
          {activeNav === 'kanban' && (
            <KanbanModule
              workspaceId={workspaceId}
              token={session.accessToken}
              tasks={tasks}
              onTasksChange={setTasks}
            />
          )}
          {activeNav === 'chat' && (
            <ChatModule
              workspaceId={workspaceId}
              token={session.accessToken}
              contextVersionId={context?.contextVersionId ?? 'v0.2.0-phase1'}
              providers={providers}
              onOpenReview={() => setActiveNav('audit')}
            />
          )}
          {activeNav === 'research' && <ResearchModule />}
          {activeNav === 'calendar' && <CalendarModule tasks={tasks} />}
          {activeNav === 'byok' && (
            <ByokModule
              workspaceId={workspaceId}
              token={session.accessToken}
              role={role}
              providers={providers}
              keys={keys}
              onKeysChange={setKeys}
            />
          )}
          {activeNav === 'settings' && (
            <SettingsModule
              workspaceId={workspaceId}
              token={session.accessToken}
              role={role}
              currentUserId={session.user.id}
              invitations={invitations}
              members={members}
              onRefresh={loadWorkspaceData}
            />
          )}
        </main>
      </div>

      {showContextModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/25 p-6">
          <div className="flex max-h-[80vh] w-full max-w-3xl flex-col rounded-xl border border-[#E2E8F0] bg-white">
            <div className="flex items-center justify-between border-b border-[#E2E8F0] px-5 py-3">
              <div className="text-sm font-semibold text-[#0F172A]">
                Contexto Maestro — {context?.contextVersionId}
              </div>
              <button
                type="button"
                onClick={() => setShowContextModal(false)}
                className="rounded p-1 text-[#475569] hover:bg-[#F8FAFC]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <pre className="flex-1 overflow-auto p-5 font-mono text-xs leading-relaxed text-[#0F172A] whitespace-pre-wrap">
              {context?.rawContent}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}
