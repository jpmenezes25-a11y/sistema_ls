require('reflect-metadata');
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { dailySummaryEmail, summaryMoney } = require('../dist/finance/daily-summary.email');
const { DailySummaryService } = require('../dist/finance/daily-summary.service');
const { DailySummaryController } = require('../dist/finance/daily-summary.controller');
const { BrevoService, BrevoDeliveryError } = require('../dist/auth/brevo.service');
const { FinanceService } = require('../dist/finance/finance.service');
const { today } = require('../dist/finance/finance.utils');

const originalFetch = global.fetch;
const originalEnv = { ...process.env };
afterEach(() => {
  global.fetch = originalFetch;
  for (const key of ['DAILY_SUMMARY_ENABLED','CRON_SECRET','BREVO_API_KEY','BREVO_SENDER_EMAIL','BREVO_SENDER_NAME']) {
    if (originalEnv[key] === undefined) delete process.env[key];
    else process.env[key] = originalEnv[key];
  }
});
const manager = { name: 'Gestor & Filhos', email: 'gestor@example.com', company_name: 'LS Embalagens' };
const entry = (overrides = {}) => ({ direction: 'OUT', status: 'OPEN', due_date: today(),
  party_name: 'Fornecedor', description: 'Energia', outstanding: '12345', estimated: false, ...overrides });

test('Resumo inclui somente saldo positivo do dia, identifica estimativas e separa os totais', () => {
  const result = dailySummaryEmail(today(), manager, [
    entry({ outstanding: '10001', description: 'Parcial: saldo remanescente' }),
    entry({ outstanding: '999', estimated: true, description: 'Estimativa de compra' }),
    entry({ direction: 'IN', outstanding: '23456', description: 'Venda do dia' }),
    ...['CANCELED','RENEGOTIATED','LOST'].map(status => entry({ status, description: 'EXCLUIR_' + status })),
    entry({ outstanding: '0', description: 'EXCLUIR_QUITADA' }),
    entry({ due_date: '2000-01-01', description: 'EXCLUIR_VENCIDA' }),
    entry({ due_date: '2099-01-01', description: 'EXCLUIR_FUTURA' }),
  ]);
  assert.equal(result.payableCount, 2);
  assert.equal(result.receivableCount, 1);
  assert.match(result.textContent, /Contas a pagar hoje: 2 conta\(s\) — R\$ 110,00/);
  assert.match(result.textContent, /Contas a receber hoje: 1 conta\(s\) — R\$ 234,56/);
  assert.match(result.textContent, /Estimativa de compra: R\$ 9,99 \(estimativa\)/);
  assert.doesNotMatch(result.textContent + result.htmlContent, /EXCLUIR_/);
});

test('HTML escapa dados de cadastro e dias sem contas continuam produzindo um resumo', () => {
  const result = dailySummaryEmail(today(), { ...manager, name: '<img src=x onerror=alert(1)>' }, [
    entry({ party_name: '<script>alert(1)</script>', description: 'A&B "teste"' }),
  ]);
  assert.doesNotMatch(result.htmlContent, /<script>|<img/);
  assert.match(result.htmlContent, /&lt;script&gt;/);
  assert.match(result.htmlContent, /A&amp;B &quot;teste&quot;/);
  const empty = dailySummaryEmail(today(), manager, []);
  assert.equal(empty.payableCount + empty.receivableCount, 0);
  assert.equal(empty.textContent.match(/Nenhuma conta prevista para hoje/g).length, 2);
  assert.equal(summaryMoney(900719925474099199n), 'R$ 9.007.199.254.740.991,99');
});

