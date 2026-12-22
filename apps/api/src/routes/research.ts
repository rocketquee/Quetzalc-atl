import type { FastifyInstance } from 'fastify';
import {
  CreateResearchEntryRequestSchema,
  ResearchKindSchema,
  UpdateResearchEntryRequestSchema,
} from '@quetzalcoatl/contracts';
import type { JobQueueHandle } from '@quetzalcoatl/db';
import { authenticateRequest, requireWorkspaceRole } from '../auth/rbac.js';
import type { AppConfig } from '../config.js';
import { runContextReindex } from '../modules/context/indexer.js';
import type { DataStore } from '../store/types.js';

export async function registerResearchRoutes(
  app: FastifyInstance,
  deps: {
    store: DataStore;
    config: AppConfig;
    jobQueue?: JobQueueHandle | null;
  },
) {
  const { store, config, jobQueue } = deps;

  async function refreshIndex(workspaceId: string) {
    if (jobQueue) {
      await jobQueue.enqueueReindexContext({ workspaceId, commitSha: null });
      return;
    }
    await runContextReindex({ store, workspaceId });
  }

  app.get('/api/workspaces/:workspaceId/research', async (request, reply) => {
    const auth = await authenticateRequest(
      request,
      reply,
      store,
      config.jwtSecret,
    );
    if (!auth) return;
    const { workspaceId } = request.params as { workspaceId: string };
    const role = await requireWorkspaceRole(reply, store, workspaceId, auth.userId, [
      'owner',
      'admin',
      'member',
    ]);
    if (!role) return;

    const query = request.query as { kind?: string; q?: string };
    const parsedKind = query.kind
      ? ResearchKindSchema.safeParse(query.kind)
      : null;
    if (parsedKind && !parsedKind.success) {
      return reply.code(400).send({ error: 'Filtro kind inválido' });
    }

    const entries = await store.listResearchEntries(workspaceId, {
      kind: parsedKind?.success ? parsedKind.data : undefined,
      q: query.q,
    });
    return reply.send({ entries });
  });

  app.post('/api/workspaces/:workspaceId/research', async (request, reply) => {
    const auth = await authenticateRequest(
      request,
      reply,
      store,
      config.jwtSecret,
    );
    if (!auth) return;
    const { workspaceId } = request.params as { workspaceId: string };
    const role = await requireWorkspaceRole(reply, store, workspaceId, auth.userId, [
      'owner',
      'admin',
      'member',
    ]);
    if (!role) return;

    const parsed = CreateResearchEntryRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: 'Payload inválido', details: parsed.error.flatten() });
    }

    const entry = await store.createResearchEntry({
      workspaceId,
      authorUserId: auth.userId,
      kind: parsed.data.kind,
      title: parsed.data.title,
      contentMarkdown: parsed.data.contentMarkdown,
      linkedChangesetId: parsed.data.linkedChangesetId ?? null,
      linkedDecisionCode: parsed.data.linkedDecisionCode ?? null,
      tags: parsed.data.tags,
    });

    await refreshIndex(workspaceId);
    return reply.code(201).send({ entry });
  });

  app.patch(
    '/api/workspaces/:workspaceId/research/:entryId',
    async (request, reply) => {
      const auth = await authenticateRequest(
        request,
        reply,
        store,
        config.jwtSecret,
      );
      if (!auth) return;
      const { workspaceId, entryId } = request.params as {
        workspaceId: string;
        entryId: string;
      };
      const role = await requireWorkspaceRole(reply, store, workspaceId, auth.userId, [
        'owner',
        'admin',
        'member',
      ]);
      if (!role) return;

      const existing = await store.getResearchEntryById(workspaceId, entryId);
      if (!existing) {
        return reply.code(404).send({ error: 'Investigación no encontrada' });
      }

      if (
        role !== 'owner' &&
        role !== 'admin' &&
        existing.authorUserId !== auth.userId
      ) {
        return reply.code(403).send({
          error:
            'Solo el autor original, admin u owner pueden editar esta investigación.',
        });
      }

      const parsed = UpdateResearchEntryRequestSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: 'Payload inválido', details: parsed.error.flatten() });
      }

      const patch: Parameters<DataStore['updateResearchEntry']>[2] = {};
      if (parsed.data.kind !== undefined) patch.kind = parsed.data.kind;
      if (parsed.data.title !== undefined) patch.title = parsed.data.title;
      if (parsed.data.contentMarkdown !== undefined)
        patch.contentMarkdown = parsed.data.contentMarkdown;
      if (parsed.data.linkedChangesetId !== undefined)
        patch.linkedChangesetId = parsed.data.linkedChangesetId;
      if (parsed.data.linkedDecisionCode !== undefined)
        patch.linkedDecisionCode = parsed.data.linkedDecisionCode;
      if (parsed.data.tags !== undefined) patch.tags = parsed.data.tags;

      const updated = await store.updateResearchEntry(
        workspaceId,
        entryId,
        patch,
      );

      await refreshIndex(workspaceId);
      return reply.send({ entry: updated });
    },
  );

  app.delete(
    '/api/workspaces/:workspaceId/research/:entryId',
    async (request, reply) => {
      const auth = await authenticateRequest(
        request,
        reply,
        store,
        config.jwtSecret,
      );
      if (!auth) return;
      const { workspaceId, entryId } = request.params as {
        workspaceId: string;
        entryId: string;
      };
      const role = await requireWorkspaceRole(reply, store, workspaceId, auth.userId, [
        'owner',
        'admin',
        'member',
      ]);
      if (!role) return;

      const existing = await store.getResearchEntryById(workspaceId, entryId);
      if (!existing) {
        return reply.code(404).send({ error: 'Investigación no encontrada' });
      }

      if (
        role !== 'owner' &&
        role !== 'admin' &&
        existing.authorUserId !== auth.userId
      ) {
        return reply.code(403).send({
          error:
            'Solo el autor original, admin u owner pueden eliminar esta investigación.',
        });
      }

      await store.deleteResearchEntry(workspaceId, entryId);
      await refreshIndex(workspaceId);
      return reply.send({ ok: true });
    },
  );
}
