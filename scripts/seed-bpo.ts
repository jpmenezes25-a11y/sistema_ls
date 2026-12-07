/** Gerador sintético adaptado do seed-bpo.ts fornecido pelo usuário.
 * Executar com npm run seed:local. Persistência via pg, sem Prisma.
 * SEED_SCALE reduz vendas e despesas fixas proporcionalmente.
 * SEED_DATE fixa a referência temporal para comparação dos resultados.
 */
import { prisma } from './seed-adapter.cjs';
import { randomUUID } from 'node:crypto';



type Tx = any;

const SCALE = Number(process.env.SEED_SCALE ?? '1');
const MONTHS = Number(process.env.SEED_MONTHS ?? '18');

/* ------------------------------ utilitários ------------------------------ */

// RNG determinístico: mesma seed => mesmos dados (reprodutível para validar o painel)
function mulberry32(a: number) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20261029);
const between = (a: number, b: number) => a + rand() * (b - a);
const int = (a: number, b: number) => Math.floor(between(a, b + 1));
const pick = <T,>(arr: T[]): T => arr[Math.floor(rand() * arr.length)];
const r2 = (n: number) => Math.round(n * 100) / 100;
const addDays = (d: Date, n: number) => {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
};
const dayKey = (d: Date) => d.toISOString().slice(0, 10);
const monthKey = (d: Date) => d.toISOString().slice(0, 7);

function weighted<T extends string>(w: Record<T, number>): T {
  const entries = Object.entries(w) as [T, number][];
  const total = entries.reduce((s, [, v]) => s + v, 0);
  let x = rand() * total;
  for (const [k, v] of entries) {
    if ((x -= v) <= 0) return k;
  }
  return entries[entries.length - 1][0];
}

// CNPJ com dígitos verificadores válidos, a partir de uma base fictícia
function cnpj(base8: string, filial = '0001') {
  const d = (base8 + filial).split('').map(Number);
  const calc = (nums: number[]) => {
    const w =
      nums.length === 12
        ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
        : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const m = nums.reduce((a, n, i) => a + n * w[i], 0) % 11;
    return m < 2 ? 0 : 11 - m;
  };
  const d1 = calc(d);
  const d2 = calc([...d, d1]);
  return [...d, d1, d2].join('');
}

async function bulk(tx: Tx, model: string, rows: any[], chunk = 5000) {
  for (let i = 0; i < rows.length; i += chunk) {
    await (tx as any)[model].createMany({ data: rows.slice(i, i + chunk) });
  }
}

/* -------------------------------- perfis ---------------------------------- */

type Method = 'CASH' | 'PIX' | 'DEBIT' | 'CREDIT' | 'VOUCHER' | 'MARKETPLACE';
type Channel = 'SALAO' | 'BALCAO' | 'DELIVERY_PROPRIO' | 'MARKETPLACE';

interface Profile {
  tradeName: string;
  legalName: string;
  cnpjBase: string;
  group?: string;
  salesPerDay: number;
  channelMix: Record<Channel, number>;
  foodCostTarget: number; // CMV alvo (0.32 = 32%)
  rentMonthly: number;
  payrollMonthly: number;
  dow: number[]; // dom..sáb
  costSpikeLast3Months?: number; // ex.: 1.28
}

