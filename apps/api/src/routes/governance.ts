import type { FastifyInstance } from 'fastify';
import { CreateDecisionRequestSchema } from '@quetzalcoatl/contracts';
import type { AppConfig } from '../config.js';
import { authenticateRequest, requireWorkspaceRole } from '../auth/rbac.js';
import type { DataStore } from '../store/types.js';

export async function registerGovernanceRoutes(
  app: FastifyInstance,
  deps: { store: DataStore; config: AppConfig },
) {
  const { store, config } = deps;

  app.get('/api/workspaces/:workspaceId/governance', async (request, reply) => {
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

    const [warnings, decisions] = await Promise.all([
      store.listWarnings(workspaceId),
      store.listDecisions(workspaceId),
    ]);
    return reply.send({ warnings, decisions });
  });

  app.post(
    '/api/workspaces/:workspaceId/governance/warnings/:warningId/review',
    async (request, reply) => {
      const auth = await authenticateRequest(
        request,
        reply,
        store,
        config.jwtSecret,
      );
      if (!auth) return;
      const { workspaceId, warningId } = request.params as {
        workspaceId: string;
        warningId: string;
      };
      const role = await requireWorkspaceRole(reply, store, workspaceId, auth.userId, [
        'owner',
        'admin',
        'member',
      ]);
      if (!role) return;

      const existing = await store.getWarningById(workspaceId, warningId);
      if (!existing) {
        return reply.code(404).send({ error: 'Advertencia no encontrada' });
      }

      if (
        existing.severity === 'critical' &&
        role !== 'owner' &&
        role !== 'admin'
      ) {
        return reply.code(403).send({
          error:
            'Solo owner o admin pueden marcar como revisada una advertencia crítica.',
        });
      }

      const updated = await store.reviewWarning(
        workspaceId,
        warningId,
        auth.userId,
      );
      return reply.send({ warning: updated });
    },
  );

  app.post(
    '/api/workspaces/:workspaceId/governance/decisions',
    async (request, reply) => {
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

      const parsed = CreateDecisionRequestSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: 'Payload inválido', details: parsed.error.flatten() });
      }

      const decision = await store.createDecision({
        workspaceId,
        title: parsed.data.title,
        summary: parsed.data.summary,
        impact: parsed.data.impact,
        status:
          parsed.data.status === 'approved' &&
          role !== 'owner' &&
          role !== 'admin'
            ? 'proposed'
            : parsed.data.status,
        affectedFiles: parsed.data.affectedFiles,
        changesetId: parsed.data.changesetId ?? null,
        prUrl: parsed.data.prUrl ?? null,
        authorUserId: auth.userId,
      });

      return reply.code(201).send({ decision });
    },
  );
}
