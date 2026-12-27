export class SsrfBlockedError extends Error {
  readonly code = 'SSRF_BLOCKED' as const;

  constructor(message: string) {
    super(message);
    this.name = 'SsrfBlockedError';
  }
}

const LOCAL_LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

const BLOCKED_HOSTNAMES = new Set([
  'metadata',
  'metadata.google.internal',
  'metadata.goog',
  'metadata.aws.internal',
  'instance-data',
]);

const FORBIDDEN_CUSTOM_HEADERS = new Set([
  'host',
  'content-length',
  'transfer-encoding',
  'connection',
  'keep-alive',
  'upgrade',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'x-forwarded-for',
  'x-forwarded-host',
  'x-real-ip',
]);

const HEADER_NAME_RE = /^[A-Za-z0-9!#$%&'*+\-.^_`|~]+$/;

export function normalizeBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new SsrfBlockedError('La Base URL no puede estar vacía.');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new SsrfBlockedError('La Base URL no tiene un formato válido.');
  }
  const cleanPath = parsed.pathname
    .replace(/\/{2,}/g, '/')
    .replace(/\/+$/, '');
  return `${parsed.protocol}//${parsed.host}${cleanPath}`;
}

function parseIpv4(host: string): [number, number, number, number] | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return null;
  const parts = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])] as [
    number,
    number,
    number,
    number,
  ];
  if (parts.some((n) => n < 0 || n > 255)) return null;
  return parts;
}

function isBlockedIpv4(ip: [number, number, number, number]): string | null {
  const [a, b, c] = ip;
  // Loopback is allowed explicitly for local Ollama / vLLM / LM Studio
  if (a === 127) return null;
  if (a === 0) return 'Dirección 0.0.0.0/8 bloqueada por seguridad.';
  if (a === 169 && b === 254) {
    return 'Rango de metadatos cloud / link-local (169.254.0.0/16) bloqueado por SSRF.';
  }
  if (a === 100 && b === 100 && c === 100) {
    return 'Endpoint de metadatos cloud bloqueado por SSRF.';
  }
  if (a === 10) return 'Red privada interna (10.0.0.0/8) bloqueada por SSRF.';
  if (a === 172 && b >= 16 && b <= 31) {
    return 'Red privada interna (172.16.0.0/12) bloqueada por SSRF.';
  }
  if (a === 192 && b === 168) {
    return 'Red privada interna (192.168.0.0/16) bloqueada por SSRF.';
  }
  if (a === 100 && b >= 64 && b <= 127) {
    return 'Rango interno CGNAT (100.64.0.0/10) bloqueado por SSRF.';
  }
  return null;
}

function checkIpv6(rawHost: string): string | null {
  const host = rawHost.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host.includes(':')) return null;
  if (host === '::1' || host === '0:0:0:0:0:0:0:1') return null;
  if (host === '::' || host === '0:0:0:0:0:0:0:0') {
    return 'Dirección IPv6 no especificada bloqueada por SSRF.';
  }
  if (host === 'fd00:ec2::254') {
    return 'Metadata IPv6 de AWS bloqueada por SSRF.';
  }
  if (/^fe[89ab][0-9a-f]:/i.test(host)) {
    return 'Dirección link-local IPv6 bloqueada por SSRF.';
  }
  if (/^f[cd][0-9a-f]{2}:/i.test(host)) {
    return 'Dirección privada IPv6 (ULA) bloqueada por SSRF.';
  }
  const mappedV4 = /^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.exec(host);
  if (mappedV4?.[1]) {
    const ipv4 = parseIpv4(mappedV4[1]);
    if (ipv4) return isBlockedIpv4(ipv4);
  }
  const mappedHex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(host);
  if (mappedHex?.[1] && mappedHex?.[2]) {
    const hi = Number.parseInt(mappedHex[1], 16);
    const lo = Number.parseInt(mappedHex[2], 16);
    return isBlockedIpv4([(hi >> 8) & 255, hi & 255, (lo >> 8) & 255, lo & 255]);
  }
  return null;
}

export function validateProviderBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new SsrfBlockedError('La Base URL no puede estar vacía.');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new SsrfBlockedError('La Base URL no tiene un formato de URL válido.');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new SsrfBlockedError(
      'Protocolo no permitido. Usa https:// (o http://localhost / http://127.0.0.1 para servidores locales).',
    );
  }

  if (parsed.username || parsed.password) {
    throw new SsrfBlockedError(
      'No incluyas credenciales dentro de la Base URL. Usa el campo de API Key.',
    );
  }

  const host = parsed.hostname.toLowerCase();
  if (BLOCKED_HOSTNAMES.has(host) || host.endsWith('.internal')) {
    throw new SsrfBlockedError(
      `Host bloqueado por protección SSRF: ${host}`,
    );
  }

  const isLocalHost = LOCAL_LOOPBACK_HOSTS.has(host);
  if (parsed.protocol === 'http:' && !isLocalHost) {
    throw new SsrfBlockedError(
      'Solo se permite http:// para servidores locales (localhost o 127.0.0.1). Usa https:// para proveedores externos.',
    );
  }

  const ipv4 = parseIpv4(host);
  if (ipv4) {
    const reason = isBlockedIpv4(ipv4);
    if (reason) throw new SsrfBlockedError(reason);
  }

  const ipv6Reason = checkIpv6(host);
  if (ipv6Reason) {
    throw new SsrfBlockedError(ipv6Reason);
  }

  return normalizeBaseUrl(parsed.toString());
}

export function sanitizeCustomHeaders(
  headers?: Record<string, string>,
): Record<string, string> {
  if (!headers) return {};
  const clean: Record<string, string> = {};
  for (const [rawKey, rawVal] of Object.entries(headers)) {
    const key = rawKey.trim();
    const val = String(rawVal ?? '').trim();
    if (!key) continue;
    if (!HEADER_NAME_RE.test(key)) {
      throw new SsrfBlockedError(`Nombre de header HTTP inválido: ${key}`);
    }
    if (FORBIDDEN_CUSTOM_HEADERS.has(key.toLowerCase())) {
      continue;
    }
    if (/[\r\n]/.test(val)) {
      throw new SsrfBlockedError(
        `Valor inválido en header HTTP "${key}" (caracteres de salto de línea no permitidos).`,
      );
    }
    clean[key] = val.slice(0, 512);
  }
  return clean;
}
