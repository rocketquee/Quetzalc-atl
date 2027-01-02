import { useCallback, useEffect, useState } from 'react';
import { PRODUCTION_API_TARGET } from './api.ts';

export type InterfaceMode = 'work' | 'ide' | 'focus';
export type UiLanguage = 'es' | 'en' | 'pt';
export type TimeFormat = '12h' | '24h';
export type StartupView = 'last_chat' | 'master_chat' | 'dashboard';
export type QueueMode = 'queue' | 'immediate';
export type SendShortcut = 'enter' | 'ctrl_enter';

export type ThemeMode = 'light' | 'dark' | 'system';
export type AccentPresetId =
  | 'emerald'
  | 'indigo'
  | 'violet'
  | 'cyan'
  | 'amber'
  | 'slate';
export type UiFontChoice = 'bahnschrift' | 'segoe' | 'inter' | 'system';
export type FontSmoothingMode = 'antialiased' | 'subpixel';
export type LayoutDensity = 'compact' | 'comfortable' | 'spacious';
export type ChatMaxWidth = 'standard' | 'wide' | 'full';
export type SidebarPosition = 'left' | 'right';

export type SyntaxThemeId =
  | 'light_soft'
  | 'github_light'
  | 'one_dark'
  | 'dracula'
  | 'monokai';
export type MonoFontChoice = 'jetbrains' | 'fira' | 'cascadia' | 'consolas';
export type ExportFormatPref = 'markdown' | 'docx' | 'pdf';

export type LocalAutonomy = 'ask' | 'safe_default' | 'turbo';
export type RemotePermission = 'read_only' | 'standard' | 'full';
export type MaxAgentSteps = '5' | '15' | '30' | 'unlimited';

export type DefaultShell = 'powershell' | 'cmd' | 'git_bash' | 'wsl';
export type CommandTimeoutChoice = '30s' | '2m' | '5m' | 'none';
export type ServerEnvPreset = 'production' | 'staging' | 'localhost';
export type UpdateChannel = 'stable' | 'beta';
export type IdleLockChoice = 'never' | '15m' | '1h';
export type ExperienceMode = 'beginner' | 'intermediate' | 'expert';

export const EXPERIENCE_MODE_META: Record<
  ExperienceMode,
  {
    id: ExperienceMode;
    label: string;
    shortLabel: string;
    subtitle: string;
    badge: string;
    accentHex: string;
    features: string[];
  }
> = {
  beginner: {
    id: 'beginner',
    label: 'Principiante',
    shortLabel: 'Esencial',
    subtitle: 'Interfaz limpia y guiada, sin ruido técnico ni paneles complejos.',
    badge: 'Guiado',
    accentHex: '#10B981',
    features: [
      'Tarjetas de inicio guiadas en el chat',
      'Botón "Explícamelo más fácil" en cada respuesta',
      'Oculta JSON crudo y telemetría avanzada',
      'Espaciado más limpio y relajado',
    ],
  },
  intermediate: {
    id: 'intermediate',
    label: 'Intermedio',
    shortLabel: 'Profesional',
    subtitle: 'Equilibrio ideal entre claridad visual, código y productividad.',
    badge: 'Recomendado',
    accentHex: '#06B6D4',
    features: [
      'Inspector de Código y Procesos (highlight.js)',
      'Comandos rápidos / y biblioteca de prompts',
      'Vista Dividida (Split View) y extensiones',
      'HUD de estado y latencia en barra inferior',
    ],
  },
  expert: {
    id: 'expert',
    label: 'Experto',
    shortLabel: 'Arquitecto',
    subtitle: 'Control total de telemetría, payloads JSON y parámetros en vivo.',
    badge: 'Full IDE',
    accentHex: '#D4AF37',
    features: [
      'Telemetría completa: ms, tokens y costo USD',
      'Payloads JSON en vivo y atajos visibles',
      'Botón "Profundizar técnicamente" en respuestas',
      'Controles rápidos de temperatura y system prompt',
    ],
  },
};