const PROFILES: Profile[] = [
  {
    tradeName: 'Lanchonete Bom Sabor',
    legalName: 'Bom Sabor Lanches LTDA',
    cnpjBase: '99000001',
    salesPerDay: 140,
    channelMix: { SALAO: 0.35, BALCAO: 0.45, DELIVERY_PROPRIO: 0.1, MARKETPLACE: 0.1 },
    foodCostTarget: 0.31,
    rentMonthly: 6500,
    payrollMonthly: 21000,
    dow: [0.9, 1.0, 1.0, 1.0, 1.05, 1.2, 1.3],
  },
  {
    tradeName: 'Restaurante Sabor da Terra',
    legalName: 'Sabor da Terra Gastronomia LTDA',
    cnpjBase: '99000002',
    salesPerDay: 95,
    channelMix: { SALAO: 0.78, BALCAO: 0.07, DELIVERY_PROPRIO: 0.05, MARKETPLACE: 0.1 },
    foodCostTarget: 0.34,
    rentMonthly: 12000,
    payrollMonthly: 38000,
    dow: [1.6, 0.7, 0.8, 0.9, 1.0, 1.3, 1.5],
  },
  {
    tradeName: 'Pizzaria Forno Nobre',
    legalName: 'Forno Nobre Pizzas LTDA',
    cnpjBase: '99000003',
    group: 'Grupo Forno & Brasa',
    salesPerDay: 80,
    channelMix: { SALAO: 0.2, BALCAO: 0.1, DELIVERY_PROPRIO: 0.35, MARKETPLACE: 0.35 },
    foodCostTarget: 0.3,
    rentMonthly: 8000,
    payrollMonthly: 24000,
    dow: [1.3, 0.6, 0.8, 0.9, 1.0, 1.5, 1.6],
    costSpikeLast3Months: 1.28, // CASO DE BORDA: CMV estoura a meta
  },
  {
    tradeName: 'Hamburgueria Brasa Urbana',
    legalName: 'Brasa Urbana Hamburgueria LTDA',
    cnpjBase: '99000004',
    group: 'Grupo Forno & Brasa',
    salesPerDay: 110,
    channelMix: { SALAO: 0.3, BALCAO: 0.15, DELIVERY_PROPRIO: 0.2, MARKETPLACE: 0.35 },
    foodCostTarget: 0.33,
    rentMonthly: 9500,
    payrollMonthly: 27000,
    dow: [1.1, 0.8, 0.9, 0.95, 1.0, 1.4, 1.5],
  },
];

const SEASON = [0.92, 0.9, 0.97, 1.0, 1.02, 0.98, 1.08, 1.0, 1.0, 1.03, 1.08, 1.18]; // jan..dez

const INGREDIENTS = [
  { name: 'Carne bovina (kg)', unit: 'kg', cost: 38, supplier: 0 },
  { name: 'Frango (kg)', unit: 'kg', cost: 14, supplier: 0 },
  { name: 'Queijo muçarela (kg)', unit: 'kg', cost: 34, supplier: 1 },
  { name: 'Farinha de trigo (kg)', unit: 'kg', cost: 4.5, supplier: 2 },
  { name: 'Tomate (kg)', unit: 'kg', cost: 7, supplier: 1 },
  { name: 'Alface (un)', unit: 'un', cost: 3.2, supplier: 1 },
  { name: 'Pão de hambúrguer (un)', unit: 'un', cost: 1.4, supplier: 2 },
  { name: 'Arroz (kg)', unit: 'kg', cost: 5.8, supplier: 2 },
  { name: 'Feijão (kg)', unit: 'kg', cost: 8.5, supplier: 2 },
  { name: 'Óleo de soja (l)', unit: 'l', cost: 7.9, supplier: 2 },
  { name: 'Refrigerante lata (un)', unit: 'un', cost: 2.9, supplier: 2 },
  { name: 'Batata (kg)', unit: 'kg', cost: 6.2, supplier: 1 },
];
const SUPPLIERS = ['Frigorífico Boi Forte', 'Hortifruti Central', 'Atacadão de Secos & Bebidas'];

