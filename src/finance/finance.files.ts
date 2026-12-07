import { BadRequestException, Injectable } from "@nestjs/common";
import { Workbook } from "exceljs";
import { randomUUID } from "crypto";
import { DatabaseService } from "../database/database.service";
import { FinanceService } from "./finance.service";
import { cents, date, digest, normalize, text, uuid } from "./finance.utils";

export function parseCsv(input: string): string[][] {
  const first = input.replace(/^\uFEFF/, "").split(/\r?\n/)[0];
  const delimiter = first.includes(";") ? ";" : ",";
  const result: string[][] = [];
  let row: string[] = [],
    cell = "",
    quoted = false;
  const value = input.replace(/^\uFEFF/, "");
  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (ch === '"') {
      if (quoted && value[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = !quoted;
    } else if (ch === delimiter && !quoted) {
      row.push(cell);
      cell = "";
    } else if ((ch === "\n" || ch === "\r") && !quoted) {
      if (ch === "\r" && value[i + 1] === "\n") i++;
      row.push(cell);
      if (row.some((x) => x.trim())) result.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (quoted) throw new BadRequestException("CSV com aspas não fechadas.");
  row.push(cell);
  if (row.some((x) => x.trim())) result.push(row);
  return result;
}
function parsedDate(value: string) {
  const v = value.trim();
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(v)) {
    const [d, m, y] = v.split("/");
    return date(`${y}-${m}-${d}`);
  }
  return date(v.slice(0, 10));
}
function decimal(value: string) {
  let v = value.trim().replace(/R\$|\s/g, "");
  if (v.includes(",")) v = v.replace(/\./g, "").replace(",", ".");
  if (!/^-?\d+(\.\d{1,2})?$/.test(v))
    throw new BadRequestException(
      "Valor inválido; use até duas casas decimais.",
    );
  return Number(v);
}
@Injectable()
export class FinanceFiles {
  constructor(
    private db: DatabaseService,
    private finance: FinanceService,
  ) {}
  async rows(b: any) {
    if (typeof b.content !== "string" || b.content.length > 4500000)
      throw new BadRequestException("Arquivo deve ter até 3 MB.");
    const data = Buffer.from(b.content, "base64");
    const filename = text(b.filename, "Arquivo", 180).toLowerCase();
    let rows: string[][];
    if (filename.endsWith(".xlsx")) {
      const book = new Workbook();
      await book.xlsx.load(data as any);
      const sheet = book.worksheets[0];
      if (!sheet || sheet.rowCount > 1001 || sheet.columnCount > 30)
        throw new BadRequestException(
          "Use até 1.000 linhas e 30 colunas por arquivo.",
        );
      rows = [];
      sheet.eachRow((row) => {
        const cells: string[] = [];
        row.eachCell({ includeEmpty: true }, (cell, index) => {
          if (cell.type === 6)
            throw new BadRequestException(
              "Substitua fórmulas pelos seus valores antes de importar.",
            );
          const value = cell.value;
          cells[index - 1] =
            value instanceof Date
              ? value.toISOString().slice(0, 10)
              : cell.text;
        });
        rows.push(cells);
      });
    } else if (filename.endsWith(".csv"))
      rows = parseCsv(data.toString("utf8"));
    else throw new BadRequestException("Selecione um arquivo CSV ou XLSX.");
    if (rows.length < 2 || rows.length > 1001)
      throw new BadRequestException(
        "O arquivo deve conter cabeçalho e de 1 a 1.000 linhas.",
      );
    const headers = rows.shift()!.map(normalize);
    return rows.map((row, index) => ({
      line: index + 2,
      values: Object.fromEntries(
        headers.map((h, i) => [h, (row[i] ?? "").trim()]),
      ),
    }));
  }
  async previewEntries(b: any) {
    const rows = await this.rows(b),
      catalog = await this.finance.catalogs();
    const existing = new Set(
      (
        await this.db.query(
          "SELECT external_ref FROM ls_finance.entries WHERE external_ref IS NOT NULL",
        )
      ).rows.map((x) => x.external_ref),
    );
    const seen = new Set<string>();
    const result = rows.map(({ line, values: v }) => {
      try {
        const direction =
          normalize(v.tipo ?? "") === "receber"
            ? "IN"
            : normalize(v.tipo ?? "") === "pagar"
              ? "OUT"
              : null;
        if (!direction)
          throw new BadRequestException("Tipo deve ser pagar ou receber.");
        const ref = text(v.referencia, "Referência", 180);
        if (existing.has(ref) || seen.has(ref))
          throw new BadRequestException("Referência duplicada.");
        seen.add(ref);
        const category = catalog.categories.find(
          (c) =>
            normalize(c.name) === normalize(v.categoria ?? "") &&
            c.direction === direction &&
            c.active,
        );
        if (!category)
          throw new BadRequestException(
            "Categoria não encontrada para este tipo.",
          );
        const name = text(v.pessoa, "Pessoa", 160),
          person = catalog.parties.find(
            (p) => normalize(p.name) === normalize(name),
          );
        if (person && !person.active)
          throw new BadRequestException("Pessoa inativa.");
        const amount = decimal(v.valor ?? "");
        cents(amount);
        const entry = {
          direction,
          partyId: person?.id,
          partyName: name,
          categoryId: category.id,
          description: text(v.descricao, "Descrição", 250),
          amount,
          competence: parsedDate(v.competencia ?? ""),
          dueDate: parsedDate(v.vencimento ?? ""),
          estimated: ["sim", "true", "1"].includes(normalize(v.estimado ?? "")),
          externalRef: ref,
        };
        return {
          line,
          valid: true,
          entry,
          person: person ? "Existente" : "Será cadastrada",
        };
      } catch (error) {
        return {
          line,
          valid: false,
          error: error instanceof Error ? error.message : "Linha inválida",
        };
      }
    });
    return {
      rows: result,
      valid: result.filter((x) => x.valid).length,
      invalid: result.filter((x) => !x.valid).length,
    };
  }
  async importEntries(b: any) {
    const preview = await this.previewEntries(b);
    if (preview.invalid)
      throw new BadRequestException(
        "Corrija todas as linhas antes de importar.",
      );
    return this.finance.mutate(async (c) => {
      for (const row of preview.rows) {
        const entry = { ...(row as any).entry };
        const name = entry.partyName;
        delete entry.partyName;
        let person = (
          await c.query(
            "SELECT * FROM ls_finance.parties WHERE lower(name)=lower($1)",
            [name],
          )
        ).rows[0];
        const role = entry.direction === "IN" ? "CLIENT" : "SUPPLIER";
        if (!person) {
          const id = randomUUID();
          await c.query(
            "INSERT INTO ls_finance.parties(id,name,role) VALUES($1,$2,$3)",
            [id, name, role],
          );
          person = { id, role };
        } else if (person.role !== role && person.role !== "BOTH")
          await c.query(
            "UPDATE ls_finance.parties SET role='BOTH' WHERE id=$1",
            [person.id],
          );
        entry.partyId = person.id;
        await this.finance.createEntries(c, entry);
      }
      await this.finance.audit(c, "IMPORT", "entries", randomUUID(), null, {
        count: preview.valid,
        filename: b.filename,
      });
      return { count: preview.valid };
    });
  }
  async previewStatement(b: any) {
    const accountId = uuid(b.accountId);
    const account = (
      await this.db.query(
        "SELECT * FROM ls_finance.accounts WHERE id=$1 AND active",
        [accountId],
      )
    ).rows[0];
    if (!account) throw new BadRequestException("Selecione uma conta ativa.");
    let rows: any[] = [];
    if (
      typeof b.filename === "string" &&
      b.filename.toLowerCase().endsWith(".ofx")
    ) {
      if (typeof b.content !== "string" || b.content.length > 4500000)
        throw new BadRequestException("Arquivo deve ter até 3 MB.");
      const data = Buffer.from(b.content, "base64");
      let ofx = data.toString("utf8");
      if (ofx.includes("\uFFFD"))
        ofx = new TextDecoder("windows-1252").decode(data);
      if (/<!DOCTYPE|<!ENTITY/i.test(ofx))
        throw new BadRequestException(
          "Declarações externas não são permitidas.",
        );
      const chunks =
        ofx.match(
          /<STMTTRN>[\s\S]*?(?=<\/STMTTRN>|<STMTTRN>|<\/BANKTRANLIST>)/gi,
        ) ?? [];
      rows = chunks.map((chunk, index) => {
        const get = (tag: string) =>
          chunk
            .match(new RegExp("<" + tag + ">\\s*([^<\\r\\n]+)", "i"))?.[1]
            ?.trim() ?? "";
        const day = get("DTPOSTED").slice(0, 8);
        return {
          line: index + 1,
          date: day.slice(0, 4) + "-" + day.slice(4, 6) + "-" + day.slice(6, 8),
          amount: get("TRNAMT"),
          description: get("MEMO") || get("NAME") || "Movimentação bancária",
          ref: get("FITID"),
        };
      });
    } else
      rows = (await this.rows(b)).map(({ line, values: v }) => ({
        line,
        date: v.data,
        amount: v.valor,
        description: v.descricao,
        ref: v.identificador ?? "",
      }));
    if (!rows.length || rows.length > 1000)
      throw new BadRequestException(
        "Importe de 1 a 1.000 movimentações por arquivo.",
      );
    const existing = new Set(
      (
        await this.db.query(
          "SELECT fingerprint FROM ls_finance.statements WHERE account_id=$1",
          [accountId],
        )
      ).rows.map((x) => x.fingerprint),
    );
    const occurrences = new Map<string, number>();
    const seen = new Set<string>();
    const result = rows.map((row) => {
      try {
        const day = parsedDate(row.date),
          amount = cents(decimal(row.amount), false, true),
          description = text(row.description, "Descrição", 250);
        if (day < account.opening_date)
          throw new BadRequestException("Data anterior à abertura da conta.");
        const base = digest(day + ":" + amount + ":" + normalize(description));
        const occurrence = (occurrences.get(base) ?? 0) + 1;
        occurrences.set(base, occurrence);
        const fingerprint = row.ref
          ? "id:" + text(row.ref, "Identificador", 180)
          : base + ":" + occurrence;
        const duplicate = existing.has(fingerprint) || seen.has(fingerprint);
        seen.add(fingerprint);
        return {
          line: row.line,
          valid: true,
          duplicate,
          date: day,
          amount,
          description,
          fingerprint,
        };
      } catch (error) {
        return {
          line: row.line,
          valid: false,
          error: error instanceof Error ? error.message : "Linha inválida",
        };
      }
    });
    return {
      accountId,
      rows: result,
      invalid: result.filter((r) => !r.valid).length,
      newRows: result.filter((r) => r.valid && !(r as any).duplicate).length,
    };
  }
  async importStatement(b: any) {
    const preview = await this.previewStatement(b);
    if (preview.invalid)
      throw new BadRequestException(
        "Corrija as linhas inválidas antes de importar.",
      );
    return this.finance.mutate(async (c) => {
      let count = 0;
      for (const r of preview.rows as any[]) {
        if (r.duplicate) continue;
        const result = await c.query(
          "INSERT INTO ls_finance.statements(id,account_id,fingerprint,date,description,amount) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(account_id,fingerprint) DO NOTHING",
          [
            randomUUID(),
            preview.accountId,
            r.fingerprint,
            r.date,
            r.description,
            r.amount,
          ],
        );
        count += result.rowCount ?? 0;
      }
      await this.finance.audit(
        c,
        "IMPORT",
        "statements",
        preview.accountId,
        null,
        { count, filename: b.filename },
      );
      return { count };
    });
  }
  async template(statement = false) {
    const book = new Workbook(),
      sheet = book.addWorksheet(statement ? "Extrato" : "Lançamentos");
    sheet.addRow(
      statement
        ? ["data", "descricao", "valor", "identificador"]
        : [
            "referencia",
            "tipo",
            "pessoa",
            "descricao",
            "categoria",
            "valor",
            "competencia",
            "vencimento",
            "estimado",
          ],
    );
    sheet.addRow(
      statement
        ? ["2026-12-04", "Exemplo de recebimento", 100, "EXEMPLO-001"]
        : [
            "EXEMPLO-001",
            "pagar",
            "Fornecedor exemplo",
            "Compra de matéria-prima",
            "Compra de matéria-prima",
            100,
            "2026-12-01",
            "2026-12-10",
            "não",
          ],
    );
    this.style(sheet);
    return book.xlsx.writeBuffer();
  }
  style(sheet: any) {
    sheet.views = [{ state: "frozen", ySplit: 1 }];
    sheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
    sheet.getRow(1).fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF132B45" },
    };
    sheet.columns.forEach((c: any) => (c.width = 24));
    sheet.eachRow((row: any, index: number) => {
      if (index > 1)
        row.eachCell((cell: any) => {
          if (typeof cell.value === "number")
            cell.numFmt = "#,##0.00;[Red]-#,##0.00";
        });
    });
    sheet.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: sheet.rowCount, column: sheet.columnCount },
    };
  }
  async export(from: string, to: string) {
    date(from);
    date(to);
    if (from > to) throw new BadRequestException("Período inválido.");
    const data = await this.finance.data(),
      catalog = await this.finance.catalogs(),
      book = new Workbook();
    book.creator = "LS Embalagens";
    const titles = book.addWorksheet("Lançamentos");
    titles.addRow([
      "Tipo",
      "Pessoa",
      "Descrição",
      "Categoria",
      "Competência",
      "Vencimento",
      "Valor",
      "Liquidado",
      "Saldo em aberto",
      "Situação",
      "Estimado",
    ]);
    for (const e of data.entries.filter(
      (e) => e.competence >= from && e.competence <= to,
    ))
      titles.addRow([
        e.direction === "IN" ? "Receber" : "Pagar",
        e.party_name,
        e.description,
        e.category_name,
        e.competence,
        e.due_date,
        Number(e.amount) / 100,
        (Number(e.paid) + Number(e.applied)) / 100,
        Number(e.outstanding) / 100,
        e.status,
        e.estimated ? "Sim" : "Não",
      ]);
    const moves = book.addWorksheet("Movimentações");
    moves.addRow([
      "Data",
      "Conta",
      "Descrição",
      "Tipo",
      "Valor",
      "Forma",
      "Estornado",
    ]);
    for (const m of data.movements.filter(
      (m) => m.date >= from && m.date <= to,
    ))
      moves.addRow([
        m.date,
        m.account_name,
        m.description,
        m.kind,
        Number(m.amount) / 100,
        m.method,
        m.reversed_at ? "Sim" : "Não",
      ]);
    const accounts = book.addWorksheet("Contas");
    const settlements = book.addWorksheet("Baixas e encargos");
    settlements.addRow([
      "Data",
      "Pessoa",
      "Título",
      "Conta",
      "Principal",
      "Desconto",
      "Juros",
      "Multa",
      "Tarifa",
      "Retenção",
      "Estornado",
    ]);
    for (const s of data.settlements) {
      const move = data.movements.find((m) => m.id === s.movement_id),
        entry = data.entries.find((e) => e.id === s.entry_id);
      if (!move || move.date < from || move.date > to) continue;
      settlements.addRow([
        move.date,
        entry?.party_name ?? "",
        entry?.description ?? "",
        move.account_name,
        ...["principal", "discount", "interest", "fine", "fee", "withheld"].map(
          (k) => Number(s[k]) / 100,
        ),
        move.reversed_at ? "Sim" : "Não",
      ]);
    }
    const advances = book.addWorksheet("Créditos utilizados");
    advances.addRow(["Data", "Pessoa", "Título", "Crédito usado", "Estornado"]);
    for (const advance of data.advances) {
      if (advance.date < from || advance.date > to) continue;
      const entry = data.entries.find((e) => e.id === advance.entry_id);
      advances.addRow([
        advance.date,
        entry?.party_name ?? "",
        entry?.description ?? "",
        Number(advance.amount) / 100,
        advance.reversed_at ? "Sim" : "Não",
      ]);
    }
    const reconciliation = book.addWorksheet("Conciliação");
    reconciliation.addRow([
      "Data",
      "Conta",
      "Descrição do extrato",
      "Valor",
      "Valor conciliado",
    ]);
    for (const s of data.statements) {
      if (s.date < from || s.date > to) continue;
      reconciliation.addRow([
        s.date,
        catalog.accounts.find((a) => a.id === s.account_id)?.name ?? "",
        s.description,
        Number(s.amount) / 100,
        data.matches
          .filter((m) => m.statement_id === s.id)
          .reduce((sum, m) => sum + Number(m.amount), 0) / 100,
      ]);
    }
    accounts.addRow([
      "Conta",
      "Tipo",
      "Data inicial",
      "Saldo inicial",
      "Saldo atual",
    ]);
    for (const a of catalog.accounts)
      accounts.addRow([
        a.name,
        a.kind,
        a.opening_date,
        Number(a.opening_balance) / 100,
        Number(a.balance) / 100,
      ]);
    const costs = book.addWorksheet("CPV mensal");
    costs.addRow(["Mês", "Custo dos produtos vendidos", "Observação"]);
    for (const c of data.costs.filter((c) => c.month >= from && c.month <= to))
      costs.addRow([c.month, Number(c.amount) / 100, c.note]);
    const targets = book.addWorksheet("Metas");
    targets.addRow(["Mês", "Tipo", "Categoria", "Valor"]);
    for (const t of data.targets.filter(
      (t) => t.month >= from && t.month <= to,
    ))
      targets.addRow([
        t.month,
        t.kind,
        catalog.categories.find((c) => c.id === t.category_id)?.name ?? "Total",
        Number(t.amount) / 100,
      ]);
    const engine = require("../../finance-engine.js");
    const analysis = engine.analyze(data, catalog, from, to);
    const dre = book.addWorksheet("DRE gerencial");
    dre.addRow(["Conta", "Valor", "Observação"]);
    for (const [label, key] of [
      ["Receita bruta", "revenue"],
      ["Deduções", "deductions"],
      ["Receita líquida", "netRevenue"],
      ["CPV informado", "cogs"],
      ["Resultado bruto", "gross"],
      ["Despesas operacionais", "operating"],
      ["Receitas financeiras", "financialIn"],
      ["Despesas financeiras", "financialOut"],
      ["Perdas com recebíveis", "writeoff"],
      ["Resultado gerencial", "result"],
    ])
      dre.addRow([
        label,
        analysis.totals[key] / 100,
        (analysis.missingCosts.length
          ? "CPV pendente: " + analysis.missingCosts.join(", ")
          : "") +
          (analysis.unidentified
            ? " · Movimentos não identificados: " + analysis.unidentified
            : ""),
      ]);
    const performance = book.addWorksheet("Desempenho mensal");
    performance.addRow([
      "Mês",
      "Receitas",
      "Deduções",
      "CPV",
      "Despesas operacionais",
      "Receitas financeiras",
      "Despesas financeiras",
      "Perdas",
      "Resultado",
      "CPV informado",
    ]);
    for (const m of analysis.monthly)
      performance.addRow([
        m.month,
        ...[
          "revenue",
          "deductions",
          "cogs",
          "operating",
          "financialIn",
          "financialOut",
          "writeoff",
          "result",
        ].map((k) => m[k] / 100),
        m.costEntered ? "Sim" : "Não",
      ]);
    const flow = book.addWorksheet("Fluxo de caixa");
    flow.addRow([
      "Data",
      "Entradas",
      "Saídas",
      "Previsto entrar",
      "Previsto sair",
      "Saldo realizado",
      "Saldo projetado",
    ]);
    for (const row of engine.cashflow(data, catalog, from, to, "day"))
      flow.addRow([
        row.date,
        ...[
          "incoming",
          "outgoing",
          "expectedIn",
          "expectedOut",
          "balance",
          "projected",
        ].map((k) => row[k] / 100),
      ]);
    const history = book.addWorksheet("Histórico");
    history.addRow(["Data", "Ação", "Registro", "Identificador"]);
    for (const h of await this.finance.history())
      history.addRow([h.created_at, h.action, h.entity, h.entity_id]);
    book.worksheets.forEach((s) => this.style(s));
    return book.xlsx.writeBuffer();
  }
}
