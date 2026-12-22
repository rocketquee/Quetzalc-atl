import type { FastifyReply, FastifyRequest } from 'fastify';
import type { AuthProvider, WorkspaceRole } from '@quetzalcoatl/contracts';
import type { DataStore } from '../store/types.js';
import { verifyAccessToken } from './jwt.js';

export interface AuthenticatedContext {
  userId: string;
  sessionId: string;
  email: string;
  provider: AuthProvider;
}

export async function authenticateRequest(
  request: FastifyRequest,
  reply: FastifyReply,
  store: DataStore,
  jwtSecret: string,
): Promise<AuthenticatedContext | null> {
  const authHeader = request.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    await reply.code(401).send({ error: 'Token de sesión requerido' });
    return null;
  }
  const token = authHeader.slice(7).trim();
  const payload = verifyAccessToken(token, jwtSecret);
  if (!payload) {
    await reply.code(401).send({ error: 'Sesión inválida o expirada' });
    return null;
  }
  const activeSession = await store.isSessionActive(payload.sid);
  if (!activeSession) {
    await reply
      .code(401)
      .send({ error: 'Sesión revocada. Inicia sesión nuevamente.' });
    return null;
  }
  return {
    userId: payload.sub,
    sessionId: payload.sid,
    email: payload.email,
    provider: payload.provider,
  };
}

export async function requireWorkspaceRole(
  reply: FastifyReply,
  store: DataStore,
  workspaceId: string,
  userId: string,
  allowedRoles: readonly WorkspaceRole[],
): Promise<WorkspaceRole | null> {
  const membership = await store.getActiveMembership(workspaceId, userId);
  if (!membership) {
    await reply
      .code(403)
      .send({ error: 'No tienes acceso activo a este workspace' });
    return null;
  }
  if (!allowedRoles.includes(membership.role)) {
    await reply.code(403).send({
      error: `Permiso insuficiente. Se requiere rol: ${allowedRoles.join(' o ')}.`,
    });
    return null;
  }
  return membership.role;
}
