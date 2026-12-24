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
