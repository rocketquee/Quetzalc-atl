import { useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Loader2,
  RotateCcw,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import {
  formatDuration,
  formatTimestamp,
  type ExecutionRun,
  type ExecutionStatus,
} from '../../lib/executions.ts';

interface ExecutionDrawerProps {
  mode: 'drawer' | 'page';
  runs: ExecutionRun[];
  selectedRunId: string | null;
  onSelectRun: (id: string) => void;
  onClearHistory: () => void;
  onRerunTerminal?: (command: string) => void;
  onClose?: () => void;
}

const STATUS_BADGE: Record<
  ExecutionStatus,
  { label: string; classes: string; icon: typeof CheckCircle2 }
> = {
  running: {
    label: 'Running',
    classes: 'border-[#C7D2FE] bg-[#EEF0FF] text-[#4338CA]',
    icon: Loader2,
  },
  success: {
    label: 'Success',
    classes: 'border-[#BBF7D0] bg-[#ECFDF3] text-[#15803D]',
    icon: CheckCircle2,
  },
  error: {
    label: 'Error',
    classes: 'border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]',
    icon: XCircle,
  },
};

export function ExecutionDrawer({
  mode,
  runs,
  selectedRunId,
  onSelectRun,
  onClearHistory,
  onRerunTerminal,
  onClose,
}: ExecutionDrawerProps) {
  const [filter, setFilter] = useState<'all' | ExecutionStatus>('all');
  const [copied, setCopied] = useState(false);

  const filteredRuns = useMemo(
    () => (filter === 'all' ? runs : runs.filter((r) => r.status === filter)),
    [runs, filter],
  );

  const selectedRun =
    filteredRuns.find((r) => r.id === selectedRunId) ??
    runs.find((r) => r.id === selectedRunId) ??
    filteredRuns[0] ??
    null;

  async function handleCopyLogs() {
    if (!selectedRun) return;
    const text = selectedRun.logs
      .map((l) => `[${l.timestamp}] [${l.stream}] ${l.text}`)
      .join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore clipboard errors
    }
  }

  const content = (
    <div
      className={
        mode === 'page'
          ? 'mx-auto flex h-full w-full max-w-[1440px] flex-col overflow-hidden rounded-2xl border border-[#E6E8F0] bg-white'
          : 'flex h-full w-full flex-col bg-white'
      }
    >
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E6E8F0] px-4 py-3">
        <div>
          <h2 className="text-[14px] font-semibold text-[#101828]">
            Historial de ejecuciones
          </h2>
          <p className="text-[11px] text-[#667085] tabular-nums">
            {runs.length} corrida(s) guardadas localmente
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onClearHistory}
            disabled={runs.length === 0}
            className="inline-flex h-7 items-center gap-1 rounded-lg border border-[#E6E8F0] bg-white px-2 text-[11px] font-medium text-[#475467] hover:text-[#B91C1C] disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            Limpiar
          </button>
          {mode === 'drawer' && onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar historial de ejecuciones"
              className="rounded-lg p-1 text-[#667085] hover:bg-[#F7F8FB] hover:text-[#101828]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </header>

      <div className="flex items-center gap-1 border-b border-[#E6E8F0] bg-[#F7F8FB] px-3 py-2 text-[11px]">
        {(['all', 'running', 'success', 'error'] as const).map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setFilter(st)}
            className={`rounded-md px-2 py-1 font-medium capitalize transition-colors ${
              filter === st
                ? 'bg-[#635BFF] text-white'
                : 'text-[#475467] hover:bg-white hover:text-[#101828]'
            }`}
          >
            {st === 'all' ? 'Todas' : st}
          </button>
        ))}
      </div>

      <div
        className={
          mode === 'page'
            ? 'grid min-h-0 flex-1 grid-cols-1 md:grid-cols-12'
            : 'flex min-h-0 flex-1 flex-col'
        }
      >
        {/* Run List */}
        <div
          className={
            mode === 'page'
              ? 'overflow-y-auto border-b border-[#E6E8F0] md:col-span-5 md:border-r md:border-b-0'
              : 'max-h-[45%] overflow-y-auto border-b border-[#E6E8F0]'
          }
        >
          {filteredRuns.length === 0 ? (
            <div className="p-6 text-center text-[12px] text-[#667085]">
              Sin ejecuciones para este filtro.
            </div>
          ) : (
            <div className="divide-y divide-[#E6E8F0]">
              {filteredRuns.map((run) => {
                const badge = STATUS_BADGE[run.status];
                const Icon = badge.icon;
                const active = selectedRun?.id === run.id;
                return (
                  <button
                    key={run.id}
                    type="button"
                    onClick={() => onSelectRun(run.id)}
                    className={`flex w-full flex-col gap-1 px-4 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#635BFF] ${
                      active ? 'bg-[#EEF0FF]/70' : 'hover:bg-[#F7F8FB]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-[12.5px] font-medium text-[#101828]">
                        {run.title}
                      </span>
                      <span
                        className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${badge.classes}`}
                      >
                        <Icon
                          className={`h-3 w-3 ${run.status === 'running' ? 'animate-spin' : ''}`}
                          aria-hidden="true"
                        />
                        {badge.label}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[11px] text-[#667085]">
                      <span className="capitalize">{run.kind}</span>
                      <span className="inline-flex items-center gap-2 font-mono tabular-nums">
                        <span className="inline-flex items-center gap-0.5">
                          <Clock className="h-3 w-3" aria-hidden="true" />
                          {formatDuration(run.durationMs)}
                        </span>
                        <span>{formatTimestamp(run.startedAt)}</span>
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Log Viewer */}
        <div
          className={
            mode === 'page'
              ? 'flex min-h-0 flex-col md:col-span-7'
              : 'flex min-h-0 flex-1 flex-col'
          }
        >
          {selectedRun ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E6E8F0] px-4 py-2.5">
                <div className="min-w-0">
                  <div className="truncate font-mono text-[11px] font-medium text-[#101828]">
                    {selectedRun.commandOrTarget}
                  </div>
                  <div className="text-[11px] text-[#667085]">
                    {selectedRun.cwd ? `CWD: ${selectedRun.cwd} · ` : ''}
                    {selectedRun.summary ??
                      (selectedRun.exitCode !== null && selectedRun.exitCode !== undefined
                        ? `exit ${selectedRun.exitCode}`
                        : 'En curso')}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  {selectedRun.kind === 'terminal' && onRerunTerminal && (
                    <button
                      type="button"
                      onClick={() => onRerunTerminal(selectedRun.commandOrTarget)}
                      className="inline-flex h-7 items-center gap-1 rounded-lg border border-[#E6E8F0] bg-white px-2 text-[11px] font-medium text-[#101828] hover:border-[#635BFF]"
                    >
                      <RotateCcw className="h-3 w-3" aria-hidden="true" />
                      Re-ejecutar
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleCopyLogs()}
                    className="inline-flex h-7 items-center gap-1 rounded-lg border border-[#E6E8F0] bg-white px-2 text-[11px] font-medium text-[#101828] hover:border-[#635BFF]"
                  >
                    {copied ? (
                      <Check className="h-3 w-3 text-[#15803D]" aria-hidden="true" />
                    ) : (
                      <Copy className="h-3 w-3" aria-hidden="true" />
                    )}
                    {copied ? 'Copiado' : 'Copiar logs'}
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto bg-[#0E1118] p-3.5 font-mono text-[11.5px] leading-5 text-[#E6ECF5]">
                {selectedRun.logs.length === 0 ? (
                  <div className="text-[#7E889E]">Sin líneas registradas.</div>
                ) : (
                  selectedRun.logs.map((line, idx) => (
                    <div
                      key={`${line.timestamp}-${idx}`}
                      className={`flex gap-2.5 whitespace-pre-wrap break-words ${
                        line.stream === 'stderr'
                          ? 'text-[#FCA5A5]'
                          : line.stream === 'system'
                            ? 'text-[#A5A1FF]'
                            : 'text-[#E6ECF5]'
                      }`}
                    >
                      <span className="shrink-0 select-none text-[10.5px] text-[#6E7891] tabular-nums">
                        {line.timestamp}
                      </span>
                      <span className="min-w-0 flex-1">{line.text}</span>
                    </div>
                  ))
                )}
              </div>
            </>
          ) : (
            <div className="flex flex-1 items-center justify-center p-6 text-[12px] text-[#667085]">
              Selecciona una ejecución para ver sus logs completos.
            </div>
          )}
        </div>
      </div>
    </div>
  );

  if (mode === 'page') {
    return (
      <div className="qtz-enter h-full overflow-hidden bg-[#F7F8FB] p-6">
        {content}
      </div>
    );
  }

  return (
    <aside className="flex h-full w-96 shrink-0 flex-col border-l border-[#E6E8F0] bg-white">
      {content}
    </aside>
  );
}
