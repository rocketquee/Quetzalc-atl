import { useState } from 'react';
import {
  Check,
  Copy,
  History,
  Image as ImageIcon,
  Search,
  Send,
  Sparkles,
} from 'lucide-react';
import type {
  AIProvider,
  CatalogModel,
  ContextChunkMatch,
  DecisionRecord,
  KanbanTask,
  PromptAttachment,
  PromptHistoryEntry,
  PromptTargetAi,
  PromptTaskType,
  WorkspaceModelsResponse,
} from '@quetzalcoatl/contracts';
import { api, loadUserModelPref, saveUserModelPref } from '../lib/api.ts';
import { keychainGet } from '../lib/keychain.ts';
import { BrandIcon, resolveBrandId } from '../components/brand/BrandIcon.tsx';
import { QuetzalcoatlLogo } from '../components/brand/BrandMarks.tsx';

interface Props {
  workspaceId: string;
  userId: string;
  token: string;
  contextVersionId: string;
  tasks: KanbanTask[];
  decisions: DecisionRecord[];
  history: PromptHistoryEntry[];
  modelCatalog: WorkspaceModelsResponse | null;
  externalSyncedModels?: Record<string, CatalogModel[]>;
  onHistoryChange: (items: PromptHistoryEntry[]) => void;
  onSendToChat: (promptText: string) => void;
  onSendToImageGen: (promptText: string) => void;
}

const TASK_TYPES: Array<{ id: PromptTaskType; label: string }> = [
  { id: 'code', label: 'Código' },
  { id: 'audit', label: 'Auditoría' },
  { id: 'research', label: 'Investigación' },
  { id: 'design_ui', label: 'Diseño / UI' },
  { id: 'docs', label: 'Documentación' },
  { id: 'image_design', label: 'Imagen / Diseño' },
];

const TARGET_AIS: Array<{ id: PromptTargetAi; label: string }> = [
  { id: 'antigravity', label: 'Antigravity' },
  { id: 'claude', label: 'Claude' },
  { id: 'gpt', label: 'GPT' },
  { id: 'gemini', label: 'Gemini' },
  { id: 'groq_openrouter', label: 'Groq / OpenRouter' },
];

const KEY_FILES = [
  'CONTEXT.md',
  'packages/crypto/src/envelope.ts',
  'apps/api/src/routes/auth.ts',
  'apps/desktop/src/App.tsx',
];

