import { useCallback, useEffect, useState } from 'react';
import { Copy, Download, Image as ImageIcon, Search } from 'lucide-react';
import type {
  AIProvider,
  ContextChunkMatch,
  GenerateImageResponse,
  ImageProvider,
  WorkspaceModelsResponse,
} from '@quetzalcoatl/contracts';
import {
  ActivityHeader,
  ChangeSetReviewCard,
  TaskProgressCard,
  type LiveExecutionStep,
} from '../components/live-execution/index.ts';
import { UnifiedComposer } from '../components/workspace/UnifiedComposer.tsx';
import {
  api,
  loadUserModelPref,
  saveUserModelPref,
  type ProviderInfo,
} from '../lib/api.ts';
import { keychainGet } from '../lib/keychain.ts';
import { PHASE1_CHANGESET_FILES } from '../lib/workspace-data.ts';

interface Props {
  workspaceId: string;
  userId: string;
  token: string;
  contextVersionId: string;
  providers: ProviderInfo[];
  modelCatalog: WorkspaceModelsResponse | null;
  onOpenReview: (path?: string) => void;
  draftPrompt?: string | null;
  onDraftConsumed?: () => void;
  draftImagePrompt?: string | null;
  onDraftImageConsumed?: () => void;
}

interface UiMessage {
  role: 'user' | 'assistant';
  content: string;
  image?: GenerateImageResponse;
}

