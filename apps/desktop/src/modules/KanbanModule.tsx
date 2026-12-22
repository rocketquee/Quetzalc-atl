import { useState } from 'react';
import { CalendarDays, GitPullRequest, Plus, X } from 'lucide-react';
import type { KanbanColumn, KanbanPriority, KanbanTask } from '@quetzalcoatl/contracts';
import { api } from '../lib/api.ts';

interface Props {
  workspaceId: string;
  token: string;
  tasks: KanbanTask[];
  onTasksChange: (tasks: KanbanTask[]) => void;
}

const COLUMNS: Array<{ id: KanbanColumn; label: string; dot: string }> = [
  { id: 'todo', label: 'Por hacer', dot: 'bg-[var(--text-muted)]' },
  { id: 'in_progress', label: 'En progreso', dot: 'bg-[var(--accent-primary)]' },
  { id: 'in_audit', label: 'En auditoría', dot: 'bg-[var(--status-warn)]' },
  { id: 'done', label: 'Hecho', dot: 'bg-[var(--status-pass)]' },
];

export function KanbanModule({ workspaceId, token, tasks, onTasksChange }: Props) {
  const [showComposer, setShowComposer] = useState(false);
  const [title, setTitle] = useState('');
  const [priority, setPriority] = useState<KanbanPriority>('medium');
  const [dueDate, setDueDate] = useState('');
  const [labelsInput, setLabelsInput] = useState('');
  const [saving, setSaving] = useState(false);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    try {
      const labels = labelsInput
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const { task } = await api.createTask(workspaceId, token, {
        title: title.trim(),
        column: 'todo',
        priority,
        labels,
        dueDate: dueDate || null,
      });
      onTasksChange([...tasks, task]);
      setTitle('');
      setLabelsInput('');
      setDueDate('');
      setShowComposer(false);
    } finally {
      setSaving(false);
    }
  }

  async function moveTask(taskId: string, column: KanbanColumn) {
    const { task } = await api.updateTask(workspaceId, taskId, token, { column });
    onTasksChange(tasks.map((t) => (t.id === taskId ? task : t)));
  }

  return (
    <div className="h-full overflow-y-auto px-6 py-5">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold text-[var(--text-primary)]">
              Tablero / Tareas
            </h1>
            <p className="text-xs text-[var(--text-secondary)]">
              Flujo Kanban sincronizado con fechas del Calendario y referencias a ChangeSets.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowComposer((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--button-primary-bg)] px-3 py-1.5 text-xs font-medium text-white hover:bg-[var(--button-primary-hover)]"
          >
            {showComposer ? (
              <>
                <X className="h-3.5 w-3.5" />
                Cerrar
              </>
            ) : (
              <>
                <Plus className="h-3.5 w-3.5" />
                Nueva tarea
              </>
            )}
          </button>
        </div>

        {showComposer && (
          <form
            onSubmit={handleCreate}
            className="flex flex-wrap items-end gap-2.5 rounded-xl border border-[var(--border-default)] bg-[var(--surface-subtle)] p-3"
          >
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Título de la tarea…"
              autoFocus
              className="min-w-[200px] flex-1 rounded-lg border border-[var(--border-default)] bg-[var(--surface-canvas)] px-3 py-1.5 text-xs focus:border-[var(--accent-primary)] focus:outline-none"
            />
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value as KanbanPriority)}
              className="rounded-lg border border-[var(--border-default)] bg-[var(--surface-canvas)] px-2.5 py-1.5 text-xs"
            >
              <option value="low">Baja</option>
              <option value="medium">Media</option>
              <option value="high">Alta</option>
            </select>
            <input
              type="text"
              value={labelsInput}
              onChange={(e) => setLabelsInput(e.target.value)}
              placeholder="etiquetas"
              className="w-28 rounded-lg border border-[var(--border-default)] bg-[var(--surface-canvas)] px-2.5 py-1.5 text-xs"
            />
            <input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="rounded-lg border border-[var(--border-default)] bg-[var(--surface-canvas)] px-2.5 py-1.5 text-xs"
            />
            <button
              type="submit"
              disabled={saving || !title.trim()}
              className="rounded-lg bg-[var(--button-primary-bg)] px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
            >
              Crear
            </button>
          </form>
        )}

        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          {COLUMNS.map((col) => {
            const colTasks = tasks.filter((t) => t.column === col.id);
            return (
              <section
                key={col.id}
                className="flex min-h-[420px] flex-col gap-2.5 rounded-xl border border-[var(--border-default)] bg-[var(--surface-subtle)] p-2.5"
              >
                <header className="flex items-center justify-between px-1 py-0.5">
                  <div className="flex items-center gap-2">
                    <span className={`h-2 w-2 rounded-full ${col.dot}`} />
                    <h2 className="text-xs font-semibold text-[var(--text-primary)]">
                      {col.label}
                    </h2>
                  </div>
                  <span className="rounded-full border border-[var(--border-default)] bg-[var(--surface-canvas)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)] tabular-nums">
                    {colTasks.length}
                  </span>
                </header>

                <div className="space-y-2">
                  {colTasks.map((task) => (
                    <article
                      key={task.id}
                      className="space-y-2 rounded-lg border border-[var(--border-default)] bg-[var(--surface-canvas)] p-2.5"
                    >
                      <div className="text-xs font-medium leading-snug text-[var(--text-primary)]">
                        {task.title}
                      </div>
                      <div className="flex flex-wrap gap-1">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                            task.priority === 'high'
                              ? 'bg-[var(--status-fail-bg)] text-[var(--status-fail)]'
                              : task.priority === 'medium'
                                ? 'bg-[var(--status-warn-bg)] text-[var(--status-warn)]'
                                : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)]'
                          }`}
                        >
                          {task.priority === 'high'
                            ? 'Alta'
                            : task.priority === 'medium'
                              ? 'Media'
                              : 'Baja'}
                        </span>
                        {task.labels.map((label) => (
                          <span
                            key={label}
                            className="rounded border border-[var(--border-default)] bg-[var(--surface-subtle)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)]"
                          >
                            {label}
                          </span>
                        ))}
                      </div>
                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <div className="flex items-center gap-2 text-[10px] text-[var(--text-secondary)]">
                          {task.dueDate && (
                            <span className="inline-flex items-center gap-1 tabular-nums">
                              <CalendarDays className="h-3 w-3" />
                              {task.dueDate}
                            </span>
                          )}
                          {task.changesetId && (
                            <span className="inline-flex items-center gap-1 font-mono text-[var(--accent-primary)]">
                              <GitPullRequest className="h-3 w-3" />
                              {task.changesetId}
                            </span>
                          )}
                        </div>
                        <select
                          aria-label={`Mover ${task.title}`}
                          value={task.column}
                          onChange={(e) =>
                            void moveTask(task.id, e.target.value as KanbanColumn)
                          }
                          className="rounded border border-[var(--border-default)] bg-[var(--surface-subtle)] px-1.5 py-0.5 text-[10px]"
                        >
                          {COLUMNS.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </article>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