export function PromptStudioModule({
  workspaceId,
  userId,
  token,
  contextVersionId,
  tasks,
  decisions,
  history,
  modelCatalog,
  externalSyncedModels = {},
  onHistoryChange,
  onSendToChat,
  onSendToImageGen,
}: Props) {
  const savedPref = loadUserModelPref(userId);
  const [selectedModelKey, setSelectedModelKey] = useState(
    savedPref ? `${savedPref.provider}::${savedPref.modelId}` : '',
  );
  const [brief, setBrief] = useState(
    'Conectar la tabla kanban_tasks con sincronización opcional hacia Google Calendar respetando scope mínimo calendar.events.',
  );
  const [taskType, setTaskType] = useState<PromptTaskType>('code');
  const [targetAi, setTargetAi] = useState<PromptTargetAi>('antigravity');
  const [selectedAttachments, setSelectedAttachments] = useState<PromptAttachment[]>([
    { kind: 'file', ref: 'CONTEXT.md', label: 'CONTEXT.md' },
  ]);
  const [activePrompt, setActivePrompt] = useState<PromptHistoryEntry | null>(
    history[0] ?? null,
  );
  const [generating, setGenerating] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [semanticQuery, setSemanticQuery] = useState('');
  const [semanticHits, setSemanticHits] = useState<ContextChunkMatch[]>([]);
  const [searching, setSearching] = useState(false);

  async function handleSemanticSearch() {
    if (semanticQuery.trim().length < 2) return;
    setSearching(true);
    try {
      const res = await api.searchContext(workspaceId, token, {
        query: semanticQuery.trim(),
        topK: 4,
      });
      setSemanticHits(res.matches);
    } catch {
      setSemanticHits([]);
    } finally {
      setSearching(false);
    }
  }

  const availableChips: PromptAttachment[] = [
    ...KEY_FILES.map((f) => ({ kind: 'file' as const, ref: f, label: f })),
    ...tasks.slice(0, 3).map((t) => ({
      kind: 'task' as const,
      ref: t.id,
      label: t.title.slice(0, 32),
    })),
    ...decisions.slice(0, 2).map((d) => ({
      kind: 'research' as const,
      ref: d.code,
      label: `${d.code}: ${d.title.slice(0, 24)}`,
    })),
  ];

  function toggleAttachment(chip: PromptAttachment) {
    setSelectedAttachments((prev) => {
      const exists = prev.some((p) => p.kind === chip.kind && p.ref === chip.ref);
      return exists
        ? prev.filter((p) => !(p.kind === chip.kind && p.ref === chip.ref))
        : [...prev, chip];
    });
  }

  async function handleGenerate(e: React.FormEvent) {
    e.preventDefault();
    if (!brief.trim()) return;
    setGenerating(true);
    setError(null);
    try {
      const [selProvRaw, selModRaw] = selectedModelKey.split('::');
      const selProvider = selProvRaw ? (selProvRaw as AIProvider) : undefined;
      const selModelId = selModRaw?.trim() || undefined;
      const localKey = selProvider
        ? await keychainGet(`byok:${selProvider}`)
        : null;
      const res = await api.generatePrompt(
        workspaceId,
        token,
        {
          brief: brief.trim(),
          taskType,
          targetAi,
          attachments: selectedAttachments,
          useAiEnhancement: true,
          ...(selProvider ? { provider: selProvider } : {}),
          ...(selModelId ? { modelId: selModelId } : {}),
        },
        localKey,
      );
      setActivePrompt(res.prompt);
      onHistoryChange([res.prompt, ...history]);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'No se pudo generar el prompt.',
      );
    } finally {
      setGenerating(false);
    }
  }

  async function handleCopy() {
    if (!activePrompt) return;
    await navigator.clipboard?.writeText(activePrompt.generatedPrompt);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div className="h-full overflow-y-auto px-6 py-5">
      <div className="mx-auto max-w-5xl space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold text-[var(--text-primary)]">
              Prompt Studio
            </h1>
            <p className="text-xs text-[var(--text-secondary)]">
              Combina tu idea con <code className="font-mono">{contextVersionId}</code>, rutas protegidas y adjuntos <code className="font-mono">@</code> para cualquier IA.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(() => {
              const syncedList = Object.values(externalSyncedModels).flat();
              const baseList = modelCatalog?.availableModels ?? [];
              const mergedMap = new Map<string, CatalogModel>();
              for (const m of [...syncedList, ...baseList]) {
                const key = `${m.provider}::${m.id}`;
                if (!mergedMap.has(key)) mergedMap.set(key, m);
              }
              const mergedModels = [...mergedMap.values()];
              if (mergedModels.length === 0) return null;
              return (
                <div className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--surface-subtle)] pl-2 pr-1">
                  {(() => {
                    const provKey = selectedModelKey.split('::')[0];
                    const activeBrand = resolveBrandId(provKey);
                    return activeBrand ? (
                      <BrandIcon brand={activeBrand} size={16} />
                    ) : null;
                  })()}
                  <select
                    aria-label="Modelo activo en Prompt Studio"
                    value={selectedModelKey}
                    onChange={(e) => {
                      setSelectedModelKey(e.target.value);
                      const [prov, mod] = e.target.value.split('::');
                      if (prov && mod) {
                        saveUserModelPref(userId, {
                          provider: prov as AIProvider,
                          modelId: mod,
                        });
                      }
                    }}
                    className="max-w-[200px] truncate bg-transparent py-1 pr-1.5 text-[10.5px] font-medium text-[var(--text-primary)] focus:outline-none"
                  >
                    <option value="">Auto (llave activa)</option>
                    {mergedModels.map((m) => (
                      <option
                        key={`${m.provider}::${m.id}`}
                        value={`${m.provider}::${m.id}`}
                      >
                        {m.provider.startsWith('custom:')
                          ? `${m.brand || 'CUSTOM'} · ${m.label}`
                          : `${m.provider.toUpperCase()} · ${m.label}`}
                      </option>
                    ))}
                  </select>
                </div>
              );
            })()}
            <span className="rounded-full border border-[var(--border-default)] bg-[var(--surface-subtle)] px-2.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
              AI Gateway + plantilla determinista
            </span>
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          {/* Left builder */}
          <form
            onSubmit={handleGenerate}
            className="space-y-4 rounded-xl border border-[var(--border-default)] bg-[var(--surface-subtle)] p-4"
          >
            <label className="block space-y-1.5 text-xs font-medium text-[var(--text-secondary)]">
              <span>¿Qué quieres lograr?</span>
              <textarea
                rows={4}
                value={brief}
                onChange={(e) => setBrief(e.target.value)}
                required
                placeholder="Describe brevemente la tarea, restricción o investigación…"
                className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--surface-canvas)] p-3 text-xs leading-relaxed text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
              />
            </label>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-xs font-medium text-[var(--text-secondary)]">
                <span>Tipo de tarea</span>
                <select
                  value={taskType}
                  onChange={(e) => setTaskType(e.target.value as PromptTaskType)}
                  className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--surface-canvas)] px-2.5 py-2 text-xs text-[var(--text-primary)]"
                >
                  {TASK_TYPES.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1 text-xs font-medium text-[var(--text-secondary)]">
                <span>IA destino</span>
                <div className="flex items-center gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--surface-canvas)] pl-2.5 pr-1">
                  {targetAi === 'antigravity' ? (
                    <QuetzalcoatlLogo className="h-[18px] w-[18px] shrink-0" variant="dark" />
                  ) : (
                    <BrandIcon
                      brand={
                        targetAi === 'claude'
                          ? 'claude'
                          : targetAi === 'gpt'
                            ? 'openai'
                            : targetAi === 'gemini'
                              ? 'gemini'
                              : 'openrouter'
                      }
                      size={18}
                    />
                  )}
                  <select
                    value={targetAi}
                    onChange={(e) => setTargetAi(e.target.value as PromptTargetAi)}
                    className="w-full bg-transparent py-2 pr-1 text-xs text-[var(--text-primary)] focus:outline-none"
                  >
                    {TARGET_AIS.map((ai) => (
                      <option key={ai.id} value={ai.id}>
                        {ai.label}
                      </option>
                    ))}
                  </select>
                </div>
              </label>
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-medium text-[var(--text-secondary)]">
                Adjuntar contexto (@archivo, @tarea, @investigación)
              </div>
              <div className="flex flex-wrap gap-1.5">
                {availableChips.map((chip) => {
                  const active = selectedAttachments.some(
                    (a) => a.kind === chip.kind && a.ref === chip.ref,
                  );
                  return (
                    <button
                      key={`${chip.kind}-${chip.ref}`}
                      type="button"
                      onClick={() => toggleAttachment(chip)}
                      className={`rounded-md border px-2 py-1 font-mono text-[10px] transition-colors ${
                        active
                          ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                          : 'border-[var(--border-default)] bg-[var(--surface-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      @{chip.kind}:{chip.label}
                    </button>
                  );
                })}
              </div>

              <div className="mt-2 space-y-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--surface-canvas)] p-2.5">
                <div className="flex items-center gap-1.5">
                  <Search className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />
                  <input
                    type="text"
                    value={semanticQuery}
                    onChange={(e) => setSemanticQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleSemanticSearch();
                      }
                    }}
                    placeholder="Buscar fragmentos semánticos (pgvector)…"
                    className="min-w-0 flex-1 bg-transparent text-[11px] text-[var(--text-primary)] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => void handleSemanticSearch()}
                    disabled={searching}
                    className="shrink-0 rounded border border-[var(--border-default)] bg-[var(--surface-subtle)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
                  >
                    {searching ? '…' : 'Buscar'}
                  </button>
                </div>
                {semanticHits.length > 0 && (
                  <div className="space-y-1">
                    {semanticHits.map((hit) => {
                      const chip: PromptAttachment = {
                        kind: hit.sourceType === 'context' ? 'file' : 'research',
                        ref: hit.sourcePath,
                        label: `${hit.sourcePath}#${hit.chunkIndex}`,
                      };
                      const attached = selectedAttachments.some(
                        (a) => a.ref === chip.ref && a.label === chip.label,
                      );
                      return (
                        <button
                          key={hit.id}
                          type="button"
                          onClick={() => toggleAttachment(chip)}
                          className={`flex w-full items-center justify-between gap-2 rounded border px-2 py-1 text-left text-[10px] ${
                            attached
                              ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                              : 'border-[var(--border-default)] bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          <span className="truncate font-mono">
                            @{hit.sourcePath} — {hit.content.slice(0, 64)}
                          </span>
                          <span className="shrink-0 font-mono tabular-nums">
                            {Math.round(Math.max(0, hit.score) * 100)}%
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {error && (
              <div className="rounded-lg border border-[var(--status-fail-border)] bg-[var(--status-fail-bg)] px-3 py-2 text-xs text-[var(--status-fail)]">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={generating || !brief.trim()}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--button-primary-bg)] px-4 py-2 text-xs font-medium text-white hover:bg-[var(--button-primary-hover)] disabled:opacity-60"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {generating ? 'Generando prompt contextual…' : 'Generar prompt'}
            </button>
          </form>

          {/* Right output */}
          <div className="flex flex-col gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--surface-canvas)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-default)] pb-2.5">
              <div className="text-xs font-semibold text-[var(--text-primary)]">
                Prompt generado
              </div>
              {activePrompt && (
                <span className="rounded-full border border-[var(--border-default)] bg-[var(--surface-subtle)] px-2 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
                  {activePrompt.contextVersionId} ·{' '}
                  {activePrompt.engine === 'ai_gateway' ? 'AI Gateway' : 'Plantilla'}
                </span>
              )}
            </div>

            <pre className="min-h-[260px] flex-1 overflow-auto rounded-lg border border-[var(--border-default)] bg-[var(--surface-subtle)] p-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-[var(--text-primary)]">
              {activePrompt
                ? activePrompt.generatedPrompt
                : 'Describe tu objetivo y pulsa "Generar prompt" para obtener una instrucción estructurada con CONTEXT.md y rutas protegidas.'}
            </pre>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!activePrompt}
                onClick={() => void handleCopy()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--surface-canvas)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] disabled:opacity-50"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[var(--status-pass)]" />
                    Copiado
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copiar prompt
                  </>
                )}
              </button>
              <button
                type="button"
                disabled={!activePrompt}
                onClick={() =>
                  activePrompt && onSendToChat(activePrompt.generatedPrompt)
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--button-primary-bg)] px-3 py-1.5 text-xs font-medium text-white hover:bg-[var(--button-primary-hover)] disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                Enviar al Chat Multi-IA
              </button>
              <button
                type="button"
                disabled={!activePrompt && !brief.trim()}
                onClick={() =>
                  onSendToImageGen(
                    taskType === 'image_design'
                      ? brief.trim()
                      : (activePrompt?.brief ?? brief.trim()),
                  )
                }
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium disabled:opacity-50 ${
                  taskType === 'image_design'
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                    : 'border-[var(--border-default)] bg-[var(--surface-canvas)] text-[var(--text-primary)] hover:border-[var(--accent-primary)]'
                }`}
              >
                <ImageIcon className="h-3.5 w-3.5" />
                Generar imagen
              </button>
            </div>
          </div>
        </div>

        {/* History */}
        <section className="overflow-hidden rounded-xl border border-[var(--border-default)] bg-[var(--surface-canvas)]">
          <header className="flex items-center gap-1.5 border-b border-[var(--border-default)] bg-[var(--surface-subtle)] px-4 py-2 text-xs font-semibold text-[var(--text-primary)]">
            <History className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
            Historial guardado ({history.length})
          </header>
          {history.length === 0 ? (
            <div className="px-4 py-5 text-center text-xs text-[var(--text-secondary)]">
              Aún no has guardado prompts en esta sesión.
            </div>
          ) : (
            <ul className="divide-y divide-[var(--border-default)]">
              {history.map((item) => (
                <li
                  key={item.id}
                  onClick={() => setActivePrompt(item)}
                  className="flex cursor-pointer items-center justify-between gap-3 px-4 py-2.5 text-xs hover:bg-[var(--surface-subtle)]"
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium text-[var(--text-primary)]">
                      {item.brief}
                    </div>
                    <div className="text-[10px] text-[var(--text-secondary)]">
                      {item.taskType} → {item.targetAi} · {item.attachments.length} adjunto(s)
                    </div>
                  </div>
                  <span className="shrink-0 font-mono text-[10px] text-[var(--text-secondary)]">
                    {item.contextVersionId}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
