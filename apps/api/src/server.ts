import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildApp } from './app.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const envCandidates = [
  resolve(__dirname, '../.env'),
  resolve(process.cwd(), '.env'),
];

if (process.env.SKIP_DOTENV !== 'true') {
  for (const envPath of envCandidates) {
    if (existsSync(envPath) && typeof process.loadEnvFile === 'function') {
      process.loadEnvFile(envPath);
      break;
    }
  }
}

async function start() {
  const { app, config, store } = await buildApp();
  await app.listen({ port: config.port, host: config.host });
  console.log(
    `Quetzalcoatl API lista en http://${config.host}:${config.port} (store: ${store.mode}, devAuth: ${config.allowDevAuth})`,
  );
}

start().catch((err) => {
  console.error('Error iniciando API:', err);
  process.exit(1);
});
