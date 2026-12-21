import { useState } from 'react';
import { AlertTriangle, CheckCircle2, ShieldAlert, ShieldCheck } from 'lucide-react';
import type { PreflightSecurityReport } from '@quetzalcoatl/contracts';
import {
  ActivityHeader,
  ChangeSetReviewCard,
  TaskProgressCard,
  type ChangeSetFileStat,
  type LiveExecutionStep,
} from '../components/live-execution/index.ts';
import { api } from '../lib/api.ts';

interface Props {
  workspaceId: string;
  token: string;
  protectedPaths: string[];
}

const SAMPLE_CHANGESET_FILES: ChangeSetFileStat[] = [
  { path: 'apps/api/src/routes/invitations.ts', additions: 192, deletions: 0 },
  {
    path: 'packages/crypto/src/envelope.ts',
    additions: 128,
    deletions: 0,
    protectedPath: true,
  },
  {
    path: '.github/workflows/ci.yml',
    additions: 94,
    deletions: 0,
    protectedPath: true,
  },
  { path: 'apps/desktop/src/App.tsx', additions: 68, deletions: 14 },
];

export function AuditModule({ workspaceId, token, protectedPaths }: Props) {
  const [filesText, setFilesText] = useState(
    SAMPLE_CHANGESET_FILES.map((f) => f.path).join('\n'),
  );
  const [diffText, setDiffText] = useState(
    '+ export function checkStatus() { return "ok"; }',
  );
  const [report, setReport] = useState<PreflightSecurityReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [progressExpanded, setProgressExpanded] = useState(true);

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
      detail: '13/13 OK',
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

  function handleReviewSampleChangeSet() {
    const paths = SAMPLE_CHANGESET_FILES.map((f) => f.path);
    setFilesText(paths.join('\n'));
    void runCheck(paths);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border-default)] pb-4">
        <div>
          <h1 className="text-xl font-semibold text-[var(--text-primary)]">
            Auditoría & Cambios
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Ningún cambio se aplica directo a{' '}
            <code className="rounded border border-[var(--border-default)] bg-[var(--surface-subtle)] px-1.5 py-0.5 text-xs">
              main
            </code>
            . Revisa pasos de ejecución en vivo, rutas protegidas y semáforo antes de aprobar.
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-default)] bg-[var(--surface-subtle)] px-3 py-1 text-xs font-medium text-[var(--text-secondary)]">
          <ShieldCheck className="h-3.5 w-3.5 text-[var(--status-pass)]" />
          Human-in-the-loop activo
        </span>
      </div>

      <div className="space-y-3">
        <ActivityHeader
          elapsedLabel="14s"
          completedSteps={steps.filter((s) => s.status === 'done').length}
          totalSteps={steps.length}
          isRunning={loading}
          expanded={progressExpanded}
          onToggle={() => setProgressExpanded((prev) => !prev)}
        />
        {progressExpanded && (
          <div className="grid gap-4 lg:grid-cols-2">
            <TaskProgressCard title="Ejecución en vivo de auditoría" steps={steps} />
            <ChangeSetReviewCard
              files={SAMPLE_CHANGESET_FILES}
              defaultExpanded
              runningTasksCount={loading ? 1 : 1}
              footerLabel={loading ? '1 task running' : '1 task awaiting admin review'}
              onReview={handleReviewSampleChangeSet}
            />
          </div>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-4 rounded-xl border border-[var(--card-border)] bg-[var(--card-bg)] p-5 lg:col-span-2">
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Preflight de Seguridad (Rutas Protegidas + Cero Fugas)
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Evalúa en vivo si un ChangeSet toca archivos críticos o contiene secretos en texto plano.
            </p>
          </div>

          <label className="block space-y-1.5 text-xs font-medium text-[var(--text-secondary)]">
            <span>Archivos modificados (uno por línea)</span>
            <textarea
              value={filesText}
              onChange={(e) => setFilesText(e.target.value)}
              rows={3}
              className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--surface-subtle)] p-2.5 font-mono text-xs text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
            />
          </label>

          <label className="block space-y-1.5 text-xs font-medium text-[var(--text-secondary)]">
            <span>Fragmento de diff a escanear (límite recomendado: 150 KB / 2 500 líneas)</span>
            <textarea
              value={diffText}
              onChange={(e) => setDiffText(e.target.value)}
              rows={4}
              className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--surface-subtle)] p-2.5 font-mono text-xs text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
            />
          </label>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => void runCheck()}
              disabled={loading}
              className="rounded-lg bg-[var(--button-primary-bg)] px-4 py-2 text-xs font-medium text-[var(--button-primary-fg)] hover:bg-[var(--button-primary-hover)] disabled:opacity-60"
            >
              {loading ? 'Analizando…' : 'Ejecutar auditoría preflight'}
            </button>
            {error && <span className="text-xs text-[var(--status-fail)]">{error}</span>}
          </div>

          {report && (
            <div className="space-y-3 rounded-lg border border-[var(--border-default)] bg-[var(--surface-subtle)] p-4">
              <div className="flex items-center gap-2 text-sm font-semibold">
                {report.semaphore === 'green' && (
                  <>
                    <CheckCircle2 className="h-4 w-4 text-[var(--status-pass)]" />
                    <span className="text-[var(--status-pass)]">Semáforo verde — Sin alertas</span>
                  </>
                )}
                {report.semaphore === 'amber' && (
                  <>
                    <AlertTriangle className="h-4 w-4 text-[var(--status-warn)]" />
                    <span className="text-[var(--status-warn)]">Semáforo ámbar — Revisión reforzada</span>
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
              <p className="text-xs text-[var(--text-secondary)]">{report.summary}</p>
              {report.protectedPathsHit.length > 0 && (
                <div className="space-y-1">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--status-fail)]">
                    Rutas protegidas detectadas
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {report.protectedPathsHit.map((p) => (
                      <code
                        key={p}
                        className="rounded border border-[var(--status-fail-border)] bg-[var(--surface-canvas)] px-2 py-0.5 text-[11px] text-[var(--status-fail)]"
                      >
                        {p}
                      </code>
                    ))}
                  </div>
                </div>
              )}
              {report.secretFindings.length > 0 && (
                <div className="space-y-1">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--status-fail)]">
                    Posibles secretos filtrados
                  </div>
                  {report.secretFindings.map((s, idx) => (
                    <div key={`${s.ruleId}-${idx}`} className="text-xs text-[var(--status-fail)]">
                      • {s.label}: <code>{s.preview}</code>
                    </div>
                  ))}
                </div>
              )}
              <div className="text-[11px] text-[var(--text-secondary)] tabular-nums">
                Tamaño analizado: {report.diffBytes} bytes · {report.diffLines} línea(s)
              </div>
            </div>
          )}
        </div>

        <aside className="space-y-3 rounded-xl border border-[var(--border-default)] bg-[var(--surface-subtle)] p-5">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            Rutas protegidas ({protectedPaths.length})
          </h3>
          <p className="text-xs text-[var(--text-secondary)]">
            Definidas en <code className="text-[11px]">CONTEXT.md</code> y verificadas en API y GitHub Actions CI:
          </p>
          <ul className="space-y-1.5 font-mono text-[11px] text-[var(--text-primary)]">
            {protectedPaths.map((pattern) => (
              <li
                key={pattern}
                className="rounded border border-[var(--border-default)] bg-[var(--surface-canvas)] px-2 py-1"
              >
                {pattern}
              </li>
            ))}
          </ul>
        </aside>
      </div>
    </div>
  );
}
