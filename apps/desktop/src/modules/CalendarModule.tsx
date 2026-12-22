import { Calendar, Download, ExternalLink } from 'lucide-react';
import type { KanbanTask } from '@quetzalcoatl/contracts';

interface Props {
  tasks: KanbanTask[];
}

function downloadIcs(tasks: KanbanTask[]) {
  const dated = tasks.filter((t) => t.dueDate);
  const events = dated
    .map((t) => {
      const compactDate = (t.dueDate ?? '').replace(/-/g, '');
      return [
        'BEGIN:VEVENT',
        `UID:${t.id}@quetzalcoatl.app`,
        `DTSTART;VALUE=DATE:${compactDate}`,
        `SUMMARY:${t.title.replace(/,/g, '\\,')}`,
        `DESCRIPTION:${(t.description || 'Tarea Quetzalcoatl').replace(/\n/g, ' ')}`,
        'END:VEVENT',
      ].join('\r\n');
    })
    .join('\r\n');

  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Quetzalcoatl//AI Control Plane//ES',
    events,
    'END:VCALENDAR',
  ].join('\r\n');

  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'quetzalcoatl-calendario.ics';
  a.click();
  URL.revokeObjectURL(url);
}

export function CalendarModule({ tasks }: Props) {
  const scheduled = tasks
    .filter((t) => t.dueDate)
    .sort((a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? ''));

  return (
    <div className="h-full overflow-y-auto px-6 py-5">
      <div className="mx-auto max-w-4xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold text-[var(--text-primary)]">
              Calendario & Notas
            </h1>
            <p className="text-xs text-[var(--text-secondary)]">
              Hitos sincronizados con el Tablero Kanban y exportables a <code className="font-mono">.ics</code>.
            </p>
          </div>
          <button
            type="button"
            onClick={() => downloadIcs(tasks)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--surface-canvas)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-subtle)]"
          >
            <Download className="h-3.5 w-3.5" />
            Exportar .ics
          </button>
        </div>

        <div className="grid gap-4 lg:grid-cols-3">
          <div className="divide-y divide-[var(--border-default)] overflow-hidden rounded-xl border border-[var(--border-default)] bg-[var(--surface-canvas)] lg:col-span-2">
            {scheduled.length === 0 ? (
              <div className="p-5 text-xs text-[var(--text-secondary)]">
                Añade una fecha límite en <strong>Tablero / Tareas</strong> para reflejarla aquí.
              </div>
            ) : (
              scheduled.map((task) => (
                <div
                  key={task.id}
                  className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-[var(--surface-subtle)]"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-default)] bg-[var(--surface-subtle)] text-[var(--accent-primary)]">
                      <Calendar className="h-3.5 w-3.5" />
                    </div>
                    <div className="min-w-0">
                      <div className="truncate text-xs font-medium text-[var(--text-primary)]">
                        {task.title}
                      </div>
                      <div className="text-[11px] text-[var(--text-secondary)]">
                        {task.column} · prioridad {task.priority}
                      </div>
                    </div>
                  </div>
                  <span className="shrink-0 rounded-md border border-[var(--border-default)] bg-[var(--surface-subtle)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-primary)] tabular-nums">
                    {task.dueDate}
                  </span>
                </div>
              ))
            )}
          </div>

          <aside className="space-y-2.5 rounded-xl border border-[var(--border-default)] bg-[var(--surface-subtle)] p-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                Skill Google Calendar
              </h3>
              <span className="rounded-full border border-[var(--border-default)] bg-[var(--surface-canvas)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-secondary)]">
                Fase 3
              </span>
            </div>
            <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
              Conector opcional con scope mínimo{' '}
              <code className="rounded border border-[var(--border-default)] bg-[var(--surface-canvas)] px-1 py-0.5 text-[10px]">
                calendar.events
              </code>{' '}
              para sincronizar hitos y recordatorios del equipo.
            </p>
            <div className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent-primary)]">
              <ExternalLink className="h-3 w-3" />
              OAuth incremental listo en diseño
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
