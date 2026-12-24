import { useMemo, useState } from 'react';
import {
  FileText,
  Link2,
  MessageSquare,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import type {
  ChangeSetRecord,
  DecisionRecord,
  ResearchEntry,
  ResearchKind,
  WorkspaceRole,
} from '@quetzalcoatl/contracts';
import { api } from '../lib/api.ts';

interface Props {
  workspaceId: string;
  token: string;
  role: WorkspaceRole;
  currentUserId: string;
  entries: ResearchEntry[];
  changesets: ChangeSetRecord[];
  decisions: DecisionRecord[];
  onRefresh: () => Promise<void>;
  onSendToPromptStudio: (text: string) => void;
  onSendToChat: (text: string) => void;
}

const KIND_META: Record<ResearchKind, { label: string; badge: string }> = {
  finding: {
    label: 'Hallazgo',
    badge: 'border-[#99F6E4] bg-[#F0FDFA] text-[#0F766E]',
  },
  adr: {
    label: 'ADR',
    badge: 'border-[#A5F3FC] bg-[#ECFEFF] text-[#0E7490]',
  },
  benchmark: {
    label: 'Benchmark',
    badge: 'border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]',
  },
  rfc: {
    label: 'RFC',
    badge: 'border-[#DCE4E2] bg-[#F4F7F6] text-[#0F1C20]',
  },
};

const STARTER_TEMPLATES: Array<{
  kind: ResearchKind;
  title: string;
  tags: string;
  body: string;
}> = [
  {
    kind: 'benchmark',
    title: 'Benchmark de modelos LLM (latencia vs calidad)',
    tags: 'llm, latencia, costos',
    body: '## Objetivo\nComparar tiempos de respuesta y calidad de salida entre OpenAI, Anthropic, Gemini y Groq.\n\n## Métricas\n- Latencia TTFT (ms)\n- Tokens por segundo\n- Precisión en tareas de código\n\n## Conclusión\nCompletar tras las primeras pruebas reales en Chat Multi-IA.',
  },
  {
    kind: 'finding',
    title: 'Auditoría de arquitectura y seguridad',
    tags: 'seguridad, oauth, rbac',
    body: '## Hallazgos\n- Flujo OAuth 2.0 + PKCE verificado en navegador del sistema.\n- Pendiente confirmar CORS para http://tauri.localhost en Render.\n\n## Acciones recomendadas\n1. Revisar variables de entorno en Render\n2. Activar Branch Protection en main',
  },
  {
    kind: 'rfc',
    title: 'RFC técnico: Telemetría histórica compartida',
    tags: 'rfc, postgres, metrics',
    body: '## Propuesta\nAgregar endpoint `/api/workspaces/:id/metrics/timeseries` consultando `usage_ledger` para alimentar gráficas históricas en Overview.\n\n## Alternativas consideradas\n- Mantener caché local en cada app de escritorio.',
  },
];

export function ResearchModule({
  workspaceId,
  token,
  role,
  currentUserId,
  entries,
  changesets,
  decisions,
  onRefresh,
  onSendToPromptStudio,
  onSendToChat,
}: Props) {
  const [kindFilter, setKindFilter] = useState<'all' | ResearchKind>('all');
  const [query, setQuery] = useState('');
  const [showEditor, setShowEditor] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<ResearchKind>('finding');
  const [contentMarkdown, setContentMarkdown] = useState('');
  const [sourcesInput, setSourcesInput] = useState('');
  const [linkedChangesetId, setLinkedChangesetId] = useState('');
  const [linkedDecisionCode, setLinkedDecisionCode] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isAdmin = role === 'owner' || role === 'admin';

  const counts = useMemo(() => {
    const map: Record<string, number> = { all: entries.length };
    for (const k of ['finding', 'adr', 'benchmark', 'rfc'] as ResearchKind[]) {
      map[k] = entries.filter((e) => e.kind === k).length;
    }
    return map;
  }, [entries]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries.filter((entry) => {
      if (kindFilter !== 'all' && entry.kind !== kindFilter) return false;
      if (!q) return true;
      return `${entry.title} ${entry.contentMarkdown} ${entry.tags.join(' ')} ${entry.linkedDecisionCode ?? ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [entries, kindFilter, query]);

  function openNew(template?: (typeof STARTER_TEMPLATES)[number]) {
    setEditingId(null);
    setTitle(template?.title ?? '');
    setKind(template?.kind ?? 'finding');
    setContentMarkdown(template?.body ?? '');
    setSourcesInput('');
    setLinkedChangesetId('');
    setLinkedDecisionCode('');
    setTagsText(template?.tags ?? '');
    setError(null);
    setShowEditor(true);
  }

  function openEdit(entry: ResearchEntry) {
    setEditingId(entry.id);
    setTitle(entry.title);
    setKind(entry.kind);
    setContentMarkdown(entry.contentMarkdown);
    setSourcesInput('');
    setLinkedChangesetId(entry.linkedChangesetId ?? '');
    setLinkedDecisionCode(entry.linkedDecisionCode ?? '');
    setTagsText(entry.tags.join(', '));
    setError(null);
    setShowEditor(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || !contentMarkdown.trim()) return;
    setSaving(true);
    setError(null);
    const tags = tagsText
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    const sourcesBlock = sourcesInput
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((u) => `- ${u}`)
      .join('\n');
    const finalBody = sourcesBlock
      ? `${contentMarkdown.trim()}\n\n### Fuentes\n${sourcesBlock}`
      : contentMarkdown.trim();

    try {
      if (editingId) {
        await api.updateResearch(workspaceId, editingId, token, {
          kind,
          title: title.trim(),
          contentMarkdown: finalBody,
          linkedChangesetId: linkedChangesetId.trim() || null,
          linkedDecisionCode: linkedDecisionCode.trim() || null,
          tags,
        });
      } else {
        await api.createResearch(workspaceId, token, {
          kind,
          title: title.trim(),
          contentMarkdown: finalBody,
          linkedChangesetId: linkedChangesetId.trim() || null,
          linkedDecisionCode: linkedDecisionCode.trim() || null,
          tags,
        });
      }
      setShowEditor(false);
      setEditingId(null);
      await onRefresh();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'No se pudo guardar la investigación.',
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(entryId: string) {
    setError(null);
    try {
      await api.deleteResearch(workspaceId, entryId, token);
      await onRefresh();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'No se pudo eliminar la entrada.',
      );
    }
  }

  return (
    <div className="qtz-enter h-full overflow-y-auto px-6 py-6">
      <div className="mx-auto max-w-[1440px] space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-[24px] font-semibold tracking-tight text-[#0F1C20]">
              Base de conocimiento e investigaciones
            </h1>
            <p className="mt-1 text-[13px] text-[#43565C]">
              Hallazgos, benchmarks y RFCs indexados en <code className="rounded bg-white/80 px-1.5 py-0.5 font-mono text-[11px] text-[#0F766E]">pgvector</code> y listos para reutilizar en Chat o Prompt Studio
            </p>
          </div>
          <button
            type="button"
            onClick={() => openNew()}
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#0D9488] px-4 text-[13px] font-medium text-white shadow-[0_8px_20px_-8px_rgba(13,148,136,0.55)] hover:bg-[#0F766E]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Nueva investigación
          </button>
        </div>

        {/* Filter Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-[#DCE4E2] bg-white/75 p-1 backdrop-blur-sm">
            {(['all', 'finding', 'adr', 'benchmark', 'rfc'] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setKindFilter(k)}
                className={`rounded-lg px-3 py-1.5 text-[12px] font-medium transition-colors tabular-nums ${
                  kindFilter === k
                    ? 'bg-[#0B1215] text-white'
                    : 'text-[#43565C] hover:text-[#0F1C20]'
                }`}
              >
                {k === 'all' ? 'Todas' : KIND_META[k].label} ({counts[k] ?? 0})
              </button>
            ))}
          </div>

          <div className="flex min-w-[230px] items-center gap-2 rounded-xl border border-[#DCE4E2] bg-white/80 px-3 py-2 focus-within:border-[#0D9488]">
            <Search className="h-4 w-4 shrink-0 text-[#647980]" aria-hidden="true" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar investigación..."
              className="w-full bg-transparent text-[13px] focus:outline-none"
            />
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-4 py-2.5 text-[12.5px] text-[#BE123C]">
            {error}
          </div>
        )}

        {/* Actionable Empty State with Templates */}
        {filtered.length === 0 ? (
          <div className="qtz-glass-card space-y-5 rounded-2xl p-6">
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#F0FDFA] text-[#0D9488]">
                <Sparkles className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <h2 className="font-display text-[16px] font-semibold text-[#0F1C20]">
                  Empieza tu base de conocimiento con una plantilla
                </h2>
                <p className="mt-0.5 text-[12.5px] text-[#43565C]">
                  Selecciona una estructura para abrir el editor prellenado y guardarla en el workspace.
                </p>
              </div>
            </div>
            <div className="grid gap-3 md:grid-cols-3">
              {STARTER_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.title}
                  type="button"
                  onClick={() => openNew(tpl)}
                  className="flex flex-col items-start gap-2 rounded-xl border border-[#DCE4E2] bg-white/90 p-4 text-left transition-all hover:-translate-y-0.5 hover:border-[#0D9488]"
                >
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[10.5px] font-medium ${KIND_META[tpl.kind].badge}`}
                  >
                    {KIND_META[tpl.kind].label}
                  </span>
                  <div className="font-display text-[13.5px] font-semibold text-[#0F1C20]">
                    {tpl.title}
                  </div>
                  <div className="text-[11px] font-medium text-[#0F766E]">
                    Usar plantilla →
                  </div>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {filtered.map((entry) => {
              const canEdit = isAdmin || entry.authorUserId === currentUserId;
              const meta = KIND_META[entry.kind];
              return (
                <article
                  key={entry.id}
                  className="qtz-glass-card qtz-glass-card-interactive flex flex-col justify-between gap-4 rounded-2xl p-5"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10.5px] font-medium ${meta.badge}`}
                        >
                          <FileText className="h-3 w-3" aria-hidden="true" />
                          {meta.label}
                        </span>
                        {entry.linkedDecisionCode && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#ECFEFF] px-2 py-0.5 font-mono text-[10px] text-[#0E7490]">
                            <Link2 className="h-2.5 w-2.5" aria-hidden="true" />
                            {entry.linkedDecisionCode}
                          </span>
                        )}
                      </div>
                      <span className="shrink-0 font-mono text-[10.5px] text-[#647980] tabular-nums">
                        {new Date(entry.createdAt).toLocaleDateString('es-MX')}
                      </span>
                    </div>

                    <h3 className="font-display text-[15px] font-semibold text-[#0F1C20]">
                      {entry.title}
                    </h3>
                    <p className="line-clamp-4 whitespace-pre-line text-[12.5px] leading-relaxed text-[#43565C]">
                      {entry.contentMarkdown}
                    </p>
                    {entry.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {entry.tags.map((tag) => (
                          <span
                            key={tag}
                            className="rounded-md bg-[#EBF1EF] px-2 py-0.5 font-mono text-[10.5px] text-[#43565C]"
                          >
                            #{tag}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#DCE4E2]/80 pt-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          onSendToPromptStudio(
                            `Basado en la investigación "${entry.title}":\n${entry.contentMarkdown}`,
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-lg bg-[#F0FDFA] px-2.5 py-1 text-[11px] font-medium text-[#0F766E] hover:bg-[#CCFBF1]"
                      >
                        <Wand2 className="h-3 w-3" aria-hidden="true" />
                        Prompt Studio
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onSendToChat(
                            `Analiza y expande esta investigación ("${entry.title}"):\n\n${entry.contentMarkdown}`,
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-lg bg-[#ECFEFF] px-2.5 py-1 text-[11px] font-medium text-[#0E7490] hover:bg-[#CFFAFE]"
                      >
                        <MessageSquare className="h-3 w-3" aria-hidden="true" />
                        Chat Multi-IA
                      </button>
                    </div>

                    {canEdit && (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEdit(entry)}
                          title="Editar"
                          className="rounded-lg p-1.5 text-[#647980] hover:bg-[#F4F7F6] hover:text-[#0F1C20]"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDelete(entry.id)}
                          title="Eliminar"
                          className="rounded-lg p-1.5 text-[#647980] hover:bg-[#FFF1F2] hover:text-[#BE123C]"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Create / Edit Modal */}
      {showEditor && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1215]/50 p-6 backdrop-blur-[2px]"
          onClick={() => setShowEditor(false)}
        >
          <form
            onSubmit={handleSubmit}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90vh] w-full max-w-2xl space-y-4 overflow-y-auto rounded-2xl border border-[#DCE4E2] bg-white p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-[17px] font-semibold text-[#0F1C20]">
                {editingId ? 'Editar investigación' : 'Nueva investigación'}
              </h3>
              <button
                type="button"
                onClick={() => setShowEditor(false)}
                className="rounded-lg p-1 text-[#647980] hover:bg-[#F4F7F6]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Título del hallazgo, benchmark o RFC"
                className="rounded-xl border border-[#DCE4E2] bg-[#F4F7F6] px-3 py-2 text-[13px] sm:col-span-2"
              />
              <select
                value={kind}
                onChange={(e) => setKind(e.target.value as ResearchKind)}
                className="rounded-xl border border-[#DCE4E2] bg-[#F4F7F6] px-2.5 py-2 text-[12.5px]"
              >
                <option value="finding">Hallazgo</option>
                <option value="adr">ADR</option>
                <option value="benchmark">Benchmark</option>
                <option value="rfc">RFC</option>
              </select>
            </div>

            <textarea
              required
              rows={6}
              value={contentMarkdown}
              onChange={(e) => setContentMarkdown(e.target.value)}
              placeholder="Escribe hallazgos, comparativas o conclusiones en Markdown..."
              className="w-full rounded-xl border border-[#DCE4E2] bg-[#F4F7F6] p-3 font-mono text-[12px]"
            />

            <textarea
              rows={2}
              value={sourcesInput}
              onChange={(e) => setSourcesInput(e.target.value)}
              placeholder="Fuentes o URLs (una por línea, opcional)"
              className="w-full rounded-xl border border-[#DCE4E2] bg-[#F4F7F6] p-2.5 font-mono text-[11.5px]"
            />

            <div className="grid gap-3 sm:grid-cols-3">
              <select
                value={linkedChangesetId}
                onChange={(e) => setLinkedChangesetId(e.target.value)}
                className="rounded-xl border border-[#DCE4E2] bg-[#F4F7F6] px-2.5 py-2 text-[12px]"
              >
                <option value="">Sin ChangeSet</option>
                {changesets.map((cs) => (
                  <option key={cs.id} value={cs.id}>
                    {cs.branchName}
                  </option>
                ))}
              </select>
              <select
                value={linkedDecisionCode}
                onChange={(e) => setLinkedDecisionCode(e.target.value)}
                className="rounded-xl border border-[#DCE4E2] bg-[#F4F7F6] px-2.5 py-2 text-[12px]"
              >
                <option value="">Sin ADR</option>
                {decisions.map((d) => (
                  <option key={d.id} value={d.code}>
                    {d.code}
                  </option>
                ))}
              </select>
              <input
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
                placeholder="Etiquetas (coma)"
                className="rounded-xl border border-[#DCE4E2] bg-[#F4F7F6] px-3 py-2 text-[12px]"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowEditor(false)}
                className="rounded-xl border border-[#DCE4E2] bg-white px-4 py-2 text-[12px] font-medium"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-xl bg-[#0D9488] px-4 py-2 text-[12px] font-medium text-white hover:bg-[#0F766E] disabled:opacity-50"
              >
                {saving
                  ? 'Guardando...'
                  : editingId
                    ? 'Actualizar'
                    : 'Guardar investigación'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
