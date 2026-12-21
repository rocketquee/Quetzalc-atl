import type { FastifyInstance } from 'fastify';
import type { DataStore } from '../store/types.js';

export async function registerHealthRoutes(
  app: FastifyInstance,
  deps: { store: DataStore; pgBossReady: boolean },
) {
  app.get('/health', async () => ({
    status: 'ok',
    service: 'quetzalcoatl-api',
    storeMode: deps.store.mode,
    queueEngine: deps.pgBossReady ? 'pg-boss' : 'disabled-memory-mode',
    timestamp: new Date().toISOString(),
  }));
}