export interface AppSettings {
  // 1. General
  interfaceMode: InterfaceMode;
  language: UiLanguage;
  timeFormat: TimeFormat;
  startupView: StartupView;
  messageQueueMode: QueueMode;
  sendShortcut: SendShortcut;
  autocompleteMentions: boolean;
  spellCheck: boolean;

  // 2. Apariencia y Diseño
  theme: ThemeMode;
  accentPreset: AccentPresetId;
  uiFont: UiFontChoice;
  fontSizePx: number;
  lineHeight: number;
  fontSmoothing: FontSmoothingMode;
  density: LayoutDensity;
  chatMaxWidth: ChatMaxWidth;
  sidebarPosition: SidebarPosition;
  reducedMotion: boolean;

  // 3. Editor y Código
  syntaxTheme: SyntaxThemeId;
  monoFont: MonoFontChoice;
  fontLigatures: boolean;
  lineNumbers: boolean;
  wordWrap: boolean;
  tabSize: 2 | 4;
  quickCopyButton: boolean;
  autoOpenInspectorLongCode: boolean;

  // 4. Chat e IA
  masterDefaultModel: string;
  personalDefaultModel: string;
  fastUtilityModel: string;
  temperature: number;
  topP: number;
  maxOutputTokens: number;
  contextWindowTokens: number;
  streamResponses: boolean;
  showMetrics: boolean;
  autoInjectContextMd: boolean;
  preferredExportFormat: ExportFormatPref;

  // 5. Workspaces y Reglas
  ignoredPatterns: string;
  globalSystemPrompt: string;
  autoDetectStack: boolean;

  // 6. Agentes y Permisos
  localAutonomy: LocalAutonomy;
  remotePermission: RemotePermission;
  allowFileRead: boolean;
  allowFileWrite: boolean;
  allowTerminalExec: boolean;
  allowNetworkAccess: boolean;
  maxAgentSteps: MaxAgentSteps;
  allowSubagents: boolean;

  // 7. Terminal y Procesos
  defaultShell: DefaultShell;
  maxBackgroundHistory: 20 | 50 | 100;
  commandTimeout: CommandTimeoutChoice;
  autoCleanFinishedTasks: boolean;
  autoOpenInspectorOnError: boolean;

  // 8. Extensiones y MCP
  mcpEnabled: Record<string, boolean>;
  toolDebugLogs: boolean;

  // 9. Navegador y Web
  webSearchEnabled: boolean;
  autoCiteSources: boolean;
  openLinksExternalBrowser: boolean;
  preloadUrlMetadata: boolean;

  // 10. Atajos
  enableGlobalShortcuts: boolean;

  // 11. Notificaciones y Voz
  completionSound: boolean;
  desktopTaskNotification: boolean;
  apiRenderAlerts: boolean;
  doNotDisturbSchedule: boolean;
  voiceLanguage: 'es-MX' | 'es-ES' | 'en-US';
  voicePreset: string;
  voiceSpeed: number;
  pushToTalk: boolean;

  // 12. API Keys y Presupuesto
  fallbackModelId: string;
  monthlyBudgetUsd: number;
  alertAt80Percent: boolean;
  showConversationCost: boolean;

  // 13. Entorno y Servidor
  serverEnvPreset: ServerEnvPreset;
  customApiUrl: string;
  networkTimeoutSec: number;
  retryOn502503: boolean;
  proxyUrl: string;
  verifySsl: boolean;

  // 14. Privacidad, Diagnóstico y Actualizaciones
  updateChannel: UpdateChannel;
  checkUpdatesOnStart: boolean;
  launchWithWindows: boolean;
  minimizeToTray: boolean;
  hardwareAcceleration: boolean;
  idleLock: IdleLockChoice;
  hideApiKeysOnScreen: boolean;
  maskSecretsInLogs: boolean;

  // 15. v0.3.0 Obsidiana Pro — Modos adaptativos y layout
  experienceMode: ExperienceMode;
  hasCompletedOnboarding: boolean;
  zenMode: boolean;
  splitInspectorWidth: number;
}

