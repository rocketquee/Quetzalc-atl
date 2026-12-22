import { readdir, readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = dirname(fileURLToPath(import.meta.url));

async function migrate() {
  const connectionString =
    process.env.DATABASE_URL ??
    'postgresql://quetzalcoatl:quetzalcoatl_dev_password@localhost:5432/quetzalcoatl';
  const drizzleDir = resolve(__dirname, '../drizzle');

  const entries = await readdir(drizzleDir);
  const sqlFiles = entries
    .filter((file) => file.endsWith('.sql'))
    .sort((a, b) => a.localeCompare(b));

  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        filename text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      );
    `);

    const appliedResult = await client.query<{ filename: string }>(
      'SELECT filename FROM schema_migrations',
    );
    const applied = new Set(appliedResult.rows.map((row) => row.filename));

    let newlyApplied = 0;
    for (const filename of sqlFiles) {
      if (applied.has(filename)) {
        continue;
      }

      const sqlPath = resolve(drizzleDir, filename);
      const sql = await readFile(sqlPath, 'utf8');

      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query(
          'INSERT INTO schema_migrations (filename) VALUES ($1)',
          [filename],
        );
        await client.query('COMMIT');
        newlyApplied += 1;
        console.log(`Migracion ${filename} aplicada correctamente.`);
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      }
    }

    if (newlyApplied === 0) {
      console.log('Base de datos al dia. No hay migraciones pendientes.');
    }
  } finally {
    await client.end();
  }
}

migrate().catch((err) => {
  console.error('Error aplicando migraciones:', err);
  process.exit(1);
});
