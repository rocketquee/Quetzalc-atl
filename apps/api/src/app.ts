import cors from '@fastify/cors';
import Fastify from 'fastify';
import { MultiAIRouter } from '@quetzalcoatl/ai-gateway';
import {
  EnvelopeCipher,
  LocalMasterKeyKmsProvider,
} from '@quetzalcoatl/crypto';
import { createJobQueue, type JobQueueHandle } from '@quetzalcoatl/db';
import { loadConfig, type AppConfig } from './config.js';
import { runChangeSetAudit } from './modules/audit/pipeline.js';
import {
  GoogleCalendarClient,
  type GoogleCalendarGateway,
} from './modules/calendar/google-calendar.js';
import { runCalendarSync } from './modules/calendar/google-calendar.js';
import { runContextReindex } from './modules/context/indexer.js';
import {
  GitHubAppClient,
  type GitHubGateway,
} from './modules/github/client.js';
import { registerAiRoutes } from './routes/ai.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerCalendarRoutes } from './routes/calendar.js';
import { registerChangeSetRoutes } from './routes/changesets.js';
import { registerChatRoutes } from './routes/chat.js';
import { registerContextRoutes } from './routes/context.js';
import { registerDocumentRoutes } from './routes/documents.js';
import { registerExecutionRoutes } from './routes/executions.js';
import { registerGovernanceRoutes } from './routes/governance.js';
import { registerHealthRoutes } from './routes/health.js';
import { registerInfraRoutes } from './routes/infra.js';
import { registerIntegrationRoutes } from './routes/integrations.js';
import { registerInvitationRoutes } from './routes/invitations.js';
import { registerKanbanRoutes } from './routes/kanban.js';
import { registerKeyRoutes } from './routes/keys.js';
import { registerMetricsRoutes } from './routes/metrics.js';
import { registerPromptRoutes } from './routes/prompts.js';
import { registerResearchRoutes } from './routes/research.js';
import { registerSecurityRoutes } from './routes/security.js';
import { registerWebhookRoutes } from './routes/webhooks.js';
import { InMemoryDataStore } from './store/memory-store.js';
import {
  getPgErrorCode,
  PostgresDataStore,
  StorePendingMigrationError,
} from './store/postgres-store.js';
import type { DataStore } from './store/types.js';

function sanitizeErrorForLog(message: string): string {
  return message
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]')
    .replace(
      /\b(?:nvapi-|sk-or-v1-|sk-ant-|sk-|AIza|gsk_|xai-|pplx-|ghp_|github_pat_)[A-Za-z0-9_-]{6,}/g,
      '[REDACTED]',
    )
    .slice(0, 400);
}

export const TAURI_DESKTOP_ORIGINS = [
  'http://tauri.localhost',
  'https://tauri.localhost',
  'tauri://localhost',
  'app://localhost',
] as const;

export interface BuildAppOptions {
  config?: AppConfig;
  store?: DataStore;
  router?: MultiAIRouter;
  github?: GitHubGateway;
  calendarGateway?: GoogleCalendarGateway;
  aiFetch?: typeof fetch;
  enablePgBoss?: boolean;
}