export const SETTINGS_STORAGE_KEY = 'qtz_enterprise_settings_v1';

export const ACCENT_PRESETS: Record<
  AccentPresetId,
  {
    id: AccentPresetId;
    label: string;
    primary: string;
    hover: string;
    soft: string;
    border: string;
    ring: string;
  }
> = {
  emerald: {
    id: 'emerald',
    label: 'Esmeralda Quetzalcóatl',
    primary: '#0f5c5c',
    hover: '#0b4747',
    soft: '#eff7f6',
    border: '#b8dada',
    ring: '#2dd4bf',
  },
  indigo: {
    id: 'indigo',
    label: 'Índigo',
    primary: '#4f46e5',
    hover: '#4338ca',
    soft: '#eef2ff',
    border: '#c7d2fe',
    ring: '#818cf8',
  },
  violet: {
    id: 'violet',
    label: 'Violeta',
    primary: '#7c3aed',
    hover: '#6d28d9',
    soft: '#f5f3ff',
    border: '#ddd6fe',
    ring: '#a78bfa',
  },
  cyan: {
    id: 'cyan',
    label: 'Cian',
    primary: '#0891b2',
    hover: '#0e7490',
    soft: '#ecfeff',
    border: '#a5f3fc',
    ring: '#22d3ee',
  },
  amber: {
    id: 'amber',
    label: 'Ámbar',
    primary: '#d97706',
    hover: '#b45309',
    soft: '#fffbeb',
    border: '#fde68a',
    ring: '#fbbf24',
  },
  slate: {
    id: 'slate',
    label: 'Grafito',
    primary: '#334155',
    hover: '#1e293b',
    soft: '#f1f5f9',
    border: '#cbd5e1',
    ring: '#64748b',
  },
};

export const UI_FONT_STACKS: Record<
  UiFontChoice,
  { label: string; stack: string; weight: number; varWeight: number }
> = {
  bahnschrift: {
    label: 'Bahnschrift Light',
    stack:
      '"Bahnschrift Light", "Bahnschrift", "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif',
    weight: 300,
    varWeight: 320,
  },
  segoe: {
    label: 'Segoe UI',
    stack: '"Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif',
    weight: 400,
    varWeight: 400,
  },
  inter: {
    label: 'Inter',
    stack: '"Inter", "Segoe UI Variable Text", system-ui, sans-serif',
    weight: 400,
    varWeight: 400,
  },
  system: {
    label: 'System UI',
    stack: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    weight: 400,
    varWeight: 400,
  },
};

export const MONO_FONT_STACKS: Record<MonoFontChoice, { label: string; stack: string }> = {
  jetbrains: {
    label: 'JetBrains Mono',
    stack: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
  },
  fira: {
    label: 'Fira Code',
    stack: '"Fira Code", "JetBrains Mono", ui-monospace, Consolas, monospace',
  },
  cascadia: {
    label: 'Cascadia Code',
    stack: '"Cascadia Code", "JetBrains Mono", ui-monospace, Consolas, monospace',
  },
  consolas: {
    label: 'Consolas',
    stack: 'Consolas, "Courier New", ui-monospace, monospace',
  },
};

