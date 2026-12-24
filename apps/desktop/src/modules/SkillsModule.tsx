import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Download,
  FolderGit2,
  Loader2,
  Play,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Terminal,
  Wrench,
  X,
} from 'lucide-react';
import { api } from '../lib/api.ts';
import {
  installSkillSource,
  previewSkillSource,
  type InstalledSkillInfo,
  type SkillPreviewInfo,
} from '../lib/desktop-runtime.ts';
import { isTauriRuntime } from '../lib/keychain.ts';
import { nowTimeLabel, type ExecutionRun } from '../lib/executions.ts';

interface SkillsModuleProps {
  workspaceId: string;
  token: string;
  skills: InstalledSkillInfo[];
  loading: boolean;
  onRefreshSkills: () => Promise<void>;
  onRunStart: (run: ExecutionRun) => void;
  onRunFinish: (
    runId: string,
    patch: Partial<
      Pick<ExecutionRun, 'status' | 'durationMs' | 'exitCode' | 'summary' | 'logs'>
    >,
  ) => void;
  onSendToChat: (promptText: string) => void;
  onSendCommandToTerminal: (command: string) => void;
}

const RISK_STYLES: Record<
  'low' | 'medium' | 'high',
  { label: string; classes: string }
> = {
  low: {
    label: 'Riesgo bajo',
    classes: 'border-[#BBF7D0] bg-[#ECFDF3] text-[#15803D]',
  },
  medium: {
    label: 'Riesgo medio',
    classes: 'border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]',
  },
  high: {
    label: 'Riesgo alto',
    classes: 'border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]',
  },
};

