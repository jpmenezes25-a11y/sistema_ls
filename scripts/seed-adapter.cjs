const { Client } = require('pg');
const { randomUUID } = require('node:crypto');

// Adaptador restrito aos modelos do gerador; identificadores não vêm de requisições.
const tables = { company: 'companies', companyGroup: 'company_groups', bankAccount: 'bank_accounts', financialCategory: 'financial_categories', costCenter: 'cost_centers', businessUnit: 'business_units', salesChannel: 'sales_channels', ingredient: 'ingredients', product: 'products', recipe: 'recipes', recipeItem: 'recipe_items', sale: 'sales', saleItem: 'sale_items', salePayment: 'sale_payments', receivable: 'receivables', receipt: 'receipts', payable: 'payables', payment: 'payments', purchase: 'purchases', purchaseItem: 'purchase_items' };
const client = new Client({ connectionString: process.env.SEED_DATABASE_URL });
const columns = new Map();
const methods = new Map();
const rename = (r, from, to) => { if (from in r) { r[to] = r[from]; delete r[from]; } };
function map(model, row) {
  const r = { ...row };
  if (model === 'company') { rename(r, 'cnpj', 'document'); rename(r, 'companyGroupId', 'groupId'); }
  if (model === 'financialCategory' && r.type === 'REVENUE') r.type = 'INCOME';
  if (model === 'salesChannel') r.type = ({ SALAO: 'SALAO', BALCAO: 'OUTRO', DELIVERY_PROPRIO: 'DELIVERY_PROPRIO', MARKETPLACE: 'IFOOD' })[r.name];
  if (model === 'ingredient') { r.unit = r.unit.toUpperCase(); rename(r, 'unitCost', 'currentCost'); }
  if (model === 'recipe') { r.yieldQuantity = 1; r.yieldUnit = 'UN'; }
  if (model === 'recipeItem') r.unit = 'UN'; // Sobrescrito pela unidade do insumo antes da inserção.
  if (model === 'sale') { rename(r, 'soldAt', 'occurredAt'); r.netAmount = r.totalAmount; }
  if (model === 'saleItem') rename(r, 'totalAmount', 'totalPrice');
  if (model === 'salePayment') { r.paymentMethodId = methods.get(r.companyId + ':' + r.method); delete r.method; }
  if (model === 'receivable') { r.customerName = r.description; }
  if (model === 'payable' && r.status === 'PARTIAL') r.status = 'PARTIALLY_PAID';
  if (model === 'purchase') rename(r, 'purchasedAt', 'purchaseDate');
  r.id ??= randomUUID();
  if (columns.get(tables[model]).has('updatedAt')) r.updatedAt = new Date().toISOString();
  for (const key of Object.keys(r)) if (!columns.get(tables[model]).has(key)) throw new Error(`Campo não mapeado: ${model}.${key}`);
  return r;
}
async function insert(model, rows) {
  if (!rows.length) return [];
  const mapped = rows.map(row => map(model, row));
  if (model === 'recipeItem') {
    const units = await client.query('SELECT id, unit FROM ingredients');
    const lookup = new Map(units.rows.map(r => [r.id, r.unit]));
    mapped.forEach(r => { r.unit = lookup.get(r.ingredientId); });
  }
  const names = [...new Set(mapped.flatMap(Object.keys))].map(n => `"${n}"`).join(',');
  const result = [];
  for (let i = 0; i < mapped.length; i += 1000) {
    const q = await client.query(`INSERT INTO ${tables[model]} (${names}) SELECT ${names} FROM json_populate_recordset(NULL::${tables[model]}, $1::json) RETURNING id`, [JSON.stringify(mapped.slice(i, i + 1000))]);
    result.push(...q.rows);
  }
  if (model === 'company') {
    for (const r of mapped) {
      const types = { CASH: 'DINHEIRO', PIX: 'PIX', DEBIT: 'CARTAO_DEBITO', CREDIT: 'CARTAO_CREDITO', VOUCHER: 'VALE_REFEICAO', MARKETPLACE: 'OUTRO' };
      for (const [method, type] of Object.entries(types)) {
        const id = randomUUID();
        await client.query('INSERT INTO payment_methods (id,"companyId",name,type,"updatedAt") VALUES ($1,$2,$3,$4,now())', [id, r.id, method, type]);
        methods.set(r.id + ':' + method, id);
      }
      await client.query('INSERT INTO access_grants (id,"userId","companyId",permission) VALUES ($1,$2,$3,\'READ\') ON CONFLICT DO NOTHING', [randomUUID(), 'demo-dashboard', r.id]);
    }
  }
  return result;
}
const prisma = Object.fromEntries(Object.keys(tables).map(model => [model, {
  create: async ({ data }) => (await insert(model, [data]))[0],
  createMany: async ({ data }) => insert(model, data),
}]));
prisma.company.count = async ({ where }) => Number((await client.query('SELECT count(*) FROM companies WHERE "tradeName" = ANY($1::text[])', [where.tradeName.in])).rows[0].count);
prisma.$transaction = async fn => fn(prisma);
async function begin() {
  if (process.env.ALLOW_LOCAL_SEED !== 'true' || !process.env.SEED_DATABASE_URL) throw new Error('Defina ALLOW_LOCAL_SEED=true e SEED_DATABASE_URL para a carga local.');
  await client.connect();
  await client.query('BEGIN');
  await client.query("SELECT pg_advisory_xact_lock(hashtext('nexa-local-seed'))");
  const metadata = await client.query("SELECT table_name,column_name FROM information_schema.columns WHERE table_schema='public'");
  for (const r of metadata.rows) { if (!columns.has(r.table_name)) columns.set(r.table_name, new Set()); columns.get(r.table_name).add(r.column_name); }
  await client.query(`INSERT INTO users (id,email,name,"passwordHash",kind,"updatedAt") VALUES ('demo-dashboard','demo@example.test','Demonstração local','','CLIENT_USER',now()) ON CONFLICT (id) DO NOTHING`);
}
module.exports = { prisma, begin, client };
