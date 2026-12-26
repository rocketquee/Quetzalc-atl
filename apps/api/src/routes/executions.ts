import type { FastifyInstance } from 'fastify';
import {
  CreateSyncedExecutionRequestSchema,
  type ListExecutionsResponse,
} from '@quetzalcoatl/contracts';
import type { AppConfig } from '../config.js';
import { authenticateRequest, requireWorkspaceRole } from '../auth/rbac.js';
import type { DataStore } from '../store/types.js';
import { sanitizeExecutionText } from '../utils/redact.js';

export async function registerExecutionRoutes(
  app: FastifyInstance,
  deps: { store: DataStore; config: AppConfig },
) {
  const { store, config } = deps;

  app.get('/api/executions', async (request, reply) => {
    const auth = await authenticateRequest(
      request,
      reply,
      store,
      config.jwtSecret,
    );
    if (!auth) return;

    const query = (request.query ?? {}) as {
      workspaceId?: string;
      limit?: string;
    };
    let workspaceId = query.workspaceId?.trim();
    if (!workspaceId) {
      const memberships = await store.listUserMemberships(auth.userId);
      workspaceId = memberships[0]?.workspaceId;
    }
    if (!workspaceId) {
      return reply
        .status(400)
        .send({ error: 'No tienes un workspace activo para listar ejecuciones.' });
    }

    const role = await requireWorkspaceRole(reply, store, workspaceId, auth.userId, [
      'owner',
      'admin',
      'member',
    ]);
    if (!role) return;

    const parsedLimit = Number.parseInt(query.limit ?? '40', 10);
    const limit = Number.isFinite(parsedLimit)
      ? Math.min(100, Math.max(1, parsedLimit))
      : 40;

    const executions = await store.listExecutionRuns(workspaceId, limit);
    const payload: ListExecutionsResponse = { workspaceId, executions };
    return reply.send(payload);
  });

  app.post('/api/executions', async (request, reply) => {
    const auth = await authenticateRequest(
      request,
      reply,
      store,
      config.jwtSecret,
    );
    if (!auth) return;

    const parsed = CreateSyncedExecutionRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: 'Payload de ejecución inválido.',
        details: parsed.error.flatten(),
      });
    }

    const body = parsed.data;
    let workspaceId = body.workspaceId?.trim();
    if (!workspaceId) {
      const memberships = await store.listUserMemberships(auth.userId);
      workspaceId = memberships[0]?.workspaceId;
    }
    if (!workspaceId) {
      return reply
        .status(400)
        .send({ error: 'No tienes un workspace activo para sincronizar ejecuciones.' });
    }

    const role = await requireWorkspaceRole(reply, store, workspaceId, auth.userId, [
      'owner',
      'admin',
      'member',
    ]);
    if (!role) return;

    const execution = await store.upsertExecutionRun({
      workspaceId,
      userId: auth.userId,
      clientRunId: body.clientRunId,
      kind: body.kind,
      title: sanitizeExecutionText(body.title, 160),
      commandOrTarget: sanitizeExecutionText(body.commandOrTarget, 500),
      status: body.status,
      durationMs: body.durationMs,
      exitCode: body.exitCode ?? null,
      outputSummary: sanitizeExecutionText(body.outputSummary, 600),
      startedAt: body.startedAt ?? new Date().toISOString(),
    });

    return reply.status(201).send({ execution });
  });
}
