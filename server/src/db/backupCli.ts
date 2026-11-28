import { ensureDatabaseReady } from './connection.js';
import { createDatabaseBackup } from './backup.js';

async function main() {
  const db = await ensureDatabaseReady();
  const result = await createDatabaseBackup(db);
  console.log(`Backup criado com sucesso: ${result.fullPath} (${result.sizeBytes} bytes)`);
  await db.close();
}

main().catch((err) => {
  console.error('Erro ao criar backup:', err);
  process.exit(1);
});
