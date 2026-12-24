import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Bell,
  CalendarDays,
  FileSearch,
  History,
  KanbanSquare,
  KeyRound,
  LayoutDashboard,
  LogOut,
  MessageSquare,
  PanelRightOpen,
  Search,
  Settings,
  ShieldCheck,
  Terminal,
  UserPlus,
  Wand2,
  Wrench,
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
import { QuetzalcoatlLogo } from './components/brand/BrandMarks.tsx';
import {
  CommandPalette,
  type PaletteItem,
} from './components/workspace/CommandPalette.tsx';
import { ExecutionDrawer } from './components/workspace/ExecutionDrawer.tsx';
import {
  RightDock,
  type BackgroundTaskItem,
  type DiffFilePreview,
  type DockTab,
} from './components/workspace/RightDock.tsx';
import { TerminalPanel } from './components/workspace/TerminalPanel.tsx';
import {
  api,
  onApiLog,
  type ApiLogEntry,
  type HealthResponse,
  type ProviderInfo,
} from './lib/api.ts';
import {
  getDefaultCwd,
  listInstalledSkills,
  type InstalledSkillInfo,
} from './lib/desktop-runtime.ts';
import {
  loadSavedExecutions,
  saveExecutions,
  type ExecutionLogLine,
  type ExecutionRun,
} from './lib/executions.ts';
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
import {
  OverviewModule,
  type BackendHealthState,
} from './modules/OverviewModule.tsx';
import { PromptStudioModule } from './modules/PromptStudioModule.tsx';
import { ResearchModule } from './modules/ResearchModule.tsx';
import { SettingsModule } from './modules/SettingsModule.tsx';
import { SkillsModule } from './modules/SkillsModule.tsx';

type NavId =
  | 'overview'
  | 'analytics'
  | 'skills'
  | 'terminal'
  | 'byok'
  | 'executions'
  | 'settings'
  | 'audit'
  | 'chat'
  | 'prompts'
  | 'kanban'
  | 'governance'
  | 'research'
  | 'calendar';

interface NavGroup {
  label: string;
  items: Array<{ id: NavId; label: string; icon: typeof LayoutDashboard }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Dashboards',
    items: [
      { id: 'overview', label: 'Overview', icon: LayoutDashboard },
      { id: 'analytics', label: 'Analytics', icon: BarChart3 },
      { id: 'skills', label: 'Skills & Agents', icon: Wrench },
      { id: 'terminal', label: 'Terminal', icon: Terminal },
    ],
  },
  {
    label: 'General',
    items: [
      { id: 'byok', label: 'Providers & Keys', icon: KeyRound },
      { id: 'executions', label: 'Executions', icon: History },
      { id: 'settings', label: 'Settings', icon: Settings },
    ],
  },
  {
    label: 'Workspace',
    items: [
      { id: 'audit', label: 'Audit & ChangeSets', icon: ShieldCheck },
      { id: 'chat', label: 'Multi-AI Chat', icon: MessageSquare },
      { id: 'prompts', label: 'Prompt Studio', icon: Wand2 },
      { id: 'kanban', label: 'Kanban', icon: KanbanSquare },
      { id: 'governance', label: 'Governance', icon: AlertTriangle },
      { id: 'research', label: 'Research', icon: FileSearch },
      { id: 'calendar', label: 'Calendar', icon: CalendarDays },
    ],
  },
];

const ALL_NAV_ITEMS = NAV_GROUPS.flatMap((g) => g.items);

function userInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'QZ';
  if (parts.length === 1) return (parts[0] ?? 'Q').slice(0, 2).toUpperCase();
  return `${parts[0]?.[0] ?? ''}${parts[parts.length - 1]?.[0] ?? ''}`.toUpperCase();
}

