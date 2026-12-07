import { BadRequestException, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { DashboardQuery } from './dashboard.controller';
import { demoEnabled } from './dashboard.guard';

@Injectable()
export class DashboardService {
  constructor(private readonly db: DatabaseService) {}
  private run<T>(userId: string, action: (client: PoolClient) => Promise<T>) {
    return this.db.transaction(async client => {
      await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      await client.query("SELECT set_config('app.current_user_id', $1, true)", [userId]);
      const user = await client.query('SELECT id FROM users WHERE id=$1 AND "isActive"', [userId]);
      if (!user.rowCount) throw new UnauthorizedException();
      return action(client);
    });
  }
  private async companies(client: PoolClient) {
    return (await client.query(`SELECT c.id, coalesce(c."tradeName",c.name) AS name, c."groupId", g.name AS "groupName"
      FROM companies c LEFT JOIN company_groups g ON g.id=c."groupId"
      WHERE c."isActive" AND (app_can_read_company(c.id) OR EXISTS (SELECT 1 FROM business_units b WHERE b."companyId"=c.id)) ORDER BY name`)).rows;
  }
  context(userId: string) {
    return this.run(userId, async client => {
      const companies = await this.companies(client);
      const units = (await client.query('SELECT id,name,"companyId" FROM business_units WHERE "isActive" ORDER BY name')).rows;
      const months = (await client.query(`SELECT DISTINCT to_char(d,'YYYY-MM') AS month FROM (
        SELECT "occurredAt" AS d FROM sales UNION ALL SELECT "dueDate" FROM payables UNION ALL SELECT "dueDate" FROM receivables
      ) dates ORDER BY month`)).rows.map(r => r.month);
      const user = (await client.query('SELECT name,email FROM users WHERE id=$1', [userId])).rows[0];
      return { companies, units, months, user, demo: demoEnabled() && userId === 'demo-dashboard' };
    });
  }
  private async scope(client: PoolClient, q: DashboardQuery) {
    const from = new Date(q.from + '-01T00:00:00Z');
    const to = new Date(q.to + '-01T00:00:00Z');
    const span = (to.getUTCFullYear() - from.getUTCFullYear()) * 12 + to.getUTCMonth() - from.getUTCMonth();
    if (!Number.isFinite(span) || span < 0 || span > 59 || from.getUTCFullYear() < 2000) throw new BadRequestException('Selecione um período de até 60 meses.');
    const allowed = await this.companies(client);
    if (q.companyId && !allowed.some(c => c.id === q.companyId)) throw new ForbiddenException('Empresa não autorizada.');
    if (q.groupId && !allowed.some(c => c.groupId === q.groupId)) throw new ForbiddenException('Grupo não autorizado.');
    const ids = allowed.filter(c => (!q.companyId || c.id === q.companyId) && (!q.groupId || c.groupId === q.groupId)).map(c => c.id);
    if (q.unitId) {
      const unit = await client.query('SELECT id FROM business_units WHERE id=$1 AND "companyId"=ANY($2::text[]) AND "isActive"', [q.unitId, ids]);
      if (!unit.rowCount) throw new ForbiddenException('Unidade não autorizada.');
    }
    to.setUTCMonth(to.getUTCMonth() + 1);
    return [ids, q.unitId ?? '', from.toISOString(), to.toISOString()];
  }
  // Todo alias t aponta a uma tabela com companyId/businessUnitId, sujeita também a RLS.
  private filter = `t."companyId"=ANY($1::text[]) AND ($2='' OR t."businessUnitId"=$2)`;

  summary(userId: string, q: DashboardQuery) {
    return this.run(userId, async client => {
      const params = await this.scope(client, q);
      const sales = (await client.query(`SELECT to_char(t."occurredAt",'YYYY-MM') AS month,
        coalesce(sum(t."netAmount") FILTER (WHERE t.status='COMPLETED'),0)::float8 AS revenue,
        coalesce(sum(t."totalAmount") FILTER (WHERE t.status='CANCELED'),0)::float8 AS canceled,
        count(*) FILTER (WHERE t.status='COMPLETED')::int AS orders,
        max(t."updatedAt") AS updated
        FROM sales t WHERE ${this.filter} AND t."occurredAt">=$3 AND t."occurredAt"<$4 GROUP BY 1`, params)).rows;
      const costs = (await client.query(`SELECT to_char(t."occurredAt",'YYYY-MM') AS month,
        coalesce(sum(i.quantity*i."unitCost"),0)::float8 AS cogs,
        count(*) FILTER (WHERE i."unitCost" IS NULL)::int AS "missingCosts"
        FROM sales t JOIN sale_items i ON i."saleId"=t.id AND i."companyId"=t."companyId"
        WHERE ${this.filter} AND t.status='COMPLETED' AND t."occurredAt">=$3 AND t."occurredAt"<$4 GROUP BY 1`, params)).rows;
      const fees = (await client.query(`SELECT to_char(t."occurredAt",'YYYY-MM') AS month, sum(p."feeAmount")::float8 AS fees
        FROM sales t JOIN sale_payments p ON p."saleId"=t.id AND p."companyId"=t."companyId"
        WHERE ${this.filter} AND t.status='COMPLETED' AND t."occurredAt">=$3 AND t."occurredAt"<$4 GROUP BY 1`, params)).rows;
      const expenses = (await client.query(`SELECT to_char(t."issueDate",'YYYY-MM') AS month,
        coalesce(sum(t.amount) FILTER (WHERE c.name IS DISTINCT FROM 'CMV - Insumos'),0)::float8 AS expenses,
        count(*) FILTER (WHERE t."categoryId" IS NULL)::int AS uncategorized
        FROM payables t LEFT JOIN financial_categories c ON c.id=t."categoryId" AND c."companyId"=t."companyId"
        WHERE ${this.filter} AND t.status<>'CANCELED' AND t."issueDate">=$3 AND t."issueDate"<$4 GROUP BY 1`, params)).rows;
      const incoming = (await client.query(`SELECT to_char(p."receivedAt",'YYYY-MM') AS month, sum(p.amount)::float8 AS incoming
        FROM receivables t JOIN receipts p ON p."receivableId"=t.id AND p."companyId"=t."companyId"
        WHERE ${this.filter} AND t.status<>'CANCELED' AND p."receivedAt">=$3 AND p."receivedAt"<$4 GROUP BY 1`, params)).rows;
      const outgoing = (await client.query(`SELECT to_char(p."paidAt",'YYYY-MM') AS month, sum(p.amount)::float8 AS outgoing
        FROM payables t JOIN payments p ON p."payableId"=t.id AND p."companyId"=t."companyId"
        WHERE ${this.filter} AND t.status<>'CANCELED' AND p."paidAt">=$3 AND p."paidAt"<$4 GROUP BY 1`, params)).rows;
      const purchases = (await client.query(`SELECT to_char(t."purchaseDate",'YYYY-MM') AS month,sum(t."totalAmount")::float8 AS purchases
        FROM purchases t WHERE ${this.filter} AND t."purchaseDate">=$3 AND t."purchaseDate"<$4 GROUP BY 1`, params)).rows;
      const months = new Map<string, Record<string, any>>();
      for (const d = new Date(params[2] as string); d < new Date(params[3] as string); d.setUTCMonth(d.getUTCMonth()+1)) {
        const month = d.toISOString().slice(0,7);
        months.set(month, { month, revenue: 0, canceled: 0, orders: 0, cogs: 0, missingCosts: 0, fees: 0, expenses: 0, uncategorized: 0, incoming: 0, outgoing: 0, purchases: 0 });
      }
      for (const rows of [sales,costs,fees,expenses,incoming,outgoing,purchases]) for (const row of rows) Object.assign(months.get(row.month)!, row);
      const monthly: Record<string, any>[] = [...months.values()].map(r => ({ ...r, result: r.revenue-r.fees-r.cogs-r.expenses, cash: r.incoming-r.outgoing }));
      const totals: Record<string, number> = {};
      for (const key of ['revenue','canceled','orders','cogs','missingCosts','fees','expenses','uncategorized','incoming','outgoing','purchases','result','cash']) totals[key] = monthly.reduce((sum,r) => sum+Number(r[key]),0);
      const payables = await this.titleTotals(client, params, 'payables');
      const receivables = await this.titleTotals(client, params, 'receivables');
      const updated = sales.map(r => r.updated).filter(Boolean).sort((a,b) => new Date(b).getTime()-new Date(a).getTime())[0] ?? null;
      return { monthly, totals, payables, receivables, updated, asOf: new Date().toISOString() };
    });
  }
  private titleSql(type: 'payables' | 'receivables') {
    const pay = type === 'payables';
    const amount = pay ? 't.amount' : 'coalesce(t."netAmount",t.amount)';
    return `SELECT t.id,t."companyId",t."businessUnitId",t.${pay ? '"supplierName"' : '"customerName"'} AS name,
      t.description,t."dueDate",t.status,c.name AS category,t.amount::float8 AS gross,
      ${amount}::float8 AS amount,coalesce(p.paid,0)::float8 AS paid,
      greatest(${amount}-coalesce(p.paid,0),0)::float8 AS outstanding
      FROM ${type} t LEFT JOIN financial_categories c ON c.id=t."categoryId" AND c."companyId"=t."companyId"
      LEFT JOIN (SELECT "${pay ? 'payableId' : 'receivableId'}" AS id,sum(amount) AS paid FROM ${pay ? 'payments' : 'receipts'} WHERE "${pay ? 'paidAt' : 'receivedAt'}"<=now() GROUP BY 1) p ON p.id=t.id
      WHERE ${this.filter} AND t.status<>'CANCELED' AND t."dueDate">=$3 AND t."dueDate"<$4`;
  }
  private async titleTotals(client: PoolClient, params: unknown[], type: 'payables' | 'receivables') {
    return (await client.query(`WITH titles AS (${this.titleSql(type)}) SELECT count(*)::int AS count,
      coalesce(sum(amount),0)::float8 AS total,coalesce(sum(paid),0)::float8 AS paid,
      coalesce(sum(outstanding),0)::float8 AS open,
      coalesce(sum(outstanding) FILTER (WHERE "dueDate"::date<CURRENT_DATE),0)::float8 AS overdue,
      coalesce(sum(outstanding) FILTER (WHERE "dueDate"::date BETWEEN CURRENT_DATE AND CURRENT_DATE+7),0)::float8 AS "next7"
      FROM titles`, params)).rows[0];
  }
  titles(userId: string, q: DashboardQuery) {
    return this.run(userId, async client => {
      const params = await this.scope(client, q);
      const page = Math.max(Number(q.page ?? 1),1);
      const filter = `($5='' OR name ILIKE '%'||$5||'%' OR description ILIKE '%'||$5||'%') AND
        ($6='all' OR ($6='open' AND outstanding>0) OR ($6='settled' AND outstanding=0) OR ($6='overdue' AND outstanding>0 AND "dueDate"::date<CURRENT_DATE)) AND
        ($7='' OR ($7='__none__' AND category IS NULL) OR category=$7)`;
      const values = [...params, q.search ?? '', q.status ?? 'all', q.category ?? ''];
      const base = this.titleSql(q.type ?? 'payables');
      const count = (await client.query(`WITH titles AS (${base}) SELECT count(*)::int AS count FROM titles WHERE ${filter}`,values)).rows[0].count;
      const rows = (await client.query(`WITH titles AS (${base}) SELECT * FROM titles WHERE ${filter} ORDER BY "dueDate",id LIMIT 50 OFFSET $8`,[...values,(page-1)*50])).rows;
      const categories = (await client.query(`WITH titles AS (${base}) SELECT DISTINCT category FROM titles WHERE category IS NOT NULL ORDER BY category`,params)).rows.map(r => r.category);
      return { rows, count, page, pageSize: 50, categories };
    });
  }
}
