import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FolderGit2,
  Loader2,
  Play,
  RefreshCw,
  Search,
  Send,
  Terminal,
  Wrench,
  X,
} from 'lucide-react';
import { api } from '../lib/api.ts';
import {
  installSkillSource,
  previewSkillSource,
  readSkillDoc,
  type InstalledSkillInfo,
  type SkillPreviewInfo,
} from '../lib/desktop-runtime.ts';
import {
  loadEnabledSkillsMap,
  mergeInstalledWithCatalog,
  saveEnabledSkillsMap,
  SKILL_CATEGORIES,
  type SkillCapability,
  type SkillCategory,
  type UnifiedSkillRecord,
} from '../lib/skills-catalog.ts';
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

const CAPABILITY_STYLES: Record<SkillCapability, string> = {
  'Solo lectura': 'border-[#99F6E4] bg-[#F0FDFA] text-[#0F766E]',
  Terminal: 'border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]',
  Archivos: 'border-[#A5F3FC] bg-[#ECFEFF] text-[#0E7490]',
  Red: 'border-[#CBD5E1] bg-[#F4F7F6] text-[#33484E]',
  Prompt: 'border-[#DCE4E2] bg-white text-[#0F1C20]',
};

const CATEGORY_COLORS: Record<SkillCategory, string> = {
  'Diseño UI': 'bg-[#ECFEFF] text-[#0E7490]',
  'Código & QA': 'bg-[#F0FDFA] text-[#0F766E]',
  Seguridad: 'bg-[#FFFBEB] text-[#92400E]',
  Docs: 'bg-[#F4F7F6] text-[#43565C]',
  Datos: 'bg-[#ECFEFF] text-[#0891B2]',
  Automatización: 'bg-[#F0FDFA] text-[#0D9488]',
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
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | SkillCategory>('all');
  const [onlyInstalled, setOnlyInstalled] = useState(false);
  const [enabledMap, setEnabledMap] = useState<Record<string, boolean>>(() =>
    loadEnabledSkillsMap(workspaceId),
  );

  // Install panel
  const [showInstall, setShowInstall] = useState(false);
  const [sourceInput, setSourceInput] = useState('');
  const [preview, setPreview] = useState<SkillPreviewInfo | null>(null);
  const [installError, setInstallError] = useState<string | null>(null);
  const [installSuccess, setInstallSuccess] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [installing, setInstalling] = useState(false);

  // Detail & execute slide-over drawer
  const [selectedSkill, setSelectedSkill] = useState<UnifiedSkillRecord | null>(null);
  const [loadedDoc, setLoadedDoc] = useState<string | null>(null);
  const [runBrief, setRunBrief] = useState('');
  const [executing, setExecuting] = useState(false);
  const [lastOutput, setLastOutput] = useState<string | null>(null);
  const [runError, setRunError] = useState<string | null>(null);

  useEffect(() => {
    setEnabledMap(loadEnabledSkillsMap(workspaceId));
  }, [workspaceId]);

  const unifiedSkills = useMemo(
    () => mergeInstalledWithCatalog(skills, enabledMap),
    [skills, enabledMap],
  );

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return unifiedSkills.filter((skill) => {
      if (onlyInstalled && !skill.installedOnDisk) return false;
      if (categoryFilter !== 'all' && skill.category !== categoryFilter) return false;
      if (!needle) return true;
      return (
        skill.name.toLowerCase().includes(needle) ||
        skill.summary.toLowerCase().includes(needle) ||
        skill.category.toLowerCase().includes(needle) ||
        skill.capabilities.some((c) => c.toLowerCase().includes(needle))
      );
    });
  }, [unifiedSkills, onlyInstalled, categoryFilter, query]);

  useEffect(() => {
    if (!selectedSkill) {
      setLoadedDoc(null);
      return;
    }
    let active = true;
    setLoadedDoc(selectedSkill.instructions);
    if (selectedSkill.installedOnDisk) {
      void readSkillDoc(selectedSkill.sourcePath).then((content) => {
        if (active && content) setLoadedDoc(content);
      });
    }
    return () => {
      active = false;
    };
  }, [selectedSkill]);

  function toggleSkillEnabled(id: string) {
    const next = { ...enabledMap, [id]: !(enabledMap[id] ?? true) };
    setEnabledMap(next);
    saveEnabledSkillsMap(workspaceId, next);
    if (selectedSkill?.id === id) {
      setSelectedSkill({ ...selectedSkill, enabled: next[id] ?? true });
    }
  }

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
      setInstallSuccess(`Skill «${installed.name}» instalada en ${installed.sourcePath}`);
      setPreview(null);
      setSourceInput('');
      await onRefreshSkills();
    } catch (err) {
      setInstallError(err instanceof Error ? err.message : 'No se pudo instalar la skill.');
    } finally {
      setInstalling(false);
    }
  }

  async function handleRunControlPlane() {
    if (!selectedSkill) return;
    const objective = runBrief.trim() || selectedSkill.defaultPromptPlaceholder;
    setRunError(null);
    setLastOutput(null);

    const runId = `skill-${Date.now()}`;
    const started = performance.now();
    onRunStart({
      id: runId,
      kind: 'skill',
      title: `Skill: ${selectedSkill.name}`,
      commandOrTarget: selectedSkill.sourcePath,
      status: 'running',
      startedAt: new Date().toISOString(),
      durationMs: 0,
      logs: [
        {
          timestamp: nowTimeLabel(),
          stream: 'system',
          text: `Ejecutando «${selectedSkill.name}» (${selectedSkill.category}) vía Control Plane...`,
        },
      ],
    });

    setExecuting(true);
    try {
      const res = await api.generatePrompt(workspaceId, token, {
        brief: `Aplica la skill "${selectedSkill.name}" (${selectedSkill.category}). Objetivo: ${objective}`,
        taskType: 'code',
        targetAi: 'antigravity',
        attachments: [
          {
            kind: 'file',
            ref: `${selectedSkill.sourcePath}/SKILL.md`,
            label: selectedSkill.name,
          },
        ],
        useAiEnhancement: false,
      });
      const output = res.prompt.generatedPrompt;
      const durationMs = Math.round(performance.now() - started);
      setLastOutput(output);
      onRunFinish(runId, {
        status: 'success',
        durationMs,
        exitCode: 0,
        summary: `Completada en ${durationMs} ms`,
        logs: [
          {
            timestamp: nowTimeLabel(),
            stream: 'system',
            text: `Skill «${selectedSkill.name}» generada con éxito`,
          },
          { timestamp: nowTimeLabel(), stream: 'stdout', text: output },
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
        logs: [{ timestamp: nowTimeLabel(), stream: 'stderr', text: msg }],
      });
    } finally {
      setExecuting(false);
    }
  }

  return (
    <div className="qtz-enter h-full overflow-y-auto px-6 py-6">
      <div className="mx-auto max-w-[1440px] space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-[24px] font-semibold tracking-tight text-[#0F1C20]">
              Skills y agentes
            </h1>
            <p className="mt-1 text-[13px] text-[#43565C]">
              Catálogo curado + skills locales en <code className="rounded bg-white/80 px-1.5 py-0.5 font-mono text-[11px] text-[#0F766E]">.agents/skills/</code> con permisos claros y ejecución directa
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void onRefreshSkills()}
              disabled={loading}
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-[#DCE4E2] bg-white/85 px-3.5 text-[13px] font-medium text-[#0F1C20] hover:border-[#0D9488] disabled:opacity-50"
            >
              <RefreshCw
                className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              Actualizar
            </button>
            <button
              type="button"
              onClick={() => setShowInstall((v) => !v)}
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#0D9488] px-4 text-[13px] font-medium text-white shadow-[0_8px_20px_-8px_rgba(13,148,136,0.55)] hover:bg-[#0F766E]"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              Instalar skill
            </button>
          </div>
        </div>

        {/* Install Panel */}
        {showInstall && (
          <section className="qtz-glass-card space-y-4 rounded-2xl p-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FolderGit2 className="h-4 w-4 text-[#0D9488]" aria-hidden="true" />
                <h2 className="font-display text-[15px] font-semibold text-[#0F1C20]">
                  Importar skill desde GitHub o carpeta local
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowInstall(false)}
                className="rounded-lg p-1 text-[#647980] hover:bg-[#EBF1EF]"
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
                className="min-w-[260px] flex-1 rounded-xl border border-[#DCE4E2] bg-white px-3 py-2 font-mono text-[12px] focus:border-[#0D9488] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => void handlePreview()}
                disabled={previewing || !sourceInput.trim()}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-[#DCE4E2] bg-white px-4 text-[12.5px] font-medium text-[#0F1C20] hover:border-[#0D9488] disabled:opacity-50"
              >
                {previewing && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                Previsualizar capacidades
              </button>
            </div>

            {installError && (
              <div className="rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-3 py-2 text-[12px] text-[#BE123C]">
                {installError}
              </div>
            )}
            {installSuccess && (
              <div className="rounded-xl border border-[#99F6E4] bg-[#F0FDFA] px-3 py-2 text-[12px] text-[#0F766E]">
                {installSuccess}
              </div>
            )}

            {preview && (
              <div className="space-y-3 rounded-xl border border-[#DCE4E2] bg-[#F4F7F6] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-display text-[14px] font-semibold text-[#0F1C20]">
                      {preview.name}
                    </div>
                    <div className="font-mono text-[11px] text-[#647980]">
                      .agents/skills/{preview.slug} · {preview.sourceType}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <span className="rounded-full border border-[#DCE4E2] bg-white px-2.5 py-0.5 text-[11px] font-medium text-[#0F1C20]">
                      {preview.hasScripts ? 'Terminal + Archivos' : 'Solo lectura'}
                    </span>
                    {preview.sourceType === 'git' && (
                      <span className="rounded-full border border-[#A5F3FC] bg-[#ECFEFF] px-2.5 py-0.5 text-[11px] font-medium text-[#0E7490]">
                        Red
                      </span>
                    )}
                  </div>
                </div>
                <p className="text-[12px] text-[#43565C]">{preview.description}</p>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => void handleInstall()}
                    disabled={installing}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#0D9488] px-4 text-[12px] font-medium text-white hover:bg-[#0F766E] disabled:opacity-50"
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
          <div className="flex min-w-[240px] max-w-md flex-1 items-center gap-2 rounded-xl border border-[#DCE4E2] bg-white/85 px-3 py-2 focus-within:border-[#0D9488]">
            <Search className="h-4 w-4 shrink-0 text-[#647980]" aria-hidden="true" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar por nombre, categoría o permiso..."
              className="w-full bg-transparent text-[13px] text-[#0F1C20] placeholder-[#647980] focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={() => setOnlyInstalled((v) => !v)}
            className={`h-9 rounded-xl border px-3 text-[12px] font-medium transition-colors ${
              onlyInstalled
                ? 'border-[#0D9488] bg-[#F0FDFA] text-[#0F766E]'
                : 'border-[#DCE4E2] bg-white/80 text-[#43565C] hover:text-[#0F1C20]'
            }`}
          >
            {onlyInstalled ? 'Mostrando solo instaladas' : 'Catálogo + instaladas'}
          </button>
        </div>

        {/* Category Pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setCategoryFilter('all')}
            className={`rounded-full px-3 py-1 text-[12px] font-medium transition-colors ${
              categoryFilter === 'all'
                ? 'bg-[#0B1215] text-white'
                : 'bg-white/75 text-[#43565C] hover:text-[#0F1C20]'
            }`}
          >
            Todas ({unifiedSkills.length})
          </button>
          {SKILL_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`rounded-full px-3 py-1 text-[12px] font-medium transition-colors ${
                categoryFilter === cat
                  ? 'bg-[#0B1215] text-white'
                  : 'bg-white/75 text-[#43565C] hover:text-[#0F1C20]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {/* Skills Grid */}
        {filtered.length === 0 ? (
          <div className="qtz-glass-card flex flex-col items-center justify-center rounded-2xl p-10 text-center">
            <Wrench className="h-7 w-7 text-[#647980]" aria-hidden="true" />
            <div className="mt-3 font-display text-[15px] font-semibold text-[#0F1C20]">
              Sin coincidencias para este filtro
            </div>
            <p className="mt-1 text-[12.5px] text-[#43565C]">
              Explora las {unifiedSkills.length} skills del catálogo o limpia los filtros actuales.
            </p>
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setCategoryFilter('all');
                setOnlyInstalled(false);
              }}
              className="mt-4 rounded-xl bg-[#0D9488] px-4 py-2 text-[12px] font-medium text-white hover:bg-[#0F766E]"
            >
              Mostrar todo el catálogo
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {filtered.map((skill) => (
              <article
                key={skill.id}
                onClick={() => {
                  setSelectedSkill(skill);
                  setRunBrief('');
                  setLastOutput(null);
                  setRunError(null);
                }}
                className={`qtz-glass-card qtz-glass-card-interactive flex cursor-pointer flex-col justify-between gap-4 rounded-2xl p-5 ${
                  skill.enabled ? '' : 'opacity-70'
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#F0FDFA] text-[#0D9488]">
                        <Wrench className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <h3 className="truncate font-display text-[14.5px] font-semibold text-[#0F1C20]">
                          {skill.name}
                        </h3>
                        <span
                          className={`mt-0.5 inline-block rounded-md px-1.5 py-0.5 text-[10px] font-medium ${CATEGORY_COLORS[skill.category]}`}
                        >
                          {skill.category}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={skill.enabled}
                      aria-label={`Activar skill ${skill.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleSkillEnabled(skill.id);
                      }}
                      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                        skill.enabled ? 'bg-[#0D9488]' : 'bg-[#C2CECB]'
                      }`}
                    >
                      <span
                        className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform ${
                          skill.enabled ? 'translate-x-4.5' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>

                  <p className="line-clamp-3 text-[12.5px] leading-relaxed text-[#43565C]">
                    {skill.summary}
                  </p>

                  <div className="flex flex-wrap gap-1.5">
                    {skill.capabilities.map((cap) => (
                      <span
                        key={cap}
                        className={`rounded-full border px-2 py-0.5 text-[10.5px] font-medium ${CAPABILITY_STYLES[cap]}`}
                      >
                        {cap}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-[#DCE4E2]/80 pt-3">
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#43565C]">
                    {skill.installedOnDisk ? (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5 text-[#0D9488]" aria-hidden="true" />
                        Instalada
                      </>
                    ) : (
                      'Lista en catálogo'
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedSkill(skill);
                      setRunBrief('');
                      setLastOutput(null);
                      setRunError(null);
                    }}
                    className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-[#0B1215] px-3 text-[12px] font-medium text-white transition-colors hover:bg-[#0D9488]"
                  >
                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                    Abrir y ejecutar
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      {/* Skill Detail Slide-Over Drawer */}
      {selectedSkill && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-[#0B1215]/45 backdrop-blur-[2px]"
          onClick={() => setSelectedSkill(null)}
        >
          <aside
            role="dialog"
            aria-modal="true"
            aria-label={`Detalle de ${selectedSkill.name}`}
            onClick={(e) => e.stopPropagation()}
            className="flex h-full w-full max-w-xl flex-col border-l border-[#DCE4E2] bg-white shadow-2xl"
          >
            <header className="flex items-start justify-between gap-3 border-b border-[#DCE4E2] px-6 py-4">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="font-display text-[18px] font-semibold text-[#0F1C20]">
                    {selectedSkill.name}
                  </h2>
                  <span
                    className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${CATEGORY_COLORS[selectedSkill.category]}`}
                  >
                    {selectedSkill.category}
                  </span>
                </div>
                <div className="mt-1 font-mono text-[11px] text-[#647980]">
                  {selectedSkill.sourcePath}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedSkill(null)}
                className="rounded-lg p-1.5 text-[#647980] hover:bg-[#F4F7F6]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </header>

            <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#F4F7F6] px-4 py-3">
                <div className="flex flex-wrap gap-1.5">
                  {selectedSkill.capabilities.map((cap) => (
                    <span
                      key={cap}
                      className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${CAPABILITY_STYLES[cap]}`}
                    >
                      {cap}
                    </span>
                  ))}
                </div>
                <label className="inline-flex items-center gap-2 text-[12px] font-medium text-[#0F1C20]">
                  {selectedSkill.enabled ? 'Activa en workspace' : 'Desactivada'}
                  <button
                    type="button"
                    role="switch"
                    aria-checked={selectedSkill.enabled}
                    onClick={() => toggleSkillEnabled(selectedSkill.id)}
                    className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                      selectedSkill.enabled ? 'bg-[#0D9488]' : 'bg-[#C2CECB]'
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform ${
                        selectedSkill.enabled ? 'translate-x-4.5' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </label>
              </div>

              <div className="space-y-1.5">
                <h3 className="font-display text-[13px] font-semibold text-[#0F1C20]">
                  Instrucciones (SKILL.md)
                </h3>
                <pre className="max-h-56 overflow-y-auto whitespace-pre-wrap rounded-xl border border-[#DCE4E2] bg-[#0B1215] p-4 font-mono text-[11.5px] leading-relaxed text-[#E6F1F0]">
                  {loadedDoc ?? selectedSkill.instructions}
                </pre>
              </div>

              <div className="space-y-2">
                <label
                  htmlFor="qtz-skill-params"
                  className="block font-display text-[13px] font-semibold text-[#0F1C20]"
                >
                  Parámetros / objetivo
                </label>
                <p className="text-[11.5px] text-[#647980]">
                  {selectedSkill.parametersHint}
                </p>
                <textarea
                  id="qtz-skill-params"
                  rows={3}
                  value={runBrief}
                  onChange={(e) => setRunBrief(e.target.value)}
                  placeholder={selectedSkill.defaultPromptPlaceholder}
                  className="w-full rounded-xl border border-[#DCE4E2] bg-[#F4F7F6] p-3 text-[13px] focus:border-[#0D9488] focus:bg-white focus:outline-none"
                />
              </div>

              {runError && (
                <div className="rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-3 py-2 text-[12px] text-[#BE123C]">
                  {runError}
                </div>
              )}

              {lastOutput && (
                <div className="space-y-2 rounded-xl border border-[#99F6E4] bg-[#F0FDFA] p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] font-semibold text-[#0F766E]">
                      Resultado listo
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        onSendToChat(lastOutput);
                        setSelectedSkill(null);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#0D9488] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#0F766E]"
                    >
                      <Send className="h-3 w-3" aria-hidden="true" />
                      Enviar al Chat
                    </button>
                  </div>
                  <pre className="max-h-48 overflow-y-auto whitespace-pre-wrap rounded-lg bg-white p-3 font-mono text-[11px] text-[#0F1C20]">
                    {lastOutput}
                  </pre>
                </div>
              )}
            </div>

            <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[#DCE4E2] bg-[#F4F7F6] px-6 py-3.5">
              <button
                type="button"
                onClick={() => {
                  onSendCommandToTerminal(selectedSkill.suggestedCommand);
                  setSelectedSkill(null);
                }}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#DCE4E2] bg-white px-3.5 text-[12px] font-medium text-[#0F1C20] hover:border-[#0D9488]"
              >
                <Terminal className="h-3.5 w-3.5" aria-hidden="true" />
                Enviar a Terminal
              </button>
              <button
                type="button"
                disabled={executing}
                onClick={() => void handleRunControlPlane()}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#0D9488] px-4 text-[12px] font-medium text-white hover:bg-[#0F766E] disabled:opacity-50"
              >
                {executing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                Ejecutar vía Control Plane
              </button>
            </footer>
          </aside>
        </div>
      )}
    </div>
  );
}
