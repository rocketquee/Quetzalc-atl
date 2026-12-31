import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from 'react';
import {
  Bell,
  Bot,
  Briefcase,
  Check,
  Code2,
  Copy,
  Download,
  Eye,
  EyeOff,
  FolderGit2,
  Globe,
  KeyRound,
  Keyboard,
  Loader2,
  MessageSquare,
  Palette,
  Plug,
  RefreshCw,
  RotateCcw,
  Search,
  Server,
  Shield,
  Sliders,
  Sparkles,
  Terminal,
  Trash2,
  Upload,
  UserMinus,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  AuthSessionResponse,
  InvitationSummary,
  MaskedProviderKey,
  UserIntegrationSummary,
  WorkspaceMember,
  WorkspaceModelsResponse,
  WorkspaceRole,
} from '@quetzalcoatl/contracts';
import {
  api,
  DEV_API_TARGET,
  formatApiError,
  getDisplayApiTarget,
  PRODUCTION_API_TARGET,
  setApiBaseUrl,
  type HealthResponse,
} from '../../lib/api.ts';
import type { ExecutionRun } from '../../lib/executions.ts';
import { isTauriRuntime, keychainGet } from '../../lib/keychain.ts';
import {
  ACCENT_PRESETS,
  clearLocalCacheSafe,
  type AccentPresetId,
  type AppSettings,
  type CommandTimeoutChoice,
  type DefaultShell,
  type ExportFormatPref,
  type IdleLockChoice,
  type MaxAgentSteps,
  type MonoFontChoice,
  type ServerEnvPreset,
  type SyntaxThemeId,
  type UiFontChoice,
  type UiLanguage,
} from '../../lib/settings-store.ts';
import type { AvailableAppUpdate } from '../../lib/updater.ts';
import type { BackendHealthState } from '../../modules/OverviewModule.tsx';
import { BrandIcon, resolveBrandId } from '../brand/BrandIcon.tsx';
import {
  AdvancedAccordion,
  ChatAppearancePreview,
  CodeEditorPreview,
  FineSlider,
  SegmentedPills,
  SelectableCard,
  SettingGroupTitle,
  SettingRow,
  SettingSectionHeader,
  ToggleSwitch,
} from './SettingsControls.tsx';

export type SettingsSectionId =
  | 'general'
  | 'appearance'
  | 'editor'
  | 'chat_ai'
  | 'workspaces'
  | 'agents'
  | 'terminal'
  | 'extensions_mcp'
  | 'browser'
  | 'shortcuts'
  | 'notifications_voice'
  | 'keys_budget'
  | 'environment'
  | 'privacy_updates';

interface SectionMeta {
  id: SettingsSectionId;
  group: string;
  label: string;
  icon: typeof Sliders;
  keywords: string[];
}

const SETTINGS_SECTIONS: SectionMeta[] = [
  // ESPACIO DE TRABAJO
  {
    id: 'general',
    group: 'ESPACIO DE TRABAJO',
    label: 'General',
    icon: Sliders,
    keywords: ['modo', 'trabajo', 'ide', 'enfoque', 'idioma', 'hora', 'enter', 'cola', 'ortografia'],
  },
  {
    id: 'appearance',
    group: 'ESPACIO DE TRABAJO',
    label: 'Apariencia y Diseño',
    icon: Palette,
    keywords: ['tema', 'claro', 'oscuro', 'acento', 'bahnschrift', 'fuente', 'tamaño', 'densidad', 'sidebar', 'animaciones'],
  },
  {
    id: 'editor',
    group: 'ESPACIO DE TRABAJO',
    label: 'Editor y Código',
    icon: Code2,
    keywords: ['sintaxis', 'colores', 'monoespaciada', 'jetbrains', 'ligaduras', 'lineas', 'wrap', 'tab', 'copiar', 'inspector'],
  },
  {
    id: 'chat_ai',
    group: 'ESPACIO DE TRABAJO',
    label: 'Chat e IA',
    icon: MessageSquare,
    keywords: ['modelo', 'maestro', 'temperatura', 'top-p', 'tokens', 'contexto', 'streaming', 'exportar', 'metricas'],
  },
  {
    id: 'workspaces',
    group: 'ESPACIO DE TRABAJO',
    label: 'Workspaces y Reglas',
    icon: FolderGit2,
    keywords: ['reglas', 'ignorar', 'system prompt', 'stack', 'invitaciones', 'miembros', 'qtz', 'webhook'],
  },
  // AGENTES Y HERRAMIENTAS
  {
    id: 'agents',
    group: 'AGENTES Y HERRAMIENTAS',
    label: 'Agentes y Permisos',
    icon: Bot,
    keywords: ['autonomia', 'turbo', 'permisos', 'lectura', 'escritura', 'terminal', 'red', 'pasos', 'subagentes'],
  },
  {
    id: 'terminal',
    group: 'AGENTES Y HERRAMIENTAS',
    label: 'Terminal y Procesos',
    icon: Terminal,
    keywords: ['shell', 'powershell', 'cmd', 'bash', 'wsl', 'timeout', 'background', 'limpieza', 'inspector'],
  },
  {
    id: 'extensions_mcp',
    group: 'AGENTES Y HERRAMIENTAS',
    label: 'Extensiones y MCP',
    icon: Plug,
    keywords: ['mcp', 'render', 'github', 'aiven', 'drive', 'gmail', 'calendar', 'debug', 'herramientas'],
  },
  {
    id: 'browser',
    group: 'AGENTES Y HERRAMIENTAS',
    label: 'Navegador y Web',
    icon: Globe,
    keywords: ['busqueda', 'web', 'citar', 'enlaces', 'navegador', 'metadatos', 'url'],
  },
  // PRODUCTIVIDAD
  {
    id: 'shortcuts',
    group: 'PRODUCTIVIDAD',
    label: 'Atajos (Shortcuts)',
    icon: Keyboard,
    keywords: ['ctrl+k', 'ctrl+n', 'ctrl+,', 'ctrl+b', 'ctrl+j', 'esc', 'teclado', 'shortcut'],
  },
  {
    id: 'notifications_voice',
    group: 'PRODUCTIVIDAD',
    label: 'Notificaciones y Voz',
    icon: Bell,
    keywords: ['sonido', 'notificacion', 'alertas', 'no molestar', 'voz', 'push-to-talk', 'idioma'],
  },
  // INFRAESTRUCTURA Y SISTEMA
  {
    id: 'keys_budget',
    group: 'INFRAESTRUCTURA Y SISTEMA',
    label: 'API Keys y Presupuesto',
    icon: KeyRound,
    keywords: ['api', 'keys', 'byok', 'fallback', '429', 'presupuesto', 'usd', 'costo', 'probar'],
  },
  {
    id: 'environment',
    group: 'INFRAESTRUCTURA Y SISTEMA',
    label: 'Entorno y Servidor',
    icon: Server,
    keywords: ['produccion', 'render', 'staging', 'localhost', 'url', 'timeout', '502', 'proxy', 'ssl', 'despertar'],
  },
  {
    id: 'privacy_updates',
    group: 'INFRAESTRUCTURA Y SISTEMA',
    label: 'Privacidad, Diagnóstico y Actualizaciones',
    icon: Shield,
    keywords: ['actualizacion', 'updater', 'version', 'canal', 'windows', 'bandeja', 'gpu', 'bloqueo', 'exportar', 'cache', 'diagnostico'],
  },
];

const SECTION_GROUPS = [
  'ESPACIO DE TRABAJO',
  'AGENTES Y HERRAMIENTAS',
  'PRODUCTIVIDAD',
  'INFRAESTRUCTURA Y SISTEMA',
];

const SHORTCUTS_LIST = [
  { keys: 'Ctrl + K', label: 'Abrir paleta de comandos' },
  { keys: 'Ctrl + N', label: 'Ir al chat / nuevo chat' },
  { keys: 'Ctrl + ,', label: 'Abrir o cerrar Configuraciones' },
  { keys: 'Ctrl + B', label: 'Mostrar u ocultar sidebar izquierdo' },
  { keys: 'Ctrl + J', label: 'Alternar Inspector de código y procesos' },
  { keys: 'Ctrl + `', label: 'Alternar terminal acoplable' },
  { keys: 'Ctrl + Shift + L', label: 'Limpiar vista de chat' },
  { keys: 'Esc', label: 'Cerrar modales / detener generación' },
];

const MCP_SERVICES = [
  { id: 'render', label: 'Render', brand: 'render' as const, desc: 'Control Plane y healthchecks en la nube' },
  { id: 'github', label: 'GitHub', brand: 'github' as const, desc: 'Repositorios, PRs, branches y checks' },
  { id: 'aiven', label: 'Aiven PostgreSQL', brand: 'aiven' as const, desc: 'Persistencia principal + pgvector + pg-boss' },
  { id: 'google_drive', label: 'Google Drive', brand: 'google_drive' as const, desc: 'Lectura de documentos y hojas' },
  { id: 'gmail', label: 'Gmail', brand: 'gmail' as const, desc: 'Consulta y envío de correos' },
  { id: 'google_calendar', label: 'Google Calendar', brand: 'google_calendar' as const, desc: 'Eventos y sincronización' },
  { id: 'filesystem', label: 'Sistema de archivos', brand: 'custom' as const, desc: 'Skills locales y utilidades de proyecto' },
];

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  initialSection?: SettingsSectionId;
  settings: AppSettings;
  lastSavedAt: number | null;
  onUpdateSetting: <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => void;
  onResetSettings: () => void;
  onImportSettingsJson: (raw: string) => { ok: true } | { ok: false; error: string };
  session: AuthSessionResponse;
  workspaceId: string;
  role: WorkspaceRole;
  keys: MaskedProviderKey[];
  integrations: UserIntegrationSummary[];
  members: WorkspaceMember[];
  invitations: InvitationSummary[];
  modelCatalog: WorkspaceModelsResponse | null;
  health: HealthResponse | null;
  healthState: BackendHealthState;
  healthLatencyMs: number | null;
  executions: ExecutionRun[];
  onRefreshHealth: () => Promise<void>;
  onRefreshWorkspace: () => Promise<void>;
  appVersion: string;
  availableUpdate: AvailableAppUpdate | null;
  checkingUpdate: boolean;
  lastUpdateCheckedAt: string | null;
  updateStatusNote: string | null;
  onCheckUpdates: () => void;
  onOpenUpdateModal: () => void;
  onNavigateToByok: () => void;
  onNavigateToExtensions: () => void;
}

function getUserInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'QZ';
  if (parts.length === 1) return (parts[0] ?? 'Q').slice(0, 2).toUpperCase();
  return `${parts[0]?.[0] ?? ''}${parts[parts.length - 1]?.[0] ?? ''}`.toUpperCase();
}

export function SettingsModal({
  open,
  onClose,
  initialSection = 'general',
  settings,
  lastSavedAt,
  onUpdateSetting,
  onResetSettings,
  onImportSettingsJson,
  session,
  workspaceId,
  role,
  keys,
  integrations,
  members,
  invitations,
  modelCatalog,
  health,
  healthState,
  healthLatencyMs,
  executions,
  onRefreshHealth,
  onRefreshWorkspace,
  appVersion,
  availableUpdate,
  checkingUpdate,
  lastUpdateCheckedAt,
  updateStatusNote,
  onCheckUpdates,
  onOpenUpdateModal,
  onNavigateToByok,
  onNavigateToExtensions,
}: SettingsModalProps) {
  const [activeSection, setActiveSection] = useState<SettingsSectionId>(initialSection);
  const [query, setQuery] = useState('');
  const [shortcutFilter, setShortcutFilter] = useState('');
  const [savedVisible, setSavedVisible] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [testingKeyId, setTestingKeyId] = useState<string | null>(null);
  const [revealedKeys, setRevealedKeys] = useState<Record<string, boolean>>({});
  const [keyTestResults, setKeyTestResults] = useState<
    Record<string, { ok: boolean; text: string }>
  >({});
  const [wakingServer, setWakingServer] = useState(false);
  const [reloadingMcp, setReloadingMcp] = useState(false);
  const [invRole, setInvRole] = useState<'member' | 'admin'>('member');
  const [maxUses, setMaxUses] = useState(1);
  const [expiresInHours, setExpiresInHours] = useState(72);
  const [lastCreatedCode, setLastCreatedCode] = useState<string | null>(null);
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  const searchRef = useRef<HTMLInputElement | null>(null);
  const importRef = useRef<HTMLInputElement | null>(null);

  const isAdmin = role === 'owner' || role === 'admin';
  const webhookUrl = `${PRODUCTION_API_TARGET}/api/webhooks/github`;

  useEffect(() => {
    if (open && initialSection) {
      setActiveSection(initialSection);
    }
  }, [open, initialSection]);

  useEffect(() => {
    if (!lastSavedAt) return;
    setSavedVisible(true);
    const t = window.setTimeout(() => setSavedVisible(false), 1800);
    return () => window.clearTimeout(t);
  }, [lastSavedAt]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (e.key === '/' && tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, onClose]);

  const normalizedQuery = query.trim().toLowerCase();

  const filteredSections = useMemo(() => {
    if (!normalizedQuery) return SETTINGS_SECTIONS;
    return SETTINGS_SECTIONS.filter(
      (s) =>
        s.label.toLowerCase().includes(normalizedQuery) ||
        s.group.toLowerCase().includes(normalizedQuery) ||
        s.keywords.some((k) => k.includes(normalizedQuery)),
    );
  }, [normalizedQuery]);

  const matchesQuery = (text: string) =>
    normalizedQuery.length > 0 && text.toLowerCase().includes(normalizedQuery);

  const modelOptions = useMemo(() => {
    const ids = new Set<string>([
      'openai/gpt-4o-mini',
      'openai/gpt-4.1',
      'anthropic/claude-sonnet-4',
      'google/gemini-2.5-flash',
      'deepseek/deepseek-r1',
    ]);
    for (const m of modelCatalog?.availableModels ?? []) ids.add(m.id);
    return Array.from(ids);
  }, [modelCatalog]);

  if (!open) return null;

  function showToast(ok: boolean, text: string) {
    setNotice({ ok, text });
    window.setTimeout(() => setNotice(null), 3200);
  }

  function handleExportSettings() {
    const blob = new Blob([JSON.stringify(settings, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `quetzalcoatl-settings-v${appVersion}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(true, 'Configuración exportada en settings.json.');
  }

  function handleExportHistory() {
    const blob = new Blob([JSON.stringify(executions, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `quetzalcoatl-history-v${appVersion}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(true, `Historial exportado (${executions.length} registros).`);
  }

  function handleImportFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    file
      .text()
      .then((text) => {
        const res = onImportSettingsJson(text);
        if (res.ok) {
          showToast(true, 'Configuración importada y aplicada en vivo.');
        } else {
          showToast(false, res.error);
        }
      })
      .catch(() => showToast(false, 'No se pudo leer el archivo seleccionado.'));
  }

  function handleClearCache() {
    const count = clearLocalCacheSafe();
    showToast(
      true,
      `Caché local limpiada (${count} entrada${count === 1 ? '' : 's'}). Tu sesión y llaves siguen intactas.`,
    );
  }

  async function handleCopyDiagnostic() {
    const report = [
      `Quetzalcóatl Diagnostic Report`,
      `App version: v${appVersion}`,
      `Runtime: ${isTauriRuntime() ? 'Tauri v2 Desktop' : 'Web Preview'}`,
      `Platform: ${navigator.userAgent}`,
      `API target: ${getDisplayApiTarget()}`,
      `Backend status: ${healthState}${healthLatencyMs !== null ? ` (${healthLatencyMs} ms)` : ''}`,
      `Store mode: ${health?.storeMode ?? 'unknown'} | Queue: ${health?.queueEngine ?? 'unknown'}`,
      `Theme: ${settings.theme} | Accent: ${settings.accentPreset} | Font: ${settings.uiFont}`,
      `Syntax theme: ${settings.syntaxTheme} | Mono: ${settings.monoFont}`,
      `Keys registered: ${keys.length} | Connected extensions: ${integrations.filter((i) => i.status === 'connected').length}`,
      `Generated at: ${new Date().toISOString()}`,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(report);
      showToast(true, 'Reporte de diagnóstico copiado al portapapeles.');
    } catch {
      showToast(false, 'No se pudo copiar al portapapeles.');
    }
  }

  async function handleTestVaultKey(k: MaskedProviderKey) {
    setTestingKeyId(k.id);
    try {
      const localSecret =
        k.storageMode === 'local_keychain'
          ? await keychainGet(`byok:${k.provider}`)
          : null;
      const res = await api.testProviderKey(
        workspaceId,
        session.accessToken,
        { provider: k.provider, keyId: k.id },
        localSecret,
      );
      setKeyTestResults((prev) => ({
        ...prev,
        [k.id]: {
          ok: res.validation.valid,
          text: res.validation.valid
            ? `OK · ${res.validation.latencyMs ?? 0} ms`
            : (res.validation.statusLabel ?? res.validation.reason ?? 'Error'),
        },
      }));
    } catch (err) {
      setKeyTestResults((prev) => ({
        ...prev,
        [k.id]: { ok: false, text: formatApiError(err, 'Error probando llave.') },
      }));
    } finally {
      setTestingKeyId(null);
    }
  }

  async function handleTestEnvironment() {
    setWakingServer(true);
    try {
      setApiBaseUrl(settings.customApiUrl);
      await onRefreshHealth();
      showToast(true, `Verificación completada en ${getDisplayApiTarget()}.`);
    } catch (err) {
      showToast(false, formatApiError(err, 'No se pudo conectar al servidor.'));
    } finally {
      setWakingServer(false);
    }
  }

  async function handleCreateInvite(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await api.createInvitation(workspaceId, session.accessToken, {
        role: invRole,
        maxUses,
        expiresInHours,
      });
      setLastCreatedCode(res.code);
      await onRefreshWorkspace();
      showToast(true, `Código ${res.code} generado.`);
    } catch (err) {
      showToast(false, formatApiError(err, 'Error creando código.'));
    }
  }

  async function handleRevokeInvite(id: string) {
    try {
      await api.revokeInvitation(workspaceId, id, session.accessToken);
      await onRefreshWorkspace();
    } catch (err) {
      showToast(false, formatApiError(err, 'No se pudo revocar código.'));
    }
  }

  async function handleRevokeMember(userId: string) {
    try {
      await api.revokeMember(workspaceId, userId, session.accessToken);
      await onRefreshWorkspace();
    } catch (err) {
      showToast(false, formatApiError(err, 'No se pudo revocar miembro.'));
    }
  }

  async function handleReloadMcp() {
    setReloadingMcp(true);
    try {
      await onRefreshWorkspace();
      showToast(true, 'Herramientas MCP e integraciones recargadas.');
    } finally {
      setReloadingMcp(false);
    }
  }

  return (
    <div
      className="qtz-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-[#0a1210]/55 p-4 backdrop-blur-md"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Centro de Control y Configuraciones"
        onClick={(e) => e.stopPropagation()}
        className="qtz-modal-panel flex h-[82vh] w-[94vw] max-w-[1060px] overflow-hidden rounded-2xl border border-[#e2e8f0] bg-white shadow-[0_28px_80px_-20px_rgba(10,18,16,0.42)]"
      >
        {/* Left Sidebar (250px) */}
        <aside className="flex w-[250px] shrink-0 flex-col border-r border-[#e2e8f0] bg-[#f8fafc]">
          <div className="border-b border-[#e2e8f0] p-3">
            <div className="flex h-9 items-center gap-2 rounded-xl border border-[#e2e8f0] bg-white px-2.5 focus-within:border-[var(--accent-primary)]">
              <Search className="h-3.5 w-3.5 shrink-0 text-[#64748b]" />
              <input
                ref={searchRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar ajustes, atajos, APIs..."
                className="min-w-0 flex-1 bg-transparent text-[12px] text-[#1e293b] placeholder:text-[#94a3b8] focus:outline-none"
              />
              {query ? (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="rounded p-0.5 text-[#64748b] hover:bg-[#f1f5f9]"
                >
                  <X className="h-3 w-3" />
                </button>
              ) : (
                <kbd className="rounded border border-[#e2e8f0] bg-[#f8fafc] px-1 py-0.5 font-mono text-[9.5px] text-[#64748b]">
                  /
                </kbd>
              )}
            </div>
          </div>

          <nav className="flex-1 overflow-y-auto px-2.5 py-3">
            {SECTION_GROUPS.map((group) => {
              const items = filteredSections.filter((s) => s.group === group);
              if (items.length === 0) return null;
              return (
                <div key={group} className="mb-4 last:mb-0">
                  <div className="mb-1 px-2.5 text-[10px] font-semibold tracking-[0.06em] text-[#94a3b8]">
                    {group}
                  </div>
                  <div className="space-y-0.5">
                    {items.map((item) => {
                      const Icon = item.icon;
                      const active = activeSection === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setActiveSection(item.id)}
                          className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] transition-colors ${
                            active
                              ? 'bg-[var(--accent-soft)] font-medium text-[var(--accent-primary)]'
                              : 'text-[#475569] hover:bg-[#e2e8f0]/55 hover:text-[#1e293b]'
                          }`}
                        >
                          <Icon
                            className={`h-3.5 w-3.5 shrink-0 ${
                              active ? 'text-[var(--accent-primary)]' : 'text-[#64748b]'
                            }`}
                          />
                          <span className="truncate">{item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
            {filteredSections.length === 0 && (
              <div className="px-3 py-8 text-center text-[12px] text-[#64748b]">
                Sin coincidencias para «{query}».
              </div>
            )}
          </nav>

          {/* Fixed Sidebar Footer */}
          <div className="space-y-2 border-t border-[#e2e8f0] bg-white/80 p-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--accent-primary)] text-[11px] font-semibold text-white">
                {getUserInitials(session.user.displayName)}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-[12px] font-medium text-[#1e293b]">
                    {session.user.displayName}
                  </span>
                  <span className="shrink-0 rounded bg-[var(--accent-soft)] px-1.5 py-0.5 text-[9.5px] font-medium capitalize text-[var(--accent-primary)]">
                    {role}
                  </span>
                </div>
                <div className="truncate text-[10.5px] text-[#64748b]">
                  {session.user.email}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={handleExportSettings}
                className="inline-flex h-7 items-center justify-center gap-1 rounded-lg border border-[#e2e8f0] bg-white px-2 text-[11px] font-medium text-[#475569] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)]"
              >
                <Download className="h-3 w-3" />
                Exportar
              </button>
              <button
                type="button"
                onClick={() => {
                  onResetSettings();
                  showToast(true, 'Configuración restablecida a valores predeterminados.');
                }}
                className="inline-flex h-7 items-center justify-center gap-1 rounded-lg border border-[#e2e8f0] bg-white px-2 text-[11px] font-medium text-[#475569] hover:border-[#fecdd3] hover:text-[#be123c]"
              >
                <RotateCcw className="h-3 w-3" />
                Restablecer
              </button>
            </div>
          </div>
        </aside>

        {/* Right Pane */}
        <section className="flex min-w-0 flex-1 flex-col bg-white">
          <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-[#e2e8f0] px-6">
            <div className="flex items-center gap-2 text-[12px] text-[#64748b]">
              <span>Configuraciones</span>
              <span>/</span>
              <span className="font-medium text-[#1e293b]">
                {SETTINGS_SECTIONS.find((s) => s.id === activeSection)?.label}
              </span>
            </div>

            <div className="flex items-center gap-3">
              <span
                className={`inline-flex items-center gap-1 text-[11.5px] font-medium text-[var(--accent-primary)] transition-opacity duration-300 ${
                  savedVisible ? 'opacity-100' : 'opacity-0'
                }`}
              >
                <Check className="h-3.5 w-3.5" />
                Guardado automáticamente
              </span>
              <button
                type="button"
                onClick={onClose}
                title="Cerrar (Esc)"
                aria-label="Cerrar configuraciones"
                className="rounded-lg p-1.5 text-[#64748b] transition-colors hover:bg-[#f1f5f9] hover:text-[#1e293b]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </header>

          {notice && (
            <div
              className={`mx-6 mt-3 flex items-center justify-between rounded-xl border px-3.5 py-2 text-[12px] ${
                notice.ok
                  ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                  : 'border-[#fecdd3] bg-[#fff1f2] text-[#be123c]'
              }`}
            >
              <span>{notice.text}</span>
              <button type="button" onClick={() => setNotice(null)}>
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          <div className="min-h-0 flex-1 overflow-y-auto px-7 py-6">
            {/* 1. GENERAL */}
            {activeSection === 'general' && (
              <div>
                <SettingSectionHeader
                  title="General"
                  description="Preferencias principales del espacio de trabajo, idioma y comportamiento del cuadro de entrada."
                />
                <SettingGroupTitle>Modo de interfaz</SettingGroupTitle>
                <div className="mb-5 grid gap-3 sm:grid-cols-3">
                  <SelectableCard
                    active={settings.interfaceMode === 'work'}
                    title="Trabajo / Investigación"
                    description="Enfocado en chat, documentos Office/PDF y notas colaborativas."
                    icon={<Briefcase className="h-4 w-4" />}
                    onClick={() => onUpdateSetting('interfaceMode', 'work')}
                  />
                  <SelectableCard
                    active={settings.interfaceMode === 'ide'}
                    title="Ingeniería (Full IDE)"
                    description="Terminal, inspector de código, ChangeSets y auditoría activos."
                    icon={<Code2 className="h-4 w-4" />}
                    badge="Recomendado"
                    onClick={() => onUpdateSetting('interfaceMode', 'ide')}
                  />
                  <SelectableCard
                    active={settings.interfaceMode === 'focus'}
                    title="Modo Enfoque"
                    description="Interfaz mínima sin paneles auxiliares para lectura profunda."
                    icon={<Sparkles className="h-4 w-4" />}
                    onClick={() => onUpdateSetting('interfaceMode', 'focus')}
                  />
                </div>

                <SettingGroupTitle>Idioma y región</SettingGroupTitle>
                <SettingRow label="Idioma de la interfaz" highlight={matchesQuery('idioma')}>
                  <select
                    value={settings.language}
                    onChange={(e) => onUpdateSetting('language', e.target.value as UiLanguage)}
                    className="h-8 rounded-lg border border-[#e2e8f0] bg-white px-2.5 text-[12px] text-[#1e293b]"
                  >
                    <option value="es">Español</option>
                    <option value="en">English</option>
                    <option value="pt">Português</option>
                  </select>
                </SettingRow>
                <SettingRow label="Formato de hora" highlight={matchesQuery('hora')}>
                  <SegmentedPills
                    value={settings.timeFormat}
                    options={[
                      { id: '12h', label: '12h' },
                      { id: '24h', label: '24h' },
                    ]}
                    onChange={(v) => onUpdateSetting('timeFormat', v)}
                  />
                </SettingRow>
                <SettingRow label="Vista al iniciar">
                  <SegmentedPills
                    value={settings.startupView}
                    options={[
                      { id: 'last_chat', label: 'Último chat' },
                      { id: 'master_chat', label: 'Chat Maestro' },
                      { id: 'dashboard', label: 'Dashboard' },
                    ]}
                    onChange={(v) => onUpdateSetting('startupView', v)}
                  />
                </SettingRow>

                <SettingGroupTitle>Caja de entrada</SettingGroupTitle>
                <SettingRow label="Mensajes en cola" highlight={matchesQuery('cola')}>
                  <SegmentedPills
                    value={settings.messageQueueMode}
                    options={[
                      { id: 'queue', label: 'Encolar' },
                      { id: 'immediate', label: 'Enviar inmediato' },
                    ]}
                    onChange={(v) => onUpdateSetting('messageQueueMode', v)}
                  />
                </SettingRow>
                <SettingRow
                  label="Tecla de envío"
                  description="Conectado en vivo al composer de Multi-AI Chat."
                  highlight={matchesQuery('enter')}
                >
                  <SegmentedPills
                    value={settings.sendShortcut}
                    options={[
                      { id: 'enter', label: 'Enter' },
                      { id: 'ctrl_enter', label: 'Ctrl + Enter' },
                    ]}
                    onChange={(v) => onUpdateSetting('sendShortcut', v)}
                  />
                </SettingRow>
                <SettingRow label="Autocompletado de @ y /">
                  <ToggleSwitch
                    checked={settings.autocompleteMentions}
                    onChange={(v) => onUpdateSetting('autocompleteMentions', v)}
                    label="Autocompletado de @ y /"
                  />
                </SettingRow>
                <SettingRow label="Corrector ortográfico" highlight={matchesQuery('ortografia')}>
                  <ToggleSwitch
                    checked={settings.spellCheck}
                    onChange={(v) => onUpdateSetting('spellCheck', v)}
                    label="Corrector ortográfico"
                  />
                </SettingRow>
              </div>
            )}

            {/* 2. APARIENCIA Y DISEÑO */}
            {activeSection === 'appearance' && (
              <div>
                <SettingSectionHeader
                  title="Apariencia y Diseño"
                  description="Personaliza tema, color de acento, tipografía y densidad. Los cambios se aplican al instante."
                />
                <ChatAppearancePreview settings={settings} />

                <SettingGroupTitle>Tema y color de acento</SettingGroupTitle>
                <SettingRow label="Tema" highlight={matchesQuery('tema')}>
                  <SegmentedPills
                    value={settings.theme}
                    options={[
                      { id: 'light', label: 'Claro' },
                      { id: 'dark', label: 'Oscuro' },
                      { id: 'system', label: 'Sistema' },
                    ]}
                    onChange={(v) => onUpdateSetting('theme', v)}
                  />
                </SettingRow>
                <SettingRow label="Color de acento" highlight={matchesQuery('acento')}>
                  <div className="flex items-center gap-2">
                    {(Object.keys(ACCENT_PRESETS) as AccentPresetId[]).map((presetId) => {
                      const preset = ACCENT_PRESETS[presetId];
                      const active = settings.accentPreset === presetId;
                      return (
                        <button
                          key={presetId}
                          type="button"
                          title={preset.label}
                          aria-label={preset.label}
                          onClick={() => onUpdateSetting('accentPreset', presetId)}
                          className={`flex h-7 w-7 items-center justify-center rounded-full border-2 transition-transform ${
                            active
                              ? 'scale-110 border-[#1e293b]'
                              : 'border-transparent hover:scale-105'
                          }`}
                          style={{ backgroundColor: preset.primary }}
                        >
                          {active && <Check className="h-3.5 w-3.5 text-white" />}
                        </button>
                      );
                    })}
                  </div>
                </SettingRow>

                <SettingGroupTitle>Tipografía</SettingGroupTitle>
                <SettingRow label="Fuente de interfaz" highlight={matchesQuery('fuente')}>
                  <select
                    value={settings.uiFont}
                    onChange={(e) => onUpdateSetting('uiFont', e.target.value as UiFontChoice)}
                    className="h-8 rounded-lg border border-[#e2e8f0] bg-white px-2.5 text-[12px] text-[#1e293b]"
                  >
                    <option value="bahnschrift">Bahnschrift Light</option>
                    <option value="segoe">Segoe UI</option>
                    <option value="inter">Inter</option>
                    <option value="system">System UI</option>
                  </select>
                </SettingRow>
                <SettingRow label="Tamaño base del chat" highlight={matchesQuery('tamaño')}>
                  <FineSlider
                    value={settings.fontSizePx}
                    min={12}
                    max={18}
                    step={0.5}
                    unit="px"
                    onChange={(v) => onUpdateSetting('fontSizePx', v)}
                  />
                </SettingRow>
                <SettingRow label="Interlineado">
                  <FineSlider
                    value={settings.lineHeight}
                    min={1.4}
                    max={1.8}
                    step={0.05}
                    format={(v) => v.toFixed(2)}
                    onChange={(v) => onUpdateSetting('lineHeight', v)}
                  />
                </SettingRow>
                <SettingRow label="Suavizado de fuentes">
                  <SegmentedPills
                    value={settings.fontSmoothing}
                    options={[
                      { id: 'antialiased', label: 'Antialiased' },
                      { id: 'subpixel', label: 'Subpixel' },
                    ]}
                    onChange={(v) => onUpdateSetting('fontSmoothing', v)}
                  />
                </SettingRow>

                <SettingGroupTitle>Layout</SettingGroupTitle>
                <SettingRow label="Densidad" highlight={matchesQuery('densidad')}>
                  <SegmentedPills
                    value={settings.density}
                    options={[
                      { id: 'compact', label: 'Compacta' },
                      { id: 'comfortable', label: 'Cómoda' },
                      { id: 'spacious', label: 'Espaciosa' },
                    ]}
                    onChange={(v) => onUpdateSetting('density', v)}
                  />
                </SettingRow>
                <SettingRow label="Ancho máximo del chat">
                  <SegmentedPills
                    value={settings.chatMaxWidth}
                    options={[
                      { id: 'standard', label: 'Estándar' },
                      { id: 'wide', label: 'Amplio' },
                      { id: 'full', label: 'Completo' },
                    ]}
                    onChange={(v) => onUpdateSetting('chatMaxWidth', v)}
                  />
                </SettingRow>
                <SettingRow label="Posición del sidebar" highlight={matchesQuery('sidebar')}>
                  <SegmentedPills
                    value={settings.sidebarPosition}
                    options={[
                      { id: 'left', label: 'Izquierda' },
                      { id: 'right', label: 'Derecha' },
                    ]}
                    onChange={(v) => onUpdateSetting('sidebarPosition', v)}
                  />
                </SettingRow>
                <SettingRow label="Animaciones reducidas" highlight={matchesQuery('animaciones')}>
                  <ToggleSwitch
                    checked={settings.reducedMotion}
                    onChange={(v) => onUpdateSetting('reducedMotion', v)}
                    label="Animaciones reducidas"
                  />
                </SettingRow>
              </div>
            )}

            {/* 3. EDITOR Y CÓDIGO */}
            {activeSection === 'editor' && (
              <div>
                <SettingSectionHeader
                  title="Editor y Código"
                  description="Controla el tema de sintaxis, fuente monoespaciada e Inspector derecho en bloques de código."
                />
                <CodeEditorPreview settings={settings} />

                <SettingRow label="Tema de sintaxis" highlight={matchesQuery('sintaxis')}>
                  <select
                    value={settings.syntaxTheme}
                    onChange={(e) => onUpdateSetting('syntaxTheme', e.target.value as SyntaxThemeId)}
                    className="h-8 rounded-lg border border-[#e2e8f0] bg-white px-2.5 text-[12px] text-[#1e293b]"
                  >
                    <option value="light_soft">Light Soft</option>
                    <option value="github_light">GitHub Light</option>
                    <option value="one_dark">One Dark Pro</option>
                    <option value="dracula">Dracula</option>
                    <option value="monokai">Monokai</option>
                  </select>
                </SettingRow>
                <SettingRow label="Fuente monoespaciada" highlight={matchesQuery('jetbrains')}>
                  <select
                    value={settings.monoFont}
                    onChange={(e) => onUpdateSetting('monoFont', e.target.value as MonoFontChoice)}
                    className="h-8 rounded-lg border border-[#e2e8f0] bg-white px-2.5 text-[12px] text-[#1e293b]"
                  >
                    <option value="jetbrains">JetBrains Mono</option>
                    <option value="fira">Fira Code</option>
                    <option value="cascadia">Cascadia Code</option>
                    <option value="consolas">Consolas</option>
                  </select>
                </SettingRow>
                <SettingRow label="Ligaduras tipográficas">
                  <ToggleSwitch
                    checked={settings.fontLigatures}
                    onChange={(v) => onUpdateSetting('fontLigatures', v)}
                    label="Ligaduras tipográficas"
                  />
                </SettingRow>
                <SettingRow label="Números de línea">
                  <ToggleSwitch
                    checked={settings.lineNumbers}
                    onChange={(v) => onUpdateSetting('lineNumbers', v)}
                    label="Números de línea"
                  />
                </SettingRow>
                <SettingRow label="Ajuste de línea (Word Wrap)">
                  <ToggleSwitch
                    checked={settings.wordWrap}
                    onChange={(v) => onUpdateSetting('wordWrap', v)}
                    label="Word Wrap"
                  />
                </SettingRow>
                <SettingRow label="Tabulación">
                  <SegmentedPills
                    value={String(settings.tabSize) as '2' | '4'}
                    options={[
                      { id: '2', label: '2 espacios' },
                      { id: '4', label: '4 espacios' },
                    ]}
                    onChange={(v) => onUpdateSetting('tabSize', v === '4' ? 4 : 2)}
                  />
                </SettingRow>
                <SettingRow label="Botón de copiar rápido">
                  <ToggleSwitch
                    checked={settings.quickCopyButton}
                    onChange={(v) => onUpdateSetting('quickCopyButton', v)}
                    label="Botón de copiar rápido"
                  />
                </SettingRow>
                <SettingRow
                  label="Abrir Inspector al detectar código largo"
                  description="Despliega el panel lateral automáticamente en respuestas extensas."
                >
                  <ToggleSwitch
                    checked={settings.autoOpenInspectorLongCode}
                    onChange={(v) => onUpdateSetting('autoOpenInspectorLongCode', v)}
                    label="Abrir Inspector automáticamente"
                  />
                </SettingRow>
              </div>
            )}

            {/* 4. CHAT E IA */}
            {activeSection === 'chat_ai' && (
              <div>
                <SettingSectionHeader
                  title="Chat e IA"
                  description="Modelos predeterminados por tipo de conversación y parámetros de generación."
                />
                <SettingGroupTitle>Modelos predeterminados</SettingGroupTitle>
                <SettingRow label="Chat Maestro" highlight={matchesQuery('maestro')}>
                  <select
                    value={settings.masterDefaultModel}
                    onChange={(e) => onUpdateSetting('masterDefaultModel', e.target.value)}
                    className="h-8 max-w-[230px] rounded-lg border border-[#e2e8f0] bg-white px-2.5 font-mono text-[11.5px] text-[#1e293b]"
                  >
                    {modelOptions.map((m) => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </select>
                </SettingRow>
                <SettingRow label="Chat Individual">
                  <select
                    value={settings.personalDefaultModel}
                    onChange={(e) => onUpdateSetting('personalDefaultModel', e.target.value)}
                    className="h-8 max-w-[230px] rounded-lg border border-[#e2e8f0] bg-white px-2.5 font-mono text-[11.5px] text-[#1e293b]"
                  >
                    {modelOptions.map((m) => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </select>
                </SettingRow>
                <SettingRow label="Modelo rápido (títulos / resúmenes)">
                  <select
                    value={settings.fastUtilityModel}
                    onChange={(e) => onUpdateSetting('fastUtilityModel', e.target.value)}
                    className="h-8 max-w-[230px] rounded-lg border border-[#e2e8f0] bg-white px-2.5 font-mono text-[11.5px] text-[#1e293b]"
                  >
                    {modelOptions.map((m) => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </select>
                </SettingRow>

                <SettingGroupTitle>Parámetros de generación</SettingGroupTitle>
                <SettingRow label="Temperatura" highlight={matchesQuery('temperatura')}>
                  <FineSlider
                    value={settings.temperature}
                    min={0}
                    max={1.5}
                    step={0.1}
                    format={(v) => v.toFixed(1)}
                    onChange={(v) => onUpdateSetting('temperature', v)}
                  />
                </SettingRow>
                <SettingRow label="Top-P">
                  <FineSlider
                    value={settings.topP}
                    min={0.1}
                    max={1.0}
                    step={0.05}
                    format={(v) => v.toFixed(2)}
                    onChange={(v) => onUpdateSetting('topP', v)}
                  />
                </SettingRow>
                <SettingRow label="Máximo de tokens de salida">
                  <FineSlider
                    value={settings.maxOutputTokens}
                    min={512}
                    max={16384}
                    step={512}
                    onChange={(v) => onUpdateSetting('maxOutputTokens', v)}
                  />
                </SettingRow>
                <SettingRow label="Ventana de contexto">
                  <select
                    value={settings.contextWindowTokens}
                    onChange={(e) => onUpdateSetting('contextWindowTokens', Number(e.target.value))}
                    className="h-8 rounded-lg border border-[#e2e8f0] bg-white px-2.5 font-mono text-[11.5px]"
                  >
                    <option value={8000}>8k tokens</option>
                    <option value={16000}>16k tokens</option>
                    <option value={32000}>32k tokens</option>
                    <option value={128000}>128k tokens</option>
                  </select>
                </SettingRow>

                <SettingGroupTitle>Comportamiento</SettingGroupTitle>
                <SettingRow label="Streaming palabra por palabra">
                  <ToggleSwitch
                    checked={settings.streamResponses}
                    onChange={(v) => onUpdateSetting('streamResponses', v)}
                    label="Streaming"
                  />
                </SettingRow>
                <SettingRow label="Mostrar métricas (tokens, ms, costo)">
                  <ToggleSwitch
                    checked={settings.showMetrics}
                    onChange={(v) => onUpdateSetting('showMetrics', v)}
                    label="Mostrar métricas"
                  />
                </SettingRow>
                <SettingRow label="Inyectar CONTEXT.md automáticamente">
                  <ToggleSwitch
                    checked={settings.autoInjectContextMd}
                    onChange={(v) => onUpdateSetting('autoInjectContextMd', v)}
                    label="Inyectar CONTEXT.md"
                  />
                </SettingRow>
                <SettingRow label="Formato de exportación preferido">
                  <SegmentedPills
                    value={settings.preferredExportFormat}
                    options={[
                      { id: 'markdown', label: 'Markdown' },
                      { id: 'docx', label: 'Word' },
                      { id: 'pdf', label: 'PDF' },
                    ]}
                    onChange={(v) => onUpdateSetting('preferredExportFormat', v as ExportFormatPref)}
                  />
                </SettingRow>
              </div>
            )}

            {/* 5. WORKSPACES Y REGLAS */}
            {activeSection === 'workspaces' && (
              <div>
                <SettingSectionHeader
                  title="Workspaces y Reglas de Proyecto"
                  description="Instrucciones globales de contexto, patrones ignorados, invitaciones QTZ y miembros del equipo."
                />
                <div className="space-y-4">
                  <div>
                    <label className="mb-1.5 block text-[12.5px] font-medium text-[#1e293b]">
                      Patrones ignorados en contexto
                    </label>
                    <input
                      type="text"
                      value={settings.ignoredPatterns}
                      onChange={(e) => onUpdateSetting('ignoredPatterns', e.target.value)}
                      className="h-9 w-full rounded-xl border border-[#e2e8f0] bg-[#f8fafc] px-3 font-mono text-[12px] text-[#1e293b] focus:border-[var(--accent-primary)] focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-[12.5px] font-medium text-[#1e293b]">
                      Instrucciones globales del sistema (System Prompt)
                    </label>
                    <textarea
                      rows={4}
                      value={settings.globalSystemPrompt}
                      onChange={(e) => onUpdateSetting('globalSystemPrompt', e.target.value)}
                      className="w-full rounded-xl border border-[#e2e8f0] bg-[#f8fafc] p-3 text-[12.5px] leading-relaxed text-[#1e293b] focus:border-[var(--accent-primary)] focus:bg-white focus:outline-none"
                    />
                  </div>
                  <SettingRow label="Auto-detección de stack del proyecto">
                    <ToggleSwitch
                      checked={settings.autoDetectStack}
                      onChange={(v) => onUpdateSetting('autoDetectStack', v)}
                      label="Auto-detección de stack"
                    />
                  </SettingRow>
                </div>

                <AdvancedAccordion title={`Equipo, invitaciones QTZ (${invitations.length}) y Webhook GitHub`} defaultOpen>
                  <div className="space-y-4 p-2">
                    {isAdmin ? (
                      <form onSubmit={handleCreateInvite} className="flex flex-wrap gap-2">
                        <select
                          value={invRole}
                          onChange={(e) => setInvRole(e.target.value as 'member' | 'admin')}
                          className="rounded-lg border border-[#e2e8f0] bg-white px-2.5 py-1.5 text-[12px]"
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
                          className="w-16 rounded-lg border border-[#e2e8f0] px-2 py-1.5 text-[12px]"
                          title="Usos máximos"
                        />
                        <input
                          type="number"
                          min={1}
                          max={720}
                          value={expiresInHours}
                          onChange={(e) => setExpiresInHours(Number(e.target.value))}
                          className="w-16 rounded-lg border border-[#e2e8f0] px-2 py-1.5 text-[12px]"
                          title="Horas"
                        />
                        <button
                          type="submit"
                          className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent-primary)] px-3 py-1.5 text-[12px] font-medium text-white hover:opacity-95"
                        >
                          <UserPlus className="h-3.5 w-3.5" />
                          Generar código
                        </button>
                      </form>
                    ) : (
                      <p className="text-[12px] text-[#64748b]">
                        Solo owner/admin pueden emitir códigos de invitación.
                      </p>
                    )}

                    {lastCreatedCode && (
                      <div className="flex items-center justify-between rounded-lg border border-[var(--accent-border)] bg-[var(--accent-soft)] px-3 py-2">
                        <code className="font-mono text-[12.5px] font-semibold text-[#1e293b]">
                          {lastCreatedCode}
                        </code>
                        <button
                          type="button"
                          onClick={() => void navigator.clipboard?.writeText(lastCreatedCode)}
                          className="text-[11px] font-medium text-[var(--accent-primary)]"
                        >
                          Copiar
                        </button>
                      </div>
                    )}

                    {isAdmin && invitations.length > 0 && (
                      <ul className="divide-y divide-[#e2e8f0] rounded-lg border border-[#e2e8f0]">
                        {invitations.map((inv) => (
                          <li key={inv.id} className="flex items-center justify-between px-3 py-1.5 text-[11.5px]">
                            <span>
                              <code className="font-mono font-semibold">{inv.codeHint}</code>{' '}
                              <span className="text-[#64748b]">{inv.role} · {inv.usedCount}/{inv.maxUses}</span>
                            </span>
                            {inv.revokedAt ? (
                              <span className="text-[#be123c]">Revocado</span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => void handleRevokeInvite(inv.id)}
                                className="font-medium text-[#be123c] hover:underline"
                              >
                                Revocar
                              </button>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}

                    <ul className="divide-y divide-[#e2e8f0] rounded-lg border border-[#e2e8f0]">
                      {members.map((m) => (
                        <li key={m.userId} className="flex items-center justify-between px-3 py-2 text-[12px]">
                          <div className="min-w-0">
                            <span className="font-medium text-[#1e293b]">{m.displayName}</span>{' '}
                            <span className="rounded bg-[#f1f5f9] px-1.5 py-0.5 text-[10px] capitalize text-[#475569]">{m.role}</span>
                            <div className="truncate text-[11px] text-[#64748b]">{m.email}</div>
                          </div>
                          {m.status === 'revoked' ? (
                            <span className="text-[11px] text-[#be123c]">Revocado</span>
                          ) : isAdmin && m.userId !== session.user.id ? (
                            <button
                              type="button"
                              onClick={() => void handleRevokeMember(m.userId)}
                              className="inline-flex items-center gap-1 rounded-md border border-[#fecdd3] bg-[#fff1f2] px-2 py-0.5 text-[11px] text-[#be123c]"
                            >
                              <UserMinus className="h-3 w-3" />
                              Revocar
                            </button>
                          ) : null}
                        </li>
                      ))}
                    </ul>

                    <div className="flex items-center justify-between gap-2 rounded-lg border border-[#e2e8f0] bg-[#f8fafc] px-3 py-2">
                      <code className="truncate font-mono text-[11px] text-[#475569]">{webhookUrl}</code>
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(webhookUrl);
                          setCopiedWebhook(true);
                          window.setTimeout(() => setCopiedWebhook(false), 1500);
                        }}
                        className="shrink-0 rounded-md bg-[#1e293b] px-2.5 py-1 text-[11px] text-white"
                      >
                        {copiedWebhook ? 'Copiado' : 'Copiar Webhook'}
                      </button>
                    </div>
                  </div>
                </AdvancedAccordion>
              </div>
            )}

            {/* 6. AGENTES Y PERMISOS */}
            {activeSection === 'agents' && (
              <div>
                <SettingSectionHeader
                  title="Agentes y Permisos"
                  description="Define el nivel de autonomía local y remota de los agentes y herramientas."
                />
                <SettingRow label="Autonomía local" highlight={matchesQuery('autonomia')}>
                  <SegmentedPills
                    value={settings.localAutonomy}
                    options={[
                      { id: 'ask', label: 'Preguntar siempre' },
                      { id: 'safe_default', label: 'Seguro' },
                      { id: 'turbo', label: 'Turbo' },
                    ]}
                    onChange={(v) => onUpdateSetting('localAutonomy', v)}
                  />
                </SettingRow>
                <SettingRow label="Permisos remotos">
                  <SegmentedPills
                    value={settings.remotePermission}
                    options={[
                      { id: 'read_only', label: 'Solo lectura' },
                      { id: 'standard', label: 'Estándar' },
                      { id: 'full', label: 'Control total' },
                    ]}
                    onChange={(v) => onUpdateSetting('remotePermission', v)}
                  />
                </SettingRow>

                <AdvancedAccordion title="Configuración avanzada" defaultOpen>
                  <SettingRow label="Lectura de archivos">
                    <ToggleSwitch
                      checked={settings.allowFileRead}
                      onChange={(v) => onUpdateSetting('allowFileRead', v)}
                      label="Lectura de archivos"
                    />
                  </SettingRow>
                  <SettingRow label="Escritura de archivos">
                    <ToggleSwitch
                      checked={settings.allowFileWrite}
                      onChange={(v) => onUpdateSetting('allowFileWrite', v)}
                      label="Escritura de archivos"
                    />
                  </SettingRow>
                  <SettingRow label="Ejecución en terminal">
                    <ToggleSwitch
                      checked={settings.allowTerminalExec}
                      onChange={(v) => onUpdateSetting('allowTerminalExec', v)}
                      label="Ejecución en terminal"
                    />
                  </SettingRow>
                  <SettingRow label="Acceso a red">
                    <ToggleSwitch
                      checked={settings.allowNetworkAccess}
                      onChange={(v) => onUpdateSetting('allowNetworkAccess', v)}
                      label="Acceso a red"
                    />
                  </SettingRow>
                  <SettingRow label="Límite máximo de pasos">
                    <SegmentedPills
                      value={settings.maxAgentSteps}
                      options={[
                        { id: '5', label: '5' },
                        { id: '15', label: '15' },
                        { id: '30', label: '30' },
                        { id: 'unlimited', label: 'Ilimitado' },
                      ]}
                      onChange={(v) => onUpdateSetting('maxAgentSteps', v as MaxAgentSteps)}
                    />
                  </SettingRow>
                  <SettingRow label="Permitir delegación a subagentes">
                    <ToggleSwitch
                      checked={settings.allowSubagents}
                      onChange={(v) => onUpdateSetting('allowSubagents', v)}
                      label="Delegación a subagentes"
                    />
                  </SettingRow>
                </AdvancedAccordion>
              </div>
            )}

            {/* 7. TERMINAL Y PROCESOS */}
            {activeSection === 'terminal' && (
              <div>
                <SettingSectionHeader
                  title="Terminal y Procesos"
                  description="Shell predeterminado, retención de historial y comportamiento del Inspector ante errores."
                />
                <SettingRow label="Shell predeterminado" highlight={matchesQuery('shell')}>
                  <select
                    value={settings.defaultShell}
                    onChange={(e) => onUpdateSetting('defaultShell', e.target.value as DefaultShell)}
                    className="h-8 rounded-lg border border-[#e2e8f0] bg-white px-2.5 text-[12px]"
                  >
                    <option value="powershell">PowerShell</option>
                    <option value="cmd">CMD</option>
                    <option value="git_bash">Git Bash</option>
                    <option value="wsl">WSL</option>
                  </select>
                </SettingRow>
                <SettingRow label="Historial máximo de Background Tasks">
                  <SegmentedPills
                    value={String(settings.maxBackgroundHistory) as '20' | '50' | '100'}
                    options={[
                      { id: '20', label: '20' },
                      { id: '50', label: '50' },
                      { id: '100', label: '100' },
                    ]}
                    onChange={(v) =>
                      onUpdateSetting('maxBackgroundHistory', Number(v) as 20 | 50 | 100)
                    }
                  />
                </SettingRow>
                <SettingRow label="Timeout por comando">
                  <SegmentedPills
                    value={settings.commandTimeout}
                    options={[
                      { id: '30s', label: '30s' },
                      { id: '2m', label: '2m' },
                      { id: '5m', label: '5m' },
                      { id: 'none', label: 'Sin límite' },
                    ]}
                    onChange={(v) => onUpdateSetting('commandTimeout', v as CommandTimeoutChoice)}
                  />
                </SettingRow>
                <SettingRow label="Limpieza automática de procesos terminados">
                  <ToggleSwitch
                    checked={settings.autoCleanFinishedTasks}
                    onChange={(v) => onUpdateSetting('autoCleanFinishedTasks', v)}
                    label="Limpieza automática"
                  />
                </SettingRow>
                <SettingRow
                  label="Abrir Inspector automáticamente al fallar"
                  description="Muestra el log de error en el panel derecho al instante."
                >
                  <ToggleSwitch
                    checked={settings.autoOpenInspectorOnError}
                    onChange={(v) => onUpdateSetting('autoOpenInspectorOnError', v)}
                    label="Abrir Inspector al fallar"
                  />
                </SettingRow>
              </div>
            )}

            {/* 8. EXTENSIONES Y MCP */}
            {activeSection === 'extensions_mcp' && (
              <div>
                <SettingSectionHeader
                  title="Extensiones y MCP"
                  description="Servidores Model Context Protocol e integraciones activas del workspace."
                  badge="MCP"
                />
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={reloadingMcp}
                    onClick={() => void handleReloadMcp()}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#e2e8f0] bg-white px-3 text-[12px] font-medium text-[#1e293b] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)]"
                  >
                    {reloadingMcp ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="h-3.5 w-3.5" />
                    )}
                    Recargar herramientas MCP
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onNavigateToExtensions();
                    }}
                    className="text-[12px] font-medium text-[var(--accent-primary)] hover:underline"
                  >
                    Administrar credenciales →
                  </button>
                </div>

                <div className="grid gap-2.5 sm:grid-cols-2">
                  {MCP_SERVICES.map((svc) => {
                    const enabled = settings.mcpEnabled[svc.id] ?? true;
                    const connected =
                      svc.id === 'render'
                        ? healthState === 'live'
                        : svc.id === 'aiven'
                          ? health?.storeMode === 'postgres'
                          : svc.id === 'filesystem'
                            ? true
                            : integrations.some(
                                (i) =>
                                  i.status === 'connected' &&
                                  (i.provider === svc.id ||
                                    (i.provider === 'google_workspace' &&
                                      (svc.id === 'gmail' ||
                                        svc.id === 'google_drive' ||
                                        svc.id === 'google_calendar'))),
                              );
                    return (
                      <div
                        key={svc.id}
                        className="flex items-center justify-between gap-3 rounded-xl border border-[#e2e8f0] bg-[#f8fafc]/70 p-3"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <BrandIcon brand={svc.brand} framed size={16} containerClassName="h-8 w-8 shrink-0" />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-[12.5px] font-medium text-[#1e293b]">
                                {svc.label}
                              </span>
                              <span
                                className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9.5px] font-medium ${
                                  connected
                                    ? 'bg-[#eff7f6] text-[#0f766e]'
                                    : 'bg-[#f1f5f9] text-[#64748b]'
                                }`}
                              >
                                {connected ? 'Conectado' : 'Inactivo'}
                              </span>
                            </div>
                            <div className="truncate text-[11px] text-[#64748b]">{svc.desc}</div>
                          </div>
                        </div>
                        <ToggleSwitch
                          checked={enabled}
                          onChange={(v) =>
                            onUpdateSetting('mcpEnabled', {
                              ...settings.mcpEnabled,
                              [svc.id]: v,
                            })
                          }
                          label={`Activar ${svc.label}`}
                        />
                      </div>
                    );
                  })}
                </div>

                <div className="mt-4">
                  <SettingRow label="Tool Debug Logs" description="Registra payloads de herramientas en el panel Logs.">
                    <ToggleSwitch
                      checked={settings.toolDebugLogs}
                      onChange={(v) => onUpdateSetting('toolDebugLogs', v)}
                      label="Tool Debug Logs"
                    />
                  </SettingRow>
                </div>
              </div>
            )}

            {/* 9. NAVEGADOR Y WEB */}
            {activeSection === 'browser' && (
              <div>
                <SettingSectionHeader
                  title="Navegador y Web"
                  description="Control de búsqueda en línea, citas y apertura segura de enlaces externos."
                />
                <SettingRow label="Búsqueda web en tiempo real">
                  <ToggleSwitch
                    checked={settings.webSearchEnabled}
                    onChange={(v) => onUpdateSetting('webSearchEnabled', v)}
                    label="Búsqueda web"
                  />
                </SettingRow>
                <SettingRow label="Citar fuentes automáticamente">
                  <ToggleSwitch
                    checked={settings.autoCiteSources}
                    onChange={(v) => onUpdateSetting('autoCiteSources', v)}
                    label="Citar fuentes"
                  />
                </SettingRow>
                <SettingRow
                  label="Abrir enlaces externos en navegador del sistema"
                  description="Usa el comando nativo openExternalUrl en Tauri v2."
                >
                  <ToggleSwitch
                    checked={settings.openLinksExternalBrowser}
                    onChange={(v) => onUpdateSetting('openLinksExternalBrowser', v)}
                    label="Abrir enlaces en navegador"
                  />
                </SettingRow>
                <SettingRow label="Precarga de metadatos de URLs">
                  <ToggleSwitch
                    checked={settings.preloadUrlMetadata}
                    onChange={(v) => onUpdateSetting('preloadUrlMetadata', v)}
                    label="Precarga de metadatos"
                  />
                </SettingRow>
              </div>
            )}

            {/* 10. ATAJOS */}
            {activeSection === 'shortcuts' && (
              <div>
                <SettingSectionHeader
                  title="Atajos (Shortcuts)"
                  description="Referencia rápida y control global de atajos de teclado."
                />
                <SettingRow label="Habilitar atajos globales">
                  <ToggleSwitch
                    checked={settings.enableGlobalShortcuts}
                    onChange={(v) => onUpdateSetting('enableGlobalShortcuts', v)}
                    label="Habilitar atajos globales"
                  />
                </SettingRow>
                <div className="my-3 flex h-9 items-center gap-2 rounded-xl border border-[#e2e8f0] bg-[#f8fafc] px-3">
                  <Search className="h-3.5 w-3.5 text-[#64748b]" />
                  <input
                    type="text"
                    value={shortcutFilter}
                    onChange={(e) => setShortcutFilter(e.target.value)}
                    placeholder="Filtrar atajos..."
                    className="w-full bg-transparent text-[12px] text-[#1e293b] focus:outline-none"
                  />
                </div>
                <div className="overflow-hidden rounded-xl border border-[#e2e8f0]">
                  <table className="w-full border-collapse text-left text-[12.5px]">
                    <tbody className="divide-y divide-[#e2e8f0]">
                      {SHORTCUTS_LIST.filter((s) =>
                        shortcutFilter.trim()
                          ? `${s.keys} ${s.label}`
                              .toLowerCase()
                              .includes(shortcutFilter.trim().toLowerCase())
                          : true,
                      ).map((s) => (
                        <tr key={s.keys} className="hover:bg-[#f8fafc]">
                          <td className="px-4 py-2.5 text-[#1e293b]">{s.label}</td>
                          <td className="px-4 py-2.5 text-right">
                            <kbd className="rounded-md border border-[#e2e8f0] bg-[#f1f5f9] px-2 py-0.5 font-mono text-[11px] text-[#334155]">
                              {s.keys}
                            </kbd>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* 11. NOTIFICACIONES Y VOZ */}
            {activeSection === 'notifications_voice' && (
              <div>
                <SettingSectionHeader
                  title="Notificaciones y Voz"
                  description="Avisos al completar tareas, alertas de infraestructura y dictado por voz."
                />
                <SettingGroupTitle>Notificaciones</SettingGroupTitle>
                <SettingRow label="Sonido sutil al completar respuesta">
                  <ToggleSwitch
                    checked={settings.completionSound}
                    onChange={(v) => onUpdateSetting('completionSound', v)}
                    label="Sonido sutil"
                  />
                </SettingRow>
                <SettingRow label="Notificación de escritorio en tareas largas">
                  <ToggleSwitch
                    checked={settings.desktopTaskNotification}
                    onChange={(v) => onUpdateSetting('desktopTaskNotification', v)}
                    label="Notificación de escritorio"
                  />
                </SettingRow>
                <SettingRow label="Alertas de API / Render">
                  <ToggleSwitch
                    checked={settings.apiRenderAlerts}
                    onChange={(v) => onUpdateSetting('apiRenderAlerts', v)}
                    label="Alertas de Render"
                  />
                </SettingRow>
                <SettingRow label="Horario de «No molestar»">
                  <ToggleSwitch
                    checked={settings.doNotDisturbSchedule}
                    onChange={(v) => onUpdateSetting('doNotDisturbSchedule', v)}
                    label="No molestar"
                  />
                </SettingRow>

                <SettingGroupTitle>Voz</SettingGroupTitle>
                <SettingRow label="Idioma de reconocimiento">
                  <select
                    value={settings.voiceLanguage}
                    onChange={(e) =>
                      onUpdateSetting('voiceLanguage', e.target.value as 'es-MX' | 'es-ES' | 'en-US')
                    }
                    className="h-8 rounded-lg border border-[#e2e8f0] bg-white px-2.5 text-[12px]"
                  >
                    <option value="es-MX">Español (México)</option>
                    <option value="es-ES">Español (España)</option>
                    <option value="en-US">English (US)</option>
                  </select>
                </SettingRow>
                <SettingRow label="Selector de voz">
                  <select
                    value={settings.voicePreset}
                    onChange={(e) => onUpdateSetting('voicePreset', e.target.value)}
                    className="h-8 rounded-lg border border-[#e2e8f0] bg-white px-2.5 text-[12px]"
                  >
                    <option value="Predeterminada del sistema">Predeterminada del sistema</option>
                    <option value="Microsoft Dalia (Natural)">Microsoft Dalia (Natural)</option>
                    <option value="Microsoft Jorge (Natural)">Microsoft Jorge (Natural)</option>
                  </select>
                </SettingRow>
                <SettingRow label="Velocidad de lectura">
                  <FineSlider
                    value={settings.voiceSpeed}
                    min={0.8}
                    max={1.5}
                    step={0.1}
                    format={(v) => `${v.toFixed(1)}x`}
                    onChange={(v) => onUpdateSetting('voiceSpeed', v)}
                  />
                </SettingRow>
                <SettingRow label="Modo Push-to-talk">
                  <ToggleSwitch
                    checked={settings.pushToTalk}
                    onChange={(v) => onUpdateSetting('pushToTalk', v)}
                    label="Push-to-talk"
                  />
                </SettingRow>
              </div>
            )}

            {/* 12. API KEYS Y PRESUPUESTO */}
            {activeSection === 'keys_budget' && (
              <div>
                <SettingSectionHeader
                  title="API Keys y Presupuesto"
                  description="Visión rápida de llaves BYOK cifradas, modelo de respaldo ante 429 y límites de gasto."
                />
                <div className="mb-4 flex items-center justify-between">
                  <span className="text-[12.5px] font-medium text-[#1e293b]">
                    Llaves registradas ({keys.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onNavigateToByok();
                    }}
                    className="text-[12px] font-medium text-[var(--accent-primary)] hover:underline"
                  >
                    Abrir Providers & Keys →
                  </button>
                </div>

                {keys.length === 0 ? (
                  <div className="mb-5 rounded-xl border border-dashed border-[#cbd5e1] bg-[#f8fafc] p-4 text-center text-[12px] text-[#64748b]">
                    Aún no hay API keys registradas.
                  </div>
                ) : (
                  <div className="mb-5 divide-y divide-[#e2e8f0] overflow-hidden rounded-xl border border-[#e2e8f0]">
                    {keys.map((k) => {
                      const shown = Boolean(revealedKeys[k.id]) && !settings.hideApiKeysOnScreen;
                      const testRes = keyTestResults[k.id];
                      return (
                        <div key={k.id} className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-[12px]">
                          <div className="flex min-w-0 items-center gap-2">
                            <BrandIcon brand={resolveBrandId(k.provider) ?? 'custom'} framed size={15} containerClassName="h-7 w-7 shrink-0" />
                            <div className="min-w-0">
                              <div className="truncate font-medium text-[#1e293b]">{k.label}</div>
                              <code className="font-mono text-[10.5px] text-[#64748b]">
                                {shown ? k.maskedPreview : '••••••••••••'}
                              </code>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5">
                            {testRes && (
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10.5px] font-medium ${
                                  testRes.ok
                                    ? 'bg-[#eff7f6] text-[#0f766e]'
                                    : 'bg-[#fff1f2] text-[#be123c]'
                                }`}
                              >
                                {testRes.text}
                              </span>
                            )}
                            <button
                              type="button"
                              disabled={settings.hideApiKeysOnScreen}
                              onClick={() =>
                                setRevealedKeys((prev) => ({ ...prev, [k.id]: !prev[k.id] }))
                              }
                              title="Mostrar/ocultar vista enmascarada"
                              className="rounded-md border border-[#e2e8f0] p-1 text-[#64748b] hover:text-[#1e293b] disabled:opacity-40"
                            >
                              {shown ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                            </button>
                            <button
                              type="button"
                              disabled={testingKeyId === k.id}
                              onClick={() => void handleTestVaultKey(k)}
                              className="inline-flex h-7 items-center gap-1 rounded-md border border-[#e2e8f0] bg-white px-2.5 text-[11px] font-medium text-[#1e293b] hover:border-[var(--accent-primary)]"
                            >
                              {testingKeyId === k.id ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : null}
                              Probar conexión
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                <SettingGroupTitle>Respaldo y control de presupuesto</SettingGroupTitle>
                <SettingRow label="Modelo fallback ante 429 / Rate Limit">
                  <select
                    value={settings.fallbackModelId}
                    onChange={(e) => onUpdateSetting('fallbackModelId', e.target.value)}
                    className="h-8 max-w-[230px] rounded-lg border border-[#e2e8f0] bg-white px-2.5 font-mono text-[11.5px]"
                  >
                    {modelOptions.map((m) => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </select>
                </SettingRow>
                <SettingRow label="Límite mensual estimado (USD)">
                  <FineSlider
                    value={settings.monthlyBudgetUsd}
                    min={5}
                    max={500}
                    step={5}
                    unit=" USD"
                    onChange={(v) => onUpdateSetting('monthlyBudgetUsd', v)}
                  />
                </SettingRow>
                <SettingRow label="Alerta visual al alcanzar el 80%">
                  <ToggleSwitch
                    checked={settings.alertAt80Percent}
                    onChange={(v) => onUpdateSetting('alertAt80Percent', v)}
                    label="Alerta al 80%"
                  />
                </SettingRow>
                <SettingRow label="Mostrar costo estimado por conversación">
                  <ToggleSwitch
                    checked={settings.showConversationCost}
                    onChange={(v) => onUpdateSetting('showConversationCost', v)}
                    label="Mostrar costo"
                  />
                </SettingRow>
              </div>
            )}

            {/* 13. ENTORNO Y SERVIDOR */}
            {activeSection === 'environment' && (
              <div>
                <SettingSectionHeader
                  title="Entorno y Servidor"
                  description="Configura el endpoint del Control Plane (Render / Staging / Localhost) y tolerancia a cold starts."
                />
                <SettingRow label="Entorno activo">
                  <SegmentedPills
                    value={settings.serverEnvPreset}
                    options={[
                      { id: 'production', label: 'Producción (Render)' },
                      { id: 'staging', label: 'Staging' },
                      { id: 'localhost', label: 'Localhost' },
                    ]}
                    onChange={(v) => {
                      const nextUrl =
                        v === 'production'
                          ? PRODUCTION_API_TARGET
                          : v === 'localhost'
                            ? DEV_API_TARGET
                            : settings.customApiUrl;
                      onUpdateSetting('serverEnvPreset', v as ServerEnvPreset);
                      onUpdateSetting('customApiUrl', nextUrl);
                    }}
                  />
                </SettingRow>

                <div className="my-4 space-y-2 rounded-xl border border-[#e2e8f0] bg-[#f8fafc] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[12px] font-medium text-[#1e293b]">URL del backend</span>
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                        healthState === 'live'
                          ? 'bg-[#eff7f6] text-[#0f766e]'
                          : healthState === 'sleeping'
                            ? 'bg-[#fffbeb] text-[#92400e]'
                            : 'bg-[#fff1f2] text-[#be123c]'
                      }`}
                    >
                      {healthState === 'live'
                        ? `Live · ${healthLatencyMs ?? 0} ms`
                        : healthState}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <input
                      type="text"
                      value={settings.customApiUrl}
                      onChange={(e) => onUpdateSetting('customApiUrl', e.target.value)}
                      className="h-9 min-w-[240px] flex-1 rounded-lg border border-[#e2e8f0] bg-white px-3 font-mono text-[12px] text-[#1e293b]"
                    />
                    <button
                      type="button"
                      disabled={wakingServer}
                      onClick={() => void handleTestEnvironment()}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3.5 text-[12px] font-medium text-white hover:opacity-95 disabled:opacity-60"
                    >
                      {wakingServer ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="h-3.5 w-3.5" />
                      )}
                      Probar conexión / Despertar Render
                    </button>
                  </div>
                </div>

                <AdvancedAccordion title="Configuración avanzada de red">
                  <SettingRow label="Timeout de red">
                    <FineSlider
                      value={settings.networkTimeoutSec}
                      min={15}
                      max={120}
                      step={5}
                      unit="s"
                      onChange={(v) => onUpdateSetting('networkTimeoutSec', v)}
                    />
                  </SettingRow>
                  <SettingRow label="Reintentos automáticos en 502/503">
                    <ToggleSwitch
                      checked={settings.retryOn502503}
                      onChange={(v) => onUpdateSetting('retryOn502503', v)}
                      label="Reintentos 502/503"
                    />
                  </SettingRow>
                  <SettingRow label="Proxy HTTP / HTTPS">
                    <input
                      type="text"
                      value={settings.proxyUrl}
                      onChange={(e) => onUpdateSetting('proxyUrl', e.target.value)}
                      placeholder="http://proxy:8080 (opcional)"
                      className="h-8 w-56 rounded-lg border border-[#e2e8f0] bg-white px-2.5 font-mono text-[11.5px]"
                    />
                  </SettingRow>
                  <SettingRow label="Verificación SSL estricta">
                    <ToggleSwitch
                      checked={settings.verifySsl}
                      onChange={(v) => onUpdateSetting('verifySsl', v)}
                      label="Verificación SSL"
                    />
                  </SettingRow>
                </AdvancedAccordion>
              </div>
            )}

            {/* 14. PRIVACIDAD, DIAGNÓSTICO Y ACTUALIZACIONES */}
            {activeSection === 'privacy_updates' && (
              <div>
                <SettingSectionHeader
                  title="Privacidad, Diagnóstico y Actualizaciones"
                  description="Auto-actualización nativa de Tauri v2, seguridad de sesión y herramientas de soporte."
                />
                <SettingGroupTitle>Actualizaciones</SettingGroupTitle>
                <div className="mb-3 rounded-xl border border-[#e2e8f0] bg-[#f8fafc] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-[13px] font-medium text-[#1e293b]">
                        Quetzalcóatl{' '}
                        <code className="rounded bg-white px-1.5 py-0.5 font-mono text-[11.5px] border border-[#e2e8f0]">
                          v{appVersion}
                        </code>
                      </div>
                      <div className="mt-0.5 text-[11.5px] text-[#64748b]">
                        {updateStatusNote ??
                          'Comprueba nuevas versiones publicadas en GitHub Releases.'}
                      </div>
                      {lastUpdateCheckedAt && (
                        <div className="mt-1 font-mono text-[10.5px] text-[#94a3b8]">
                          Última comprobación:{' '}
                          {new Date(lastUpdateCheckedAt).toLocaleString('es-MX', {
                            dateStyle: 'short',
                            timeStyle: 'short',
                          })}
                        </div>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {availableUpdate && (
                        <button
                          type="button"
                          onClick={onOpenUpdateModal}
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3 text-[12px] font-medium text-white"
                        >
                          <Download className="h-3.5 w-3.5" />
                          Ver v{availableUpdate.version}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={checkingUpdate}
                        onClick={onCheckUpdates}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#e2e8f0] bg-white px-3 text-[12px] font-medium text-[#1e293b] hover:border-[var(--accent-primary)] disabled:opacity-50"
                      >
                        {checkingUpdate ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="h-3.5 w-3.5" />
                        )}
                        {checkingUpdate ? 'Comprobando...' : 'Buscar actualizaciones'}
                      </button>
                    </div>
                  </div>
                </div>

                <SettingRow label="Canal de actualizaciones">
                  <SegmentedPills
                    value={settings.updateChannel}
                    options={[
                      { id: 'stable', label: 'Estable' },
                      { id: 'beta', label: 'Beta' },
                    ]}
                    onChange={(v) => onUpdateSetting('updateChannel', v)}
                  />
                </SettingRow>
                <SettingRow label="Buscar actualizaciones al iniciar">
                  <ToggleSwitch
                    checked={settings.checkUpdatesOnStart}
                    onChange={(v) => onUpdateSetting('checkUpdatesOnStart', v)}
                    label="Buscar al iniciar"
                  />
                </SettingRow>
                <SettingRow label="Iniciar con Windows">
                  <ToggleSwitch
                    checked={settings.launchWithWindows}
                    onChange={(v) => onUpdateSetting('launchWithWindows', v)}
                    label="Iniciar con Windows"
                  />
                </SettingRow>
                <SettingRow label="Minimizar a la bandeja">
                  <ToggleSwitch
                    checked={settings.minimizeToTray}
                    onChange={(v) => onUpdateSetting('minimizeToTray', v)}
                    label="Minimizar a la bandeja"
                  />
                </SettingRow>
                <SettingRow label="Aceleración por hardware">
                  <ToggleSwitch
                    checked={settings.hardwareAcceleration}
                    onChange={(v) => onUpdateSetting('hardwareAcceleration', v)}
                    label="Aceleración por hardware"
                  />
                </SettingRow>

                <SettingGroupTitle>Privacidad y seguridad</SettingGroupTitle>
                <SettingRow label="Bloqueo por inactividad">
                  <SegmentedPills
                    value={settings.idleLock}
                    options={[
                      { id: 'never', label: 'Nunca' },
                      { id: '15m', label: '15m' },
                      { id: '1h', label: '1h' },
                    ]}
                    onChange={(v) => onUpdateSetting('idleLock', v as IdleLockChoice)}
                  />
                </SettingRow>
                <SettingRow label="Ocultar API Keys en pantalla">
                  <ToggleSwitch
                    checked={settings.hideApiKeysOnScreen}
                    onChange={(v) => onUpdateSetting('hideApiKeysOnScreen', v)}
                    label="Ocultar API Keys"
                  />
                </SettingRow>
                <SettingRow label="Enmascarar secretos en logs">
                  <ToggleSwitch
                    checked={settings.maskSecretsInLogs}
                    onChange={(v) => onUpdateSetting('maskSecretsInLogs', v)}
                    label="Enmascarar secretos"
                  />
                </SettingRow>

                <SettingGroupTitle>Datos y diagnóstico</SettingGroupTitle>
                <div className="mb-3 rounded-xl border border-[#e2e8f0] bg-[#f8fafc] p-3.5 text-[11.5px] text-[#475569]">
                  <div><strong>Versión:</strong> v{appVersion}</div>
                  <div><strong>Entorno:</strong> {isTauriRuntime() ? 'Tauri v2 Desktop (WebView2)' : 'Vista previa Web'}</div>
                  <div className="truncate"><strong>Endpoint activo:</strong> <code className="font-mono">{getDisplayApiTarget()}</code></div>
                </div>

                <input
                  ref={importRef}
                  type="file"
                  accept="application/json"
                  onChange={handleImportFile}
                  className="hidden"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleExportSettings}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#e2e8f0] bg-white px-3 text-[12px] font-medium text-[#1e293b] hover:border-[var(--accent-primary)]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Exportar settings.json
                  </button>
                  <button
                    type="button"
                    onClick={() => importRef.current?.click()}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#e2e8f0] bg-white px-3 text-[12px] font-medium text-[#1e293b] hover:border-[var(--accent-primary)]"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    Importar configuración
                  </button>
                  <button
                    type="button"
                    onClick={handleExportHistory}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#e2e8f0] bg-white px-3 text-[12px] font-medium text-[#1e293b] hover:border-[var(--accent-primary)]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Exportar historial
                  </button>
                  <button
                    type="button"
                    onClick={handleClearCache}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#fecdd3] bg-[#fff1f2] px-3 text-[12px] font-medium text-[#be123c]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Limpiar caché local
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopyDiagnostic()}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#1e293b] px-3 text-[12px] font-medium text-white"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    Copiar reporte de diagnóstico
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
