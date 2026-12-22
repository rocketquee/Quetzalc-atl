import { useState } from 'react';
import {
  FileText,
  Link2,
  Pencil,
  Plus,
  Search,
  Trash2,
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
}

const KIND_LABELS: Record<ResearchKind, string> = {
  finding: 'Hallazgo',
  adr: 'ADR',
  benchmark: 'Benchmark',
  rfc: 'RFC',
};

export function ResearchModule({
  workspaceId,
  token,
  role,
  currentUserId,
  entries,
  changesets,
  decisions,
  onRefresh,
}: Props) {
  const [kindFilter, setKindFilter] = useState<'all' | ResearchKind>('all');
  const [query, setQuery] = useState('');
  const [showEditor, setShowEditor] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<ResearchKind>('finding');
  const [contentMarkdown, setContentMarkdown] = useState('');
  const [linkedChangesetId, setLinkedChangesetId] = useState('');
  const [linkedDecisionCode, setLinkedDecisionCode] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isAdmin = role === 'owner' || role === 'admin';

  const filtered = entries.filter((entry) => {
    if (kindFilter !== 'all' && entry.kind !== kindFilter) return false;
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return `${entry.title} ${entry.contentMarkdown} ${entry.tags.join(' ')} ${entry.linkedDecisionCode ?? ''}`
      .toLowerCase()
      .includes(q);
  });

  function openNew() {
    setEditingId(null);
    setTitle('');
    setKind('finding');
    setContentMarkdown('');
    setLinkedChangesetId('');
    setLinkedDecisionCode('');
    setTagsText('');
    setError(null);
    setShowEditor(true);
  }

  function openEdit(entry: ResearchEntry) {
    setEditingId(entry.id);
    setTitle(entry.title);
    setKind(entry.kind);
    setContentMarkdown(entry.contentMarkdown);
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

    try {
      if (editingId) {
        await api.updateResearch(workspaceId, editingId, token, {
          kind,
          title: title.trim(),
          contentMarkdown: contentMarkdown.trim(),
          linkedChangesetId: linkedChangesetId.trim() || null,
          linkedDecisionCode: linkedDecisionCode.trim() || null,
          tags,
        });
      } else {
        await api.createResearch(workspaceId, token, {
          kind,
          title: title.trim(),
          contentMarkdown: contentMarkdown.trim(),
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
    <div className="h-full overflow-y-auto px-6 py-5">
      <div className="mx-auto max-w-4xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold text-[var(--text-primary)]">
              Investigaciones
            </h1>
            <p className="text-xs text-[var(--text-secondary)]">
              Base colaborativa indexada en <code className="font-mono">pgvector</code>, vinculada a ChangeSets y ADRs.
            </p>
          </div>
          <button
            type="button"
            onClick={() => (showEditor ? setShowEditor(false) : openNew())}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--button-primary-bg)] px-3 py-1.5 text-xs font-medium text-white hover:bg-[var(--button-primary-hover)]"
          >
            {showEditor ? (
              <>
                <X className="h-3.5 w-3.5" />
                Cerrar
              </>
            ) : (
              <>
                <Plus className="h-3.5 w-3.5" />
                Nueva investigación
              </>
            )}
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1">
            {(['all', 'finding', 'adr', 'benchmark', 'rfc'] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setKindFilter(k)}
                className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  kindFilter === k
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                    : 'border-[var(--border-default)] bg-[var(--surface-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {k === 'all' ? 'Todas' : KIND_LABELS[k]}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--surface-canvas)] px-2.5 py-1">
            <Search className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filtrar investigaciones…"
              className="w-44 bg-transparent text-xs text-[var(--text-primary)] focus:outline-none"
            />
          </div>
        </div>

        {error && (
          <div className="rounded-lg border border-[var(--status-fail-border)] bg-[var(--status-fail-bg)] px-3 py-2 text-xs text-[var(--status-fail)]">
            {error}
          </div>
        )}

        {showEditor && (
          <form
            onSubmit={handleSubmit}
            className="space-y-3 rounded-xl border border-[var(--border-default)] bg-[var(--surface-subtle)] p-4"
          >
            <div className="grid gap-2.5 md:grid-cols-3">
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Título del hallazgo, RFC o benchmark"
                className="rounded-lg border border-[var(--border-default)] bg-[var(--surface-canvas)] px-3 py-1.5 text-xs md:col-span-2"
              />
              <select
                value={kind}
                onChange={(e) => setKind(e.target.value as ResearchKind)}
                className="rounded-lg border border-[var(--border-default)] bg-[var(--surface-canvas)] px-2.5 py-1.5 text-xs"
              >
                <option value="finding">Hallazgo</option>
                <option value="adr">ADR</option>
                <option value="benchmark">Benchmark</option>
                <option value="rfc">RFC</option>
              </select>
            </div>
            <textarea
              required
              rows={4}
              value={contentMarkdown}
              onChange={(e) => setContentMarkdown(e.target.value)}
              placeholder="Escribe hallazgos, benchmarks o conclusiones en Markdown…"
              className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--surface-canvas)] p-2.5 font-mono text-[11px]"
            />
            <div className="grid gap-2.5 md:grid-cols-3">
              <select
                value={linkedChangesetId}
                onChange={(e) => setLinkedChangesetId(e.target.value)}
                className="rounded-lg border border-[var(--border-default)] bg-[var(--surface-canvas)] px-2.5 py-1.5 text-xs"
              >
                <option value="">Sin ChangeSet vinculado</option>
                {changesets.map((cs) => (
                  <option key={cs.id} value={cs.id}>
                    {cs.branchName}
                  </option>
                ))}
              </select>
              <select
                value={linkedDecisionCode}
                onChange={(e) => setLinkedDecisionCode(e.target.value)}
                className="rounded-lg border border-[var(--border-default)] bg-[var(--surface-canvas)] px-2.5 py-1.5 text-xs"
              >
                <option value="">Sin ADR vinculado</option>
                {decisions.map((d) => (
                  <option key={d.id} value={d.code}>
                    {d.code}: {d.title.slice(0, 32)}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
                placeholder="Etiquetas (coma)"
                className="rounded-lg border border-[var(--border-default)] bg-[var(--surface-canvas)] px-3 py-1.5 text-xs"
              />
            </div>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-[var(--button-primary-bg)] px-3.5 py-1.5 text-xs font-medium text-white disabled:opacity-50"
            >
              {saving
                ? 'Guardando y re-indexando…'
                : editingId
                  ? 'Actualizar investigación'
                  : 'Guardar investigación'}
            </button>
          </form>
        )}

        <div className="divide-y divide-[var(--border-default)] overflow-hidden rounded-xl border border-[var(--border-default)] bg-[var(--surface-canvas)]">
          {filtered.length === 0 ? (
            <div className="p-5 text-center text-xs text-[var(--text-secondary)]">
              Sin investigaciones que coincidan con el filtro.
            </div>
          ) : (
            filtered.map((entry) => {
              const canEdit = isAdmin || entry.authorUserId === currentUserId;
              return (
                <article key={entry.id} className="space-y-2 px-4 py-3.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <span className="inline-flex shrink-0 items-center gap-1 rounded border border-[var(--border-default)] bg-[var(--surface-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-secondary)]">
                        <FileText className="h-3 w-3 text-[var(--accent-primary)]" />
                        {KIND_LABELS[entry.kind]}
                      </span>
                      <span className="text-xs font-semibold text-[var(--text-primary)]">
                        {entry.title}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {entry.linkedDecisionCode && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-[10px] text-[var(--accent-primary)]">
                          <Link2 className="h-2.5 w-2.5" />
                          {entry.linkedDecisionCode}
                        </span>
                      )}
                      {canEdit && (
                        <>
                          <button
                            type="button"
                            onClick={() => openEdit(entry)}
                            title="Editar investigación"
                            className="rounded border border-[var(--border-default)] p-1 text-[var(--text-secondary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)]"
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDelete(entry.id)}
                            title="Eliminar investigación"
                            className="rounded border border-[var(--border-default)] p-1 text-[var(--text-secondary)] hover:border-[var(--status-fail-border)] hover:text-[var(--status-fail)]"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                  <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                    {entry.contentMarkdown}
                  </p>
                  {entry.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {entry.tags.map((tag) => (
                        <span
                          key={tag}
                          className="rounded bg-[var(--surface-subtle)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]"
                        >
                          #{tag}
                        </span>
                      ))}
                    </div>
                  )}
                </article>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