// [produto, [[idxIngrediente, quantidade], ...]]  — o último produto fica SEM ficha técnica
const PRODUCTS: [string, [number, number][] | null][] = [
  ['X-Burger', [[0, 0.15], [6, 1], [2, 0.03], [4, 0.03]]],
  ['X-Frango', [[1, 0.18], [6, 1], [2, 0.03], [5, 0.2]]],
  ['Pizza Muçarela G', [[3, 0.35], [2, 0.25], [4, 0.08]]],
  ['Prato Executivo Bovino', [[0, 0.22], [7, 0.15], [8, 0.1], [11, 0.1]]],
  ['Prato Executivo Frango', [[1, 0.25], [7, 0.15], [8, 0.1], [4, 0.05]]],
  ['Porção de Batata', [[11, 0.35], [9, 0.04]]],
  ['Salada da Casa', [[5, 1], [4, 0.1]]],
  ['Refrigerante Lata', [[10, 1]]],
  ['Combo Família', [[0, 0.4], [6, 3], [11, 0.5], [10, 3]]],
  ['Sobremesa do Dia', null], // CASO DE BORDA: sem ficha técnica
];

const TERMS: Record<Method, number> = { CASH: 0, PIX: 0, DEBIT: 1, CREDIT: 30, VOUCHER: 30, MARKETPLACE: 28 };
const feeRate = (m: Method) =>
  ({ CASH: 0, PIX: 0.0099, DEBIT: 0.015, CREDIT: between(0.029, 0.036), VOUCHER: 0.06, MARKETPLACE: 0.23 })[m];

/* ------------------------------- principal -------------------------------- */

const today = new Date(process.env.SEED_DATE ?? new Date().toISOString().slice(0, 10));
today.setHours(12, 0, 0, 0);
const start = new Date(today.getFullYear(), today.getMonth() - (MONTHS - 1), 1, 12);

const expected: Record<string, Record<string, any>> = {};

