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
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E2E8F0] pb-4">
        <div>
          <h1 className="text-xl font-semibold text-[#0F172A]">Calendario & Notas</h1>
          <p className="mt-1 text-sm text-[#475569]">
            Base interna en PostgreSQL sincronizada con fechas límite del Tablero Kanban y exportable a <code className="text-xs">.ics</code>.
          </p>
        </div>
        <button
          type="button"
          onClick={() => downloadIcs(tasks)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2 text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC]"
        >
          <Download className="h-3.5 w-3.5" />
          Exportar .ics
        </button>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-3 lg:col-span-2">
          <h2 className="text-sm font-semibold text-[#0F172A]">
            Próximos hitos y fechas límite ({scheduled.length})
          </h2>
          {scheduled.length === 0 ? (
            <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-6 text-sm text-[#475569]">
              Añade una fecha límite a cualquier tarea en <strong>Tablero / Tareas</strong> para verla aquí.
            </div>
          ) : (
            <div className="space-y-2">
              {scheduled.map((task) => (
                <div
                  key={task.id}
                  className="flex items-center justify-between gap-4 rounded-xl border border-[#E2E8F0] bg-white p-4"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] text-[#2563EB]">
                      <Calendar className="h-4 w-4" />
                    </div>
                    <div>
                      <div className="text-sm font-medium text-[#0F172A]">{task.title}</div>
                      <div className="text-xs text-[#475569]">
                        Columna: {task.column} · Prioridad: {task.priority}
                      </div>
                    </div>
                  </div>
                  <span className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1 font-mono text-xs text-[#0F172A]">
                    {task.dueDate}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <aside className="space-y-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#0F172A]">
              Skill Google Calendar (Opcional)
            </h3>
            <span className="rounded-full border border-[#E2E8F0] bg-white px-2 py-0.5 text-[10px] font-medium text-[#475569]">
              Fase 3
            </span>
          </div>
          <p className="text-xs leading-relaxed text-[#475569]">
            Conector incremental con scope mínimo <code className="rounded bg-white px-1 py-0.5 text-[11px] border border-[#E2E8F0]">calendar.events</code> para sincronizar hitos, recordatorios y fechas límite del equipo con Google Calendar.
          </p>
          <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[#2563EB]">
            <ExternalLink className="h-3.5 w-3.5" />
            OAuth incremental preparado en arquitectura
          </div>
        </aside>
      </div>
    </div>
  );
}
