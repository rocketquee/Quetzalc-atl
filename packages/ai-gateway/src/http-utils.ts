import type {
  ChatMessageInput,
  ProviderErrorCode,
} from '@quetzalcoatl/contracts';

export const PROVIDER_TIMEOUTS_MS = {
  test: 15_000,
  models: 15_000,
  inference: 110_000,
} as const;

export interface ClassifiedProviderError {
  code: ProviderErrorCode;
  statusCode?: number;
  statusLabel: string;
  reason: string;
}

export class ProviderNetworkError extends Error {
  readonly code: Extract<ProviderErrorCode, 'TIMEOUT' | 'NETWORK'>;
  readonly statusLabel: string;

  constructor(
    code: Extract<ProviderErrorCode, 'TIMEOUT' | 'NETWORK'>,
    statusLabel: string,
    message: string,
  ) {
    super(message);
    this.name = 'ProviderNetworkError';
    this.code = code;
    this.statusLabel = statusLabel;
  }
}

export function classifyProviderHttpStatus(
  status: number,
  displayName: string,
): ClassifiedProviderError {
  switch (status) {
    case 401:
      return {
        code: 'AUTH_401',
        statusCode: 401,
        statusLabel: '401 Llave inválida',
        reason: `Llave inválida o revocada en ${displayName}. Revisa tu API key.`,
      };
    case 402:
      return {
        code: 'BILLING_402',
        statusCode: 402,
        statusLabel: '402 Sin saldo',
        reason: `Sin saldo o créditos insuficientes en ${displayName}.`,
      };
    case 429:
      return {
        code: 'QUOTA_429',
        statusCode: 429,
        statusLabel: '429 Sin cuota',
        reason: `Límite de peticiones o cuota excedida en ${displayName}. Espera un momento o revisa tu plan.`,
      };
    case 403:
      return {
        code: 'FORBIDDEN_403',
        statusCode: 403,
        statusLabel: '403 Sin permiso',
        reason: `Sin permiso para acceder a este modelo o región en ${displayName}.`,
      };
    case 404:
      return {
        code: 'NOT_FOUND_404',
        statusCode: 404,
        statusLabel: '404 No encontrado',
        reason: `Modelo o Base URL incorrectos en ${displayName}. Verifica el ID del modelo y el endpoint.`,
      };
    case 410:
      return {
        code: 'GONE_410',
        statusCode: 410,
        statusLabel: '410 Modelo retirado',
        reason:
          'El modelo seleccionado ya fue retirado por el proveedor. Selecciona otro modelo en el selector.',
      };
    default:
      if (status >= 500) {
        return {
          code: 'SERVER_5XX',
          statusCode: status,
          statusLabel: `HTTP ${status} Error temporal`,
          reason: `Fallo temporal del servidor de ${displayName} (HTTP ${status}). Intenta de nuevo.`,
        };
      }
      return {
        code: 'UNKNOWN',
        statusCode: status,
        statusLabel: `HTTP ${status}`,
        reason: `El proveedor ${displayName} respondió con HTTP ${status}.`,
      };
  }
}

export function classifyNetworkError(
  err: unknown,
  displayName: string,
  timeoutMs: number,
): ClassifiedProviderError {
  if (err instanceof ProviderNetworkError) {
    return {
      code: err.code,
      statusLabel: err.statusLabel,
      reason: err.message,
    };
  }
  const isAbort =
    (err instanceof DOMException && err.name === 'AbortError') ||
    (err instanceof Error && err.name === 'AbortError');
  if (isAbort) {
    const secs = Math.round(timeoutMs / 1000);
    return {
      code: 'TIMEOUT',
      statusLabel: 'Tiempo agotado',
      reason: `Tiempo de espera agotado (${secs} s) esperando respuesta de ${displayName}.`,
    };
  }
  return {
    code: 'NETWORK',
    statusLabel: 'Sin conexión',
    reason: `Sin conexión o servidor inalcanzable para ${displayName}. Verifica tu red o la Base URL.`,
  };
}

export async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  fetchImpl: typeof fetch = fetch,
  externalSignal?: AbortSignal,
): Promise<Response> {
  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

function redactUpstreamDetail(raw: string): string {
  return raw
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]')
    .replace(
      /\b(?:nvapi-|sk-or-v1-|sk-ant-|sk-|AIza|gsk_|xai-|pplx-|ghp_|github_pat_)[A-Za-z0-9_-]{6,}/g,
      '[REDACTED]',
    )
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300);
}

/**
 * Safely reads a short redacted error detail from an upstream HTTP error response
 * without ever throwing or exposing secrets.
 */
