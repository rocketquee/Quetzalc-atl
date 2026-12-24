import { useMemo, useState } from 'react';
import {
  CalendarDays,
  GitPullRequest,
  LayoutGrid,
  Loader2,
  Plus,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  KanbanColumn,
  KanbanPriority,
  KanbanTask,
} from '@quetzalcoatl/contracts';
import { api } from '../lib/api.ts';

interface Props {
  workspaceId: string;
  token: string;
  tasks: KanbanTask[];
  onTasksChange: (tasks: KanbanTask[]) => void;
}

const COLUMNS: Array<{
  id: KanbanColumn;
  label: string;
  barClass: string;
  dotClass: string;
  countClass: string;
}> = [
  {
    id: 'todo',
    label: 'Por hacer',
    barClass: 'bg-[#43565C]',
    dotClass: 'bg-[#43565C]',
    countClass: 'bg-[#EBF1EF] text-[#0F1C20]',
  },
  {
    id: 'in_progress',
    label: 'En progreso',
    barClass: 'bg-[#06B6D4]',
    dotClass: 'bg-[#06B6D4]',
    countClass: 'bg-[#ECFEFF] text-[#0E7490]',
  },
  {
    id: 'in_audit',
    label: 'En auditoría',
    barClass: 'bg-[#F59E0B]',
    dotClass: 'bg-[#F59E0B]',
    countClass: 'bg-[#FFFBEB] text-[#92400E]',
  },
  {
    id: 'done',
    label: 'Hecho',
    barClass: 'bg-[#0D9488]',
    dotClass: 'bg-[#0D9488]',
    countClass: 'bg-[#F0FDFA] text-[#0F766E]',
  },
];

const PRIORITY_META: Record<KanbanPriority, { label: string; classes: string }> = {
  high: {
    label: 'Alta',
    classes: 'border-[#FECDD3] bg-[#FFF1F2] text-[#BE123C]',
  },
  medium: {
    label: 'Media',
    classes: 'border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]',
  },
  low: {
    label: 'Baja',
    classes: 'border-[#DCE4E2] bg-[#F4F7F6] text-[#43565C]',
  },
};

const LABEL_COLOR = (label: string) => {
  const lower = label.toLowerCase();
  if (lower.includes('seguridad') || lower.includes('auth')) {
    return 'bg-[#FFF1F2] text-[#BE123C] border-[#FECDD3]';
  }
  if (lower.includes('ui') || lower.includes('diseño')) {
    return 'bg-[#ECFEFF] text-[#0E7490] border-[#A5F3FC]';
  }
  if (lower.includes('backend') || lower.includes('api') || lower.includes('db')) {
    return 'bg-[#F0FDFA] text-[#0F766E] border-[#99F6E4]';
  }
  return 'bg-[#F4F7F6] text-[#43565C] border-[#DCE4E2]';
};

type QuickFilter = 'all' | 'high' | 'dated' | 'audit';