export const DEFAULT_APP_SETTINGS: AppSettings = {
  interfaceMode: 'ide',
  language: 'es',
  timeFormat: '24h',
  startupView: 'dashboard',
  messageQueueMode: 'queue',
  sendShortcut: 'enter',
  autocompleteMentions: true,
  spellCheck: true,

  theme: 'light',
  accentPreset: 'emerald',
  uiFont: 'bahnschrift',
  fontSizePx: 14.5,
  lineHeight: 1.6,
  fontSmoothing: 'antialiased',
  density: 'comfortable',
  chatMaxWidth: 'wide',
  sidebarPosition: 'left',
  reducedMotion: false,

  syntaxTheme: 'light_soft',
  monoFont: 'jetbrains',
  fontLigatures: true,
  lineNumbers: true,
  wordWrap: false,
  tabSize: 2,
  quickCopyButton: true,
  autoOpenInspectorLongCode: false,

  masterDefaultModel: 'openai/gpt-4o-mini',
  personalDefaultModel: 'openai/gpt-4o-mini',
  fastUtilityModel: 'google/gemini-2.5-flash',
  temperature: 0.3,
  topP: 0.9,
  maxOutputTokens: 4096,
  contextWindowTokens: 32000,
  streamResponses: true,
  showMetrics: true,
  autoInjectContextMd: true,
  preferredExportFormat: 'markdown',

  ignoredPatterns: 'node_modules, .git, dist, target, .turbo, coverage',
  globalSystemPrompt:
    'Responde en español claro y técnico. Respeta CONTEXT.md, las rutas protegidas y las decisiones arquitectónicas del repositorio.',
  autoDetectStack: true,

  localAutonomy: 'safe_default',
  remotePermission: 'standard',
  allowFileRead: true,
  allowFileWrite: true,
  allowTerminalExec: true,
  allowNetworkAccess: true,
  maxAgentSteps: '15',
  allowSubagents: true,

  defaultShell: 'powershell',
  maxBackgroundHistory: 50,
  commandTimeout: '2m',
  autoCleanFinishedTasks: false,
  autoOpenInspectorOnError: true,

  mcpEnabled: {
    render: true,
    github: true,
    aiven: true,
    google_drive: true,
    gmail: true,
    google_calendar: true,
    filesystem: true,
  },
  toolDebugLogs: false,

  webSearchEnabled: true,
  autoCiteSources: true,
  openLinksExternalBrowser: true,
  preloadUrlMetadata: true,

  enableGlobalShortcuts: true,

  completionSound: false,
  desktopTaskNotification: true,
  apiRenderAlerts: true,
  doNotDisturbSchedule: false,
  voiceLanguage: 'es-MX',
  voicePreset: 'Predeterminada del sistema',
  voiceSpeed: 1.0,
  pushToTalk: false,

  fallbackModelId: 'google/gemini-2.5-flash',
  monthlyBudgetUsd: 50,
  alertAt80Percent: true,
  showConversationCost: true,

  serverEnvPreset: 'production',
  customApiUrl: PRODUCTION_API_TARGET,
  networkTimeoutSec: 35,
  retryOn502503: true,
  proxyUrl: '',
  verifySsl: true,

  updateChannel: 'stable',
  checkUpdatesOnStart: true,
  launchWithWindows: false,
  minimizeToTray: false,
  hardwareAcceleration: true,
  idleLock: 'never',
  hideApiKeysOnScreen: true,
  maskSecretsInLogs: true,

  experienceMode: 'intermediate',
  hasCompletedOnboarding: false,
  zenMode: false,
  splitInspectorWidth: 460,
};

export function loadAppSettings(): AppSettings {
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_APP_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      ...DEFAULT_APP_SETTINGS,
      ...parsed,
      mcpEnabled: {
        ...DEFAULT_APP_SETTINGS.mcpEnabled,
        ...(parsed.mcpEnabled ?? {}),
      },
    };
  } catch {
    return DEFAULT_APP_SETTINGS;
  }
}

export function saveAppSettings(settings: AppSettings): void {
  try {
    window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage quota errors
  }
}

export function resolveEffectiveTheme(theme: ThemeMode): 'light' | 'dark' {
  if (theme === 'dark') return 'dark';
  if (theme === 'light') return 'light';
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches
      ? 'dark'
      : 'light';
  } catch {
    return 'light';
  }
}

