import { useState } from 'react';
import { Send } from 'lucide-react';
import type { AIProvider } from '@quetzalcoatl/contracts';
import {
  ActivityHeader,
  ChangeSetReviewCard,
  TaskProgressCard,
  type ChangeSetFileStat,
  type LiveExecutionStep,
} from '../components/live-execution/index.ts';
import { api, type ProviderInfo } from '../lib/api.ts';
import { keychainGet } from '../lib/keychain.ts';

interface Props {
  workspaceId: string;
  token: string;
  contextVersionId: string;
  providers: ProviderInfo[];
  onOpenReview?: () => void;
}

interface UiMessage {
  role: 'user' | 'assistant';
  content: string;
}

const DEMO_CHANGESET_FILES: ChangeSetFileStat[] = [
  { path: 'apps/desktop/src/modules/ChatModule.tsx', additions: 42, deletions: 8 },
  {
    path: 'apps/desktop/src/styles.css',
    additions: 54,
    deletions: 6,
  },
  {
    path: 'docs/brand-guidelines.md',
    additions: 78,
    deletions: 0,
  },
];

export function ChatModule({
  workspaceId,
  token,
  contextVersionId,
  providers,
  onOpenReview,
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
        'Aplica los tokens de design-system y prepara el patrón de ejecución en vivo para revisión.',
    },
    {
      role: 'assistant',
      content: `Listo. Generé una propuesta alineada con CONTEXT.md (${contextVersionId}) usando los tokens de 3 capas. Revisa los pasos de ejecución y el ChangeSet antes de enviarlo a aprobación.`,
    },
  ]);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [traceExpanded, setTraceExpanded] = useState(true);
  const [error, setError] = useState<string | null>(null);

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
      label: `Enrutar respuesta vía ${currentInfo?.displayName ?? provider}`,
      detail: streaming ? 'streaming…' : 'listo',
      status: streaming ? 'in_progress' : 'done',
    },
    {
      id: 'review',
      label: 'Revisar diff en Auditoría & Cambios',
      detail: 'pendiente',
      status: 'pending',
    },
  ];

  function handleProviderChange(next: AIProvider) {
    setProvider(next);
    const info = providers.find((p) => p.id === next);
    if (info?.defaultModels[0]) {
      setModelId(info.defaultModels[0].id);
    }
  }

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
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
    <div className="flex h-[calc(100vh-140px)] flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-default)] pb-4">
        <div>
          <h1 className="text-xl font-semibold text-[var(--text-primary)]">
            Chat Multi-IA
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Todos los proveedores leen automáticamente el contexto maestro{' '}
            <code className="rounded border border-[var(--border-default)] bg-[var(--surface-subtle)] px-1.5 py-0.5 text-[11px]">
              {contextVersionId}
            </code>
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={provider}
            onChange={(e) => handleProviderChange(e.target.value as AIProvider)}
            className="rounded-lg border border-[var(--border-default)] bg-[var(--surface-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)]"
          >
            {providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.displayName}
              </option>
            ))}
          </select>
          <select
            value={modelId}
            onChange={(e) => setModelId(e.target.value)}
            className="rounded-lg border border-[var(--border-default)] bg-[var(--surface-subtle)] px-3 py-1.5 text-xs text-[var(--text-primary)]"
          >
            {(currentInfo?.defaultModels ?? []).map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto rounded-xl border border-[var(--border-default)] bg-[var(--surface-subtle)] p-4">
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
            <div className="grid gap-3 xl:grid-cols-2">
              <TaskProgressCard steps={traceSteps} />
              <ChangeSetReviewCard
                files={DEMO_CHANGESET_FILES}
                defaultExpanded
                runningTasksCount={streaming ? 1 : 0}
                footerLabel={streaming ? '1 task running' : 'Ready for review'}
                onReview={() => onOpenReview?.()}
              />
            </div>
          )}
        </div>

        <div className="space-y-3">
          {messages.map((m, idx) => (
            <div
              key={idx}
              className={`max-w-3xl rounded-xl border p-3.5 text-sm leading-relaxed whitespace-pre-wrap ${
                m.role === 'user'
                  ? 'ml-auto border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                  : 'border-[var(--border-default)] bg-[var(--surface-canvas)] text-[var(--text-primary)]'
              }`}
            >
              {m.content || (streaming ? 'Pensando…' : '')}
            </div>
          ))}
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-[var(--status-fail-border)] bg-[var(--status-fail-bg)] px-3 py-2 text-xs text-[var(--status-fail)]">
          {error}
        </div>
      )}

      <form onSubmit={handleSend} className="flex gap-2">
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Pregunta algo respetando CONTEXT.md (no pegues API keys aquí)…"
          className="flex-1 rounded-lg border border-[var(--border-default)] bg-[var(--surface-canvas)] px-4 py-2.5 text-sm text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
        />
        <button
          type="submit"
          disabled={streaming || !input.trim()}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--button-primary-bg)] px-4 py-2.5 text-sm font-medium text-[var(--button-primary-fg)] hover:bg-[var(--button-primary-hover)] disabled:opacity-50"
        >
          <Send className="h-4 w-4" />
          Enviar
        </button>
      </form>
    </div>
  );
}
