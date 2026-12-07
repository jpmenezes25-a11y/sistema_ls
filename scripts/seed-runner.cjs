const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const adapter = require('./seed-adapter.cjs');
// O schema usa timestamp sem fuso; a carga gera horários civis em UTC
// para que vendas noturnas permaneçam no mesmo dia/mês do total esperado.
process.env.TZ = 'UTC';
async function run() {
  const filename = path.join(__dirname, 'seed-bpo.ts');
  const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const seed = new Module(filename, module);
  seed.filename = filename;
  seed.paths = module.paths;
  seed._compile(code, filename);
  try {
    await adapter.begin();
    const expected = await seed.exports.main();
    await adapter.client.query('COMMIT');
    if (expected) {
      fs.mkdirSync(path.join(__dirname, '../artifacts'), { recursive: true });
      fs.writeFileSync(path.join(__dirname, '../artifacts/seed-expected.json'), JSON.stringify(expected, null, 2));
      console.log('Carga concluída. Referência: artifacts/seed-expected.json');
    }
  } catch (error) {
    await adapter.client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally { await adapter.client.end(); }
}
run().catch(error => { console.error(error.message); process.exitCode = 1; });