export function applySettingsToDocument(settings: AppSettings): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const accent = ACCENT_PRESETS[settings.accentPreset] ?? ACCENT_PRESETS.emerald;
  const uiFont = UI_FONT_STACKS[settings.uiFont] ?? UI_FONT_STACKS.bahnschrift;
  const monoFont = MONO_FONT_STACKS[settings.monoFont] ?? MONO_FONT_STACKS.jetbrains;
  const effectiveTheme = resolveEffectiveTheme(settings.theme);

  root.dataset.theme = effectiveTheme;
  root.dataset.density = settings.density;
  root.dataset.syntaxTheme = settings.syntaxTheme;
  root.dataset.fontSmoothing = settings.fontSmoothing;
  root.dataset.reducedMotion = String(settings.reducedMotion);
  root.dataset.wordWrap = String(settings.wordWrap);
  root.dataset.ligatures = String(settings.fontLigatures);
  root.dataset.experienceMode = settings.experienceMode;
  root.dataset.zenMode = String(settings.zenMode);

  root.style.setProperty('--accent-primary', accent.primary);
  root.style.setProperty('--accent-primary-hover', accent.hover);
  root.style.setProperty('--accent-soft', accent.soft);
  root.style.setProperty('--accent-border', accent.border);
  root.style.setProperty('--accent-ring', accent.ring);
  root.style.setProperty('--qtz-font-sans', uiFont.stack);
  root.style.setProperty('--qtz-font-weight', String(uiFont.weight));
  root.style.setProperty('--qtz-font-var-weight', String(uiFont.varWeight));
  root.style.setProperty('--qtz-font-mono', monoFont.stack);
  root.style.setProperty('--qtz-chat-font-size', `${settings.fontSizePx}px`);
  root.style.setProperty('--qtz-chat-line-height', String(settings.lineHeight));
  root.style.setProperty('--qtz-tab-size', String(settings.tabSize));
}

export function useAppSettings() {
  const [settings, setSettings] = useState<AppSettings>(() => loadAppSettings());
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);

  useEffect(() => {
    applySettingsToDocument(settings);
  }, [settings]);

  const updateSetting = useCallback(
    <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => {
      setSettings((prev) => {
        const next: AppSettings = { ...prev, [key]: value };
        saveAppSettings(next);
        return next;
      });
      setLastSavedAt(Date.now());
    },
    [],
  );

  const patchSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => {
      const next: AppSettings = {
        ...prev,
        ...patch,
        mcpEnabled: patch.mcpEnabled
          ? { ...prev.mcpEnabled, ...patch.mcpEnabled }
          : prev.mcpEnabled,
      };
      saveAppSettings(next);
      return next;
    });
    setLastSavedAt(Date.now());
  }, []);

  const resetSettings = useCallback(() => {
    saveAppSettings(DEFAULT_APP_SETTINGS);
    setSettings(DEFAULT_APP_SETTINGS);
    setLastSavedAt(Date.now());
  }, []);

  const importSettingsJson = useCallback(
    (rawJson: string): { ok: true } | { ok: false; error: string } => {
      try {
        const parsed = JSON.parse(rawJson) as unknown;
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          return { ok: false, error: 'El archivo JSON no contiene un objeto válido.' };
        }
        const merged: AppSettings = {
          ...DEFAULT_APP_SETTINGS,
          ...(parsed as Partial<AppSettings>),
          mcpEnabled: {
            ...DEFAULT_APP_SETTINGS.mcpEnabled,
            ...((parsed as Partial<AppSettings>).mcpEnabled ?? {}),
          },
        };
        saveAppSettings(merged);
        setSettings(merged);
        setLastSavedAt(Date.now());
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error:
            err instanceof Error
              ? `JSON inválido: ${err.message}`
              : 'No se pudo leer el archivo JSON.',
        };
      }
    },
    [],
  );

  return {
    settings,
    lastSavedAt,
    updateSetting,
    patchSettings,
    resetSettings,
    importSettingsJson,
  };
}

/**
 * Clears non-sensitive local caches (synced model catalogs, execution history cache)
 * without touching auth tokens, OS Keychain, or API keys.
 */
export function clearLocalCacheSafe(): number {
  let removed = 0;
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (!k) continue;
      if (
        k.startsWith('qtz_synced_models_v1.') ||
        k === 'qtz_execs_v2' ||
        k === 'quetzalcoatl.executions'
      ) {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      window.localStorage.removeItem(k);
      removed += 1;
    }
  } catch {
    // ignore storage errors
  }
  return removed;
}
