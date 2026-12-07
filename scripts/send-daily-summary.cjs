require('reflect-metadata');
const { DatabaseService } = require('../dist/database/database.service');
const { FinanceService } = require('../dist/finance/finance.service');
const { DailySummaryService } = require('../dist/finance/daily-summary.service');
const { BrevoService } = require('../dist/auth/brevo.service');

async function main() {
  const brevo = new BrevoService();
  if (process.argv.includes('--check')) {
    if (process.env.DAILY_SUMMARY_ENABLED !== 'true') throw new Error('Ative DAILY_SUMMARY_ENABLED=true em .env.');
    if (!process.env.DATABASE_URL) throw new Error('Configure DATABASE_URL.');
    brevo.assertSummaryConfiguration();
    console.log('Configuração do resumo diário preenchida.');
    return;
  }
  const db = new DatabaseService();
  try {
    const summary = new DailySummaryService(db, new FinanceService(db), brevo);
    const result = await summary.send();
    console.log(JSON.stringify(result));
    if (!['sent', 'already_sent'].includes(result.status)) process.exitCode = 1;
  } finally {
    await db.onModuleDestroy();
  }
}
main().catch((error) => {
  // Nunca imprimir respostas do provedor, credenciais ou detalhes financeiros nos logs.
  console.error(error?.getStatus ? error.message : 'Resumo diário não concluído. Confira a conexão e o registro de envios.');
  process.exitCode = 1;
});
