import type {
  AIProtocol,
  AIProvider,
  ApprovalEventRecord,
  AuditReportRecord,
  AuthProvider,
  AuthSessionResponse,
  ByokScope,
  ByokStorageMode,
  CalendarSkillStatus,
  CalendarSyncResult,
  ChangeSetFileEntry,
  ChangeSetRecord,
  ChatThread,
  CheckRunSummary,
  CompleteGoogleIntegrationRequest,
  ConnectTokenIntegrationRequest,
  ContextChunkMatch,
  ContextSnapshot,
  ContextSourceType,
  CreateChatThreadRequest,
  CreateCustomProviderRequest,
  CreateInvitationResponse,
  CreateSyncedExecutionRequest,
  CustomProviderRecord,
  DecisionImpact,
  DecisionRecord,
  DocumentSection,
  ExecuteIntegrationActionRequest,
  ExecuteIntegrationActionResponse,
  ExtractDocumentRequest,
  ExtractDocumentResponse,
  GenerateDocumentRequest,
  GenerateImageResponse,
  ImageProvider,
  IntegrationProvider,
  InvitationSummary,
  KanbanColumn,
  KanbanPriority,
  KanbanTask,
  KeyValidationResult,
  ListChatMessagesResponse,
  ListChatsResponse,
  ListExecutionsResponse,
  ListIntegrationsResponse,
  MaskedProviderKey,
  MetricsTimeseriesResponse,
  PkceStartResponse,
  PreflightSecurityReport,
  PromptAttachment,
  PromptHistoryEntry,
  PromptTargetAi,
  PromptTaskType,
  ResearchEntry,
  ResearchKind,
  SendChatMessageRequest,
  SendChatMessageResponse,
  StartGoogleIntegrationRequest,
  StartGoogleIntegrationResponse,
  SyncedExecution,
  SyncProviderModelsResponse,
  UpdateChatThreadRequest,
  UpdateCustomProviderRequest,
  UserIntegrationSummary,
  WorkspaceMember,
  WorkspaceMetrics,
  WorkspaceModelsResponse,
  WorkspaceRole,
  WorkspaceWarning,
} from '@quetzalcoatl/contracts';
import { isTauriRuntime } from './keychain.ts';

const API_STORAGE_KEY = 'quetzalcoatl.apiBaseUrl';
const ALLOW_LOCAL_API_IN_PROD_KEY = 'quetzalcoatl.allowLocalApiInProd';
export const PRODUCTION_API_TARGET = 'https://quetzalc-atl.onrender.com';
export const DEV_API_TARGET = 'http://127.0.0.1:3001';
export const DEFAULT_API_TARGET = import.meta.env.PROD
  ? PRODUCTION_API_TARGET
  : DEV_API_TARGET;

function isLoopbackUrl(url: string): boolean {
  return /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/i.test(url);
}

export function getApiBaseUrl(): string {
  const isProdTauri = Boolean(import.meta.env.PROD && isTauriRuntime());
  let allowLocalOverride = false;
  try {
    allowLocalOverride =
      window.localStorage.getItem(ALLOW_LOCAL_API_IN_PROD_KEY) === '1';
  } catch {
    // ignore storage errors
  }

  try {
    const saved = window.localStorage.getItem(API_STORAGE_KEY);
    if (saved && saved.trim().length > 0) {
      const cleaned = saved.trim().replace(/\/+$/, '');
      if (!(isProdTauri && isLoopbackUrl(cleaned) && !allowLocalOverride)) {
        return cleaned;
      }
    }
  } catch {
    // ignore storage errors
  }
  const envUrl = import.meta.env.VITE_API_URL as string | undefined;
  if (envUrl && envUrl.trim().length > 0) {
    const cleaned = envUrl.trim().replace(/\/+$/, '');
    if (!(isProdTauri && isLoopbackUrl(cleaned) && !allowLocalOverride)) {
      return cleaned;
    }
  }
  return import.meta.env.PROD ? PRODUCTION_API_TARGET : '';
}

export function getDisplayApiTarget(): string {
  return getApiBaseUrl() || DEFAULT_API_TARGET;
}

export function setApiBaseUrl(url: string): void {
  try {
    const cleaned = url.trim().replace(/\/+$/, '');
    if (cleaned.length === 0) {
      window.localStorage.removeItem(API_STORAGE_KEY);
    } else {
      window.localStorage.setItem(API_STORAGE_KEY, cleaned);
    }
  } catch {
    // ignore storage errors
  }
}

export class ApiHttpError extends Error {
  readonly status: number;
  readonly statusCode: number;
  readonly requestUrl: string;
  readonly method: string;
  readonly code?: string;
  readonly errorCode?: string;
  readonly provider?: string;
  readonly modelId?: string;
  readonly detail?: string;

  constructor(
    message: string,
    status: number,
    meta?: {
      requestUrl?: string;
      method?: string;
      code?: string;
      errorCode?: string;
      statusCode?: number;
      provider?: string;
      modelId?: string;
      detail?: string;
    },
  ) {
    super(message);
    this.name = 'ApiHttpError';
    this.status = status;
    this.statusCode = meta?.statusCode ?? status;
    this.requestUrl = meta?.requestUrl ?? '';
    this.method = meta?.method ?? 'GET';
    this.code = meta?.code;
    this.errorCode = meta?.errorCode;
    this.provider = meta?.provider;
    this.modelId = meta?.modelId;
    this.detail = meta?.detail;
  }
}

export class ApiConnectionError extends Error {
  readonly targetUrl: string;
  readonly requestUrl: string;
  readonly method: string;
  readonly errorCode: 'TIMEOUT' | 'NETWORK_ERROR';
  readonly originalMessage: string;

