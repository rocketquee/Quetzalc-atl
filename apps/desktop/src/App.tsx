import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  Plug,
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
  type CatalogModel,
  type ChangeSetRecord,
  type ContextSnapshot,
  type CustomProviderRecord,
  type DecisionRecord,
  type InvitationSummary,
  type KanbanTask,
  type MaskedProviderKey,
  type MetricsTimeseriesResponse,
  type PromptHistoryEntry,
  type ResearchEntry,
  type UserIntegrationSummary,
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
import { UpdateModal } from './components/workspace/UpdateModal.tsx';
import {
  SettingsModal,
  type SettingsSectionId,
} from './components/settings/SettingsModal.tsx';
import {
  EXPERIENCE_MODE_META,
  useAppSettings,
  type ExperienceMode,
} from './lib/settings-store.ts';
import { useCheckpoints } from './lib/checkpoint-store.ts';
import { pushToast } from './lib/toast-store.ts';
import { ExperienceOnboardingModal } from './components/workspace/ExperienceOnboardingModal.tsx';
import { StatusHudBar } from './components/workspace/StatusHudBar.tsx';
import { TimeMachineDrawer } from './components/workspace/TimeMachineDrawer.tsx';
import { ToastViewport } from './components/workspace/ToastViewport.tsx';
import {
  APP_FALLBACK_VERSION,
  checkForAppUpdate,
  downloadAndInstallUpdate,
  getCurrentAppVersion,
  type AvailableAppUpdate,
  type UpdateDownloadProgress,
} from './lib/updater.ts';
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
  ApiHttpError,
  getServerWakeState,
  onApiLog,
  onServerWakeState,
  registerSessionRefresher,
  type ApiLogEntry,
  type HealthResponse,
  type ProviderInfo,
  type ServerWakeState,
} from './lib/api.ts';
import {
  getDefaultCwd,
  listInstalledSkills,
  type InstalledSkillInfo,
} from './lib/desktop-runtime.ts';
import {
  buildRedactedOutputSummary,
  loadSavedExecutions,
  mergeSyncedExecutions,
  redactExecutionText,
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
import {
  defaultProviderPrefs,
  loadProviderPrefs,
  loadSyncedModelsCache,
  saveProviderPrefs,
  saveSyncedModelsCache,
  type ProviderWorkspacePrefs,
  type SyncedProviderCacheEntry,
} from './lib/providers-catalog.ts';
import { PHASE1_DIFF_PREVIEWS } from './lib/workspace-data.ts';
import { AuditModule } from './modules/AuditModule.tsx';
import { ByokModule } from './modules/ByokModule.tsx';
import { CalendarModule } from './modules/CalendarModule.tsx';
import { ChatModule } from './modules/ChatModule.tsx';
import { ExtensionsModule } from './modules/ExtensionsModule.tsx';
import { GovernanceModule } from './modules/GovernanceModule.tsx';
import { KanbanModule } from './modules/KanbanModule.tsx';
import { MetricsModule } from './modules/MetricsModule.tsx';
import {
  OverviewModule,
  type BackendHealthState,
} from './modules/OverviewModule.tsx';
import { PromptStudioModule } from './modules/PromptStudioModule.tsx';
import { ResearchModule } from './modules/ResearchModule.tsx';
import { SettingsModule, type UiDensity } from './modules/SettingsModule.tsx';
import { SkillsModule } from './modules/SkillsModule.tsx';

const UI_PREFS_SLOT = 'qtz_ui_v2';

function loadUiDensity(): UiDensity {
  try {
    return window.localStorage.getItem(UI_PREFS_SLOT) === 'compact'
      ? 'compact'
      : 'comfortable';
  } catch {
    return 'comfortable';
  }
}

type NavId =
  | 'overview'
  | 'analytics'
  | 'skills'
  | 'terminal'
  | 'byok'
  | 'extensions'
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
      { id: 'extensions', label: 'Extensiones', icon: Plug },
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
  const sessionRef = useRef<AuthSessionResponse | null>(null);
  sessionRef.current = session;
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState<string | null>(
    null,
  );
  const [pendingInviteCode, setPendingInviteCode] = useState<string | undefined>();
  const [showJoinOtherWorkspace, setShowJoinOtherWorkspace] = useState(false);

  const {
    settings: appSettings,
    lastSavedAt: settingsLastSavedAt,
    updateSetting: updateAppSetting,
    resetSettings: resetAppSettings,
    importSettingsJson: importAppSettingsJson,
  } = useAppSettings();
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [settingsInitialSection, setSettingsInitialSection] =
    useState<SettingsSectionId>('general');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [timeMachineOpen, setTimeMachineOpen] = useState(false);
  const [sessionTokens, setSessionTokens] = useState({ in: 0, out: 0 });
  const { checkpoints } = useCheckpoints();
  const sessionTotalTokens = sessionTokens.in + sessionTokens.out;
  const sessionCostUsd = sessionTotalTokens * 0.0000018;

  const setExperienceMode = useCallback(
    (mode: ExperienceMode) => {
      updateAppSetting('experienceMode', mode);
      pushToast({
        title: `Modo ${EXPERIENCE_MODE_META[mode].label}`,
        description: EXPERIENCE_MODE_META[mode].subtitle,
        tone: mode === 'expert' ? 'gold' : mode === 'intermediate' ? 'cyan' : 'jade',
      });
    },
    [updateAppSetting],
  );

  const cycleExperienceMode = useCallback(() => {
    const order: ExperienceMode[] = ['beginner', 'intermediate', 'expert'];
    const idx = order.indexOf(appSettings.experienceMode);
    const next = order[(idx + 1) % order.length] ?? 'intermediate';
    setExperienceMode(next);
  }, [appSettings.experienceMode, setExperienceMode]);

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
  const [wakeState, setWakeState] = useState<ServerWakeState>(() =>
    getServerWakeState(),
  );

  const [cwd, setCwd] = useState('');
  const [pendingTerminalCmd, setPendingTerminalCmd] = useState<string | null>(null);
  const [skills, setSkills] = useState<InstalledSkillInfo[]>([]);
  const [skillsLoading, setSkillsLoading] = useState(false);
  const [executions, setExecutions] = useState<ExecutionRun[]>(() =>
    loadSavedExecutions(),
  );
  const executionsRef = useRef<ExecutionRun[]>(executions);
  executionsRef.current = executions;
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);

  const [providers, setProviders] = useState<ProviderInfo[]>([]);
  const [providerPrefs, setProviderPrefs] = useState<ProviderWorkspacePrefs>(() =>
    defaultProviderPrefs(),
  );
  const [customProviders, setCustomProviders] = useState<CustomProviderRecord[]>(
    [],
  );
  const [syncedModelsCache, setSyncedModelsCache] = useState<
    Record<string, SyncedProviderCacheEntry>
  >({});

  const syncedModelsByProvider = useMemo(() => {
    const map: Record<string, CatalogModel[]> = {};
    for (const [provId, entry] of Object.entries(syncedModelsCache)) {
      if (Array.isArray(entry.models) && entry.models.length > 0) {
        map[provId] = entry.models;
      }
    }
    return map;
  }, [syncedModelsCache]);

  const [context, setContext] = useState<ContextSnapshot | null>(null);
  const [keys, setKeys] = useState<MaskedProviderKey[]>([]);
  const [tasks, setTasks] = useState<KanbanTask[]>([]);
  const [invitations, setInvitations] = useState<InvitationSummary[]>([]);
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [metrics, setMetrics] = useState<WorkspaceMetrics | null>(null);
  const [timeseries, setTimeseries] =
    useState<MetricsTimeseriesResponse | null>(null);
  const [warnings, setWarnings] = useState<WorkspaceWarning[]>([]);
  const [decisions, setDecisions] = useState<DecisionRecord[]>([]);
  const [promptHistory, setPromptHistory] = useState<PromptHistoryEntry[]>([]);
  const [researchEntries, setResearchEntries] = useState<ResearchEntry[]>([]);
  const [changesets, setChangesets] = useState<ChangeSetRecord[]>([]);
  const [modelCatalog, setModelCatalog] =
    useState<WorkspaceModelsResponse | null>(null);
  const [integrations, setIntegrations] = useState<UserIntegrationSummary[]>(
    [],
  );
  const [googleExtConfigured, setGoogleExtConfigured] = useState(false);
  const [selectedChangeSetId, setSelectedChangeSetId] = useState<string | null>(
    null,
  );
  const [draftPrompt, setDraftPrompt] = useState<string | null>(null);
  const [draftImagePrompt, setDraftImagePrompt] = useState<string | null>(null);
  const [showContextModal, setShowContextModal] = useState(false);
  const [uiDensity, setUiDensity] = useState<UiDensity>(() => loadUiDensity());

  // In-app updater state
  const [appVersion, setAppVersion] = useState(APP_FALLBACK_VERSION);
  const [availableUpdate, setAvailableUpdate] =
    useState<AvailableAppUpdate | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [lastUpdateCheckedAt, setLastUpdateCheckedAt] = useState<string | null>(
    null,
  );
  const [updateStatusNote, setUpdateStatusNote] = useState<string | null>(null);
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [dismissedUpdateVersion, setDismissedUpdateVersion] = useState<
    string | null
  >(null);
  const [updateProgress, setUpdateProgress] = useState<UpdateDownloadProgress>({
    stage: 'idle',
    downloadedBytes: 0,
    totalBytes: null,
    percent: 0,
  });

  const handleCheckForUpdates = useCallback(
    async (options?: { manual?: boolean }) => {
      setCheckingUpdate(true);
      setUpdateProgress({
        stage: 'idle',
        downloadedBytes: 0,
        totalBytes: null,
        percent: 0,
      });
      try {
        const result = await checkForAppUpdate();
        setAppVersion(result.currentVersion);
        setLastUpdateCheckedAt(result.checkedAt);
        setUpdateStatusNote(result.note ?? result.errorDetail ?? null);
        if (result.available && result.update) {
          setAvailableUpdate(result.update);
          if (
            options?.manual ||
            dismissedUpdateVersion !== result.update.version
          ) {
            setUpdateModalOpen(true);
          }
        } else {
          setAvailableUpdate(null);
        }
      } catch (err) {
        setUpdateStatusNote(
          err instanceof Error
            ? err.message
            : typeof err === 'string'
              ? err
              : 'Error inesperado al buscar actualizaciones.',
        );
      } finally {
        setCheckingUpdate(false);
      }
    },
    [dismissedUpdateVersion],
  );

  const handleInstallUpdate = useCallback(async () => {
    if (!availableUpdate) return;
    try {
      await downloadAndInstallUpdate(availableUpdate, setUpdateProgress);
    } catch {
      // Progress state already holds the error message
    }
  }, [availableUpdate]);

  useEffect(() => {
    void getCurrentAppVersion().then(setAppVersion);
    if (!appSettings.checkUpdatesOnStart) return;
    const timer = window.setTimeout(() => {
      void handleCheckForUpdates({ manual: false });
    }, 2000);
    return () => window.clearTimeout(timer);
  }, []);

  const handleUiDensityChange = useCallback((next: UiDensity) => {
    setUiDensity(next);
    try {
      window.localStorage.setItem(UI_PREFS_SLOT, next);
    } catch {
      // ignore storage errors
    }
  }, []);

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
    if (!workspaceId) return;
    setProviderPrefs(loadProviderPrefs(workspaceId));
    setSyncedModelsCache(loadSyncedModelsCache(workspaceId));
  }, [workspaceId]);

  const handleSyncedProviderCacheUpdate = useCallback(
    (providerId: string, entry: SyncedProviderCacheEntry) => {
      setSyncedModelsCache((prev) => {
        const next = { ...prev, [providerId]: entry };
        if (workspaceId) {
          saveSyncedModelsCache(workspaceId, next);
        }
        return next;
      });
    },
    [workspaceId],
  );

  const handleToggleProvider = useCallback(
    (id: string) => {
      if (!workspaceId) return;
      setProviderPrefs((prev) => {
        const next: ProviderWorkspacePrefs = {
          ...prev,
          enabled: { ...prev.enabled, [id]: !(prev.enabled[id] ?? false) },
        };
        saveProviderPrefs(workspaceId, next);
        return next;
      });
    },
    [workspaceId],
  );

  const handleToggleFavoriteProvider = useCallback(
    (id: string) => {
      if (!workspaceId) return;
      setProviderPrefs((prev) => {
        const exists = prev.favorites.includes(id);
        const nextFavorites = exists
          ? prev.favorites.filter((x) => x !== id)
          : [...prev.favorites, id];
        const next: ProviderWorkspacePrefs = {
          ...prev,
          favorites: nextFavorites,
        };
        saveProviderPrefs(workspaceId, next);
        return next;
      });
    },
    [workspaceId],
  );

  const handleUpdateDefaultModel = useCallback(
    (id: string, model: string) => {
      if (!workspaceId) return;
      setProviderPrefs((prev) => {
        const next: ProviderWorkspacePrefs = {
          ...prev,
          defaultModel: { ...prev.defaultModel, [id]: model },
        };
        saveProviderPrefs(workspaceId, next);
        return next;
      });
    },
    [workspaceId],
  );

  const handleAddCustomProvider = useCallback((record: CustomProviderRecord) => {
    setCustomProviders((prev) => [...prev, record]);
  }, []);

  const handleUpdateCustomProvider = useCallback((record: CustomProviderRecord) => {
    setCustomProviders((prev) =>
      prev.map((item) => (item.id === record.id ? record : item)),
    );
  }, []);

  const handleDeleteCustomProvider = useCallback(
    async (providerId: string) => {
      if (!session || !workspaceId) return;
      await api.deleteCustomProvider(workspaceId, providerId, session.accessToken);
      setCustomProviders((prev) =>
        prev.filter((item) => item.providerId !== providerId),
      );
      await loadWorkspaceData();
    },
    [session, workspaceId],
  );

  useEffect(() => {
    saveExecutions(executions);
  }, [executions]);

  useEffect(() => {
    return onApiLog((entry) => {
      setApiLogs((prev) => [entry, ...prev].slice(0, 60));
    });
  }, []);

  useEffect(() => {
    return onServerWakeState((next) => {
      setWakeState(next);
      if (next.status === 'waking') {
        setHealthState('sleeping');
      } else if (next.status === 'live') {
        setHealthState((prev) => (prev === 'error' || prev === 'sleeping' ? 'live' : prev));
      }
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

  useEffect(() => {
    if (!session) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (!appSettings.enableGlobalShortcuts) return;
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      if (mod && key === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      } else if (mod && e.shiftKey && key === 'z') {
        e.preventDefault();
        updateAppSetting('zenMode', !appSettings.zenMode);
        pushToast({
          title: appSettings.zenMode ? 'Modo Zen desactivado' : 'Modo Zen activado',
          description: appSettings.zenMode
            ? 'Paneles y barra de estado restaurados.'
            : 'Pulsa Ctrl+Shift+Z para salir.',
          tone: 'gold',
        });
      } else if (mod && key === 'f' && activeNav === 'chat') {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent('qtz:chat-search'));
      } else if (mod && e.key === ',') {
        e.preventDefault();
        setSettingsModalOpen((prev) => !prev);
      } else if (mod && key === 'b') {
        e.preventDefault();
        setSidebarCollapsed((prev) => !prev);
      } else if (mod && key === 'n') {
        e.preventDefault();
        setActiveNav('chat');
      } else if (mod && key === 'j') {
        e.preventDefault();
        if (activeNav === 'chat') {
          window.dispatchEvent(new CustomEvent('qtz:toggle-chat-inspector'));
        } else {
          setExecDrawerOpen(false);
          setDockOpen((prev) => !prev);
        }
      } else if (e.ctrlKey && e.key === '`') {
        e.preventDefault();
        setTerminalDockOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    session,
    appSettings.enableGlobalShortcuts,
    appSettings.zenMode,
    activeNav,
    updateAppSetting,
  ]);

  const refreshActiveSession = useCallback(async (): Promise<string | null> => {
    const rt =
      sessionRef.current?.refreshToken ??
      (isTauriRuntime()
        ? await keychainGet('session:refreshToken').catch(() => null)
        : null);
    if (!rt) return null;
    try {
      const next = await api.refresh(rt);
      if (isTauriRuntime()) {
        await keychainSet('session:refreshToken', next.refreshToken).catch(
          () => {},
        );
      }
      setSession(next);
      return next.accessToken;
    } catch (err) {
      if (
        err instanceof ApiHttpError &&
        (err.status === 401 || err.status === 403)
      ) {
        if (isTauriRuntime()) {
          await keychainDelete('session:refreshToken').catch(() => {});
        }
        setSession(null);
      }
      return null;
    }
  }, []);

  useEffect(() => {
    registerSessionRefresher(refreshActiveSession);
    return () => registerSessionRefresher(null);
  }, [refreshActiveSession]);

  useEffect(() => {
    if (!session) return;
    const ttlMs = Math.max(60_000, (session.expiresInSeconds - 180) * 1000);
    const timer = window.setTimeout(() => {
      void refreshActiveSession();
    }, ttlMs);
    return () => window.clearTimeout(timer);
  }, [session, refreshActiveSession]);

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
      .catch(async (err) => {
        if (
          err instanceof ApiHttpError &&
          (err.status === 401 || err.status === 403)
        ) {
          await keychainDelete('session:refreshToken').catch(() => {});
        }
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
    const localProviders: AIProvider[] = localChecks.filter(
      (p): p is Exclude<typeof p, null> => p !== null,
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
      tsRes,
      execsRes,
      intRes,
      customProvRes,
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
      api
        .getMetricsTimeseries(session.accessToken, { workspaceId, days: 7 })
        .catch(() => null),
      api
        .listExecutions(session.accessToken, { workspaceId, limit: 40 })
        .catch(() => null),
      api.listIntegrations(workspaceId, session.accessToken).catch(() => null),
      api.listCustomProviders(workspaceId, session.accessToken).catch(() => null),
    ]);
    setContext(ctxRes.context);
    setKeys(keysRes.keys);
    setTasks(tasksRes.tasks);
    setMembers(membersRes.members);
    setMetrics(metricsRes.metrics);
    setTimeseries(tsRes);
    if (intRes) {
      setIntegrations(intRes.integrations);
      setGoogleExtConfigured(intRes.googleOAuthConfigured);
    }
    if (customProvRes) {
      setCustomProviders(customProvRes.providers);
    }
    if (execsRes) {
      setExecutions((prev) => mergeSyncedExecutions(prev, execsRes.executions));
    }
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
      const existing = executionsRef.current.find((run) => run.id === runId);
      const snapshot = existing ? { ...existing, ...patch } : null;

      setExecutions((prev) =>
        prev.map((run) => (run.id === runId ? { ...run, ...patch } : run)),
      );

      if (session && workspaceId && snapshot) {
        api
          .syncExecution(session.accessToken, {
            workspaceId,
            clientRunId: snapshot.id,
            kind: snapshot.kind,
            title: redactExecutionText(snapshot.title, 160),
            commandOrTarget: redactExecutionText(snapshot.commandOrTarget, 500),
            status: snapshot.status,
            durationMs: Math.max(0, Math.round(snapshot.durationMs)),
            exitCode: snapshot.exitCode ?? null,
            outputSummary: buildRedactedOutputSummary(
              snapshot.logs,
              snapshot.summary,
            ),
            startedAt: snapshot.startedAt,
          })
          .then(() => {
            setExecutions((prev) =>
              prev.map((run) =>
                run.id === runId ? { ...run, synced: true } : run,
              ),
            );
          })
          .catch(() => {
            // Keep local cache intact if cloud sync fails silently
          });
      }
    },
    [session, workspaceId],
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
    setTimeseries(null);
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

  const settingsSectionPalette: Array<{ id: SettingsSectionId; label: string }> = [
    { id: 'general', label: 'Settings · General' },
    { id: 'appearance', label: 'Settings · Apariencia y Diseño' },
    { id: 'editor', label: 'Settings · Editor y Código' },
    { id: 'chat_ai', label: 'Settings · Chat e IA' },
    { id: 'workspaces', label: 'Settings · Workspaces y Reglas' },
    { id: 'agents', label: 'Settings · Agentes y Permisos' },
    { id: 'terminal', label: 'Settings · Terminal y Procesos' },
    { id: 'extensions_mcp', label: 'Settings · Extensiones y MCP' },
    { id: 'browser', label: 'Settings · Navegador y Web' },
    { id: 'shortcuts', label: 'Settings · Atajos (Shortcuts)' },
    { id: 'notifications_voice', label: 'Settings · Notificaciones y Voz' },
    { id: 'keys_budget', label: 'Settings · API Keys y Presupuesto' },
    { id: 'environment', label: 'Settings · Entorno y Servidor' },
    { id: 'privacy_updates', label: 'Settings · Privacidad y Actualizaciones' },
  ];

  const quickPaletteActions: PaletteItem[] = [
    {
      id: 'mode-beginner',
      group: 'Modo Adaptativo',
      label: 'Cambiar a modo Principiante (Esencial)',
      badge: appSettings.experienceMode === 'beginner' ? 'Activo' : undefined,
      onSelect: () => setExperienceMode('beginner'),
    },
    {
      id: 'mode-intermediate',
      group: 'Modo Adaptativo',
      label: 'Cambiar a modo Intermedio (Profesional)',
      badge: appSettings.experienceMode === 'intermediate' ? 'Activo' : undefined,
      onSelect: () => setExperienceMode('intermediate'),
    },
    {
      id: 'mode-expert',
      group: 'Modo Adaptativo',
      label: 'Cambiar a modo Experto (Arquitecto)',
      badge: appSettings.experienceMode === 'expert' ? 'Activo' : undefined,
      onSelect: () => setExperienceMode('expert'),
    },
    {
      id: 'qa-zen',
      group: 'Vista',
      label: appSettings.zenMode ? 'Salir del Modo Zen' : 'Activar Modo Zen',
      shortcut: 'Ctrl+Shift+Z',
      onSelect: () => updateAppSetting('zenMode', !appSettings.zenMode),
    },
    {
      id: 'qa-split',
      group: 'Vista',
      label: 'Alternar Vista Dividida (Split View / Inspector)',
      shortcut: 'Ctrl+J',
      onSelect: () => {
        if (activeNav === 'chat') {
          window.dispatchEvent(new CustomEvent('qtz:toggle-chat-inspector'));
        } else {
          setActiveNav('chat');
          window.setTimeout(
            () => window.dispatchEvent(new CustomEvent('qtz:toggle-chat-inspector')),
            60,
          );
        }
      },
    },
    {
      id: 'qa-new-chat',
      group: 'Chat',
      label: 'Crear nuevo chat privado',
      shortcut: 'Ctrl+N',
      onSelect: () => {
        setActiveNav('chat');
        window.setTimeout(() => window.dispatchEvent(new CustomEvent('qtz:chat-new')), 80);
      },
    },
    {
      id: 'qa-chat-search',
      group: 'Chat',
      label: 'Buscar en la conversación actual',
      shortcut: 'Ctrl+F',
      onSelect: () => {
        setActiveNav('chat');
        window.setTimeout(() => window.dispatchEvent(new CustomEvent('qtz:chat-search')), 80);
      },
    },
    {
      id: 'qa-export-md',
      group: 'Chat',
      label: 'Exportar chat actual a Markdown (.md)',
      onSelect: () => window.dispatchEvent(new CustomEvent('qtz:chat-export-md')),
    },
    {
      id: 'qa-export-json',
      group: 'Chat',
      label: 'Exportar chat actual a JSON (.json)',
      onSelect: () => window.dispatchEvent(new CustomEvent('qtz:chat-export-json')),
    },
    {
      id: 'qa-timemachine',
      group: 'Obsidiana Pro',
      label: 'Abrir Time Machine (Historial de Checkpoints)',
      badge: `${checkpoints.length}`,
      onSelect: () => setTimeMachineOpen(true),
    },
    {
      id: 'qa-updates',
      group: 'Obsidiana Pro',
      label: `Buscar actualizaciones (v${appVersion})`,
      onSelect: () => {
        void handleCheckForUpdates({ manual: true });
        pushToast({
          title: 'Buscando actualizaciones...',
          description: `Verificando versión más reciente desde v${appVersion}`,
          tone: 'cyan',
        });
      },
    },
    {
      id: 'qa-terminal',
      group: 'Acción rápida',
      label: terminalDockOpen
        ? 'Ocultar terminal acoplable'
        : 'Abrir terminal acoplable',
      shortcut: 'Ctrl+`',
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
    ...settingsSectionPalette.map((sec) => ({
      id: `settings-${sec.id}`,
      group: 'Configuraciones',
      label: sec.label,
      onSelect: () => {
        setSettingsInitialSection(sec.id);
        setSettingsModalOpen(true);
      },
    })),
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
          classes: 'border-[#B8DADA] bg-[#EFF7F6] text-[#0B4747]',
          dot: 'bg-[#0F5C5C]',
        }
      : wakeState.status === 'waking'
        ? {
            label: `Despertando Render · ${wakeState.nextRetryInSec}s`,
            classes: 'border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]',
            dot: 'bg-[#F59E0B] animate-pulse',
          }
        : healthState === 'sleeping'
          ? {
              label: 'Render Sleeping',
              classes: 'border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]',
              dot: 'bg-[#F59E0B]',
            }
        : healthState === 'checking'
          ? {
              label: 'Verificando API',
              classes: 'border-[#A5F3FC] bg-[#ECFEFF] text-[#0E7490]',
              dot: 'bg-[#06B6D4]',
            }
          : {
              label: 'API Error',
              classes: 'border-[#FECDD3] bg-[#FFF1F2] text-[#BE123C]',
              dot: 'bg-[#E11D48]',
            };

  return (
    <div
      data-density={appSettings.density}
      className={`qtz-atmosphere flex h-screen w-full overflow-hidden text-[#1e293b] ${
        appSettings.sidebarPosition === 'right' ? 'flex-row-reverse' : ''
      }`}
    >
      {/* Obsidian Sidebar with subtle codex stepped-fret ambient texture */}
      {!sidebarCollapsed && !appSettings.zenMode && (
      <aside className="qtz-codex-bg flex w-[252px] shrink-0 flex-col border-r border-white/10 bg-[#0A1210] text-[#e2e8f0]">
        <div className="border-b border-white/10 px-4 py-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <QuetzalcoatlLogo className="h-8 w-8 shrink-0" variant="dark" />
              <div className="min-w-0">
                <div className="truncate font-display text-[15px] font-semibold tracking-tight text-[#e2e8f0]">
                  Quetzalcóatl
                </div>
                <div className="text-[11px] text-[#94a3b8]">Control plane</div>
              </div>
            </div>
            <span className="rounded-md border border-[#F59E0B]/30 bg-[#F59E0B]/10 px-2 py-0.5 text-[10px] font-medium capitalize text-[#FCD34D]">
              {role}
            </span>
          </div>

          <div className="mt-3 flex items-center gap-1.5">
            {session.memberships.length > 1 ? (
              <select
                value={workspaceId}
                onChange={(e) => setSelectedWorkspaceId(e.target.value)}
                aria-label="Seleccionar workspace"
                className="min-w-0 flex-1 rounded-xl border border-white/10 bg-[#111D1A] px-2.5 py-1.5 text-[12px] font-medium text-[#e2e8f0] focus:border-[#0F5C5C] focus:outline-none"
              >
                {session.memberships.map((m) => (
                  <option key={m.workspaceId} value={m.workspaceId}>
                    {m.workspaceName}
                  </option>
                ))}
              </select>
            ) : (
              <div className="min-w-0 flex-1 truncate rounded-xl border border-white/10 bg-[#111D1A] px-2.5 py-1.5 text-[12px] font-medium text-[#e2e8f0]">
                {activeMembership.workspaceName}
              </div>
            )}
            <button
              type="button"
              onClick={() => setShowJoinOtherWorkspace(true)}
              title="Canjear código de invitación"
              aria-label="Canjear código de invitación"
              className="inline-flex h-8 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-[#111D1A] px-2 text-[#94a3b8] transition-colors hover:border-[#0F5C5C] hover:text-[#e2e8f0]"
            >
              <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        <nav
          aria-label="Navegación principal"
          className="flex-1 overflow-y-auto px-3 py-3"
        >
          {NAV_GROUPS.map((group, groupIdx) => (
            <div key={group.label} className={groupIdx > 0 ? 'mt-5' : ''}>
              <div className="px-2.5 pb-1.5 text-[11px] font-medium text-[#94a3b8]">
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
                          : item.id === 'executions' && executions.length > 0
                            ? executions.length
                            : null;

                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        if (item.id === 'settings') {
                          setSettingsInitialSection('general');
                          setSettingsModalOpen(true);
                        } else {
                          setActiveNav(item.id);
                        }
                      }}
                      aria-current={active ? 'page' : undefined}
                      className={`flex h-9 w-full items-center justify-between gap-2 rounded-xl px-2.5 text-left text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22D3EE] ${
                        active
                          ? 'qtz-sidebar-active'
                          : 'text-[#94a3b8] hover:bg-[#182925] hover:text-[#e2e8f0]'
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
                              ? 'text-[#e2e8f0]'
                              : item.id === 'governance' && openWarnings.length > 0
                                ? 'rounded-full bg-[#E11D48]/25 px-1.5 py-0.5 text-[#FDA4AF]'
                                : 'text-[#94a3b8]'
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

        <div className="border-t border-white/10 p-3">
          <div className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#111D1A] px-3 py-2">
            <div className="min-w-0">
              <div className="truncate text-[12px] font-medium text-[#e2e8f0]">
                {session.user.displayName}
              </div>
              <div className="truncate text-[11px] text-[#94a3b8]">
                {session.user.email}
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleLogout()}
              title="Cerrar sesión"
              aria-label="Cerrar sesión"
              className="rounded-lg p-1.5 text-[#94a3b8] transition-colors hover:bg-[#182925] hover:text-[#FDA4AF]"
            >
              <LogOut className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            </button>
          </div>
        </div>
      </aside>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {appSettings.zenMode && (
          <button
            type="button"
            onClick={() => updateAppSetting('zenMode', false)}
            className="fixed top-3 right-3 z-40 inline-flex items-center gap-1.5 rounded-full border border-[#10B981]/45 bg-[#070B0A]/90 px-3 py-1.5 font-mono text-[11px] font-medium text-[#34D399] shadow-lg backdrop-blur-md transition-colors hover:bg-[#10B981] hover:text-[#070B0A]"
          >
            Salir del Modo Zen · Ctrl+Shift+Z
          </button>
        )}
        {!appSettings.zenMode && (
        <header className="qtz-glass-topbar flex h-14 shrink-0 items-center justify-between gap-3 px-5">
          <div className="flex min-w-0 items-center gap-3">
            <span className="truncate font-display text-[14.5px] font-semibold text-[#0A1210]">
              {activeNavLabel}
            </span>
            <button
              type="button"
              onClick={() => setShowContextModal(true)}
              title="Ver CONTEXT.md activo"
              className="hidden items-center gap-1.5 rounded-full border border-[#E5E7EB] bg-white/80 px-2.5 py-0.5 font-mono text-[11px] text-[#43565C] transition-colors hover:border-[#0F5C5C] hover:text-[#0A1210] sm:inline-flex"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-[#0F5C5C]" aria-hidden="true" />
              {context?.contextVersionId ?? 'v0.2.0'}
            </button>
          </div>

          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className="hidden h-9 w-72 items-center justify-between rounded-xl border border-[#E5E7EB] bg-white/75 px-3 text-[12.5px] text-[#647980] transition-colors hover:border-[#0F5C5C] hover:text-[#0A1210] md:flex"
          >
            <span className="flex items-center gap-2">
              <Search className="h-3.5 w-3.5" aria-hidden="true" />
              Buscar...
            </span>
            <kbd className="rounded border border-[#E5E7EB] bg-[#F8FAFA] px-1.5 py-0.5 font-mono text-[10px] text-[#43565C]">
              Ctrl K
            </kbd>
          </button>

          <div className="flex items-center gap-2">
            {/* Quick Adaptive Experience Mode Selector */}
            <div
              role="group"
              aria-label="Modo de experiencia"
              className="hidden items-center rounded-full border border-[#E5E7EB] bg-white/80 p-0.5 xl:inline-flex"
            >
              {(['beginner', 'intermediate', 'expert'] as const).map((m) => {
                const active = appSettings.experienceMode === m;
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setExperienceMode(m)}
                    className={`rounded-full px-2 py-0.5 text-[10.5px] font-medium transition-colors ${
                      active
                        ? m === 'expert'
                          ? 'bg-[#070B0A] text-[#FCD34D]'
                          : m === 'intermediate'
                            ? 'bg-[#0F5C5C] text-white'
                            : 'bg-[#10B981] text-[#070B0A]'
                        : 'text-[#647980] hover:text-[#0A1210]'
                    }`}
                  >
                    {EXPERIENCE_MODE_META[m].label}
                  </button>
                );
              })}
            </div>

            {availableUpdate && (
              <button
                type="button"
                onClick={() => {
                  setUpdateProgress({
                    stage: 'idle',
                    downloadedBytes: 0,
                    totalBytes: null,
                    percent: 0,
                  });
                  setUpdateModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#0F5C5C]/40 bg-[#EFF7F6] px-2.5 py-1 text-[11px] font-semibold text-[#0B4747] transition-colors hover:bg-[#0F5C5C] hover:text-white"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-[#0F5C5C]" aria-hidden="true" />
                Actualización disponible · v{availableUpdate.version}
              </button>
            )}
            <button
              type="button"
              onClick={() => void refreshHealth()}
              title="Verificar salud de Render"
              className={`hidden items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium tabular-nums transition-colors hover:opacity-90 lg:inline-flex ${healthPill.classes}`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${healthPill.dot}`} aria-hidden="true" />
              {healthPill.label}
            </button>

            <button
              type="button"
              onClick={() => setTerminalDockOpen((v) => !v)}
              title="Alternar terminal acoplable (Ctrl+`)"
              aria-pressed={terminalDockOpen}
              className={`inline-flex h-8 items-center gap-1.5 rounded-xl border px-2.5 text-[12px] font-medium transition-colors ${
                terminalDockOpen
                  ? 'border-[#0F5C5C] bg-[#EFF7F6] text-[#0B4747]'
                  : 'border-[#E5E7EB] bg-white/80 text-[#43565C] hover:text-[#0A1210]'
              }`}
            >
              <Terminal className="h-3.5 w-3.5" aria-hidden="true" />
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
              className={`inline-flex h-8 items-center gap-1.5 rounded-xl border px-2.5 text-[12px] font-medium transition-colors ${
                execDrawerOpen
                  ? 'border-[#0F5C5C] bg-[#EFF7F6] text-[#0B4747]'
                  : 'border-[#E5E7EB] bg-white/80 text-[#43565C] hover:text-[#0A1210]'
              }`}
            >
              <History className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden xl:inline">Runs</span>
              {runningCount > 0 && (
                <span className="rounded-full bg-[#0F5C5C] px-1.5 text-[10px] text-white tabular-nums">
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
                className="relative flex h-8 w-8 items-center justify-center rounded-xl border border-[#E5E7EB] bg-white/80 text-[#43565C] hover:text-[#0A1210]"
              >
                <Bell className="h-4 w-4" aria-hidden="true" />
                {openWarnings.length > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#E11D48] px-1 text-[10px] font-medium text-white tabular-nums">
                    {openWarnings.length}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute top-10 right-0 z-30 w-80 overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white shadow-2xl">
                  <div className="flex items-center justify-between border-b border-[#E5E7EB] px-4 py-2.5">
                    <span className="text-[12.5px] font-semibold text-[#0A1210]">
                      Alertas abiertas ({openWarnings.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setNotifOpen(false);
                        setActiveNav('governance');
                      }}
                      className="text-[11px] font-medium text-[#0B4747] hover:underline"
                    >
                      Ver todas
                    </button>
                  </div>
                  <div className="max-h-64 divide-y divide-[#E5E7EB] overflow-y-auto">
                    {openWarnings.length === 0 ? (
                      <div className="px-4 py-6 text-center text-[12px] text-[#647980]">
                        Sin alertas pendientes.
                      </div>
                    ) : (
                      openWarnings.slice(0, 5).map((w) => (
                        <div key={w.id} className="px-4 py-2.5 text-[12px]">
                          <div className="font-medium text-[#0A1210]">{w.title}</div>
                          <div className="mt-0.5 line-clamp-2 text-[11px] text-[#647980]">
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
              className={`inline-flex h-8 items-center gap-1 rounded-xl border px-2 text-[12px] font-medium transition-colors ${
                dockOpen
                  ? 'border-[#0F5C5C] bg-[#EFF7F6] text-[#0B4747]'
                  : 'border-[#E5E7EB] bg-white/80 text-[#43565C] hover:text-[#0A1210]'
              }`}
            >
              <PanelRightOpen className="h-3.5 w-3.5" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => {
                setSettingsInitialSection('general');
                setSettingsModalOpen(true);
              }}
              title="Configuraciones (Ctrl+,)"
              aria-label="Abrir configuraciones"
              className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-[#E5E7EB] bg-white/80 text-[#43565C] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)]"
            >
              <Settings className="h-3.5 w-3.5" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => {
                setSettingsInitialSection('privacy_updates');
                setSettingsModalOpen(true);
              }}
              title={session.user.displayName}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#0A1210] text-[11px] font-semibold text-[#22D3EE]"
            >
              {userInitials(session.user.displayName)}
            </button>
          </div>
        </header>
        )}

        <div className="flex min-h-0 flex-1 overflow-hidden">
          <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
            {wakeState.status === 'waking' && (
              <div className="flex items-center justify-between gap-3 border-b border-[#FDE68A] bg-[#FFFBEB] px-5 py-2 text-[12px] text-[#78350F]">
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <span className="shrink-0 font-medium">
                    Despertando servidor en Render... ({wakeState.attempt}/
                    {wakeState.maxAttempts})
                  </span>
                  <div className="hidden h-1.5 w-32 overflow-hidden rounded-full bg-[#FDE68A]/70 sm:block">
                    <div
                      className="h-full rounded-full bg-[#F59E0B] transition-all duration-500"
                      style={{
                        width: `${Math.min(100, Math.round((wakeState.attempt / Math.max(1, wakeState.maxAttempts)) * 100))}%`,
                      }}
                    />
                  </div>
                  <span className="font-mono text-[11px] tabular-nums">
                    reintento en {wakeState.nextRetryInSec}s
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void refreshHealth()}
                  className="shrink-0 rounded-lg border border-[#FDE68A] bg-white px-2.5 py-1 text-[11px] font-medium text-[#78350F] hover:bg-[#FEF3C7]"
                >
                  Reintentar ahora
                </button>
              </div>
            )}
            <main className="min-h-0 flex-1 overflow-hidden">
              {activeNav === 'overview' && (
                <OverviewModule
                  metrics={metrics}
                  timeseries={timeseries}
                  keys={keys}
                  changesets={changesets}
                  executions={executions}
                  health={health}
                  healthState={healthState}
                  healthLatencyMs={healthLatencyMs}
                  wakeState={wakeState}
                  providerPrefs={providerPrefs}
                  customProviders={customProviders}
                  onToggleProvider={handleToggleProvider}
                  onRefreshHealth={refreshHealth}
                  onNavigate={(target) => setActiveNav(target)}
                  onOpenTerminalDock={() => setTerminalDockOpen(true)}
                />
              )}
              {activeNav === 'analytics' && (
                <MetricsModule metrics={metrics} timeseries={timeseries} />
              )}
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
                  onOpenSkills={() => setActiveNav('skills')}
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
                  health={health}
                  keys={keys}
                  protectedPaths={context?.protectedPaths ?? []}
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
                  externalSyncedModels={syncedModelsByProvider}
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
                  currentUserName={session.user.displayName}
                  role={role}
                  token={session.accessToken}
                  contextVersionId={context?.contextVersionId ?? 'v0.2.0'}
                  providers={providers}
                  modelCatalog={modelCatalog}
                  customProviders={customProviders}
                  externalSyncedModels={syncedModelsByProvider}
                  integrations={integrations}
                  sessionExecutions={executions}
                  appSettings={appSettings}
                  onUpdateSetting={updateAppSetting}
                  onSessionTelemetry={(delta) =>
                    setSessionTokens((prev) => ({
                      in: prev.in + delta.tokensIn,
                      out: prev.out + delta.tokensOut,
                    }))
                  }
                  onNavigateToByok={() => setActiveNav('byok')}
                  onNavigateToExtensions={() => setActiveNav('extensions')}
                  draftPrompt={draftPrompt}
                  onDraftConsumed={() => setDraftPrompt(null)}
                  draftImagePrompt={draftImagePrompt}
                  onDraftImageConsumed={() => setDraftImagePrompt(null)}
                />
              )}
              {activeNav === 'extensions' && (
                <ExtensionsModule
                  workspaceId={workspaceId}
                  token={session.accessToken}
                  integrations={integrations}
                  googleOAuthConfigured={googleExtConfigured}
                  onRefresh={loadWorkspaceData}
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
                  onSendToPromptStudio={(text) => {
                    setDraftPrompt(text);
                    setActiveNav('prompts');
                  }}
                  onSendToChat={(text) => {
                    setDraftPrompt(text);
                    setActiveNav('chat');
                  }}
                />
              )}
              {activeNav === 'calendar' && (
                <CalendarModule
                  workspaceId={workspaceId}
                  token={session.accessToken}
                  tasks={tasks}
                  onTasksChange={setTasks}
                  onRefresh={loadWorkspaceData}
                />
              )}
              {activeNav === 'byok' && (
                <ByokModule
                  workspaceId={workspaceId}
                  token={session.accessToken}
                  role={role}
                  keys={keys}
                  modelCatalog={modelCatalog}
                  health={health}
                  providerPrefs={providerPrefs}
                  customProviders={customProviders}
                  onToggleProvider={handleToggleProvider}
                  onToggleFavorite={handleToggleFavoriteProvider}
                  onUpdateDefaultModel={handleUpdateDefaultModel}
                  onAddCustomProvider={handleAddCustomProvider}
                  onUpdateCustomProvider={handleUpdateCustomProvider}
                  onDeleteCustomProvider={handleDeleteCustomProvider}
                  onKeysChange={setKeys}
                  onModelsRefresh={loadWorkspaceData}
                  syncedModelsCache={syncedModelsCache}
                  onSyncedProviderCacheUpdate={handleSyncedProviderCacheUpdate}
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
                  health={health}
                  healthState={healthState}
                  uiDensity={uiDensity}
                  onUiDensityChange={handleUiDensityChange}
                  onRefresh={loadWorkspaceData}
                  appVersion={appVersion}
                  availableUpdate={availableUpdate}
                  checkingUpdate={checkingUpdate}
                  lastUpdateCheckedAt={lastUpdateCheckedAt}
                  updateStatusNote={updateStatusNote}
                  onCheckUpdates={() => void handleCheckForUpdates({ manual: true })}
                  onOpenUpdateModal={() => {
                    setUpdateProgress({
                      stage: 'idle',
                      downloadedBytes: 0,
                      totalBytes: null,
                      percent: 0,
                    });
                    setUpdateModalOpen(true);
                  }}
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
              onOpenSkills={() => {
                setExecDrawerOpen(false);
                setActiveNav('skills');
              }}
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

        {!appSettings.zenMode && (
          <StatusHudBar
            experienceMode={appSettings.experienceMode}
            onCycleMode={cycleExperienceMode}
            healthState={healthState}
            healthLatencyMs={healthLatencyMs}
            storeMode={health?.storeMode}
            sessionTokens={sessionTotalTokens}
            sessionCostUsd={sessionCostUsd}
            checkpointCount={checkpoints.length}
            appVersion={appVersion}
            onOpenPalette={() => setPaletteOpen(true)}
            onOpenTimeMachine={() => setTimeMachineOpen(true)}
            onRefreshHealth={() => void refreshHealth()}
          />
        )}
      </div>

      <ExperienceOnboardingModal
        open={!appSettings.hasCompletedOnboarding}
        initialMode={appSettings.experienceMode}
        onComplete={(mode) => {
          updateAppSetting('experienceMode', mode);
          updateAppSetting('hasCompletedOnboarding', true);
          pushToast({
            title: `Bienvenido · Modo ${EXPERIENCE_MODE_META[mode].label}`,
            description: 'Puedes cambiar de nivel cuando quieras desde la barra superior o Ctrl+K.',
            tone: 'jade',
          });
        }}
      />

      <TimeMachineDrawer
        open={timeMachineOpen}
        onClose={() => setTimeMachineOpen(false)}
      />

      <ToastViewport />

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        navActions={navPaletteActions}
        quickActions={quickPaletteActions}
        skills={skills}
        onSelectSkill={() => setActiveNav('skills')}
      />

      <UpdateModal
        open={updateModalOpen}
        update={availableUpdate}
        progress={updateProgress}
        onLater={() => {
          setUpdateModalOpen(false);
          if (availableUpdate) {
            setDismissedUpdateVersion(availableUpdate.version);
          }
        }}
        onInstall={() => void handleInstallUpdate()}
      />

      <SettingsModal
        open={settingsModalOpen}
        onClose={() => setSettingsModalOpen(false)}
        initialSection={settingsInitialSection}
        settings={appSettings}
        lastSavedAt={settingsLastSavedAt}
        onUpdateSetting={updateAppSetting}
        onResetSettings={resetAppSettings}
        onImportSettingsJson={importAppSettingsJson}
        session={session}
        workspaceId={workspaceId}
        role={role}
        keys={keys}
        integrations={integrations}
        members={members}
        invitations={invitations}
        modelCatalog={modelCatalog}
        health={health}
        healthState={healthState}
        healthLatencyMs={healthLatencyMs}
        executions={executions}
        onRefreshHealth={refreshHealth}
        onRefreshWorkspace={loadWorkspaceData}
        appVersion={appVersion}
        availableUpdate={availableUpdate}
        checkingUpdate={checkingUpdate}
        lastUpdateCheckedAt={lastUpdateCheckedAt}
        updateStatusNote={updateStatusNote}
        onCheckUpdates={() => void handleCheckForUpdates({ manual: true })}
        onOpenUpdateModal={() => {
          setSettingsModalOpen(false);
          setUpdateProgress({
            stage: 'idle',
            downloadedBytes: 0,
            totalBytes: null,
            percent: 0,
          });
          setUpdateModalOpen(true);
        }}
        onNavigateToByok={() => setActiveNav('byok')}
        onNavigateToExtensions={() => setActiveNav('extensions')}
      />

      {showContextModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A1210]/45 p-6 backdrop-blur-[2px]"
          onClick={() => setShowContextModal(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Contexto Maestro"
            className="flex max-h-[80vh] w-full max-w-3xl flex-col rounded-2xl border border-[#E5E7EB] bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#E5E7EB] px-5 py-3.5">
              <div className="font-display text-[14px] font-semibold text-[#0A1210]">
                Contexto Maestro — {context?.contextVersionId}
              </div>
              <button
                type="button"
                onClick={() => setShowContextModal(false)}
                aria-label="Cerrar modal"
                className="rounded-lg p-1 text-[#647980] hover:bg-[#F8FAFA]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <pre className="flex-1 overflow-auto p-5 font-mono text-[12px] leading-relaxed whitespace-pre-wrap text-[#0A1210]">
              {context?.rawContent}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}
