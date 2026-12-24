import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  FolderOpen,
  Loader2,
  Play,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import {
  detectDestructiveCommand,
  execTerminalCommand,
  getDefaultCwd,
  subscribeTerminalOutput,
} from '../../lib/desktop-runtime.ts';
import { isTauriRuntime } from '../../lib/keychain.ts';
import {
  nowTimeLabel,
  type ExecutionLogLine,
  type ExecutionRun,
} from '../../lib/executions.ts';

interface TerminalPanelProps {
  mode: 'page' | 'dock';
  cwd: string;
  onCwdChange: (next: string) => void;
  onRunStart: (run: ExecutionRun) => void;
  onRunAppendLog: (runId: string, line: ExecutionLogLine) => void;
  onRunFinish: (
    runId: string,
    patch: Partial<Pick<ExecutionRun, 'status' | 'durationMs' | 'exitCode' | 'summary'>>,
  ) => void;
  onClose?: () => void;
  pendingCommand?: string | null;
  onPendingCommandConsumed?: () => void;
}

const SAFE_PRESETS = ['git status', 'git branch', 'node -v', 'pnpm --version'];
const WEB_PRESETS = ['help', 'pwd', 'skills', 'status'];

export function TerminalPanel({
  mode,
  cwd,
  onCwdChange,
  onRunStart,
  onRunAppendLog,
  onRunFinish,
  onClose,
  pendingCommand,
  onPendingCommandConsumed,
}: TerminalPanelProps) {
  const native = isTauriRuntime();
  const [commandInput, setCommandInput] = useState('');
  const [running, setRunning] = useState(false);
  const [copied, setCopied] = useState(false);
  const [lines, setLines] = useState<ExecutionLogLine[]>([
    {
      timestamp: nowTimeLabel(),
      stream: 'system',
      text: native
        ? 'Shell nativa powershell.exe lista. Los comandos destructivos requieren confirmación explícita.'
        : 'Modo vista previa web: powershell.exe requiere la app de escritorio Tauri v2 (.exe/.msi). Prueba help, pwd, skills o status.',
    },
  ]);
  const [confirmState, setConfirmState] = useState<{
    command: string;
    reason: string;
  } | null>(null);

  const activeRunIdRef = useRef<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!cwd) {
      void getDefaultCwd().then(onCwdChange).catch(() => {});
    }
  }, [cwd, onCwdChange]);

  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | undefined;
    void subscribeTerminalOutput((chunk) => {
      if (!active) return;
      const line: ExecutionLogLine = {
        timestamp: nowTimeLabel(),
        stream: chunk.stream,
        text: chunk.line,
      };
      setLines((prev) => [...prev, line].slice(-400));
      if (activeRunIdRef.current && chunk.runId === activeRunIdRef.current) {
        onRunAppendLog(chunk.runId, line);
      }
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      active = false;
      unlisten?.();
    };
  }, [onRunAppendLog]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [lines]);

  useEffect(() => {
    if (pendingCommand && pendingCommand.trim().length > 0) {
      setCommandInput(pendingCommand);
      onPendingCommandConsumed?.();
    }
  }, [pendingCommand, onPendingCommandConsumed]);

  async function execute(rawCommand: string, allowDestructive = false) {
    const trimmed = rawCommand.trim();
    if (!trimmed || running) return;

    const riskReason = detectDestructiveCommand(trimmed);
    if (riskReason && !allowDestructive) {
      setConfirmState({ command: trimmed, reason: riskReason });
      return;
    }

    const runId = `term-${Date.now()}`;
    activeRunIdRef.current = runId;
    setRunning(true);
    setCommandInput('');
    setConfirmState(null);

    const promptLine: ExecutionLogLine = {
      timestamp: nowTimeLabel(),
      stream: 'system',
      text: `PS ${cwd || '.'}> ${trimmed}`,
    };
    setLines((prev) => [...prev, promptLine].slice(-400));

    const newRun: ExecutionRun = {
      id: runId,
      kind: 'terminal',
      title: trimmed.length > 64 ? `${trimmed.slice(0, 61)}...` : trimmed,
      commandOrTarget: trimmed,
      cwd,
      status: 'running',
      startedAt: new Date().toISOString(),
      durationMs: 0,
      exitCode: null,
      logs: [promptLine],
    };
    onRunStart(newRun);

    try {
      const result = await execTerminalCommand({
        runId,
        command: trimmed,
        cwd,
        allowDestructive,
        onPreviewChunk: (chunk) => {
          const previewLine: ExecutionLogLine = {
            timestamp: nowTimeLabel(),
            stream: chunk.stream,
            text: chunk.line,
          };
          setLines((prev) => [...prev, previewLine].slice(-400));
          onRunAppendLog(runId, previewLine);
        },
      });

      const status = result.timedOut || result.exitCode !== 0 ? 'error' : 'success';
      const footerLine: ExecutionLogLine = {
        timestamp: nowTimeLabel(),
        stream: status === 'success' ? 'system' : 'stderr',
        text: result.timedOut
          ? 'Proceso detenido por timeout (120 s).'
          : `Finalizado (exit ${result.exitCode}) · ${result.durationMs} ms`,
      };
      setLines((prev) => [...prev, footerLine].slice(-400));
      onRunAppendLog(runId, footerLine);
      onRunFinish(runId, {
        status,
        durationMs: result.durationMs,
        exitCode: result.exitCode,
        summary: result.timedOut
          ? 'Timeout después de 120 s'
          : `exit ${result.exitCode}`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error ejecutando comando';
      if (msg.startsWith('CONFIRMATION_REQUIRED:')) {
        const reason = msg.replace('CONFIRMATION_REQUIRED:', '');
        setConfirmState({ command: trimmed, reason });
        onRunFinish(runId, {
          status: 'error',
          durationMs: 0,
          exitCode: null,
          summary: 'Bloqueado esperando confirmación',
        });
      } else {
        const errLine: ExecutionLogLine = {
          timestamp: nowTimeLabel(),
          stream: 'stderr',
          text: msg,
        };
        setLines((prev) => [...prev, errLine].slice(-400));
        onRunAppendLog(runId, errLine);
        onRunFinish(runId, {
          status: 'error',
          durationMs: 0,
          exitCode: -1,
          summary: msg,
        });
      }
    } finally {
      activeRunIdRef.current = null;
      setRunning(false);
    }
  }

  async function handleCopyBuffer() {
    const text = lines.map((l) => `[${l.timestamp}] ${l.text}`).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore clipboard errors
    }
  }

  const presets = native ? SAFE_PRESETS : WEB_PRESETS;

  return (
    <div
      className={
        mode === 'page'
          ? 'qtz-enter flex h-full flex-col bg-[#F7F8FB] p-6'
          : 'flex h-72 shrink-0 flex-col border-t border-[#E6E8F0] bg-[#0E1118]'
      }
    >
      <div
        className={
          mode === 'page'
            ? 'mx-auto flex h-full w-full max-w-[1440px] flex-col overflow-hidden rounded-2xl border border-[#E6E8F0] bg-[#0E1118]'
            : 'flex h-full flex-col'
        }
      >
        {/* Terminal Header */}
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#141824] px-3.5 py-2 text-[#F3F5FA]">
          <div className="flex min-w-0 items-center gap-2.5">
            <Terminal className="h-4 w-4 shrink-0 text-[#A5A1FF]" strokeWidth={1.6} aria-hidden="true" />
            <span className="text-[12px] font-medium">
              {native ? 'Terminal (powershell.exe)' : 'Terminal (Vista previa web)'}
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                running
                  ? 'bg-[#635BFF]/20 text-[#C7D2FE]'
                  : native
                    ? 'bg-[#15803D]/25 text-[#86EFAC]'
                    : 'bg-[#B45309]/25 text-[#FDE68A]'
              }`}
            >
              {running ? 'Running' : native ? 'Native ready' : 'Web preview'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <label className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#0E1118] px-2 py-1 text-[11px] text-[#9AA3B5]">
              <FolderOpen className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="sr-only">Directorio de trabajo (CWD)</span>
              <input
                type="text"
                value={cwd}
                onChange={(e) => onCwdChange(e.target.value)}
                placeholder="CWD"
                className="w-44 bg-transparent font-mono text-[11px] text-[#F3F5FA] focus:outline-none sm:w-56"
              />
            </label>

            <button
              type="button"
              onClick={() => void handleCopyBuffer()}
              title="Copiar salida"
              className="inline-flex h-7 items-center gap-1 rounded-lg border border-white/10 bg-[#1C2233] px-2 text-[11px] text-[#F3F5FA] transition-colors hover:bg-[#273047] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF]"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-[#86EFAC]" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {copied ? 'Copiado' : 'Copiar'}
            </button>

            <button
              type="button"
              onClick={() => setLines([])}
              title="Limpiar buffer"
              className="inline-flex h-7 items-center gap-1 rounded-lg border border-white/10 bg-[#1C2233] px-2 text-[11px] text-[#F3F5FA] transition-colors hover:bg-[#273047] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF]"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Limpiar
            </button>

            {mode === 'dock' && onClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Cerrar terminal acoplable"
                className="rounded-lg p-1 text-[#9AA3B5] hover:bg-[#1C2233] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </header>

        {/* Output Buffer */}
        <div
          ref={scrollRef}
          className="flex-1 overflow-y-auto px-4 py-3 font-mono text-[12px] leading-5 text-[#E6ECF5]"
        >
          {lines.length === 0 ? (
            <div className="text-[#7E889E]">Buffer vacío.</div>
          ) : (
            lines.map((entry, idx) => (
              <div
                key={`${entry.timestamp}-${idx}`}
                className={`flex gap-3 whitespace-pre-wrap break-words ${
                  entry.stream === 'stderr'
                    ? 'text-[#FCA5A5]'
                    : entry.stream === 'system'
                      ? 'text-[#A5A1FF]'
                      : 'text-[#E6ECF5]'
                }`}
              >
                <span className="shrink-0 select-none text-[11px] text-[#6E7891] tabular-nums">
                  {entry.timestamp}
                </span>
                <span className="min-w-0 flex-1">{entry.text}</span>
              </div>
            ))
          )}
        </div>

        {/* Safe presets + command composer */}
        <div className="space-y-2 border-t border-white/10 bg-[#141824] px-3.5 py-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-[#9AA3B5]">Rápidos:</span>
            {presets.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => void execute(preset)}
                disabled={running}
                className="rounded-md border border-white/10 bg-[#0E1118] px-2 py-0.5 font-mono text-[11px] text-[#C7D2FE] transition-colors hover:border-[#635BFF] hover:text-white disabled:opacity-50"
              >
                {preset}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void execute(commandInput);
            }}
            className="flex items-center gap-2"
          >
            <div className="flex flex-1 items-center gap-2 rounded-lg border border-white/10 bg-[#0E1118] px-3 py-1.5 focus-within:border-[#635BFF]">
              <span className="font-mono text-[12px] text-[#A5A1FF]">PS&gt;</span>
              <input
                type="text"
                value={commandInput}
                onChange={(e) => setCommandInput(e.target.value)}
                disabled={running}
                placeholder={
                  native
                    ? 'Escribe un comando de PowerShell...'
                    : 'help, pwd, skills o status'
                }
                aria-label="Comando de terminal"
                className="w-full bg-transparent font-mono text-[12px] text-[#F3F5FA] placeholder-[#6E7891] focus:outline-none disabled:opacity-60"
              />
            </div>
            <button
              type="submit"
              disabled={running || commandInput.trim().length === 0}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#635BFF] px-3 text-[12px] font-medium text-white transition-colors hover:bg-[#5248F5] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF]"
            >
              {running ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              Ejecutar
            </button>
          </form>
        </div>
      </div>

      {/* Destructive Command Confirmation Modal */}
      {confirmState && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#101828]/45 p-6">
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="qtz-confirm-cmd-title"
            className="w-full max-w-md rounded-2xl border border-[#E6E8F0] bg-white p-5 shadow-[0_16px_40px_rgba(16,24,40,0.18)]"
          >
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#FEF2F2] text-[#B91C1C]">
                <AlertTriangle className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="space-y-1">
                <h3
                  id="qtz-confirm-cmd-title"
                  className="text-[15px] font-semibold text-[#101828]"
                >
                  Confirmar comando destructivo
                </h3>
                <p className="text-[12px] text-[#475467]">
                  {confirmState.reason}. Revisa el comando exacto antes de continuar.
                </p>
              </div>
            </div>

            <pre className="mt-4 overflow-x-auto rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3 font-mono text-[11px] text-[#991B1B]">
              {confirmState.command}
            </pre>

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmState(null)}
                className="rounded-lg border border-[#E6E8F0] bg-white px-3.5 py-1.5 text-[12px] font-medium text-[#101828] hover:bg-[#F7F8FB]"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void execute(confirmState.command, true)}
                className="rounded-lg bg-[#B91C1C] px-3.5 py-1.5 text-[12px] font-medium text-white hover:bg-[#991B1B]"
              >
                Confirmar y ejecutar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
