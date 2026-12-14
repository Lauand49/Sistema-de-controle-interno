/**
 * Remove a demonstração de `scitec_test` (`npm run demo:fixtures:clean`). Apaga só registros `[DEMO]` (pessoas com
 * e-mail `demo.<nome>@scitecjr.com`), na ordem das FKs, e confirma que todas as contagens ficaram em zero.
 */
import { demoDatabaseName, openDemoDb } from './env';
import { cleanDemo, demoCounts, printCounts } from './lib';

async function main() {
  const { url, db } = await openDemoDb('limpeza');
  console.log(`Banco de demonstração: ${demoDatabaseName(url)}`);
  try {
    await cleanDemo(db, url);
    const counts = await demoCounts(db);
    printCounts('Depois da limpeza:', counts);
    const left = Object.entries(counts).filter(([, n]) => n !== 0);
    if (left.length) throw new Error(`A limpeza deixou registros: ${left.map(([k, n]) => `${k}=${n}`).join(', ')}`);
    console.log('\nOK: nenhum registro da demonstração restou.');
  } finally {
    await db.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