export async function buildApp(options: BuildAppOptions = {}) {
  const config = options.config ?? loadConfig();
  const store: DataStore =
    options.store ??
    (!config.useInMemoryStore && config.databaseUrl
      ? new PostgresDataStore(config.databaseUrl)
      : new InMemoryDataStore());

  const cipher = new EnvelopeCipher(
    new LocalMasterKeyKmsProvider(config.kmsMasterKeyHex),
  );
  const router = options.router ?? new MultiAIRouter();
  const github: GitHubGateway =
    options.github ??
    new GitHubAppClient({
      appId: config.githubAppId,
      privateKey: config.githubPrivateKey,
    });
  const calendarGateway: GoogleCalendarGateway =
    options.calendarGateway ?? new GoogleCalendarClient();

  let jobQueue: JobQueueHandle | null = null;
  if (
    options.enablePgBoss !== false &&
    config.databaseUrl &&
    !config.useInMemoryStore
  ) {
    try {
      jobQueue = await createJobQueue(config.databaseUrl, {
        onAuditChangeset: async (payload) => {
          await runChangeSetAudit({
            store,
            github,
            router,
            cipher,
            changesetId: payload.changesetId,
          });
        },
        onReindexContext: async (payload) => {
          await runContextReindex({
            store,
            workspaceId: payload.workspaceId,
            commitSha: payload.commitSha,
          });
        },
        onCalendarSync: async (payload) => {
          await runCalendarSync({
            store,
            cipher,
            calendarGateway,
            workspaceId: payload.workspaceId,
            taskId: payload.taskId,
          });
        },
      });
    } catch (err) {
      console.warn('pg-boss no pudo iniciar todavía:', err);
    }
  }

  const app = Fastify({ logger: false, trustProxy: config.trustProxy });
  const allowedOriginSet = new Set<string>([
    ...TAURI_DESKTOP_ORIGINS,
    ...config.corsAllowedOrigins,
  ]);
  const allowAnyOrigin =
    config.corsAllowedOrigins.includes('*') ||
    (config.nodeEnv !== 'production' && config.corsAllowedOrigins.length === 0);

  await app.register(cors, {
    origin(origin, cb) {
      if (!origin) {
        cb(null, true);
        return;
      }
      if (allowAnyOrigin || allowedOriginSet.has(origin)) {
        cb(null, true);
        return;
      }
      cb(null, false);
    },
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Authorization',
      'Content-Type',
      'x-local-provider-key',
      'x-local-providers',
      'x-workspace-id',
      'x-requested-with',
    ],
    exposedHeaders: ['Content-Disposition', 'X-Document-Format'],
  });

  app.setErrorHandler((error, request, reply) => {
    const errObj = error as {
      name?: string;
      message?: string;
      statusCode?: number;
      code?: string;
      validation?: unknown;
    };
    const pgCode = getPgErrorCode(error);
    const safeMsg = sanitizeErrorForLog(errObj.message ?? 'Unknown error');

    if (
      error instanceof StorePendingMigrationError ||
      errObj.name === 'StorePendingMigrationError' ||
      pgCode === '42P01'
    ) {
      console.error(
        `[api-error] ${request.method} ${request.url} code=${pgCode ?? 'MIGRATION_PENDING'} msg=${safeMsg}`,
      );
      return reply.code(503).send({
        error:
          error instanceof StorePendingMigrationError
            ? error.message
            : 'Falta aplicar una migración pendiente en PostgreSQL (pnpm db:migrate).',
        code: 'MIGRATION_PENDING',
      });
    }

    if (
      pgCode === '22P02' ||
      pgCode === '23514' ||
      pgCode === '23502' ||
      pgCode === '23503'
    ) {
      console.error(
        `[api-error] ${request.method} ${request.url} pgCode=${pgCode} msg=${safeMsg}`,
      );
      return reply.code(400).send({
        error:
          pgCode === '22P02'
            ? 'Identificador o formato de datos inválido en la solicitud.'
            : pgCode === '23514'
              ? 'El valor enviado no cumple con las restricciones permitidas en base de datos.'
              : pgCode === '23502'
                ? 'Falta un campo obligatorio para guardar el registro.'
                : 'La referencia solicitada (workspace o usuario) no existe.',
        code: `DB_${pgCode}`,
      });
    }

    if (pgCode === '23505') {
      console.error(
        `[api-error] ${request.method} ${request.url} pgCode=${pgCode} msg=${safeMsg}`,
      );
      return reply.code(409).send({
        error: 'Ya existe un registro duplicado con esos datos.',
        code: 'DB_23505',
      });
    }

    if (errObj.name === 'ZodError' || Boolean(errObj.validation)) {
      return reply.code(400).send({
        error: 'Payload inválido en la solicitud.',
        code: 'VALIDATION_ERROR',
      });
    }

    if (
      typeof errObj.statusCode === 'number' &&
      errObj.statusCode >= 400 &&
      errObj.statusCode < 500
    ) {
      return reply.code(errObj.statusCode).send({
        error: safeMsg || 'Solicitud inválida.',
        code: errObj.code ?? 'BAD_REQUEST',
      });
    }

    console.error(
      `[api-error] ${request.method} ${request.url} code=${pgCode ?? errObj.code ?? 'UNKNOWN'} msg=${safeMsg}`,
    );
    return reply.code(500).send({
      error: 'Error interno del servidor al procesar la solicitud.',
      code: 'INTERNAL_ERROR',
    });
  });

  app.addHook('onClose', async () => {
    await jobQueue?.stop();
    await store.close?.();
  });

  await registerHealthRoutes(app, {
    store,
    config,
    pgBossReady: Boolean(jobQueue),
  });
  await registerAuthRoutes(app, { store, config });
  await registerInvitationRoutes(app, { store, config });
  await registerKeyRoutes(app, { store, config, cipher, router });
  await registerInfraRoutes(app, {
    store,
    config,
    cipher,
    pgBossReady: Boolean(jobQueue),
    infraFetch: options.aiFetch,
  });
  await registerAiRoutes(app, {
    store,
    config,
    cipher,
    router,
    aiFetch: options.aiFetch,
  });
  await registerContextRoutes(app, { store, config, router, jobQueue });
  await registerChatRoutes(app, {
    store,
    config,
    cipher,
    router,
    aiFetch: options.aiFetch,
  });
  await registerKanbanRoutes(app, { store, config });
  await registerSecurityRoutes(app, { store, config });
  await registerMetricsRoutes(app, { store, config });
  await registerExecutionRoutes(app, { store, config });
  await registerDocumentRoutes(app, { store, config });
  await registerIntegrationRoutes(app, {
    store,
    config,
    cipher,
    integrationFetch: options.aiFetch,
  });
  await registerGovernanceRoutes(app, { store, config });
  await registerPromptRoutes(app, { store, config, cipher, router });
  await registerChangeSetRoutes(app, {
    store,
    config,
    github,
    router,
    cipher,
    jobQueue,
  });
  await registerWebhookRoutes(app, {
    store,
    config,
    github,
    router,
    cipher,
    jobQueue,
  });
  await registerResearchRoutes(app, { store, config, jobQueue });
  await registerCalendarRoutes(app, {
    store,
    config,
    cipher,
    calendarGateway,
    jobQueue,
  });

  return { app, config, store, cipher, router, github, calendarGateway, jobQueue };
}
