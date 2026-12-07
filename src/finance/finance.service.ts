import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { randomUUID } from "crypto";
import { PoolClient } from "pg";
import { DatabaseService } from "../database/database.service";
import {
  addMonths,
  cents,
  choice,
  count,
  date,
  digest,
  month,
  number,
  text,
  today,
  uuid,
} from "./finance.utils";

const groups = [
  "REVENUE",
  "DEDUCTION",
  "OPERATING",
  "FINANCIAL_IN",
  "FINANCIAL_OUT",
  "INVENTORY",
  "PRODUCTION",
  "ASSET",
  "EQUITY",
  "LIABILITY",
  "OTHER",
];
export const defaultCategories: [string, string, string][] = [
  ["Venda de produtos", "IN", "REVENUE"],
  ["Devoluções de vendas", "OUT", "DEDUCTION"],
  ["Impostos sobre vendas", "OUT", "DEDUCTION"],
  ["Compra de matéria-prima", "OUT", "INVENTORY"],
  ["Energia da produção", "OUT", "PRODUCTION"],
  ["Salários da produção", "OUT", "PRODUCTION"],
  ["Manutenção da produção", "OUT", "PRODUCTION"],
  ["Salários administrativos", "OUT", "OPERATING"],
  ["Pró-labore", "OUT", "OPERATING"],
  ["Aluguel", "OUT", "OPERATING"],
  ["Água e telefone", "OUT", "OPERATING"],
  ["Contabilidade", "OUT", "OPERATING"],
  ["Fretes de vendas", "OUT", "OPERATING"],
  ["Despesas comerciais", "OUT", "OPERATING"],
  ["Impostos e encargos", "OUT", "OPERATING"],
  ["Outras despesas", "OUT", "OPERATING"],
  ["Juros e rendimentos", "IN", "FINANCIAL_IN"],
  ["Estorno de despesas", "IN", "OPERATING"],
  ["Juros e tarifas", "OUT", "FINANCIAL_OUT"],
  ["Aquisição de equipamentos", "OUT", "ASSET"],
  ["Aporte dos sócios", "IN", "EQUITY"],
  ["Distribuição de lucros", "OUT", "EQUITY"],
  ["Empréstimo recebido", "IN", "LIABILITY"],
  ["Amortização de empréstimo", "OUT", "LIABILITY"],
];
@Injectable()
export class FinanceService {
  constructor(private db: DatabaseService) {}
  async mutate<T>(fn: (c: PoolClient) => Promise<T>) {
    return this.db.transaction(async (c) => {
      await c.query("SELECT pg_advisory_xact_lock(7463822)");
      return fn(c);
    });
  }
  async audit(
    c: PoolClient,
    action: string,
    entity: string,
    id: string,
    before: unknown = null,
    after: unknown = null,
  ) {
    await c.query(
      "INSERT INTO ls_finance.audit(id,action,entity,entity_id,before_data,after_data) VALUES($1,$2,$3,$4,$5,$6)",
      [
        randomUUID(),
        action,
        entity,
        id,
        before === null ? null : JSON.stringify(before),
        after === null ? null : JSON.stringify(after),
      ],
    );
  }
  async one(c: PoolClient, table: string, id: string) {
    if (
      ![
        "accounts",
        "parties",
        "categories",
        "entries",
        "movements",
        "statements",
      ].includes(table)
    )
      throw new Error("Tabela inválida");
    const r = await c.query(
      `SELECT * FROM ls_finance.${table} WHERE id=$1 FOR UPDATE`,
      [uuid(id)],
    );
    if (!r.rowCount) throw new NotFoundException("Registro não encontrado.");
    return r.rows[0];
  }
  async seedCategories() {
    await this.mutate(async (c) => {
      if (
        (await c.query("SELECT 1 FROM ls_finance.categories LIMIT 1")).rowCount
      )
        return;
      for (const [name, direction, group] of defaultCategories)
        await c.query(
          "INSERT INTO ls_finance.categories(id,name,direction,group_name) VALUES($1,$2,$3,$4) ON CONFLICT(name,direction) DO NOTHING",
          [randomUUID(), name, direction, group],
        );
    });
  }
  async catalogs() {
    return this.db.transaction(async (c) => {
      const accounts = (
        await c.query(
          `SELECT a.*, (a.opening_balance+coalesce((SELECT sum(m.amount) FROM ls_finance.movements m WHERE m.account_id=a.id AND m.reversed_at IS NULL AND m.date<=$1),0))::text AS balance FROM ls_finance.accounts a ORDER BY a.name`,
          [today()],
        )
      ).rows;
      return {
        accounts,
        parties: (
          await c.query("SELECT * FROM ls_finance.parties ORDER BY name")
        ).rows,
        categories: (
          await c.query(
            "SELECT * FROM ls_finance.categories ORDER BY direction,name",
          )
        ).rows,
      };
    });
  }
  async saveCatalog(table: string, id: string | undefined, b: any) {
    return this.mutate(async (c) => {
      if (!["accounts", "parties", "categories"].includes(table))
        throw new BadRequestException();
      const previous = id ? await this.one(c, table, id) : null;
      const name = text(b.name, "Nome", 160);
      const key = id ?? randomUUID();
      let values: Record<string, unknown> = { name };
      if (table === "accounts") {
        values = {
          ...values,
          bank: typeof b.bank === "string" ? b.bank.trim().slice(0, 120) : "",
          kind: choice(
            b.kind,
            ["BANK", "CASH", "APPLICATION", "CREDIT_CARD"],
            "Tipo de conta",
          ),
          opening_date: date(b.openingDate),
          opening_balance: cents(b.openingBalance ?? 0, true, true),
        };
        if (String(values.opening_date) > today())
          throw new BadRequestException(
            "A data do saldo inicial não pode ser futura.",
          );
        if (previous) {
          const used = await c.query(
            "SELECT 1 FROM ls_finance.movements WHERE account_id=$1 UNION ALL SELECT 1 FROM ls_finance.statements WHERE account_id=$1 LIMIT 1",
            [key],
          );
          if (
            used.rowCount &&
            (previous.opening_date !== values.opening_date ||
              number(previous.opening_balance) !== values.opening_balance ||
              previous.kind !== values.kind)
          )
            throw new ConflictException(
              "A conta já possui movimentos. O tipo e o saldo inicial não podem ser alterados.",
            );
        }
      }
      if (table === "parties")
        values = {
          ...values,
          role: choice(
            b.role,
            ["CLIENT", "SUPPLIER", "BOTH"],
            "Tipo de pessoa",
          ),
        };
      if (table === "categories") {
        values = {
          ...values,
          direction: choice(b.direction, ["IN", "OUT"], "Tipo"),
          group_name: choice(b.group, groups, "Grupo da DRE"),
        };
        if (
          previous &&
          (previous.direction !== values.direction ||
            previous.group_name !== values.group_name) &&
          (
            await c.query(
              "SELECT 1 FROM ls_finance.entries WHERE category_id=$1 UNION ALL SELECT 1 FROM ls_finance.movements WHERE category_id=$1 LIMIT 1",
              [key],
            )
          ).rowCount
        )
          throw new ConflictException(
            "Categoria utilizada: crie outra para mudar a classificação.",
          );
      }
      if (b.active !== undefined) {
        if (typeof b.active !== "boolean") throw new BadRequestException();
        values.active = b.active;
      }
      const keys = Object.keys(values),
        params = Object.values(values);
      let result;
      if (previous)
        result = await c.query(
          `UPDATE ls_finance.${table} SET ${keys.map((k, i) => `${k}=$${i + 2}`).join(",")} WHERE id=$1 RETURNING *`,
          [key, ...params],
        );
      else
        result = await c.query(
          `INSERT INTO ls_finance.${table}(id,${keys.join(",")}) VALUES($1,${keys.map((_, i) => "$" + (i + 2)).join(",")}) RETURNING *`,
          [key, ...params],
        );
      await this.audit(
        c,
        previous ? "UPDATE" : "CREATE",
        table,
        key,
        previous,
        result.rows[0],
      );
      return result.rows[0];
    });
  }
  async entries(c: PoolClient, dueDate?: string) {
    return (
      await c.query(`SELECT e.*,p.name AS party_name,c.name AS category_name,c.group_name,
  coalesce(s.paid,0)::text AS paid,coalesce(a.applied,0)::text AS applied,coalesce(w.written_off,0)::text AS written_off,
  greatest(e.amount-coalesce(s.paid,0)-coalesce(a.applied,0)-coalesce(w.written_off,0),0)::text AS outstanding
  FROM ls_finance.entries e JOIN ls_finance.parties p ON p.id=e.party_id JOIN ls_finance.categories c ON c.id=e.category_id
  LEFT JOIN (SELECT s.entry_id,sum(s.principal) paid FROM ls_finance.settlements s JOIN ls_finance.movements m ON m.id=s.movement_id WHERE m.reversed_at IS NULL GROUP BY s.entry_id)s ON s.entry_id=e.id
  LEFT JOIN (SELECT entry_id,sum(amount) applied FROM ls_finance.advance_applications WHERE reversed_at IS NULL GROUP BY entry_id)a ON a.entry_id=e.id
  LEFT JOIN (SELECT entry_id,sum(amount) written_off FROM ls_finance.entry_events WHERE kind='WRITE_OFF' GROUP BY entry_id)w ON w.entry_id=e.id
  ${dueDate ? "WHERE e.due_date=$1 AND e.status='OPEN'" : ""}
  ORDER BY e.due_date,e.created_at`, dueDate ? [dueDate] : [])
    ).rows;
  }
  async entryData(c: PoolClient, b: any) {
    const direction = choice(b.direction, ["IN", "OUT"], "Tipo");
    const party = await this.one(c, "parties", b.partyId),
      category = await this.one(c, "categories", b.categoryId);
    if (!party.active || !category.active || category.direction !== direction)
      throw new BadRequestException(
        "Pessoa ou categoria incompatível/inativa.",
      );
    if (
      party.role !== "BOTH" &&
      party.role !== (direction === "IN" ? "CLIENT" : "SUPPLIER")
    )
      throw new BadRequestException(
        "Cadastre a pessoa como cliente e fornecedor para usar nas duas operações.",
      );
    if (b.estimated !== undefined && typeof b.estimated !== "boolean")
      throw new BadRequestException("Previsão inválida.");
    return {
      direction,
      party_id: party.id,
      category_id: category.id,
      description: text(b.description, "Descrição", 250),
      amount: cents(b.amount),
      competence: date(b.competence),
      due_date: date(b.dueDate),
      estimated: b.estimated ?? false,
    };
  }
  async insertEntry(c: PoolClient, data: Record<string, unknown>) {
    const id = randomUUID(),
      keys = Object.keys(data);
    await c.query(
      `INSERT INTO ls_finance.entries(id,${keys.join(",")}) VALUES($1,${keys.map((_, i) => "$" + (i + 2)).join(",")})`,
      [id, ...Object.values(data)],
    );
    return id;
  }
  async createEntries(c: PoolClient, b: any) {
    const base = await this.entryData(c, b),
      installments = count(b.installments),
      repeat = count(b.repeat),
      adjustment = Number(b.annualAdjustment ?? 0);
    if (installments > 1 && repeat > 1)
      throw new BadRequestException("Escolha parcelamento ou recorrência.");
    if (!Number.isFinite(adjustment) || adjustment < 0 || adjustment > 100)
      throw new BadRequestException("Reajuste deve estar entre 0% e 100%.");
    const n = Math.max(installments, repeat),
      series = n > 1 ? randomUUID() : null,
      ids: string[] = [];
    if (base.amount < installments)
      throw new BadRequestException(
        "O total precisa permitir ao menos um centavo por parcela.",
      );
    for (let i = 0; i < n; i++) {
      const amount =
        installments > 1
          ? Math.floor(base.amount / n) + (i < base.amount % n ? 1 : 0)
          : Math.round(
              base.amount * Math.pow(1 + adjustment / 100, Math.floor(i / 12)),
            );
      if (amount > 9000000000000)
        throw new BadRequestException("Valor após reajuste excede o limite.");
      const id = await this.insertEntry(c, {
        ...base,
        amount,
        competence:
          repeat > 1 ? addMonths(base.competence, i) : base.competence,
        due_date: addMonths(base.due_date, i),
        series_id: series,
        installment: i + 1,
        installment_count: n,
        external_ref: b.externalRef
          ? text(b.externalRef, "Referência", 180) +
            (n > 1 ? ":" + (i + 1) : "")
          : null,
      });
      ids.push(id);
    }
    await this.audit(c, "CREATE", "entries", ids[0], null, {
      ...base,
      count: n,
      ids,
    });
    return { ids };
  }
  create(b: any) {
    return this.mutate((c) => this.createEntries(c, b));
  }
  updateEntry(id: string, b: any) {
    return this.mutate(async (c) => {
      const original = await this.one(c, "entries", id);
      const state = (await this.entries(c)).find((e) => e.id === id)!;
      if (original.status !== "OPEN" || number(state.outstanding) === 0)
        throw new ConflictException(
          "Lançamento encerrado. Corrija a baixa por estorno.",
        );
      const next = await this.entryData(c, b);
      const consumed =
        number(state.paid) + number(state.applied) + number(state.written_off);
      if (consumed > 0 && next.estimated)
        throw new ConflictException(
          "Um título com liquidação não pode voltar a ser estimado.",
        );
      if (next.amount < consumed)
        throw new ConflictException(
          "O valor não pode ser inferior ao já liquidado.",
        );
      if (
        consumed > 0 &&
        (next.direction !== original.direction ||
          next.party_id !== original.party_id)
      )
        throw new ConflictException(
          "Não altere pessoa ou tipo após uma liquidação.",
        );
      await c.query(
        "UPDATE ls_finance.entries SET description=$2,amount=$3,competence=$4,due_date=$5,estimated=$6,category_id=$7,party_id=$8,direction=$9,updated_at=now() WHERE id=$1",
        [
          id,
          next.description,
          next.amount,
          next.competence,
          next.due_date,
          next.estimated,
          next.category_id,
          next.party_id,
          next.direction,
        ],
      );
      await this.audit(c, "UPDATE", "entries", id, original, next);
      return { ok: true };
    });
  }
  async validAccount(c: PoolClient, id: string, day: string) {
    const account = await this.one(c, "accounts", id);
    if (!account.active || day < account.opening_date || day > today())
      throw new BadRequestException(
        "Confira a conta e a data: a movimentação deve estar entre a abertura e hoje.",
      );
    return account;
  }
  async insertMovement(c: PoolClient, b: Record<string, unknown>) {
    const id = randomUUID(),
      keys = Object.keys(b);
    await c.query(
      `INSERT INTO ls_finance.movements(id,${keys.join(",")}) VALUES($1,${keys.map((_, i) => "$" + (i + 2)).join(",")})`,
      [id, ...Object.values(b)],
    );
    return id;
  }
  async settleIn(c: PoolClient, b: any) {
    const day = date(b.date);
    await this.validAccount(c, b.accountId, day);
    const method = choice(
      b.method,
      ["PIX", "BOLETO", "TRANSFER", "CASH", "CARD", "CHECK"],
      "Forma de pagamento",
    );
    if (
      !Array.isArray(b.allocations) ||
      !b.allocations.length ||
      b.allocations.length > 120
    )
      throw new BadRequestException("Selecione de 1 a 120 títulos.");
    const all = await this.entries(c),
      used = new Set<string>();
    let direction = "";
    let cash = 0;
    const values: any[] = [];
    for (const a of b.allocations) {
      const id = uuid(a.entryId);
      if (used.has(id)) throw new BadRequestException("Título repetido.");
      used.add(id);
      const e = all.find((x) => x.id === id);
      if (!e || e.status !== "OPEN" || e.estimated)
        throw new BadRequestException(
          "Título inválido, encerrado ou ainda estimado.",
        );
      if (direction && direction !== e.direction)
        throw new BadRequestException("Agrupe apenas títulos do mesmo tipo.");
      direction = e.direction;
      const principal = cents(a.amount),
        discount = cents(a.discount ?? 0, true),
        interest = cents(a.interest ?? 0, true),
        fine = cents(a.fine ?? 0, true),
        fee = cents(a.fee ?? 0, true),
        withheld = cents(a.withheld ?? 0, true);
      if (principal > number(e.outstanding) || discount + withheld > principal)
        throw new BadRequestException(
          "Confira o saldo, desconto e retenção do título.",
        );
      const actual =
        principal -
        discount -
        withheld +
        interest +
        fine +
        (direction === "IN" ? -fee : fee);
      if (actual <= 0)
        throw new BadRequestException(
          "O valor movimentado precisa ser positivo.",
        );
      cash += actual;
      values.push({
        entry: e,
        principal,
        discount,
        interest,
        fine,
        fee,
        withheld,
      });
    }
    const movement = await this.insertMovement(c, {
      account_id: b.accountId,
      amount: direction === "IN" ? cash : -cash,
      date: day,
      description:
        typeof b.description === "string" && b.description.trim()
          ? text(b.description)
          : `Liquidação de ${values.length} título(s)`,
      kind: "SETTLEMENT",
      method,
    });
    for (const v of values)
      await c.query(
        "INSERT INTO ls_finance.settlements(id,movement_id,entry_id,principal,discount,interest,fine,fee,withheld) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)",
        [
          randomUUID(),
          movement,
          v.entry.id,
          v.principal,
          v.discount,
          v.interest,
          v.fine,
          v.fee,
          v.withheld,
        ],
      );
    await this.audit(c, "SETTLE", "movements", movement, null, {
      date: day,
      cash,
      direction,
      allocations: values.map(({ entry, ...rest }) => ({
        entryId: entry.id,
        ...rest,
      })),
    });
    return { id: movement, cash };
  }
  settle(b: any) {
    return this.mutate((c) => this.settleIn(c, b));
  }
  reverse(id: string, b: any) {
    return this.mutate(async (c) => {
      const m = await this.one(c, "movements", id);
      const reason = text(b.reason, "Motivo");
      if (m.reversed_at)
        throw new ConflictException("Movimentação já estornada.");
      const linked = m.transfer_id
        ? (
            await c.query(
              "SELECT * FROM ls_finance.movements WHERE transfer_id=$1",
              [m.transfer_id],
            )
          ).rows
        : [m];
      for (const move of linked) {
        if (
          (
            await c.query(
              "SELECT 1 FROM ls_finance.matches WHERE movement_id=$1",
              [move.id],
            )
          ).rowCount
        )
          throw new ConflictException(
            "Desfaça a conciliação antes de estornar.",
          );
        if (
          (
            await c.query(
              "SELECT 1 FROM ls_finance.advance_applications WHERE movement_id=$1 AND reversed_at IS NULL",
              [move.id],
            )
          ).rowCount
        )
          throw new ConflictException(
            "Desfaça a utilização do adiantamento antes de estornar.",
          );
        if (
          (
            await c.query(
              "SELECT 1 FROM ls_finance.movements WHERE original_id=$1 AND reversed_at IS NULL",
              [move.id],
            )
          ).rowCount
        )
          throw new ConflictException("Estorne a devolução vinculada antes.");
        if (
          (
            await c.query(
              `SELECT 1 FROM ls_finance.settlements s JOIN ls_finance.entries e ON e.id=s.entry_id WHERE s.movement_id=$1 AND e.status<>'OPEN'`,
              [move.id],
            )
          ).rowCount
        )
          throw new ConflictException(
            "O título foi renegociado ou baixado como perda. Não é possível reabrir esta baixa.",
          );
      }
      for (const move of linked) {
        await c.query(
          "UPDATE ls_finance.movements SET reversed_at=now() WHERE id=$1",
          [move.id],
        );
        await this.audit(c, "REVERSE", "movements", move.id, move, { reason });
      }
      return { ok: true };
    });
  }
  transfer(b: any) {
    return this.mutate(async (c) => {
      const day = date(b.date),
        amount = cents(b.amount);
      await this.validAccount(c, b.from, day);
      await this.validAccount(c, b.to, day);
      if (b.from === b.to)
        throw new BadRequestException("Escolha contas diferentes.");
      const transfer = randomUUID();
      for (const [account, value] of [
        [b.from, -amount],
        [b.to, amount],
      ])
        await this.insertMovement(c, {
          account_id: account,
          amount: value,
          date: day,
          description: text(b.description || "Transferência entre contas"),
          kind: "TRANSFER",
          transfer_id: transfer,
        });
      await this.audit(c, "TRANSFER", "movements", transfer, null, b);
      return { id: transfer };
    });
  }
  advance(b: any) {
    return this.mutate(async (c) => {
      const day = date(b.date);
      await this.validAccount(c, b.accountId, day);
      const party = await this.one(c, "parties", b.partyId);
      const direction = choice(b.direction, ["IN", "OUT"], "Tipo");
      const amount = cents(b.amount);
      if (!party.active) throw new BadRequestException("Pessoa inativa.");
      const id = await this.insertMovement(c, {
        account_id: b.accountId,
        amount: direction === "IN" ? amount : -amount,
        date: day,
        description: text(b.description || "Adiantamento"),
        kind: "ADVANCE",
        party_id: party.id,
        method: choice(
          b.method,
          ["PIX", "BOLETO", "TRANSFER", "CASH", "CARD", "CHECK"],
          "Forma",
        ),
      });
      await this.audit(c, "ADVANCE", "movements", id, null, b);
      return { id };
    });
  }
  applyAdvance(b: any) {
    return this.mutate(async (c) => {
      const m = await this.one(c, "movements", b.advanceId),
        e = (await this.entries(c)).find((e) => e.id === uuid(b.entryId));
      const amount = cents(b.amount),
        day = date(b.date);
      if (
        !e ||
        e.status !== "OPEN" ||
        e.estimated ||
        m.kind !== "ADVANCE" ||
        m.reversed_at ||
        m.party_id !== e.party_id ||
        number(m.amount) > 0 !== (e.direction === "IN")
      )
        throw new BadRequestException("Adiantamento e título incompatíveis.");
      const used = number(
        (
          await c.query(
            "SELECT coalesce(sum(amount),0) AS total FROM ls_finance.advance_applications WHERE movement_id=$1 AND reversed_at IS NULL",
            [m.id],
          )
        ).rows[0].total,
      );
      if (
        amount > Math.abs(number(m.amount)) - used ||
        amount > number(e.outstanding) ||
        day < m.date ||
        day > today()
      )
        throw new BadRequestException(
          "Valor ou data fora do saldo disponível.",
        );
      const id = randomUUID();
      await c.query(
        "INSERT INTO ls_finance.advance_applications(id,movement_id,entry_id,amount,date) VALUES($1,$2,$3,$4,$5)",
        [id, m.id, e.id, amount, day],
      );
      await this.audit(c, "APPLY_ADVANCE", "advance_applications", id, null, b);
      return { id };
    });
  }
  reverseAdvance(id: string, b: any) {
    return this.mutate(async (c) => {
      text(b.reason, "Motivo");
      const r = await c.query(
        `UPDATE ls_finance.advance_applications a SET reversed_at=now() FROM ls_finance.entries e WHERE a.id=$1 AND a.entry_id=e.id AND a.reversed_at IS NULL AND e.status='OPEN' RETURNING a.*`,
        [uuid(id)],
      );
      if (!r.rowCount)
        throw new ConflictException(
          "Utilização já desfeita ou título encerrado.",
        );
      await this.audit(
        c,
        "REVERSE_ADVANCE",
        "advance_applications",
        id,
        r.rows[0],
        b,
      );
      return { ok: true };
    });
  }
  entryAction(id: string, b: any) {
    return this.mutate(async (c) => {
      const e = (await this.entries(c)).find((e) => e.id === uuid(id));
      if (!e) throw new NotFoundException();
      const action = choice(
          b.action,
          ["CANCEL", "WRITE_OFF", "COLLECTION", "RENEGOTIATE"],
          "Ação",
        ),
        reason = text(b.reason, "Motivo");
      if (e.status !== "OPEN") throw new ConflictException("Título encerrado.");
      if (action === "CANCEL") {
        if (number(e.paid) + number(e.applied) > 0)
          throw new ConflictException(
            "Estorne as liquidações antes de cancelar.",
          );
        await c.query(
          "UPDATE ls_finance.entries SET status='CANCELED',updated_at=now() WHERE id=$1",
          [id],
        );
      }
      if (action === "COLLECTION" || action === "WRITE_OFF") {
        const day = date(b.date ?? today());
        if (day > today())
          throw new BadRequestException("A data não pode ser futura.");
        const amount = action === "WRITE_OFF" ? number(e.outstanding) : 0;
        if (action === "WRITE_OFF" && (!amount || e.estimated))
          throw new BadRequestException("Sem saldo confirmado para baixa.");
        await c.query(
          "INSERT INTO ls_finance.entry_events(id,entry_id,kind,amount,date,note,next_date) VALUES($1,$2,$3,$4,$5,$6,$7)",
          [
            randomUUID(),
            id,
            action,
            amount,
            day,
            reason,
            b.nextDate ? date(b.nextDate) : null,
          ],
        );
        if (action === "WRITE_OFF")
          await c.query(
            "UPDATE ls_finance.entries SET status='LOST',updated_at=now() WHERE id=$1",
            [id],
          );
      }
      if (action === "RENEGOTIATE") {
        if (e.estimated || number(e.outstanding) <= 0)
          throw new BadRequestException(
            "Confirme o título antes de renegociar.",
          );
        const n = count(b.installments),
          due = date(b.dueDate),
          total = number(e.outstanding),
          series = randomUUID();
        if (total < n)
          throw new BadRequestException(
            "Quantidade de parcelas maior que o saldo em centavos.",
          );
        await c.query(
          "UPDATE ls_finance.entries SET status='RENEGOTIATED',updated_at=now() WHERE id=$1",
          [id],
        );
        for (let i = 0; i < n; i++)
          await this.insertEntry(c, {
            direction: e.direction,
            party_id: e.party_id,
            category_id: e.category_id,
            description: "Renegociação: " + e.description,
            amount: Math.floor(total / n) + (i < total % n ? 1 : 0),
            competence: e.competence,
            due_date: addMonths(due, i),
            recognize_result: false,
            source_id: id,
            series_id: series,
            installment: i + 1,
            installment_count: n,
          });
      }
      await this.audit(c, action, "entries", id, e, b);
      return { ok: true };
    });
  }
  refund(b: any) {
    return this.mutate(async (c) => {
      const original = await this.one(c, "movements", b.originalId);
      if (original.kind !== "SETTLEMENT" || original.reversed_at)
        throw new BadRequestException("Selecione uma liquidação válida.");
      const day = date(b.date),
        amount = cents(b.amount);
      await this.validAccount(c, b.accountId, day);
      if (day < original.date)
        throw new BadRequestException(
          "A devolução deve ocorrer após a liquidação.",
        );
      const prior = number(
        (
          await c.query(
            "SELECT coalesce(sum(abs(amount)),0) total FROM ls_finance.movements WHERE original_id=$1 AND reversed_at IS NULL",
            [original.id],
          )
        ).rows[0].total,
      );
      if (amount + prior > Math.abs(number(original.amount)))
        throw new BadRequestException("Devolução acima do valor movimentado.");
      const category = await this.one(c, "categories", b.categoryId);
      const sign = number(original.amount) > 0 ? -1 : 1;
      if (category.direction !== (sign > 0 ? "IN" : "OUT") || !category.active)
        throw new BadRequestException(
          "Categoria incompatível com a devolução.",
        );
      const id = await this.insertMovement(c, {
        account_id: b.accountId,
        amount: amount * sign,
        date: day,
        description: text(b.description, "Motivo"),
        kind: "REFUND",
        original_id: original.id,
        category_id: category.id,
      });
      await this.audit(c, "REFUND", "movements", id, null, b);
      return { id };
    });
  }
  loan(b: any) {
    return this.mutate(async (c) => {
      const amount = cents(b.amount),
        interest = cents(b.interest ?? 0, true),
        n = count(b.installments),
        day = date(b.date),
        due = date(b.dueDate);
      if (due < day)
        throw new BadRequestException(
          "O primeiro vencimento não pode ser anterior ao crédito.",
        );
      await this.validAccount(c, b.accountId, day);
      const party = await this.one(c, "parties", b.partyId);
      if (!party.active || party.role === "CLIENT")
        throw new BadRequestException(
          "Cadastre o banco como fornecedor ou ambos.",
        );
      const categories = (
        await c.query(
          "SELECT * FROM ls_finance.categories WHERE active AND (name=ANY($1::text[]) OR group_name IN ('LIABILITY','FINANCIAL_OUT')) ORDER BY name",
          [
            [
              "Empréstimo recebido",
              "Amortização de empréstimo",
              "Juros e tarifas",
            ],
          ],
        )
      ).rows;
      const cat = (name: string) => {
        const direction = name === "Empréstimo recebido" ? "IN" : "OUT";
        const group =
          name === "Juros e tarifas" ? "FINANCIAL_OUT" : "LIABILITY";
        const v =
          categories.find(
            (c) =>
              c.name === name &&
              c.direction === direction &&
              c.group_name === group,
          ) ??
          categories.find(
            (c) => c.direction === direction && c.group_name === group,
          );
        if (!v)
          throw new BadRequestException(
            "Categoria padrão de empréstimos não encontrada.",
          );
        return v.id;
      };
      const id = await this.insertMovement(c, {
        account_id: b.accountId,
        amount,
        date: day,
        description: text(b.description || "Empréstimo recebido"),
        kind: "ADJUSTMENT",
        party_id: party.id,
        category_id: cat("Empréstimo recebido"),
      });
      await this.createEntries(c, {
        direction: "OUT",
        partyId: party.id,
        categoryId: cat("Amortização de empréstimo"),
        description: "Amortização: " + (b.description || "Empréstimo"),
        amount: amount / 100,
        competence: day,
        dueDate: due,
        installments: n,
      });
      if (interest > 0) {
        const series = randomUUID();
        for (let i = 0; i < n; i++) {
          const allocated =
            Math.floor(interest / n) + (i < interest % n ? 1 : 0);
          if (allocated === 0) continue;
          await this.insertEntry(c, {
            direction: "OUT",
            party_id: party.id,
            category_id: cat("Juros e tarifas"),
            description: "Juros: " + (b.description || "Empréstimo"),
            amount: allocated,
            competence: addMonths(due, i),
            due_date: addMonths(due, i),
            series_id: series,
            installment: i + 1,
            installment_count: n,
          });
        }
      }
      await this.audit(c, "LOAN", "movements", id, null, b);
      return { id };
    });
  }
  saveCost(b: any) {
    return this.mutate(async (c) => {
      const m = month(b.month),
        amount = cents(b.amount, true),
        note = typeof b.note === "string" ? b.note.slice(0, 500) : "";
      const old =
        (
          await c.query(
            "SELECT * FROM ls_finance.monthly_costs WHERE month=$1",
            [m],
          )
        ).rows[0] ?? null;
      await c.query(
        "INSERT INTO ls_finance.monthly_costs(month,amount,note) VALUES($1,$2,$3) ON CONFLICT(month) DO UPDATE SET amount=$2,note=$3",
        [m, amount, note],
      );
      await this.audit(c, "COST", "monthly_costs", m, old, b);
      return { ok: true };
    });
  }
  saveTarget(b: any) {
    return this.mutate(async (c) => {
      const m = month(b.month),
        amount = cents(b.amount, true),
        kind = choice(b.kind, ["REVENUE", "EXPENSE"], "Tipo de meta");
      const categoryId = b.categoryId ? uuid(b.categoryId) : null;
      if (categoryId) {
        const cat = await this.one(c, "categories", categoryId);
        if (
          cat.direction !== (kind === "REVENUE" ? "IN" : "OUT") ||
          !cat.active
        )
          throw new BadRequestException("Categoria incompatível com a meta.");
      }
      const old = (
        await c.query(
          "SELECT * FROM ls_finance.targets WHERE month=$1 AND kind=$2 AND category_id IS NOT DISTINCT FROM $3::uuid",
          [m, kind, categoryId],
        )
      ).rows[0];
      const id = old?.id ?? randomUUID();
      if (old)
        await c.query("UPDATE ls_finance.targets SET amount=$2 WHERE id=$1", [
          id,
          amount,
        ]);
      else
        await c.query(
          "INSERT INTO ls_finance.targets(id,month,category_id,kind,amount) VALUES($1,$2,$3,$4,$5)",
          [id, m, categoryId, kind, amount],
        );
      await this.audit(c, "TARGET", "targets", id, old ?? null, b);
      return { id };
    });
  }
  async data() {
    return this.db.transaction(async (c) => {
      await c.query(
        "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY",
      );
      return {
        entries: await this.entries(c),
        movements: (
          await c.query(
            "SELECT m.*,a.name AS account_name,c.group_name,c.name AS category_name FROM ls_finance.movements m JOIN ls_finance.accounts a ON a.id=m.account_id LEFT JOIN ls_finance.categories c ON c.id=m.category_id ORDER BY m.date DESC,m.created_at DESC",
          )
        ).rows,
        settlements: (await c.query("SELECT * FROM ls_finance.settlements"))
          .rows,
        advances: (
          await c.query("SELECT * FROM ls_finance.advance_applications")
        ).rows,
        events: (
          await c.query(
            "SELECT * FROM ls_finance.entry_events ORDER BY created_at DESC",
          )
        ).rows,
        costs: (
          await c.query("SELECT * FROM ls_finance.monthly_costs ORDER BY month")
        ).rows,
        targets: (
          await c.query("SELECT * FROM ls_finance.targets ORDER BY month")
        ).rows,
        statements: (
          await c.query(
            "SELECT * FROM ls_finance.statements ORDER BY date DESC,created_at DESC",
          )
        ).rows,
        matches: (await c.query("SELECT * FROM ls_finance.matches")).rows,
        backup:
          (
            await c.query(
              "SELECT completed_at,destination FROM ls_finance.backup_runs ORDER BY completed_at DESC LIMIT 1",
            )
          ).rows[0] ?? null,
        today: today(),
      };
    });
  }
  match(b: any) {
    return this.mutate(async (c) => {
      const statement = await this.one(c, "statements", b.statementId);
      if (
        !Array.isArray(b.movements) ||
        !b.movements.length ||
        b.movements.length > 120
      )
        throw new BadRequestException("Selecione as movimentações.");
      const used = number(
        (
          await c.query(
            "SELECT coalesce(sum(amount),0) total FROM ls_finance.matches WHERE statement_id=$1",
            [statement.id],
          )
        ).rows[0].total,
      );
      let total = 0;
      const rows: any[] = [];
      const ids = new Set<string>();
      for (const allocation of b.movements) {
        const m = await this.one(c, "movements", allocation.id);
        if (ids.has(m.id))
          throw new BadRequestException("Movimentação repetida.");
        ids.add(m.id);
        if (
          m.account_id !== statement.account_id ||
          m.reversed_at ||
          Math.sign(number(m.amount)) !== Math.sign(number(statement.amount))
        )
          throw new BadRequestException(
            "Movimentação incompatível com o extrato.",
          );
        const assigned = number(
          (
            await c.query(
              "SELECT coalesce(sum(amount),0) total FROM ls_finance.matches WHERE movement_id=$1",
              [m.id],
            )
          ).rows[0].total,
        );
        const amount = cents(allocation.amount);
        if (amount > Math.abs(number(m.amount)) - assigned)
          throw new BadRequestException(
            "Movimentação já conciliada ou valor acima do disponível.",
          );
        total += amount;
        rows.push({ m, amount });
      }
      if (total > Math.abs(number(statement.amount)) - used)
        throw new BadRequestException("Conciliação acima do valor do extrato.");
      for (const { m, amount } of rows)
        await c.query(
          "INSERT INTO ls_finance.matches(id,statement_id,movement_id,amount) VALUES($1,$2,$3,$4) ON CONFLICT(statement_id,movement_id) DO UPDATE SET amount=ls_finance.matches.amount+excluded.amount",
          [randomUUID(), statement.id, m.id, amount],
        );
      await this.audit(c, "MATCH", "statements", statement.id, null, b);
      return { ok: true };
    });
  }
  unmatch(id: string) {
    return this.mutate(async (c) => {
      const rows = (
        await c.query(
          "DELETE FROM ls_finance.matches WHERE statement_id=$1 RETURNING *",
          [uuid(id)],
        )
      ).rows;
      await this.audit(c, "UNMATCH", "statements", id, rows);
      return { ok: true };
    });
  }
  recordStatement(id: string, b: any) {
    return this.mutate(async (c) => {
      const s = await this.one(c, "statements", id);
      if (
        (
          await c.query(
            "SELECT 1 FROM ls_finance.matches WHERE statement_id=$1",
            [s.id],
          )
        ).rowCount
      )
        throw new ConflictException(
          "O extrato já possui vínculos. Concilie o saldo restante com movimentos existentes.",
        );
      let category;
      if (b.pending === true) {
        const direction = number(s.amount) > 0 ? "IN" : "OUT";
        const found = await c.query(
          "INSERT INTO ls_finance.categories(id,name,direction,group_name) VALUES($1,'Movimentação a identificar',$2,'OTHER') ON CONFLICT(name,direction) DO UPDATE SET active=true RETURNING *",
          [randomUUID(), direction],
        );
        category = found.rows[0];
        if (category.group_name !== "OTHER")
          throw new ConflictException(
            "A categoria de movimentos a identificar deve ficar fora da DRE.",
          );
      } else category = await this.one(c, "categories", b.categoryId);
      if (
        !category.active ||
        category.direction !== (number(s.amount) > 0 ? "IN" : "OUT") ||
        b.accountId !== s.account_id ||
        date(b.date) !== s.date ||
        cents(b.amount) !== Math.abs(number(s.amount))
      )
        throw new BadRequestException(
          "Mantenha a conta, a data e o valor do extrato e selecione uma categoria compatível.",
        );
      await this.validAccount(c, s.account_id, s.date);
      const movement = await this.insertMovement(c, {
        account_id: s.account_id,
        amount: number(s.amount),
        date: s.date,
        description: text(b.description),
        kind: "ADJUSTMENT",
        category_id: category.id,
      });
      await c.query(
        "INSERT INTO ls_finance.matches(id,statement_id,movement_id,amount) VALUES($1,$2,$3,$4)",
        [randomUUID(), id, movement, Math.abs(number(s.amount))],
      );
      await this.audit(c, "RECORD_STATEMENT", "statements", id, s, {
        movement,
        ...b,
      });
      return { id: movement };
    });
  }
  adjustment(b: any) {
    return this.mutate(async (c) => {
      const day = date(b.date);
      await this.validAccount(c, b.accountId, day);
      const category = await this.one(c, "categories", b.categoryId),
        amount = cents(b.amount);
      if (!category.active) throw new BadRequestException("Categoria inativa.");
      const id = await this.insertMovement(c, {
        account_id: b.accountId,
        amount: category.direction === "IN" ? amount : -amount,
        date: day,
        description: text(b.description),
        kind: "ADJUSTMENT",
        category_id: category.id,
      });
      await this.audit(c, "ADJUSTMENT", "movements", id, null, b);
      return { id };
    });
  }
  async history() {
    return (
      await this.db.query(
        "SELECT id,action,entity,entity_id,created_at,before_data,after_data FROM ls_finance.audit ORDER BY created_at DESC LIMIT 500",
      )
    ).rows;
  }
  classifyMovement(id: string, b: any) {
    return this.mutate(async (c) => {
      const movement = await this.one(c, "movements", id),
        category = await this.one(c, "categories", b.categoryId);
      if (
        movement.reversed_at ||
        movement.kind !== "ADJUSTMENT" ||
        !category.active ||
        category.direction !== (number(movement.amount) > 0 ? "IN" : "OUT")
      )
        throw new BadRequestException(
          "Movimentação ou categoria incompatível.",
        );
      const reason = text(b.reason, "Motivo");
      await c.query(
        "UPDATE ls_finance.movements SET category_id=$2 WHERE id=$1",
        [movement.id, category.id],
      );
      await this.audit(c, "CLASSIFY", "movements", id, movement, {
        categoryId: category.id,
        reason,
      });
      return { ok: true };
    });
  }
}