export function App() {
  const [session, setSession] = useState<AuthSessionResponse | null>(null);
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState<string | null>(
    null,
  );
  const [pendingInviteCode, setPendingInviteCode] = useState<string | undefined>();
  const [showJoinOtherWorkspace, setShowJoinOtherWorkspace] = useState(false);

  const [activeNav, setActiveNav] = useState<NavId>('overview');
  const [dockOpen, setDockOpen] = useState(false);
  const [dockTab, setDockTab] = useState<DockTab>('diff');
  const [terminalDockOpen, setTerminalDockOpen] = useState(false);
  const [execDrawerOpen, setExecDrawerOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);

  const [selectedDiffPath, setSelectedDiffPath] = useState(
    PHASE1_DIFF_PREVIEWS[0]?.path ?? '',
  );
  const [apiLogs, setApiLogs] = useState<ApiLogEntry[]>([]);

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthState, setHealthState] = useState<BackendHealthState>('checking');
  const [healthLatencyMs, setHealthLatencyMs] = useState<number | null>(null);

  const [cwd, setCwd] = useState('');
  const [pendingTerminalCmd, setPendingTerminalCmd] = useState<string | null>(null);
  const [skills, setSkills] = useState<InstalledSkillInfo[]>([]);
  const [skillsLoading, setSkillsLoading] = useState(false);
  const [executions, setExecutions] = useState<ExecutionRun[]>(() =>
    loadSavedExecutions(),
  );
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);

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

  const activeMembership = useMemo(() => {
    if (!session) return null;
    if (selectedWorkspaceId) {
      const match = session.memberships.find(
        (m) => m.workspaceId === selectedWorkspaceId,
      );
      if (match) return match;
    }
    return session.memberships[0] ?? null;
  }, [session, selectedWorkspaceId]);

  const workspaceId = activeMembership?.workspaceId ?? '';
  const role: WorkspaceRole = activeMembership?.role ?? 'member';

  useEffect(() => {
    saveExecutions(executions);
  }, [executions]);

  useEffect(() => {
    return onApiLog((entry) => {
      setApiLogs((prev) => [entry, ...prev].slice(0, 60));
    });
  }, []);

  const refreshHealth = useCallback(async () => {
    setHealthState('checking');
    const started = performance.now();
    try {
      const res = await api.health();
      const latency = Math.round(performance.now() - started);
      setHealth(res);
      setHealthLatencyMs(latency);
      setHealthState(latency > 4500 ? 'sleeping' : 'live');
    } catch {
      setHealth(null);
      setHealthLatencyMs(null);
      setHealthState('error');
    }
  }, []);

  const refreshSkills = useCallback(async () => {
    setSkillsLoading(true);
    try {
      const list = await listInstalledSkills(cwd || undefined);
      setSkills(list);
    } catch {
      setSkills([]);
    } finally {
      setSkillsLoading(false);
    }
  }, [cwd]);

  useEffect(() => {
    void refreshHealth();
    const interval = window.setInterval(() => {
      void refreshHealth();
    }, 60_000);
    return () => window.clearInterval(interval);
  }, [refreshHealth]);

  useEffect(() => {
    api
      .listProviders()
      .then((res) => setProviders(res.providers))
      .catch(() => setProviders([]));
  }, []);

  useEffect(() => {
    void getDefaultCwd()
      .then((dir) => setCwd((prev) => prev || dir))
      .catch(() => {});
    void refreshSkills();
  }, [refreshSkills]);

  // Global keyboard shortcuts: Ctrl/Cmd+K (search), Ctrl+` (terminal dock)
  useEffect(() => {
    if (!session) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      } else if (e.ctrlKey && e.key === '`') {
        e.preventDefault();
        setTerminalDockOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [session]);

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

  const handleRunStart = useCallback((run: ExecutionRun) => {
    setExecutions((prev) => [run, ...prev].slice(0, 40));
    setSelectedRunId(run.id);
  }, []);

  const handleRunAppendLog = useCallback((runId: string, line: ExecutionLogLine) => {
    setExecutions((prev) =>
      prev.map((run) =>
        run.id === runId
          ? { ...run, logs: [...run.logs, line].slice(-200) }
          : run,
      ),
    );
  }, []);

  const handleRunFinish = useCallback(
    (
      runId: string,
      patch: Partial<
        Pick<
          ExecutionRun,
          'status' | 'durationMs' | 'exitCode' | 'summary' | 'logs'
        >
      >,
    ) => {
      setExecutions((prev) =>
        prev.map((run) => (run.id === runId ? { ...run, ...patch } : run)),
      );
    },
    [],
  );

  async function handleAuthenticated(
    nextSession: AuthSessionResponse,
    inviteCode?: string,
  ) {
    await keychainSet('session:refreshToken', nextSession.refreshToken);
    setPendingInviteCode(inviteCode);
    setSession(nextSession);
    setSelectedWorkspaceId(nextSession.memberships[0]?.workspaceId ?? null);
    setShowJoinOtherWorkspace(false);
    setActiveNav('overview');
  }

  function handleJoinedWorkspace(
    membership: AuthSessionResponse['memberships'][number],
  ) {
    if (!session) return;
    setSession({
      ...session,
      memberships: [membership, ...session.memberships],
    });
    setSelectedWorkspaceId(membership.workspaceId);
    setPendingInviteCode(undefined);
    setShowJoinOtherWorkspace(false);
  }

  async function handleLogout() {
    if (session) {
      await api.logout(session.accessToken).catch(() => {});
    }
    await keychainDelete('session:refreshToken');
    setSession(null);
    setSelectedWorkspaceId(null);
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
    setExecDrawerOpen(false);
    setDockTab('diff');
    setDockOpen(true);
  }

  function sendCommandToTerminal(command: string) {
    setPendingTerminalCmd(command);
    if (activeNav !== 'terminal') {
      setTerminalDockOpen(true);
    }
  }

  const openWarnings = warnings.filter((w) => w.status === 'open');
  const runningCount = executions.filter((r) => r.status === 'running').length;

  const navPaletteActions: PaletteItem[] = ALL_NAV_ITEMS.map((item) => ({
    id: `nav-${item.id}`,
    group: 'Navegación',
    label: item.label,
    onSelect: () => setActiveNav(item.id),
  }));

  const quickPaletteActions: PaletteItem[] = [
    {
      id: 'qa-terminal',
      group: 'Acción rápida',
      label: terminalDockOpen
        ? 'Ocultar terminal acoplable'
        : 'Abrir terminal acoplable',
      hint: 'Atajo: Ctrl+`',
      onSelect: () => setTerminalDockOpen((v) => !v),
    },
    {
      id: 'qa-execs',
      group: 'Acción rápida',
      label: 'Abrir historial de ejecuciones',
      onSelect: () => {
        setDockOpen(false);
        setExecDrawerOpen(true);
      },
    },
    {
      id: 'qa-health',
      group: 'Acción rápida',
      label: 'Verificar salud del backend (Render)',
      onSelect: () => void refreshHealth(),
    },
    {
      id: 'qa-context',
      group: 'Acción rápida',
      label: 'Ver CONTEXT.md activo',
      onSelect: () => setShowContextModal(true),
    },
  ];

  if (!session) {
    return (
      <LoginView onAuthenticated={(s, code) => void handleAuthenticated(s, code)} />
    );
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
      id: 'bg-health',
      label: `Control Plane (${healthState === 'live' ? 'Live' : healthState})`,
      meta: health?.storeMode === 'postgres' ? 'Aiven PostgreSQL + pg-boss' : '/health',
      status: healthState === 'live' ? 'done' : healthState === 'checking' ? 'running' : 'idle',
    },
    {
      id: 'bg-ctx',
      label: `Context Sync (${context?.contextVersionId ?? 'v0.2.0'})`,
      meta: 'SSOT: main/CONTEXT.md',
      status: context ? 'done' : 'idle',
    },
    {
      id: 'bg-skills',
      label: `Skills catalog (${skills.length})`,
      meta: '.agents/skills/',
      status: skillsLoading ? 'running' : 'done',
    },
    {
      id: 'bg-exec',
      label: `Local Executions (${executions.length})`,
      meta: runningCount > 0 ? `${runningCount} en curso` : 'Inactivo',
      status: runningCount > 0 ? 'running' : 'idle',
    },
  ];

  const activeNavLabel =
    ALL_NAV_ITEMS.find((i) => i.id === activeNav)?.label ?? 'Overview';

  const healthPill =
    healthState === 'live'
      ? {
          label: `Render Live · ${healthLatencyMs ?? 0} ms`,
          classes: 'border-[#BBF7D0] bg-[#ECFDF3] text-[#15803D]',
          dot: 'bg-[#15803D]',
        }
      : healthState === 'sleeping'
        ? {
            label: 'Render Sleeping',
            classes: 'border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]',
            dot: 'bg-[#B45309]',
          }
        : healthState === 'checking'
          ? {
              label: 'Verificando API',
              classes: 'border-[#C7D2FE] bg-[#EEF0FF] text-[#4338CA]',
              dot: 'bg-[#635BFF]',
            }
          : {
              label: 'API Error',
              classes: 'border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]',
              dot: 'bg-[#B91C1C]',
            };

  return (
    <div className="flex h-screen w-full overflow-hidden bg-[#F7F8FB] text-[#101828]">
      {/* Dark Control-Plane Sidebar */}
      <aside className="flex w-[248px] shrink-0 flex-col border-r border-white/10 bg-[#11141D] text-[#F3F5FA]">
        {/* Brand + Workspace Selector */}
        <div className="border-b border-white/10 px-4 py-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <QuetzalcoatlLogo className="h-7 w-7 shrink-0" variant="dark" />
              <div className="min-w-0">
                <div className="truncate text-[14px] font-semibold tracking-tight text-white">
                  Quetzalcóatl
                </div>
                <div className="text-[11px] text-[#9AA3B5]">Control plane</div>
              </div>
            </div>
            <span className="rounded-md border border-white/10 bg-[#141824] px-2 py-0.5 text-[10px] font-medium capitalize text-[#C7D2FE]">
              {role}
            </span>
          </div>

          <div className="mt-3 flex items-center gap-1.5">
            {session.memberships.length > 1 ? (
              <select
                value={workspaceId}
                onChange={(e) => setSelectedWorkspaceId(e.target.value)}
                aria-label="Seleccionar workspace"
                className="min-w-0 flex-1 rounded-lg border border-white/10 bg-[#141824] px-2.5 py-1.5 text-[12px] font-medium text-[#F3F5FA] focus:border-[#635BFF] focus:outline-none"
              >
                {session.memberships.map((m) => (
                  <option key={m.workspaceId} value={m.workspaceId}>
                    {m.workspaceName}
                  </option>
                ))}
              </select>
            ) : (
              <div className="min-w-0 flex-1 truncate rounded-lg border border-white/10 bg-[#141824] px-2.5 py-1.5 text-[12px] font-medium text-[#F3F5FA]">
                {activeMembership.workspaceName}
              </div>
            )}
            <button
              type="button"
              onClick={() => setShowJoinOtherWorkspace(true)}
              title="Canjear código de invitación"
              aria-label="Canjear código de invitación"
              className="inline-flex h-8 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-[#141824] px-2 text-[#9AA3B5] transition-colors hover:border-[#635BFF] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF]"
            >
              <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Grouped Navigation */}
        <nav
          aria-label="Navegación principal"
          className="flex-1 overflow-y-auto px-3 py-3"
        >
          {NAV_GROUPS.map((group, groupIdx) => (
            <div key={group.label} className={groupIdx > 0 ? 'mt-5' : ''}>
              <div className="px-2.5 pb-1.5 text-[11px] font-medium text-[#7E889E]">
                {group.label}
              </div>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = activeNav === item.id;
                  const count =
                    item.id === 'governance' && openWarnings.length > 0
                      ? openWarnings.length
                      : item.id === 'kanban' && tasks.length > 0
                        ? tasks.length
                        : item.id === 'byok' && keys.length > 0
                          ? keys.length
                          : item.id === 'skills' && skills.length > 0
                            ? skills.length
                            : item.id === 'executions' && executions.length > 0
                              ? executions.length
                              : null;

                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setActiveNav(item.id)}
                      aria-current={active ? 'page' : undefined}
                      className={`flex h-9 w-full items-center justify-between gap-2 rounded-[10px] px-2.5 text-left text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF] ${
                        active
                          ? 'bg-[#635BFF] text-white'
                          : 'text-[#9AA3B5] hover:bg-[#1C2233] hover:text-[#F3F5FA]'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <Icon
                          className="h-4 w-4 shrink-0"
                          strokeWidth={1.6}
                          aria-hidden="true"
                        />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {count !== null && (
                        <span
                          className={`font-mono text-[11px] tabular-nums ${
                            active
                              ? 'text-white/90'
                              : item.id === 'governance' && openWarnings.length > 0
                                ? 'rounded-full bg-[#B91C1C]/25 px-1.5 py-0.5 text-[#FCA5A5]'
                                : 'text-[#7E889E]'
                          }`}
                        >
                          {count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Session Footer */}
        <div className="border-t border-white/10 p-3">
          <div className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#141824] px-3 py-2">
            <div className="min-w-0">
              <div className="truncate text-[12px] font-medium text-[#F3F5FA]">
                {session.user.displayName}
              </div>
              <div className="truncate text-[11px] text-[#9AA3B5]">
                {session.user.email}
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleLogout()}
              title="Cerrar sesión"
              aria-label="Cerrar sesión"
              className="rounded-lg p-1.5 text-[#9AA3B5] transition-colors hover:bg-[#1C2233] hover:text-[#FCA5A5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF]"
            >
              <LogOut className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Compact White Topbar */}
        <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-[#E6E8F0] bg-white px-5">
          <div className="flex min-w-0 items-center gap-3">
            <span className="truncate text-[14px] font-semibold text-[#101828]">
              {activeNavLabel}
            </span>
            <button
              type="button"
              onClick={() => setShowContextModal(true)}
              title="Ver CONTEXT.md activo"
              className="hidden items-center gap-1.5 rounded-full border border-[#E6E8F0] bg-[#F7F8FB] px-2.5 py-0.5 font-mono text-[11px] text-[#475467] transition-colors hover:border-[#635BFF] hover:text-[#101828] sm:inline-flex"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-[#15803D]" aria-hidden="true" />
              {context?.contextVersionId ?? 'v0.2.0'}
            </button>
          </div>

          {/* Search trigger */}
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className="hidden h-9 w-72 items-center justify-between rounded-[10px] border border-[#E6E8F0] bg-[#F7F8FB] px-3 text-[12.5px] text-[#667085] transition-colors hover:border-[#C7D2FE] hover:text-[#101828] md:flex focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF]"
          >
            <span className="flex items-center gap-2">
              <Search className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
              Buscar...
            </span>
            <kbd className="rounded border border-[#E6E8F0] bg-white px-1.5 py-0.5 font-mono text-[10px] text-[#475467]">
              Ctrl K
            </kbd>
          </button>

          {/* Right controls */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void refreshHealth()}
              title="Verificar salud de Render"
              className={`hidden items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium tabular-nums transition-colors hover:opacity-90 lg:inline-flex focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF] ${healthPill.classes}`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${healthPill.dot}`}
                aria-hidden="true"
              />
              {healthPill.label}
            </button>

            <button
              type="button"
              onClick={() => setTerminalDockOpen((v) => !v)}
              title="Alternar terminal acoplable (Ctrl+`)"
              aria-pressed={terminalDockOpen}
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[12px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF] ${
                terminalDockOpen
                  ? 'border-[#635BFF] bg-[#EEF0FF] text-[#4338CA]'
                  : 'border-[#E6E8F0] bg-white text-[#475467] hover:text-[#101828]'
              }`}
            >
              <Terminal className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
              <span className="hidden xl:inline">Terminal</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setDockOpen(false);
                setExecDrawerOpen((v) => !v);
              }}
              title="Historial de ejecuciones"
              aria-pressed={execDrawerOpen}
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[12px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF] ${
                execDrawerOpen
                  ? 'border-[#635BFF] bg-[#EEF0FF] text-[#4338CA]'
                  : 'border-[#E6E8F0] bg-white text-[#475467] hover:text-[#101828]'
              }`}
            >
              <History className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
              <span className="hidden xl:inline">Runs</span>
              {runningCount > 0 && (
                <span className="rounded-full bg-[#635BFF] px-1.5 text-[10px] text-white tabular-nums">
                  {runningCount}
                </span>
              )}
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                aria-label="Notificaciones y alertas"
                aria-expanded={notifOpen}
                className="relative flex h-8 w-8 items-center justify-center rounded-lg border border-[#E6E8F0] bg-white text-[#475467] hover:text-[#101828] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF]"
              >
                <Bell className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
                {openWarnings.length > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#B91C1C] px-1 text-[10px] font-medium text-white tabular-nums">
                    {openWarnings.length}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute top-10 right-0 z-30 w-80 overflow-hidden rounded-2xl border border-[#E6E8F0] bg-white shadow-[0_12px_32px_rgba(16,24,40,0.12)]">
                  <div className="flex items-center justify-between border-b border-[#E6E8F0] px-4 py-2.5">
                    <span className="text-[12.5px] font-semibold text-[#101828]">
                      Alertas abiertas ({openWarnings.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setNotifOpen(false);
                        setActiveNav('governance');
                      }}
                      className="text-[11px] font-medium text-[#635BFF] hover:underline"
                    >
                      Ver todas
                    </button>
                  </div>
                  <div className="max-h-64 divide-y divide-[#E6E8F0] overflow-y-auto">
                    {openWarnings.length === 0 ? (
                      <div className="px-4 py-6 text-center text-[12px] text-[#667085]">
                        Sin alertas pendientes.
                      </div>
                    ) : (
                      openWarnings.slice(0, 5).map((w) => (
                        <div key={w.id} className="px-4 py-2.5 text-[12px]">
                          <div className="font-medium text-[#101828]">
                            {w.title}
                          </div>
                          <div className="mt-0.5 line-clamp-2 text-[11px] text-[#667085]">
                            {w.description}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                setExecDrawerOpen(false);
                setDockOpen((v) => !v);
              }}
              title="Panel de Diff y logs API"
              aria-pressed={dockOpen}
              className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2 text-[12px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF] ${
                dockOpen
                  ? 'border-[#635BFF] bg-[#EEF0FF] text-[#4338CA]'
                  : 'border-[#E6E8F0] bg-white text-[#475467] hover:text-[#101828]'
              }`}
            >
              <PanelRightOpen className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => setActiveNav('settings')}
              title={session.user.displayName}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#11141D] text-[11px] font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF]"
            >
              {userInitials(session.user.displayName)}
            </button>
          </div>
        </header>

        {/* Body + optional side drawers + optional bottom dock terminal */}
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
            <main className="min-h-0 flex-1 overflow-hidden bg-[#F7F8FB]">
              {activeNav === 'overview' && (
                <OverviewModule
                  metrics={metrics}
                  keys={keys}
                  changesets={changesets}
                  executions={executions}
                  health={health}
                  healthState={healthState}
                  healthLatencyMs={healthLatencyMs}
                  onRefreshHealth={refreshHealth}
                  onNavigate={(target) => setActiveNav(target)}
                  onOpenTerminalDock={() => setTerminalDockOpen(true)}
                />
              )}
              {activeNav === 'analytics' && <MetricsModule metrics={metrics} />}
              {activeNav === 'skills' && (
                <SkillsModule
                  workspaceId={workspaceId}
                  token={session.accessToken}
                  skills={skills}
                  loading={skillsLoading}
                  onRefreshSkills={refreshSkills}
                  onRunStart={handleRunStart}
                  onRunFinish={handleRunFinish}
                  onSendToChat={(promptText) => {
                    setDraftPrompt(promptText);
                    setActiveNav('chat');
                  }}
                  onSendCommandToTerminal={sendCommandToTerminal}
                />
              )}
              {activeNav === 'terminal' && (
                <TerminalPanel
                  mode="page"
                  cwd={cwd}
                  onCwdChange={setCwd}
                  onRunStart={handleRunStart}
                  onRunAppendLog={handleRunAppendLog}
                  onRunFinish={handleRunFinish}
                  pendingCommand={pendingTerminalCmd}
                  onPendingCommandConsumed={() => setPendingTerminalCmd(null)}
                />
              )}
              {activeNav === 'executions' && (
                <ExecutionDrawer
                  mode="page"
                  runs={executions}
                  selectedRunId={selectedRunId}
                  onSelectRun={setSelectedRunId}
                  onClearHistory={() => {
                    setExecutions([]);
                    setSelectedRunId(null);
                  }}
                  onRerunTerminal={(cmd) => sendCommandToTerminal(cmd)}
                />
              )}
              {activeNav === 'audit' && (
                <AuditModule
                  workspaceId={workspaceId}
                  token={session.accessToken}
                  role={role}
                  contextVersionId={context?.contextVersionId ?? 'v0.2.0'}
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
                  contextVersionId={context?.contextVersionId ?? 'v0.2.0'}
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
                  contextVersionId={context?.contextVersionId ?? 'v0.2.0'}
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

            {terminalDockOpen && activeNav !== 'terminal' && (
              <TerminalPanel
                mode="dock"
                cwd={cwd}
                onCwdChange={setCwd}
                onRunStart={handleRunStart}
                onRunAppendLog={handleRunAppendLog}
                onRunFinish={handleRunFinish}
                onClose={() => setTerminalDockOpen(false)}
                pendingCommand={pendingTerminalCmd}
                onPendingCommandConsumed={() => setPendingTerminalCmd(null)}
              />
            )}
          </div>

          {execDrawerOpen && activeNav !== 'executions' && (
            <ExecutionDrawer
              mode="drawer"
              runs={executions}
              selectedRunId={selectedRunId}
              onSelectRun={setSelectedRunId}
              onClearHistory={() => {
                setExecutions([]);
                setSelectedRunId(null);
              }}
              onRerunTerminal={(cmd) => sendCommandToTerminal(cmd)}
              onClose={() => setExecDrawerOpen(false)}
            />
          )}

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
        </div>
      </div>

      {/* Command Palette (Cmd/Ctrl+K) */}
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        navActions={navPaletteActions}
        quickActions={quickPaletteActions}
        skills={skills}
        onSelectSkill={() => setActiveNav('skills')}
      />

      {showContextModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#101828]/40 p-6"
          onClick={() => setShowContextModal(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Contexto Maestro"
            className="flex max-h-[80vh] w-full max-w-3xl flex-col rounded-2xl border border-[#E6E8F0] bg-white shadow-[0_20px_50px_rgba(16,24,40,0.2)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#E6E8F0] px-5 py-3.5">
              <div className="text-[14px] font-semibold text-[#101828]">
                Contexto Maestro — {context?.contextVersionId}
              </div>
              <button
                type="button"
                onClick={() => setShowContextModal(false)}
                aria-label="Cerrar modal"
                className="rounded-lg p-1 text-[#667085] hover:bg-[#F7F8FB] hover:text-[#101828]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <pre className="flex-1 overflow-auto p-5 font-mono text-[12px] leading-relaxed whitespace-pre-wrap text-[#101828]">
              {context?.rawContent}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}
