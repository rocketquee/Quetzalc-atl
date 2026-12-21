import { buildApp } from './app.js';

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