export async function extractSafeProviderErrorDetail(
  res: Response,
): Promise<string | undefined> {
  try {
    const cloned = res.clone();
    const rawText = await cloned.text();
    if (!rawText || !rawText.trim()) return undefined;
    try {
      const parsed = JSON.parse(rawText) as {
        error?: { message?: unknown } | string;
        detail?: unknown;
        message?: unknown;
      };
      const candidate =
        typeof parsed.error === 'string'
          ? parsed.error
          : typeof parsed.error?.message === 'string'
            ? parsed.error.message
            : typeof parsed.detail === 'string'
              ? parsed.detail
              : typeof parsed.message === 'string'
                ? parsed.message
                : undefined;
      if (candidate && candidate.trim().length > 0) {
        return redactUpstreamDetail(candidate);
      }
    } catch {
      // plain text error body
    }
    return redactUpstreamDetail(rawText);
  } catch {
    return undefined;
  }
}

/**
 * Ensures conversation turns alternate cleanly (user/assistant), start with a user
 * message, and omit empty entries. Required by Google Gemini, Anthropic, and
 * helpful for Chat Maestro where multiple team members or retries produce
 * consecutive user messages.
 */
export function normalizeTurnSequence(
  messages: readonly ChatMessageInput[],
): ChatMessageInput[] {
  const out: ChatMessageInput[] = [];
  for (const msg of messages) {
    if (msg.role !== 'user' && msg.role !== 'assistant') continue;
    const text = msg.content.trim();
    if (!text) continue;
    if (out.length === 0 && msg.role === 'assistant') continue;
    const prev = out[out.length - 1];
    if (prev && prev.role === msg.role) {
      out[out.length - 1] = {
        role: prev.role,
        content: `${prev.content}\n\n${text}`,
      };
    } else {
      out.push({ role: msg.role, content: text });
    }
  }
  return out;
}

export function usesMaxCompletionTokens(modelId: string): boolean {
  const clean = modelId.toLowerCase();
  const base = clean.includes('/') ? clean.slice(clean.lastIndexOf('/') + 1) : clean;
  return /^(o1|o3|o4|gpt-5)($|[-.])/.test(base);
}

export function stripThinkTags(text: string): {
  content: string;
  reasoning: string;
} {
  const reasoningParts: string[] = [];
  const content = text
    .replace(/<think>([\s\S]*?)<\/think>/gi, (_match, inner: string) => {
      const cleaned = inner.trim();
      if (cleaned) reasoningParts.push(cleaned);
      return '';
    })
    .trim();
  return { content, reasoning: reasoningParts.join('\n') };
}

/**
 * Stateful streaming filter that splits `<think>...</think>` blocks
 * (used by DeepSeek R1 on NVIDIA NIM, DeepSeek, Ollama, etc.)
 * into separate `reasoning` and `content` fragments without losing split tags.
 */
export class ThinkTagStreamFilter {
  private buffer = '';
  private inThink = false;

  push(chunk: string): { content: string; reasoning: string } {
    this.buffer += chunk;
    let content = '';
    let reasoning = '';

    while (this.buffer.length > 0) {
      if (!this.inThink) {
        const startIdx = this.buffer.indexOf('<think>');
        if (startIdx >= 0) {
          content += this.buffer.slice(0, startIdx);
          this.buffer = this.buffer.slice(startIdx + '<think>'.length);
          this.inThink = true;
          continue;
        }
        // Keep a potential partial `<think>` prefix buffered
        const partial = partialTagLength(this.buffer, '<think>');
        content += this.buffer.slice(0, this.buffer.length - partial);
        this.buffer = this.buffer.slice(this.buffer.length - partial);
        break;
      }

      const endIdx = this.buffer.indexOf('</think>');
      if (endIdx >= 0) {
        reasoning += this.buffer.slice(0, endIdx);
        this.buffer = this.buffer.slice(endIdx + '</think>'.length);
        this.inThink = false;
        continue;
      }
      const partial = partialTagLength(this.buffer, '</think>');
      reasoning += this.buffer.slice(0, this.buffer.length - partial);
      this.buffer = this.buffer.slice(this.buffer.length - partial);
      break;
    }

    return { content, reasoning };
  }

  flush(): { content: string; reasoning: string } {
    const rest = this.buffer;
    this.buffer = '';
    if (!rest) return { content: '', reasoning: '' };
    return this.inThink
      ? { content: '', reasoning: rest }
      : { content: rest, reasoning: '' };
  }
}

function partialTagLength(text: string, tag: string): number {
  const maxCheck = Math.min(text.length, tag.length - 1);
  for (let len = maxCheck; len >= 1; len--) {
    if (tag.startsWith(text.slice(text.length - len))) {
      return len;
    }
  }
  return 0;
}