  constructor(
    targetUrl: string,
    originalMessage: string,
    meta?: {
      requestUrl?: string;
      method?: string;
      errorCode?: 'TIMEOUT' | 'NETWORK_ERROR';
    },
  ) {
    const isLocal = isLoopbackUrl(targetUrl);
    super(
      isLocal
        ? `No se pudo conectar con la API local (${targetUrl}). Inicia el backend con "pnpm dev:api".`
        : `No se pudo conectar con el Control Plane (${targetUrl}). Verifica tu conexión o el estado del servidor.`,
    );
    this.name = 'ApiConnectionError';
    this.targetUrl = targetUrl;
    this.requestUrl = meta?.requestUrl ?? targetUrl;
    this.method = meta?.method ?? 'GET';
    this.errorCode = meta?.errorCode ?? 'NETWORK_ERROR';
    this.originalMessage = originalMessage;
  }
}

export function formatApiError(
  err: unknown,
  fallback = 'Error inesperado en la solicitud.',
): string {
  if (err instanceof ApiHttpError) {
    const urlPart = err.requestUrl ? ` ${err.requestUrl}` : '';
    const detailPart =
      err.detail && err.detail !== err.message ? ` (${err.detail})` : '';
    return `[HTTP ${err.status}]${urlPart} — ${err.message}${detailPart}`;
  }
  if (err instanceof ApiConnectionError) {
    return `[${err.errorCode}] ${err.requestUrl} — ${err.message} (${err.originalMessage})`;
  }
  if (err instanceof Error && err.message.trim().length > 0) {
    return err.message;
  }
  return fallback;
}

export interface ApiLogEntry {
  id: string;
  timestamp: string;
  method: string;
  path: string;
  status: number | 'ERR';
  durationMs: number;
  note?: string;
}

type LogListener = (entry: ApiLogEntry) => void;
const logListeners = new Set<LogListener>();
let logCounter = 0;

export function onApiLog(listener: LogListener): () => void {
  logListeners.add(listener);
  return () => {
    logListeners.delete(listener);
  };
}

function emitLog(entry: Omit<ApiLogEntry, 'id' | 'timestamp'>) {
  const full: ApiLogEntry = {
    ...entry,
    id: `log-${++logCounter}`,
    timestamp: new Date().toLocaleTimeString('es-MX', { hour12: false }),
  };
  for (const listener of logListeners) {
    listener(full);
  }
}

export interface ServerWakeState {
  status: 'idle' | 'waking' | 'live' | 'offline';
  attempt: number;
  maxAttempts: number;
  nextRetryInSec: number;
  targetUrl: string;
  message: string;
}

const COLD_START_DELAYS_MS = [3000, 5000, 8000, 10_000];
const COLD_START_STATUSES = new Set([502, 503, 504]);
const HEALTH_TIMEOUT_MS = 25_000;
const REQUEST_TIMEOUT_MS = 35_000;

let sessionRefresher: (() => Promise<string | null>) | null = null;
let inFlightRefreshPromise: Promise<string | null> | null = null;

export function registerSessionRefresher(
  fn: (() => Promise<string | null>) | null,
): void {
  sessionRefresher = fn;
}

async function runCoalescedRefresh(): Promise<string | null> {
  if (!sessionRefresher) return null;
  if (!inFlightRefreshPromise) {
    inFlightRefreshPromise = sessionRefresher().finally(() => {
      inFlightRefreshPromise = null;
    });
  }
  return inFlightRefreshPromise;
}

let currentWakeState: ServerWakeState = {
  status: 'idle',
  attempt: 0,
  maxAttempts: COLD_START_DELAYS_MS.length + 1,
  nextRetryInSec: 0,
  targetUrl: DEFAULT_API_TARGET,
  message: '',
};

type WakeListener = (state: ServerWakeState) => void;
const wakeListeners = new Set<WakeListener>();

export function getServerWakeState(): ServerWakeState {
  return currentWakeState;
}

export function onServerWakeState(listener: WakeListener): () => void {
  wakeListeners.add(listener);
  listener(currentWakeState);
  return () => {
    wakeListeners.delete(listener);
  };
}

function emitWakeState(next: ServerWakeState) {
  currentWakeState = next;
  for (const listener of wakeListeners) {
    listener(next);
  }
}

export function isRemoteHost(url: string): boolean {
  return /^https:\/\//i.test(url) && !/localhost|127\.0\.0\.1/i.test(url);
}

async function waitWithCountdown(
  delayMs: number,
  meta: Omit<ServerWakeState, 'nextRetryInSec'>,
): Promise<void> {
  const totalSec = Math.max(1, Math.ceil(delayMs / 1000));
  for (let remaining = totalSec; remaining > 0; remaining -= 1) {
    emitWakeState({ ...meta, nextRetryInSec: remaining });
    await new Promise((resolve) => window.setTimeout(resolve, 1000));
  }
}

export interface HealthResponse {
  status: string;
  service: string;
  storeMode: 'memory' | 'postgres';
  queueEngine: string;
  allowDevAuth?: boolean;
  oauthProviders?: {
    google: boolean;
    github: boolean;
    magic_link: boolean;
  };
  timestamp: string;
}

export interface ProviderInfo {
  id: AIProvider;
  displayName: string;
  defaultModels: Array<{ id: string; label: string; provider: AIProvider }>;
}

function base64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function generateBrowserPkcePair(): Promise<{
  codeVerifier: string;
  codeChallenge: string;
}> {
  const verifierBytes = new Uint8Array(32);
  crypto.getRandomValues(verifierBytes);
  const codeVerifier = base64Url(verifierBytes);
  const data = new TextEncoder().encode(codeVerifier);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return { codeVerifier, codeChallenge: base64Url(digest) };
}

interface ApiFetchConfig {
  timeoutMs?: number;
  retryOnColdStart?: boolean;
  authRetried?: boolean;
}

