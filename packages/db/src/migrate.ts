import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = dirname(fileURLToPath(import.meta.url));

async function migrate() {
  const connectionString =
    process.env.DATABASE_URL ??
    'postgresql://quetzalcoatl:quetzalcoatl_dev_password@localhost:5432/quetzalcoatl';
  const sqlPath = resolve(__dirname, '../drizzle/0000_initial.sql');
  const sql = await readFile(sqlPath, 'utf8');

  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    await client.query(sql);
    console.log('Migracion 0000_initial.sql aplicada correctamente.');
  } finally {
    await client.end();
  }
}

migrate().catch((err) => {
  console.error('Error aplicando migraciones:', err);
  process.exit(1);
});
