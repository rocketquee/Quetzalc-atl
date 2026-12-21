import type { FastifyInstance } from 'fastify';
import {
  CreateKanbanTaskRequestSchema,
  UpdateKanbanTaskRequestSchema,
} from '@quetzalcoatl/contracts';
import type { AppConfig } from '../config.js';
import { authenticateRequest, requireWorkspaceRole } from '../auth/rbac.js';
import type { DataStore } from '../store/types.js';

export async function registerKanbanRoutes(
  app: FastifyInstance,
  deps: { store: DataStore; config: AppConfig },
) {
  const { store, config } = deps;

  app.get('/api/workspaces/:workspaceId/tasks', async (request, reply) => {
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

    const tasks = await store.listKanbanTasks(workspaceId);
    return reply.send({ tasks });
  });

  app.post('/api/workspaces/:workspaceId/tasks', async (request, reply) => {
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

    const parsed = CreateKanbanTaskRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: 'Payload inválido', details: parsed.error.flatten() });
    }

    const task = await store.createKanbanTask({
      workspaceId,
      title: parsed.data.title,
      description: parsed.data.description,
      column: parsed.data.column,
      priority: parsed.data.priority,
      assigneeUserId: parsed.data.assigneeUserId ?? null,
      labels: parsed.data.labels,
      dueDate: parsed.data.dueDate ?? null,
      changesetId: parsed.data.changesetId ?? null,
      researchEntryId: parsed.data.researchEntryId ?? null,
      createdByUserId: auth.userId,
    });
    return reply.code(201).send({ task });
  });

  app.patch(
    '/api/workspaces/:workspaceId/tasks/:taskId',
    async (request, reply) => {
      const auth = await authenticateRequest(
        request,
        reply,
        store,
        config.jwtSecret,
      );
      if (!auth) return;
      const { workspaceId, taskId } = request.params as {
        workspaceId: string;
        taskId: string;
      };
      const role = await requireWorkspaceRole(reply, store, workspaceId, auth.userId, [
        'owner',
        'admin',
        'member',
      ]);
      if (!role) return;

      const parsed = UpdateKanbanTaskRequestSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: 'Payload inválido', details: parsed.error.flatten() });
      }

      const task = await store.updateKanbanTask(workspaceId, taskId, parsed.data);
      if (!task) {
        return reply.code(404).send({ error: 'Tarea no encontrada' });
      }
      return reply.send({ task });
    },
  );

  app.delete(
    '/api/workspaces/:workspaceId/tasks/:taskId',
    async (request, reply) => {
      const auth = await authenticateRequest(
        request,
        reply,
        store,
        config.jwtSecret,
      );
      if (!auth) return;
      const { workspaceId, taskId } = request.params as {
        workspaceId: string;
        taskId: string;
      };
      const role = await requireWorkspaceRole(reply, store, workspaceId, auth.userId, [
        'owner',
        'admin',
        'member',
      ]);
      if (!role) return;

      const ok = await store.deleteKanbanTask(workspaceId, taskId);
      if (!ok) {
        return reply.code(404).send({ error: 'Tarea no encontrada' });
      }
      return reply.send({ ok: true });
    },
  );
}