async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
  token?: string | null,
  fetchConfig: ApiFetchConfig = {},
): Promise<T> {
  const method = (options.method ?? 'GET').toUpperCase();
  const headers: Record<string, string> = {
    ...((options.headers as Record<string, string> | undefined) ?? {}),
  };
  const hasContentType = Object.keys(headers).some(
    (k) => k.toLowerCase() === 'content-type',
  );
  if (options.body !== undefined && !hasContentType) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const targetBase = getApiBaseUrl();
  const displayTarget = getDisplayApiTarget();
  const requestUrl = `${targetBase}${path}`;
  const diagnosticUrl = `${displayTarget}${path}`;
  const shouldRetry =
    fetchConfig.retryOnColdStart ??
    (method === 'GET' && isRemoteHost(displayTarget));
  const maxAttempts = shouldRetry ? COLD_START_DELAYS_MS.length + 1 : 1;
  const timeoutMs = fetchConfig.timeoutMs ?? REQUEST_TIMEOUT_MS;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const startedAt = performance.now();
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);

    let res: Response;
    try {
      res = await fetch(requestUrl, {
        ...options,
        headers,
        signal: options.signal ?? controller.signal,
      });
    } catch (err) {
      window.clearTimeout(timer);
      const durationMs = Math.round(performance.now() - startedAt);
      const isTimeout = err instanceof Error && err.name === 'AbortError';
      const rawMsg = isTimeout
        ? `Tiempo de espera agotado (${Math.round(timeoutMs / 1000)}s)`
        : err instanceof Error
          ? err.message
          : 'Network error';

      emitLog({
        method,
        path,
        status: 'ERR',
        durationMs,
        note: isTimeout
          ? `Timeout intento ${attempt}/${maxAttempts}`
          : `API no alcanzable (${rawMsg.slice(0, 80)})`,
      });

      const retryDelay = COLD_START_DELAYS_MS[attempt - 1];
      if (shouldRetry && retryDelay !== undefined && (isTimeout || isRemoteHost(displayTarget))) {
        await waitWithCountdown(retryDelay, {
          status: 'waking',
          attempt,
          maxAttempts,
          targetUrl: displayTarget,
          message: 'Despertando servidor en Render...',
        });
        continue;
      }

      emitWakeState({
        status: 'offline',
        attempt,
        maxAttempts,
        nextRetryInSec: 0,
        targetUrl: displayTarget,
        message: 'Sin respuesta del servidor',
      });
      throw new ApiConnectionError(displayTarget, rawMsg, {
        requestUrl: diagnosticUrl,
        method,
        errorCode: isTimeout ? 'TIMEOUT' : 'NETWORK_ERROR',
      });
    }

    window.clearTimeout(timer);
    const durationMs = Math.round(performance.now() - startedAt);
    emitLog({
      method,
      path,
      status: res.status,
      durationMs,
    });

    const retryDelay = COLD_START_DELAYS_MS[attempt - 1];
    if (shouldRetry && COLD_START_STATUSES.has(res.status) && retryDelay !== undefined) {
      await waitWithCountdown(retryDelay, {
        status: 'waking',
        attempt,
        maxAttempts,
        targetUrl: displayTarget,
        message: `Despertando servidor en Render (HTTP ${res.status})...`,
      });
      continue;
    }

    if (res.ok && currentWakeState.status !== 'live') {
      emitWakeState({
        status: 'live',
        attempt: 0,
        maxAttempts,
        nextRetryInSec: 0,
        targetUrl: displayTarget,
        message: 'Servidor activo',
      });
    }

    if (!res.ok) {
      if (
        res.status === 401 &&
        token &&
        !fetchConfig.authRetried &&
        path !== '/api/auth/refresh' &&
        path !== '/api/auth/logout' &&
        sessionRefresher
      ) {
        const refreshedToken = await runCoalescedRefresh();
        if (refreshedToken) {
          return apiFetch<T>(path, options, refreshedToken, {
            ...fetchConfig,
            authRetried: true,
          });
        }
      }

      let message = `Error HTTP ${res.status}`;
      let code: string | undefined;
      let errorCode: string | undefined;
      let statusCode: number | undefined;
      let provider: string | undefined;
      let modelId: string | undefined;
      let detail: string | undefined;
      try {
        const rawText = await res.text();
        if (rawText.trim().length > 0) {
          try {
            const err = JSON.parse(rawText) as {
              error?: string;
              message?: string;
              code?: string;
              errorCode?: string;
              statusCode?: number;
              provider?: string;
              modelId?: string;
              detail?: string;
              details?: { fieldErrors?: Record<string, string[] | undefined> };
            };
            if (err.error) message = err.error;
            else if (err.message) message = err.message;
            if (
              err.details?.fieldErrors &&
              /^payload inválido/i.test(message)
            ) {
              const firstFieldEntry = Object.entries(err.details.fieldErrors).find(
                ([, msgs]) => Array.isArray(msgs) && msgs.length > 0,
              );
              if (firstFieldEntry?.[1]?.[0]) {
                message = `${firstFieldEntry[0]}: ${firstFieldEntry[1][0]}`;
              }
            }
            code = err.code;
            errorCode = err.errorCode;
            statusCode = err.statusCode;
            provider = err.provider;
            modelId = err.modelId;
            detail = err.detail;
          } catch {
            detail = rawText.replace(/\s+/g, ' ').trim().slice(0, 180);
          }
        }
      } catch {
        // ignore body read error
      }
      throw new ApiHttpError(message, res.status, {
        requestUrl: diagnosticUrl,
        method,
        code,
        errorCode,
        statusCode,
        provider,
        modelId,
        detail,
      });
    }
    return (await res.json()) as T;
  }

  emitWakeState({
    status: 'offline',
    attempt: maxAttempts,
    maxAttempts,
    nextRetryInSec: 0,
    targetUrl: displayTarget,
    message: 'Sin respuesta del servidor',
  });
  throw new ApiConnectionError(displayTarget, 'No se pudo despertar el servidor.', {
    requestUrl: diagnosticUrl,
    method,
    errorCode: 'TIMEOUT',
  });
}

export interface UserModelPreference {
  provider: AIProvider;
  modelId: string;
}