export function SkillsModule({
  workspaceId,
  token,
  skills,
  loading,
  onRefreshSkills,
  onRunStart,
  onRunFinish,
  onSendToChat,
  onSendCommandToTerminal,
}: SkillsModuleProps) {
  const native = isTauriRuntime();
  const [query, setQuery] = useState('');
  const [scopeFilter, setScopeFilter] = useState<'all' | 'workspace' | 'global'>(
    'all',
  );

  // Install flow
  const [showInstall, setShowInstall] = useState(false);
  const [sourceInput, setSourceInput] = useState('');
  const [preview, setPreview] = useState<SkillPreviewInfo | null>(null);
  const [installError, setInstallError] = useState<string | null>(null);
  const [installSuccess, setInstallSuccess] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [installing, setInstalling] = useState(false);

  // Execute flow
  const [activeSkill, setActiveSkill] = useState<InstalledSkillInfo | null>(null);
  const [runBrief, setRunBrief] = useState('');
  const [runMode, setRunMode] = useState<'prompt' | 'terminal'>('prompt');
  const [terminalArgs, setTerminalArgs] = useState('');
  const [executing, setExecuting] = useState(false);
  const [lastOutput, setLastOutput] = useState<string | null>(null);
  const [runError, setRunError] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return skills.filter((s) => {
      if (scopeFilter !== 'all' && s.scope !== scopeFilter) return false;
      if (!needle) return true;
      return (
        s.name.toLowerCase().includes(needle) ||
        s.id.toLowerCase().includes(needle) ||
        s.description.toLowerCase().includes(needle)
      );
    });
  }, [skills, query, scopeFilter]);

  async function handlePreview() {
    setInstallError(null);
    setInstallSuccess(null);
    setPreview(null);
    setPreviewing(true);
    try {
      const info = await previewSkillSource(sourceInput);
      setPreview(info);
    } catch (err) {
      setInstallError(err instanceof Error ? err.message : 'Error analizando origen.');
    } finally {
      setPreviewing(false);
    }
  }

  async function handleInstall() {
    if (!preview) return;
    setInstallError(null);
    setInstalling(true);
    try {
      const installed = await installSkillSource(sourceInput);
      setInstallSuccess(`Skill "${installed.name}" instalada en ${installed.sourcePath}`);
      setPreview(null);
      setSourceInput('');
      await onRefreshSkills();
    } catch (err) {
      setInstallError(err instanceof Error ? err.message : 'No se pudo instalar la skill.');
    } finally {
      setInstalling(false);
    }
  }

  async function handleExecuteSkill() {
    if (!activeSkill) return;
    setRunError(null);
    setLastOutput(null);

    if (runMode === 'terminal') {
      const cmd =
        terminalArgs.trim().length > 0
          ? terminalArgs.trim()
          : `Get-ChildItem "${activeSkill.sourcePath}"`;
      onSendCommandToTerminal(cmd);
      setActiveSkill(null);
      return;
    }

    const objective = runBrief.trim();
    if (objective.length < 5) {
      setRunError('Describe brevemente el objetivo (mínimo 5 caracteres).');
      return;
    }

    const runId = `skill-${Date.now()}`;
    const started = performance.now();
    onRunStart({
      id: runId,
      kind: 'skill',
      title: `Skill: ${activeSkill.name}`,
      commandOrTarget: activeSkill.sourcePath,
      status: 'running',
      startedAt: new Date().toISOString(),
      durationMs: 0,
      logs: [
        {
          timestamp: nowTimeLabel(),
          stream: 'system',
          text: `Ejecutando skill "${activeSkill.name}" vía Control Plane...`,
        },
      ],
    });

    setExecuting(true);
    try {
      const res = await api.generatePrompt(workspaceId, token, {
        brief: `Aplica la skill "${activeSkill.name}" (${activeSkill.sourcePath}/SKILL.md). Objetivo: ${objective}`,
        taskType: 'code',
        targetAi: 'antigravity',
        attachments: [
          {
            kind: 'file',
            ref: `${activeSkill.sourcePath}/SKILL.md`,
            label: activeSkill.name,
          },
        ],
        useAiEnhancement: false,
      });
      const promptText = res.prompt.generatedPrompt;
      const durationMs = Math.round(performance.now() - started);
      setLastOutput(promptText);
      onRunFinish(runId, {
        status: 'success',
        durationMs,
        exitCode: 0,
        summary: `Prompt generado (${res.prompt.engine})`,
        logs: [
          {
            timestamp: nowTimeLabel(),
            stream: 'system',
            text: `Skill "${activeSkill.name}" completada en ${durationMs} ms`,
          },
          {
            timestamp: nowTimeLabel(),
            stream: 'stdout',
            text: promptText,
          },
        ],
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error ejecutando skill.';
      setRunError(msg);
      onRunFinish(runId, {
        status: 'error',
        durationMs: Math.round(performance.now() - started),
        exitCode: -1,
        summary: msg,
        logs: [
          {
            timestamp: nowTimeLabel(),
            stream: 'stderr',
            text: msg,
          },
        ],
      });
    } finally {
      setExecuting(false);
    }
  }

  return (
    <div className="qtz-enter h-full overflow-y-auto bg-[#F7F8FB] px-6 py-6">
      <div className="mx-auto max-w-[1440px] space-y-5">
        {/* Header */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-[22px] font-semibold tracking-tight text-[#101828]">
              Skills y agentes
            </h1>
            <p className="mt-1 text-[13px] text-[#475467]">
              Catálogo local de skills en <code className="rounded bg-[#EEF0FF] px-1.5 py-0.5 font-mono text-[11px] text-[#4338CA]">.agents/skills/</code> con previsualización de riesgo y ejecución parametrizada
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void onRefreshSkills()}
              disabled={loading}
              className="inline-flex h-9 items-center gap-2 rounded-[10px] border border-[#E6E8F0] bg-white px-3.5 text-[13px] font-medium text-[#101828] hover:border-[#635BFF] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF]"
            >
              <RefreshCw
                className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`}
                strokeWidth={1.5}
                aria-hidden="true"
              />
              Actualizar
            </button>
            <button
              type="button"
              onClick={() => setShowInstall((v) => !v)}
              className="inline-flex h-9 items-center gap-2 rounded-[10px] bg-[#635BFF] px-3.5 text-[13px] font-medium text-white hover:bg-[#5248F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF]"
            >
              <Download className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              Instalar skill
            </button>
          </div>
        </div>

        {!native && (
          <div className="flex items-center gap-2.5 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-4 py-2.5 text-[12px] text-[#92400E]">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              Vista previa web: se muestra el catálogo base del repositorio. Para leer e instalar skills reales en disco usa Quetzalcóatl Desktop (Tauri v2).
            </span>
          </div>
        )}

        {/* Install Skill Panel */}
        {showInstall && (
          <section className="space-y-4 rounded-2xl border border-[#E6E8F0] bg-white p-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FolderGit2 className="h-4 w-4 text-[#635BFF]" aria-hidden="true" />
                <h2 className="text-[14px] font-semibold text-[#101828]">
                  Instalar desde ruta local o repositorio Git (HTTPS)
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowInstall(false)}
                aria-label="Cerrar panel de instalación"
                className="rounded-lg p-1 text-[#667085] hover:bg-[#F7F8FB] hover:text-[#101828]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={sourceInput}
                onChange={(e) => setSourceInput(e.target.value)}
                placeholder="https://github.com/org/mi-skill.git o C:\ruta\a\mi-skill"
                aria-label="Origen de la skill"
                className="min-w-[260px] flex-1 rounded-[10px] border border-[#E6E8F0] bg-[#F7F8FB] px-3 py-2 font-mono text-[12px] text-[#101828] focus:border-[#635BFF] focus:bg-white focus:outline-none"
              />
              <button
                type="button"
                onClick={() => void handlePreview()}
                disabled={previewing || !sourceInput.trim()}
                className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-[#E6E8F0] bg-white px-3.5 text-[12px] font-medium text-[#101828] hover:border-[#635BFF] disabled:opacity-50"
              >
                {previewing && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                Previsualizar metadatos
              </button>
            </div>

            {installError && (
              <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-[12px] text-[#B91C1C]">
                {installError}
              </div>
            )}
            {installSuccess && (
              <div className="rounded-lg border border-[#BBF7D0] bg-[#ECFDF3] px-3 py-2 text-[12px] text-[#15803D]">
                {installSuccess}
              </div>
            )}

            {preview && (
              <div className="space-y-3 rounded-xl border border-[#E6E8F0] bg-[#F7F8FB] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-[14px] font-semibold text-[#101828]">
                      {preview.name}
                    </div>
                    <div className="font-mono text-[11px] text-[#667085]">
                      Destino: .agents/skills/{preview.slug} · {preview.sourceType}
                    </div>
                  </div>
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${RISK_STYLES[preview.riskLevel].classes}`}
                  >
                    {RISK_STYLES[preview.riskLevel].label}
                  </span>
                </div>
                <p className="text-[12px] text-[#475467]">{preview.description}</p>
                <div className="space-y-1">
                  {preview.riskNotes.map((note) => (
                    <div
                      key={note}
                      className="flex items-center gap-1.5 text-[11px] text-[#475467]"
                    >
                      <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#667085]" aria-hidden="true" />
                      {note}
                    </div>
                  ))}
                </div>
                <div className="flex flex-wrap gap-1">
                  {preview.files.slice(0, 12).map((f) => (
                    <span
                      key={f}
                      className="rounded border border-[#E6E8F0] bg-white px-1.5 py-0.5 font-mono text-[10px] text-[#475467]"
                    >
                      {f}
                    </span>
                  ))}
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => void handleInstall()}
                    disabled={installing}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#635BFF] px-3.5 text-[12px] font-medium text-white hover:bg-[#5248F5] disabled:opacity-50"
                  >
                    {installing && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                    Confirmar instalación
                  </button>
                </div>
              </div>
            )}
          </section>
        )}

        {/* Filter bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-[240px] max-w-md flex-1 items-center gap-2 rounded-[10px] border border-[#E6E8F0] bg-white px-3 py-1.5 focus-within:border-[#635BFF]">
            <Search className="h-4 w-4 shrink-0 text-[#667085]" strokeWidth={1.5} aria-hidden="true" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar skill por nombre o función"
              aria-label="Buscar skills"
              className="w-full bg-transparent text-[13px] text-[#101828] placeholder-[#667085] focus:outline-none"
            />
          </div>
          <div className="flex items-center gap-1.5 rounded-[10px] border border-[#E6E8F0] bg-white p-0.5 text-[12px]">
            {(['all', 'workspace', 'global'] as const).map((scope) => (
              <button
                key={scope}
                type="button"
                onClick={() => setScopeFilter(scope)}
                className={`rounded-[8px] px-2.5 py-1 font-medium transition-colors ${
                  scopeFilter === scope
                    ? 'bg-[#635BFF] text-white'
                    : 'text-[#475467] hover:text-[#101828]'
                }`}
              >
                {scope === 'all'
                  ? `Todas (${skills.length})`
                  : scope === 'workspace'
                    ? 'Workspace'
                    : 'Global'}
              </button>
            ))}
          </div>
        </div>

        {/* Skills Grid */}
        {filtered.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[#D5D9E4] bg-white p-10 text-center text-[13px] text-[#667085]">
            No se encontraron skills para el filtro actual.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {filtered.map((skill) => {
              const risk = RISK_STYLES[skill.riskLevel];
              return (
                <article
                  key={`${skill.scope}-${skill.id}`}
                  className="flex flex-col justify-between gap-4 rounded-2xl border border-[#E6E8F0] bg-white p-5 transition-colors hover:border-[#C7D2FE]"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#EEF0FF] text-[#635BFF]">
                          <Wrench className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
                        </span>
                        <div className="min-w-0">
                          <h3 className="truncate text-[14px] font-semibold text-[#101828]">
                            {skill.name}
                          </h3>
                          <div className="font-mono text-[11px] text-[#667085]">
                            {skill.scope}
                          </div>
                        </div>
                      </div>
                      <span
                        className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium ${risk.classes}`}
                      >
                        {risk.label}
                      </span>
                    </div>
                    <p className="line-clamp-3 text-[12px] leading-relaxed text-[#475467]">
                      {skill.description}
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-2 border-t border-[#E6E8F0] pt-3">
                    <span className="truncate font-mono text-[10.5px] text-[#667085]">
                      {skill.hasScripts ? 'Incluye scripts/' : 'Solo instrucciones'}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveSkill(skill);
                        setRunBrief('');
                        setTerminalArgs('');
                        setLastOutput(null);
                        setRunError(null);
                        setRunMode('prompt');
                      }}
                      className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-[#101828] px-3 text-[12px] font-medium text-white transition-colors hover:bg-[#635BFF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF]"
                    >
                      <Play className="h-3.5 w-3.5" aria-hidden="true" />
                      Ejecutar
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Execute Skill Modal */}
      {activeSkill && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#101828]/45 p-6">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="qtz-run-skill-title"
            className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#E6E8F0] bg-white shadow-[0_16px_40px_rgba(16,24,40,0.18)]"
          >
            <header className="flex items-center justify-between border-b border-[#E6E8F0] px-5 py-3.5">
              <div>
                <h3
                  id="qtz-run-skill-title"
                  className="text-[15px] font-semibold text-[#101828]"
                >
                  Ejecutar {activeSkill.name}
                </h3>
                <div className="font-mono text-[11px] text-[#667085]">
                  {activeSkill.sourcePath}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveSkill(null)}
                aria-label="Cerrar modal de ejecución"
                className="rounded-lg p-1 text-[#667085] hover:bg-[#F7F8FB] hover:text-[#101828]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </header>

            <div className="flex-1 space-y-4 overflow-y-auto p-5">
              <div className="inline-flex rounded-[10px] border border-[#E6E8F0] bg-[#F7F8FB] p-0.5 text-[12px]">
                <button
                  type="button"
                  onClick={() => setRunMode('prompt')}
                  className={`rounded-[8px] px-3 py-1.5 font-medium ${
                    runMode === 'prompt'
                      ? 'bg-white text-[#101828] shadow-[0_1px_2px_rgba(16,24,40,0.06)]'
                      : 'text-[#667085]'
                  }`}
                >
                  Prompt / Control Plane
                </button>
                <button
                  type="button"
                  onClick={() => setRunMode('terminal')}
                  className={`inline-flex items-center gap-1.5 rounded-[8px] px-3 py-1.5 font-medium ${
                    runMode === 'terminal'
                      ? 'bg-white text-[#101828] shadow-[0_1px_2px_rgba(16,24,40,0.06)]'
                      : 'text-[#667085]'
                  }`}
                >
                  <Terminal className="h-3.5 w-3.5" aria-hidden="true" />
                  Terminal local
                </button>
              </div>

              {runMode === 'prompt' ? (
                <div className="space-y-2">
                  <label
                    htmlFor="qtz-skill-brief"
                    className="block text-[12px] font-medium text-[#101828]"
                  >
                    Objetivo y parámetros
                  </label>
                  <textarea
                    id="qtz-skill-brief"
                    rows={4}
                    value={runBrief}
                    onChange={(e) => setRunBrief(e.target.value)}
                    placeholder="Ej. Audita el contraste WCAG y espaciado de OverviewModule.tsx"
                    className="w-full rounded-[10px] border border-[#E6E8F0] bg-[#F7F8FB] p-3 text-[13px] text-[#101828] focus:border-[#635BFF] focus:bg-white focus:outline-none"
                  />
                </div>
              ) : (
                <div className="space-y-2">
                  <label
                    htmlFor="qtz-skill-cmd"
                    className="block text-[12px] font-medium text-[#101828]"
                  >
                    Comando a precargar en la terminal
                  </label>
                  <input
                    id="qtz-skill-cmd"
                    type="text"
                    value={terminalArgs}
                    onChange={(e) => setTerminalArgs(e.target.value)}
                    placeholder={`Get-ChildItem "${activeSkill.sourcePath}"`}
                    className="w-full rounded-[10px] border border-[#E6E8F0] bg-[#F7F8FB] px-3 py-2 font-mono text-[12px] text-[#101828] focus:border-[#635BFF] focus:bg-white focus:outline-none"
                  />
                  <p className="text-[11px] text-[#667085]">
                    Se precargará en la terminal acoplable con las mismas guardas de confirmación.
                  </p>
                </div>
              )}

              {runError && (
                <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-[12px] text-[#B91C1C]">
                  {runError}
                </div>
              )}

              {lastOutput && (
                <div className="space-y-2 rounded-xl border border-[#E6E8F0] bg-[#F7F8FB] p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] font-medium text-[#15803D]">
                      Resultado generado
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        onSendToChat(lastOutput);
                        setActiveSkill(null);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#635BFF] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#5248F5]"
                    >
                      <Send className="h-3 w-3" aria-hidden="true" />
                      Enviar al Chat Multi-IA
                    </button>
                  </div>
                  <pre className="max-h-56 overflow-y-auto whitespace-pre-wrap rounded-lg border border-[#E6E8F0] bg-white p-3 font-mono text-[11px] text-[#101828]">
                    {lastOutput}
                  </pre>
                </div>
              )}
            </div>

            <footer className="flex justify-end gap-2 border-t border-[#E6E8F0] px-5 py-3">
              <button
                type="button"
                onClick={() => setActiveSkill(null)}
                className="rounded-lg border border-[#E6E8F0] bg-white px-3.5 py-1.5 text-[12px] font-medium text-[#101828] hover:bg-[#F7F8FB]"
              >
                Cerrar
              </button>
              <button
                type="button"
                onClick={() => void handleExecuteSkill()}
                disabled={executing}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#635BFF] px-3.5 py-1.5 text-[12px] font-medium text-white hover:bg-[#5248F5] disabled:opacity-50"
              >
                {executing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {runMode === 'terminal' ? 'Abrir en terminal' : 'Ejecutar skill'}
              </button>
            </footer>
          </div>
        </div>
      )}
    </div>
  );
}
