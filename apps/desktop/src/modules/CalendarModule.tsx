import { useCallback, useEffect, useState } from 'react';
import { Calendar, Download, RefreshCw } from 'lucide-react';
import {
  GOOGLE_CALENDAR_MIN_SCOPE,
  type CalendarSkillStatus,
  type KanbanTask,
} from '@quetzalcoatl/contracts';
import { api } from '../lib/api.ts';

interface Props {
  workspaceId: string;
  token: string;
  tasks: KanbanTask[];
  onRefresh: () => Promise<void>;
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

export function CalendarModule({ workspaceId, token, tasks, onRefresh }: Props) {
  const [skill, setSkill] = useState<CalendarSkillStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadSkill = useCallback(async () => {
    try {
      const res = await api.getCalendarSkill(workspaceId, token);
      setSkill(res.skill);
    } catch {
      // keep default state gracefully
    }
  }, [workspaceId, token]);

  useEffect(() => {
    void loadSkill();
  }, [loadSkill]);

  async function handleToggleSkill() {
    setBusy(true);
    setError(null);
    setMessage(null);
    const nextEnabled = !(skill?.enabled ?? false);
    try {
      const res = await api.updateCalendarSkill(workspaceId, token, {
        enabled: nextEnabled,
      });
      setSkill(res.skill);
      setMessage(
        nextEnabled
          ? 'Skill Google Calendar habilitado (scope mínimo calendar.events).'
          : 'Skill desactivado. La exportación .ics sigue funcionando.',
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'No se pudo actualizar el skill.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleSyncNow() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await api.syncCalendar(workspaceId, token);
      await loadSkill();
      await onRefresh();
      if (res.queued) {
        setMessage('Sincronización encolada en pg-boss (calendar-sync).');
      } else if (res.skippedReason === 'missing_oauth_token') {
        setMessage('Conecta el token OAuth incremental de calendar.events para sincronizar.');
      } else {
        setMessage(`Sincronización completada (${res.syncedCount ?? 0} tarea(s)).`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error sincronizando calendario.');
    } finally {
      setBusy(false);
    }
  }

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
                        {task.googleCalendarEventId ? ' · synced' : ''}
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

          <aside className="space-y-3 rounded-xl border border-[var(--border-default)] bg-[var(--surface-subtle)] p-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                Skill Google Calendar
              </h3>
              <span
                className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                  skill?.enabled
                    ? 'border-[var(--status-pass-border)] bg-[var(--status-pass-bg)] text-[var(--status-pass)]'
                    : 'border-[var(--border-default)] bg-[var(--surface-canvas)] text-[var(--text-secondary)]'
                }`}
              >
                {skill?.enabled ? 'Activo' : 'Desactivado'}
              </span>
            </div>
            <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
              Conector opcional (off por defecto) con scope mínimo{' '}
              <code className="rounded border border-[var(--border-default)] bg-[var(--surface-canvas)] px-1 py-0.5 text-[10px]">
                {GOOGLE_CALENDAR_MIN_SCOPE.split('/').pop()}
              </code>{' '}
              vía <code className="font-mono">pg-boss</code> (<code className="font-mono">calendar-sync</code>).
            </p>

            <div className="flex flex-col gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleToggleSkill()}
                className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--surface-canvas)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)] disabled:opacity-50"
              >
                {skill?.enabled ? 'Desactivar skill' : 'Activar skill opcional'}
              </button>
              <button
                type="button"
                disabled={busy || !skill?.enabled}
                onClick={() => void handleSyncNow()}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--button-primary-bg)] px-3 py-1.5 text-xs font-medium text-white hover:bg-[var(--button-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <RefreshCw className={`h-3 w-3 ${busy ? 'animate-spin' : ''}`} />
                Sincronizar ahora
              </button>
            </div>

            {message && (
              <div className="rounded-lg border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2.5 py-1.5 text-[10.5px] text-[var(--text-primary)]">
                {message}
              </div>
            )}
            {error && (
              <div className="rounded-lg border border-[var(--status-fail-border)] bg-[var(--status-fail-bg)] px-2.5 py-1.5 text-[10.5px] text-[var(--status-fail)]">
                {error}
              </div>
            )}
            {skill?.lastSyncedAt && (
              <div className="font-mono text-[10px] text-[var(--text-secondary)]">
                Última sync: {new Date(skill.lastSyncedAt).toLocaleString('es-MX')}
              </div>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
}