export function ChatModule({
  workspaceId,
  userId,
  token,
  contextVersionId,
  providers,
  modelCatalog,
  onOpenReview,
  draftPrompt,
  onDraftConsumed,
  draftImagePrompt,
  onDraftImageConsumed,
}: Props) {
  const savedPref = loadUserModelPref(userId);
  const [provider, setProvider] = useState<AIProvider>(
    savedPref?.provider ?? 'openrouter',
  );
  const currentInfo = providers.find((p) => p.id === provider) ?? providers[0];
  const [modelId, setModelId] = useState(
    savedPref?.modelId ??
      currentInfo?.defaultModels[0]?.id ??
      'openai/gpt-4o-mini',
  );
  const [imageMode, setImageMode] = useState(false);

  const [messages, setMessages] = useState<UiMessage[]>([
    {
      role: 'user',
      content:
        'Aplica los tokens de @CONTEXT.md y prepara el workspace estilo Antigravity con dock derecho.',
    },
    {
      role: 'assistant',
      content:
        'Listo. Consolidé la guía de marca y los tokens de 3 capas (primitive → semantic → component), integré el patrón de ejecución en vivo y dejé el panel derecho colapsable para Logs, Tasks y Diff. Pulsa Review para inspeccionar.',
    },
  ]);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [traceExpanded, setTraceExpanded] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [citeQuery, setCiteQuery] = useState('');
  const [citeMatches, setCiteMatches] = useState<ContextChunkMatch[]>([]);
  const [citing, setCiting] = useState(false);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);

  const activeProviderAvail = modelCatalog?.providers.find(
    (p) => p.provider === provider,
  );
  const selectableModels =
    modelCatalog && modelCatalog.availableModels.length > 0
      ? modelCatalog.availableModels
      : (currentInfo?.defaultModels ?? []);

  const updateSelection = useCallback(
    (nextProvider: AIProvider, nextModelId: string) => {
      setProvider(nextProvider);
      setModelId(nextModelId);
      saveUserModelPref(userId, { provider: nextProvider, modelId: nextModelId });
    },
    [userId],
  );

  useEffect(() => {
    if (draftPrompt && draftPrompt.trim().length > 0) {
      setInput(draftPrompt);
      setImageMode(false);
      onDraftConsumed?.();
    }
  }, [draftPrompt, onDraftConsumed]);

  useEffect(() => {
    if (draftImagePrompt && draftImagePrompt.trim().length > 0) {
      setInput(draftImagePrompt);
      setImageMode(true);
      onDraftImageConsumed?.();
    }
  }, [draftImagePrompt, onDraftImageConsumed]);

  async function handleSearchCitations() {
    if (citeQuery.trim().length < 2) return;
    setCiting(true);
    try {
      const res = await api.searchContext(workspaceId, token, {
        query: citeQuery.trim(),
        topK: 3,
      });
      setCiteMatches(res.matches);
    } catch {
      setCiteMatches([]);
    } finally {
      setCiting(false);
    }
  }

  function insertCitation(match: ContextChunkMatch) {
    const snippet = match.content.replace(/\s+/g, ' ').slice(0, 140);
    const citation = `@${match.sourcePath} ("${snippet}")`;
    setInput((prev) => (prev.trim() ? `${prev.trim()}\n${citation}` : citation));
    setCiteMatches([]);
    setCiteQuery('');
  }

  const traceSteps: LiveExecutionStep[] = [
    {
      id: 'ctx',
      label: `Cargar contexto maestro (${contextVersionId})`,
      detail: 'SSOT main',
      status: 'done',
    },
    {
      id: 'tokens',
      label: 'Validar tokens brand + design-system',
      detail: '3 capas',
      status: 'done',
    },
    {
      id: 'stream',
      label: imageMode
        ? 'Generación de imagen nativa'
        : `Enrutar vía ${currentInfo?.displayName ?? provider}`,
      detail: streaming
        ? 'procesando…'
        : activeProviderAvail?.activeSource ?? 'none',
      status: streaming ? 'in_progress' : 'done',
    },
    {
      id: 'review',
      label: 'Revisar diff en dock derecho',
      detail: 'Review',
      status: 'pending',
    },
  ];

  async function handleGenerateImage(promptText: string) {
    setError(null);
    const userMsg: UiMessage = { role: 'user', content: `/imagen ${promptText}` };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setStreaming(true);
    try {
      const preferredImgProvider: ImageProvider | undefined =
        provider === 'openrouter' || provider === 'openai' || provider === 'gemini'
          ? provider
          : undefined;
      const localKey = preferredImgProvider
        ? await keychainGet(`byok:${preferredImgProvider}`)
        : null;
      const { image } = await api.generateImage(
        workspaceId,
        token,
        {
          prompt: promptText,
          provider: preferredImgProvider,
          size: '1024x1024',
        },
        localKey,
      );
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content:
            image.revisedPrompt ??
            `Imagen generada con ${image.modelId} (origen: ${image.source}).`,
          image,
        },
      ]);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'No se pudo generar la imagen.',
      );
    } finally {
      setStreaming(false);
    }
  }

  async function handleSend() {
    const trimmed = input.trim();
    if (!trimmed || streaming) return;

    if (trimmed.startsWith('/imagen ')) {
      await handleGenerateImage(trimmed.slice('/imagen '.length).trim());
      return;
    }
    if (imageMode) {
      await handleGenerateImage(trimmed);
      return;
    }

    setError(null);
    const nextMessages: UiMessage[] = [
      ...messages,
      { role: 'user', content: trimmed },
    ];
    setMessages([...nextMessages, { role: 'assistant', content: '' }]);
    setInput('');
    setStreaming(true);

    const localKey = await keychainGet(`byok:${provider}`);

    await api.streamChat({
      workspaceId,
      token,
      provider,
      modelId,
      messages: nextMessages.map((m) => ({ role: m.role, content: m.content })),
      localProviderKey: localKey,
      onDelta: (text) => {
        setMessages((prev) => {
          const copy = [...prev];
          const last = copy[copy.length - 1];
          if (last && last.role === 'assistant') {
            copy[copy.length - 1] = {
              role: 'assistant',
              content: last.content + text,
            };
          }
          return copy;
        });
      },
      onError: (msg) => {
        setError(msg);
      },
    });
    setStreaming(false);
  }

  function handleDownloadImage(img: GenerateImageResponse) {
    const src = img.dataUrl ?? img.imageUrl;
    if (!src) return;
    const a = document.createElement('a');
    a.href = src;
    a.download = `quetzalcoatl-${Date.now()}.png`;
    a.click();
  }

  async function handleCopyImage(img: GenerateImageResponse, idx: number) {
    const src = img.dataUrl ?? img.imageUrl;
    if (!src) return;
    try {
      await navigator.clipboard?.writeText(src);
      setCopiedIdx(idx);
      setTimeout(() => setCopiedIdx(null), 1600);
    } catch {
      // ignore clipboard errors in headless mode
    }
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex-1 overflow-y-auto px-6 py-5">
        <div className="mx-auto max-w-3xl space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-lg font-semibold text-[var(--text-primary)]">
                Chat Multi-IA
              </h1>
              <p className="text-xs text-[var(--text-secondary)]">
                Contexto <code className="font-mono">{contextVersionId}</code> · origen llave:{' '}
                <code className="font-mono">
                  {activeProviderAvail?.activeSource ?? 'none'}
                </code>
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <select
                aria-label="Selector unificado de modelo"
                value={`${provider}::${modelId}`}
                onChange={(e) => {
                  const [nextProv, nextModel] = e.target.value.split('::');
                  if (nextProv && nextModel) {
                    updateSelection(nextProv as AIProvider, nextModel);
                  }
                }}
                className="max-w-[240px] truncate rounded-lg border border-[var(--border-default)] bg-[var(--surface-subtle)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--text-primary)]"
              >
                {selectableModels.map((m) => (
                  <option key={`${m.provider}::${m.id}`} value={`${m.provider}::${m.id}`}>
                    {m.provider.toUpperCase()} · {m.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-4">
            {messages[0] && (
              <div className="ml-auto max-w-xl rounded-xl border border-[var(--accent-border)] bg-[var(--accent-soft)] px-4 py-2.5 text-xs leading-relaxed text-[var(--text-primary)]">
                {messages[0].content}
              </div>
            )}

            <div className="space-y-2.5">
              <ActivityHeader
                elapsedLabel={streaming ? '…' : '9s'}
                completedSteps={traceSteps.filter((s) => s.status === 'done').length}
                totalSteps={traceSteps.length}
                isRunning={streaming}
                expanded={traceExpanded}
                onToggle={() => setTraceExpanded((prev) => !prev)}
              />
              {traceExpanded && (
                <div className="space-y-2.5">
                  <TaskProgressCard steps={traceSteps} />
                  <ChangeSetReviewCard
                    files={PHASE1_CHANGESET_FILES.slice(0, 3)}
                    defaultExpanded
                    runningTasksCount={streaming ? 1 : 0}
                    footerLabel={streaming ? '1 task running' : 'Ready for review'}
                    onReview={() => onOpenReview()}
                    onSelectFile={(path) => onOpenReview(path)}
                  />
                </div>
              )}
            </div>

            {messages.slice(1).map((m, idx) => (
              <div
                key={idx}
                className={`max-w-2xl space-y-2 rounded-xl border px-4 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                  m.role === 'user'
                    ? 'ml-auto border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                    : 'border-[var(--border-default)] bg-[var(--surface-canvas)] text-[var(--text-primary)]'
                }`}
              >
                <div>{m.content || (streaming ? 'Pensando…' : '')}</div>
                {m.image && (m.image.dataUrl || m.image.imageUrl) && (
                  <div className="space-y-2 rounded-lg border border-[var(--border-default)] bg-[var(--surface-subtle)] p-2">
                    <img
                      src={m.image.dataUrl ?? m.image.imageUrl ?? ''}
                      alt={m.image.prompt}
                      className="max-h-80 w-full rounded-md object-contain"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-[var(--text-secondary)]">
                      <span className="inline-flex items-center gap-1 font-mono">
                        <ImageIcon className="h-3 w-3" />
                        {m.image.provider} · {m.image.modelId} ({m.image.source})
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleDownloadImage(m.image!)}
                          className="inline-flex items-center gap-1 rounded border border-[var(--border-default)] bg-[var(--surface-canvas)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
                        >
                          <Download className="h-2.5 w-2.5" />
                          Descargar
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleCopyImage(m.image!, idx)}
                          className="inline-flex items-center gap-1 rounded border border-[var(--border-default)] bg-[var(--surface-canvas)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
                        >
                          <Copy className="h-2.5 w-2.5" />
                          {copiedIdx === idx ? 'Copiado' : 'Copiar'}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>

          {error && (
            <div className="rounded-lg border border-[var(--status-fail-border)] bg-[var(--status-fail-bg)] px-3 py-2 text-xs text-[var(--status-fail)]">
              {error}
            </div>
          )}
        </div>
      </div>

      <div className="shrink-0 border-t border-[var(--border-default)] bg-[var(--surface-subtle)] px-6 py-3">
        <div className="mx-auto max-w-3xl space-y-2">
          <div className="flex items-center gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--surface-canvas)] px-2.5 py-1">
            <Search className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />
            <input
              type="text"
              value={citeQuery}
              onChange={(e) => setCiteQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleSearchCitations();
                }
              }}
              placeholder="Citas @ (pgvector): busca reglas en CONTEXT.md, ADRs o investigaciones…"
              className="min-w-0 flex-1 bg-transparent text-[11px] text-[var(--text-primary)] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => void handleSearchCitations()}
              disabled={citing}
              className="shrink-0 rounded border border-[var(--border-default)] bg-[var(--surface-subtle)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-secondary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)]"
            >
              {citing ? '…' : 'Citar @'}
            </button>
          </div>
          {citeMatches.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {citeMatches.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => insertCitation(m)}
                  className="max-w-full truncate rounded-md border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-[10px] text-[var(--accent-primary)]"
                >
                  + @{m.sourcePath} ({Math.round(Math.max(0, m.score) * 100)}%)
                </button>
              ))}
            </div>
          )}
          <UnifiedComposer
            value={input}
            onChange={setInput}
            onSubmit={() => void handleSend()}
            placeholder={
              imageMode
                ? 'Describe la imagen que quieres generar…'
                : 'Escribe un mensaje, /imagen <prompt> o usa @ para contexto…'
            }
            disabled={streaming}
            providers={providers}
            provider={provider}
            modelId={modelId}
            onProviderChange={(next) => {
              const first = providers.find((p) => p.id === next)?.defaultModels[0];
              updateSelection(next, first?.id ?? modelId);
            }}
            onModelChange={(nextModel) => updateSelection(provider, nextModel)}
            contextLabel={contextVersionId}
            imageMode={imageMode}
            onToggleImageMode={() => setImageMode((prev) => !prev)}
          />
        </div>
      </div>
    </div>
  );
}
