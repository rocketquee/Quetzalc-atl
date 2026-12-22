import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  GitBranch,
  GitMerge,
  GitPullRequest,
  Lock,
  MessageSquareWarning,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type {
  AIProvider,
  ChangeSetRecord,
  ChangeSetStatus,
  PreflightSecurityReport,
  WorkspaceRole,
} from '@quetzalcoatl/contracts';
import {
  ActivityHeader,
  ChangeSetReviewCard,
  TaskProgressCard,
  type ChangeSetFileStat,
  type LiveExecutionStep,
} from '../components/live-execution/index.ts';
import { UnifiedComposer } from '../components/workspace/UnifiedComposer.tsx';
import { api, type ProviderInfo } from '../lib/api.ts';
import { PHASE1_CHANGESET_FILES } from '../lib/workspace-data.ts';

interface Props {
  workspaceId: string;
  token: string;
  role: WorkspaceRole;
  contextVersionId: string;
  protectedPaths: string[];
  providers: ProviderInfo[];
  changesets: ChangeSetRecord[];
  selectedChangeSet: ChangeSetRecord | null;
  onSelectChangeSet: (cs: ChangeSetRecord) => void;
  onRefresh: () => Promise<void>;
  onInspectDiff: (path?: string) => void;
}

const STATUS_BADGE: Record<ChangeSetStatus, { label: string; className: string }> = {
  DRAFT: {
    label: 'Borrador',
    className:
      'border-[var(--border-default)] bg-[var(--surface-subtle)] text-[var(--text-secondary)]',
  },
  AUDITING: {
    label: 'Auditando',
    className:
      'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-primary)]',
  },
  PENDING_ADMIN_APPROVAL: {
    label: 'Esperando Admin',
    className:
      'border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] text-[var(--status-warn-text)]',
  },
  CHANGES_REQUESTED: {
    label: 'Ajustes pedidos',
    className:
      'border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] text-[var(--status-warn-text)]',
  },
  BLOCKED: {
    label: 'Bloqueado',
    className:
      'border-[var(--status-fail-border)] bg-[var(--status-fail-bg)] text-[var(--status-fail)]',
  },
  MERGED: {
    label: 'Fusionado',
    className:
      'border-[var(--status-pass-border)] bg-[var(--status-pass-bg)] text-[var(--status-pass)]',
  },
  REJECTED: {
    label: 'Rechazado',
    className:
      'border-[var(--status-fail-border)] bg-[var(--status-fail-bg)] text-[var(--status-fail)]',
  },
};