async function seedCompany(p: Profile, companyGroupId: string | null) {
  // MAP: Company
  const company = await prisma.company.create({
    data: {
      name: p.legalName,
      tradeName: p.tradeName,
      cnpj: cnpj(p.cnpjBase),
      ...(companyGroupId ? { companyGroupId } : {}),
    } as any,
  });
  const companyId = company.id;
  expected[p.tradeName] = {};
  const exp = (m: string) =>
    (expected[p.tradeName][m] ??= { revenue: 0, canceledAmount: 0, purchases: 0, cogsFromSales: 0, cmvPctPurchases: 0 });

  await prisma.$transaction(
    async (tx) => {
      // A carga inteira usa uma única transação administrativa local.

      /* ---- cadastros básicos ---- */
      const bankIds = [randomUUID(), randomUUID()];
      // MAP: BankAccount
      await bulk(tx, 'bankAccount', [
        { id: bankIds[0], companyId, name: 'Conta Corrente Principal' },
        { id: bankIds[1], companyId, name: 'Conta Pagamentos' },
      ]);

      const catNames: [string, 'REVENUE' | 'EXPENSE'][] = [
        ['Vendas Salão/Balcão', 'REVENUE'],
        ['Vendas Delivery Próprio', 'REVENUE'],
        ['Vendas Marketplace', 'REVENUE'],
        ['CMV - Insumos', 'EXPENSE'],
        ['Folha de Pagamento', 'EXPENSE'],
        ['Aluguel', 'EXPENSE'],
        ['Energia e Gás', 'EXPENSE'],
        ['Marketing', 'EXPENSE'],
        ['Impostos', 'EXPENSE'],
        ['Software e Serviços', 'EXPENSE'],
      ];
      const cat: Record<string, string> = {};
      // MAP: FinancialCategory
      await bulk(
        tx,
        'financialCategory',
        catNames.map(([name, type]) => {
          const id = randomUUID();
          cat[name] = id;
          return { id, companyId, name, type };
        }),
      );

      const ccNames = ['Cozinha', 'Salão', 'Administrativo'];
      const cc: Record<string, string> = {};
      // MAP: CostCenter
      await bulk(
        tx,
        'costCenter',
        ccNames.map((name) => {
          const id = randomUUID();
          cc[name] = id;
          return { id, companyId, name };
        }),
      );

      const businessUnitId = randomUUID();
      // MAP: BusinessUnit
      await bulk(tx, 'businessUnit', [{ id: businessUnitId, companyId, name: `${p.tradeName} - Unidade 1` }]);

      const channelIds = {} as Record<Channel, string>;
      // MAP: SalesChannel
      await bulk(
        tx,
        'salesChannel',
        (Object.keys(p.channelMix) as Channel[]).map((name) => {
          const id = randomUUID();
          channelIds[name] = id;
          return { id, companyId, name };
        }),
      );

      /* ---- insumos, produtos, fichas técnicas ---- */
      const ingRows = INGREDIENTS.map((i) => ({
        id: randomUUID(),
        companyId,
        name: i.name,
        unit: i.unit,
        unitCost: r2(i.cost * between(0.95, 1.08)),
      }));
      // MAP: Ingredient
      await bulk(tx, 'ingredient', ingRows);

      const recipeRows: any[] = [];
      const recipeItemRows: any[] = [];
      const productRows: any[] = [];
      const productCost: (number | null)[] = [];

      PRODUCTS.forEach(([name, items]) => {
        const productId = randomUUID();
        let cost: number | null = null;
        if (items) {
          const recipeId = randomUUID();
          recipeRows.push({ id: recipeId, companyId, productId });
          cost = 0;
          for (const [idx, qty] of items) {
            cost += ingRows[idx].unitCost * qty;
            recipeItemRows.push({ id: randomUUID(), companyId, recipeId, ingredientId: ingRows[idx].id, quantity: qty });
          }
          cost = r2(cost);
        }
        // preço para atingir o CMV alvo (arredondado em x,90); produto sem ficha tem preço fixo
        const price = cost ? Math.ceil(cost / p.foodCostTarget) - 0.1 : 14.9;
        productRows.push({ id: productId, companyId, name, price: r2(price) });
        productCost.push(cost);
      });
      // MAP: Product / Recipe / RecipeItem
      await bulk(tx, 'product', productRows);
      await bulk(tx, 'recipe', recipeRows);
      await bulk(tx, 'recipeItem', recipeItemRows);

      /* ---- fator de custo (inflação mensal + alta de insumos nos últimos 3 meses) ---- */
      const spikeFrom = new Date(today.getFullYear(), today.getMonth() - 2, 1);
      const costFactor = (d: Date) => {
        const monthsFromStart = (d.getFullYear() - start.getFullYear()) * 12 + d.getMonth() - start.getMonth();
        const drift = Math.pow(1.006, monthsFromStart);
        const spike = p.costSpikeLast3Months && d >= spikeFrom ? p.costSpikeLast3Months : 1;
        return drift * spike;
      };

      /* ---- vendas ---- */
      const saleRows: any[] = [];
      const itemRows: any[] = [];
      const payRows: any[] = [];
      const weekRevenue: Record<string, number> = {};
      const monthRevenue: Record<string, number> = {};
      const recvAgg: Record<string, { date: Date; issued: Date; method: Method; gross: number; net: number }> = {};

      for (let d = new Date(start); d <= today; d = addDays(d, 1)) {
        const base = p.salesPerDay * SCALE * p.dow[d.getDay()] * SEASON[d.getMonth()] * between(0.85, 1.15);
        const n = Math.max(0, Math.round(base));
        const mk = monthKey(d);
        const wk = `W${Math.floor((d.getTime() - start.getTime()) / (7 * 86400000))}`;

        for (let s = 0; s < n; s++) {
          const saleId = randomUUID();
          const channel = weighted(p.channelMix);
          const soldAt = new Date(d.getFullYear(), d.getMonth(), d.getDate(), int(11, 22), int(0, 59));
          const canceled = rand() < 0.02; // CASO DE BORDA

          let total = 0;
          let cogs = 0;
          const nItems = int(1, 3);
          for (let k = 0; k < nItems; k++) {
            const pi = Math.floor(Math.pow(rand(), 1.5) * productRows.length); // curva ABC simples
            const qty = rand() < 0.15 ? 2 : 1;
            const unitPrice = productRows[pi].price;
            const baseCost = productCost[pi];
            const unitCost = baseCost == null ? null : r2(baseCost * costFactor(d));
            total += unitPrice * qty;
            if (unitCost != null) cogs += unitCost * qty;
            itemRows.push({
              id: randomUUID(),
              companyId,
              saleId,
              productId: productRows[pi].id,
              quantity: qty,
              unitPrice,
              unitCost,
              totalAmount: r2(unitPrice * qty),
            });
          }
          total = r2(total);

          // MAP: Sale
          saleRows.push({
            id: saleId,
            companyId,
            businessUnitId,
            salesChannelId: channelIds[channel],
            soldAt,
            status: canceled ? 'CANCELED' : 'COMPLETED',
            totalAmount: total,
          });

          if (canceled) {
            exp(mk).canceledAmount = r2(exp(mk).canceledAmount + total);
            continue;
          }

          const method: Method =
            channel === 'MARKETPLACE'
              ? 'MARKETPLACE'
              : channel === 'DELIVERY_PROPRIO'
                ? weighted({ PIX: 0.5, CREDIT: 0.4, CASH: 0.1 } as Record<Method, number>)
                : weighted({ PIX: 0.3, CREDIT: 0.28, DEBIT: 0.2, CASH: 0.1, VOUCHER: 0.12 } as Record<Method, number>);
          const fee = r2(total * feeRate(method));

          // MAP: SalePayment
          payRows.push({ id: randomUUID(), companyId, saleId, method, amount: total, feeAmount: fee });

          exp(mk).revenue = r2(exp(mk).revenue + total);
          exp(mk).cogsFromSales = r2(exp(mk).cogsFromSales + cogs);
          weekRevenue[wk] = (weekRevenue[wk] ?? 0) + total;
          monthRevenue[mk] = (monthRevenue[mk] ?? 0) + total;

          // recebíveis agregados por dia + método (simplificação)
          const due = addDays(d, TERMS[method]);
          const key = `${dayKey(d)}|${method}`;
          const agg = (recvAgg[key] ??= { date: due, issued: new Date(d), method, gross: 0, net: 0 });
          agg.gross = r2(agg.gross + total);
          agg.net = r2(agg.net + total - fee);
        }
      }
      // MAP: Sale / SaleItem / SalePayment
      await bulk(tx, 'sale', saleRows);
      await bulk(tx, 'saleItem', itemRows);
      await bulk(tx, 'salePayment', payRows);

      /* ---- contas a receber / recebimentos ---- */
      const recvRows: any[] = [];
      const receiptRows: any[] = [];
      for (const a of Object.values(recvAgg)) {
        const id = randomUUID();
        const categoryId =
          a.method === 'MARKETPLACE' ? cat['Vendas Marketplace'] : cat['Vendas Salão/Balcão'];
        let status = 'OPEN';
        if (a.date <= today) {
          if (rand() < 0.03) status = 'OVERDUE'; // CASO DE BORDA: recebível atrasado
          else {
            status = 'RECEIVED';
            const receivedAt = addDays(a.date, rand() < 0.7 ? 0 : int(1, 2));
            receiptRows.push({
              id: randomUUID(),
              companyId,
              receivableId: id,
              bankAccountId: bankIds[0],
              receivedAt: receivedAt > today ? today : receivedAt,
              amount: a.net,
            });
          }
        }
        // MAP: Receivable
        recvRows.push({
          id,
          companyId,
          businessUnitId,
          categoryId,
          description: `Vendas ${a.method} - ${dayKey(a.date)}`,
          amount: a.gross,
          netAmount: a.net,
          issueDate: a.issued,
          dueDate: a.date,
          status,
        });
      }
      await bulk(tx, 'receivable', recvRows);
      await bulk(tx, 'receipt', receiptRows); // MAP: Receipt

      /* ---- contas a pagar (+ pagamentos) ---- */
      const payableRows: any[] = [];
      const paymentRows: any[] = [];

      const settle = (due: Date, amount: number) => {
        if (due > today) return { status: 'OPEN', paidAt: null as Date | null, paid: 0 };
        const x = rand();
        if (x < 0.04) return { status: 'OVERDUE', paidAt: null, paid: 0 }; // CASO DE BORDA
        if (x < 0.08) {
          const t = addDays(due, int(0, 5));
          return { status: 'PARTIAL', paidAt: t > today ? today : t, paid: r2(amount * 0.5) }; // CASO DE BORDA
        }
        const t = addDays(due, int(-2, 4));
        return { status: 'PAID', paidAt: t > today ? today : t, paid: amount };
      };
      const addPayable = (o: {
        costCenter: string;
        category: string | null;
        supplier: string;
        description: string;
        amount: number;
        issue: Date;
        due: Date;
      }) => {
        const id = randomUUID();
        const st = settle(o.due, o.amount);
        // MAP: Payable
        payableRows.push({
          id,
          companyId,
          costCenterId: cc[o.costCenter],
          businessUnitId,
          categoryId: o.category && rand() > 0.02 ? cat[o.category] : null, // ~2% sem categoria
          supplierName: o.supplier,
          description: o.description,
          amount: o.amount,
          issueDate: o.issue,
          dueDate: o.due,
          status: st.status,
        });
        if (st.paid > 0 && st.paidAt) {
          // MAP: Payment
          paymentRows.push({
            id: randomUUID(),
            companyId,
            payableId: id,
            bankAccountId: bankIds[1],
            paidAt: st.paidAt,
            amount: st.paid,
          });
        }
      };

      // compras semanais por fornecedor (+ itens) → títulos de CMV
      const purchaseRows: any[] = [];
      const purchaseItemRows: any[] = [];
      const shares = [0.4, 0.25, 0.35];
      for (let w = 0, d = new Date(start); d <= today; w++, d = addDays(d, 7)) {
        const wk = `W${w}`;
        const rev = weekRevenue[wk] ?? 0;
        if (rev <= 0) continue;
        const factor = costFactor(d);
        SUPPLIERS.forEach((supplier, si) => {
          const value = rev * p.foodCostTarget * shares[si] * between(0.93, 1.07) * (factor / Math.pow(1.006, 0));
          const ingsOfSupplier = INGREDIENTS.map((x, i) => ({ ...x, i })).filter((x) => x.supplier === si);
          if (!ingsOfSupplier.length || value < 50) return;
          const purchaseId = randomUUID();
          let total = 0;
          for (const ing of ingsOfSupplier) {
            const part = value / ingsOfSupplier.length;
            const unitCost = r2(ingRows[ing.i].unitCost * factor);
            const quantity = Math.max(1, Math.round((part / unitCost) * 10) / 10);
            const totalCost = r2(quantity * unitCost);
            total += totalCost;
            // MAP: PurchaseItem
            purchaseItemRows.push({
              id: randomUUID(),
              companyId,
              purchaseId,
              ingredientId: ingRows[ing.i].id,
              quantity,
              unitCost,
              totalCost,
            });
          }
          total = r2(total);
          // MAP: Purchase
          purchaseRows.push({ id: purchaseId, companyId, businessUnitId, supplierName: supplier, purchasedAt: d, totalAmount: total });
          const mk = monthKey(d);
          exp(mk).purchases = r2(exp(mk).purchases + total);
          addPayable({
            costCenter: 'Cozinha',
            category: 'CMV - Insumos',
            supplier,
            description: `Compra de insumos - ${dayKey(d)}`,
            amount: total,
            issue: d,
            due: addDays(d, pick([7, 14, 28])),
          });
        });
      }
      await bulk(tx, 'purchase', purchaseRows);
      await bulk(tx, 'purchaseItem', purchaseItemRows);

      // despesas fixas e variáveis mensais
      for (let m = 0; m < MONTHS; m++) {
        const ref = new Date(start.getFullYear(), start.getMonth() + m, 1, 12);
        const mk = monthKey(ref);
        const infl = Math.pow(1.004, m);
        const d = (day: number) => new Date(ref.getFullYear(), ref.getMonth(), day, 12);
        const rev = monthRevenue[mk] ?? 0;
        const fixed: [string, string, string, number, number][] = [
          ['Administrativo', 'Aluguel', 'Imobiliária Central', p.rentMonthly * infl * SCALE, 5],
          ['Salão', 'Folha de Pagamento', 'Folha mensal', p.payrollMonthly * infl * SCALE, 5],
          ['Cozinha', 'Energia e Gás', 'Concessionária de energia', p.payrollMonthly * SCALE * 0.06 * between(0.85, 1.2), 10],
          ['Administrativo', 'Software e Serviços', 'Sistemas e contabilidade', 1800 * infl * SCALE, 12],
          ['Administrativo', 'Marketing', 'Tráfego pago e design', rev * 0.02 * between(0.7, 1.3), 15],
          ['Administrativo', 'Impostos', 'Guia de impostos (Simples)', rev * 0.06, 20],
        ];
        for (const [costCenter, category, supplier, amount, day] of fixed) {
          if (amount <= 0) continue;
          addPayable({
            costCenter,
            category,
            supplier,
            description: `${category} - ${mk}`,
            amount: r2(amount),
            issue: d(1),
            due: d(day),
          });
        }
        if (ref.getMonth() === 11) {
          // CASO DE BORDA: 13º salário
          addPayable({
            costCenter: 'Salão',
            category: 'Folha de Pagamento',
            supplier: '13º salário',
            description: `13º salário - ${ref.getFullYear()}`,
            amount: r2(p.payrollMonthly * infl * SCALE),
            issue: d(1),
            due: d(20),
          });
        }
      }
      await bulk(tx, 'payable', payableRows);
      await bulk(tx, 'payment', paymentRows);

      // CMV % por mês com base nas compras (esperado no painel)
      for (const [mk, v] of Object.entries(expected[p.tradeName])) {
        v.cmvPctPurchases = v.revenue > 0 ? r2((v.purchases / v.revenue) * 100) : 0;
      }

      console.log(
        `✔ ${p.tradeName}: ${saleRows.length} vendas, ${itemRows.length} itens, ${payableRows.length} contas a pagar, ${recvRows.length} recebíveis`,
      );
    },
    { timeout: 10 * 60 * 1000, maxWait: 60 * 1000 },
  );
}

export async function main() {
  if (!Number.isFinite(SCALE) || SCALE <= 0 || SCALE > 1 || !Number.isInteger(MONTHS) || MONTHS < 1 || MONTHS > 60 || Number.isNaN(today.getTime())) throw new Error('Parâmetros do seed inválidos.');
  const already = await prisma.company.count({
    where: { tradeName: { in: PROFILES.map((p) => p.tradeName) } } as any,
  });
  if (already === PROFILES.length) { console.log('Dados de teste já existem; nenhuma alteração realizada.'); return null; }
  if (already > 0) {
    throw new Error('Empresas do seed já existem. Limpe-as (ou use um banco novo) antes de rodar de novo.');
  }

  // MAP: CompanyGroup
  const groups: Record<string, string> = {};
  for (const name of new Set(PROFILES.map((p) => p.group).filter(Boolean) as string[])) {
    const g = await prisma.companyGroup.create({ data: { name } as any });
    groups[name] = g.id;
  }

  for (const p of PROFILES) {
    await seedCompany(p, p.group ? groups[p.group] : null);
  }

  return expected;
}
