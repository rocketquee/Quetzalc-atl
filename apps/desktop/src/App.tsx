import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CalendarDays,
  FileSearch,
  KanbanSquare,
  KeyRound,
  LogOut,
  MessageSquare,
  PanelRightOpen,
  Settings,
  ShieldCheck,
  Sparkles,
  UserPlus,
  X,
} from 'lucide-react';
import {
  AI_PROVIDERS,
  type AIProvider,
  type AuthSessionResponse,
  type ChangeSetRecord,
  type ContextSnapshot,
  type DecisionRecord,
  type InvitationSummary,
  type KanbanTask,
  type MaskedProviderKey,
  type PromptHistoryEntry,
  type ResearchEntry,
  type WorkspaceMember,
  type WorkspaceMetrics,
  type WorkspaceModelsResponse,
  type WorkspaceRole,
  type WorkspaceWarning,
} from '@quetzalcoatl/contracts';
import { LoginView } from './components/auth/LoginView.tsx';
import { WorkspaceOnboardingView } from './components/auth/WorkspaceOnboardingView.tsx';
import {
  RightDock,
  type BackgroundTaskItem,
  type DiffFilePreview,
  type DockTab,
} from './components/workspace/RightDock.tsx';
import { api, onApiLog, type ApiLogEntry, type ProviderInfo } from './lib/api.ts';
import {
  isTauriRuntime,
  keychainDelete,
  keychainGet,
  keychainSet,
} from './lib/keychain.ts';
import { PHASE1_DIFF_PREVIEWS } from './lib/workspace-data.ts';
import { AuditModule } from './modules/AuditModule.tsx';
import { ByokModule } from './modules/ByokModule.tsx';
import { CalendarModule } from './modules/CalendarModule.tsx';
import { ChatModule } from './modules/ChatModule.tsx';
import { GovernanceModule } from './modules/GovernanceModule.tsx';
import { KanbanModule } from './modules/KanbanModule.tsx';
import { MetricsModule } from './modules/MetricsModule.tsx';
import { PromptStudioModule } from './modules/PromptStudioModule.tsx';
import { ResearchModule } from './modules/ResearchModule.tsx';
import { SettingsModule } from './modules/SettingsModule.tsx';

type NavId =
  | 'audit'
  | 'metrics'
  | 'governance'
  | 'prompts'
  | 'kanban'
  | 'chat'
  | 'research'
  | 'calendar'
  | 'byok'
  | 'settings';

const NAV_ITEMS: Array<{ id: NavId; label: string; icon: typeof ShieldCheck }> = [
  { id: 'audit', label: 'Auditoría & Cambios', icon: ShieldCheck },
  { id: 'metrics', label: 'Métricas / Progreso', icon: BarChart3 },
  { id: 'governance', label: 'Advertencias & ADRs', icon: AlertTriangle },
  { id: 'prompts', label: 'Prompt Studio', icon: Sparkles },
  { id: 'chat', label: 'Chat Multi-IA', icon: MessageSquare },
  { id: 'kanban', label: 'Tablero / Tareas', icon: KanbanSquare },
  { id: 'research', label: 'Investigaciones', icon: FileSearch },
  { id: 'calendar', label: 'Calendario & Notas', icon: CalendarDays },
  { id: 'byok', label: 'API Keys (BYOK)', icon: KeyRound },
  { id: 'settings', label: 'Configuración', icon: Settings },
];

