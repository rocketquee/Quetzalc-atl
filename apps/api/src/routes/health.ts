import type { FastifyInstance } from 'fastify';
import type { AppConfig } from '../config.js';
import type { DataStore } from '../store/types.js';

export async function registerHealthRoutes(
  app: FastifyInstance,
  deps: { store: DataStore; config: AppConfig; pgBossReady: boolean },
) {
  const { store, config, pgBossReady } = deps;

  app.get('/health', async () => ({
    status: 'ok',
    service: 'quetzalcoatl-api',
    storeMode: store.mode,
    queueEngine: pgBossReady ? 'pg-boss' : 'disabled-memory-mode',
    allowDevAuth: config.allowDevAuth,
    oauthProviders: {
      google: Boolean(config.googleClientId && config.googleClientSecret),
      github: Boolean(config.githubClientId && config.githubClientSecret),
      magic_link: true,
    },
    timestamp: new Date().toISOString(),
  }));
}
