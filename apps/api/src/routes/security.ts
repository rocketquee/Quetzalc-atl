import type { FastifyInstance } from 'fastify';
import { PreflightSecurityRequestSchema } from '@quetzalcoatl/contracts';
import { runPreflightSecurityCheck } from '@quetzalcoatl/crypto';
import type { AppConfig } from '../config.js';
import { authenticateRequest, requireWorkspaceRole } from '../auth/rbac.js';
import type { DataStore } from '../store/types.js';

export async function registerSecurityRoutes(
  app: FastifyInstance,
  deps: { store: DataStore; config: AppConfig },
) {
  const { store, config } = deps;

  app.post(
    '/api/workspaces/:workspaceId/security/preflight',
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

      const parsed = PreflightSecurityRequestSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: 'Payload inválido', details: parsed.error.flatten() });
      }

      const report = runPreflightSecurityCheck(
        parsed.data.filePaths,
        parsed.data.diffContent,
      );
      return reply.send({ report });
    },
  );
}