export function App() {
  const [session, setSession] = useState<AuthSessionResponse | null>(null);
  const [pendingInviteCode, setPendingInviteCode] = useState<string | undefined>();
  const [showJoinOtherWorkspace, setShowJoinOtherWorkspace] = useState(false);

  const [activeNav, setActiveNav] = useState<NavId>('audit');
  const [dockOpen, setDockOpen] = useState(true);
  const [dockTab, setDockTab] = useState<DockTab>('diff');
  const [selectedDiffPath, setSelectedDiffPath] = useState(
    PHASE1_DIFF_PREVIEWS[0]?.path ?? '',
  );
  const [apiLogs, setApiLogs] = useState<ApiLogEntry[]>([]);

  const [providers, setProviders] = useState<ProviderInfo[]>([]);
  const [context, setContext] = useState<ContextSnapshot | null>(null);
  const [keys, setKeys] = useState<MaskedProviderKey[]>([]);
  const [tasks, setTasks] = useState<KanbanTask[]>([]);
  const [invitations, setInvitations] = useState<InvitationSummary[]>([]);
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [metrics, setMetrics] = useState<WorkspaceMetrics | null>(null);
  const [warnings, setWarnings] = useState<WorkspaceWarning[]>([]);
  const [decisions, setDecisions] = useState<DecisionRecord[]>([]);
  const [promptHistory, setPromptHistory] = useState<PromptHistoryEntry[]>([]);
  const [researchEntries, setResearchEntries] = useState<ResearchEntry[]>([]);
  const [changesets, setChangesets] = useState<ChangeSetRecord[]>([]);
  const [modelCatalog, setModelCatalog] =
    useState<WorkspaceModelsResponse | null>(null);
  const [selectedChangeSetId, setSelectedChangeSetId] = useState<string | null>(
    null,
  );
  const [draftPrompt, setDraftPrompt] = useState<string | null>(null);
  const [draftImagePrompt, setDraftImagePrompt] = useState<string | null>(null);
  const [showContextModal, setShowContextModal] = useState(false);

  const activeMembership = session?.memberships[0] ?? null;
  const workspaceId = activeMembership?.workspaceId ?? '';
  const role: WorkspaceRole = activeMembership?.role ?? 'member';

  useEffect(() => {
    return onApiLog((entry) => {
      setApiLogs((prev) => [entry, ...prev].slice(0, 60));
    });
  }, []);

  useEffect(() => {
    api
      .listProviders()
      .then((res) => setProviders(res.providers))
      .catch(() => setProviders([]));
  }, []);

  // Auto-restore session from OS Keychain when running as native Tauri v2 desktop app
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let cancelled = false;
    keychainGet('session:refreshToken')
      .then(async (savedToken) => {
        if (!savedToken || cancelled) return;
        const refreshed = await api.refresh(savedToken);
        if (cancelled) return;
        await keychainSet('session:refreshToken', refreshed.refreshToken);
        setSession(refreshed);
      })
      .catch(async () => {
        await keychainDelete('session:refreshToken').catch(() => {});
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const loadWorkspaceData = useCallback(async () => {
    if (!session || !workspaceId) return;
    const localChecks = await Promise.all(
      AI_PROVIDERS.map(async (prov) =>
        (await keychainGet(`byok:${prov}`)) ? prov : null,
      ),
    );
    const localProviders = localChecks.filter(
      (p): p is AIProvider => p !== null,
    );

    const [
      ctxRes,
      keysRes,
      tasksRes,
      membersRes,
      metricsRes,
      govRes,
      promptsRes,
      csRes,
      resRes,
      modelsRes,
    ] = await Promise.all([
      api.getActiveContext(workspaceId, session.accessToken),
      api.listKeys(workspaceId, session.accessToken),
      api.listTasks(workspaceId, session.accessToken),
      api.listMembers(workspaceId, session.accessToken),
      api.getMetrics(workspaceId, session.accessToken),
      api.getGovernance(workspaceId, session.accessToken),
      api.listPrompts(workspaceId, session.accessToken),
      api.listChangeSets(workspaceId, session.accessToken),
      api.listResearch(workspaceId, session.accessToken),
      api.listWorkspaceModels(workspaceId, session.accessToken, localProviders),
    ]);
    setContext(ctxRes.context);
    setKeys(keysRes.keys);
    setTasks(tasksRes.tasks);
    setMembers(membersRes.members);
    setMetrics(metricsRes.metrics);
    setWarnings(govRes.warnings);
    setDecisions(govRes.decisions);
    setPromptHistory(promptsRes.prompts);
    setChangesets(csRes.changesets);
    setResearchEntries(resRes.entries);
    setModelCatalog(modelsRes);
    setSelectedChangeSetId((prev) =>
      prev && csRes.changesets.some((c) => c.id === prev)
        ? prev
        : (csRes.changesets[0]?.id ?? null),
    );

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

  async function handleAuthenticated(
    nextSession: AuthSessionResponse,
    inviteCode?: string,
  ) {
    await keychainSet('session:refreshToken', nextSession.refreshToken);
    setPendingInviteCode(inviteCode);
    setSession(nextSession);
    setShowJoinOtherWorkspace(false);
    setActiveNav('audit');
  }

  function handleJoinedWorkspace(
    membership: AuthSessionResponse['memberships'][number],
  ) {
    if (!session) return;
    setSession({
      ...session,
      memberships: [membership, ...session.memberships],
    });
    setPendingInviteCode(undefined);
    setShowJoinOtherWorkspace(false);
  }

  async function handleLogout() {
    if (session) {
      await api.logout(session.accessToken).catch(() => {});
    }
    await keychainDelete('session:refreshToken');
    setSession(null);
    setPendingInviteCode(undefined);
    setShowJoinOtherWorkspace(false);
    setContext(null);
    setKeys([]);
    setTasks([]);
    setInvitations([]);
    setMembers([]);
  }

  const selectedChangeSet =
    changesets.find((c) => c.id === selectedChangeSetId) ?? changesets[0] ?? null;

  const activeDiffFiles: DiffFilePreview[] =
    selectedChangeSet && selectedChangeSet.files.length > 0
      ? selectedChangeSet.files.map((f) => ({
          path: f.path,
          protectedPath: f.protectedPath,
          lines:
            f.diffLines && f.diffLines.length > 0
              ? f.diffLines
              : f.content
                ? f.content.split('\n').map((text) => ({ type: 'add' as const, text }))
                : [{ type: 'ctx' as const, text: '(sin vista previa de líneas)' }],
        }))
      : PHASE1_DIFF_PREVIEWS;

  function openDiffInspector(path?: string) {
    if (path) {
      const match = activeDiffFiles.find((f) => f.path === path);
      if (match) {
        setSelectedDiffPath(match.path);
      } else {
        const fallbackMatch = PHASE1_DIFF_PREVIEWS.find((f) => f.path === path);
        if (fallbackMatch) setSelectedDiffPath(fallbackMatch.path);
      }
    }
    setDockTab('diff');
    setDockOpen(true);
  }

  if (!session) {
    return <LoginView onAuthenticated={(s, code) => void handleAuthenticated(s, code)} />;
  }

  if (!activeMembership || showJoinOtherWorkspace) {
    return (
      <WorkspaceOnboardingView
        session={session}
        initialCode={pendingInviteCode}
        onJoined={handleJoinedWorkspace}
        onCancel={activeMembership ? () => setShowJoinOtherWorkspace(false) : undefined}
        onLogout={() => void handleLogout()}
      />
    );
  }

  const backgroundTasks: BackgroundTaskItem[] = [
    {
      id: 'bg-audit',
      label: 'Auditoría Preflight (#CS-101)',
      meta: 'feat/phase-1-foundation',
      status: 'running',
    },
    {
      id: 'bg-ctx',
      label: `Context Sync (${context?.contextVersionId ?? 'v0.2.0-phase1'})`,
      meta: 'SSOT: main/CONTEXT.md',
      status: 'done',
    },
    {
      id: 'bg-ci',
      label: 'Gitleaks & Supply Chain CI',
      meta: '.github/workflows/ci.yml',
      status: 'done',
    },
    {
      id: 'bg-queue',
      label: 'pg-boss Worker Queue',
      meta: 'PostgreSQL 16 (Fase 2)',
      status: 'idle',
    },
  ];

  const activeNavLabel =
    NAV_ITEMS.find((i) => i.id === activeNav)?.label ?? 'Workspace';

  return (
    <div className="flex h-screen w-full overflow-hidden bg-[var(--surface-canvas)] text-[var(--text-primary)]">
      {/* Compact Antigravity-style Left Sidebar */}
      <aside className="flex w-56 shrink-0 flex-col border-r border-[var(--border-default)] bg-[var(--sidebar-bg)]">
        <div className="border-b border-[var(--border-default)] px-3.5 py-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
              <span className="flex h-5 w-5 items-center justify-center rounded-md bg-[var(--accent-primary)] text-[10px] font-bold text-white">
                Q
              </span>
              Quetzalcóatl
            </div>
            <span className="rounded border border-[var(--border-default)] bg-[var(--surface-canvas)] px-1.5 py-0.5 text-[10px] font-medium capitalize text-[var(--text-secondary)]">
              {role}
            </span>
          </div>
          <div className="mt-2 flex items-center justify-between gap-1 text-[11px] text-[var(--text-secondary)]">
            <span className="truncate font-medium text-[var(--text-primary)]">
              {activeMembership.workspaceName}
            </span>
            <button
              type="button"
              onClick={() => setShowJoinOtherWorkspace(true)}
              title="Canjear código de invitación"
              className="inline-flex shrink-0 items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent-primary)] hover:bg-[var(--accent-soft)]"
            >
              <UserPlus className="h-3 w-3" />
              QTZ
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-2.5 py-3">
          {/* Activity Hierarchy */}
          <div className="space-y-1">
            <div className="px-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              Running
            </div>
            {(changesets.slice(0, 2).length > 0 ? changesets.slice(0, 2) : []).map(
              (cs) => (
                <button
                  key={cs.id}
                  type="button"
                  onClick={() => {
                    setSelectedChangeSetId(cs.id);
                    setActiveNav('audit');
                    openDiffInspector(cs.files[0]?.path);
                  }}
                  className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[11px] transition-colors ${
                    activeNav === 'audit' && selectedChangeSet?.id === cs.id
                      ? 'bg-[var(--surface-canvas)] font-medium text-[var(--text-primary)] shadow-[inset_0_0_0_1px_var(--border-default)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--surface-canvas)]'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                      cs.latestAudit?.semaphore === 'red'
                        ? 'bg-[var(--status-fail)]'
                        : cs.latestAudit?.semaphore === 'amber'
                          ? 'bg-[var(--status-warn)]'
                          : 'bg-[var(--accent-primary)]'
                    }`}
                  />
                  <span className="truncate">{cs.branchName}</span>
                </button>
              ),
            )}
            {changesets.length === 0 && (
              <div className="px-2 py-1 text-[11px] text-[var(--text-muted)]">
                Sin ChangeSets activos
              </div>
            )}

            <div className="px-2 pt-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              Idle
            </div>
            <button
              type="button"
              onClick={() => setActiveNav('chat')}
              className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[11px] text-[var(--text-secondary)] hover:bg-[var(--surface-canvas)]"
            >
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--text-muted)]" />
              <span className="truncate">Tokens design-system</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveNav('kanban')}
              className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[11px] text-[var(--text-secondary)] hover:bg-[var(--surface-canvas)]"
            >
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--text-muted)]" />
              <span className="truncate">Bóveda BYOK dual</span>
            </button>
          </div>

          {/* Main Modules */}
          <nav className="space-y-0.5">
            <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              Módulos
            </div>
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeNav === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveNav(item.id)}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs font-medium transition-colors ${
                    active
                      ? 'bg-[var(--sidebar-active-bg)] text-[var(--sidebar-active-fg)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--surface-canvas)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.id === 'governance' &&
                    warnings.filter((w) => w.status === 'open').length > 0 && (
                      <span className="rounded-full bg-[var(--status-fail-bg)] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--status-fail)] tabular-nums">
                        {warnings.filter((w) => w.status === 'open').length}
                      </span>
                    )}
                  {item.id === 'kanban' && tasks.length > 0 && (
                    <span className="font-mono text-[10px] opacity-70 tabular-nums">
                      {tasks.length}
                    </span>
                  )}
                  {item.id === 'byok' && (
                    <span className="font-mono text-[10px] opacity-70 tabular-nums">
                      {keys.length}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="border-t border-[var(--border-default)] p-2.5">
          <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--surface-canvas)] px-2.5 py-1.5">
            <div className="min-w-0">
              <div className="truncate text-[11px] font-medium text-[var(--text-primary)]">
                {session.user.displayName}
              </div>
              <div className="truncate text-[10px] text-[var(--text-secondary)]">
                {session.user.primaryProvider} · {session.user.email}
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleLogout()}
              title="Cerrar sesión"
              className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--status-fail)]"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Center Column */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="flex h-11 shrink-0 items-center justify-between border-b border-[var(--border-default)] bg-[var(--surface-canvas)] px-4">
          <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
            <span className="font-medium text-[var(--text-primary)]">
              {activeNavLabel}
            </span>
            <span className="opacity-40">/</span>
            <button
              type="button"
              onClick={() => setShowContextModal(true)}
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-default)] bg-[var(--surface-subtle)] px-2.5 py-0.5 font-mono text-[10px] text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--status-pass)]" />
              {context?.contextVersionId ?? 'v0.2.0-phase1'}
            </button>
          </div>

          <div className="flex items-center gap-2">
            <span className="hidden text-[11px] text-[var(--text-secondary)] sm:inline">
              main protegida
            </span>
            {!dockOpen && (
              <button
                type="button"
                onClick={() => setDockOpen(true)}
                className="inline-flex items-center gap-1 rounded-md border border-[var(--border-default)] bg-[var(--surface-subtle)] px-2 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
              >
                <PanelRightOpen className="h-3.5 w-3.5" />
                Dock
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 overflow-hidden bg-[var(--surface-canvas)]">
          {activeNav === 'audit' && (
            <AuditModule
              workspaceId={workspaceId}
              token={session.accessToken}
              role={role}
              contextVersionId={context?.contextVersionId ?? 'v0.2.0-phase1'}
              protectedPaths={context?.protectedPaths ?? []}
              providers={providers}
              changesets={changesets}
              selectedChangeSet={selectedChangeSet}
              onSelectChangeSet={(cs) => {
                setSelectedChangeSetId(cs.id);
                if (cs.files[0]?.path) setSelectedDiffPath(cs.files[0].path);
              }}
              onRefresh={loadWorkspaceData}
              onInspectDiff={openDiffInspector}
            />
          )}
          {activeNav === 'metrics' && <MetricsModule metrics={metrics} />}
          {activeNav === 'governance' && (
            <GovernanceModule
              workspaceId={workspaceId}
              token={session.accessToken}
              role={role}
              warnings={warnings}
              decisions={decisions}
              onRefresh={loadWorkspaceData}
              onInspectDiff={openDiffInspector}
            />
          )}
          {activeNav === 'prompts' && (
            <PromptStudioModule
              workspaceId={workspaceId}
              userId={session.user.id}
              token={session.accessToken}
              contextVersionId={context?.contextVersionId ?? 'v0.2.0-phase1'}
              tasks={tasks}
              decisions={decisions}
              history={promptHistory}
              modelCatalog={modelCatalog}
              onHistoryChange={setPromptHistory}
              onSendToChat={(promptText) => {
                setDraftPrompt(promptText);
                setActiveNav('chat');
              }}
              onSendToImageGen={(promptText) => {
                setDraftImagePrompt(promptText);
                setActiveNav('chat');
              }}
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
              userId={session.user.id}
              token={session.accessToken}
              contextVersionId={context?.contextVersionId ?? 'v0.2.0-phase1'}
              providers={providers}
              modelCatalog={modelCatalog}
              onOpenReview={(path) => openDiffInspector(path)}
              draftPrompt={draftPrompt}
              onDraftConsumed={() => setDraftPrompt(null)}
              draftImagePrompt={draftImagePrompt}
              onDraftImageConsumed={() => setDraftImagePrompt(null)}
            />
          )}
          {activeNav === 'research' && (
            <ResearchModule
              workspaceId={workspaceId}
              token={session.accessToken}
              role={role}
              currentUserId={session.user.id}
              entries={researchEntries}
              changesets={changesets}
              decisions={decisions}
              onRefresh={loadWorkspaceData}
            />
          )}
          {activeNav === 'calendar' && (
            <CalendarModule
              workspaceId={workspaceId}
              token={session.accessToken}
              tasks={tasks}
              onRefresh={loadWorkspaceData}
            />
          )}
          {activeNav === 'byok' && (
            <ByokModule
              workspaceId={workspaceId}
              token={session.accessToken}
              role={role}
              providers={providers}
              keys={keys}
              modelCatalog={modelCatalog}
              onKeysChange={setKeys}
              onModelsRefresh={loadWorkspaceData}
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

      {/* Collapsible Right Dock */}
      {dockOpen && (
        <RightDock
          activeTab={dockTab}
          onTabChange={setDockTab}
          onClose={() => setDockOpen(false)}
          logs={apiLogs}
          backgroundTasks={backgroundTasks}
          diffFiles={activeDiffFiles}
          selectedDiffPath={selectedDiffPath}
          onSelectDiffPath={setSelectedDiffPath}
          diffBranchName={selectedChangeSet?.branchName}
          diffHeadSha={selectedChangeSet?.headSha}
        />
      )}

      {showContextModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/25 p-6">
          <div className="flex max-h-[80vh] w-full max-w-3xl flex-col rounded-xl border border-[var(--border-default)] bg-[var(--surface-canvas)]">
            <div className="flex items-center justify-between border-b border-[var(--border-default)] px-5 py-3">
              <div className="text-sm font-semibold text-[var(--text-primary)]">
                Contexto Maestro — {context?.contextVersionId}
              </div>
              <button
                type="button"
                onClick={() => setShowContextModal(false)}
                className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <pre className="flex-1 overflow-auto p-5 font-mono text-xs leading-relaxed whitespace-pre-wrap text-[var(--text-primary)]">
              {context?.rawContent}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}
