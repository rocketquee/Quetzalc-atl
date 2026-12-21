import { useState } from 'react';
import { CalendarDays, GitPullRequest, Plus } from 'lucide-react';
import type { KanbanColumn, KanbanPriority, KanbanTask } from '@quetzalcoatl/contracts';
import { api } from '../lib/api.ts';

interface Props {
  workspaceId: string;
  token: string;
  tasks: KanbanTask[];
  onTasksChange: (tasks: KanbanTask[]) => void;
}

const COLUMNS: Array<{ id: KanbanColumn; label: string; dot: string }> = [
  { id: 'todo', label: 'Por hacer', dot: 'bg-[#94A3B8]' },
  { id: 'in_progress', label: 'En progreso', dot: 'bg-[#2563EB]' },
  { id: 'in_audit', label: 'En auditoría', dot: 'bg-[#D97706]' },
  { id: 'done', label: 'Hecho', dot: 'bg-[#16A34A]' },
];

export function KanbanModule({ workspaceId, token, tasks, onTasksChange }: Props) {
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
    } finally {
      setSaving(false);
    }
  }

  async function moveTask(taskId: string, column: KanbanColumn) {
    const { task } = await api.updateTask(workspaceId, taskId, token, { column });
    onTasksChange(tasks.map((t) => (t.id === taskId ? task : t)));
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-[#E2E8F0] pb-4">
        <h1 className="text-xl font-semibold text-[#0F172A]">Tablero / Tareas</h1>
        <p className="mt-1 text-sm text-[#475569]">
          Kanban ligero conectado al calendario y preparado para vincular ChangeSets e Investigaciones.
        </p>
      </div>

      <form
        onSubmit={handleCreate}
        className="flex flex-wrap items-end gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4"
      >
        <label className="min-w-[220px] flex-1 space-y-1 text-xs font-medium text-[#475569]">
          <span>Nueva tarea</span>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Ej. Configurar webhook HMAC de GitHub"
            className="w-full rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs text-[#0F172A] focus:border-[#2563EB] focus:outline-none"
          />
        </label>
        <label className="space-y-1 text-xs font-medium text-[#475569]">
          <span>Prioridad</span>
          <select
            value={priority}
            onChange={(e) => setPriority(e.target.value as KanbanPriority)}
            className="block rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs text-[#0F172A]"
          >
            <option value="low">Baja</option>
            <option value="medium">Media</option>
            <option value="high">Alta</option>
          </select>
        </label>
        <label className="space-y-1 text-xs font-medium text-[#475569]">
          <span>Etiquetas</span>
          <input
            type="text"
            value={labelsInput}
            onChange={(e) => setLabelsInput(e.target.value)}
            placeholder="auth, fase-2"
            className="w-36 rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs text-[#0F172A]"
          />
        </label>
        <label className="space-y-1 text-xs font-medium text-[#475569]">
          <span>Fecha límite</span>
          <input
            type="date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
            className="block rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs text-[#0F172A]"
          />
        </label>
        <button
          type="submit"
          disabled={saving || !title.trim()}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-medium text-white hover:bg-[#1D4ED8] disabled:opacity-50"
        >
          <Plus className="h-3.5 w-3.5" />
          Añadir
        </button>
      </form>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {COLUMNS.map((col) => {
          const colTasks = tasks.filter((t) => t.column === col.id);
          return (
            <section
              key={col.id}
              className="flex min-h-[320px] flex-col gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3"
            >
              <header className="flex items-center justify-between px-1">
                <div className="flex items-center gap-2">
                  <span className={`h-2 w-2 rounded-full ${col.dot}`} />
                  <h2 className="text-xs font-semibold text-[#0F172A]">{col.label}</h2>
                </div>
                <span className="rounded-full bg-white px-2 py-0.5 text-[11px] text-[#475569] border border-[#E2E8F0]">
                  {colTasks.length}
                </span>
              </header>

              <div className="space-y-2.5">
                {colTasks.map((task) => (
                  <article
                    key={task.id}
                    className="space-y-2 rounded-lg border border-[#E2E8F0] bg-white p-3"
                  >
                    <div className="text-xs font-medium leading-snug text-[#0F172A]">
                      {task.title}
                    </div>
                    {task.description && (
                      <p className="text-[11px] leading-relaxed text-[#475569]">
                        {task.description}
                      </p>
                    )}
                    <div className="flex flex-wrap gap-1">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                          task.priority === 'high'
                            ? 'bg-[#FEF2F2] text-[#DC2626]'
                            : task.priority === 'medium'
                              ? 'bg-[#FFFBEB] text-[#D97706]'
                              : 'bg-[#F8FAFC] text-[#475569]'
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
                          className="rounded border border-[#E2E8F0] bg-[#F8FAFC] px-1.5 py-0.5 text-[10px] text-[#475569]"
                        >
                          {label}
                        </span>
                      ))}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="flex items-center gap-2 text-[10px] text-[#475569]">
                        {task.dueDate && (
                          <span className="inline-flex items-center gap-1">
                            <CalendarDays className="h-3 w-3" />
                            {task.dueDate}
                          </span>
                        )}
                        {task.changesetId && (
                          <span className="inline-flex items-center gap-1 text-[#2563EB]">
                            <GitPullRequest className="h-3 w-3" />
                            {task.changesetId}
                          </span>
                        )}
                      </div>
                      <select
                        aria-label={`Mover ${task.title}`}
                        value={task.column}
                        onChange={(e) =>
                          moveTask(task.id, e.target.value as KanbanColumn)
                        }
                        className="rounded border border-[#E2E8F0] bg-[#F8FAFC] px-1.5 py-0.5 text-[10px] text-[#0F172A]"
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
  );
}