export function KanbanModule({
  workspaceId,
  token,
  tasks,
  onTasksChange,
}: Props) {
  const [showComposer, setShowComposer] = useState(false);
  const [composerColumn, setComposerColumn] = useState<KanbanColumn>('todo');
  const [title, setTitle] = useState('');
  const [priority, setPriority] = useState<KanbanPriority>('medium');
  const [dueDate, setDueDate] = useState('');
  const [labelsInput, setLabelsInput] = useState('');
  const [changesetInput, setChangesetInput] = useState('');
  const [saving, setSaving] = useState(false);

  const [inlineCol, setInlineCol] = useState<KanbanColumn | null>(null);
  const [inlineTitle, setInlineTitle] = useState('');

  const [quickFilter, setQuickFilter] = useState<QuickFilter>('all');
  const [query, setQuery] = useState('');
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropTargetCol, setDropTargetCol] = useState<KanbanColumn | null>(null);
  const [seeding, setSeeding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const filteredTasks = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tasks.filter((task) => {
      if (quickFilter === 'high' && task.priority !== 'high') return false;
      if (quickFilter === 'dated' && !task.dueDate) return false;
      if (quickFilter === 'audit' && task.column !== 'in_audit' && !task.changesetId) {
        return false;
      }
      if (!q) return true;
      return `${task.title} ${task.labels.join(' ')} ${task.changesetId ?? ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [tasks, quickFilter, query]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const labels = labelsInput
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const { task } = await api.createTask(workspaceId, token, {
        title: title.trim(),
        column: composerColumn,
        priority,
        labels,
        dueDate: dueDate || null,
        changesetId: changesetInput.trim() || null,
      });
      onTasksChange([...tasks, task]);
      setTitle('');
      setLabelsInput('');
      setDueDate('');
      setChangesetInput('');
      setShowComposer(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo crear la tarea.');
    } finally {
      setSaving(false);
    }
  }

  async function handleInlineCreate(e: React.FormEvent, col: KanbanColumn) {
    e.preventDefault();
    if (!inlineTitle.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const { task } = await api.createTask(workspaceId, token, {
        title: inlineTitle.trim(),
        column: col,
        priority: 'medium',
        labels: [],
      });
      onTasksChange([...tasks, task]);
      setInlineTitle('');
      setInlineCol(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo añadir la tarea.');
    } finally {
      setSaving(false);
    }
  }

  async function moveTask(taskId: string, column: KanbanColumn) {
    const existing = tasks.find((t) => t.id === taskId);
    if (!existing || existing.column === column) return;
    setError(null);
    try {
      const { task } = await api.updateTask(workspaceId, taskId, token, { column });
      onTasksChange(tasks.map((t) => (t.id === taskId ? task : t)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo mover la tarea.');
    }
  }

  async function handleSeedTemplate() {
    setSeeding(true);
    setError(null);
    const today = new Date();
    const addDays = (n: number) => {
      const d = new Date(today);
      d.setDate(today.getDate() + n);
      return d.toISOString().slice(0, 10);
    };

    const templateItems: Array<{
      title: string;
      column: KanbanColumn;
      priority: KanbanPriority;
      labels: string[];
      dueDate: string;
    }> = [
      {
        title: 'Configurar CORS de Tauri en Render (http://tauri.localhost)',
        column: 'todo',
        priority: 'high',
        labels: ['Backend', 'Seguridad'],
        dueDate: addDays(2),
      },
      {
        title: 'Validar proveedores BYOK y latencia en Providers & Keys',
        column: 'in_progress',
        priority: 'medium',
        labels: ['UI', 'API'],
        dueDate: addDays(4),
      },
      {
        title: 'Revisar pipeline de auditoría y firma HMAC del Webhook GitHub',
        column: 'in_audit',
        priority: 'high',
        labels: ['Seguridad', 'Backend'],
        dueDate: addDays(3),
      },
      {
        title: 'Adoptar identidad Quetzalcóatl v2 (Jade, Obsidiana y Glass)',
        column: 'done',
        priority: 'low',
        labels: ['UI', 'Diseño'],
        dueDate: addDays(0),
      },
    ];

    try {
      const created: KanbanTask[] = [];
      for (const item of templateItems) {
        const { task } = await api.createTask(workspaceId, token, item);
        created.push(task);
      }
      onTasksChange([...tasks, ...created]);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'No se pudo cargar la plantilla de sprint.',
      );
    } finally {
      setSeeding(false);
    }
  }

  return (
    <div className="qtz-enter h-full overflow-y-auto px-6 py-6">
      <div className="mx-auto max-w-[1440px] space-y-5">
        {/* Header */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-[24px] font-semibold tracking-tight text-[#0F1C20]">
              Tablero Kanban
            </h1>
            <p className="mt-1 text-[13px] text-[#43565C]">
              Arrastra tarjetas entre columnas, sincroniza fechas con Calendar y vincula ChangeSets
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setComposerColumn('todo');
              setShowComposer((prev) => !prev);
            }}
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#0D9488] px-4 text-[13px] font-medium text-white shadow-[0_8px_20px_-8px_rgba(13,148,136,0.55)] transition-colors hover:bg-[#0F766E]"
          >
            {showComposer ? (
              <>
                <X className="h-4 w-4" aria-hidden="true" />
                Cerrar
              </>
            ) : (
              <>
                <Plus className="h-4 w-4" aria-hidden="true" />
                Nueva tarea
              </>
            )}
          </button>
        </div>

        {/* Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-[#DCE4E2] bg-white/75 p-1 backdrop-blur-sm">
            {(
              [
                ['all', 'Todas'],
                ['high', 'Alta prioridad'],
                ['dated', 'Con fecha'],
                ['audit', 'Vinculadas a auditoría'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setQuickFilter(id)}
                className={`rounded-lg px-3 py-1.5 text-[12px] font-medium transition-colors ${
                  quickFilter === id
                    ? 'bg-[#0B1215] text-white'
                    : 'text-[#43565C] hover:text-[#0F1C20]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex min-w-[220px] items-center gap-2 rounded-xl border border-[#DCE4E2] bg-white/80 px-3 py-2 focus-within:border-[#0D9488]">
            <Search className="h-4 w-4 shrink-0 text-[#647980]" aria-hidden="true" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar tarea o etiqueta..."
              className="w-full bg-transparent text-[13px] text-[#0F1C20] placeholder-[#647980] focus:outline-none"
            />
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-4 py-2.5 text-[12.5px] text-[#BE123C]">
            {error}
          </div>
        )}

        {/* Composer */}
        {showComposer && (
          <form
            onSubmit={handleCreate}
            className="qtz-glass-card grid gap-3 rounded-2xl p-4 md:grid-cols-12"
          >
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Título de la tarea..."
              autoFocus
              className="rounded-xl border border-[#DCE4E2] bg-white px-3 py-2 text-[13px] focus:border-[#0D9488] focus:outline-none md:col-span-4"
            />
            <select
              value={composerColumn}
              onChange={(e) => setComposerColumn(e.target.value as KanbanColumn)}
              className="rounded-xl border border-[#DCE4E2] bg-white px-2.5 py-2 text-[12.5px] md:col-span-2"
            >
              {COLUMNS.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value as KanbanPriority)}
              className="rounded-xl border border-[#DCE4E2] bg-white px-2.5 py-2 text-[12.5px] md:col-span-1"
            >
              <option value="low">Baja</option>
              <option value="medium">Media</option>
              <option value="high">Alta</option>
            </select>
            <input
              type="text"
              value={labelsInput}
              onChange={(e) => setLabelsInput(e.target.value)}
              placeholder="Backend, UI"
              className="rounded-xl border border-[#DCE4E2] bg-white px-3 py-2 text-[12.5px] md:col-span-2"
            />
            <input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="rounded-xl border border-[#DCE4E2] bg-white px-2.5 py-2 text-[12px] md:col-span-2"
            />
            <button
              type="submit"
              disabled={saving || !title.trim()}
              className="rounded-xl bg-[#0D9488] px-3 py-2 text-[12.5px] font-medium text-white hover:bg-[#0F766E] disabled:opacity-50 md:col-span-1"
            >
              {saving ? '...' : 'Crear'}
            </button>
          </form>
        )}

        {/* Smart Empty State */}
        {tasks.length === 0 && (
          <div className="qtz-glass-card flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#99F6E4] bg-[#F0FDFA]/70 px-6 py-5">
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0D9488] text-white">
                <LayoutGrid className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <h2 className="font-display text-[15px] font-semibold text-[#0F1C20]">
                  Tu tablero está listo para el primer sprint
                </h2>
                <p className="mt-0.5 text-[12.5px] text-[#43565C]">
                  Carga 4 tareas reales editables como punto de partida o añade la primera directamente en una columna.
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={seeding}
              onClick={() => void handleSeedTemplate()}
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#0B1215] px-4 text-[12.5px] font-medium text-white transition-colors hover:bg-[#0D9488] disabled:opacity-50"
            >
              {seeding ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Sparkles className="h-4 w-4 text-[#F59E0B]" aria-hidden="true" />
              )}
              Cargar plantilla de sprint Quetzalcóatl
            </button>
          </div>
        )}

        {/* 4 Glass Columns */}
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {COLUMNS.map((col) => {
            const colTasks = filteredTasks.filter((t) => t.column === col.id);
            const isDropTarget = dropTargetCol === col.id;
            return (
              <section
                key={col.id}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDropTargetCol(col.id);
                }}
                onDragLeave={() => {
                  if (dropTargetCol === col.id) setDropTargetCol(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  setDropTargetCol(null);
                  const id = e.dataTransfer.getData('text/plain') || draggingId;
                  if (id) void moveTask(id, col.id);
                  setDraggingId(null);
                }}
                className={`qtz-glass-card flex min-h-[440px] flex-col overflow-hidden rounded-2xl transition-all ${
                  isDropTarget ? 'ring-2 ring-[#0D9488]' : ''
                }`}
              >
                <div className={`h-1 w-full ${col.barClass}`} />
                <header className="flex items-center justify-between px-4 py-3">
                  <div className="flex items-center gap-2">
                    <span className={`h-2 w-2 rounded-full ${col.dotClass}`} aria-hidden="true" />
                    <h2 className="font-display text-[13.5px] font-semibold text-[#0F1C20]">
                      {col.label}
                    </h2>
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums ${col.countClass}`}
                  >
                    {colTasks.length}
                  </span>
                </header>

                <div className="flex-1 space-y-2.5 px-3 pb-3">
                  {colTasks.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-[#DCE4E2] bg-[#F4F7F6]/60 px-3 py-6 text-center text-[11.5px] text-[#647980]">
                      Arrastra una tarea aquí
                    </div>
                  ) : (
                    colTasks.map((task) => {
                      const prio = PRIORITY_META[task.priority];
                      return (
                        <article
                          key={task.id}
                          draggable
                          onDragStart={(e) => {
                            setDraggingId(task.id);
                            e.dataTransfer.setData('text/plain', task.id);
                          }}
                          onDragEnd={() => {
                            setDraggingId(null);
                            setDropTargetCol(null);
                          }}
                          className="cursor-grab space-y-2.5 rounded-xl border border-[#DCE4E2] bg-white/95 p-3 shadow-sm transition-all hover:-translate-y-0.5 hover:border-[#0D9488]/50 hover:shadow-md active:cursor-grabbing"
                        >
                          <div className="text-[13px] font-medium leading-snug text-[#0F1C20]">
                            {task.title}
                          </div>

                          <div className="flex flex-wrap gap-1.5">
                            <span
                              className={`rounded-md border px-1.5 py-0.5 text-[10.5px] font-medium ${prio.classes}`}
                            >
                              {prio.label}
                            </span>
                            {task.labels.map((label) => (
                              <span
                                key={label}
                                className={`rounded-md border px-1.5 py-0.5 text-[10.5px] font-medium ${LABEL_COLOR(label)}`}
                              >
                                {label}
                              </span>
                            ))}
                          </div>

                          <div className="flex items-center justify-between gap-2 border-t border-[#DCE4E2]/70 pt-2">
                            <div className="flex flex-wrap items-center gap-2 text-[10.5px] text-[#647980]">
                              {task.dueDate && (
                                <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                                  <CalendarDays className="h-3 w-3 text-[#0D9488]" aria-hidden="true" />
                                  {task.dueDate}
                                </span>
                              )}
                              {task.changesetId && (
                                <span className="inline-flex items-center gap-1 rounded bg-[#ECFEFF] px-1.5 py-0.5 font-mono text-[#0E7490]">
                                  <GitPullRequest className="h-3 w-3" aria-hidden="true" />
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
                              className="rounded-lg border border-[#DCE4E2] bg-[#F4F7F6] px-1.5 py-0.5 text-[10.5px] text-[#43565C]"
                            >
                              {COLUMNS.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.label}
                                </option>
                              ))}
                            </select>
                          </div>
                        </article>
                      );
                    })
                  )}
                </div>

                {/* Inline quick-add */}
                <div className="border-t border-[#DCE4E2]/70 bg-white/50 p-2.5">
                  {inlineCol === col.id ? (
                    <form
                      onSubmit={(e) => void handleInlineCreate(e, col.id)}
                      className="space-y-1.5"
                    >
                      <input
                        autoFocus
                        value={inlineTitle}
                        onChange={(e) => setInlineTitle(e.target.value)}
                        placeholder="Título rápido..."
                        className="w-full rounded-lg border border-[#0D9488] bg-white px-2.5 py-1.5 text-[12px] focus:outline-none"
                      />
                      <div className="flex justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setInlineCol(null);
                            setInlineTitle('');
                          }}
                          className="rounded-lg px-2 py-1 text-[11px] text-[#647980]"
                        >
                          Cancelar
                        </button>
                        <button
                          type="submit"
                          disabled={saving || !inlineTitle.trim()}
                          className="rounded-lg bg-[#0D9488] px-2.5 py-1 text-[11px] font-medium text-white disabled:opacity-50"
                        >
                          Añadir
                        </button>
                      </div>
                    </form>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setInlineCol(col.id);
                        setInlineTitle('');
                      }}
                      className="flex w-full items-center gap-1.5 rounded-lg px-2 py-1.5 text-[12px] font-medium text-[#43565C] transition-colors hover:bg-[#F0FDFA] hover:text-[#0F766E]"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      Añadir tarea aquí
                    </button>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
