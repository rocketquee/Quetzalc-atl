import type { SyncedExecution } from '@quetzalcoatl/contracts';

export type ExecutionKind = 'terminal' | 'skill' | 'api';
export type ExecutionStatus = 'running' | 'success' | 'error';

export interface ExecutionLogLine {
  timestamp: string;
  stream: 'stdout' | 'stderr' | 'system';
  text: string;
}

export interface ExecutionRun {
  id: string;
  kind: ExecutionKind;
  title: string;
  commandOrTarget: string;
  cwd?: string;
  status: ExecutionStatus;
  startedAt: string;
  durationMs: number;
  exitCode?: number | null;
  logs: ExecutionLogLine[];
  summary?: string;
  synced?: boolean;
}

const EXECUTIONS_STORE_NAME = 'qtz_runs';
const MAX_STORED_RUNS = 40;
const MAX_LOGS_PER_RUN = 200;

export function loadSavedExecutions(): ExecutionRun[] {
  try {
    const raw = window.localStorage.getItem(EXECUTIONS_STORE_NAME);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, MAX_STORED_RUNS) as ExecutionRun[];
  } catch {
    return [];
  }
}

export function saveExecutions(runs: ExecutionRun[]): void {
  try {
    const compact = runs.slice(0, MAX_STORED_RUNS).map((run) => ({
      ...run,
      logs: run.logs.slice(-MAX_LOGS_PER_RUN),
    }));
    window.localStorage.setItem(EXECUTIONS_STORE_NAME, JSON.stringify(compact));
  } catch {
    // ignore storage quota errors
  }
}

export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0 ms';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(ms < 10000 ? 2 : 1)} s`;
}

export function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleTimeString('es-MX', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function nowTimeLabel(): string {
  return new Date().toLocaleTimeString('es-MX', { hour12: false });
}

const CLIENT_SENSITIVE_NAMES = [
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

const CLIENT_REDACTION_PATTERNS: Array<[RegExp, string]> = [
  [new RegExp('Bearer\\s+[A-Za-z0-9._~+/=-]{8,}', 'gi'), 'Bearer [REDACTED]'],
  [/([a-z][a-z0-9+.-]*:\/\/)([^/\s:@]+):([^/\s@]+)@/gi, '$1[REDACTED]:[REDACTED]@'],
  [
    new RegExp(`((?:${CLIENT_SENSITIVE_NAMES})\\s*[=:]\\s*)["']?[^\\s"'&,;]+["']?`, 'gi'),
    '$1[REDACTED]',
  ],
];

export function redactExecutionText(raw: string, maxLen = 600): string {
  if (!raw) return '';
  let out = raw;
  for (const [pattern, replacement] of CLIENT_REDACTION_PATTERNS) {
    out = out.replace(pattern, replacement);
  }
  out = out.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (out.length <= maxLen) return out;
  return `${out.slice(0, Math.max(0, maxLen - 3))}...`;
}

export function buildRedactedOutputSummary(
  logs: ExecutionLogLine[],
  fallback = '',
): string {
  const snippet = logs
    .slice(-8)
    .map((line) => line.text.trim())
    .filter(Boolean)
    .join('\n');
  return redactExecutionText(snippet || fallback, 600);
}

export function mergeSyncedExecutions(
  localRuns: ExecutionRun[],
  remoteRuns: SyncedExecution[],
): ExecutionRun[] {
  const byId = new Map<string, ExecutionRun>();
  for (const run of localRuns) {
    byId.set(run.id, run);
  }
  for (const remote of remoteRuns) {
    const existing = byId.get(remote.clientRunId);
    if (existing) {
      byId.set(remote.clientRunId, {
        ...existing,
        synced: true,
      });
    } else {
      byId.set(remote.clientRunId, {
        id: remote.clientRunId,
        kind: remote.kind,
        title: remote.title,
        commandOrTarget: remote.commandOrTarget,
        status: remote.status,
        startedAt: remote.startedAt,
        durationMs: remote.durationMs,
        exitCode: remote.exitCode,
        summary: remote.outputSummary || undefined,
        logs: remote.outputSummary
          ? [
              {
                timestamp: formatTimestamp(remote.startedAt),
                stream: remote.status === 'error' ? 'stderr' : 'stdout',
                text: remote.outputSummary,
              },
            ]
          : [],
        synced: true,
      });
    }
  }
  return Array.from(byId.values())
    .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))
    .slice(0, MAX_STORED_RUNS);
}
