import type { ContextReindexResult } from '@quetzalcoatl/contracts';
import type { DataStore, StoredContextChunk } from '../../store/types.js';
import { chunkMarkdown, generateEmbedding } from './embeddings.js';

export interface RunContextReindexInput {
  store: DataStore;
  workspaceId: string;
  commitSha?: string | null;
  openAiApiKey?: string;
}

/**
 * Splits active CONTEXT.md, ADRs (decisions), and collaborative research entries
 * into chunks, embeds them to 1536-dim vectors, and replaces context_chunks for
 * the target workspace only.
 */
export async function runContextReindex(
  input: RunContextReindexInput,
): Promise<ContextReindexResult> {
  const { store, workspaceId, openAiApiKey } = input;
  const [activeContext, decisions, researchEntries] = await Promise.all([
    store.getActiveContext(workspaceId),
    store.listDecisions(workspaceId),
    store.listResearchEntries(workspaceId),
  ]);

  const rawChunks = [
    ...chunkMarkdown('CONTEXT.md', 'context', activeContext.rawContent),
    ...decisions.flatMap((d) =>
      chunkMarkdown(
        `adr/${d.code}`,
        'adr',
        `# ${d.code}: ${d.title}\n\nImpacto: ${d.impact} · Estado: ${d.status}\n\n${d.summary}\n\nArchivos: ${d.affectedFiles.join(', ')}`,
      ),
    ),
    ...researchEntries.flatMap((r) =>
      chunkMarkdown(
        `research/${r.id}`,
        'research',
        `# ${r.title}\n\nTipo: ${r.kind} · Etiquetas: ${r.tags.join(', ')}\n\n${r.contentMarkdown}`,
      ),
    ),
  ];

  const embeddedChunks: Array<Omit<StoredContextChunk, 'id'>> = [];
  for (const chunk of rawChunks) {
    const embedding = await generateEmbedding(chunk.content, { openAiApiKey });
    embeddedChunks.push({
      workspaceId,
      contextVersionId: activeContext.contextVersionId,
      sourcePath: chunk.sourcePath,
      sourceType: chunk.sourceType,
      chunkIndex: chunk.chunkIndex,
      content: chunk.content,
      embedding,
    });
  }

  await store.replaceContextChunks(
    workspaceId,
    activeContext.contextVersionId,
    embeddedChunks,
  );

  const sourcesIndexed = new Set(rawChunks.map((c) => c.sourcePath)).size;

  return {
    workspaceId,
    contextVersionId: activeContext.contextVersionId,
    chunkCount: embeddedChunks.length,
    sourcesIndexed,
  };
}