function serviceFixture({ rows = [entry()], hasManager = true, previousStatus, deliveryError, commitError } = {}) {
  process.env.DAILY_SUMMARY_ENABLED = 'true';
  const calls = [];
  let status = previousStatus;
  let deliveries = 0;
  const db = {
    transaction: async callback => callback({ query: async () => ({ rows: hasManager ? [manager] : [] }) }),
    query: async (sql, params) => {
      calls.push({ sql, params });
      if (sql.includes('INSERT INTO')) {
        if (status && status !== 'failed') return { rowCount: 0, rows: [] };
        status = 'sending';
        return { rowCount: 1, rows: [{ summary_date: today() }] };
      }
      if (sql.includes('SELECT status')) return { rows: [{ status }] };
      if (sql.includes("SET status='sent'")) {
        if (commitError) throw new Error('database unavailable');
        status = 'sent';
      } else if (sql.includes('SET status=$3')) status = params[2];
      return { rowCount: 1, rows: [] };
    },
  };
  const finance = { entries: async (_client, day) => { assert.equal(day, today()); return rows; } };
  const brevo = {
    assertSummaryConfiguration() {},
    async sendDailySummary(to, content, attemptId) {
      deliveries++;
      assert.equal(to.email, manager.email);
      assert.match(content.textContent, /Contas a pagar hoje/);
      assert.match(attemptId, /^[0-9a-f-]{36}$/);
      if (deliveryError) throw deliveryError;
      return '<test-message@example.com>';
    },
  };
  return { service: new DailySummaryService(db, finance, brevo), calls,
    get deliveries() { return deliveries; }, get status() { return status; } };
}

test('Serviço reserva antes de enviar e não repete envios concorrentes ou concluídos', async () => {
  const fixture = serviceFixture();
  const results = await Promise.allSettled([fixture.service.send(), fixture.service.send()]);
  assert.equal(fixture.deliveries, 1);
  assert.equal(fixture.status, 'sent');
  assert.equal(results.filter(r => r.status === 'fulfilled' && r.value.status === 'sent').length, 1);
  assert.equal((await fixture.service.send()).status, 'already_sent');
  assert.equal(fixture.deliveries, 1);
  assert.match(fixture.calls[0].sql, /ON CONFLICT\(summary_date\)/);
});

test('Sem gestor ou com recurso desativado, nenhum e-mail é enviado', async () => {
  const fixture = serviceFixture({ hasManager: false });
  assert.equal((await fixture.service.send()).status, 'no_manager');
  assert.equal(fixture.calls.length, 0);
  process.env.DAILY_SUMMARY_ENABLED = 'false';
  assert.equal((await fixture.service.send()).status, 'disabled');
  assert.equal(fixture.deliveries, 0);
});

test('Rejeição definitiva permite nova tentativa; entrega incerta bloqueia repetição', async () => {
  const rejected = serviceFixture({ deliveryError: new BrevoDeliveryError(true, 'brevo_http_401') });
  await assert.rejects(rejected.service.send(), /Brevo recusou/);
  assert.equal(rejected.status, 'failed');
  await assert.rejects(rejected.service.send(), /Brevo recusou/);
  assert.equal(rejected.deliveries, 2);
  const uncertain = serviceFixture({ deliveryError: new BrevoDeliveryError(false, 'network_or_timeout') });
  await assert.rejects(uncertain.service.send(), /confirmar a entrega/);
  assert.equal(uncertain.status, 'uncertain');
  await assert.rejects(uncertain.service.send(), /entrega incerta/);
  assert.equal(uncertain.deliveries, 1);
});

test('Falha ao gravar a aceitação não permite reenviar um e-mail já enviado', async () => {
  const fixture = serviceFixture({ commitError: true });
  await assert.rejects(fixture.service.send(), /database unavailable/);
  assert.equal(fixture.status, 'sending');
  await assert.rejects(fixture.service.send(), /entrega incerta/);
  assert.equal(fixture.deliveries, 1);
});

test('Rota do cron exige segredo próprio, inclusive quando o acesso local sem senha está ativo', async () => {
  let calls = 0;
  const controller = new DailySummaryController({ send: async () => { calls++; return { status: 'sent' }; } });
  delete process.env.CRON_SECRET;
  assert.throws(() => controller.send('Bearer qualquer'), /não autorizado/);
  process.env.CRON_SECRET = 'cron-secret-with-at-least-32-characters';
  for (const auth of [undefined, '', 'Bearer errado', process.env.CRON_SECRET])
    assert.throws(() => controller.send(auth), /não autorizado/);
  assert.equal(calls, 0);
  assert.equal((await controller.send('Bearer ' + process.env.CRON_SECRET)).status, 'sent');
  assert.equal(calls, 1);
});

function configuredBrevo() {
  process.env.BREVO_API_KEY = 'test-api-key';
  process.env.BREVO_SENDER_EMAIL = 'financeiro@example.com';
  process.env.BREVO_SENDER_NAME = 'LS Embalagens';
  return new BrevoService();
}

