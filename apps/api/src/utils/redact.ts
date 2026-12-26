const SENSITIVE_ENV_NAMES = [
  'DATABASE_URL',
  'API_[A-Z_]*',
  'JWT_SECRET',
  'KMS_[A-Z_]*',
  'CLIENT_SECRET',
  'PRIVATE_KEY',
  'PASSWORD',
  'ACCESS_TOKEN',
  'REFRESH_TOKEN',
].join('|');

const REDACTION_PATTERNS: Array<[RegExp, string]> = [
  [new RegExp('Bearer\\s+[A-Za-z0-9._~+/=-]{8,}', 'gi'), 'Bearer [REDACTED]'],
  [/([a-z][a-z0-9+.-]*:\/\/)([^/\s:@]+):([^/\s@]+)@/gi, '$1[REDACTED]:[REDACTED]@'],
  [
    new RegExp(`((?:${SENSITIVE_ENV_NAMES})\\s*[=:]\\s*)["']?[^\\s"'&,;]+["']?`, 'gi'),
    '$1[REDACTED]',
  ],
];

export function sanitizeExecutionText(raw: string, maxLen = 600): string {
  if (!raw) return '';
  let text = raw;
  for (const [pattern, replacement] of REDACTION_PATTERNS) {
    text = text.replace(pattern, replacement);
  }
  text = text.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (text.length <= maxLen) return text;
  return `${text.slice(0, Math.max(0, maxLen - 3))}...`;
}

export function buildTimeseriesBuckets(days: number, now = new Date()): {
  buckets: Array<{
    date: string;
    label: string;
    apiCalls: number;
    usageRequests: number;
    auditEvents: number;
    localRuns: number;
    tokens: number;
  }>;
  since: Date;
} {
  const safeDays = Math.min(90, Math.max(1, Math.trunc(days)));
  const dayNames = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
  const endUtc = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
  const buckets = [];
  for (let i = safeDays - 1; i >= 0; i -= 1) {
    const d = new Date(endUtc);
    d.setUTCDate(endUtc.getUTCDate() - i);
    const date = d.toISOString().slice(0, 10);
    const label =
      safeDays <= 7
        ? (dayNames[d.getUTCDay()] ?? date.slice(5))
        : `${String(d.getUTCDate()).padStart(2, '0')}/${String(
            d.getUTCMonth() + 1,
          ).padStart(2, '0')}`;
    buckets.push({
      date,
      label,
      apiCalls: 0,
      usageRequests: 0,
      auditEvents: 0,
      localRuns: 0,
      tokens: 0,
    });
  }
  const since = new Date(endUtc);
  since.setUTCDate(endUtc.getUTCDate() - (safeDays - 1));
  return { buckets, since };
}
