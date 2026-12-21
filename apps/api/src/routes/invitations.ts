import type { FastifyInstance } from 'fastify';
import {
  CreateInvitationRequestSchema,
  RedeemInvitationRequestSchema,
} from '@quetzalcoatl/contracts';
import { generateInvitationCode, sha256Hex } from '@quetzalcoatl/crypto';
import type { AppConfig } from '../config.js';
import { authenticateRequest, requireWorkspaceRole } from '../auth/rbac.js';
import type { DataStore, StoredInvitation } from '../store/types.js';

function sanitizeInvitation(inv: StoredInvitation) {
  const { codeHash: _hidden, ...rest } = inv;
  return rest;
}

export async function registerInvitationRoutes(
  app: FastifyInstance,
  deps: { store: DataStore; config: AppConfig },
) {
  const { store, config } = deps;

  app.post(
    '/api/workspaces/:workspaceId/invitations',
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
      ]);
      if (!role) return;

      const parsed = CreateInvitationRequestSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: 'Payload inválido', details: parsed.error.flatten() });
      }

      const code = generateInvitationCode();
      const codeHash = sha256Hex(code);
      const codeHint = `${code.slice(0, 8)}-****`;
      const expiresAt = new Date(
        Date.now() + parsed.data.expiresInHours * 3600 * 1000,
      ).toISOString();

      const inv = await store.createInvitation({
        workspaceId,
        codeHash,
        codeHint,
        role: parsed.data.role,
        maxUses: parsed.data.maxUses,
        expiresAt,
        note: parsed.data.note,
        createdByUserId: auth.userId,
      });

      return reply.code(201).send({
        invitation: sanitizeInvitation(inv),
        code,
      });
    },
  );

  app.get(
    '/api/workspaces/:workspaceId/invitations',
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
      ]);
      if (!role) return;

      const list = await store.listInvitations(workspaceId);
      return reply.send({ invitations: list.map(sanitizeInvitation) });
    },
  );

  app.post(
    '/api/workspaces/:workspaceId/invitations/:invitationId/revoke',
    async (request, reply) => {
      const auth = await authenticateRequest(
        request,
        reply,
        store,
        config.jwtSecret,
      );
      if (!auth) return;
      const { workspaceId, invitationId } = request.params as {
        workspaceId: string;
        invitationId: string;
      };
      const role = await requireWorkspaceRole(reply, store, workspaceId, auth.userId, [
        'owner',
        'admin',
      ]);
      if (!role) return;

      const updated = await store.revokeInvitation(workspaceId, invitationId);
      if (!updated) {
        return reply.code(404).send({ error: 'Invitación no encontrada' });
      }
      return reply.send({ invitation: sanitizeInvitation(updated) });
    },
  );

  app.post('/api/invitations/redeem', async (request, reply) => {
    const auth = await authenticateRequest(
      request,
      reply,
      store,
      config.jwtSecret,
    );
    if (!auth) return;

    const parsed = RedeemInvitationRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: 'Código inválido', details: parsed.error.flatten() });
    }

    const result = await store.redeemInvitation(
      sha256Hex(parsed.data.code),
      auth.userId,
    );
    if (!result.ok) {
      return reply.code(result.status).send({ error: result.error });
    }
    return reply.send({ membership: result.membership });
  });

  app.get('/api/workspaces/:workspaceId/members', async (request, reply) => {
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

    const members = await store.listWorkspaceMembers(workspaceId);
    return reply.send({ members });
  });

  app.post(
    '/api/workspaces/:workspaceId/members/:memberUserId/revoke',
    async (request, reply) => {
      const auth = await authenticateRequest(
        request,
        reply,
        store,
        config.jwtSecret,
      );
      if (!auth) return;
      const { workspaceId, memberUserId } = request.params as {
        workspaceId: string;
        memberUserId: string;
      };
      const role = await requireWorkspaceRole(reply, store, workspaceId, auth.userId, [
        'owner',
        'admin',
      ]);
      if (!role) return;

      const result = await store.revokeMember(workspaceId, memberUserId);
      if (!result.ok) {
        return reply.code(400).send({ error: result.reason });
      }
      return reply.send({ ok: true, revokedUserId: memberUserId });
    },
  );
}