test('Brevo recebe HTML, texto, destinatário e chave de idempotência sem exigir template', async () => {
  const brevo = configuredBrevo();
  const idempotencyKey = randomUUID();
  const content = dailySummaryEmail(today(), manager, []);
  global.fetch = async (url, options) => {
    assert.equal(url, 'https://api.brevo.com/v3/smtp/email');
    assert.equal(options.headers['api-key'], 'test-api-key');
    const body = JSON.parse(options.body);
    assert.deepEqual(body.to, [{ email: manager.email, name: manager.name }]);
    assert.equal(body.sender.name, 'LS Embalagens');
    assert.equal(body.headers.idempotencyKey, idempotencyKey);
    assert.equal(body.htmlContent, content.htmlContent);
    assert.equal(body.textContent, content.textContent);
    assert.equal(body.templateId, undefined);
    return Response.json({ messageId: '<accepted@example.com>' }, { status: 201 });
  };
  assert.equal(await brevo.sendDailySummary(manager, content, idempotencyKey), '<accepted@example.com>');
});

test('Brevo distingue rejeições confirmadas de falhas de rede e do servidor', async () => {
  const brevo = configuredBrevo();
  for (const [status, rejected] of [[400,true],[401,true],[403,true],[429,true],[408,false],[500,false],[503,false]]) {
    global.fetch = async () => Response.json({ code: 'test_error' }, { status });
    await assert.rejects(brevo.sendDailySummary(manager, dailySummaryEmail(today(), manager, []), randomUUID()),
      error => error instanceof BrevoDeliveryError && error.definitelyRejected === rejected);
  }
  global.fetch = async () => { throw new Error('network failed'); };
  await assert.rejects(brevo.sendDailySummary(manager, dailySummaryEmail(today(), manager, []), randomUUID()),
    error => error instanceof BrevoDeliveryError && !error.definitelyRejected);
  global.fetch = async () => Response.json({ code: 'duplicate_parameter', message: 'Email for the idempotency key has already been processed' }, { status: 400 });
  assert.equal(await brevo.sendDailySummary(manager, dailySummaryEmail(today(), manager, []), randomUUID()), null);
  global.fetch = async () => Response.json({ code: 'duplicate_parameter', message: 'Another parameter is duplicated' }, { status: 400 });
  await assert.rejects(brevo.sendDailySummary(manager, dailySummaryEmail(today(), manager, []), randomUUID()),
    error => error instanceof BrevoDeliveryError && error.definitelyRejected);
});

test('Configuração incompleta impede o envio antes de chamar o provedor', async () => {
  delete process.env.BREVO_API_KEY;
  delete process.env.BREVO_SENDER_EMAIL;
  global.fetch = async () => { assert.fail('Não deve chamar a API sem configuração'); };
  const brevo = new BrevoService();
  assert.throws(() => brevo.assertSummaryConfiguration(), /BREVO_API_KEY/);
});

test('Data financeira acompanha a virada do dia em Brasília, não a data UTC do servidor', () => {
  const NativeDate = global.Date;
  try {
    global.Date = class extends NativeDate { constructor(...args) { super(...(args.length ? args : ['2026-12-08T02:59:59Z'])); } };
    assert.equal(today(), '2026-12-07');
    global.Date = class extends NativeDate { constructor(...args) { super(...(args.length ? args : ['2026-12-08T03:00:00Z'])); } };
    assert.equal(today(), '2026-12-08');
  } finally { global.Date = NativeDate; }
});

test('Consulta do resumo filtra vencimento no banco, mantendo a consulta geral compatível', async () => {
  const calls = [];
  const client = { query: async (sql, params) => { calls.push({ sql, params }); return { rows: [] }; } };
  const finance = new FinanceService({});
  await finance.entries(client, '2026-12-07');
  assert.match(calls[0].sql, /WHERE e.due_date=\$1 AND e.status='OPEN'/);
  assert.deepEqual(calls[0].params, ['2026-12-07']);
  await finance.entries(client);
  assert.doesNotMatch(calls[1].sql, /WHERE e.due_date/);
  assert.deepEqual(calls[1].params, []);
});

