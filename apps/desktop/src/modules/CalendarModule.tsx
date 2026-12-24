import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Download,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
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
  onTasksChange: (tasks: KanbanTask[]) => void;
  onRefresh: () => Promise<void>;
}

interface QuickCalendarNote {
  id: string;
  date: string;
  text: string;
}

const CALENDAR_NOTES_SLOT = 'qtz_cal_v2';
const WEEKDAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

function loadNotes(workspaceId: string): QuickCalendarNote[] {
  try {
    const raw = window.localStorage.getItem(`${CALENDAR_NOTES_SLOT}.${workspaceId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as QuickCalendarNote[]) : [];
  } catch {
    return [];
  }
}

function saveNotes(workspaceId: string, notes: QuickCalendarNote[]) {
  try {
    window.localStorage.setItem(
      `${CALENDAR_NOTES_SLOT}.${workspaceId}`,
      JSON.stringify(notes),
    );
  } catch {
    // ignore storage errors
  }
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

export function CalendarModule({
  workspaceId,
  token,
  tasks,
  onTasksChange,
  onRefresh,
}: Props) {
  const [skill, setSkill] = useState<CalendarSkillStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const todayIso = new Date().toISOString().slice(0, 10);
  const [viewMonth, setViewMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [notes, setNotes] = useState<QuickCalendarNote[]>(() => loadNotes(workspaceId));

  const [showAdd, setShowAdd] = useState(false);
  const [addMode, setAddMode] = useState<'milestone' | 'note'>('milestone');
  const [newTitle, setNewTitle] = useState('');
  const [newDate, setNewDate] = useState(todayIso);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setNotes(loadNotes(workspaceId));
  }, [workspaceId]);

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
          ? 'Skill Google Calendar habilitado (scope calendar.events).'
          : 'Skill desactivado. La exportación .ics sigue disponible.',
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

  async function handleCreateItem(e: React.FormEvent) {
    e.preventDefault();
    if (!newTitle.trim() || !newDate) return;
    setSaving(true);
    setError(null);
    try {
      if (addMode === 'milestone') {
        const { task } = await api.createTask(workspaceId, token, {
          title: newTitle.trim(),
          column: 'todo',
          priority: 'medium',
          labels: ['Hito'],
          dueDate: newDate,
        });
        onTasksChange([...tasks, task]);
      } else {
        const next: QuickCalendarNote[] = [
          { id: `note-${Date.now()}`, date: newDate, text: newTitle.trim() },
          ...notes,
        ];
        setNotes(next);
        saveNotes(workspaceId, next);
      }
      setNewTitle('');
      setShowAdd(false);
      setSelectedDay(newDate);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar.');
    } finally {
      setSaving(false);
    }
  }

  function removeNote(id: string) {
    const next = notes.filter((n) => n.id !== id);
    setNotes(next);
    saveNotes(workspaceId, next);
  }

  const calendarCells = useMemo(() => {
    const year = viewMonth.getFullYear();
    const month = viewMonth.getMonth();
    const firstDay = new Date(year, month, 1);
    const offset = (firstDay.getDay() + 6) % 7; // Monday start
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cells: Array<{ iso: string | null; day: number | null }> = [];
    for (let i = 0; i < offset; i += 1) cells.push({ iso: null, day: null });
    for (let day = 1; day <= daysInMonth; day += 1) {
      const mStr = String(month + 1).padStart(2, '0');
      const dStr = String(day).padStart(2, '0');
      cells.push({ iso: `${year}-${mStr}-${dStr}`, day });
    }
    return cells;
  }, [viewMonth]);

  const scheduled = useMemo(
    () =>
      tasks
        .filter((t) => t.dueDate && (!selectedDay || t.dueDate === selectedDay))
        .sort((a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? '')),
    [tasks, selectedDay],
  );

  const filteredNotes = useMemo(
    () =>
      notes
        .filter((n) => !selectedDay || n.date === selectedDay)
        .sort((a, b) => a.date.localeCompare(b.date)),
    [notes, selectedDay],
  );

  const taskDates = new Set(tasks.map((t) => t.dueDate).filter(Boolean) as string[]);
  const noteDates = new Set(notes.map((n) => n.date));
  const monthLabel = viewMonth.toLocaleDateString('es-MX', {
    month: 'long',
    year: 'numeric',
  });

  return (
    <div className="qtz-enter h-full overflow-y-auto px-6 py-6">
      <div className="mx-auto max-w-[1440px] space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-[24px] font-semibold tracking-tight text-[#0F1C20]">
              Calendario y notas
            </h1>
            <p className="mt-1 text-[13px] text-[#43565C]">
              Agenda mensual sincronizada con Kanban, notas rápidas del equipo y exportación <code className="rounded bg-white/80 px-1.5 py-0.5 font-mono text-[11px] text-[#0F766E]">.ics</code>
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => downloadIcs(tasks)}
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-[#DCE4E2] bg-white/85 px-3.5 text-[13px] font-medium text-[#0F1C20] hover:border-[#0D9488]"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              Exportar .ics
            </button>
            <button
              type="button"
              onClick={() => {
                setNewDate(selectedDay ?? todayIso);
                setShowAdd(true);
              }}
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#0D9488] px-4 text-[13px] font-medium text-white shadow-[0_8px_20px_-8px_rgba(13,148,136,0.55)] hover:bg-[#0F766E]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Nuevo hito / nota
            </button>
          </div>
        </div>

        <div className="grid gap-5 xl:grid-cols-12">
          {/* Interactive Monthly Mini-Calendar */}
          <section className="qtz-glass-card rounded-2xl p-5 xl:col-span-5">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-display text-[15px] font-semibold capitalize text-[#0F1C20]">
                {monthLabel}
              </h2>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() =>
                    setViewMonth(
                      new Date(viewMonth.getFullYear(), viewMonth.getMonth() - 1, 1),
                    )
                  }
                  aria-label="Mes anterior"
                  className="rounded-lg p-1.5 text-[#43565C] hover:bg-[#EBF1EF]"
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedDay(null)}
                  className="rounded-lg px-2 py-1 text-[11px] font-medium text-[#0F766E] hover:bg-[#F0FDFA]"
                >
                  Ver todo
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setViewMonth(
                      new Date(viewMonth.getFullYear(), viewMonth.getMonth() + 1, 1),
                    )
                  }
                  aria-label="Mes siguiente"
                  className="rounded-lg p-1.5 text-[#43565C] hover:bg-[#EBF1EF]"
                >
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-[#647980]">
              {WEEKDAYS.map((wd) => (
                <div key={wd} className="py-1">
                  {wd}
                </div>
              ))}
            </div>
            <div className="mt-1 grid grid-cols-7 gap-1">
              {calendarCells.map((cell, idx) => {
                if (!cell.iso || !cell.day) {
                  return <div key={`empty-${idx}`} className="h-10" />;
                }
                const isToday = cell.iso === todayIso;
                const isSelected = cell.iso === selectedDay;
                const hasTask = taskDates.has(cell.iso);
                const hasNote = noteDates.has(cell.iso);
                return (
                  <button
                    key={cell.iso}
                    type="button"
                    onClick={() =>
                      setSelectedDay((prev) => (prev === cell.iso ? null : cell.iso))
                    }
                    className={`flex h-10 flex-col items-center justify-center rounded-xl font-mono text-[12px] tabular-nums transition-colors ${
                      isSelected
                        ? 'bg-[#0D9488] font-semibold text-white'
                        : isToday
                          ? 'border border-[#0D9488] bg-[#F0FDFA] font-semibold text-[#0F766E]'
                          : 'text-[#0F1C20] hover:bg-[#EBF1EF]'
                    }`}
                  >
                    <span>{cell.day}</span>
                    {(hasTask || hasNote) && (
                      <span className="mt-0.5 flex gap-1">
                        {hasTask && (
                          <span
                            className={`h-1 w-1 rounded-full ${
                              isSelected ? 'bg-white' : 'bg-[#0D9488]'
                            }`}
                          />
                        )}
                        {hasNote && (
                          <span
                            className={`h-1 w-1 rounded-full ${
                              isSelected ? 'bg-[#FDE68A]' : 'bg-[#F59E0B]'
                            }`}
                          />
                        )}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            <div className="mt-4 flex items-center gap-4 border-t border-[#DCE4E2]/70 pt-3 text-[11px] text-[#647980]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#0D9488]" /> Hito Kanban
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#F59E0B]" /> Nota rápida
              </span>
            </div>
          </section>

          {/* Agenda + Notes */}
          <section className="qtz-glass-card flex flex-col overflow-hidden rounded-2xl xl:col-span-4">
            <header className="flex items-center justify-between border-b border-[#DCE4E2]/80 px-5 py-3.5">
              <h2 className="font-display text-[15px] font-semibold text-[#0F1C20]">
                {selectedDay ? `Agenda · ${selectedDay}` : 'Próximos hitos y notas'}
              </h2>
              {selectedDay && (
                <button
                  type="button"
                  onClick={() => setSelectedDay(null)}
                  className="text-[11px] text-[#0F766E] hover:underline"
                >
                  Limpiar día
                </button>
              )}
            </header>

            <div className="divide-y divide-[#DCE4E2]/70">
              {scheduled.length === 0 && filteredNotes.length === 0 ? (
                <div className="px-5 py-10 text-center text-[12.5px] text-[#647980]">
                  Sin hitos ni notas para esta fecha. Pulsa «Nuevo hito / nota» para agendar.
                </div>
              ) : (
                <>
                  {scheduled.map((task) => (
                    <div
                      key={task.id}
                      className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-[#F0FDFA]/50"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#F0FDFA] text-[#0D9488]">
                          <CalendarIcon className="h-4 w-4" aria-hidden="true" />
                        </span>
                        <div className="min-w-0">
                          <div className="truncate text-[12.5px] font-medium text-[#0F1C20]">
                            {task.title}
                          </div>
                          <div className="text-[11px] text-[#647980]">
                            {task.column} · prioridad {task.priority}
                          </div>
                        </div>
                      </div>
                      <span className="shrink-0 rounded-md bg-[#EBF1EF] px-2 py-0.5 font-mono text-[10.5px] text-[#0F1C20] tabular-nums">
                        {task.dueDate}
                      </span>
                    </div>
                  ))}
                  {filteredNotes.map((note) => (
                    <div
                      key={note.id}
                      className="flex items-start justify-between gap-3 bg-[#FFFBEB]/50 px-4 py-3"
                    >
                      <div className="min-w-0">
                        <div className="text-[12.5px] text-[#0F1C20]">{note.text}</div>
                        <div className="mt-0.5 font-mono text-[10.5px] text-[#92400E] tabular-nums">
                          Nota · {note.date}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeNote(note.id)}
                        className="rounded p-1 text-[#92400E] hover:bg-[#FDE68A]/50"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </>
              )}
            </div>
          </section>

          {/* Skill Google Calendar Side Card */}
          <aside className="qtz-glass-card flex flex-col gap-4 rounded-2xl p-5 xl:col-span-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-[15px] font-semibold text-[#0F1C20]">
                Skill Google Calendar
              </h3>
              <span
                className={`rounded-full border px-2.5 py-0.5 text-[10.5px] font-medium ${
                  skill?.enabled
                    ? 'border-[#99F6E4] bg-[#F0FDFA] text-[#0F766E]'
                    : 'border-[#DCE4E2] bg-[#F4F7F6] text-[#647980]'
                }`}
              >
                {skill?.enabled ? 'Conectado' : 'Desactivado'}
              </span>
            </div>
            <p className="text-[12px] leading-relaxed text-[#43565C]">
              Conector opcional (apagado por defecto) con permiso mínimo{' '}
              <code className="rounded bg-[#EBF1EF] px-1.5 py-0.5 font-mono text-[11px] text-[#0F1C20]">
                {GOOGLE_CALENDAR_MIN_SCOPE.split('/').pop()}
              </code>{' '}
              ejecutado por <code className="font-mono">pg-boss</code>.
            </p>

            <div className="flex flex-col gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleToggleSkill()}
                className="w-full rounded-xl border border-[#DCE4E2] bg-white px-3.5 py-2 text-[12.5px] font-medium text-[#0F1C20] hover:border-[#0D9488] disabled:opacity-50"
              >
                {skill?.enabled ? 'Desactivar skill' : 'Activar skill opcional'}
              </button>
              <button
                type="button"
                disabled={busy || !skill?.enabled}
                onClick={() => void handleSyncNow()}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#0D9488] px-3.5 py-2 text-[12.5px] font-medium text-white hover:bg-[#0F766E] disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} aria-hidden="true" />
                Sincronizar ahora
              </button>
            </div>

            {message && (
              <div className="rounded-xl border border-[#99F6E4] bg-[#F0FDFA] px-3 py-2 text-[11.5px] text-[#0F766E]">
                {message}
              </div>
            )}
            {error && (
              <div className="rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-3 py-2 text-[11.5px] text-[#BE123C]">
                {error}
              </div>
            )}
            {skill?.lastSyncedAt && (
              <div className="font-mono text-[10.5px] text-[#647980]">
                Última sync: {new Date(skill.lastSyncedAt).toLocaleString('es-MX')}
              </div>
            )}
          </aside>
        </div>
      </div>

      {/* Add Milestone / Note Modal */}
      {showAdd && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1215]/50 p-6 backdrop-blur-[2px]"
          onClick={() => setShowAdd(false)}
        >
          <form
            onSubmit={handleCreateItem}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md space-y-4 rounded-2xl border border-[#DCE4E2] bg-white p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-[16px] font-semibold text-[#0F1C20]">
                Nuevo hito o nota
              </h3>
              <button
                type="button"
                onClick={() => setShowAdd(false)}
                className="rounded-lg p-1 text-[#647980] hover:bg-[#F4F7F6]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="inline-flex w-full rounded-xl bg-[#F4F7F6] p-1 text-[12px]">
              <button
                type="button"
                onClick={() => setAddMode('milestone')}
                className={`flex-1 rounded-lg py-1.5 font-medium ${
                  addMode === 'milestone' ? 'bg-white text-[#0F1C20] shadow-sm' : 'text-[#647980]'
                }`}
              >
                Hito (sincronizado Kanban)
              </button>
              <button
                type="button"
                onClick={() => setAddMode('note')}
                className={`flex-1 rounded-lg py-1.5 font-medium ${
                  addMode === 'note' ? 'bg-white text-[#0F1C20] shadow-sm' : 'text-[#647980]'
                }`}
              >
                Nota rápida
              </button>
            </div>

            <input
              required
              autoFocus
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder={
                addMode === 'milestone'
                  ? 'Ej. Lanzar release v0.3'
                  : 'Escribe una nota del día...'
              }
              className="w-full rounded-xl border border-[#DCE4E2] bg-[#F4F7F6] px-3 py-2 text-[13px]"
            />
            <input
              required
              type="date"
              value={newDate}
              onChange={(e) => setNewDate(e.target.value)}
              className="w-full rounded-xl border border-[#DCE4E2] bg-[#F4F7F6] px-3 py-2 font-mono text-[12px]"
            />

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAdd(false)}
                className="rounded-xl border border-[#DCE4E2] bg-white px-4 py-2 text-[12px] font-medium"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-xl bg-[#0D9488] px-4 py-2 text-[12px] font-medium text-white hover:bg-[#0F766E] disabled:opacity-50"
              >
                {saving ? 'Guardando...' : 'Guardar'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
