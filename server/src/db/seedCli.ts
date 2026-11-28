import { ensureDatabaseReady } from './connection.js';
import { seedDevelopmentData } from './seed.js';

async function main() {
  const db = await ensureDatabaseReady();
  const res = await seedDevelopmentData(db);
  console.log(
    res.seeded
      ? 'Seed de desenvolvimento aplicado com sucesso.'
      : 'Administradora garantida (dados de demonstração não reaplicados).',
  );
  await db.close();
}

main().catch((err) => {
  console.error('Erro ao executar seed:', err);
  process.exit(1);
});