test('Rota HTTP registrada responde 401 sem segredo e não permite cache', async () => {
  const { Module } = require('@nestjs/common');
  const { NestFactory } = require('@nestjs/core');
  class TestModule {}
  let sends = 0;
  Module({ controllers: [DailySummaryController], providers: [{ provide: DailySummaryService,
    useValue: { send: async () => { sends++; return { status: 'disabled' }; } } }] })(TestModule);
  const app = await NestFactory.create(TestModule, { logger: false });
  app.setGlobalPrefix('api');
  process.env.CRON_SECRET = 'test-cron-secret-32-characters-long';
  try {
    await app.listen(0, '127.0.0.1');
    const url = (await app.getUrl()) + '/api/cron/daily-summary';
    assert.equal((await originalFetch(url)).status, 401);
    assert.equal(sends, 0);
    const response = await originalFetch(url, { headers: { authorization: 'Bearer ' + process.env.CRON_SECRET } });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await response.json(), { status: 'disabled' });
    assert.equal(sends, 1);
  } finally { await app.close(); }
});

test('PostgreSQL: saldos reais, estornos, permissões e concorrência sem envio externo',
  { skip: !process.env.SUMMARY_TEST_DATABASE_ADMIN_URL }, async () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const { Client } = require('pg');
  const { DatabaseService } = require('../dist/database/database.service');
  const adminUrl = new URL(process.env.SUMMARY_TEST_DATABASE_ADMIN_URL);
  assert.ok(['localhost','127.0.0.1','[::1]'].includes(adminUrl.hostname), 'Use apenas um PostgreSQL local de testes.');
  const name = 'ls_summary_test_' + Date.now();
  assert.match(name, /^ls_summary_test_\d+$/);
  const admin = new Client({ connectionString: adminUrl.toString() });
  await admin.connect();
  let setup;
  let appDb;
  let secondDb;
  const oldDatabase = process.env.DATABASE_URL;
  try {
    await admin.query('CREATE DATABASE "' + name + '"');
    const testUrl = new URL(adminUrl); testUrl.pathname = '/' + name;
    setup = new Client({ connectionString: testUrl.toString() });
    await setup.connect();
    for (const filename of fs.readdirSync(path.join(__dirname,'../supabase/migrations')).filter(n => n.endsWith('.sql')).sort())
      await setup.query(fs.readFileSync(path.join(__dirname,'../supabase/migrations',filename),'utf8'));
    const partyId = randomUUID(), accountId = randomUUID(), inCategory = randomUUID(), outCategory = randomUUID();
    await setup.query("INSERT INTO ls_finance.manager(name,email,password_hash,recovery_hash) VALUES('Gestor de testes','gestor@example.com','test','test')");
    await setup.query("INSERT INTO ls_finance.parties(id,name,role) VALUES($1,'Pessoa de teste','BOTH')",[partyId]);
    await setup.query("INSERT INTO ls_finance.categories(id,name,direction,group_name) VALUES($1,'Receita','IN','REVENUE'),($2,'Despesa','OUT','OPERATING')",[inCategory,outCategory]);
    await setup.query("INSERT INTO ls_finance.accounts(id,name,kind,opening_date) VALUES($1,'Conta de teste','BANK',$2)",[accountId,today()]);
    const addEntry = async (direction, amount, description, { status = 'OPEN', due = today(), estimated = false } = {}) => {
      const id = randomUUID();
      await setup.query(`INSERT INTO ls_finance.entries(id,direction,party_id,category_id,description,amount,competence,due_date,status,estimated)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,[id,direction,partyId,direction==='IN'?inCategory:outCategory,description,amount,today(),due,status,estimated]);
      return id;
    };
    const settle = async (id, principal, reversed = false) => {
      const movement = randomUUID();
      await setup.query(`INSERT INTO ls_finance.movements(id,account_id,amount,date,description,kind,reversed_at)
        VALUES($1,$2,$3,$4,'Baixa de teste','SETTLEMENT',$5)`,[movement,accountId,-principal,today(),reversed?new Date():null]);
      await setup.query('INSERT INTO ls_finance.settlements(id,movement_id,entry_id,principal) VALUES($1,$2,$3,$4)',[randomUUID(),movement,id,principal]);
    };
    const advance = async (id, amount, reversed = false) => {
      const movement = randomUUID();
      await setup.query(`INSERT INTO ls_finance.movements(id,account_id,amount,date,description,kind)
        VALUES($1,$2,$3,$4,'Adiantamento de teste','ADVANCE')`,[movement,accountId,amount,today()]);
      await setup.query('INSERT INTO ls_finance.advance_applications(id,movement_id,entry_id,amount,date,reversed_at) VALUES($1,$2,$3,$4,$5,$6)',[randomUUID(),movement,id,amount,today(),reversed?new Date():null]);
    };
    await settle(await addEntry('OUT',10000,'Parcial'),2500);
    await advance(await addEntry('IN',20000,'Adiantamento aplicado'),3000);
    const written = await addEntry('OUT',5000,'Baixa sem caixa parcial');
    await setup.query("INSERT INTO ls_finance.entry_events(id,entry_id,kind,amount,date,note) VALUES($1,$2,'WRITE_OFF',1000,$3,'Teste')",[randomUUID(),written,today()]);
    await settle(await addEntry('OUT',7000,'QUITADA'),7000);
    await settle(await addEntry('IN',6000,'Baixa estornada'),6000,true);
    await advance(await addEntry('OUT',8000,'Adiantamento estornado'),8000,true);
    await addEntry('IN',1000,'Estimativa',{estimated:true});
    for (const status of ['CANCELED','RENEGOTIATED','LOST']) await addEntry('OUT',1000,'EXCLUIR_'+status,{status});
    await addEntry('OUT',1000,'EXCLUIR_PASSADA',{due:'2000-01-01'});
    await addEntry('IN',1000,'EXCLUIR_FUTURA',{due:'2099-01-01'});
    testUrl.username = 'bpo_app'; testUrl.password = 'local-bpo-password';
    process.env.DATABASE_URL = testUrl.toString();
    appDb = new DatabaseService(); secondDb = new DatabaseService();
    const privilege = (await appDb.query("SELECT has_table_privilege(current_user,'ls_finance.daily_email_summaries','DELETE') AS can_delete")).rows[0];
    assert.equal(privilege.can_delete,false);
    process.env.DAILY_SUMMARY_ENABLED = 'true';
    let deliveries = 0;
    const fakeBrevo = { assertSummaryConfiguration() {}, async sendDailySummary(to,email) {
      deliveries++;
      assert.equal(to.email,'gestor@example.com');
      assert.match(email.textContent,/Contas a pagar hoje: 3 conta\(s\) — R\$ 195,00/);
      assert.match(email.textContent,/Contas a receber hoje: 3 conta\(s\) — R\$ 240,00/);
      assert.doesNotMatch(email.textContent,/QUITADA|EXCLUIR_/);
      await new Promise(resolve=>setTimeout(resolve,30));
      return '<local-test@example.com>';
    } };
    const first = new DailySummaryService(appDb,new FinanceService(appDb),fakeBrevo);
    const second = new DailySummaryService(secondDb,new FinanceService(secondDb),fakeBrevo);
    const results = await Promise.allSettled([first.send(),second.send()]);
    assert.equal(results.filter(r=>r.status==='fulfilled'&&r.value.status==='sent').length,1);
    assert.equal(deliveries,1);
    assert.equal((await first.send()).status,'already_sent');
    assert.equal((await appDb.query('SELECT status FROM ls_finance.daily_email_summaries')).rows[0].status,'sent');
    await setup.query("UPDATE ls_finance.daily_email_summaries SET status='failed'");
    const rejecting = new DailySummaryService(appDb,new FinanceService(appDb),{ assertSummaryConfiguration() {}, async sendDailySummary() { throw new BrevoDeliveryError(true,'brevo_http_401'); } });
    await assert.rejects(rejecting.send(),/Brevo recusou/);
    assert.equal((await appDb.query('SELECT status FROM ls_finance.daily_email_summaries')).rows[0].status,'failed');
    const uncertain = new DailySummaryService(appDb,new FinanceService(appDb),{ assertSummaryConfiguration() {}, async sendDailySummary() { throw new BrevoDeliveryError(false,'network'); } });
    await assert.rejects(uncertain.send(),/confirmar a entrega/);
    assert.equal((await appDb.query('SELECT status FROM ls_finance.daily_email_summaries')).rows[0].status,'uncertain');
    await assert.rejects(first.send(),/entrega incerta/);
    assert.equal(deliveries,1);
  } finally {
    if (oldDatabase === undefined) delete process.env.DATABASE_URL; else process.env.DATABASE_URL = oldDatabase;
    await appDb?.onModuleDestroy(); await secondDb?.onModuleDestroy(); await setup?.end();
    await admin.query('DROP DATABASE IF EXISTS "' + name + '" WITH (FORCE)');
    await admin.end();
  }
});
