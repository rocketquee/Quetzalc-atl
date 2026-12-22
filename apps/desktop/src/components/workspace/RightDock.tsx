import {
  Activity,
  GitCompare,
  PanelRightClose,
  ShieldAlert,
  Terminal,
} from 'lucide-react';
import type { ApiLogEntry } from '../../lib/api.ts';

export type DockTab = 'logs' | 'tasks' | 'diff';

export interface BackgroundTaskItem {
  id: string;
  label: string;
  meta: string;
  status: 'running' | 'done' | 'idle';
}

export interface DiffFilePreview {
  path: string;
  protectedPath?: boolean;
  lines: Array<{ type: 'ctx' | 'add' | 'del'; text: string }>;
}

interface RightDockProps {
  activeTab: DockTab;
  onTabChange: (tab: DockTab) => void;
  onClose: () => void;
  logs: ApiLogEntry[];
  backgroundTasks: BackgroundTaskItem[];
  diffFiles: DiffFilePreview[];
  selectedDiffPath: string;
  onSelectDiffPath: (path: string) => void;
  diffBranchName?: string;
  diffHeadSha?: string;
}

export function RightDock({
  activeTab,
  onTabChange,
  onClose,
  logs,
  backgroundTasks,
  diffFiles,
  selectedDiffPath,
  onSelectDiffPath,
  diffBranchName,
  diffHeadSha,
}: RightDockProps) {
  const activeDiff =
    diffFiles.find((f) => f.path === selectedDiffPath) ?? diffFiles[0] ?? null;

  return (
    <aside className="flex w-80 shrink-0 flex-col overflow-hidden border-l border-[var(--border-default)] bg-[var(--surface-canvas)]">
      <header className="flex h-11 shrink-0 items-center justify-between border-b border-[var(--border-default)] bg-[var(--surface-subtle)] px-2">
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => onTabChange('logs')}
            className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
              activeTab === 'logs'
                ? 'bg-[var(--surface-canvas)] text-[var(--text-primary)] shadow-[inset_0_0_0_1px_var(--border-default)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Terminal className="h-3 w-3" />
            Logs
          </button>
          <button
            type="button"
            onClick={() => onTabChange('tasks')}
            className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
              activeTab === 'tasks'
                ? 'bg-[var(--surface-canvas)] text-[var(--text-primary)] shadow-[inset_0_0_0_1px_var(--border-default)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Activity className="h-3 w-3" />
            Tasks
          </button>
          <button
            type="button"
            onClick={() => onTabChange('diff')}
            className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
              activeTab === 'diff'
                ? 'bg-[var(--surface-canvas)] text-[var(--text-primary)] shadow-[inset_0_0_0_1px_var(--border-default)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <GitCompare className="h-3 w-3" />
            Diff
          </button>
        </div>

        <button
          type="button"
          onClick={onClose}
          title="Ocultar panel derecho"
          className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--surface-canvas)] hover:text-[var(--text-primary)]"
        >
          <PanelRightClose className="h-3.5 w-3.5" />
        </button>
      </header>

      <div className="flex-1 overflow-x-hidden overflow-y-auto">
        {activeTab === 'logs' && (
          <div className="divide-y divide-[var(--border-default)] font-mono text-[11px]">
            {logs.length === 0 ? (
              <div className="p-4 text-[var(--text-secondary)]">
                Sin eventos aún. Las llamadas al Control Plane aparecerán aquí.
              </div>
            ) : (
              logs.map((entry) => {
                const isOk = typeof entry.status === 'number' && entry.status < 400;
                return (
                  <div
                    key={entry.id}
                    className="min-w-0 space-y-0.5 overflow-hidden px-3 py-2 hover:bg-[var(--surface-subtle)]"
                  >
                    <div className="flex min-w-0 items-center justify-between gap-2">
                      <span className="shrink-0 text-[10px] text-[var(--text-secondary)] tabular-nums">
                        {entry.timestamp}
                      </span>
                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                          isOk
                            ? 'bg-[var(--status-pass-bg)] text-[var(--status-pass)]'
                            : 'bg-[var(--status-fail-bg)] text-[var(--status-fail)]'
                        }`}
                      >
                        {entry.status} · {entry.durationMs}ms
                      </span>
                    </div>
                    <div className="min-w-0 truncate text-[var(--text-primary)]">
                      <span className="mr-1.5 font-semibold text-[var(--accent-primary)]">
                        {entry.method}
                      </span>
                      {entry.path}
                    </div>
                    {entry.note && (
                      <div className="text-[10px] text-[var(--status-warn-text)]">
                        {entry.note}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}

        {activeTab === 'tasks' && (
          <div className="space-y-2 p-3">
            {backgroundTasks.map((t) => (
              <div
                key={t.id}
                className="rounded-lg border border-[var(--border-default)] bg-[var(--surface-subtle)] p-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-medium text-[var(--text-primary)]">
                    {t.label}
                  </span>
                  <span
                    className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                      t.status === 'running'
                        ? 'bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                        : t.status === 'done'
                          ? 'bg-[var(--status-pass-bg)] text-[var(--status-pass)]'
                          : 'bg-[var(--surface-canvas)] text-[var(--text-secondary)] border border-[var(--border-default)]'
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        t.status === 'running'
                          ? 'bg-[var(--accent-primary)]'
                          : t.status === 'done'
                            ? 'bg-[var(--status-pass)]'
                            : 'bg-[var(--text-muted)]'
                      }`}
                    />
                    {t.status === 'running'
                      ? 'Running'
                      : t.status === 'done'
                        ? 'Done'
                        : 'Idle'}
                  </span>
                </div>
                <div className="mt-1 font-mono text-[10px] text-[var(--text-secondary)]">
                  {t.meta}
                </div>
              </div>
            ))}
          </div>
        )}

        {activeTab === 'diff' && (
          <div className="flex h-full flex-col">
            <div className="space-y-2 border-b border-[var(--border-default)] bg-[var(--surface-subtle)] p-3">
              {(diffBranchName || diffHeadSha) && (
                <div className="flex items-center justify-between gap-2 font-mono text-[10px] text-[var(--text-secondary)]">
                  <span className="truncate">{diffBranchName ?? 'ai/proposal'}</span>
                  {diffHeadSha && (
                    <span className="shrink-0 rounded border border-[var(--border-default)] bg-[var(--surface-canvas)] px-1.5 py-0.5 text-[var(--text-primary)] tabular-nums">
                      {diffHeadSha.slice(0, 7)}
                    </span>
                  )}
                </div>
              )}
              <div className="flex flex-wrap gap-1">
                {diffFiles.map((file) => {
                  const short = file.path.split('/').pop() ?? file.path;
                  const active = activeDiff?.path === file.path;
                  return (
                    <button
                      key={file.path}
                      type="button"
                      onClick={() => onSelectDiffPath(file.path)}
                      className={`rounded border px-2 py-0.5 font-mono text-[10px] transition-colors ${
                        active
                          ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                          : 'border-[var(--border-default)] bg-[var(--surface-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {short}
                    </button>
                  );
                })}
              </div>

              {activeDiff && (
                <div className="flex items-center justify-between gap-2">
                  <code className="truncate font-mono text-[10px] text-[var(--text-primary)]">
                    {activeDiff.path}
                  </code>
                  {activeDiff.protectedPath && (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded border border-[var(--status-fail-border)] bg-[var(--status-fail-bg)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--status-fail)]">
                      <ShieldAlert className="h-2.5 w-2.5" />
                      Protegido
                    </span>
                  )}
                </div>
              )}
            </div>

            {activeDiff ? (
              <div className="flex-1 overflow-x-hidden overflow-y-auto font-mono text-[10.5px] leading-5">
                {activeDiff.lines.map((line, idx) => (
                  <div
                    key={idx}
                    className={`flex min-w-0 gap-1.5 px-2.5 ${
                      line.type === 'add'
                        ? 'bg-[var(--status-pass-bg)] text-[var(--status-pass)]'
                        : line.type === 'del'
                          ? 'bg-[var(--status-fail-bg)] text-[var(--status-fail)]'
                          : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    <span className="w-4 shrink-0 select-none text-right text-[10px] opacity-60 tabular-nums">
                      {idx + 1}
                    </span>
                    <span className="w-2.5 shrink-0 select-none">
                      {line.type === 'add' ? '+' : line.type === 'del' ? '-' : ' '}
                    </span>
                    <span className="min-w-0 flex-1 whitespace-pre-wrap break-all">
                      {line.text}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-4 text-xs text-[var(--text-secondary)]">
                Selecciona un archivo o pulsa Review para inspeccionar el diff.
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
