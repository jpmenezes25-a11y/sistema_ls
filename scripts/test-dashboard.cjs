const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('pg');
const base = process.env.TEST_API_URL || 'http://127.0.0.1:18091/api/dashboard';
const near = (a,b,label) => assert.ok(Math.abs(a-b)<0.02, `${label}: ${a} != ${b}`);
async function get(route, expected=200, headers={}) {
  const response = await fetch(base+route,{headers});
  const data = await response.json();
  assert.equal(response.status,expected,JSON.stringify(data));
  return data;
}
async function main() {
  const { DashboardGuard } = require('../dist/dashboard/dashboard.guard');
  const guard = new DashboardGuard({ verify() { throw new Error('invalid'); } });
  const request = { headers: {} };
  const execution = { switchToHttp: () => ({ getRequest: () => request }) };
  process.env.LOCAL_DEMO_ENABLED = 'true'; process.env.NODE_ENV = 'production';
  assert.throws(() => guard.canActivate(execution),'Demonstração bloqueada em produção');
  process.env.NODE_ENV = 'development'; process.env.LOCAL_DEMO_ENABLED = 'false';
  assert.throws(() => guard.canActivate(execution),'Demonstração exige ativação explícita');
  process.env.LOCAL_DEMO_ENABLED = 'true';
  assert.equal(guard.canActivate(execution),true);
  assert.equal(request.user.sub,'demo-dashboard');
  const reference = JSON.parse(fs.readFileSync(path.join(__dirname,'../artifacts/seed-expected.json'),'utf8'));
  const context = await get('/context');
  assert.equal(context.demo,true);
  assert.equal(context.companies.length,4);
  const months = Object.keys(Object.values(reference)[0]).sort();
  const query = `from=${months[0]}&to=${months.at(-1)}`;
  const perCompany = new Map();
  for (const company of context.companies) {
    const data = await get('/summary?'+query+'&companyId='+company.id);
    perCompany.set(company.id,data);
    for (const m of data.monthly) {
      const expected = reference[company.name][m.month];
      near(m.revenue,expected.revenue,company.name+' '+m.month+' vendas');
      near(m.canceled,expected.canceledAmount,'Cancelamentos');
      near(m.cogs,expected.cogsFromSales,'CMV');
      near(m.purchases,expected.purchases,'Compras');
      near(m.cash,m.incoming-m.outgoing,'Caixa');
      near(m.result,m.revenue-m.cogs-m.fees-m.expenses,'Resultado');
    }
    assert.ok(data.totals.missingCosts>0,'Caso de custo desconhecido preservado');
    console.log('Totais conferidos:',company.name);
  }
  const all = await get('/summary?'+query);
  near(all.totals.revenue,[...perCompany.values()].reduce((sum,d)=>sum+d.totals.revenue,0),'Consolidado');
  const group = context.companies.find(c=>c.groupId).groupId;
  const grouped = await get('/summary?'+query+'&groupId='+group);
  near(grouped.totals.revenue,context.companies.filter(c=>c.groupId===group).reduce((sum,c)=>sum+perCompany.get(c.id).totals.revenue,0),'Grupo');
  const company=context.companies[0],unit=context.units.find(u=>u.companyId===company.id);
  const single=await get('/summary?'+query+'&companyId='+company.id+'&unitId='+unit.id);
  near(single.totals.revenue,perCompany.get(company.id).totals.revenue,'Unidade');
  await get('/summary?'+query+'&companyId=sem-acesso',403);
  await get('/summary?'+query+'&unitId=sem-acesso',403);
  await get('/summary?from=2026-13&to=2026-10',400);
  await get('/summary?from=2026-10&to=2026-01',400);
  await get('/summary',400);
  await get('/context',401,{Authorization:'Bearer token-invalido'});
  const empty=await get('/summary?from=2099-01&to=2099-02');
  assert.equal(empty.totals.revenue,0);
  for (const type of ['payables','receivables']) {
    const titles=await get('/titles?'+query+'&type='+type);
    assert.equal(titles.rows.length,50);
    if (type === 'payables') {
      assert.ok(titles.categories.includes('Aluguel'));
      const selected=await get('/titles?'+query+'&type=payables&category=Aluguel');
      assert.ok(selected.count>0 && selected.count<titles.count);
      assert.ok(selected.rows.every(r=>r.category==='Aluguel'));
      assert.deepEqual(selected.categories,titles.categories,'Opções independem da categoria selecionada');
      const uncategorized=await get('/titles?'+query+'&type=payables&category=__none__');
      assert.ok(uncategorized.count>0 && uncategorized.rows.every(r=>r.category===null));
      const combined=await get('/titles?'+query+'&type=payables&category=Aluguel&status=open&search=Imobili');
      assert.ok(combined.count>0 && combined.rows.every(r=>r.category==='Aluguel' && r.outstanding>0));
      const missing=await get('/titles?'+query+'&type=payables&category=inexistente');
      assert.equal(missing.count,0);
    }
    const second=await get('/titles?'+query+'&type='+type+'&page=2');
    assert.ok(!second.rows.some(r=>titles.rows.some(t=>t.id===r.id)),'Paginação estável');
    const settled=await get('/titles?'+query+'&type='+type+'&status=settled');
    assert.ok(settled.rows.every(r=>r.outstanding===0));
    const overdue=await get('/titles?'+query+'&type='+type+'&status=overdue');
    assert.ok(overdue.rows.length>0 && overdue.rows.every(r=>r.outstanding>0));
    const search=await get('/titles?'+query+'&type='+type+'&search=zzzz-inexistente');
    assert.equal(search.count,0);
  }
  if (!process.env.TEST_DATABASE_URL) throw new Error('TEST_DATABASE_URL é necessário para validar RLS.');
  const db=new Client({connectionString:process.env.TEST_DATABASE_URL});
  await db.connect();
  try {
    await db.query('BEGIN');
    await db.query(`INSERT INTO users (id,email,name,"passwordHash",kind,"updatedAt") VALUES ('test-dashboard-isolation','isolation@example.test','Teste temporário','','CLIENT_USER',now())`);
    await db.query(`INSERT INTO access_grants (id,"userId","businessUnitId",permission) VALUES ('test-dashboard-grant','test-dashboard-isolation',$1,'READ')`,[unit.id]);
    await db.query('SET LOCAL ROLE bpo_app');
    await db.query("SELECT set_config('app.current_user_id','test-dashboard-isolation',true)");
    const visible=await db.query('SELECT DISTINCT "companyId" FROM sales');
    assert.deepEqual(visible.rows.map(r=>r.companyId),[company.id]);
    const categories=await db.query('SELECT DISTINCT "companyId" FROM financial_categories');
    assert.deepEqual(categories.rows.map(r=>r.companyId),[company.id]);
    const receipts=await db.query('SELECT count(*)::int AS count FROM receipts');
    assert.ok(receipts.rows[0].count>0,'Usuário de unidade vê recebimentos da sua unidade');
    const rls=await db.query("SELECT relrowsecurity,relforcerowsecurity FROM pg_class WHERE relname IN ('sales','payables','receivables')");
    assert.ok(rls.rows.every(r=>r.relrowsecurity&&r.relforcerowsecurity));
    await db.query("SELECT set_config('app.current_user_id','usuario-sem-acesso',true)");
    assert.equal((await db.query('SELECT count(*)::int AS count FROM sales')).rows[0].count,0);
    await db.query('RESET ROLE');
    await db.query("UPDATE users SET \"isActive\"=false WHERE id='test-dashboard-isolation'");
    await db.query('SET LOCAL ROLE bpo_app');
    await db.query("SELECT set_config('app.current_user_id','test-dashboard-isolation',true)");
    assert.equal((await db.query('SELECT count(*)::int AS count FROM sales')).rows[0].count,0);
  } finally { await db.query('ROLLBACK');await db.end(); }
  console.log('OK: 72 meses/empresas, consolidação, filtros, pagamentos, validação, isolamento RLS e demonstração bloqueada em produção.');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
