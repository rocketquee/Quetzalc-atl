import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import type { AIProvider, ContextChunkMatch } from '@quetzalcoatl/contracts';
import {
  ActivityHeader,
  ChangeSetReviewCard,
  TaskProgressCard,
  type LiveExecutionStep,
} from '../components/live-execution/index.ts';
import { UnifiedComposer } from '../components/workspace/UnifiedComposer.tsx';
import { api, type ProviderInfo } from '../lib/api.ts';
import { keychainGet } from '../lib/keychain.ts';
import { PHASE1_CHANGESET_FILES } from '../lib/workspace-data.ts';

interface Props {
  workspaceId: string;
  token: string;
  contextVersionId: string;
  providers: ProviderInfo[];
  onOpenReview: (path?: string) => void;
  draftPrompt?: string | null;
  onDraftConsumed?: () => void;
}

interface UiMessage {
  role: 'user' | 'assistant';
  content: string;
}

export function ChatModule({
  workspaceId,
  token,
  contextVersionId,
  providers,
  onOpenReview,
  draftPrompt,
  onDraftConsumed,
}: Props) {
  const [provider, setProvider] = useState<AIProvider>('openai');
  const currentInfo = providers.find((p) => p.id === provider) ?? providers[0];
  const [modelId, setModelId] = useState(
    currentInfo?.defaultModels[0]?.id ?? 'gpt-4o-mini',
  );
  const [messages, setMessages] = useState<UiMessage[]>([
    {
      role: 'user',
      content:
        'Aplica los tokens de @CONTEXT.md y prepara el workspace estilo Antigravity con dock derecho.',
    },
    {
      role: 'assistant',
      content: `Listo. Consolidé la guía de marca y los tokens de 3 capas (primitive → semantic → component), integré el patrón de ejecución en vivo y dejé el panel derecho colapsable para Logs, Tasks y Diff. Pulsa Review para inspeccionar.`,
    },
  ]);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);

  useEffect(() => {
    if (draftPrompt && draftPrompt.trim().length > 0) {
      setInput(draftPrompt);
      onDraftConsumed?.();
    }
  }, [draftPrompt, onDraftConsumed]);
  const [traceExpanded, setTraceExpanded] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [citeQuery, setCiteQuery] = useState('');
  const [citeMatches, setCiteMatches] = useState<ContextChunkMatch[]>([]);
  const [citing, setCiting] = useState(false);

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
      label: `Enrutar vía ${currentInfo?.displayName ?? provider}`,
      detail: streaming ? 'streaming…' : 'listo',
      status: streaming ? 'in_progress' : 'done',
    },
    {
      id: 'review',
      label: 'Revisar diff en dock derecho',
      detail: 'Review',
      status: 'pending',
    },
  ];

  async function handleSend() {
    if (!input.trim() || streaming) return;
    setError(null);
    const nextMessages: UiMessage[] = [
      ...messages,
      { role: 'user', content: input.trim() },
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
      messages: nextMessages,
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

  return (
    <div className="flex h-full flex-col">
      <div className="flex-1 overflow-y-auto px-6 py-5">
        <div className="mx-auto max-w-3xl space-y-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h1 className="text-lg font-semibold text-[var(--text-primary)]">
                Chat Multi-IA
              </h1>
              <p className="text-xs text-[var(--text-secondary)]">
                Hilo unificado con contexto <code className="font-mono">{contextVersionId}</code> · 5 proveedores conectados.
              </p>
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
                className={`max-w-2xl rounded-xl border px-4 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                  m.role === 'user'
                    ? 'ml-auto border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                    : 'border-[var(--border-default)] bg-[var(--surface-canvas)] text-[var(--text-primary)]'
                }`}
              >
                {m.content || (streaming ? 'Pensando…' : '')}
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
            disabled={streaming}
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