export function AuditModule({
  workspaceId,
  token,
  role,
  contextVersionId,
  protectedPaths,
  providers,
  changesets,
  selectedChangeSet,
  onSelectChangeSet,
  onRefresh,
  onInspectDiff,
}: Props) {
  const activeCs = selectedChangeSet;
  const isAdmin = role === 'owner' || role === 'admin';

  const [filesText, setFilesText] = useState(
    (activeCs?.files.map((f) => f.path) ?? PHASE1_CHANGESET_FILES.map((f) => f.path)).join('\n'),
  );
  const [diffText, setDiffText] = useState(
    activeCs?.diffContent ?? '+ export function checkStatus() { return "ok"; }',
  );
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [report, setReport] = useState<PreflightSecurityReport | null>(null);
  const [decisionComment, setDecisionComment] = useState('');
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [progressExpanded, setProgressExpanded] = useState(true);

  const [prompt, setPrompt] = useState('');
  const [provider, setProvider] = useState<AIProvider>('anthropic');
  const [modelId, setModelId] = useState('claude-sonnet-4-20250514');
  const [auditNote, setAuditNote] = useState<string | null>(null);

  const latestAudit = activeCs?.latestAudit ?? null;
  const deterministic = latestAudit?.deterministicSummary ?? null;
  const semantic = latestAudit?.semanticSummary ?? null;

  const reviewFiles: ChangeSetFileStat[] =
    activeCs && activeCs.files.length > 0
      ? activeCs.files.map((f) => ({
          path: f.path,
          additions: f.additions,
          deletions: f.deletions,
          protectedPath: f.protectedPath,
        }))
      : PHASE1_CHANGESET_FILES;

  const steps: LiveExecutionStep[] = [
    {
      id: 'preflight',
      label: 'Preflight rutas protegidas',
      detail: deterministic
        ? `${deterministic.protectedPathsHit.length} hits`
        : report
          ? `${report.protectedPathsHit.length} hits`
          : 'listo',
      status: loading ? 'in_progress' : 'done',
    },
    {
      id: 'secrets',
      label: 'Escaneo de secretos (Gitleaks)',
      detail: deterministic
        ? `${deterministic.secretFindings.length} alertas`
        : 'ci.yml',
      status:
        deterministic && deterministic.secretFindings.length > 0
          ? 'paused'
          : 'done',
    },
    {
      id: 'checks',
      label: 'Check Runs (lint, typecheck, test)',
      detail: deterministic
        ? `${deterministic.checkRuns.filter((c) => c.conclusion === 'success').length}/${deterministic.checkRuns.length || 0} OK`
        : 'sin runs',
      status:
        deterministic && deterministic.failedChecks.length > 0
          ? 'paused'
          : deterministic && deterministic.pendingChecks.length > 0
            ? 'in_progress'
            : 'done',
    },
    {
      id: 'approval',
      label:
        activeCs?.status === 'MERGED'
          ? 'Fusionado en main'
          : activeCs?.status === 'REJECTED'
            ? 'Rechazado por Admin'
            : 'Aprobación del Admin (anti-TOCTOU)',
      detail: activeCs ? activeCs.headSha.slice(0, 7) : 'human-in-the-loop',
      status:
        activeCs?.status === 'MERGED'
          ? 'done'
          : activeCs?.status === 'BLOCKED' || latestAudit?.semaphore === 'red'
            ? 'paused'
            : 'pending',
    },
  ];

  async function runCheck(overrideFiles?: string[]) {
    setLoading(true);
    setError(null);
    try {
      const filePaths =
        overrideFiles ??
        filesText
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean);
      const res = await api.runPreflight(workspaceId, token, {
        filePaths,
        diffContent: diffText,
      });
      setReport(res.report);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error ejecutando preflight');
    } finally {
      setLoading(false);
    }
  }

  async function handleReaudit() {
    if (!activeCs) return;
    setActionBusy(true);
    setError(null);
    setActionMessage(null);
    try {
      await api.auditChangeSet(activeCs.id, token);
      await onRefresh();
      setActionMessage(`Auditoría actualizada para ${activeCs.headSha.slice(0, 7)}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo re-auditar');
    } finally {
      setActionBusy(false);
    }
  }

  async function handleApprove() {
    if (!activeCs) return;
    setActionBusy(true);
    setError(null);
    setActionMessage(null);
    try {
      await api.approveChangeSet(activeCs.id, token, {
        expectedHeadSha: activeCs.headSha,
        comment: decisionComment.trim() || undefined,
        mergeMethod: 'squash',
      });
      setDecisionComment('');
      await onRefresh();
      setActionMessage(
        `ChangeSet fusionado validando expected_head_sha ${activeCs.headSha.slice(0, 7)}.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo aprobar');
    } finally {
      setActionBusy(false);
    }
  }

  async function handleRequestChanges() {
    if (!activeCs) return;
    const comment =
      decisionComment.trim() ||
      'Por favor revisa los hallazgos de auditoría y vuelve a subir los cambios.';
    setActionBusy(true);
    setError(null);
    setActionMessage(null);
    try {
      await api.requestChangesChangeSet(activeCs.id, token, { comment });
      setDecisionComment('');
      await onRefresh();
      setActionMessage('Ajustes solicitados y registrados en la bitácora.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo pedir ajustes');
    } finally {
      setActionBusy(false);
    }
  }

  async function handleReject() {
    if (!activeCs) return;
    setActionBusy(true);
    setError(null);
    setActionMessage(null);
    try {
      await api.rejectChangeSet(activeCs.id, token, {
        comment: decisionComment.trim() || undefined,
      });
      setDecisionComment('');
      await onRefresh();
      setActionMessage('ChangeSet rechazado y PR cerrado sin fusionar.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo rechazar');
    } finally {
      setActionBusy(false);
    }
  }

  function handleReviewChangeSet() {
    const paths = reviewFiles.map((f) => f.path);
    setFilesText(paths.join('\n'));
    onInspectDiff(paths[0]);
    void runCheck(paths);
  }

  function handleComposerSubmit() {
    const trimmed = prompt.trim();
    setAuditNote(
      `Instrucción enviada a revisión (${provider} · ${modelId}): "${trimmed}"`,
    );
    setPrompt('');
    if (trimmed.includes('/preflight') || trimmed.includes('/audit')) {
      if (activeCs) {
        void handleReaudit();
      } else {
        void runCheck(reviewFiles.map((f) => f.path));
      }
    }
  }

  const canDecide =
    isAdmin &&
    activeCs !== null &&
    activeCs.status !== 'MERGED' &&
    activeCs.status !== 'REJECTED' &&
    !actionBusy;

  return (
    <div className="flex h-full flex-col">
      <div className="flex-1 overflow-y-auto px-6 py-5">
        <div className="mx-auto max-w-3xl space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[var(--text-secondary)]">
                <GitBranch className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                {activeCs
                  ? `${activeCs.branchName} → main`
                  : 'Sin ChangeSet seleccionado'}
              </div>
              <h1 className="mt-0.5 text-lg font-semibold text-[var(--text-primary)]">
                Auditoría & Cambios
              </h1>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-default)] bg-[var(--surface-subtle)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
              <ShieldCheck className="h-3.5 w-3.5 text-[var(--status-pass)]" />
              Human-in-the-loop
            </span>
          </div>

          {/* ChangeSets inbox */}
          {changesets.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {changesets.map((cs) => {
                const selected = activeCs?.id === cs.id;
                const badge = STATUS_BADGE[cs.status];
                return (
                  <button
                    key={cs.id}
                    type="button"
                    onClick={() => onSelectChangeSet(cs)}
                    className={`flex min-w-0 items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left text-[11px] transition-colors ${
                      selected
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)]'
                        : 'border-[var(--border-default)] bg-[var(--surface-canvas)] hover:bg-[var(--surface-subtle)]'
                    }`}
                  >
                    <span
                      className={`h-2 w-2 shrink-0 rounded-full ${
                        cs.latestAudit?.semaphore === 'red'
                          ? 'bg-[var(--status-fail)]'
                          : cs.latestAudit?.semaphore === 'amber'
                            ? 'bg-[var(--status-warn)]'
                            : 'bg-[var(--status-pass)]'
                      }`}
                    />
                    <span className="truncate font-mono font-medium text-[var(--text-primary)]">
                      {cs.branchName}
                    </span>
                    <span
                      className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${badge.className}`}
                    >
                      {badge.label}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {activeCs && (
            <div className="rounded-xl border border-[var(--border-default)] bg-[var(--surface-subtle)] px-4 py-3 text-xs leading-relaxed text-[var(--text-primary)]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="font-semibold">{activeCs.title}</strong>
                {activeCs.prNumber && (
                  <a
                    href={activeCs.prUrl ?? '#'}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-mono text-[10.5px] text-[var(--accent-primary)] hover:underline"
                  >
                    <GitPullRequest className="h-3 w-3" />
                    PR #{activeCs.prNumber}
                  </a>
                )}
              </div>
              {activeCs.description && (
                <p className="mt-1 text-[var(--text-secondary)]">
                  {activeCs.description}
                </p>
              )}
              {activeCs.needsRebase && (
                <div className="mt-2 rounded-lg border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-2.5 py-1.5 text-[11px] text-[var(--status-warn-text)]">
                  `main` avanzó después de esta auditoría: requiere rebase y re-auditoría antes de fusionar.
                </div>
              )}
            </div>
          )}

          <div className="space-y-2.5">
            <ActivityHeader
              elapsedLabel={latestAudit ? 'auditoría lista' : 'listo'}
              completedSteps={steps.filter((s) => s.status === 'done').length}
              totalSteps={steps.length}
              isRunning={loading || actionBusy}
              expanded={progressExpanded}
              onToggle={() => setProgressExpanded((prev) => !prev)}
            />

            {progressExpanded && (
              <div className="space-y-2.5">
                <TaskProgressCard steps={steps} />
                <ChangeSetReviewCard
                  files={reviewFiles}
                  defaultExpanded
                  runningTasksCount={loading || actionBusy ? 1 : 0}
                  branchName={activeCs?.branchName ?? 'feat/phase-2-github-audit'}
                  headSha={activeCs?.headSha}
                  prNumber={activeCs?.prNumber}
                  prUrl={activeCs?.prUrl}
                  footerLabel={
                    loading || actionBusy
                      ? '1 task running'
                      : activeCs?.status === 'MERGED'
                        ? 'Merged safely via expected_head_sha'
                        : activeCs?.status === 'BLOCKED'
                          ? 'Blocked by deterministic check'
                          : 'Awaiting admin review'
                  }
                  onReview={handleReviewChangeSet}
                  onSelectFile={(path) => onInspectDiff(path)}
                />
              </div>
            )}
          </div>

          {/* Check Runs & AI Semantic Audit */}
          {deterministic && (
            <section className="space-y-3 rounded-xl border border-[var(--border-default)] bg-[var(--surface-canvas)] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold">
                  {latestAudit?.semaphore === 'green' && (
                    <>
                      <CheckCircle2 className="h-4 w-4 text-[var(--status-pass)]" />
                      <span className="text-[var(--status-pass)]">
                        Semáforo verde — listo para aprobación
                      </span>
                    </>
                  )}
                  {latestAudit?.semaphore === 'amber' && (
                    <>
                      <AlertTriangle className="h-4 w-4 text-[var(--status-warn)]" />
                      <span className="text-[var(--status-warn)]">
                        Semáforo ámbar — revisión reforzada
                      </span>
                    </>
                  )}
                  {latestAudit?.semaphore === 'red' && (
                    <>
                      <ShieldAlert className="h-4 w-4 text-[var(--status-fail)]" />
                      <span className="text-[var(--status-fail)]">
                        Alerta roja — revisión obligatoria owner/admin
                      </span>
                    </>
                  )}
                </div>
                {semantic && (
                  <span className="rounded-full border border-[var(--border-default)] bg-[var(--surface-subtle)] px-2 py-0.5 font-mono text-[10px] text-[var(--text-secondary)] tabular-nums">
                    Riesgo: {semantic.riskScore}/100 ·{' '}
                    {semantic.engine === 'ai_gateway' ? 'AI Gateway' : 'Determinista'}
                  </span>
                )}
              </div>

              {deterministic.checkRuns.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {deterministic.checkRuns.map((run) => {
                    const ok = run.conclusion === 'success';
                    const neutral =
                      run.conclusion === 'neutral' || run.conclusion === 'skipped';
                    return (
                      <span
                        key={run.name}
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[10.5px] ${
                          ok
                            ? 'border-[var(--status-pass-border)] bg-[var(--status-pass-bg)] text-[var(--status-pass)]'
                            : neutral
                              ? 'border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] text-[var(--status-warn-text)]'
                              : 'border-[var(--status-fail-border)] bg-[var(--status-fail-bg)] text-[var(--status-fail)]'
                        }`}
                      >
                        {run.name}: {run.conclusion ?? run.status}
                      </span>
                    );
                  })}
                </div>
              )}

              {semantic && (
                <div className="space-y-2 text-xs text-[var(--text-secondary)]">
                  <p>{semantic.summary}</p>
                  {semantic.findings.map((finding, idx) => (
                    <div
                      key={`${finding.title}-${idx}`}
                      className="rounded-lg border border-[var(--border-default)] bg-[var(--surface-subtle)] px-3 py-2 text-[11px]"
                    >
                      <div className="flex flex-wrap items-center gap-2 font-medium text-[var(--text-primary)]">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] uppercase ${
                            finding.severity === 'critical'
                              ? 'bg-[var(--status-fail-bg)] text-[var(--status-fail)]'
                              : finding.severity === 'warning'
                                ? 'bg-[var(--status-warn-bg)] text-[var(--status-warn-text)]'
                                : 'bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                          }`}
                        >
                          {finding.severity}
                        </span>
                        <span>{finding.title}</span>
                      </div>
                      <div className="mt-1 text-[var(--text-secondary)]">
                        {finding.recommendation}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Admin Approval Panel (Anti-TOCTOU) */}
          {activeCs && (
            <section className="space-y-3 rounded-xl border border-[var(--border-default)] bg-[var(--surface-subtle)] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-[var(--text-primary)]">
                  Decisión del Admin (Human-in-the-loop)
                </div>
                <div className="font-mono text-[10px] text-[var(--text-secondary)]">
                  expected_head_sha:{' '}
                  <code className="rounded border border-[var(--border-default)] bg-[var(--surface-canvas)] px-1.5 py-0.5 text-[var(--text-primary)]">
                    {activeCs.headSha.slice(0, 12)}
                  </code>
                </div>
              </div>

              <input
                type="text"
                value={decisionComment}
                onChange={(e) => setDecisionComment(e.target.value)}
                disabled={!isAdmin}
                placeholder={
                  isAdmin
                    ? 'Comentario opcional para approve/reject o motivo de ajustes…'
                    : 'Solo owner/admin pueden aprobar, pedir ajustes o rechazar.'
                }
                className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--surface-canvas)] px-3 py-1.5 text-xs text-[var(--text-primary)] disabled:opacity-60"
              />

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={!canDecide || activeCs.status === 'BLOCKED'}
                  onClick={() => void handleApprove()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--button-primary-bg)] px-3 py-1.5 text-xs font-medium text-white hover:bg-[var(--button-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isAdmin ? (
                    <GitMerge className="h-3.5 w-3.5" />
                  ) : (
                    <Lock className="h-3.5 w-3.5" />
                  )}
                  Aprobar y fusionar
                </button>
                <button
                  type="button"
                  disabled={!canDecide}
                  onClick={() => void handleRequestChanges()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--status-warn-border)] bg-[var(--surface-canvas)] px-3 py-1.5 text-xs font-medium text-[var(--status-warn-text)] hover:bg-[var(--status-warn-bg)] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <MessageSquareWarning className="h-3.5 w-3.5" />
                  Pedir ajustes
                </button>
                <button
                  type="button"
                  disabled={!canDecide}
                  onClick={() => void handleReject()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--status-fail-border)] bg-[var(--surface-canvas)] px-3 py-1.5 text-xs font-medium text-[var(--status-fail)] hover:bg-[var(--status-fail-bg)] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <XCircle className="h-3.5 w-3.5" />
                  Rechazar
                </button>
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => void handleReaudit()}
                  className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--surface-canvas)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${actionBusy ? 'animate-spin' : ''}`} />
                  Re-auditar
                </button>
              </div>

              {activeCs.approvalEvents.length > 0 && (
                <div className="space-y-1 border-t border-[var(--border-default)] pt-2.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                    Bitácora inmutable (approval_events)
                  </div>
                  {activeCs.approvalEvents.map((ev) => (
                    <div
                      key={ev.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--border-default)] bg-[var(--surface-canvas)] px-2.5 py-1.5 text-[11px]"
                    >
                      <span className="font-medium text-[var(--text-primary)]">
                        {ev.action === 'approve_merge'
                          ? 'Aprobado y fusionado'
                          : ev.action === 'request_changes'
                            ? 'Ajustes solicitados'
                            : 'Rechazado'}
                        {ev.comment ? ` — ${ev.comment}` : ''}
                      </span>
                      <span className="font-mono text-[10px] text-[var(--text-secondary)]">
                        {ev.expectedHeadSha?.slice(0, 7) ?? 'n/a'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {error && (
            <div className="rounded-lg border border-[var(--status-fail-border)] bg-[var(--status-fail-bg)] px-3 py-2 text-xs text-[var(--status-fail)]">
              {error}
            </div>
          )}

          {actionMessage && (
            <div className="rounded-lg border border-[var(--status-pass-border)] bg-[var(--status-pass-bg)] px-3 py-2 text-xs text-[var(--status-pass)]">
              {actionMessage}
            </div>
          )}

          {report && (
            <div className="space-y-2 rounded-xl border border-[var(--border-default)] bg-[var(--surface-canvas)] p-4 text-xs">
              <div className="flex items-center justify-between gap-2 font-semibold">
                <span>Preflight manual: {report.semaphore.toUpperCase()}</span>
                <span className="font-mono text-[10px] text-[var(--text-secondary)] tabular-nums">
                  {report.diffBytes}B · {report.diffLines} línea(s)
                </span>
              </div>
              <p className="text-[var(--text-secondary)]">{report.summary}</p>
            </div>
          )}

          {auditNote && (
            <div className="rounded-xl border border-[var(--accent-border)] bg-[var(--accent-soft)] px-3.5 py-2.5 text-xs text-[var(--text-primary)]">
              {auditNote}
            </div>
          )}

          <div className="rounded-xl border border-[var(--border-default)] bg-[var(--surface-canvas)]">
            <button
              type="button"
              onClick={() => setShowCustomForm((prev) => !prev)}
              className="flex w-full items-center justify-between px-4 py-2.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <span>
                Probar preflight con archivos/diff personalizado ({protectedPaths.length} reglas protegidas)
              </span>
              {showCustomForm ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
            </button>
            {showCustomForm && (
              <div className="space-y-3 border-t border-[var(--border-default)] p-4">
                <textarea
                  value={filesText}
                  onChange={(e) => setFilesText(e.target.value)}
                  rows={3}
                  className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--surface-subtle)] p-2 font-mono text-[11px]"
                />
                <textarea
                  value={diffText}
                  onChange={(e) => setDiffText(e.target.value)}
                  rows={3}
                  className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--surface-subtle)] p-2 font-mono text-[11px]"
                />
                <button
                  type="button"
                  onClick={() => void runCheck()}
                  disabled={loading}
                  className="rounded-lg bg-[var(--button-primary-bg)] px-3 py-1.5 text-xs font-medium text-white hover:bg-[var(--button-primary-hover)]"
                >
                  Ejecutar preflight
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="shrink-0 border-t border-[var(--border-default)] bg-[var(--surface-subtle)] px-6 py-3">
        <div className="mx-auto max-w-3xl">
          <UnifiedComposer
            value={prompt}
            onChange={setPrompt}
            onSubmit={handleComposerSubmit}
            placeholder="Pide al auditor semántico revisar un archivo (@) o usa /preflight…"
            providers={providers}
            provider={provider}
            modelId={modelId}
            onProviderChange={(next) => {
              setProvider(next);
              const first = providers.find((p) => p.id === next)?.defaultModels[0];
              if (first) setModelId(first.id);
            }}
            onModelChange={setModelId}
            contextLabel={contextVersionId}
          />
        </div>
      </div>
    </div>
  );
}
