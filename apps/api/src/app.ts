import cors from '@fastify/cors';
import Fastify from 'fastify';
import { MultiAIRouter } from '@quetzalcoatl/ai-gateway';
import {
  EnvelopeCipher,
  LocalMasterKeyKmsProvider,
} from '@quetzalcoatl/crypto';
import { createJobQueue, type JobQueueHandle } from '@quetzalcoatl/db';
import { loadConfig, type AppConfig } from './config.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerChatRoutes } from './routes/chat.js';
import { registerContextRoutes } from './routes/context.js';
import { registerGovernanceRoutes } from './routes/governance.js';
import { registerHealthRoutes } from './routes/health.js';
import { registerInvitationRoutes } from './routes/invitations.js';
import { registerKanbanRoutes } from './routes/kanban.js';
import { registerKeyRoutes } from './routes/keys.js';
import { registerMetricsRoutes } from './routes/metrics.js';
import { registerPromptRoutes } from './routes/prompts.js';
import { registerSecurityRoutes } from './routes/security.js';
import { InMemoryDataStore } from './store/memory-store.js';
import { PostgresDataStore } from './store/postgres-store.js';
import type { DataStore } from './store/types.js';

export interface BuildAppOptions {
  config?: AppConfig;
  store?: DataStore;
  router?: MultiAIRouter;
  enablePgBoss?: boolean;
}

export async function buildApp(options: BuildAppOptions = {}) {
  const config = options.config ?? loadConfig();
  const store: DataStore =
    options.store ??
    (!config.useInMemoryStore && config.databaseUrl
      ? new PostgresDataStore(config.databaseUrl)
      : new InMemoryDataStore());

  let jobQueue: JobQueueHandle | null = null;
  if (
    options.enablePgBoss !== false &&
    config.databaseUrl &&
    !config.useInMemoryStore
  ) {
    try {
      jobQueue = await createJobQueue(config.databaseUrl);
    } catch (err) {
      console.warn('pg-boss no pudo iniciar todavía:', err);
    }
  }

  const cipher = new EnvelopeCipher(
    new LocalMasterKeyKmsProvider(config.kmsMasterKeyHex),
  );
  const router = options.router ?? new MultiAIRouter();

  const app = Fastify({ logger: false, trustProxy: config.trustProxy });
  await app.register(cors, {
    origin:
      config.corsAllowedOrigins.length > 0
        ? config.corsAllowedOrigins
        : config.nodeEnv === 'production'
          ? false
          : true,
    credentials: true,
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
  await registerContextRoutes(app, { store, config, router, jobQueue });
  await registerChatRoutes(app, { store, config, cipher, router });
  await registerKanbanRoutes(app, { store, config });
  await registerSecurityRoutes(app, { store, config });
  await registerMetricsRoutes(app, { store, config });
  await registerGovernanceRoutes(app, { store, config });
  await registerPromptRoutes(app, { store, config, cipher, router });

  return { app, config, store, cipher, router, jobQueue };
}
