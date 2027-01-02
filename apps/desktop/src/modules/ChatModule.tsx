import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
} from 'react';
import {
  AlertCircle,
  BookMarked,
  Check,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  Download,
  FileJson,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  Globe2,
  Image as ImageIcon,
  KeyRound,
  Loader2,
  Lock,
  MessageSquare,
  PanelRightClose,
  PanelRightOpen,
  Paperclip,
  Pencil,
  Plug,
  Plus,
  Presentation,
  RotateCcw,
  Search,
  Send,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AIProvider,
  CatalogModel,
  ChatMessageRecord,
  ChatThread,
  ContextChunkMatch,
  CustomProviderRecord,
  ExtractDocumentResponse,
  GenerateImageResponse,
  ImageProvider,
  IntegrationProvider,
  OfficeGenerateFormat,
  UserIntegrationSummary,
  WorkspaceModelsResponse,
  WorkspaceRole,
} from '@quetzalcoatl/contracts';
import { MarkdownMessage } from '../components/chat/MarkdownMessage.tsx';
import {
  CodeProcessInspector,
  formatDurationShort,
  ProcessStepCard,
  type InspectorDiffItem,
  type InspectorItem,
  type InspectorTab,
} from '../components/chat/CodeProcessInspector.tsx';
import {
  ActionApprovalCard,
  type ProposedAction,
} from '../components/chat/ActionApprovalCard.tsx';
import { PromptLibraryModal } from '../components/chat/PromptLibraryModal.tsx';
import { VisualDiffViewer } from '../components/chat/VisualDiffViewer.tsx';
import { BrandIcon, resolveBrandId } from '../components/brand/BrandIcon.tsx';
import {
  createCheckpointSync,
  parseUnifiedDiff,
} from '../lib/checkpoint-store.ts';
import {
  BUILTIN_SLASH_COMMANDS,
  buildAdaptiveSlashPrompt,
  usePromptLibrary,
} from '../lib/prompt-library.ts';
import { pushToast } from '../lib/toast-store.ts';
import {
  ApiHttpError,
  api,
  loadUserModelPref,
  saveUserModelPref,
  type ProviderInfo,
} from '../lib/api.ts';
import {
  ACCEPTED_OFFICE_EXTENSIONS,
  MAX_CLIENT_DOCUMENT_BYTES,
  fileToBase64,
  formatBytes,
  saveGeneratedBlob,
} from '../lib/documents.ts';
import { keychainGet } from '../lib/keychain.ts';
import type { ExecutionRun } from '../lib/executions.ts';
import type { AppSettings } from '../lib/settings-store.ts';

interface Props {
  workspaceId: string;
  userId: string;
  currentUserName: string;
  role: WorkspaceRole;
  token: string;
  contextVersionId: string;
  providers: ProviderInfo[];
  modelCatalog: WorkspaceModelsResponse | null;
  customProviders?: CustomProviderRecord[];
  externalSyncedModels?: Record<string, CatalogModel[]>;
  integrations?: UserIntegrationSummary[];
  sessionExecutions?: ExecutionRun[];
  appSettings?: AppSettings;
  onUpdateSetting?: <K extends keyof AppSettings>(
    key: K,
    value: AppSettings[K],
  ) => void;
  onSessionTelemetry?: (delta: {
    tokensIn: number;
    tokensOut: number;
    latencyMs: number;
  }) => void;
  onNavigateToByok: () => void;
  onNavigateToExtensions?: () => void;
  draftPrompt?: string | null;
  onDraftConsumed?: () => void;
  draftImagePrompt?: string | null;
  onDraftImageConsumed?: () => void;
}

interface ImageItem {
  id: string;
  prompt: string;
  image: GenerateImageResponse;
  createdAt: string;
}

function getInitials(name: string | null): string {
  if (!name) return 'US';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'US';
  if (parts.length === 1) return (parts[0] ?? 'U').slice(0, 2).toUpperCase();
  return `${parts[0]?.[0] ?? ''}${parts[parts.length - 1]?.[0] ?? ''}`.toUpperCase();
}

function formatMsgTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('es-MX', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function ChatModule({
  workspaceId,
  userId,
  currentUserName,
  role,
  token,
  contextVersionId,
  providers,
  modelCatalog,
  customProviders = [],
  externalSyncedModels = {},
  integrations = [],
  sessionExecutions = [],
  appSettings,
  onUpdateSetting,
  onSessionTelemetry,
  onNavigateToByok,
  onNavigateToExtensions,
  draftPrompt,
  onDraftConsumed,
  draftImagePrompt,
  onDraftImageConsumed,
}: Props) {
  const savedPref = loadUserModelPref(userId);
  const [provider, setProvider] = useState<AIProvider>(
    savedPref?.provider ?? 'openrouter',
  );
  const [modelId, setModelId] = useState(
    savedPref?.modelId ?? 'openai/gpt-4o-mini',
  );

  const [masterThread, setMasterThread] = useState<ChatThread | null>(null);
  const [personalThreads, setPersonalThreads] = useState<ChatThread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessageRecord[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingThreads, setLoadingThreads] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);

  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [imageMode, setImageMode] = useState(false);
  const [generatedImages, setGeneratedImages] = useState<ImageItem[]>([]);
  const [copiedImgId, setCopiedImgId] = useState<string | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [errorMeta, setErrorMeta] = useState<{
    statusCode?: number;
    errorCode?: string;
    provider?: string;
    modelId?: string;
    detail?: string;
    isExtensionError?: boolean;
  } | null>(null);
  const [missingByokProvider, setMissingByokProvider] =
    useState<AIProvider | null>(null);
  const [manualModelMode, setManualModelMode] = useState(false);

  const [citeOpen, setCiteOpen] = useState(false);
  const [citeQuery, setCiteQuery] = useState('');
  const [citeMatches, setCiteMatches] = useState<ContextChunkMatch[]>([]);
  const [citing, setCiting] = useState(false);

  const [attachedDocs, setAttachedDocs] = useState<ExtractDocumentResponse[]>(
    [],
  );
  const [attachedExtContexts, setAttachedExtContexts] = useState<
    Array<{ id: string; label: string; summary: string }>
  >([]);
  const [runningExt, setRunningExt] = useState<string | null>(null);
  const [extractingDoc, setExtractingDoc] = useState(false);
  const [exportingKey, setExportingKey] = useState<string | null>(null);
  const [docModalOpen, setDocModalOpen] = useState(false);
  const [docFormat, setDocFormat] = useState<OfficeGenerateFormat>('docx');
  const [docTitle, setDocTitle] = useState('Reporte Quetzalcóatl');
  const [docSubtitle, setDocSubtitle] = useState('');
  const [docMarkdown, setDocMarkdown] = useState('');
  const [docNotice, setDocNotice] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Expandable Code & Process Inspector (hidden by default so chat stays spacious)
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('viewer');
  const [activeInspectorItem, setActiveInspectorItem] =
    useState<InspectorItem | null>(null);
  const [recentCodeItems, setRecentCodeItems] = useState<InspectorItem[]>([]);
  const [chatProcesses, setChatProcesses] = useState<InspectorItem[]>([]);

  // v0.3.0 Obsidiana Pro states
  const experienceMode = appSettings?.experienceMode ?? 'intermediate';
  const isBeginner = experienceMode === 'beginner';
  const isExpert = experienceMode === 'expert';
  const {
    prompts: customPrompts,
    addPrompt: addCustomPrompt,
    updatePrompt: updateCustomPrompt,
    deletePrompt: deleteCustomPrompt,
  } = usePromptLibrary();
  const [promptLibOpen, setPromptLibOpen] = useState(false);
  const [slashIndex, setSlashIndex] = useState(0);
  const [slashDismissed, setSlashDismissed] = useState(false);
  const [chatSearchOpen, setChatSearchOpen] = useState(false);
  const [chatSearchQuery, setChatSearchQuery] = useState('');
  const [chatSearchCursor, setChatSearchCursor] = useState(0);
  const [expandedJsonMsgIds, setExpandedJsonMsgIds] = useState<Record<string, boolean>>({});
  const [msgLatencyMap, setMsgLatencyMap] = useState<Record<string, number>>({});
  const [expertControlsOpen, setExpertControlsOpen] = useState(false);
  const [pendingActions, setPendingActions] = useState<ProposedAction[]>([]);
  const [dismissedDiffIds, setDismissedDiffIds] = useState<Record<string, boolean>>({});
  const chatSearchInputRef = useRef<HTMLInputElement | null>(null);
  const msgRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const openInspectorItem = useCallback((item: InspectorItem) => {
    setActiveInspectorItem(item);
    if (item.kind === 'code') {
      setRecentCodeItems((prev) =>
        [item, ...prev.filter((x) => x.id !== item.id)].slice(0, 12),
      );
    }
    setInspectorTab('viewer');
    setInspectorOpen(true);
  }, []);

  const recordProcessStart = useCallback(
    (title: string, language: string, commandPreview: string, subtitle?: string) => {
      const id = `proc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const timestamp = new Date().toLocaleTimeString('es-MX', {
        hour12: false,
        hour: '2-digit',
        minute: '2-digit',
      });
      const entry: InspectorItem = {
        id,
        kind: 'process',
        title,
        language,
        code: commandPreview,
        status: 'running',
        subtitle,
        timestamp,
      };
      setChatProcesses((prev) => [entry, ...prev].slice(0, 20));
      return id;
    },
    [],
  );

  useEffect(() => {
    const onToggle = () => {
      setInspectorOpen((prev) => {
        const next = !prev;
        if (next) setInspectorTab(activeInspectorItem ? 'viewer' : 'processes');
        return next;
      });
    };
    window.addEventListener('qtz:toggle-chat-inspector', onToggle);
    return () => window.removeEventListener('qtz:toggle-chat-inspector', onToggle);
  }, [activeInspectorItem]);

  const chatDiffItems = useMemo<InspectorDiffItem[]>(() => {
    const diffs: InspectorDiffItem[] = [];
    for (const msg of messages) {
      if (msg.role === 'user') continue;
      const re = /```diff\r?\n([\s\S]*?)```/gi;
      let match: RegExpExecArray | null;
      let idx = 0;
      while ((match = re.exec(msg.content)) !== null) {
        const parsed = parseUnifiedDiff(match[1] ?? '');
        if (parsed.entries.length > 0) {
          diffs.push({
            id: `${msg.id}-diff-${idx}`,
            title: parsed.filePath || `Cambio propuesto #${idx + 1}`,
            path: parsed.filePath || 'archivo-propuesto',
            before: parsed.before,
            after: parsed.after,
          });
          idx += 1;
        }
      }
    }
    for (const act of pendingActions) {
      if (typeof act.beforeContent === 'string' && typeof act.afterContent === 'string') {
        diffs.push({
          id: `act-${act.id}`,
          title: act.title,
          path: act.targetPath,
          before: act.beforeContent,
          after: act.afterContent,
        });
      }
    }
    return diffs;
  }, [messages, pendingActions]);

  const chatSearchMatches = useMemo(() => {
    const q = chatSearchQuery.trim().toLowerCase();
    if (!q) return [];
    return messages
      .filter((m) => m.content.toLowerCase().includes(q))
      .map((m) => m.id);
  }, [messages, chatSearchQuery]);

  useEffect(() => {
    if (chatSearchMatches.length === 0) return;
    const id = chatSearchMatches[chatSearchCursor % chatSearchMatches.length];
    if (id) {
      msgRefs.current[id]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [chatSearchCursor, chatSearchMatches]);

  const slashQuery = useMemo(() => {
    if (slashDismissed) return null;
    if (!input.startsWith('/')) return null;
    const firstSpace = input.indexOf(' ');
    if (firstSpace !== -1) return null;
    return input.slice(1).toLowerCase();
  }, [input, slashDismissed]);

  const slashMenuItems = useMemo(() => {
    if (slashQuery === null) return [];
    const builtIns = BUILTIN_SLASH_COMMANDS.map((cmd) => ({
      id: `builtin-${cmd.id}`,
      kind: 'builtin' as const,
      command: cmd.command,
      label: cmd.label,
      description: cmd.description,
      rawId: cmd.id,
      insertText: `${cmd.command} `,
    }));
    const customs = customPrompts.map((p) => ({
      id: `custom-${p.id}`,
      kind: 'custom' as const,
      command: p.shortcut ? `/${p.shortcut}` : '/prompt',
      label: p.title,
      description: p.content.slice(0, 72),
      rawId: p.id,
      insertText: p.content,
    }));
    const all = [...builtIns, ...customs];
    if (!slashQuery) return all;
    return all.filter(
      (i) =>
        i.command.toLowerCase().includes(slashQuery) ||
        i.label.toLowerCase().includes(slashQuery) ||
        i.description.toLowerCase().includes(slashQuery),
    );
  }, [slashQuery, customPrompts]);

  const chatWidthClass =
    appSettings?.chatMaxWidth === 'full'
      ? 'max-w-none'
      : appSettings?.chatMaxWidth === 'standard'
        ? 'max-w-3xl'
        : 'max-w-5xl';

  const recordProcessFinish = useCallback(
    (
      id: string,
      status: 'success' | 'error',
      output: string,
      elapsedMs: number,
      subtitle?: string,
    ) => {
      const durationLabel = formatDurationShort(elapsedMs);
      setChatProcesses((prev) =>
        prev.map((proc) =>
          proc.id === id
            ? {
                ...proc,
                status,
                code: output,
                durationLabel,
                ...(subtitle ? { subtitle } : {}),
              }
            : proc,
        ),
      );
      setActiveInspectorItem((prev) =>
        prev && prev.id === id
          ? {
              ...prev,
              status,
              code: output,
              durationLabel,
              ...(subtitle ? { subtitle } : {}),
            }
          : prev,
      );
      if (status === 'error' && appSettings?.autoOpenInspectorOnError) {
        setActiveInspectorItem({
          id,
          kind: 'process',
          title: 'Error de proceso',
          language: 'plaintext',
          code: output,
          status: 'error',
          durationLabel,
          subtitle,
        });
        setInspectorTab('viewer');
        setInspectorOpen(true);
      }
    },
    [appSettings?.autoOpenInspectorOnError],
  );

  const allInspectorProcesses = useMemo<InspectorItem[]>(() => {
    const mappedRuns: InspectorItem[] = sessionExecutions.slice(0, 20).map((run) => {
      const outputText = [
        run.commandOrTarget ? `$ ${run.commandOrTarget}` : '',
        run.logs.length > 0
          ? run.logs.map((l) => l.text).join('\n')
          : run.summary || '(sin salida registrada)',
      ]
        .filter(Boolean)
        .join('\n\n');
      return {
        id: `exec-${run.id}`,
        kind: 'process',
        title: run.title,
        language: run.kind === 'terminal' ? 'powershell' : 'plaintext',
        code: outputText,
        status:
          run.status === 'running'
            ? 'running'
            : run.status === 'error'
              ? 'error'
              : 'success',
        durationLabel:
          run.durationMs > 0 ? formatDurationShort(run.durationMs) : undefined,
        subtitle: run.kind,
        timestamp: run.startedAt
          ? new Date(run.startedAt).toLocaleTimeString('es-MX', {
              hour12: false,
              hour: '2-digit',
              minute: '2-digit',
            })
          : undefined,
      };
    });
    return [...chatProcesses, ...mappedRuns].slice(0, 30);
  }, [chatProcesses, sessionExecutions]);

  const runningProcessCount = useMemo(
    () => allInspectorProcesses.filter((p) => p.status === 'running').length,
    [allInspectorProcesses],
  );

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const isAdmin = role === 'owner' || role === 'admin';

  const activeThread = useMemo(() => {
    if (masterThread && masterThread.id === activeThreadId) return masterThread;
    return personalThreads.find((t) => t.id === activeThreadId) ?? masterThread;
  }, [masterThread, personalThreads, activeThreadId]);

  const handleExportConversation = useCallback(
    (format: 'md' | 'json') => {
      if (messages.length === 0) {
        pushToast({
          title: 'Conversación vacía',
          description: 'Envía al menos un mensaje antes de exportar.',
          tone: 'gold',
        });
        return;
      }
      const title = (activeThread?.title || 'chat-quetzalcoatl')
        .toLowerCase()
        .replace(/[^a-z0-9-_]+/gi, '-')
        .slice(0, 48);
      const stamp = new Date().toISOString().slice(0, 10);
      const fileName = `${title}-${stamp}.${format}`;
      const body =
        format === 'json'
          ? JSON.stringify(
              {
                exportedAt: new Date().toISOString(),
                appVersion: '0.3.0',
                thread: activeThread,
                experienceMode,
                messages,
              },
              null,
              2,
            )
          : [
              `# ${activeThread?.title || 'Conversación Quetzalcóatl'}`,
              `> Exportado: ${new Date().toLocaleString('es-MX')} · Contexto: ${contextVersionId} · Modo: ${experienceMode}`,
              '',
              ...messages.map((m) => {
                const who = m.role === 'user' ? m.authorName || 'Usuario' : m.model || 'IA';
                return `## ${who} (${formatMsgTime(m.createdAt)})\n\n${m.content}\n`;
              }),
            ].join('\n');

      const blob = new Blob([body], {
        type: format === 'json' ? 'application/json;charset=utf-8' : 'text/markdown;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      pushToast({
        title: `Chat exportado (.${format})`,
        description: fileName,
        tone: 'jade',
      });
    },
    [messages, activeThread, experienceMode, contextVersionId],
  );

  useEffect(() => {
    const onExportMd = () => handleExportConversation('md');
    const onExportJson = () => handleExportConversation('json');
    const onOpenSearch = () => {
      setChatSearchOpen(true);
      window.setTimeout(() => chatSearchInputRef.current?.focus(), 20);
    };
    const onNewChat = () => {
      void handleCreatePersonalChat();
    };
    window.addEventListener('qtz:chat-export-md', onExportMd);
    window.addEventListener('qtz:chat-export-json', onExportJson);
    window.addEventListener('qtz:chat-search', onOpenSearch);
    window.addEventListener('qtz:chat-new', onNewChat);
    return () => {
      window.removeEventListener('qtz:chat-export-md', onExportMd);
      window.removeEventListener('qtz:chat-export-json', onExportJson);
      window.removeEventListener('qtz:chat-search', onOpenSearch);
      window.removeEventListener('qtz:chat-new', onNewChat);
    };
  });

  const [syncedModelsByProvider, setSyncedModelsByProvider] = useState<
    Record<string, CatalogModel[]>
  >({});
  const [syncingModels, setSyncingModels] = useState(false);

  const customProviderById = useMemo(
    () => new Map(customProviders.map((cp) => [cp.providerId, cp])),
    [customProviders],
  );

  const combinedProviders = useMemo(() => {
    const builtin = providers.map((p) => ({
      id: p.id as AIProvider,
      displayName: p.displayName,
      defaultModels: p.defaultModels,
      isCustom: false,
      requiresApiKey: p.id !== 'ollama' && p.id !== 'lmstudio',
    }));
    const custom = customProviders.map((cp) => ({
      id: cp.providerId as AIProvider,
      displayName: cp.name,
      defaultModels: [
        { id: cp.defaultModel, label: cp.defaultModel, provider: cp.providerId },
        ...cp.cachedModels
          .filter((m) => m.id !== cp.defaultModel)
          .map((m) => ({ id: m.id, label: m.label, provider: cp.providerId })),
      ],
      isCustom: true,
      requiresApiKey: cp.requiresApiKey,
    }));
    return [...builtin, ...custom];
  }, [providers, customProviders]);

  const isDeletedCustomProvider = useCallback(
    (provId?: string | null) =>
      Boolean(
        provId &&
          provId.startsWith('custom:') &&
          !customProviderById.has(provId),
      ),
    [customProviderById],
  );

  const providerAvailability = useMemo(() => {
    const map = new Map<AIProvider, { configured: boolean; source: string }>();
    for (const p of modelCatalog?.providers ?? []) {
      map.set(p.provider, {
        configured: p.activeSource !== 'none' || p.requiresApiKey === false,
        source: p.activeSource,
      });
    }
    return map;
  }, [modelCatalog]);

  const selectableModels = useMemo(() => {
    const synced = syncedModelsByProvider[provider] ?? [];
    const extSynced = externalSyncedModels[provider] ?? [];
    const fromCatalog = (modelCatalog?.availableModels ?? []).filter(
      (m) => m.provider === provider,
    );
    const fromList =
      combinedProviders.find((p) => p.id === provider)?.defaultModels ?? [];
    const merged: Array<{ id: string; label: string }> = [];
    const seen = new Set<string>();
    for (const m of [...synced, ...extSynced, ...fromCatalog, ...fromList]) {
      if (!m?.id || seen.has(m.id)) continue;
      seen.add(m.id);
      merged.push({ id: m.id, label: m.label || m.id });
    }
    return merged.length > 0 ? merged : [{ id: modelId, label: modelId }];
  }, [
    syncedModelsByProvider,
    externalSyncedModels,
    modelCatalog,
    combinedProviders,
    provider,
    modelId,
  ]);

  const activeProviderConfigured =
    !isDeletedCustomProvider(provider) &&
    (providerAvailability.get(provider)?.configured ?? false);

  async function handleSyncActiveProviderModels() {
    if (syncingModels || isDeletedCustomProvider(provider)) return;
    setSyncingModels(true);
    setError(null);
    try {
      const localSecret = await keychainGet(`byok:${provider}`);
      const res = await api.syncProviderModels(
        workspaceId,
        token,
        { provider },
        localSecret,
      );
      setSyncedModelsByProvider((prev) => ({
        ...prev,
        [provider]: res.models,
      }));
      setDocNotice(`${res.count} modelo(s) sincronizados (${res.latencyMs} ms).`);
      window.setTimeout(() => setDocNotice(null), 2600);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'No se pudieron sincronizar los modelos.',
      );
    } finally {
      setSyncingModels(false);
    }
  }

  const updateModelSelection = useCallback(
    (nextProvider: AIProvider, nextModelId: string) => {
      setProvider(nextProvider);
      setModelId(nextModelId);
      setMissingByokProvider(null);
      saveUserModelPref(userId, { provider: nextProvider, modelId: nextModelId });
      if (activeThread) {
        void api
          .updateChat(activeThread.id, token, {
            provider: nextProvider,
            model: nextModelId,
          })
          .then(({ thread }) => {
            if (thread.scope === 'master') setMasterThread(thread);
            else {
              setPersonalThreads((prev) =>
                prev.map((t) => (t.id === thread.id ? thread : t)),
              );
            }
          })
          .catch(() => {});
      }
    },
    [userId, activeThread, token],
  );

  const loadThreads = useCallback(async () => {
    if (!workspaceId || !token) return;
    setLoadingThreads(true);
    setError(null);
    try {
      const res = await api.listChats(workspaceId, token);
      setMasterThread(res.master);
      setPersonalThreads(res.personal);
      setActiveThreadId((prev) => {
        if (
          prev &&
          (prev === res.master.id || res.personal.some((t) => t.id === prev))
        ) {
          return prev;
        }
        return res.master.id;
      });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'No se pudieron cargar los chats del workspace.',
      );
    } finally {
      setLoadingThreads(false);
    }
  }, [workspaceId, token]);

  useEffect(() => {
    void loadThreads();
  }, [loadThreads]);

  const loadMessages = useCallback(
    async (threadId: string) => {
      setLoadingMessages(true);
      setError(null);
      setErrorMeta(null);
      setMissingByokProvider(null);
      try {
        const res = await api.listChatMessages(threadId, token, { limit: 40 });
        setMessages(res.messages);
        setHasMore(res.hasMore);
        setNextCursor(res.nextCursor);
        const threadProv = res.thread.provider;
        const threadConfigured =
          !isDeletedCustomProvider(threadProv) &&
          (providerAvailability.get(threadProv)?.configured ?? false);

        if (threadProv && (threadConfigured || !modelCatalog)) {
          setProvider(threadProv);
          setModelId(res.thread.model);
        } else if (modelCatalog) {
          // Auto-select an active configured provider so Chat Maestro never gets stuck on unconfigured default openrouter
          const pref = loadUserModelPref(userId);
          const prefOk =
            pref && providerAvailability.get(pref.provider)?.configured;
          if (pref && prefOk) {
            setProvider(pref.provider);
            setModelId(pref.modelId);
          } else {
            const firstConfigured = modelCatalog.providers.find(
              (p) => p.activeSource !== 'none' || p.requiresApiKey === false,
            );
            if (firstConfigured) {
              const firstModel =
                externalSyncedModels[firstConfigured.provider]?.[0]?.id ??
                firstConfigured.defaultModel ??
                firstConfigured.models[0]?.id ??
                res.thread.model;
              setProvider(firstConfigured.provider);
              setModelId(firstModel);
            } else if (threadProv) {
              setProvider(threadProv);
              setModelId(res.thread.model);
            }
          }
        }
      } catch (err) {
        setMessages([]);
        setHasMore(false);
        setNextCursor(null);
        setError(
          err instanceof Error
            ? err.message
            : 'No se pudo cargar el historial del chat.',
        );
      } finally {
        setLoadingMessages(false);
      }
    },
    [token, providerAvailability, modelCatalog, isDeletedCustomProvider, userId, externalSyncedModels],
  );

  useEffect(() => {
    if (!activeThreadId) return;
    void loadMessages(activeThreadId);
  }, [activeThreadId, loadMessages]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, sending, generatedImages.length]);

  useEffect(() => {
    if (draftPrompt && draftPrompt.trim().length > 0) {
      setInput(draftPrompt);
      setImageMode(false);
      onDraftConsumed?.();
    }
  }, [draftPrompt, onDraftConsumed]);

  useEffect(() => {
    if (draftImagePrompt && draftImagePrompt.trim().length > 0) {
      setInput(draftImagePrompt);
      setImageMode(true);
      onDraftImageConsumed?.();
    }
  }, [draftImagePrompt, onDraftImageConsumed]);

  async function handleLoadOlder() {
    if (!activeThreadId || !nextCursor || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const res = await api.listChatMessages(activeThreadId, token, {
        limit: 40,
        before: nextCursor,
      });
      setMessages((prev) => [...res.messages, ...prev]);
      setHasMore(res.hasMore);
      setNextCursor(res.nextCursor);
    } catch {
      // keep current messages visible
    } finally {
      setLoadingOlder(false);
    }
  }

  async function handleCreatePersonalChat() {
    setError(null);
    try {
      const { thread } = await api.createChat(token, {
        workspaceId,
        scope: 'personal',
        title: 'Nuevo chat',
        provider,
        model: modelId,
      });
      setPersonalThreads((prev) => [thread, ...prev]);
      setActiveThreadId(thread.id);
      setMessages([]);
      setHasMore(false);
      setNextCursor(null);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'No se pudo crear el chat privado.',
      );
    }
  }

  async function handleRenameSubmit(thread: ChatThread) {
    const cleaned = renameDraft.trim();
    setRenamingId(null);
    if (!cleaned || cleaned === thread.title) return;
    try {
      const { thread: updated } = await api.updateChat(thread.id, token, {
        title: cleaned,
      });
      if (updated.scope === 'master') setMasterThread(updated);
      else {
        setPersonalThreads((prev) =>
          prev.map((t) => (t.id === updated.id ? updated : t)),
        );
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'No se pudo renombrar el chat.',
      );
    }
  }

  async function handleDeleteThread(thread: ChatThread) {
    if (thread.scope !== 'personal') return;
    setError(null);
    try {
      await api.deleteChat(thread.id, token);
      setPersonalThreads((prev) => prev.filter((t) => t.id !== thread.id));
      if (activeThreadId === thread.id) {
        setActiveThreadId(masterThread?.id ?? null);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'No se pudo eliminar el chat.',
      );
    }
  }

  async function handleResetMaster() {
    if (!masterThread || !isAdmin) return;
    setError(null);
    try {
      const { thread } = await api.createChat(token, {
        workspaceId,
        scope: 'master',
        resetMaster: true,
        provider,
        model: modelId,
      });
      setMasterThread(thread);
      if (activeThreadId === thread.id) {
        setMessages([]);
        setHasMore(false);
        setNextCursor(null);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'No se pudo reiniciar el Chat Maestro.',
      );
    }
  }

  async function handleSearchCitations() {
    if (citeQuery.trim().length < 2) return;
    setCiting(true);
    try {
      const res = await api.searchContext(workspaceId, token, {
        query: citeQuery.trim(),
        topK: 3,
      });
      setCiteMatches(res.matches);
    } catch {
      setCiteMatches([]);
    } finally {
      setCiting(false);
    }
  }

  function insertCitation(match: ContextChunkMatch) {
    const snippet = match.content.replace(/\s+/g, ' ').slice(0, 140);
    const citation = `@${match.sourcePath} ("${snippet}")`;
    setInput((prev) => (prev.trim() ? `${prev.trim()}\n${citation}` : citation));
    setCiteMatches([]);
    setCiteQuery('');
    setCiteOpen(false);
  }

  async function handleGenerateImage(promptText: string) {
    setError(null);
    setErrorMeta(null);
    setMissingByokProvider(null);
    setSending(true);
    setInput('');
    try {
      const preferredImgProvider: ImageProvider =
        provider === 'openrouter' || provider === 'openai' || provider === 'gemini'
          ? provider
          : 'openai';
      const localKey = await keychainGet(`byok:${preferredImgProvider}`);
      const { image } = await api.generateImage(
        workspaceId,
        token,
        {
          prompt: promptText,
          provider: preferredImgProvider,
          size: '1024x1024',
        },
        localKey,
      );
      setGeneratedImages((prev) => [
        ...prev,
        {
          id: `img-${Date.now()}`,
          prompt: promptText,
          image,
          createdAt: new Date().toISOString(),
        },
      ]);
    } catch (err) {
      if (err instanceof ApiHttpError && err.status === 422) {
        setMissingByokProvider((err.provider as AIProvider) ?? provider);
      }
      setError(
        err instanceof Error ? err.message : 'No se pudo generar la imagen.',
      );
    } finally {
      setSending(false);
    }
  }

  async function handleFileSelected(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > MAX_CLIENT_DOCUMENT_BYTES) {
      setError('El archivo supera el límite de 10 MB.');
      return;
    }

    setError(null);
    setExtractingDoc(true);
    const procStarted = performance.now();
    const procId = recordProcessStart(
      `Extrayendo ${file.name}`,
      'plaintext',
      `Archivo: ${file.name}\nTamaño: ${formatBytes(file.size)}\nTipo: ${file.type || 'auto'}`,
      'Adjunto de documento',
    );
    try {
      const contentBase64 = await fileToBase64(file);
      const extracted = await api.extractDocument(token, {
        workspaceId,
        fileName: file.name,
        mimeType: file.type || undefined,
        contentBase64,
      });
      setAttachedDocs((prev) => [...prev, extracted]);
      setDocNotice(`Adjuntado: ${extracted.fileName} (${extracted.format.toUpperCase()})`);
      window.setTimeout(() => setDocNotice(null), 2600);
      recordProcessFinish(
        procId,
        'success',
        `# ${extracted.fileName} (${extracted.format.toUpperCase()})\nTamaño: ${formatBytes(extracted.sizeBytes)}\n\n${extracted.text.slice(0, 12000)}`,
        performance.now() - procStarted,
        `Documento ${extracted.format.toUpperCase()}`,
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'No se pudo extraer contenido del documento.';
      setError(msg);
      recordProcessFinish(
        procId,
        'error',
        `Error al extraer ${file.name}:\n${msg}`,
        performance.now() - procStarted,
        'Error de extracción',
      );
    } finally {
      setExtractingDoc(false);
    }
  }

  async function handleExportDocument(
    format: OfficeGenerateFormat,
    title: string,
    markdown: string,
    keyId: string,
    subtitle?: string,
  ) {
    setError(null);
    setExportingKey(keyId);
    const procStarted = performance.now();
    const procId = recordProcessStart(
      `Exportar ${format.toUpperCase()} · ${title.trim() || 'Documento'}`,
      'markdown',
      `Formato: .${format}\nTítulo: ${title}\n\n${markdown.slice(0, 4000)}`,
      `Generación .${format}`,
    );
    try {
      const result = await api.generateDocument(token, {
        workspaceId,
        format,
        title: title.trim() || 'Documento Quetzalcóatl',
        subtitle: subtitle?.trim() || undefined,
        markdown,
      });
      saveGeneratedBlob(result.blob, result.fileName);
      setDocNotice(`Descargado: ${result.fileName}`);
      window.setTimeout(() => setDocNotice(null), 3000);
      recordProcessFinish(
        procId,
        'success',
        `Archivo generado y descargado:\n${result.fileName}\nFormato: .${format}\nTamaño: ${formatBytes(result.blob.size)}`,
        performance.now() - procStarted,
        result.fileName,
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : `No se pudo generar el archivo .${format}.`;
      setError(msg);
      recordProcessFinish(
        procId,
        'error',
        `Error generando .${format}:\n${msg}`,
        performance.now() - procStarted,
        'Error de exportación',
      );
    } finally {
      setExportingKey(null);
    }
  }

  function openCreateDocModal() {
    const lastAssistant = [...messages]
      .reverse()
      .find((m) => m.role === 'assistant');
    setDocTitle(
      activeThread?.title && activeThread.title !== 'Nuevo chat'
        ? activeThread.title
        : 'Reporte Quetzalcóatl',
    );
    setDocSubtitle(`Generado desde ${activeThread?.scope === 'master' ? 'Chat Maestro' : 'Multi-AI Chat'}`);
    setDocMarkdown(lastAssistant?.content ?? '');
    setDocModalOpen(true);
  }

  const connectedProviders = useMemo(
    () =>
      new Set(
        integrations
          .filter((i) => i.status === 'connected')
          .map((i) => i.provider),
      ),
    [integrations],
  );

  const extensionChips = useMemo(
    () =>
      (
        [
          {
            id: 'gmail',
            label: 'Gmail',
            provider: 'google_workspace' as IntegrationProvider,
            action: 'gmail_list',
            cmd: '/gmail',
          },
          {
            id: 'drive',
            label: 'Drive',
            provider: 'google_workspace' as IntegrationProvider,
            action: 'drive_list',
            cmd: '/drive',
          },
          {
            id: 'calendar',
            label: 'Calendar',
            provider: 'google_workspace' as IntegrationProvider,
            action: 'calendar_list',
            cmd: '/calendar',
          },
          {
            id: 'github',
            label: 'GitHub',
            provider: 'github' as IntegrationProvider,
            action: 'list_repos',
            cmd: '/github',
          },
          {
            id: 'notion',
            label: 'Notion',
            provider: 'notion' as IntegrationProvider,
            action: 'search',
            cmd: '/notion',
          },
          {
            id: 'slack',
            label: 'Slack',
            provider: 'slack' as IntegrationProvider,
            action: 'list_channels',
            cmd: '/slack',
          },
        ] as const
      ).filter((chip) => connectedProviders.has(chip.provider)),
    [connectedProviders],
  );

  async function runExtensionFetch(
    chip: {
      id: string;
      label: string;
      provider: IntegrationProvider;
      action: string;
    },
    arg = '',
  ): Promise<boolean> {
    setError(null);
    setRunningExt(chip.id);
    const procStarted = performance.now();
    const procId = recordProcessStart(
      `Extensión /${chip.id}${arg ? ` ${arg}` : ''}`,
      'bash',
      `/${chip.id}${arg ? ` ${arg}` : ''}\nAcción: ${chip.action}`,
      chip.label,
    );
    try {
      const params: Record<string, unknown> = {};
      if (chip.id === 'gmail' && arg) params.query = arg;
      if (chip.id === 'drive' && arg) params.query = arg;
      if (chip.id === 'notion' && arg) params.query = arg;
      let action = chip.action;
      if (chip.id === 'github' && arg.includes('/')) {
        action = 'list_issues';
        params.repo = arg;
      }
      const res = await api.executeIntegrationAction(chip.provider, token, {
        workspaceId,
        action,
        params,
      });
      setAttachedExtContexts((prev) => [
        ...prev,
        {
          id: `${chip.id}-${Date.now()}`,
          label: `${chip.label}${arg ? ` (${arg})` : ''}`,
          summary: res.summary,
        },
      ]);
      setDocNotice(`Datos reales cargados desde ${chip.label}`);
      window.setTimeout(() => setDocNotice(null), 2600);
      recordProcessFinish(
        procId,
        'success',
        `$ /${chip.id}${arg ? ` ${arg}` : ''} (${action})\n\n${res.summary}`,
        performance.now() - procStarted,
        `${chip.label} · ${action}`,
      );
      return true;
    } catch (err) {
      const isExtIssue =
        err instanceof ApiHttpError &&
        (err.code === 'INTEGRATION_NOT_CONNECTED' ||
          err.code === 'INTEGRATION_EXPIRED' ||
          err.status === 401 ||
          err.status === 404);
      setErrorMeta(
        err instanceof ApiHttpError
          ? {
              statusCode: err.statusCode,
              errorCode: err.code,
              provider: chip.label,
              isExtensionError: isExtIssue,
            }
          : { provider: chip.label, isExtensionError: true },
      );
      const msg =
        err instanceof Error
          ? err.message
          : `No se pudo consultar ${chip.label}.`;
      setError(msg);
      recordProcessFinish(
        procId,
        'error',
        `$ /${chip.id}${arg ? ` ${arg}` : ''}\n\nError: ${msg}`,
        performance.now() - procStarted,
        `${chip.label} · error`,
      );
      return false;
    } finally {
      setRunningExt(null);
    }
  }

  async function handleSend() {
    const trimmed = input.trim();
    if (
      (!trimmed &&
        attachedDocs.length === 0 &&
        attachedExtContexts.length === 0) ||
      sending ||
      !activeThread
    ) {
      return;
    }

    if (trimmed.startsWith('/imagen ')) {
      await handleGenerateImage(trimmed.slice('/imagen '.length).trim());
      return;
    }
    if (imageMode) {
      await handleGenerateImage(trimmed);
      return;
    }

    // v0.3.0 Adaptive Built-in Slash Commands (/explicar, /corregir, /optimizar, /auditar, /resumir)
    const builtInMatch = /^\/(explicar|corregir|optimizar|auditar|resumir)(?:\s+([\s\S]*))?$/i.exec(
      trimmed,
    );
    const adaptiveText = builtInMatch
      ? buildAdaptiveSlashPrompt(
          (builtInMatch[1] ?? '').toLowerCase(),
          experienceMode,
          builtInMatch[2] ?? '',
        )
      : trimmed;

    // Slash commands for connected extensions (HITL check if autonomy === 'ask')
    const slashMatch = /^\/(gmail|drive|calendar|github|notion|slack)(?:\s+(.*))?$/i.exec(
      trimmed,
    );
    if (slashMatch) {
      const cmdId = (slashMatch[1] ?? '').toLowerCase();
      const arg = (slashMatch[2] ?? '').trim();
      const targetChip = extensionChips.find((c) => c.id === cmdId);
      if (!targetChip) {
        setErrorMeta({
          provider: cmdId,
          errorCode: 'INTEGRATION_NOT_CONNECTED',
          isExtensionError: true,
        });
        setError(
          `La extensión /${cmdId} aún no está conectada. Conéctala en Extensiones.`,
        );
        return;
      }
      setInput('');
      if (appSettings?.localAutonomy === 'ask') {
        const action: ProposedAction = {
          id: `ext-${Date.now()}`,
          title: `Ejecutar extensión /${cmdId}`,
          description: `Consultará datos reales externos usando tu integración OAuth de ${targetChip.label}.`,
          targetPath: `extension://${cmdId}`,
          impact: 'medium',
          actionKind: 'extension',
          params: { extension: cmdId, query: arg || '(predeterminado)' },
          status: 'pending',
        };
        setPendingActions((prev) => [action, ...prev]);
        pushToast({
          title: 'Aprobación requerida',
          description: `Confirma la ejecución de /${cmdId}.`,
          tone: 'gold',
        });
        return;
      }
      await runExtensionFetch(targetChip, arg);
      return;
    }

    const docsBlock =
      attachedDocs.length > 0
        ? attachedDocs
            .map(
              (doc) =>
                `\n\n--- DOCUMENTO ADJUNTO: ${doc.fileName} (${doc.format.toUpperCase()}) ---\n${doc.text}\n--- FIN ${doc.fileName} ---`,
            )
            .join('')
        : '';
    const extBlock =
      attachedExtContexts.length > 0
        ? attachedExtContexts
            .map(
              (ext) =>
                `\n\n--- EXTENSIÓN: ${ext.label} ---\n${ext.summary}\n--- FIN ${ext.label} ---`,
            )
            .join('')
        : '';
    const composedContent = `${adaptiveText || 'Analiza los datos adjuntos y resume los hallazgos clave.'}${docsBlock}${extBlock}`;

    const previousDocs = attachedDocs;
    const previousExts = attachedExtContexts;
    setError(null);
    setErrorMeta(null);
    setMissingByokProvider(null);
    setSending(true);
    setInput('');
    setAttachedDocs([]);
    setAttachedExtContexts([]);

    const procStarted = performance.now();
    const procId = recordProcessStart(
      `${provider} · ${modelId}`,
      'markdown',
      `Proveedor: ${provider}\nModelo: ${modelId}\nContexto maestro: ${activeThread.scope === 'master' ? 'sí' : 'no'}\nAdjuntos: ${previousDocs.length} doc(s), ${previousExts.length} extensión(es)\n\nPrompt:\n${trimmed.slice(0, 1200)}`,
      activeThread.scope === 'master' ? 'Chat Maestro' : 'Chat Privado',
    );

    try {
      const localKey = await keychainGet(`byok:${provider}`);
      const res = await api.sendChatMessage(
        activeThread.id,
        token,
        {
          content: composedContent,
          provider,
          model: modelId,
          includeContext: activeThread.scope === 'master',
        },
        localKey,
      );

      setMessages((prev) => [...prev, res.userMessage, res.assistantMessage]);
      if (res.thread.scope === 'master') {
        setMasterThread(res.thread);
      } else {
        setPersonalThreads((prev) =>
          [res.thread, ...prev.filter((t) => t.id !== res.thread.id)],
        );
      }
      const elapsedMs = Math.round(performance.now() - procStarted);
      const totalTok =
        (res.assistantMessage.tokensIn ?? 0) +
        (res.assistantMessage.tokensOut ?? 0);
      setMsgLatencyMap((prev) => ({ ...prev, [res.assistantMessage.id]: elapsedMs }));
      onSessionTelemetry?.({
        tokensIn: res.assistantMessage.tokensIn ?? 0,
        tokensOut: res.assistantMessage.tokensOut ?? 0,
        latencyMs: elapsedMs,
      });
      recordProcessFinish(
        procId,
        'success',
        `Proveedor: ${provider}\nModelo: ${modelId}\nTokens: ${res.assistantMessage.tokensIn} in / ${res.assistantMessage.tokensOut} out (${totalTok} total)\n\n--- Respuesta ---\n${res.assistantMessage.content.slice(0, 8000)}`,
        elapsedMs,
        `${totalTok} tokens`,
      );
    } catch (err) {
      setInput(trimmed);
      setAttachedDocs(previousDocs);
      setAttachedExtContexts(previousExts);
      if (
        err instanceof ApiHttpError &&
        (err.code === 'MISSING_BYOK_KEY' || err.status === 422)
      ) {
        setMissingByokProvider((err.provider as AIProvider) ?? provider);
      }
      setErrorMeta(
        err instanceof ApiHttpError
          ? {
              statusCode: err.statusCode,
              errorCode: err.errorCode ?? err.code,
              provider: err.provider ?? provider,
              modelId: err.modelId ?? modelId,
              detail: err.detail,
            }
          : { provider, modelId },
      );
      const msg =
        err instanceof Error
          ? err.message
          : 'No se pudo obtener respuesta del proveedor.';
      setError(msg);
      recordProcessFinish(
        procId,
        'error',
        `Proveedor: ${provider}\nModelo: ${modelId}\n\nError: ${msg}`,
        performance.now() - procStarted,
        'Error de inferencia',
      );
    } finally {
      setSending(false);
    }
  }

  function handleComposerKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (slashMenuItems.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSlashIndex((prev) => (prev + 1) % slashMenuItems.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSlashIndex((prev) => (prev - 1 + slashMenuItems.length) % slashMenuItems.length);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setSlashDismissed(true);
        return;
      }
      if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
        const chosen = slashMenuItems[slashIndex % slashMenuItems.length];
        if (chosen) {
          e.preventDefault();
          setInput(chosen.insertText);
          setSlashDismissed(chosen.kind === 'builtin');
          setSlashIndex(0);
          return;
        }
      }
    }

    const requireCtrl = appSettings?.sendShortcut === 'ctrl_enter';
    if (requireCtrl) {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        void handleSend();
      }
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  }

  async function sendQuickFollowUp(promptText: string) {
    if (!activeThread || sending) return;
    setInput(promptText);
    setSlashDismissed(true);
    const procStarted = performance.now();
    const procId = recordProcessStart(
      `${provider} · ${modelId}`,
      'markdown',
      `Prompt rápido:\n${promptText.slice(0, 800)}`,
      'Seguimiento adaptativo',
    );
    setSending(true);
    try {
      const localKey = await keychainGet(`byok:${provider}`);
      const res = await api.sendChatMessage(
        activeThread.id,
        token,
        {
          content: promptText,
          provider,
          model: modelId,
          includeContext: activeThread.scope === 'master',
        },
        localKey,
      );
      setMessages((prev) => [...prev, res.userMessage, res.assistantMessage]);
      const elapsedMs = Math.round(performance.now() - procStarted);
      setMsgLatencyMap((prev) => ({ ...prev, [res.assistantMessage.id]: elapsedMs }));
      onSessionTelemetry?.({
        tokensIn: res.assistantMessage.tokensIn ?? 0,
        tokensOut: res.assistantMessage.tokensOut ?? 0,
        latencyMs: elapsedMs,
      });
      setInput('');
      recordProcessFinish(
        procId,
        'success',
        res.assistantMessage.content.slice(0, 4000),
        elapsedMs,
        'Completado',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al enviar seguimiento.');
      recordProcessFinish(procId, 'error', 'Error', performance.now() - procStarted);
    } finally {
      setSending(false);
    }
  }

  function handleApproveAction(action: ProposedAction) {
    createCheckpointSync({
      title: action.title,
      summary: action.description,
      targetPath: action.targetPath,
      beforeContent: action.beforeContent ?? JSON.stringify(action.params, null, 2),
      afterContent: action.afterContent ?? 'Acción aprobada por el usuario',
      actionKind: action.actionKind,
      impact: action.impact,
    });
    setPendingActions((prev) =>
      prev.map((a) => (a.id === action.id ? { ...a, status: 'approved' } : a)),
    );
    pushToast({
      title: 'Acción aprobada',
      description: 'Checkpoint guardado automáticamente en Time Machine.',
      tone: 'jade',
    });
    if (action.actionKind === 'extension') {
      const extId = String(action.params.extension ?? '');
      const chip = extensionChips.find((c) => c.id === extId);
      if (chip) {
        void runExtensionFetch(chip, String(action.params.query ?? ''));
      }
    }
  }

  function handleRejectAction(action: ProposedAction) {
    setPendingActions((prev) =>
      prev.map((a) => (a.id === action.id ? { ...a, status: 'rejected' } : a)),
    );
    pushToast({
      title: 'Acción rechazada',
      description: action.title,
      tone: 'danger',
    });
  }

  return (
    <div className="qtz-enter flex h-full min-h-0 overflow-hidden p-4 md:p-5">
      <div className="qtz-glass-card flex min-h-0 flex-1 overflow-hidden rounded-2xl">
        {/* Left Column: Master & Personal Chats */}
        <aside className="flex w-[268px] shrink-0 flex-col border-r border-[#E5E7EB]/80 bg-[#F8FAFA]/70">
          <div className="border-b border-[#E5E7EB]/80 p-3.5">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#647980]">
              Canal del equipo
            </div>
            {loadingThreads && !masterThread ? (
              <div className="mt-2 flex items-center gap-2 rounded-xl border border-[#E5E7EB] bg-white/80 p-3 text-[12px] text-[#647980]">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0F5C5C]" />
                Cargando chats...
              </div>
            ) : masterThread ? (
              <button
                type="button"
                onClick={() => setActiveThreadId(masterThread.id)}
                className={`mt-2 flex w-full flex-col gap-1 rounded-xl border p-3 text-left transition-all ${
                  activeThread?.id === masterThread.id
                    ? 'border-[#0F5C5C] bg-[#EFF7F6] shadow-[0_6px_18px_-12px_rgba(13,148,136,0.55)]'
                    : 'border-[#E5E7EB] bg-white/85 hover:border-[#B8DADA]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex min-w-0 items-center gap-1.5 font-display text-[13px] font-semibold text-[#0A1210]">
                    <Globe2 className="h-3.5 w-3.5 shrink-0 text-[#0F5C5C]" />
                    <span className="truncate">{masterThread.title}</span>
                  </span>
                  <span className="shrink-0 rounded-full border border-[#B8DADA] bg-[#CCFBF1]/70 px-2 py-0.5 text-[10px] font-medium text-[#0B4747]">
                    Workspace
                  </span>
                </div>
                <p className="line-clamp-1 text-[11px] text-[#647980]">
                  {masterThread.lastMessagePreview ||
                    `Contexto global ${contextVersionId}`}
                </p>
              </button>
            ) : null}
          </div>

          <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex items-center justify-between px-3.5 pt-3.5 pb-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#647980]">
                Mis Chats
              </span>
              <button
                type="button"
                onClick={() => void handleCreatePersonalChat()}
                className="inline-flex items-center gap-1 rounded-lg bg-[#0F5C5C] px-2 py-1 text-[11px] font-medium text-white transition-colors hover:bg-[#0B4747]"
              >
                <Plus className="h-3 w-3" />
                Nuevo chat
              </button>
            </div>

            <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto px-3 pb-3">
              {personalThreads.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#C2CECB] bg-white/50 p-4 text-center text-[11.5px] text-[#647980]">
                  Tus chats privados aparecerán aquí. Solo tú puedes verlos.
                </div>
              ) : (
                personalThreads.map((thread) => {
                  const isActive = activeThread?.id === thread.id;
                  const isEditing = renamingId === thread.id;
                  return (
                    <div
                      key={thread.id}
                      className={`group rounded-xl border p-2.5 transition-colors ${
                        isActive
                          ? 'border-[#06B6D4] bg-[#ECFEFF]/90'
                          : 'border-transparent bg-white/75 hover:border-[#E5E7EB] hover:bg-white'
                      }`}
                    >
                      {isEditing ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            void handleRenameSubmit(thread);
                          }}
                          className="flex items-center gap-1"
                        >
                          <input
                            autoFocus
                            value={renameDraft}
                            onChange={(e) => setRenameDraft(e.target.value)}
                            className="min-w-0 flex-1 rounded-md border border-[#0F5C5C] bg-white px-2 py-0.5 text-[12px] text-[#0A1210] focus:outline-none"
                          />
                          <button
                            type="submit"
                            aria-label="Guardar nombre"
                            className="rounded p-1 text-[#0B4747] hover:bg-[#EFF7F6]"
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label="Cancelar"
                            onClick={() => setRenamingId(null)}
                            className="rounded p-1 text-[#647980] hover:bg-[#EBF1EF]"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </form>
                      ) : (
                        <div className="flex items-start justify-between gap-1.5">
                          <button
                            type="button"
                            onClick={() => setActiveThreadId(thread.id)}
                            className="min-w-0 flex-1 text-left"
                          >
                            <div className="flex items-center gap-1.5 text-[12.5px] font-medium text-[#0A1210]">
                              <Lock className="h-3 w-3 shrink-0 text-[#0891B2]" />
                              <span className="truncate">{thread.title}</span>
                            </div>
                            <div className="mt-0.5 truncate text-[11px] text-[#647980]">
                              {thread.lastMessagePreview || 'Sin mensajes aún'}
                            </div>
                          </button>
                          <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                            <button
                              type="button"
                              title="Renombrar"
                              onClick={() => {
                                setRenamingId(thread.id);
                                setRenameDraft(thread.title);
                              }}
                              className="rounded p-1 text-[#647980] hover:bg-[#EBF1EF] hover:text-[#0A1210]"
                            >
                              <Pencil className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              title="Eliminar"
                              onClick={() => void handleDeleteThread(thread)}
                              className="rounded p-1 text-[#647980] hover:bg-[#FFF1F2] hover:text-[#BE123C]"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </aside>

        {/* Right Column: Active Conversation */}
        <section className="flex min-w-0 flex-1 flex-col bg-white/80">
          {/* Header */}
          <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E7EB]/80 px-5 py-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="truncate font-display text-[15.5px] font-semibold text-[#0A1210]">
                  {activeThread?.title ?? 'Multi-AI Chat'}
                </h1>
                {activeThread?.scope === 'master' ? (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#B8DADA] bg-[#EFF7F6] px-2.5 py-0.5 text-[11px] font-medium text-[#0B4747]">
                    <Globe2 className="h-3 w-3" />
                    Chat Maestro · Equipo
                  </span>
                ) : activeThread ? (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#A5F3FC] bg-[#ECFEFF] px-2.5 py-0.5 text-[11px] font-medium text-[#0E7490]">
                    <Lock className="h-3 w-3" />
                    Privado · Solo tú
                  </span>
                ) : null}
              </div>
              <p className="mt-0.5 text-[11.5px] text-[#64748b]">
                {activeThread?.scope === 'master'
                  ? `Comparte historial con todo el equipo e inyecta CONTEXT.md (${contextVersionId}).`
                  : 'Conversación privada persistida en PostgreSQL para tu usuario.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex h-8 items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white pl-2 pr-1 focus-within:border-[#0F5C5C]">
                <BrandIcon
                  brand={resolveBrandId(provider) ?? 'custom'}
                  size={18}
                />
                <select
                  value={provider}
                  onChange={(e) => {
                    const nextProv = e.target.value as AIProvider;
                    const firstFromCatalog = modelCatalog?.availableModels.find(
                      (m) => m.provider === nextProv,
                    );
                    const firstDefault = combinedProviders.find(
                      (p) => p.id === nextProv,
                    )?.defaultModels[0];
                    updateModelSelection(
                      nextProv,
                      firstFromCatalog?.id ?? firstDefault?.id ?? modelId,
                    );
                  }}
                  aria-label="Proveedor de IA"
                  className="h-full bg-transparent pr-1 text-[12px] font-medium text-[#0A1210] focus:outline-none"
                >
                  {isDeletedCustomProvider(provider) && (
                    <option value={provider}>
                      Proveedor personalizado (eliminado)
                    </option>
                  )}
                  {combinedProviders.map((p) => {
                    const ok =
                      providerAvailability.get(p.id)?.configured ??
                      !p.requiresApiKey;
                    return (
                      <option key={p.id} value={p.id}>
                        {p.displayName}{' '}
                        {p.isCustom ? '(Custom) ' : ''}
                        {ok ? '· Listo' : '· Sin llave'}
                      </option>
                    );
                  })}
                </select>
              </div>

              <div className="flex h-8 items-center rounded-lg border border-[#E5E7EB] bg-white focus-within:border-[#0F5C5C]">
                {manualModelMode ? (
                  <input
                    type="text"
                    value={modelId}
                    onChange={(e) => updateModelSelection(provider, e.target.value)}
                    aria-label="Modelo (ID manual)"
                    placeholder="ID del modelo"
                    className="h-full w-[190px] bg-transparent px-2.5 font-mono text-[11.5px] text-[#0A1210] focus:outline-none"
                  />
                ) : (
                  <select
                    value={
                      selectableModels.some((m) => m.id === modelId)
                        ? modelId
                        : (selectableModels[0]?.id ?? modelId)
                    }
                    onChange={(e) => updateModelSelection(provider, e.target.value)}
                    aria-label="Modelo"
                    className="h-full max-w-[220px] truncate bg-transparent px-2.5 font-mono text-[11.5px] text-[#0A1210] focus:outline-none"
                  >
                    {!selectableModels.some((m) => m.id === modelId) && modelId && (
                      <option value={modelId}>{modelId}</option>
                    )}
                    {selectableModels.map((m, idx) => (
                      <option key={m.id} value={m.id}>
                        {idx === 0 ? `${m.id} · Recomendado` : m.id}
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  onClick={() => setManualModelMode((v) => !v)}
                  title={manualModelMode ? 'Volver al selector' : 'Escribir ID manual'}
                  className="flex h-full items-center border-l border-[#E5E7EB] px-2 text-[10px] font-medium text-[#43565C] hover:text-[#0F5C5C]"
                >
                  {manualModelMode ? 'Lista' : 'ID'}
                </button>
                <button
                  type="button"
                  disabled={syncingModels || isDeletedCustomProvider(provider)}
                  onClick={() => void handleSyncActiveProviderModels()}
                  title="Sincronizar modelos desde el proveedor"
                  aria-label="Sincronizar modelos"
                  className="flex h-full items-center border-l border-[#E5E7EB] px-2 text-[#43565C] hover:text-[#0F5C5C] disabled:opacity-40"
                >
                  {syncingModels ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RotateCcw className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>

              <button
                type="button"
                onClick={openCreateDocModal}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#B8DADA] bg-[#EFF7F6] px-2.5 text-[11.5px] font-medium text-[#0B4747] transition-colors hover:bg-[#CCFBF1]/70"
              >
                <FilePlus2 className="h-3.5 w-3.5" />
                Crear documento
              </button>

              <button
                type="button"
                onClick={() => {
                  setChatSearchOpen((v) => !v);
                  window.setTimeout(() => chatSearchInputRef.current?.focus(), 20);
                }}
                title="Buscar en el chat (Ctrl+F)"
                aria-label="Buscar en el chat"
                className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2 text-[11.5px] font-medium transition-colors ${
                  chatSearchOpen
                    ? 'border-[#10B981] bg-[#EFF7F6] text-[#0B4747]'
                    : 'border-[#E5E7EB] bg-white text-[#43565C] hover:border-[#0F5C5C]'
                }`}
              >
                <Search className="h-3.5 w-3.5" aria-hidden="true" />
              </button>

              <div className="inline-flex h-8 items-center overflow-hidden rounded-lg border border-[#E5E7EB] bg-white">
                <button
                  type="button"
                  onClick={() => handleExportConversation('md')}
                  title="Exportar conversación a Markdown (.md)"
                  className="inline-flex h-full items-center gap-1 px-2 text-[11px] font-medium text-[#43565C] hover:bg-[#EFF7F6] hover:text-[#0B4747]"
                >
                  <FileText className="h-3 w-3" aria-hidden="true" />
                  .md
                </button>
                <button
                  type="button"
                  onClick={() => handleExportConversation('json')}
                  title="Exportar conversación a JSON (.json)"
                  className="inline-flex h-full items-center gap-1 border-l border-[#E5E7EB] px-2 text-[11px] font-medium text-[#43565C] hover:bg-[#EFF7F6] hover:text-[#0B4747]"
                >
                  <FileJson className="h-3 w-3" aria-hidden="true" />
                  .json
                </button>
              </div>

              {!isBeginner && (
                <button
                  type="button"
                  onClick={() => setPromptLibOpen(true)}
                  title="Abrir biblioteca de prompts personalizados"
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2.5 text-[11.5px] font-medium text-[#43565C] hover:border-[#D4AF37] hover:text-[#92400E]"
                >
                  <BookMarked className="h-3.5 w-3.5 text-[#D4AF37]" aria-hidden="true" />
                  <span className="hidden xl:inline">Prompts</span>
                </button>
              )}

              {isExpert && onUpdateSetting && (
                <button
                  type="button"
                  onClick={() => setExpertControlsOpen((v) => !v)}
                  title="Controles rápidos del modelo (Temperatura / System Prompt)"
                  className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-[11.5px] font-medium transition-colors ${
                    expertControlsOpen
                      ? 'border-[#D4AF37] bg-[#FFFBEB] text-[#92400E]'
                      : 'border-[#E5E7EB] bg-white text-[#43565C] hover:border-[#D4AF37]'
                  }`}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden xl:inline">Params</span>
                </button>
              )}

              {!isBeginner && (
              <button
                type="button"
                onClick={() => {
                  if (!inspectorOpen) {
                    setInspectorTab(activeInspectorItem ? 'viewer' : 'processes');
                    setInspectorOpen(true);
                  } else {
                    setInspectorOpen(false);
                  }
                }}
                title={
                  inspectorOpen
                    ? 'Ocultar inspector de código y procesos'
                    : 'Abrir inspector de código y procesos'
                }
                className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[11.5px] font-medium transition-colors ${
                  inspectorOpen
                    ? 'border-[#0f766e] bg-[#eff7f6] text-[#0f766e]'
                    : 'border-[#e2e8f0] bg-white text-[#475569] hover:border-[#0f766e] hover:text-[#0f766e]'
                }`}
              >
                {inspectorOpen ? (
                  <PanelRightClose className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <PanelRightOpen className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>Inspector</span>
                {runningProcessCount > 0 ? (
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#0f766e]" />
                ) : allInspectorProcesses.length > 0 ? (
                  <span className="rounded-full bg-[#f1f5f9] px-1.5 py-0.5 font-mono text-[10px] text-[#475569] tabular-nums">
                    {allInspectorProcesses.length}
                  </span>
                ) : null}
              </button>
              )}

              {activeThread?.scope === 'master' && isAdmin && (
                <button
                  type="button"
                  onClick={() => void handleResetMaster()}
                  title="Reiniciar historial del Chat Maestro"
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2.5 text-[11.5px] font-medium text-[#43565C] hover:border-[#F59E0B] hover:text-[#92400E]"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reiniciar
                </button>
              )}
            </div>
          </header>

          {/* Internal Chat Search Bar (Ctrl+F) */}
          {chatSearchOpen && (
            <div className="flex items-center justify-between gap-2 border-b border-[#10B981]/30 bg-[#070B0A] px-5 py-2 text-[#F8FAFC]">
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <Search className="h-3.5 w-3.5 shrink-0 text-[#10B981]" aria-hidden="true" />
                <input
                  ref={chatSearchInputRef}
                  type="text"
                  value={chatSearchQuery}
                  onChange={(e) => {
                    setChatSearchQuery(e.target.value);
                    setChatSearchCursor(0);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setChatSearchOpen(false);
                    } else if (e.key === 'Enter' && chatSearchMatches.length > 0) {
                      e.preventDefault();
                      setChatSearchCursor((prev) =>
                        e.shiftKey
                          ? (prev - 1 + chatSearchMatches.length) % chatSearchMatches.length
                          : (prev + 1) % chatSearchMatches.length,
                      );
                    }
                  }}
                  placeholder="Buscar palabras en esta conversación..."
                  className="min-w-0 flex-1 bg-transparent text-[12.5px] text-[#F8FAFC] placeholder-[#6C857E] focus:outline-none"
                />
              </div>
              <span className="font-mono text-[11px] text-[#9DB2AC] tabular-nums">
                {chatSearchQuery.trim()
                  ? chatSearchMatches.length > 0
                    ? `${(chatSearchCursor % chatSearchMatches.length) + 1}/${chatSearchMatches.length}`
                    : '0/0'
                  : '—'}
              </span>
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  disabled={chatSearchMatches.length === 0}
                  onClick={() =>
                    setChatSearchCursor(
                      (prev) =>
                        (prev - 1 + chatSearchMatches.length) %
                        Math.max(1, chatSearchMatches.length),
                    )
                  }
                  aria-label="Coincidencia anterior"
                  className="rounded p-1 text-[#9DB2AC] hover:bg-white/10 hover:text-white disabled:opacity-40"
                >
                  <ChevronUp className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={chatSearchMatches.length === 0}
                  onClick={() =>
                    setChatSearchCursor(
                      (prev) => (prev + 1) % Math.max(1, chatSearchMatches.length),
                    )
                  }
                  aria-label="Siguiente coincidencia"
                  className="rounded p-1 text-[#9DB2AC] hover:bg-white/10 hover:text-white disabled:opacity-40"
                >
                  <ChevronDown className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setChatSearchOpen(false)}
                  aria-label="Cerrar búsqueda"
                  className="rounded p-1 text-[#9DB2AC] hover:bg-white/10 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Expert Quick Model Parameters Bar */}
          {isExpert && expertControlsOpen && appSettings && onUpdateSetting && (
            <div className="grid gap-3 border-b border-[#D4AF37]/30 bg-[#070B0A] px-5 py-3 text-[#F8FAFC] md:grid-cols-[220px_1fr]">
              <div>
                <div className="flex items-center justify-between font-mono text-[10.5px] text-[#D4AF37]">
                  <span>TEMPERATURA</span>
                  <span className="tabular-nums">{appSettings.temperature.toFixed(1)}</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1.5}
                  step={0.1}
                  value={appSettings.temperature}
                  onChange={(e) =>
                    onUpdateSetting('temperature', Number(e.target.value))
                  }
                  className="mt-1.5 w-full accent-[#10B981]"
                />
              </div>
              <div>
                <div className="font-mono text-[10.5px] text-[#D4AF37]">
                  SYSTEM PROMPT GLOBAL
                </div>
                <input
                  type="text"
                  value={appSettings.globalSystemPrompt}
                  onChange={(e) =>
                    onUpdateSetting('globalSystemPrompt', e.target.value)
                  }
                  className="mt-1 h-8 w-full rounded-lg border border-white/15 bg-[#0C1412] px-2.5 text-[12px] text-[#F8FAFC] focus:border-[#10B981] focus:outline-none"
                />
              </div>
            </div>
          )}

          {/* Pending Human-in-the-Loop Action Approval Cards */}
          {pendingActions.length > 0 && (
            <div className="max-h-72 overflow-y-auto border-b border-[#D4AF37]/30 bg-[#0C1412]/90 px-5 py-2">
              {pendingActions.map((act) => (
                <ActionApprovalCard
                  key={act.id}
                  action={act}
                  showParamsDefault={isExpert}
                  onApprove={handleApproveAction}
                  onReject={handleRejectAction}
                  onOpenInSplitView={() => {
                    setInspectorTab('diff');
                    setInspectorOpen(true);
                  }}
                />
              ))}
            </div>
          )}

          {/* Missing BYOK warning banner */}
          {(!activeProviderConfigured || missingByokProvider) && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#FDE68A] bg-[#FFFBEB] px-5 py-2.5 text-[12px] text-[#78350F]">
              <div className="flex items-center gap-2">
                <KeyRound className="h-4 w-4 shrink-0 text-[#D97706]" />
                <span>
                  No hay API key activa para{' '}
                  <strong>{missingByokProvider ?? provider}</strong> en tu
                  bóveda o workspace.
                </span>
              </div>
              <button
                type="button"
                onClick={onNavigateToByok}
                className="rounded-lg bg-[#D97706] px-3 py-1 text-[11.5px] font-medium text-white hover:bg-[#B45309]"
              >
                Configurar en Providers & Keys
              </button>
            </div>
          )}

          {/* Messages */}
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
            <div className={`mx-auto flex ${chatWidthClass} flex-col gap-4`}>
              {hasMore && (
                <div className="flex justify-center">
                  <button
                    type="button"
                    disabled={loadingOlder}
                    onClick={() => void handleLoadOlder()}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#E5E7EB] bg-white px-3 py-1 text-[11.5px] font-medium text-[#43565C] hover:border-[#0F5C5C] hover:text-[#0B4747]"
                  >
                    {loadingOlder && (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    )}
                    Cargar mensajes anteriores
                  </button>
                </div>
              )}

              {loadingMessages ? (
                <div className="flex flex-col items-center justify-center gap-2 py-16 text-[13px] text-[#647980]">
                  <Loader2 className="h-5 w-5 animate-spin text-[#0F5C5C]" />
                  Cargando historial real...
                </div>
              ) : messages.length === 0 && generatedImages.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#C2CECB] bg-[#F8FAFA]/60 px-6 py-12 text-center">
                  <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#EFF7F6] text-[#0F5C5C]">
                    <MessageSquare className="h-5 w-5" />
                  </span>
                  <h2 className="mt-3 font-display text-[15px] font-semibold text-[#0A1210]">
                    {activeThread?.scope === 'master'
                      ? 'Inicia la conversación del equipo'
                      : 'Empieza un chat privado'}
                  </h2>
                  <p className="mt-1 max-w-md text-[12.5px] text-[#647980]">
                    {isBeginner
                      ? 'Elige una tarjeta de inicio rápido o escribe tu pregunta con palabras normales.'
                      : activeThread?.scope === 'master'
                        ? 'Cada mensaje y respuesta queda guardado en PostgreSQL para todo el workspace, usando el contexto maestro vigente.'
                        : 'Solo tú puedes ver este hilo. Escribe / para desplegar comandos rápidos.'}
                  </p>
                  {isBeginner && (
                    <div className="mt-5 grid w-full max-w-xl gap-2.5 text-left sm:grid-cols-2">
                      {[
                        {
                          title: 'Explicar este proyecto',
                          prompt: 'Explícame de forma sencilla qué hace Quetzalcóatl y cómo empezar.',
                        },
                        {
                          title: 'Resumir mis notas',
                          prompt: 'Ayúdame a resumir una lista de ideas en pasos claros y ordenados.',
                        },
                        {
                          title: 'Redactar un correo',
                          prompt: 'Ayúdame a redactar un correo profesional breve y amable.',
                        },
                        {
                          title: 'Resolver una duda técnica',
                          prompt: 'Explícame paso a paso y con ejemplos sencillos cómo funciona una API.',
                        },
                      ].map((card) => (
                        <button
                          key={card.title}
                          type="button"
                          onClick={() => {
                            setInput(card.prompt);
                            textareaRef.current?.focus();
                          }}
                          className="rounded-xl border border-[#E5E7EB] bg-white p-3 transition-colors hover:border-[#10B981] hover:bg-[#EFF7F6]/60"
                        >
                          <div className="flex items-center gap-1.5 text-[12.5px] font-semibold text-[#0A1210]">
                            <Sparkles className="h-3.5 w-3.5 text-[#10B981]" />
                            {card.title}
                          </div>
                          <div className="mt-1 line-clamp-2 text-[11.5px] text-[#64748b]">
                            {card.prompt}
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                messages.map((msg) => {
                  const isUser = msg.role === 'user';
                  const isSearchHit = chatSearchMatches.includes(msg.id);
                  const authorLabel = isUser
                    ? msg.authorName || currentUserName
                    : isDeletedCustomProvider(msg.provider)
                      ? `Proveedor personalizado (eliminado)${msg.model ? ` · ${msg.model}` : ''}`
                      : `${msg.model || 'IA'}`;
                  const msgTotalTokens = (msg.tokensIn ?? 0) + (msg.tokensOut ?? 0);
                  const msgCostUsd = msgTotalTokens * 0.0000018;
                  const msgLatency = msgLatencyMap[msg.id];
                  const showJson = Boolean(expandedJsonMsgIds[msg.id]);
                  const msgDiffs =
                    !isUser && !isBeginner
                      ? chatDiffItems.filter((d) => d.id.startsWith(`${msg.id}-diff-`))
                      : [];
                  return (
                    <div
                      key={msg.id}
                      ref={(el) => {
                        msgRefs.current[msg.id] = el;
                      }}
                      className={`flex gap-3 ${isUser ? 'justify-end' : 'justify-start'}`}
                    >
                      {!isUser && (
                        <BrandIcon
                          brand={
                            resolveBrandId(msg.provider) ??
                            resolveBrandId(provider) ??
                            'custom'
                          }
                          framed
                          size={16}
                          containerClassName="h-7 w-7 shrink-0 rounded-full"
                        />
                      )}
                      <div
                        className={`max-w-[85%] rounded-2xl px-4 py-3 ${
                          isUser
                            ? 'bg-[#0F5C5C] text-white'
                            : 'border border-[#E5E7EB] bg-white text-[#1e293b]'
                        } ${isSearchHit ? 'ring-2 ring-[#D4AF37]' : ''}`}
                      >
                        <div
                          className={`mb-1.5 flex flex-wrap items-center gap-2 text-[11px] ${
                            isUser ? 'text-[#CCFBF1]' : 'text-[#64748b]'
                          }`}
                        >
                          <span className="font-semibold">
                            {activeThread?.scope === 'master' || !isUser
                              ? authorLabel
                              : 'Tú'}
                          </span>
                          <span className="font-mono tabular-nums">
                            {formatMsgTime(msg.createdAt)}
                          </span>
                          {!isUser &&
                            !isBeginner &&
                            appSettings?.showMetrics !== false &&
                            msgTotalTokens > 0 && (
                              <span className="font-mono tabular-nums">
                                · {msgTotalTokens} tok
                              </span>
                            )}
                          {!isUser && isExpert && msgLatency !== undefined && (
                            <span className="rounded bg-[#EFF7F6] px-1.5 py-0.5 font-mono text-[10px] text-[#0F766E] tabular-nums">
                              {msgLatency} ms
                            </span>
                          )}
                          {!isUser && isExpert && msgTotalTokens > 0 && (
                            <span className="rounded bg-[#FFFBEB] px-1.5 py-0.5 font-mono text-[10px] text-[#92400E] tabular-nums">
                              ${msgCostUsd.toFixed(5)}
                            </span>
                          )}
                        </div>
                        {isUser ? (
                          <p className="qtz-chat-message whitespace-pre-wrap tracking-[0.01em]">
                            {msg.content}
                          </p>
                        ) : (
                          <>
                            <MarkdownMessage
                              content={msg.content}
                              onInspectItem={openInspectorItem}
                            />

                            {/* Visual Diff Viewer for ```diff blocks */}
                            {msgDiffs.map((diff) =>
                              dismissedDiffIds[diff.id] ? null : (
                                <div key={diff.id} className="mt-2.5">
                                  <VisualDiffViewer
                                    title={diff.title}
                                    filePath={diff.path}
                                    before={diff.before}
                                    after={diff.after}
                                    compact
                                    onOpenInSplitView={() => {
                                      setInspectorTab('diff');
                                      setInspectorOpen(true);
                                    }}
                                    onApply={() => {
                                      createCheckpointSync({
                                        title: diff.title,
                                        summary: 'Cambio diff aplicado desde el chat con checkpoint previo.',
                                        targetPath: diff.path || 'archivo-propuesto',
                                        beforeContent: diff.before,
                                        afterContent: diff.after,
                                        actionKind: 'diff',
                                        impact: 'medium',
                                      });
                                      setDismissedDiffIds((prev) => ({
                                        ...prev,
                                        [diff.id]: true,
                                      }));
                                      pushToast({
                                        title: 'Checkpoint guardado',
                                        description: `Snapshot previo creado para ${diff.path || diff.title}.`,
                                        tone: 'jade',
                                      });
                                    }}
                                  />
                                </div>
                              ),
                            )}

                            {/* Expert Live JSON Payload */}
                            {isExpert && showJson && (
                              <pre className="mt-2.5 max-h-52 overflow-auto rounded-xl border border-[#10B981]/30 bg-[#070B0A] p-3 font-mono text-[11px] text-[#A7F3D0]">
                                {JSON.stringify(
                                  {
                                    id: msg.id,
                                    provider: msg.provider,
                                    model: msg.model,
                                    tokensIn: msg.tokensIn,
                                    tokensOut: msg.tokensOut,
                                    latencyMs: msgLatency ?? null,
                                    estimatedCostUsd: Number(msgCostUsd.toFixed(6)),
                                    createdAt: msg.createdAt,
                                  },
                                  null,
                                  2,
                                )}
                              </pre>
                            )}

                            <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-[#E5E7EB]/70 pt-2">
                              {isBeginner && (
                                <button
                                  type="button"
                                  disabled={sending}
                                  onClick={() =>
                                    void sendQuickFollowUp(
                                      `Explícame tu respuesta anterior de forma mucho más fácil, con palabras simples y un ejemplo corto:\n\n${msg.content.slice(0, 800)}`,
                                    )
                                  }
                                  className="inline-flex items-center gap-1 rounded-md border border-[#10B981]/40 bg-[#EFF7F6] px-2.5 py-0.5 text-[11px] font-medium text-[#0B4747] transition-colors hover:bg-[#10B981] hover:text-white disabled:opacity-50"
                                >
                                  <Sparkles className="h-3 w-3" />
                                  Explícamelo más fácil
                                </button>
                              )}
                              {isExpert && (
                                <>
                                  <button
                                    type="button"
                                    disabled={sending}
                                    onClick={() =>
                                      void sendQuickFollowUp(
                                        `Profundiza técnicamente en tu respuesta anterior: incluye arquitectura, trade-offs, complejidad y edge cases.\n\n${msg.content.slice(0, 800)}`,
                                      )
                                    }
                                    className="inline-flex items-center gap-1 rounded-md border border-[#D4AF37]/50 bg-[#FFFBEB] px-2 py-0.5 text-[10.5px] font-medium text-[#92400E] hover:bg-[#FEF3C7] disabled:opacity-50"
                                  >
                                    <Sparkles className="h-3 w-3" />
                                    Profundizar técnicamente
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedJsonMsgIds((prev) => ({
                                        ...prev,
                                        [msg.id]: !prev[msg.id],
                                      }))
                                    }
                                    className="inline-flex items-center gap-1 rounded-md border border-[#E5E7EB] bg-[#F8FAFA] px-2 py-0.5 font-mono text-[10.5px] text-[#43565C] hover:border-[#10B981] hover:text-[#0B4747]"
                                  >
                                    <Code2 className="h-3 w-3" />
                                    {showJson ? 'Ocultar JSON' : 'Payload JSON'}
                                  </button>
                                </>
                              )}
                              <span className="ml-auto mr-1 text-[10.5px] font-medium text-[#64748b]">
                                Exportar:
                              </span>
                              {(
                                [
                                  { fmt: 'docx', label: 'Word', Icon: FileText },
                                  { fmt: 'xlsx', label: 'Excel', Icon: FileSpreadsheet },
                                  { fmt: 'pdf', label: 'PDF', Icon: Download },
                                  { fmt: 'pptx', label: 'PowerPoint', Icon: Presentation },
                                ] as const
                              ).map(({ fmt, label, Icon }) => {
                                const keyId = `${msg.id}-${fmt}`;
                                const busy = exportingKey === keyId;
                                return (
                                  <button
                                    key={fmt}
                                    type="button"
                                    disabled={exportingKey !== null}
                                    onClick={() =>
                                      void handleExportDocument(
                                        fmt,
                                        activeThread?.title || 'Respuesta Quetzalcóatl',
                                        msg.content,
                                        keyId,
                                      )
                                    }
                                    className="inline-flex items-center gap-1 rounded-md border border-[#E5E7EB] bg-[#F8FAFA]/80 px-2 py-0.5 text-[10.5px] font-medium text-[#43565C] transition-colors hover:border-[#0F5C5C] hover:bg-[#EFF7F6] hover:text-[#0B4747] disabled:opacity-50"
                                  >
                                    {busy ? (
                                      <Loader2 className="h-3 w-3 animate-spin" />
                                    ) : (
                                      <Icon className="h-3 w-3" />
                                    )}
                                    {label}
                                  </button>
                                );
                              })}
                            </div>
                          </>
                        )}
                      </div>
                      {isUser && activeThread?.scope === 'master' && (
                        <div
                          title={authorLabel}
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#111D1A] text-[10px] font-semibold text-[#FCD34D]"
                        >
                          {getInitials(authorLabel)}
                        </div>
                      )}
                    </div>
                  );
                })
              )}

              {generatedImages.map((item) => {
                const src = item.image.dataUrl ?? item.image.imageUrl ?? '';
                return (
                  <div key={item.id} className="flex gap-3">
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#0A1210] text-[#F59E0B]">
                      <ImageIcon className="h-3.5 w-3.5" />
                    </div>
                    <div className="max-w-md space-y-2 rounded-2xl border border-[#E5E7EB] bg-white p-3">
                      <div className="text-[11px] font-medium text-[#43565C]">
                        {item.image.modelId} · {item.prompt}
                      </div>
                      {src && (
                        <img
                          src={src}
                          alt={item.prompt}
                          className="w-full rounded-xl border border-[#E5E7EB]"
                        />
                      )}
                      <div className="flex items-center gap-2">
                        {src && (
                          <a
                            href={src}
                            download={`quetzalcoatl-${item.id}.png`}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] px-2.5 py-1 text-[11px] font-medium text-[#0A1210] hover:border-[#0F5C5C]"
                          >
                            <Download className="h-3 w-3" />
                            Descargar
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard
                              .writeText(item.image.imageUrl ?? item.prompt)
                              .catch(() => {});
                            setCopiedImgId(item.id);
                            window.setTimeout(() => setCopiedImgId(null), 1500);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] px-2.5 py-1 text-[11px] font-medium text-[#0A1210] hover:border-[#0F5C5C]"
                        >
                          {copiedImgId === item.id ? (
                            <Check className="h-3 w-3 text-[#0F5C5C]" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          {copiedImgId === item.id ? 'Copiado' : 'Copiar'}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}

              {chatProcesses.length > 0 && (
                <div className="space-y-1 pt-1">
                  {chatProcesses
                    .slice(0, 2)
                    .reverse()
                    .map((proc) => (
                      <ProcessStepCard
                        key={proc.id}
                        item={proc}
                        onExpandInPanel={openInspectorItem}
                      />
                    ))}
                </div>
              )}

              {sending && (
                <div className="flex items-center gap-2.5 text-[12.5px] text-[#43565C]">
                  <div className="flex h-7 w-7 items-center justify-center rounded-full bg-[#0A1210] text-[#22D3EE]">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  </div>
                  <span>
                    {imageMode
                      ? 'Generando imagen...'
                      : `Esperando respuesta real de ${provider} (${modelId})...`}
                  </span>
                </div>
              )}

              {error && (
                <div className="space-y-2 rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-4 py-3 text-[12px] text-[#BE123C]">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex items-start gap-2">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                      <div className="space-y-1">
                        <div className="font-medium">{error}</div>
                        {errorMeta && (
                          <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10.5px] text-[#9F1239]">
                            {errorMeta.statusCode && (
                              <span className="rounded bg-white/80 px-1.5 py-0.5">
                                HTTP {errorMeta.statusCode}
                              </span>
                            )}
                            {errorMeta.provider && (
                              <span className="rounded bg-white/80 px-1.5 py-0.5">
                                {errorMeta.provider}
                              </span>
                            )}
                            {errorMeta.modelId && (
                              <span className="rounded bg-white/80 px-1.5 py-0.5">
                                {errorMeta.modelId}
                              </span>
                            )}
                          </div>
                        )}
                        {errorMeta?.detail && errorMeta.detail !== error && (
                          <div className="text-[11px] text-[#9F1239]/90">
                            Detalle del proveedor: {errorMeta.detail}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {errorMeta?.isExtensionError && onNavigateToExtensions && (
                        <button
                          type="button"
                          onClick={onNavigateToExtensions}
                          className="rounded-lg bg-[#0F5C5C] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#0B4747]"
                        >
                          Abrir Extensiones
                        </button>
                      )}
                      {(errorMeta?.errorCode === 'GONE_410' ||
                        errorMeta?.errorCode === 'NOT_FOUND_404') && (
                        <button
                          type="button"
                          onClick={() => void handleSyncActiveProviderModels()}
                          className="rounded-lg border border-[#FECDD3] bg-white px-2.5 py-1 text-[11px] font-medium text-[#9F1239] hover:bg-[#FFE4E6]"
                        >
                          Sincronizar modelos
                        </button>
                      )}
                      {missingByokProvider && (
                        <button
                          type="button"
                          onClick={onNavigateToByok}
                          className="rounded-lg bg-[#BE123C] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#9F1239]"
                        >
                          Ir a Providers & Keys
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}
              <div ref={bottomRef} />
            </div>
          </div>

          {/* Composer */}
          <div className="border-t border-[#E5E7EB]/80 bg-[#F8FAFA]/60 px-5 py-3">
            {citeOpen && (
              <div className={`mx-auto mb-2 ${chatWidthClass} rounded-xl border border-[#E5E7EB] bg-white p-2.5`}>
                <div className="flex items-center gap-2">
                  <Search className="h-3.5 w-3.5 text-[#647980]" />
                  <input
                    value={citeQuery}
                    onChange={(e) => setCiteQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleSearchCitations();
                      }
                    }}
                    placeholder="Buscar en CONTEXT.md, ADRs o investigaciones..."
                    className="min-w-0 flex-1 text-[12px] text-[#0A1210] focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={citing}
                    onClick={() => void handleSearchCitations()}
                    className="rounded-lg bg-[#0F5C5C] px-2.5 py-1 text-[11px] font-medium text-white"
                  >
                    {citing ? 'Buscando...' : 'Buscar'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setCiteOpen(false)}
                    className="rounded p-1 text-[#647980] hover:bg-[#F8FAFA]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                {citeMatches.length > 0 && (
                  <div className="mt-2 space-y-1">
                    {citeMatches.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => insertCitation(m)}
                        className="block w-full rounded-lg border border-[#E5E7EB] bg-[#F8FAFA]/70 px-2.5 py-1.5 text-left text-[11.5px] hover:border-[#0F5C5C]"
                      >
                        <div className="font-mono text-[10.5px] font-medium text-[#0B4747]">
                          @{m.sourcePath}
                        </div>
                        <div className="line-clamp-1 text-[#43565C]">
                          {m.content}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className={`relative mx-auto ${chatWidthClass} rounded-2xl border border-[#E5E7EB] bg-white p-2.5 shadow-[0_8px_24px_-18px_rgba(11,18,21,0.2)] focus-within:border-[#0F5C5C]`}>
              {/* Floating Slash Command & Prompt Library Popover */}
              {slashMenuItems.length > 0 && (
                <div
                  role="listbox"
                  aria-label="Comandos rápidos y biblioteca de prompts"
                  className="absolute right-0 bottom-full left-0 z-30 mb-2 overflow-hidden rounded-2xl border border-[#10B981]/35 bg-[#070B0A]/95 p-1.5 text-[#F8FAFC] shadow-[0_20px_50px_rgba(0,0,0,0.45)] backdrop-blur-xl"
                >
                  <div className="flex items-center justify-between border-b border-white/10 px-2.5 py-1.5 text-[10.5px] font-mono text-[#D4AF37]">
                    <span>COMANDOS / Y PROMPTS FAVORITOS</span>
                    <button
                      type="button"
                      onClick={() => {
                        setSlashDismissed(true);
                        setPromptLibOpen(true);
                      }}
                      className="text-[#34D399] hover:underline"
                    >
                      Gestionar biblioteca
                    </button>
                  </div>
                  <div className="max-h-60 overflow-y-auto pt-1">
                    {slashMenuItems.map((item, idx) => {
                      const active = idx === slashIndex % slashMenuItems.length;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onMouseEnter={() => setSlashIndex(idx)}
                          onClick={() => {
                            setInput(item.insertText);
                            setSlashDismissed(item.kind === 'builtin');
                            setSlashIndex(0);
                            textareaRef.current?.focus();
                          }}
                          className={`flex w-full items-center justify-between gap-3 rounded-xl px-2.5 py-2 text-left transition-colors ${
                            active
                              ? 'bg-[#10B981]/18 text-[#F8FAFC]'
                              : 'text-[#CBD5E1] hover:bg-white/5'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <code className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#34D399]">
                                {item.command}
                              </code>
                              <span className="truncate text-[12.5px] font-medium">
                                {item.label}
                              </span>
                            </div>
                            <div className="mt-0.5 truncate text-[11px] text-[#9DB2AC]">
                              {item.description}
                            </div>
                          </div>
                          <span className="shrink-0 font-mono text-[9.5px] text-[#D4AF37]">
                            {item.kind === 'builtin' ? 'Integrado' : 'Personal'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {docNotice && (
                <div className="mb-2 inline-flex items-center gap-1.5 rounded-lg border border-[#B8DADA] bg-[#EFF7F6] px-2.5 py-1 text-[11px] font-medium text-[#0B4747]">
                  <Check className="h-3 w-3" />
                  {docNotice}
                </div>
              )}

              {attachedDocs.length > 0 && (
                <div className="mb-2 flex flex-wrap gap-1.5">
                  {attachedDocs.map((doc, idx) => (
                    <span
                      key={`${doc.fileName}-${idx}`}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#A5F3FC] bg-[#ECFEFF] px-2.5 py-1 text-[11px] text-[#0E7490]"
                    >
                      <FileText className="h-3.5 w-3.5 shrink-0" />
                      <span className="max-w-[180px] truncate font-medium">
                        {doc.fileName}
                      </span>
                      <span className="font-mono text-[10px] uppercase opacity-80">
                        {doc.format} · {formatBytes(doc.sizeBytes)}
                        {doc.pageCount ? ` · ${doc.pageCount} págs` : ''}
                        {doc.sheets ? ` · ${doc.sheets.length} hojas` : ''}
                        {doc.slides ? ` · ${doc.slides.length} slides` : ''}
                      </span>
                      <button
                        type="button"
                        aria-label={`Quitar ${doc.fileName}`}
                        onClick={() =>
                          setAttachedDocs((prev) =>
                            prev.filter((_, i) => i !== idx),
                          )
                        }
                        className="rounded p-0.5 hover:bg-white/80"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}

              {attachedExtContexts.length > 0 && (
                <div className="mb-2 flex flex-wrap gap-1.5">
                  {attachedExtContexts.map((ext) => {
                    const extBrand = resolveBrandId(ext.id.split('-')[0]);
                    return (
                      <span
                        key={ext.id}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#B8DADA] bg-[#EFF7F6] px-2.5 py-1 text-[11px] font-medium text-[#0B4747]"
                      >
                        {extBrand ? (
                          <BrandIcon brand={extBrand} size={14} />
                        ) : (
                          <Plug className="h-3 w-3 shrink-0" />
                        )}
                        <span>{ext.label}</span>
                        <button
                          type="button"
                          aria-label={`Quitar ${ext.label}`}
                          onClick={() =>
                            setAttachedExtContexts((prev) =>
                              prev.filter((item) => item.id !== ext.id),
                            )
                          }
                          className="rounded p-0.5 hover:bg-white/80"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    );
                  })}
                </div>
              )}

              <input
                ref={fileInputRef}
                type="file"
                accept={ACCEPTED_OFFICE_EXTENSIONS}
                onChange={(e) => void handleFileSelected(e)}
                className="hidden"
              />

              <textarea
                ref={textareaRef}
                rows={2}
                value={input}
                onChange={(e) => {
                  setInput(e.target.value);
                  setSlashDismissed(false);
                  setSlashIndex(0);
                }}
                spellCheck={appSettings?.spellCheck ?? true}
                onKeyDown={handleComposerKeyDown}
                placeholder={
                  imageMode
                    ? 'Describe la imagen que quieres generar...'
                    : appSettings?.sendShortcut === 'ctrl_enter'
                      ? 'Escribe tu mensaje o / para comandos... (Ctrl+Enter envía)'
                      : activeThread?.scope === 'master'
                        ? 'Escribe al Chat Maestro o / para comandos... (Enter envía)'
                        : 'Escribe tu mensaje o / para comandos... (Enter envía)'
                }
                className="w-full resize-none bg-transparent px-1.5 text-[14px] leading-[1.6] tracking-[0.01em] text-[#1e293b] placeholder:text-[#64748b] focus:outline-none"
              />
              <div className="mt-1.5 flex items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={extractingDoc}
                    onClick={() => fileInputRef.current?.click()}
                    title="Adjuntar Word, Excel, CSV, PowerPoint o PDF (máx. 10 MB)"
                    className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] px-2 py-1 text-[11px] font-medium text-[#43565C] transition-colors hover:border-[#0F5C5C] hover:text-[#0B4747] disabled:opacity-50"
                  >
                    {extractingDoc ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Paperclip className="h-3 w-3" />
                    )}
                    {extractingDoc ? 'Extrayendo...' : 'Adjuntar'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setCiteOpen((v) => !v)}
                    className={`rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors ${
                      citeOpen
                        ? 'border-[#0F5C5C] bg-[#EFF7F6] text-[#0B4747]'
                        : 'border-[#E5E7EB] text-[#43565C] hover:text-[#0A1210]'
                    }`}
                  >
                    @ Contexto
                  </button>
                  <button
                    type="button"
                    onClick={() => setImageMode((v) => !v)}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors ${
                      imageMode
                        ? 'border-[#F59E0B] bg-[#FFFBEB] text-[#92400E]'
                        : 'border-[#E5E7EB] text-[#43565C] hover:text-[#0A1210]'
                    }`}
                  >
                    <ImageIcon className="h-3 w-3" />
                    Imagen
                  </button>
                  {extensionChips.map((chip) => (
                    <button
                      key={chip.id}
                      type="button"
                      disabled={runningExt !== null}
                      onClick={() => void runExtensionFetch(chip)}
                      title={`Traer datos reales con ${chip.cmd}`}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#B8DADA] bg-[#EFF7F6] px-2 py-1 text-[11px] font-medium text-[#0B4747] transition-colors hover:bg-[#CCFBF1]/70 disabled:opacity-50"
                    >
                      {runningExt === chip.id ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <BrandIcon brand={chip.id} size={14} />
                      )}
                      {chip.label}
                    </button>
                  ))}
                  {extensionChips.length === 0 && onNavigateToExtensions && (
                    <button
                      type="button"
                      onClick={onNavigateToExtensions}
                      className="inline-flex items-center gap-1 rounded-lg border border-dashed border-[#C2CECB] px-2 py-1 text-[11px] text-[#647980] hover:border-[#0F5C5C] hover:text-[#0B4747]"
                    >
                      <Plug className="h-3 w-3" />
                      Extensiones
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  disabled={
                    sending ||
                    (input.trim().length === 0 &&
                      attachedDocs.length === 0 &&
                      attachedExtContexts.length === 0) ||
                    !activeThread
                  }
                  onClick={() => void handleSend()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-[#0F5C5C] px-3.5 text-[12px] font-medium text-white transition-colors hover:bg-[#0B4747] disabled:opacity-50"
                >
                  {sending ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Send className="h-3.5 w-3.5" />
                  )}
                  Enviar
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Expandable Right Inspector Panel (Code, Processes & Diff Split View) */}
        <CodeProcessInspector
          open={inspectorOpen}
          activeTab={inspectorTab}
          onTabChange={setInspectorTab}
          activeItem={activeInspectorItem}
          onSelectItem={(item) => setActiveInspectorItem(item)}
          recentCodeItems={recentCodeItems}
          processes={allInspectorProcesses}
          diffItems={chatDiffItems}
          initialWidth={appSettings?.splitInspectorWidth ?? 460}
          onWidthChange={(w) => onUpdateSetting?.('splitInspectorWidth', w)}
          onApplyDiff={(diff) => {
            createCheckpointSync({
              title: diff.title,
              summary: 'Diff aplicado desde Split View con snapshot previo.',
              targetPath: diff.path || 'archivo-propuesto',
              beforeContent: diff.before,
              afterContent: diff.after,
              actionKind: 'diff',
              impact: 'medium',
            });
            pushToast({
              title: 'Checkpoint guardado',
              description: diff.path || diff.title,
              tone: 'jade',
            });
          }}
          onClose={() => setInspectorOpen(false)}
        />
      </div>

      <PromptLibraryModal
        open={promptLibOpen}
        onClose={() => setPromptLibOpen(false)}
        prompts={customPrompts}
        onAdd={addCustomPrompt}
        onUpdate={updateCustomPrompt}
        onDelete={deleteCustomPrompt}
        onInsert={(content) => {
          setInput(content);
          setSlashDismissed(true);
          textareaRef.current?.focus();
        }}
      />

      {docModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A1210]/45 p-5 backdrop-blur-[2px]"
          onClick={() => setDocModalOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Crear documento Office o PDF"
            className="w-full max-w-xl overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <header className="flex items-center justify-between border-b border-[#E5E7EB] bg-[#F8FAFA]/80 px-5 py-3.5">
              <div>
                <h2 className="font-display text-[15px] font-semibold text-[#0A1210]">
                  Crear documento
                </h2>
                <p className="text-[11.5px] text-[#647980]">
                  Genera un archivo binario real (.docx, .xlsx, .pdf o .pptx)
                </p>
              </div>
              <button
                type="button"
                aria-label="Cerrar"
                onClick={() => setDocModalOpen(false)}
                className="rounded-lg p-1 text-[#647980] hover:bg-white"
              >
                <X className="h-4 w-4" />
              </button>
            </header>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleExportDocument(
                  docFormat,
                  docTitle,
                  docMarkdown,
                  'modal-generate',
                  docSubtitle,
                ).then(() => setDocModalOpen(false));
              }}
              className="space-y-4 p-5"
            >
              <div>
                <label className="mb-1.5 block text-[12px] font-medium text-[#0A1210]">
                  Formato
                </label>
                <div className="grid grid-cols-4 gap-2">
                  {(
                    [
                      { id: 'docx', label: 'Word', ext: '.docx' },
                      { id: 'xlsx', label: 'Excel', ext: '.xlsx' },
                      { id: 'pdf', label: 'PDF', ext: '.pdf' },
                      { id: 'pptx', label: 'PowerPoint', ext: '.pptx' },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setDocFormat(item.id)}
                      className={`rounded-xl border px-2.5 py-2 text-center transition-colors ${
                        docFormat === item.id
                          ? 'border-[#0F5C5C] bg-[#EFF7F6] text-[#0B4747]'
                          : 'border-[#E5E7EB] bg-white text-[#43565C] hover:border-[#B8DADA]'
                      }`}
                    >
                      <div className="text-[12px] font-semibold">{item.label}</div>
                      <div className="font-mono text-[10px] opacity-80">
                        {item.ext}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[12px] font-medium text-[#0A1210]">
                    Título
                  </label>
                  <input
                    required
                    value={docTitle}
                    onChange={(e) => setDocTitle(e.target.value)}
                    className="h-9 w-full rounded-lg border border-[#E5E7EB] bg-[#F8FAFA]/60 px-3 text-[12.5px] text-[#0A1210] focus:border-[#0F5C5C] focus:bg-white focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[12px] font-medium text-[#0A1210]">
                    Subtítulo (opcional)
                  </label>
                  <input
                    value={docSubtitle}
                    onChange={(e) => setDocSubtitle(e.target.value)}
                    className="h-9 w-full rounded-lg border border-[#E5E7EB] bg-[#F8FAFA]/60 px-3 text-[12.5px] text-[#0A1210] focus:border-[#0F5C5C] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[12px] font-medium text-[#0A1210]">
                  Contenido (Markdown, tablas o listas)
                </label>
                <textarea
                  rows={7}
                  required
                  value={docMarkdown}
                  onChange={(e) => setDocMarkdown(e.target.value)}
                  placeholder={'# Resumen\n\n- Hallazgo 1\n- Hallazgo 2'}
                  className="w-full rounded-xl border border-[#E5E7EB] bg-[#F8FAFA]/60 p-3 font-mono text-[12px] text-[#0A1210] focus:border-[#0F5C5C] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDocModalOpen(false)}
                  className="h-9 rounded-xl border border-[#E5E7EB] bg-white px-4 text-[12px] font-medium text-[#43565C] hover:text-[#0A1210]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={exportingKey === 'modal-generate'}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#0F5C5C] px-4 text-[12px] font-medium text-white hover:bg-[#0B4747] disabled:opacity-50"
                >
                  {exportingKey === 'modal-generate' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Download className="h-3.5 w-3.5" />
                  )}
                  Generar y descargar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
