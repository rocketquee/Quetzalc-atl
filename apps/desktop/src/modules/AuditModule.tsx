import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  GitBranch,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import type { AIProvider, PreflightSecurityReport } from '@quetzalcoatl/contracts';
import {
  ActivityHeader,
  ChangeSetReviewCard,
  TaskProgressCard,
  type LiveExecutionStep,
} from '../components/live-execution/index.ts';
import { UnifiedComposer } from '../components/workspace/UnifiedComposer.tsx';
import { api, type ProviderInfo } from '../lib/api.ts';
import { PHASE1_CHANGESET_FILES } from '../lib/workspace-data.ts';

interface Props {
  workspaceId: string;
  token: string;
  contextVersionId: string;
  protectedPaths: string[];
  providers: ProviderInfo[];
  onInspectDiff: (path?: string) => void;
}

export function AuditModule({
  workspaceId,
  token,
  contextVersionId,
  protectedPaths,
  providers,
  onInspectDiff,
}: Props) {
  const [filesText, setFilesText] = useState(
    PHASE1_CHANGESET_FILES.map((f) => f.path).join('\n'),
  );
  const [diffText, setDiffText] = useState(
    '+ export function checkStatus() { return "ok"; }',
  );
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [report, setReport] = useState<PreflightSecurityReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [progressExpanded, setProgressExpanded] = useState(true);

  const [prompt, setPrompt] = useState('');
  const [provider, setProvider] = useState<AIProvider>('anthropic');
  const [modelId, setModelId] = useState('claude-sonnet-4-20250514');
  const [auditNote, setAuditNote] = useState<string | null>(null);

  const steps: LiveExecutionStep[] = [
    {
      id: 'preflight',
      label: 'Preflight rutas protegidas',
      detail: report ? `${report.protectedPathsHit.length} hits` : 'listo',
      status: loading ? 'in_progress' : 'done',
    },
    {
      id: 'secrets',
      label: 'Escaneo de secretos (Gitleaks)',
      detail: report ? `${report.secretFindings.length} alertas` : 'ci.yml',
      status: 'done',
    },
    {
      id: 'checks',
      label: 'Lint, typecheck y tests',
      detail: '14/14 OK',
      status: 'done',
    },
    {
      id: 'approval',
      label: 'Esperando aprobación del Admin',
      detail: 'human-in-the-loop',
      status: report?.semaphore === 'red' ? 'paused' : 'pending',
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

  function handleReviewChangeSet() {
    const paths = PHASE1_CHANGESET_FILES.map((f) => f.path);
    setFilesText(paths.join('\n'));
    onInspectDiff('packages/crypto/src/envelope.ts');
    void runCheck(paths);
  }

  function handleComposerSubmit() {
    const trimmed = prompt.trim();
    setAuditNote(`Instrucción enviada a revisión (${provider} · ${modelId}): "${trimmed}"`);
    setPrompt('');
    if (trimmed.includes('/preflight') || trimmed.includes('/audit')) {
      void runCheck(PHASE1_CHANGESET_FILES.map((f) => f.path));
    }
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex-1 overflow-y-auto px-6 py-5">
        <div className="mx-auto max-w-3xl space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[var(--text-secondary)]">
                <GitBranch className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                ChangeSet #CS-101 · feat/phase-1-foundation → main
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

          <div className="space-y-3">
            <div className="rounded-xl border border-[var(--border-default)] bg-[var(--surface-subtle)] px-4 py-3 text-xs leading-relaxed text-[var(--text-primary)]">
              Propuesta de Fase 1 lista para revisión. Se verificaron contratos compartidos, cifrado envelope AES-256-GCM, rutas protegidas y flujo PKCE. Haz clic en <strong>Review</strong> o en cualquier archivo para inspeccionar el diff en el panel derecho.
            </div>

            <ActivityHeader
              elapsedLabel="14s"
              completedSteps={steps.filter((s) => s.status === 'done').length}
              totalSteps={steps.length}
              isRunning={loading}
              expanded={progressExpanded}
              onToggle={() => setProgressExpanded((prev) => !prev)}
            />

            {progressExpanded && (
              <div className="space-y-2.5">
                <TaskProgressCard steps={steps} />
                <ChangeSetReviewCard
                  files={PHASE1_CHANGESET_FILES}
                  defaultExpanded
                  runningTasksCount={loading ? 1 : 0}
                  footerLabel={
                    loading ? '1 task running' : '1 task awaiting admin review'
                  }
                  onReview={handleReviewChangeSet}
                  onSelectFile={(path) => onInspectDiff(path)}
                />
              </div>
            )}
          </div>

          {error && (
            <div className="rounded-lg border border-[var(--status-fail-border)] bg-[var(--status-fail-bg)] px-3 py-2 text-xs text-[var(--status-fail)]">
              {error}
            </div>
          )}

          {report && (
            <div className="space-y-2.5 rounded-xl border border-[var(--border-default)] bg-[var(--surface-canvas)] p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold">
                  {report.semaphore === 'green' && (
                    <>
                      <CheckCircle2 className="h-4 w-4 text-[var(--status-pass)]" />
                      <span className="text-[var(--status-pass)]">
                        Semáforo verde — Sin alertas
                      </span>
                    </>
                  )}
                  {report.semaphore === 'amber' && (
                    <>
                      <AlertTriangle className="h-4 w-4 text-[var(--status-warn)]" />
                      <span className="text-[var(--status-warn)]">
                        Semáforo ámbar — Revisión reforzada
                      </span>
                    </>
                  )}
                  {report.semaphore === 'red' && (
                    <>
                      <ShieldAlert className="h-4 w-4 text-[var(--status-fail)]" />
                      <span className="text-[var(--status-fail)]">
                        Alerta roja — Aprobación owner/admin obligatoria
                      </span>
                    </>
                  )}
                </div>
                <span className="font-mono text-[10px] text-[var(--text-secondary)] tabular-nums">
                  {report.diffBytes}B · {report.diffLines} línea(s)
                </span>
              </div>
              <p className="text-xs text-[var(--text-secondary)]">{report.summary}</p>
              {report.protectedPathsHit.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {report.protectedPathsHit.map((p) => (
                    <code
                      key={p}
                      onClick={() => onInspectDiff(p)}
                      className="cursor-pointer rounded border border-[var(--status-fail-border)] bg-[var(--status-fail-bg)] px-2 py-0.5 font-mono text-[10px] text-[var(--status-fail)]"
                    >
                      {p}
                    </code>
                  ))}
                </div>
              )}
              {report.secretFindings.map((s, idx) => (
                <div key={`${s.ruleId}-${idx}`} className="text-xs text-[var(--status-fail)]">
                  • {s.label}: <code>{s.preview}</code>
                </div>
              ))}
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
