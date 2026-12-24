import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  GitPullRequest,
  Lock,
  Plus,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import type {
  DecisionImpact,
  DecisionRecord,
  MaskedProviderKey,
  WarningSeverity,
  WorkspaceRole,
  WorkspaceWarning,
} from '@quetzalcoatl/contracts';
import { api, type HealthResponse } from '../lib/api.ts';

interface Props {
  workspaceId: string;
  token: string;
  role: WorkspaceRole;
  warnings: WorkspaceWarning[];
  decisions: DecisionRecord[];
  health: HealthResponse | null;
  keys: MaskedProviderKey[];
  protectedPaths: string[];
  onRefresh: () => Promise<void>;
  onInspectDiff: (path?: string) => void;
}

type AdrStatusLabel = 'proposed' | 'accepted' | 'obsolete';

interface QuickCheckReport {
  checkedAt: string;
  items: Array<{ label: string; ok: boolean; detail: string }>;
}

export function GovernanceModule({
  workspaceId,
  token,
  role,
  warnings,
  decisions,
  health,
  keys,
  protectedPaths,
  onRefresh,
  onInspectDiff,
}: Props) {
  const [filter, setFilter] = useState<'all' | WarningSeverity>('all');
  const [showAdrModal, setShowAdrModal] = useState(false);
  const [selectedAdr, setSelectedAdr] = useState<DecisionRecord | null>(null);

  const [decTitle, setDecTitle] = useState('');
  const [decContext, setDecContext] = useState('');
  const [decDecision, setDecDecision] = useState('');
  const [decConsequences, setDecConsequences] = useState('');
  const [decImpact, setDecImpact] = useState<DecisionImpact>('medium');
  const [decStatus, setDecStatus] = useState<AdrStatusLabel>('proposed');
  const [decFiles, setDecFiles] = useState('');
  const [decChangeset, setDecChangeset] = useState('');

  const [quickReport, setQuickReport] = useState<QuickCheckReport | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const isAdmin = role === 'owner' || role === 'admin';
  const filteredWarnings = warnings.filter(
    (w) => filter === 'all' || w.severity === filter,
  );
  const criticalCount = warnings.filter(
    (w) => w.severity === 'critical' && w.status === 'open',
  ).length;
  const approvedAdrs = decisions.filter((d) => d.status === 'approved').length;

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

  async function runQuickGovernanceCheck() {
    setChecking(true);
    try {
      const liveHealth = await api.health().catch(() => health);
      const items = [
        {
          label: 'Salud del Control Plane (Render)',
          ok: liveHealth?.status === 'ok',
          detail:
            liveHealth?.status === 'ok'
              ? `En línea · almacenamiento ${liveHealth.storeMode} · cola ${liveHealth.queueEngine}`
              : 'No se pudo confirmar /health en este momento.',
        },
        {
          label: 'Bóveda BYOK y aislamiento de llaves',
          ok: keys.length > 0,
          detail:
            keys.length > 0
              ? `${keys.length} llave(s) cifrada(s) o en OS Keychain.`
              : 'Sin llaves BYOK configuradas aún.',
        },
        {
          label: 'Rutas protegidas en CI y backend',
          ok: protectedPaths.length > 0,
          detail:
            protectedPaths.length > 0
              ? `${protectedPaths.length} regla(s) activa(s) (.env*, crypto, auth, migraciones, workflows).`
              : 'Usando conjunto base de rutas protegidas del repositorio.',
        },
      ];
      setQuickReport({
        checkedAt: new Date().toLocaleTimeString('es-MX', { hour12: false }),
        items,
      });
    } finally {
      setChecking(false);
    }
  }

  async function handleCreateDecision(e: React.FormEvent) {
    e.preventDefault();
    if (!decTitle.trim() || !decDecision.trim()) return;
    setSaving(true);
    setError(null);
    const composedSummary = [
      decContext.trim() ? `Contexto: ${decContext.trim()}` : '',
      `Decisión: ${decDecision.trim()}`,
      decConsequences.trim() ? `Consecuencias: ${decConsequences.trim()}` : '',
      decStatus === 'obsolete' ? 'Estado editorial: Obsoleto' : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    try {
      await api.createDecision(workspaceId, token, {
        title: decTitle.trim(),
        summary: composedSummary,
        impact: decImpact,
        status: decStatus === 'accepted' && isAdmin ? 'approved' : 'proposed',
        affectedFiles: decFiles
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        changesetId: decChangeset.trim() || null,
      });
      setDecTitle('');
      setDecContext('');
      setDecDecision('');
      setDecConsequences('');
      setDecFiles('');
      setDecChangeset('');
      setShowAdrModal(false);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error registrando ADR.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="qtz-enter h-full overflow-y-auto px-6 py-6">
      <div className="mx-auto max-w-[1440px] space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-[24px] font-semibold tracking-tight text-[#0F1C20]">
              Gobernanza y ADRs
            </h1>
            <p className="mt-1 text-[13px] text-[#43565C]">
              Alertas activas de seguridad, reglas de protección y registro estructurado de decisiones de arquitectura
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={checking}
              onClick={() => void runQuickGovernanceCheck()}
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-[#DCE4E2] bg-white/85 px-3.5 text-[13px] font-medium text-[#0F1C20] hover:border-[#0D9488]"
            >
              <ShieldCheck className="h-4 w-4 text-[#0D9488]" aria-hidden="true" />
              {checking ? 'Verificando...' : 'Chequeo rápido'}
            </button>
            <button
              type="button"
              onClick={() => setShowAdrModal(true)}
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#0D9488] px-4 text-[13px] font-medium text-white shadow-[0_8px_20px_-8px_rgba(13,148,136,0.55)] hover:bg-[#0F766E]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Registrar ADR
            </button>
          </div>
        </div>

        {/* 3 Compact Summary KPIs */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="qtz-glass-card flex items-center justify-between rounded-2xl px-5 py-4">
            <div>
              <div className="text-[12px] font-medium text-[#43565C]">
                Alertas críticas
              </div>
              <div className="mt-1 font-mono text-[26px] font-semibold text-[#0F1C20] tabular-nums">
                {criticalCount}
              </div>
            </div>
            <span
              className={`flex h-10 w-10 items-center justify-center rounded-full ${
                criticalCount > 0
                  ? 'bg-[#FFF1F2] text-[#BE123C]'
                  : 'bg-[#F0FDFA] text-[#0D9488]'
              }`}
            >
              <ShieldAlert className="h-5 w-5" aria-hidden="true" />
            </span>
          </div>

          <div className="qtz-glass-card flex items-center justify-between rounded-2xl px-5 py-4">
            <div>
              <div className="text-[12px] font-medium text-[#43565C]">
                ADRs aprobados
              </div>
              <div className="mt-1 font-mono text-[26px] font-semibold text-[#0F1C20] tabular-nums">
                {approvedAdrs}/{decisions.length}
              </div>
            </div>
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#ECFEFF] text-[#0891B2]">
              <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
            </span>
          </div>

          <div className="qtz-glass-card flex items-center justify-between rounded-2xl px-5 py-4">
            <div>
              <div className="text-[12px] font-medium text-[#43565C]">
                Reglas de protección activas
              </div>
              <div className="mt-1 font-mono text-[26px] font-semibold text-[#0F1C20] tabular-nums">
                {Math.max(protectedPaths.length, 6)}
              </div>
            </div>
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#FFFBEB] text-[#D97706]">
              <Lock className="h-5 w-5" aria-hidden="true" />
            </span>
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-4 py-2.5 text-[12.5px] text-[#BE123C]">
            {error}
          </div>
        )}

        {/* Quick Diagnostic Report */}
        {quickReport && (
          <section className="qtz-glass-card rounded-2xl p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-display text-[14px] font-semibold text-[#0F1C20]">
                Diagnóstico de gobernanza ({quickReport.checkedAt})
              </h2>
              <button
                type="button"
                onClick={() => setQuickReport(null)}
                className="text-[11px] text-[#647980] hover:text-[#0F1C20]"
              >
                Ocultar
              </button>
            </div>
            <div className="grid gap-3 md:grid-cols-3">
              {quickReport.items.map((item) => (
                <div
                  key={item.label}
                  className={`rounded-xl border p-3.5 text-[12px] ${
                    item.ok
                      ? 'border-[#99F6E4] bg-[#F0FDFA]'
                      : 'border-[#FDE68A] bg-[#FFFBEB]'
                  }`}
                >
                  <div className="font-semibold text-[#0F1C20]">{item.label}</div>
                  <p className="mt-1 text-[11.5px] text-[#43565C]">{item.detail}</p>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Balanced 2-column split */}
        <div className="grid gap-5 xl:grid-cols-12">
          {/* Warnings Column */}
          <section className="qtz-glass-card flex flex-col overflow-hidden rounded-2xl xl:col-span-6">
            <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCE4E2]/80 px-5 py-3.5">
              <h2 className="font-display text-[15px] font-semibold text-[#0F1C20]">
                Advertencias activas ({filteredWarnings.length})
              </h2>
              <div className="flex flex-wrap gap-1">
                {(['all', 'critical', 'warning', 'info'] as const).map((sev) => (
                  <button
                    key={sev}
                    type="button"
                    onClick={() => setFilter(sev)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      filter === sev
                        ? 'bg-[#0B1215] text-white'
                        : 'bg-[#F4F7F6] text-[#43565C] hover:text-[#0F1C20]'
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
            </header>

            <div className="divide-y divide-[#DCE4E2]/70">
              {filteredWarnings.length === 0 ? (
                <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
                  <ShieldCheck className="h-8 w-8 text-[#0D9488]" aria-hidden="true" />
                  <div className="mt-3 font-display text-[15px] font-semibold text-[#0F1C20]">
                    Sin advertencias activas para este filtro
                  </div>
                  <p className="mt-1 max-w-sm text-[12px] text-[#43565C]">
                    Ejecuta un chequeo rápido para validar Render, llaves BYOK y reglas de rutas protegidas.
                  </p>
                  <button
                    type="button"
                    onClick={() => void runQuickGovernanceCheck()}
                    className="mt-4 rounded-xl bg-[#0D9488] px-4 py-2 text-[12px] font-medium text-white hover:bg-[#0F766E]"
                  >
                    Ejecutar chequeo rápido de gobernanza
                  </button>
                </div>
              ) : (
                filteredWarnings.map((w) => {
                  const blockedForMember = w.severity === 'critical' && !isAdmin;
                  return (
                    <article key={w.id} className="space-y-2 p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-start gap-2.5">
                          {w.severity === 'critical' ? (
                            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#BE123C]" aria-hidden="true" />
                          ) : w.severity === 'warning' ? (
                            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#D97706]" aria-hidden="true" />
                          ) : (
                            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#0891B2]" aria-hidden="true" />
                          )}
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-[13px] font-semibold text-[#0F1C20]">
                                {w.title}
                              </span>
                              {w.changesetId && (
                                <span className="inline-flex items-center gap-1 rounded bg-[#ECFEFF] px-1.5 py-0.5 font-mono text-[10px] text-[#0E7490]">
                                  <GitPullRequest className="h-2.5 w-2.5" aria-hidden="true" />
                                  {w.changesetId}
                                </span>
                              )}
                            </div>
                            <p className="text-[12px] text-[#43565C]">{w.description}</p>
                            {w.affectedFiles.length > 0 && (
                              <div className="flex flex-wrap gap-1">
                                {w.affectedFiles.map((file) => (
                                  <button
                                    key={file}
                                    type="button"
                                    onClick={() => onInspectDiff(file)}
                                    className="rounded border border-[#DCE4E2] bg-[#F4F7F6] px-1.5 py-0.5 font-mono text-[10px] text-[#0F1C20] hover:border-[#0D9488]"
                                  >
                                    {file}
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                        {w.status === 'reviewed' ? (
                          <span className="shrink-0 rounded-full border border-[#99F6E4] bg-[#F0FDFA] px-2.5 py-0.5 text-[10.5px] font-medium text-[#0F766E]">
                            Revisada
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={blockedForMember}
                            onClick={() => void handleReview(w)}
                            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#DCE4E2] bg-white px-2.5 py-1 text-[11px] font-medium text-[#0F1C20] hover:border-[#0D9488] disabled:opacity-50"
                          >
                            {blockedForMember && <Lock className="h-3 w-3" aria-hidden="true" />}
                            {blockedForMember ? 'Solo admin' : 'Revisada'}
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })
              )}
            </div>
          </section>

          {/* ADRs Column */}
          <section className="qtz-glass-card flex flex-col overflow-hidden rounded-2xl xl:col-span-6">
            <header className="flex items-center justify-between border-b border-[#DCE4E2]/80 px-5 py-3.5">
              <h2 className="font-display text-[15px] font-semibold text-[#0F1C20]">
                Registro de Decisiones (ADRs) ({decisions.length})
              </h2>
              <button
                type="button"
                onClick={() => setShowAdrModal(true)}
                className="text-[12px] font-medium text-[#0F766E] hover:underline"
              >
                + Nuevo ADR
              </button>
            </header>

            <div className="divide-y divide-[#DCE4E2]/70">
              {decisions.length === 0 ? (
                <div className="px-6 py-12 text-center text-[12.5px] text-[#647980]">
                  Aún no hay ADRs registrados. Documenta decisiones técnicas con su contexto y consecuencias.
                </div>
              ) : (
                decisions.map((d) => (
                  <article
                    key={d.id}
                    onClick={() => setSelectedAdr(d)}
                    className="cursor-pointer space-y-2 p-4 transition-colors hover:bg-[#F0FDFA]/50"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[11.5px] font-semibold text-[#0F766E]">
                          {d.code}
                        </span>
                        <span className="text-[13px] font-semibold text-[#0F1C20]">
                          {d.title}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                            d.status === 'approved'
                              ? 'bg-[#F0FDFA] text-[#0F766E]'
                              : d.status === 'superseded'
                                ? 'bg-[#EBF1EF] text-[#647980]'
                                : 'bg-[#FFFBEB] text-[#92400E]'
                          }`}
                        >
                          {d.status === 'approved'
                            ? 'Aceptado'
                            : d.status === 'superseded'
                              ? 'Obsoleto'
                              : 'Propuesto'}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                            d.impact === 'high'
                              ? 'bg-[#FFF1F2] text-[#BE123C]'
                              : d.impact === 'medium'
                                ? 'bg-[#FFFBEB] text-[#92400E]'
                                : 'bg-[#F0FDFA] text-[#0F766E]'
                          }`}
                        >
                          Impacto {d.impact === 'high' ? 'Alto' : d.impact === 'medium' ? 'Medio' : 'Bajo'}
                        </span>
                      </div>
                    </div>
                    <p className="line-clamp-2 text-[12px] text-[#43565C]">{d.summary}</p>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-[#647980]">
                      <div className="flex flex-wrap gap-1">
                        {d.affectedFiles.slice(0, 3).map((file) => (
                          <code
                            key={file}
                            className="rounded bg-[#F4F7F6] px-1.5 py-0.5 font-mono text-[10px] text-[#43565C]"
                          >
                            {file}
                          </code>
                        ))}
                      </div>
                      {d.prUrl && (
                        <a
                          href={d.prUrl}
                          target="_blank"
                          rel="noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-center gap-1 font-medium text-[#0F766E] hover:underline"
                        >
                          PR <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        </a>
                      )}
                    </div>
                  </article>
                ))
              )}
            </div>
          </section>
        </div>
      </div>

      {/* Create ADR Modal */}
      {showAdrModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1215]/50 p-6 backdrop-blur-[2px]"
          onClick={() => setShowAdrModal(false)}
        >
          <form
            onSubmit={handleCreateDecision}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90vh] w-full max-w-xl space-y-4 overflow-y-auto rounded-2xl border border-[#DCE4E2] bg-white p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-[17px] font-semibold text-[#0F1C20]">
                Registrar decisión de arquitectura (ADR)
              </h3>
              <button
                type="button"
                onClick={() => setShowAdrModal(false)}
                className="rounded-lg p-1 text-[#647980] hover:bg-[#F4F7F6]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <input
                required
                value={decTitle}
                onChange={(e) => setDecTitle(e.target.value)}
                placeholder="Título del ADR"
                className="rounded-xl border border-[#DCE4E2] bg-[#F4F7F6] px-3 py-2 text-[13px] sm:col-span-2"
              />
              <select
                value={decImpact}
                onChange={(e) => setDecImpact(e.target.value as DecisionImpact)}
                className="rounded-xl border border-[#DCE4E2] bg-[#F4F7F6] px-2.5 py-2 text-[12.5px]"
              >
                <option value="high">Impacto: Alto</option>
                <option value="medium">Impacto: Medio</option>
                <option value="low">Impacto: Bajo</option>
              </select>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <select
                value={decStatus}
                onChange={(e) => setDecStatus(e.target.value as AdrStatusLabel)}
                className="rounded-xl border border-[#DCE4E2] bg-[#F4F7F6] px-2.5 py-2 text-[12.5px]"
              >
                <option value="proposed">Estado: Propuesto</option>
                <option value="accepted">Estado: Aceptado</option>
                <option value="obsolete">Estado: Obsoleto</option>
              </select>
              <input
                value={decChangeset}
                onChange={(e) => setDecChangeset(e.target.value)}
                placeholder="ChangeSet (ej. CS-102)"
                className="rounded-xl border border-[#DCE4E2] bg-[#F4F7F6] px-3 py-2 font-mono text-[12px]"
              />
            </div>

            <textarea
              rows={2}
              value={decContext}
              onChange={(e) => setDecContext(e.target.value)}
              placeholder="Contexto: ¿qué problema o restricción motiva este ADR?"
              className="w-full rounded-xl border border-[#DCE4E2] bg-[#F4F7F6] p-3 text-[12.5px]"
            />
            <textarea
              required
              rows={3}
              value={decDecision}
              onChange={(e) => setDecDecision(e.target.value)}
              placeholder="Decisión tomada..."
              className="w-full rounded-xl border border-[#DCE4E2] bg-[#F4F7F6] p-3 text-[12.5px]"
            />
            <textarea
              rows={2}
              value={decConsequences}
              onChange={(e) => setDecConsequences(e.target.value)}
              placeholder="Consecuencias y trade-offs esperados..."
              className="w-full rounded-xl border border-[#DCE4E2] bg-[#F4F7F6] p-3 text-[12.5px]"
            />
            <input
              value={decFiles}
              onChange={(e) => setDecFiles(e.target.value)}
              placeholder="Archivos afectados (separados por coma)"
              className="w-full rounded-xl border border-[#DCE4E2] bg-[#F4F7F6] px-3 py-2 font-mono text-[11.5px]"
            />

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAdrModal(false)}
                className="rounded-xl border border-[#DCE4E2] bg-white px-4 py-2 text-[12px] font-medium"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-xl bg-[#0D9488] px-4 py-2 text-[12px] font-medium text-white hover:bg-[#0F766E] disabled:opacity-50"
              >
                {saving ? 'Guardando...' : 'Guardar ADR'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ADR Detail Viewer */}
      {selectedAdr && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1215]/50 p-6 backdrop-blur-[2px]"
          onClick={() => setSelectedAdr(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl space-y-4 rounded-2xl border border-[#DCE4E2] bg-white p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="font-mono text-[12px] font-semibold text-[#0F766E]">
                  {selectedAdr.code}
                </div>
                <h3 className="font-display text-[18px] font-semibold text-[#0F1C20]">
                  {selectedAdr.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedAdr(null)}
                className="rounded-lg p-1 text-[#647980] hover:bg-[#F4F7F6]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <pre className="max-h-72 overflow-y-auto whitespace-pre-wrap rounded-xl bg-[#F4F7F6] p-4 font-sans text-[13px] leading-relaxed text-[#0F1C20]">
              {selectedAdr.summary}
            </pre>
            {selectedAdr.affectedFiles.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {selectedAdr.affectedFiles.map((file) => (
                  <button
                    key={file}
                    type="button"
                    onClick={() => {
                      onInspectDiff(file);
                      setSelectedAdr(null);
                    }}
                    className="rounded-lg border border-[#DCE4E2] bg-white px-2 py-1 font-mono text-[11px] text-[#0F766E] hover:border-[#0D9488]"
                  >
                    {file}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
