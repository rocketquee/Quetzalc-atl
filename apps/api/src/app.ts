import cors from '@fastify/cors';
import Fastify from 'fastify';
import { MultiAIRouter } from '@quetzalcoatl/ai-gateway';
import {
  EnvelopeCipher,
  LocalMasterKeyKmsProvider,
} from '@quetzalcoatl/crypto';
import { createJobQueue } from '@quetzalcoatl/db';
import { loadConfig, type AppConfig } from './config.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerChatRoutes } from './routes/chat.js';
import { registerContextRoutes } from './routes/context.js';
import { registerHealthRoutes } from './routes/health.js';
import { registerInvitationRoutes } from './routes/invitations.js';
import { registerKanbanRoutes } from './routes/kanban.js';
import { registerKeyRoutes } from './routes/keys.js';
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
    (config.databaseUrl
      ? new PostgresDataStore(config.databaseUrl)
      : new InMemoryDataStore());

  let pgBossReady = false;
  if (options.enablePgBoss !== false && config.databaseUrl) {
    try {
      await createJobQueue(config.databaseUrl);
      pgBossReady = true;
    } catch (err) {
      console.warn('pg-boss no pudo iniciar todavía:', err);
    }
  }

  const cipher = new EnvelopeCipher(
    new LocalMasterKeyKmsProvider(config.kmsMasterKeyHex),
  );
  const router = options.router ?? new MultiAIRouter();

  const app = Fastify({ logger: false });
  await app.register(cors, {
    origin: true,
    credentials: true,
  });

  await registerHealthRoutes(app, { store, pgBossReady });
  await registerAuthRoutes(app, { store, config });
  await registerInvitationRoutes(app, { store, config });
  await registerKeyRoutes(app, { store, config, cipher, router });
  await registerContextRoutes(app, { store, config, router });
  await registerChatRoutes(app, { store, config, cipher, router });
  await registerKanbanRoutes(app, { store, config });
  await registerSecurityRoutes(app, { store, config });

  return { app, config, store, cipher, router };
}