export function loadUserModelPref(userId: string): UserModelPreference | null {
  try {
    const raw = window.localStorage.getItem(`quetzalcoatl.modelPref.${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<UserModelPreference>;
    if (parsed.provider && parsed.modelId) {
      return { provider: parsed.provider, modelId: parsed.modelId };
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

export function saveUserModelPref(
  userId: string,
  pref: UserModelPreference,
): void {
  try {
    window.localStorage.setItem(
      `quetzalcoatl.modelPref.${userId}`,
      JSON.stringify(pref),
    );
  } catch {
    // ignore storage errors
  }
}

export const api = {
  health(options: { retryOnColdStart?: boolean } = {}) {
    return apiFetch<HealthResponse>(
      '/health',
      {},
      null,
      {
        timeoutMs: HEALTH_TIMEOUT_MS,
        retryOnColdStart:
          options.retryOnColdStart ?? isRemoteHost(getDisplayApiTarget()),
      },
    );
  },

  getMetricsTimeseries(
    token: string,
    options: { workspaceId?: string; days?: number } = {},
  ) {
    const params = new URLSearchParams();
    params.set('days', String(options.days ?? 7));
    if (options.workspaceId) params.set('workspaceId', options.workspaceId);
    return apiFetch<MetricsTimeseriesResponse>(
      `/api/metrics/timeseries?${params.toString()}`,
      {},
      token,
    );
  },

  listExecutions(
    token: string,
    options: { workspaceId?: string; limit?: number } = {},
  ) {
    const params = new URLSearchParams();
    if (options.workspaceId) params.set('workspaceId', options.workspaceId);
    if (options.limit) params.set('limit', String(options.limit));
    const qs = params.toString();
    return apiFetch<ListExecutionsResponse>(
      `/api/executions${qs ? `?${qs}` : ''}`,
      {},
      token,
    );
  },

  syncExecution(token: string, payload: CreateSyncedExecutionRequest) {
    return apiFetch<{ execution: SyncedExecution }>(
      '/api/executions',
      { method: 'POST', body: JSON.stringify(payload) },
      token,
      { retryOnColdStart: false },
    );
  },

  listChats(workspaceId: string, token: string) {
    return apiFetch<ListChatsResponse>(
      `/api/chats?workspaceId=${encodeURIComponent(workspaceId)}`,
      {},
      token,
    );
  },

  createChat(token: string, payload: CreateChatThreadRequest) {
    return apiFetch<{ thread: ChatThread }>(
      '/api/chats',
      { method: 'POST', body: JSON.stringify(payload) },
      token,
      { retryOnColdStart: false },
    );
  },

  updateChat(
    threadId: string,
    token: string,
    payload: UpdateChatThreadRequest,
  ) {
    return apiFetch<{ thread: ChatThread }>(
      `/api/chats/${encodeURIComponent(threadId)}`,
      { method: 'PATCH', body: JSON.stringify(payload) },
      token,
      { retryOnColdStart: false },
    );
  },

  deleteChat(threadId: string, token: string) {
    return apiFetch<{ ok: boolean }>(
      `/api/chats/${encodeURIComponent(threadId)}`,
      { method: 'DELETE' },
      token,
      { retryOnColdStart: false },
    );
  },

  listChatMessages(
    threadId: string,
    token: string,
    options: { limit?: number; before?: string } = {},
  ) {
    const params = new URLSearchParams();
    if (options.limit) params.set('limit', String(options.limit));
    if (options.before) params.set('before', options.before);
    const qs = params.toString();
    return apiFetch<ListChatMessagesResponse>(
      `/api/chats/${encodeURIComponent(threadId)}/messages${qs ? `?${qs}` : ''}`,
      {},
      token,
    );
  },

  sendChatMessage(
    threadId: string,
    token: string,
    payload: SendChatMessageRequest,
    localProviderKey?: string | null,
  ) {
    const headers: Record<string, string> = {};
    if (localProviderKey) {
      headers['x-local-provider-key'] = localProviderKey;
    }
    return apiFetch<SendChatMessageResponse>(
      `/api/chats/${encodeURIComponent(threadId)}/messages`,
      { method: 'POST', body: JSON.stringify(payload), headers },
      token,
      { timeoutMs: 90_000, retryOnColdStart: false },
    );
  },

  extractDocument(token: string, payload: ExtractDocumentRequest) {
    return apiFetch<ExtractDocumentResponse>(
      '/api/documents/extract',
      { method: 'POST', body: JSON.stringify(payload) },
      token,
      { timeoutMs: 45_000, retryOnColdStart: false },
    );
  },

  async generateDocument(
    token: string,
    payload: GenerateDocumentRequest & { sections?: DocumentSection[] },
  ): Promise<{ blob: Blob; fileName: string; mimeType: string }> {
    const startedAt = performance.now();
    const targetBase = getApiBaseUrl();
    const displayTarget = getDisplayApiTarget();

    let res: Response;
    try {
      res = await fetch(`${targetBase}/api/documents/generate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });
    } catch (err) {
      emitLog({
        method: 'POST',
        path: '/api/documents/generate',
        status: 'ERR',
        durationMs: Math.round(performance.now() - startedAt),
      });
      throw new ApiConnectionError(
        displayTarget,
        err instanceof Error ? err.message : 'Network error',
      );
    }

    emitLog({
      method: 'POST',
      path: '/api/documents/generate',
      status: res.status,
      durationMs: Math.round(performance.now() - startedAt),
    });

    if (!res.ok) {
      let message = `Error HTTP ${res.status}`;
      try {
        const err = (await res.json()) as { error?: string };
        if (err.error) message = err.error;
      } catch {
        // ignore json error
      }
      throw new ApiHttpError(message, res.status);
    }

    const disposition = res.headers.get('Content-Disposition') ?? '';
    const match = /filename="?([^";]+)"?/i.exec(disposition);
    const fileName = match?.[1] ?? `quetzalcoatl-document.${payload.format}`;
    const mimeType =
      res.headers.get('Content-Type') ?? 'application/octet-stream';
    const blob = await res.blob();
    return { blob, fileName, mimeType };
  },

  listIntegrations(workspaceId: string, token: string) {
    return apiFetch<ListIntegrationsResponse>(
      `/api/integrations?workspaceId=${encodeURIComponent(workspaceId)}`,
      {},
      token,
    );
  },

  startGoogleIntegration(
    token: string,
    payload: StartGoogleIntegrationRequest,
  ) {
    return apiFetch<StartGoogleIntegrationResponse>(
      '/api/integrations/google/start',
      { method: 'POST', body: JSON.stringify(payload) },
      token,
      { retryOnColdStart: false },
    );
  },

  completeGoogleIntegration(
    token: string,
    payload: CompleteGoogleIntegrationRequest,
  ) {
    return apiFetch<{ integration: UserIntegrationSummary }>(
      '/api/integrations/google/callback',
      { method: 'POST', body: JSON.stringify(payload) },
      token,
      { retryOnColdStart: false },
    );
  },

  connectTokenIntegration(
    provider: Exclude<IntegrationProvider, 'google_workspace'>,
    token: string,
    payload: ConnectTokenIntegrationRequest,
  ) {
    return apiFetch<{ integration: UserIntegrationSummary }>(
      `/api/integrations/${provider}/connect-token`,
      { method: 'POST', body: JSON.stringify(payload) },
      token,
      { retryOnColdStart: false },
    );
  },

  disconnectIntegration(
    provider: IntegrationProvider,
    workspaceId: string,
    token: string,
  ) {
    return apiFetch<{ ok: boolean }>(
      `/api/integrations/${provider}?workspaceId=${encodeURIComponent(workspaceId)}`,
      { method: 'DELETE' },
      token,
      { retryOnColdStart: false },
    );
  },

  executeIntegrationAction(
    provider: IntegrationProvider,
    token: string,
    payload: ExecuteIntegrationActionRequest,
  ) {
    return apiFetch<ExecuteIntegrationActionResponse>(
      `/api/integrations/${provider}/execute`,
      { method: 'POST', body: JSON.stringify(payload) },
      token,
      { timeoutMs: 45_000, retryOnColdStart: false },
    );
  },

  testInfraService(
    workspaceId: string,
    token: string,
    service: 'render' | 'aiven' | 'github' | 'supabase' | 'vercel' | 'cohere',
    localCredential?: string | null,
  ) {
    const headers: Record<string, string> = {};
    if (localCredential) {
      headers['x-local-provider-key'] = localCredential;
    }
    return apiFetch<{
      ok: boolean;
      service: string;
      statusCode: number;
      errorCode?: string;
      latencyMs: number;
      url: string;
      label: string;
      detail: string;
      checkedAt: string;
    }>(
      `/api/workspaces/${workspaceId}/infra/test`,
      { method: 'POST', body: JSON.stringify({ service }), headers },
      token,
      {
        timeoutMs: 35_000,
        retryOnColdStart: isRemoteHost(getDisplayApiTarget()),
      },
    );
  },

  pkceStart(payload: {
    provider: AuthProvider;
    redirectUri: string;
    codeChallenge?: string;
    email?: string;
  }) {
    return apiFetch<PkceStartResponse>(
      '/api/auth/pkce/start',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      null,
      {
        timeoutMs: 45_000,
        retryOnColdStart: isRemoteHost(getDisplayApiTarget()),
      },
    );
  },

  pkceExchange(payload: {
    provider: AuthProvider;
    code: string;
    codeVerifier: string;
    state: string;
    redirectUri?: string;
    email?: string;
    displayName?: string;
  }) {
    return apiFetch<AuthSessionResponse>(
      '/api/auth/pkce/exchange',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      null,
      {
        timeoutMs: 45_000,
        retryOnColdStart: isRemoteHost(getDisplayApiTarget()),
      },
    );
  },

  devLogin(payload: {
    email: string;
    displayName: string;
    provider: AuthProvider;
    preferredRole?: WorkspaceRole;
  }) {
    return apiFetch<AuthSessionResponse>('/api/auth/dev-login', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  refresh(refreshToken: string) {
    return apiFetch<AuthSessionResponse>(
      '/api/auth/refresh',
      {
        method: 'POST',
        body: JSON.stringify({ refreshToken }),
      },
      null,
      {
        timeoutMs: 45_000,
        retryOnColdStart: isRemoteHost(getDisplayApiTarget()),
      },
    );
  },

  logout(token: string) {
    return apiFetch<{ ok: boolean }>(
      '/api/auth/logout',
      { method: 'POST' },
      token,
    );
  },

  me(token: string) {
    return apiFetch<{
      user: AuthSessionResponse['user'];
      memberships: AuthSessionResponse['memberships'];
      defaultWorkspace: {
        id: string;
        name: string;
        slug: string;
        allowedProviders: AIProvider[];
      };
    }>('/api/auth/me', {}, token);
  },

  listProviders() {
    return apiFetch<{ providers: ProviderInfo[] }>('/api/providers');
  },

  getActiveContext(workspaceId: string, token: string) {
    return apiFetch<{ context: ContextSnapshot }>(
      `/api/workspaces/${workspaceId}/context/active`,
      {},
      token,
    );
  },

  listKeys(workspaceId: string, token: string) {
    return apiFetch<{ keys: MaskedProviderKey[] }>(
      `/api/workspaces/${workspaceId}/keys`,
      {},
      token,
    );
  },

  createKey(
    workspaceId: string,
    token: string,
    payload: {
      provider: AIProvider;
      scope: ByokScope;
      storageMode: ByokStorageMode;
      label: string;
      apiKey?: string;
      last4Hint?: string;
    },
  ) {
    return apiFetch<{ key: MaskedProviderKey }>(
      `/api/workspaces/${workspaceId}/keys`,
      { method: 'POST', body: JSON.stringify(payload) },
      token,
      {
        timeoutMs: 35_000,
        retryOnColdStart: isRemoteHost(getDisplayApiTarget()),
      },
    );
  },

  deleteKey(workspaceId: string, keyId: string, token: string) {
    return apiFetch<{ ok: boolean }>(
      `/api/workspaces/${workspaceId}/keys/${keyId}`,
      { method: 'DELETE' },
      token,
    );
  },

  deduplicateKeys(workspaceId: string, token: string) {
    return apiFetch<{ removedCount: number; keys: MaskedProviderKey[] }>(
      `/api/workspaces/${workspaceId}/keys/deduplicate`,
      { method: 'POST' },
      token,
      {
        timeoutMs: 35_000,
        retryOnColdStart: isRemoteHost(getDisplayApiTarget()),
      },
    );
  },

  listTasks(workspaceId: string, token: string) {
    return apiFetch<{ tasks: KanbanTask[] }>(
      `/api/workspaces/${workspaceId}/tasks`,
      {},
      token,
    );
  },

  createTask(
    workspaceId: string,
    token: string,
    payload: {
      title: string;
      description?: string;
      column: KanbanColumn;
      priority: KanbanPriority;
      labels: string[];
      dueDate?: string | null;
      changesetId?: string | null;
    },
  ) {
    return apiFetch<{ task: KanbanTask }>(
      `/api/workspaces/${workspaceId}/tasks`,
      { method: 'POST', body: JSON.stringify(payload) },
      token,
    );
  },

  updateTask(
    workspaceId: string,
    taskId: string,
    token: string,
    patch: Partial<{
      column: KanbanColumn;
      priority: KanbanPriority;
      title: string;
      dueDate: string | null;
    }>,
  ) {
    return apiFetch<{ task: KanbanTask }>(
      `/api/workspaces/${workspaceId}/tasks/${taskId}`,
      { method: 'PATCH', body: JSON.stringify(patch) },
      token,
    );
  },

  listInvitations(workspaceId: string, token: string) {
    return apiFetch<{ invitations: InvitationSummary[] }>(
      `/api/workspaces/${workspaceId}/invitations`,
      {},
      token,
    );
  },

  createInvitation(
    workspaceId: string,
    token: string,
    payload: {
      role: 'admin' | 'member';
      maxUses: number;
      expiresInHours: number;
      note?: string;
    },
  ) {
    return apiFetch<CreateInvitationResponse>(
      `/api/workspaces/${workspaceId}/invitations`,
      { method: 'POST', body: JSON.stringify(payload) },
      token,
    );
  },

  revokeInvitation(workspaceId: string, invitationId: string, token: string) {
    return apiFetch<{ invitation: InvitationSummary }>(
      `/api/workspaces/${workspaceId}/invitations/${invitationId}/revoke`,
      { method: 'POST' },
      token,
    );
  },

  redeemInvitation(token: string, code: string) {
    return apiFetch<{ membership: AuthSessionResponse['memberships'][number] }>(
      '/api/invitations/redeem',
      { method: 'POST', body: JSON.stringify({ code }) },
      token,
    );
  },

  listMembers(workspaceId: string, token: string) {
    return apiFetch<{ members: WorkspaceMember[] }>(
      `/api/workspaces/${workspaceId}/members`,
      {},
      token,
    );
  },

  revokeMember(workspaceId: string, memberUserId: string, token: string) {
    return apiFetch<{ ok: boolean }>(
      `/api/workspaces/${workspaceId}/members/${memberUserId}/revoke`,
      { method: 'POST' },
      token,
    );
  },

  runPreflight(
    workspaceId: string,
    token: string,
    payload: { filePaths: string[]; diffContent: string },
  ) {
    return apiFetch<{ report: PreflightSecurityReport }>(
      `/api/workspaces/${workspaceId}/security/preflight`,
      { method: 'POST', body: JSON.stringify(payload) },
      token,
    );
  },

  getMetrics(workspaceId: string, token: string) {
    return apiFetch<{ metrics: WorkspaceMetrics }>(
      `/api/workspaces/${workspaceId}/metrics`,
      {},
      token,
    );
  },

  getGovernance(workspaceId: string, token: string) {
    return apiFetch<{
      warnings: WorkspaceWarning[];
      decisions: DecisionRecord[];
    }>(`/api/workspaces/${workspaceId}/governance`, {}, token);
  },

  reviewWarning(workspaceId: string, warningId: string, token: string) {
    return apiFetch<{ warning: WorkspaceWarning }>(
      `/api/workspaces/${workspaceId}/governance/warnings/${warningId}/review`,
      { method: 'POST' },
      token,
    );
  },

  createDecision(
    workspaceId: string,
    token: string,
    payload: {
      title: string;
      summary: string;
      impact: DecisionImpact;
      status: 'approved' | 'proposed';
      affectedFiles: string[];
      changesetId?: string | null;
      prUrl?: string | null;
    },
  ) {
    return apiFetch<{ decision: DecisionRecord }>(
      `/api/workspaces/${workspaceId}/governance/decisions`,
      { method: 'POST', body: JSON.stringify(payload) },
      token,
    );
  },

  listPrompts(workspaceId: string, token: string) {
    return apiFetch<{ prompts: PromptHistoryEntry[] }>(
      `/api/workspaces/${workspaceId}/prompts`,
      {},
      token,
    );
  },

  generatePrompt(
    workspaceId: string,
    token: string,
    payload: {
      brief: string;
      taskType: PromptTaskType;
      targetAi: PromptTargetAi;
      attachments: PromptAttachment[];
      useAiEnhancement?: boolean;
      provider?: AIProvider;
      modelId?: string;
    },
    localProviderKey?: string | null,
  ) {
    const headers: Record<string, string> = {};
    if (localProviderKey) {
      headers['x-local-provider-key'] = localProviderKey;
    }
    return apiFetch<{ prompt: PromptHistoryEntry }>(
      `/api/workspaces/${workspaceId}/prompts/generate`,
      { method: 'POST', body: JSON.stringify(payload), headers },
      token,
    );
  },

  listChangeSets(workspaceId: string, token: string) {
    return apiFetch<{ changesets: ChangeSetRecord[] }>(
      `/api/workspaces/${workspaceId}/changesets`,
      {},
      token,
    );
  },

  createChangeSet(
    workspaceId: string,
    token: string,
    payload: {
      title: string;
      description?: string;
      files: ChangeSetFileEntry[];
      diffContent?: string;
      checkRuns?: CheckRunSummary[];
      triggerAudit?: boolean;
    },
  ) {
    return apiFetch<{ changeset: ChangeSetRecord; simulatedGitHub: boolean }>(
      `/api/workspaces/${workspaceId}/changesets`,
      { method: 'POST', body: JSON.stringify(payload) },
      token,
    );
  },

  auditChangeSet(changesetId: string, token: string) {
    return apiFetch<{ changeset: ChangeSetRecord; report: AuditReportRecord }>(
      `/api/changesets/${changesetId}/audit`,
      { method: 'POST' },
      token,
    );
  },

  approveChangeSet(
    changesetId: string,
    token: string,
    payload: {
      expectedHeadSha: string;
      comment?: string;
      mergeMethod?: 'squash' | 'merge' | 'rebase';
    },
  ) {
    return apiFetch<{
      changeset: ChangeSetRecord;
      approvalEvent: ApprovalEventRecord;
    }>(
      `/api/changesets/${changesetId}/approve`,
      { method: 'POST', body: JSON.stringify(payload) },
      token,
    );
  },

  requestChangesChangeSet(
    changesetId: string,
    token: string,
    payload: { comment: string },
  ) {
    return apiFetch<{
      changeset: ChangeSetRecord;
      approvalEvent: ApprovalEventRecord;
    }>(
      `/api/changesets/${changesetId}/request-changes`,
      { method: 'POST', body: JSON.stringify(payload) },
      token,
    );
  },

  rejectChangeSet(
    changesetId: string,
    token: string,
    payload: { comment?: string },
  ) {
    return apiFetch<{
      changeset: ChangeSetRecord;
      approvalEvent: ApprovalEventRecord;
    }>(
      `/api/changesets/${changesetId}/reject`,
      { method: 'POST', body: JSON.stringify(payload) },
      token,
    );
  },

  searchContext(
    workspaceId: string,
    token: string,
    payload: {
      query: string;
      topK?: number;
      sourceTypes?: ContextSourceType[];
    },
  ) {
    return apiFetch<{
      workspaceId: string;
      contextVersionId: string;
      matches: ContextChunkMatch[];
    }>(
      `/api/workspaces/${workspaceId}/context/search`,
      { method: 'POST', body: JSON.stringify(payload) },
      token,
    );
  },

  reindexContext(workspaceId: string, token: string) {
    return apiFetch<{ queued: boolean; chunkCount?: number; jobId?: string | null }>(
      `/api/workspaces/${workspaceId}/context/reindex`,
      { method: 'POST' },
      token,
    );
  },

  listResearch(
    workspaceId: string,
    token: string,
    filter?: { kind?: ResearchKind; q?: string },
  ) {
    const params = new URLSearchParams();
    if (filter?.kind) params.set('kind', filter.kind);
    if (filter?.q) params.set('q', filter.q);
    const qs = params.toString();
    return apiFetch<{ entries: ResearchEntry[] }>(
      `/api/workspaces/${workspaceId}/research${qs ? `?${qs}` : ''}`,
      {},
      token,
    );
  },

  createResearch(
    workspaceId: string,
    token: string,
    payload: {
      kind: ResearchKind;
      title: string;
      contentMarkdown: string;
      linkedChangesetId?: string | null;
      linkedDecisionCode?: string | null;
      tags: string[];
    },
  ) {
    return apiFetch<{ entry: ResearchEntry }>(
      `/api/workspaces/${workspaceId}/research`,
      { method: 'POST', body: JSON.stringify(payload) },
      token,
    );
  },

  updateResearch(
    workspaceId: string,
    entryId: string,
    token: string,
    patch: Partial<{
      kind: ResearchKind;
      title: string;
      contentMarkdown: string;
      linkedChangesetId: string | null;
      linkedDecisionCode: string | null;
      tags: string[];
    }>,
  ) {
    return apiFetch<{ entry: ResearchEntry }>(
      `/api/workspaces/${workspaceId}/research/${entryId}`,
      { method: 'PATCH', body: JSON.stringify(patch) },
      token,
    );
  },

  deleteResearch(workspaceId: string, entryId: string, token: string) {
    return apiFetch<{ ok: boolean }>(
      `/api/workspaces/${workspaceId}/research/${entryId}`,
      { method: 'DELETE' },
      token,
    );
  },

  getCalendarSkill(workspaceId: string, token: string) {
    return apiFetch<{ skill: CalendarSkillStatus }>(
      `/api/workspaces/${workspaceId}/calendar/skill`,
      {},
      token,
    );
  },

  updateCalendarSkill(
    workspaceId: string,
    token: string,
    payload: {
      enabled: boolean;
      calendarId?: string;
      accessToken?: string;
    },
  ) {
    return apiFetch<{ skill: CalendarSkillStatus }>(
      `/api/workspaces/${workspaceId}/calendar/skill`,
      { method: 'PUT', body: JSON.stringify(payload) },
      token,
    );
  },

  syncCalendar(workspaceId: string, token: string, taskId?: string) {
    return apiFetch<{ queued: boolean } & Partial<CalendarSyncResult>>(
      `/api/workspaces/${workspaceId}/calendar/sync`,
      { method: 'POST', body: JSON.stringify({ taskId }) },
      token,
    );
  },

  testProviderKey(
    workspaceId: string,
    token: string,
    payload: {
      provider: AIProvider;
      keyId?: string;
      scope?: ByokScope;
      apiKey?: string;
      modelId?: string;
      baseUrl?: string;
      protocol?: AIProtocol;
      extraHeaders?: Record<string, string>;
      skipInferenceCheck?: boolean;
    },
    localProviderKey?: string | null,
  ) {
    const headers: Record<string, string> = {};
    if (localProviderKey) {
      headers['x-local-provider-key'] = localProviderKey;
    }
    return apiFetch<{ validation: KeyValidationResult }>(
      `/api/workspaces/${workspaceId}/ai/keys/test`,
      { method: 'POST', body: JSON.stringify(payload), headers },
      token,
      {
        timeoutMs: 55_000,
        retryOnColdStart: isRemoteHost(getDisplayApiTarget()),
      },
    );
  },

  syncProviderModels(
    workspaceId: string,
    token: string,
    payload: {
      provider: AIProvider;
      keyId?: string;
      apiKey?: string;
      baseUrl?: string;
      protocol?: AIProtocol;
      extraHeaders?: Record<string, string>;
      includeAll?: boolean;
    },
    localProviderKey?: string | null,
  ) {
    const headers: Record<string, string> = {};
    if (localProviderKey) {
      headers['x-local-provider-key'] = localProviderKey;
    }
    return apiFetch<SyncProviderModelsResponse>(
      `/api/workspaces/${workspaceId}/ai/models/sync`,
      { method: 'POST', body: JSON.stringify(payload), headers },
      token,
      {
        timeoutMs: 45_000,
        retryOnColdStart: isRemoteHost(getDisplayApiTarget()),
      },
    );
  },

  listCustomProviders(workspaceId: string, token: string) {
    return apiFetch<{ providers: CustomProviderRecord[] }>(
      `/api/workspaces/${workspaceId}/ai/custom-providers`,
      {},
      token,
    );
  },

  createCustomProvider(
    workspaceId: string,
    token: string,
    payload: CreateCustomProviderRequest,
  ) {
    return apiFetch<{ provider: CustomProviderRecord }>(
      `/api/workspaces/${workspaceId}/ai/custom-providers`,
      { method: 'POST', body: JSON.stringify(payload) },
      token,
    );
  },

  updateCustomProvider(
    workspaceId: string,
    providerId: string,
    token: string,
    payload: UpdateCustomProviderRequest,
  ) {
    return apiFetch<{ provider: CustomProviderRecord }>(
      `/api/workspaces/${workspaceId}/ai/custom-providers/${encodeURIComponent(providerId)}`,
      { method: 'PATCH', body: JSON.stringify(payload) },
      token,
    );
  },

  deleteCustomProvider(
    workspaceId: string,
    providerId: string,
    token: string,
  ) {
    return apiFetch<{ ok: boolean }>(
      `/api/workspaces/${workspaceId}/ai/custom-providers/${encodeURIComponent(providerId)}`,
      { method: 'DELETE' },
      token,
    );
  },

  listWorkspaceModels(
    workspaceId: string,
    token: string,
    localProviders: AIProvider[] = [],
  ) {
    const headers: Record<string, string> = {};
    if (localProviders.length > 0) {
      headers['x-local-providers'] = localProviders.join(',');
    }
    return apiFetch<WorkspaceModelsResponse>(
      `/api/workspaces/${workspaceId}/ai/models`,
      { headers },
      token,
    );
  },

  generateImage(
    workspaceId: string,
    token: string,
    payload: {
      prompt: string;
      provider?: ImageProvider;
      modelId?: string;
      size?: '1024x1024' | '1536x1024' | '1024x1536';
    },
    localProviderKey?: string | null,
  ) {
    const headers: Record<string, string> = {};
    if (localProviderKey) {
      headers['x-local-provider-key'] = localProviderKey;
    }
    return apiFetch<{ image: GenerateImageResponse }>(
      `/api/workspaces/${workspaceId}/ai/images`,
      { method: 'POST', body: JSON.stringify(payload), headers },
      token,
    );
  },

  async streamChat(params: {
    workspaceId: string;
    token: string;
    provider: AIProvider;
    modelId: string;
    messages: Array<{ role: 'user' | 'assistant'; content: string }>;
    localProviderKey?: string | null;
    onDelta: (text: string) => void;
    onError: (err: string) => void;
  }) {
    const startedAt = performance.now();
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${params.token}`,
    };
    if (params.localProviderKey) {
      headers['x-local-provider-key'] = params.localProviderKey;
    }

    const targetBase = getApiBaseUrl();
    const displayTarget = getDisplayApiTarget();

    let res: Response;
    try {
      res = await fetch(
        `${targetBase}/api/workspaces/${params.workspaceId}/chat/stream`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            provider: params.provider,
            modelId: params.modelId,
            messages: params.messages,
            includeContext: true,
          }),
        },
      );
    } catch {
      emitLog({
        method: 'POST',
        path: `/api/workspaces/${params.workspaceId}/chat/stream`,
        status: 'ERR',
        durationMs: Math.round(performance.now() - startedAt),
      });
      params.onError(
        `No se pudo conectar con ${displayTarget}. Verifica que el backend esté activo.`,
      );
      return;
    }

    emitLog({
      method: 'POST',
      path: `/api/workspaces/${params.workspaceId}/chat/stream`,
      status: res.status,
      durationMs: Math.round(performance.now() - startedAt),
    });

    if (!res.ok || !res.body) {
      const errBody = await res.text();
      params.onError(errBody || `HTTP ${res.status}`);
      return;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith('data:')) continue;
          const payload = JSON.parse(trimmed.slice(5).trim()) as {
            type: string;
            text?: string;
            error?: string;
          };
          if (payload.type === 'delta' && payload.text) {
            params.onDelta(payload.text);
          } else if (payload.type === 'error' && payload.error) {
            params.onError(payload.error);
          }
        }
      }
    } finally {
      reader.releaseLock();
    }
  },
};
