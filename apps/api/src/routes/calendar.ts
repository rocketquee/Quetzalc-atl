import { createHash, randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import {
  GOOGLE_CALENDAR_MIN_SCOPE,
  UpdateCalendarSkillRequestSchema,
  type CalendarSkillStatus,
} from '@quetzalcoatl/contracts';
import type { EnvelopeCipher } from '@quetzalcoatl/crypto';
import type { JobQueueHandle } from '@quetzalcoatl/db';
import { authenticateRequest, requireWorkspaceRole } from '../auth/rbac.js';
import type { AppConfig } from '../config.js';
import {
  buildGoogleCalendarOAuthUrl,
  runCalendarSync,
  type GoogleCalendarGateway,
} from '../modules/calendar/google-calendar.js';
import type { DataStore } from '../store/types.js';

function toStatusDto(
  integration: Awaited<ReturnType<DataStore['getCalendarIntegration']>>,
  oauthConfigured: boolean,
): CalendarSkillStatus {
  return {
    enabled: integration?.enabled ?? false,
    scope: GOOGLE_CALENDAR_MIN_SCOPE,
    calendarId: integration?.calendarId ?? 'primary',
    connected: Boolean(integration?.encryptedToken),
    oauthConfigured,
    lastSyncedAt: integration?.lastSyncedAt ?? null,
    lastSyncStatus: integration?.lastSyncStatus ?? 'idle',
    lastSyncError: integration?.lastSyncError ?? null,
  };
}

export async function registerCalendarRoutes(
  app: FastifyInstance,
  deps: {
    store: DataStore;
    config: AppConfig;
    cipher: EnvelopeCipher;
    calendarGateway: GoogleCalendarGateway;
    jobQueue?: JobQueueHandle | null;
  },
) {
  const { store, config, cipher, calendarGateway, jobQueue } = deps;

  app.get(
    '/api/workspaces/:workspaceId/calendar/skill',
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

      const integration = await store.getCalendarIntegration(
        workspaceId,
        auth.userId,
      );
      return reply.send({
        skill: toStatusDto(integration, Boolean(config.googleClientId)),
      });
    },
  );

  app.post(
    '/api/workspaces/:workspaceId/calendar/skill/oauth/start',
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

      if (!config.googleClientId) {
        return reply.code(501).send({
          error:
            'GOOGLE_CLIENT_ID no está configurado. Puedes probar en modo local usando token sim:.',
          scope: GOOGLE_CALENDAR_MIN_SCOPE,
        });
      }

      const body = (request.body ?? {}) as { redirectUri?: string };
      const redirectUri =
        body.redirectUri || 'http://127.0.0.1:41234/calendar/callback';
      const state = randomBytes(24).toString('base64url');
      const verifier = randomBytes(32).toString('base64url');
      const codeChallenge = createHash('sha256')
        .update(verifier)
        .digest('base64url');

      await store.savePkceState({
        state,
        provider: 'google',
        codeChallenge,
        redirectUri,
        createdAt: Date.now(),
      });

      const authorizationUrl = buildGoogleCalendarOAuthUrl({
        clientId: config.googleClientId,
        redirectUri,
        state,
        codeChallenge,
      });

      return reply.send({
        authorizationUrl,
        state,
        scope: GOOGLE_CALENDAR_MIN_SCOPE,
      });
    },
  );

  app.put(
    '/api/workspaces/:workspaceId/calendar/skill',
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

      const parsed = UpdateCalendarSkillRequestSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: 'Payload inválido', details: parsed.error.flatten() });
      }

      const existing = await store.getCalendarIntegration(
        workspaceId,
        auth.userId,
      );
      const encryptedToken = parsed.data.accessToken
        ? await cipher.encryptSecret(parsed.data.accessToken)
        : undefined;

      const updated = await store.upsertCalendarIntegration({
        workspaceId,
        userId: auth.userId,
        enabled: parsed.data.enabled,
        calendarId: parsed.data.calendarId ?? existing?.calendarId ?? 'primary',
        encryptedToken,
      });

      return reply.send({
        skill: toStatusDto(updated, Boolean(config.googleClientId)),
      });
    },
  );

  app.post(
    '/api/workspaces/:workspaceId/calendar/sync',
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

      const integration = await store.getCalendarIntegration(
        workspaceId,
        auth.userId,
      );
      if (!integration || !integration.enabled) {
        return reply.code(409).send({
          error:
            'El skill opcional de Google Calendar está desactivado. Actívalo primero en Calendario & Notas.',
          skippedReason: 'skill_disabled',
        });
      }

      const body = (request.body ?? {}) as { taskId?: string };

      if (jobQueue) {
        const jobId = await jobQueue.enqueueCalendarSync({
          workspaceId,
          taskId: body.taskId,
        });
        return reply.send({ queued: true, jobId });
      }

      const result = await runCalendarSync({
        store,
        cipher,
        calendarGateway,
        workspaceId,
        userId: auth.userId,
        taskId: body.taskId,
      });
      return reply.send({ queued: false, ...result });
    },
  );
}
