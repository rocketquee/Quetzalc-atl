import { useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  History,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import {
  useCheckpoints,
  type CheckpointImpact,
} from '../../lib/checkpoint-store.ts';
import { pushToast } from '../../lib/toast-store.ts';
import { VisualDiffViewer } from '../chat/VisualDiffViewer.tsx';

interface TimeMachineDrawerProps {
  open: boolean;
  onClose: () => void;
}

const IMPACT_META: Record<CheckpointImpact, { label: string; cls: string }> = {
  low: {
    label: 'Bajo',
    cls: 'border-[#10B981]/35 bg-[#10B981]/10 text-[#34D399]',
  },
  medium: {
    label: 'Medio',
    cls: 'border-[#F59E0B]/40 bg-[#F59E0B]/10 text-[#FCD34D]',
  },
  high: {
    label: 'Alto',
    cls: 'border-[#F43F5E]/45 bg-[#F43F5E]/15 text-[#FDA4AF]',
  },
};

export function TimeMachineDrawer({ open, onClose }: TimeMachineDrawerProps) {
  const {
    checkpoints,
    createCheckpoint,
    restoreCheckpoint,
    deleteCheckpoint,
    clearCheckpoints,
  } = useCheckpoints();
  const [expandedId, setExpandedId] = useState<string | null>(null);

  if (!open) return null;

  function handleManualSnapshot() {
    const rec = createCheckpoint({
      title: 'Snapshot manual de sesión',
      summary: 'Punto de restauración guardado manualmente desde Time Machine.',
      targetPath: 'workspace/session',
      beforeContent: `Snapshot creado: ${new Date().toLocaleString('es-MX')}\nEstado: verificado`,
      afterContent: `Snapshot creado: ${new Date().toLocaleString('es-MX')}\nEstado: guardado en Time Machine`,
      actionKind: 'manual',
      impact: 'low',
    });
    setExpandedId(rec.id);
    pushToast({
      title: 'Checkpoint guardado',
      description: 'Snapshot manual registrado en Time Machine.',
      tone: 'jade',
    });
  }

  return (
    <div
      className="qtz-modal-backdrop fixed inset-0 z-[70] flex justify-end bg-[#070B0A]/55 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Time Machine — Historial de Checkpoints"
        className="flex h-full w-full max-w-lg flex-col border-l border-[#10B981]/30 bg-[#070B0A] text-[#F8FAFC] shadow-[-16px_0_48px_rgba(0,0,0,0.55)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="h-[2px] w-full bg-gradient-to-r from-[#D4AF37] via-[#10B981] to-[#06B6D4]" />

        <header className="flex items-center justify-between gap-3 border-b border-white/10 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#D4AF37]/40 bg-[#D4AF37]/15 text-[#FCD34D]">
              <History className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-[14.5px] font-medium text-[#F8FAFC]">
                Time Machine · Checkpoints
              </h2>
              <p className="text-[11px] text-[#9DB2AC]">
                {checkpoints.length} snapshot{checkpoints.length === 1 ? '' : 's'} listos para rollback en 1 clic
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleManualSnapshot}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#10B981]/40 bg-[#10B981]/15 px-2.5 text-[11px] font-medium text-[#34D399] transition-colors hover:bg-[#10B981]/25"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Snapshot
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar Time Machine"
              className="rounded-lg p-1.5 text-[#9DB2AC] transition-colors hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </header>

        <div className="flex-1 space-y-2.5 overflow-y-auto p-4">
          {checkpoints.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-white/15 bg-[#0C1412] px-6 py-14 text-center">
              <History className="h-8 w-8 text-[#D4AF37]/70" aria-hidden="true" />
              <div className="mt-3 text-[13.5px] font-medium text-[#F8FAFC]">
                Aún no hay checkpoints
              </div>
              <p className="mt-1 max-w-xs text-[12px] text-[#9DB2AC]">
                Cada vez que apruebes una acción sensible o un diff propuesto por la IA, Quetzalcóatl guardará un punto de restauración automático aquí.
              </p>
            </div>
          ) : (
            checkpoints.map((cp) => {
              const expanded = expandedId === cp.id;
              const impact = IMPACT_META[cp.impact];
              const dateLabel = new Date(cp.timestamp).toLocaleString('es-MX', {
                day: '2-digit',
                month: 'short',
                hour: '2-digit',
                minute: '2-digit',
              });
              return (
                <div
                  key={cp.id}
                  className="overflow-hidden rounded-xl border border-white/10 bg-[#0C1412]"
                >
                  <div className="flex items-start justify-between gap-2 p-3">
                    <button
                      type="button"
                      onClick={() => setExpandedId(expanded ? null : cp.id)}
                      className="flex min-w-0 flex-1 items-start gap-2 text-left"
                    >
                      {expanded ? (
                        <ChevronDown className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#9DB2AC]" />
                      ) : (
                        <ChevronRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#9DB2AC]" />
                      )}
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-[12.5px] font-medium text-[#F8FAFC]">
                            {cp.title}
                          </span>
                          <span
                            className={`rounded-full border px-1.5 py-0.5 font-mono text-[9.5px] ${impact.cls}`}
                          >
                            {impact.label}
                          </span>
                          {cp.status === 'restored' && (
                            <span className="rounded-full border border-[#06B6D4]/40 bg-[#06B6D4]/15 px-1.5 py-0.5 font-mono text-[9.5px] text-[#67E8F9]">
                              Restaurado
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 truncate font-mono text-[10.5px] text-[#9DB2AC]">
                          {cp.targetPath} · {dateLabel}
                        </div>
                        <p className="mt-1 text-[11.5px] text-[#CBD5E1]">
                          {cp.summary}
                        </p>
                      </div>
                    </button>

                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          const restored = restoreCheckpoint(cp.id);
                          if (restored) {
                            pushToast({
                              title: 'Checkpoint restaurado',
                              description: restored.title,
                              tone: 'gold',
                            });
                          }
                        }}
                        title="Restaurar este estado en 1 clic"
                        className="inline-flex items-center gap-1 rounded-lg border border-[#D4AF37]/40 bg-[#D4AF37]/15 px-2 py-1 text-[10.5px] font-medium text-[#FCD34D] transition-colors hover:bg-[#D4AF37]/25"
                      >
                        <RotateCcw className="h-3 w-3" aria-hidden="true" />
                        Restaurar
                      </button>
                      <button
                        type="button"
                        aria-label="Eliminar checkpoint"
                        onClick={() => deleteCheckpoint(cp.id)}
                        className="rounded-lg p-1 text-[#9DB2AC] transition-colors hover:bg-white/10 hover:text-[#FB7185]"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  {expanded && (
                    <div className="border-t border-white/10 p-3">
                      <VisualDiffViewer
                        filePath={cp.targetPath}
                        before={cp.beforeContent}
                        after={cp.afterContent}
                        compact
                      />
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {checkpoints.length > 0 && (
          <footer className="flex items-center justify-between border-t border-white/10 bg-[#0C1412] px-4 py-2.5 text-[11px] text-[#9DB2AC]">
            <span>Persistencia local segura</span>
            <button
              type="button"
              onClick={() => {
                clearCheckpoints();
                pushToast({
                  title: 'Historial limpio',
                  description: 'Se eliminaron los checkpoints locales.',
                  tone: 'cyan',
                });
              }}
              className="text-[#FB7185] hover:underline"
            >
              Limpiar historial
            </button>
          </footer>
        )}
      </aside>
    </div>
  );
}
