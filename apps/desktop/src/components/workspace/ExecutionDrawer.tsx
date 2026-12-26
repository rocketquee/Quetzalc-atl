import { useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  Cloud,
  Copy,
  Loader2,
  RotateCcw,
  Terminal,
  Trash2,
  Wrench,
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
  onOpenSkills?: () => void;
  onClose?: () => void;
}

const STATUS_BADGE: Record<
  ExecutionStatus,
  { label: string; classes: string; icon: typeof CheckCircle2 }
> = {
  running: {
    label: 'Running',
    classes: 'border-[#A5F3FC] bg-[#ECFEFF] text-[#0E7490]',
    icon: Loader2,
  },
  success: {
    label: 'Success',
    classes: 'border-[#99F6E4] bg-[#F0FDFA] text-[#0F766E]',
    icon: CheckCircle2,
  },
  error: {
    label: 'Error',
    classes: 'border-[#FECDD3] bg-[#FFF1F2] text-[#BE123C]',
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
  onOpenSkills,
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
          ? 'qtz-glass-card mx-auto flex h-full w-full max-w-[1440px] flex-col overflow-hidden rounded-2xl'
          : 'flex h-full w-full flex-col bg-white'
      }
    >
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCE4E2]/80 px-5 py-3.5">
        <div>
          <h2 className="font-display text-[15px] font-semibold text-[#0F1C20]">
            Historial de ejecuciones
          </h2>
          <p className="text-[11px] text-[#647980] tabular-nums">
            {runs.length} corrida(s) registradas localmente
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onClearHistory}
            disabled={runs.length === 0}
            className="inline-flex h-8 items-center gap-1 rounded-xl border border-[#DCE4E2] bg-white px-2.5 text-[11.5px] font-medium text-[#43565C] hover:text-[#BE123C] disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            Limpiar
          </button>
          {mode === 'drawer' && onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar historial de ejecuciones"
              className="rounded-lg p-1 text-[#647980] hover:bg-[#F4F7F6] hover:text-[#0F1C20]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </header>

      <div className="flex items-center gap-1 border-b border-[#DCE4E2]/80 bg-[#F4F7F6]/70 px-4 py-2 text-[11.5px]">
        {(['all', 'running', 'success', 'error'] as const).map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setFilter(st)}
            className={`rounded-lg px-2.5 py-1 font-medium capitalize transition-colors ${
              filter === st
                ? 'bg-[#0D9488] text-white'
                : 'text-[#43565C] hover:bg-white hover:text-[#0F1C20]'
            }`}
          >
            {st === 'all' ? 'Todas' : st}
          </button>
        ))}
      </div>

      {runs.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-5 p-8 text-center">
          <div>
            <h3 className="font-display text-[17px] font-semibold text-[#0F1C20]">
              Lanza tu primera ejecución en 1 clic
            </h3>
            <p className="mt-1 max-w-md text-[12.5px] text-[#43565C]">
              Los comandos de Terminal y ejecuciones de Skills guardarán su salida completa y duración aquí.
            </p>
          </div>
          <div className="grid w-full max-w-xl gap-3 sm:grid-cols-3">
            <button
              type="button"
              onClick={() => onRerunTerminal?.('git status')}
              className="flex flex-col items-center gap-2 rounded-xl border border-[#DCE4E2] bg-white p-4 text-[12px] font-medium text-[#0F1C20] transition-all hover:-translate-y-0.5 hover:border-[#0D9488]"
            >
              <Terminal className="h-5 w-5 text-[#0D9488]" aria-hidden="true" />
              <code className="font-mono text-[11px]">git status</code>
            </button>
            <button
              type="button"
              onClick={() => onRerunTerminal?.('node -v')}
              className="flex flex-col items-center gap-2 rounded-xl border border-[#DCE4E2] bg-white p-4 text-[12px] font-medium text-[#0F1C20] transition-all hover:-translate-y-0.5 hover:border-[#06B6D4]"
            >
              <Terminal className="h-5 w-5 text-[#06B6D4]" aria-hidden="true" />
              <code className="font-mono text-[11px]">node -v</code>
            </button>
            <button
              type="button"
              onClick={() => onOpenSkills?.()}
              className="flex flex-col items-center gap-2 rounded-xl border border-[#DCE4E2] bg-white p-4 text-[12px] font-medium text-[#0F1C20] transition-all hover:-translate-y-0.5 hover:border-[#F59E0B]"
            >
              <Wrench className="h-5 w-5 text-[#D97706]" aria-hidden="true" />
              <span>Abrir Skills</span>
            </button>
          </div>
        </div>
      ) : (
        <div
          className={
            mode === 'page'
              ? 'grid min-h-0 flex-1 grid-cols-1 md:grid-cols-12'
              : 'flex min-h-0 flex-1 flex-col'
          }
        >
          <div
            className={
              mode === 'page'
                ? 'overflow-y-auto border-b border-[#DCE4E2] md:col-span-5 md:border-r md:border-b-0'
                : 'max-h-[45%] overflow-y-auto border-b border-[#DCE4E2]'
            }
          >
            <div className="divide-y divide-[#DCE4E2]/70">
              {filteredRuns.map((run) => {
                const badge = STATUS_BADGE[run.status];
                const Icon = badge.icon;
                const active = selectedRun?.id === run.id;
                return (
                  <button
                    key={run.id}
                    type="button"
                    onClick={() => onSelectRun(run.id)}
                    className={`flex w-full flex-col gap-1 px-4 py-3 text-left transition-colors ${
                      active ? 'bg-[#F0FDFA]' : 'hover:bg-[#F4F7F6]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-[12.5px] font-medium text-[#0F1C20]">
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
                    <div className="flex items-center justify-between gap-2 text-[11px] text-[#647980]">
                      <span className="inline-flex items-center gap-1.5 capitalize">
                        <span>{run.kind}</span>
                        {run.synced ? (
                          <span
                            title="Sincronizado en la nube"
                            className="inline-flex items-center gap-0.5 rounded bg-[#F0FDFA] px-1.5 py-0.5 text-[9.5px] font-medium normal-case text-[#0F766E]"
                          >
                            <Cloud className="h-2.5 w-2.5" aria-hidden="true" />
                            Cloud
                          </span>
                        ) : (
                          <span className="rounded bg-[#EBF1EF] px-1.5 py-0.5 text-[9.5px] font-medium normal-case text-[#647980]">
                            Local
                          </span>
                        )}
                      </span>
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
          </div>

          <div
            className={
              mode === 'page'
                ? 'flex min-h-0 flex-col md:col-span-7'
                : 'flex min-h-0 flex-1 flex-col'
            }
          >
            {selectedRun ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCE4E2] px-4 py-2.5">
                  <div className="min-w-0">
                    <div className="truncate font-mono text-[11px] font-medium text-[#0F1C20]">
                      {selectedRun.commandOrTarget}
                    </div>
                    <div className="text-[11px] text-[#647980]">
                      {selectedRun.cwd ? `CWD: ${selectedRun.cwd} · ` : ''}
                      {selectedRun.summary ??
                        (selectedRun.exitCode !== null &&
                        selectedRun.exitCode !== undefined
                          ? `exit ${selectedRun.exitCode}`
                          : 'En curso')}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {selectedRun.kind === 'terminal' && onRerunTerminal && (
                      <button
                        type="button"
                        onClick={() => onRerunTerminal(selectedRun.commandOrTarget)}
                        className="inline-flex h-7 items-center gap-1 rounded-lg border border-[#DCE4E2] bg-white px-2 text-[11px] font-medium text-[#0F1C20] hover:border-[#0D9488]"
                      >
                        <RotateCcw className="h-3 w-3" aria-hidden="true" />
                        Re-ejecutar
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleCopyLogs()}
                      className="inline-flex h-7 items-center gap-1 rounded-lg border border-[#DCE4E2] bg-white px-2 text-[11px] font-medium text-[#0F1C20] hover:border-[#0D9488]"
                    >
                      {copied ? (
                        <Check className="h-3 w-3 text-[#0F766E]" aria-hidden="true" />
                      ) : (
                        <Copy className="h-3 w-3" aria-hidden="true" />
                      )}
                      {copied ? 'Copiado' : 'Copiar logs'}
                    </button>
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto bg-[#0B1215] p-3.5 font-mono text-[11.5px] leading-5 text-[#E6F1F0]">
                  {selectedRun.logs.length === 0 ? (
                    <div className="text-[#768E93]">Sin líneas registradas.</div>
                  ) : (
                    selectedRun.logs.map((line, idx) => (
                      <div
                        key={`${line.timestamp}-${idx}`}
                        className={`flex gap-2.5 whitespace-pre-wrap break-words ${
                          line.stream === 'stderr'
                            ? 'text-[#FDA4AF]'
                            : line.stream === 'system'
                              ? 'text-[#22D3EE]'
                              : 'text-[#E6F1F0]'
                        }`}
                      >
                        <span className="shrink-0 select-none text-[10.5px] text-[#647980] tabular-nums">
                          {line.timestamp}
                        </span>
                        <span className="min-w-0 flex-1">{line.text}</span>
                      </div>
                    ))
                  )}
                </div>
              </>
            ) : (
              <div className="flex flex-1 items-center justify-center p-6 text-[12px] text-[#647980]">
                Selecciona una ejecución para ver sus logs completos.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );

  if (mode === 'page') {
    return <div className="qtz-enter h-full overflow-hidden p-6">{content}</div>;
  }

  return (
    <aside className="flex h-full w-96 shrink-0 flex-col border-l border-[#DCE4E2] bg-white">
      {content}
    </aside>
  );
}
