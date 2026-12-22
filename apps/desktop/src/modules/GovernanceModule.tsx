import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  GitPullRequest,
  Lock,
  Plus,
  ShieldAlert,
  X,
} from 'lucide-react';
import type {
  DecisionImpact,
  DecisionRecord,
  WarningSeverity,
  WorkspaceRole,
  WorkspaceWarning,
} from '@quetzalcoatl/contracts';
import { api } from '../lib/api.ts';

interface Props {
  workspaceId: string;
  token: string;
  role: WorkspaceRole;
  warnings: WorkspaceWarning[];
  decisions: DecisionRecord[];
  onRefresh: () => Promise<void>;
  onInspectDiff: (path?: string) => void;
}

export function GovernanceModule({
  workspaceId,
  token,
  role,
  warnings,
  decisions,
  onRefresh,
  onInspectDiff,
}: Props) {
  const [filter, setFilter] = useState<'all' | WarningSeverity>('all');
  const [showNewDecision, setShowNewDecision] = useState(false);
  const [decTitle, setDecTitle] = useState('');
  const [decSummary, setDecSummary] = useState('');
  const [decImpact, setDecImpact] = useState<DecisionImpact>('medium');
  const [decFiles, setDecFiles] = useState('');
  const [decChangeset, setDecChangeset] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const isAdmin = role === 'owner' || role === 'admin';
  const filteredWarnings = warnings.filter(
    (w) => filter === 'all' || w.severity === filter,
  );

  async function handleReview(warning: WorkspaceWarning) {
    setError(null);
    try {
      await api.reviewWarning(workspaceId, warning.id, token);
      await onRefresh();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'No se pudo marcar como revisada.',
      );
    }
  }

  async function handleCreateDecision(e: React.FormEvent) {
    e.preventDefault();
    if (!decTitle.trim() || !decSummary.trim()) return;
    setSaving(true);
    setError(null);
    try {
      await api.createDecision(workspaceId, token, {
        title: decTitle.trim(),
        summary: decSummary.trim(),
        impact: decImpact,
        status: isAdmin ? 'approved' : 'proposed',
        affectedFiles: decFiles
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        changesetId: decChangeset.trim() || null,
      });
      setDecTitle('');
      setDecSummary('');
      setDecFiles('');
      setDecChangeset('');
      setShowNewDecision(false);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error registrando ADR.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="h-full overflow-y-auto px-6 py-5">
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold text-[var(--text-primary)]">
              Advertencias, Decisiones e Impactos
            </h1>
            <p className="text-xs text-[var(--text-secondary)]">
              Alertas activas de seguridad/presupuesto y registro de ADRs ligados a ChangeSets y PRs.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowNewDecision((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--button-primary-bg)] px-3 py-1.5 text-xs font-medium text-white hover:bg-[var(--button-primary-hover)]"
          >
            {showNewDecision ? (
              <>
                <X className="h-3.5 w-3.5" />
                Cerrar
              </>
            ) : (
              <>
                <Plus className="h-3.5 w-3.5" />
                Registrar ADR
              </>
            )}
          </button>
        </div>

        {error && (
          <div className="rounded-lg border border-[var(--status-fail-border)] bg-[var(--status-fail-bg)] px-3 py-2 text-xs text-[var(--status-fail)]">
            {error}
          </div>
        )}

        {/* Warnings section */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
              Advertencias activas ({filteredWarnings.length})
            </h2>
            <div className="flex items-center gap-1">
              {(['all', 'critical', 'warning', 'info'] as const).map((sev) => (
                <button
                  key={sev}
                  type="button"
                  onClick={() => setFilter(sev)}
                  className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    filter === sev
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                      : 'border-[var(--border-default)] bg-[var(--surface-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {sev === 'all'
                    ? 'Todas'
                    : sev === 'critical'
                      ? 'Crítica'
                      : sev === 'warning'
                        ? 'Advertencia'
                        : 'Info'}
                </button>
              ))}
            </div>
          </div>

          <div className="divide-y divide-[var(--border-default)] overflow-hidden rounded-xl border border-[var(--border-default)] bg-[var(--surface-canvas)]">
            {filteredWarnings.length === 0 ? (
              <div className="p-5 text-center text-xs text-[var(--text-secondary)]">
                Sin advertencias para este filtro.
              </div>
            ) : (
              filteredWarnings.map((w) => {
                const blockedForMember = w.severity === 'critical' && !isAdmin;
                return (
                  <article key={w.id} className="space-y-2 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-2.5">
                        {w.severity === 'critical' && (
                          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-fail)]" />
                        )}
                        {w.severity === 'warning' && (
                          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-warn)]" />
                        )}
                        {w.severity === 'info' && (
                          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-primary)]" />
                        )}
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-semibold text-[var(--text-primary)]">
                              {w.title}
                            </span>
                            {w.changesetId && (
                              <span className="inline-flex items-center gap-1 rounded border border-[var(--border-default)] bg-[var(--surface-subtle)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--accent-primary)]">
                                <GitPullRequest className="h-2.5 w-2.5" />
                                {w.changesetId}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-[var(--text-secondary)]">
                            {w.description}
                          </p>
                          {w.affectedFiles.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 pt-0.5">
                              {w.affectedFiles.map((file) => (
                                <code
                                  key={file}
                                  onClick={() => onInspectDiff(file)}
                                  className="cursor-pointer rounded border border-[var(--border-default)] bg-[var(--surface-subtle)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
                                >
                                  {file}
                                </code>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>

                      {w.status === 'reviewed' ? (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--status-pass-border)] bg-[var(--status-pass-bg)] px-2.5 py-0.5 text-[10px] font-medium text-[var(--status-pass)]">
                          <CheckCircle2 className="h-3 w-3" />
                          Revisada
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={blockedForMember}
                          onClick={() => void handleReview(w)}
                          title={
                            blockedForMember
                              ? 'Solo owner/admin pueden cerrar alertas críticas'
                              : 'Marcar como revisada'
                          }
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[var(--border-default)] bg-[var(--surface-subtle)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)] disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {blockedForMember && <Lock className="h-3 w-3" />}
                          {blockedForMember ? 'Solo owner/admin' : 'Marcar revisada'}
                        </button>
                      )}
                    </div>
                  </article>
                );
              })
            )}
          </div>
        </section>

        {/* New ADR form */}
        {showNewDecision && (
          <form
            onSubmit={handleCreateDecision}
            className="space-y-3 rounded-xl border border-[var(--border-default)] bg-[var(--surface-subtle)] p-4"
          >
            <div className="grid gap-2.5 md:grid-cols-3">
              <input
                type="text"
                required
                value={decTitle}
                onChange={(e) => setDecTitle(e.target.value)}
                placeholder="Título de la decisión técnica"
                className="rounded-lg border border-[var(--border-default)] bg-[var(--surface-canvas)] px-3 py-1.5 text-xs md:col-span-2"
              />
              <select
                value={decImpact}
                onChange={(e) => setDecImpact(e.target.value as DecisionImpact)}
                className="rounded-lg border border-[var(--border-default)] bg-[var(--surface-canvas)] px-2.5 py-1.5 text-xs"
              >
                <option value="high">Impacto: Alto</option>
                <option value="medium">Impacto: Medio</option>
                <option value="low">Impacto: Bajo</option>
              </select>
            </div>
            <textarea
              required
              rows={2}
              value={decSummary}
              onChange={(e) => setDecSummary(e.target.value)}
              placeholder="Resumen y justificación técnica…"
              className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--surface-canvas)] p-2.5 text-xs"
            />
            <div className="grid gap-2.5 md:grid-cols-3">
              <input
                type="text"
                value={decFiles}
                onChange={(e) => setDecFiles(e.target.value)}
                placeholder="Archivos (separados por coma)"
                className="rounded-lg border border-[var(--border-default)] bg-[var(--surface-canvas)] px-3 py-1.5 font-mono text-[11px] md:col-span-2"
              />
              <input
                type="text"
                value={decChangeset}
                onChange={(e) => setDecChangeset(e.target.value)}
                placeholder="ChangeSet (ej. CS-102)"
                className="rounded-lg border border-[var(--border-default)] bg-[var(--surface-canvas)] px-3 py-1.5 font-mono text-[11px]"
              />
            </div>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-[var(--button-primary-bg)] px-3.5 py-1.5 text-xs font-medium text-white disabled:opacity-50"
            >
              {saving ? 'Guardando…' : 'Guardar decisión'}
            </button>
          </form>
        )}

        {/* Decisions / ADRs section */}
        <section className="space-y-3">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
            Registro de decisiones (ADRs) ({decisions.length})
          </h2>
          <div className="divide-y divide-[var(--border-default)] overflow-hidden rounded-xl border border-[var(--border-default)] bg-[var(--surface-canvas)]">
            {decisions.map((d) => (
              <article key={d.id} className="space-y-2 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-[var(--accent-primary)]">
                      {d.code}
                    </span>
                    <span className="text-xs font-semibold text-[var(--text-primary)]">
                      {d.title}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                        d.impact === 'high'
                          ? 'bg-[var(--status-fail-bg)] text-[var(--status-fail)]'
                          : d.impact === 'medium'
                            ? 'bg-[var(--status-warn-bg)] text-[var(--status-warn-text)]'
                            : 'bg-[var(--status-pass-bg)] text-[var(--status-pass)]'
                      }`}
                    >
                      Impacto {d.impact === 'high' ? 'Alto' : d.impact === 'medium' ? 'Medio' : 'Bajo'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-[10px]">
                    {d.changesetId && (
                      <span className="font-mono text-[var(--text-secondary)]">
                        {d.changesetId}
                      </span>
                    )}
                    {d.prUrl && (
                      <a
                        href={d.prUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-medium text-[var(--accent-primary)] hover:underline"
                      >
                        PR
                        <ExternalLink className="h-2.5 w-2.5" />
                      </a>
                    )}
                  </div>
                </div>
                <p className="text-xs text-[var(--text-secondary)]">{d.summary}</p>
                {d.affectedFiles.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {d.affectedFiles.map((file) => (
                      <code
                        key={file}
                        onClick={() => onInspectDiff(file)}
                        className="cursor-pointer rounded border border-[var(--border-default)] bg-[var(--surface-subtle)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
                      >
                        {file}
                      </code>
                    ))}
                  </div>
                )}
              </article>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
