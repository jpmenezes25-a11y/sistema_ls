const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawn } = require("node:child_process");
const { Client } = require("pg");
const { Workbook } = require("exceljs");
const engine = require("../finance-engine");
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
async function main() {
  // Uma transferência interna não cria dinheiro; compromissos futuros alteram só a projeção.
  const fixtureCatalog = {
    categories: [],
    accounts: [
      {
        id: "bank",
        kind: "BANK",
        opening_date: "2026-12-01",
        opening_balance: 100000,
        balance: 90000,
      },
      {
        id: "cash",
        kind: "CASH",
        opening_date: "2026-12-01",
        opening_balance: 10000,
        balance: 20000,
      },
    ],
  };
  const fixtureData = {
    today: "2026-12-04",
    entries: [
      {
        status: "OPEN",
        direction: "IN",
        due_date: "2026-12-05",
        outstanding: 20000,
      },
      {
        status: "OPEN",
        direction: "OUT",
        due_date: "2026-12-06",
        outstanding: 5000,
      },
    ],
    movements: [
      {
        kind: "TRANSFER",
        transfer_id: "transfer",
        account_id: "bank",
        amount: -10000,
        date: "2026-12-03",
      },
      {
        kind: "TRANSFER",
        transfer_id: "transfer",
        account_id: "cash",
        amount: 10000,
        date: "2026-12-03",
      },
    ],
  };
  const forecast = engine.cashflow(
    fixtureData,
    fixtureCatalog,
    "2026-12-01",
    "2026-12-08",
  );
  assert.equal(forecast.find((r) => r.date === "2026-12-03").balance, 110000);
  assert.equal(forecast.find((r) => r.date === "2026-12-05").projected, 130000);
  assert.equal(forecast.at(-1).projected, 125000);
  assert.equal(
    forecast.reduce((s, r) => s + r.incoming + r.outgoing, 0),
    0,
  );
  const adminUrl =
      process.env.TEST_DATABASE_ADMIN_URL ||
      "postgresql://postgres:local-postgres-password@127.0.0.1:5433/bpo",
    admin = new Client({ connectionString: adminUrl });
  await admin.connect();
  const database = "ls_test_" + Date.now();
  assert.match(database, /^ls_test_\d+$/);
  await admin.query('CREATE DATABASE "' + database + '"');
  const dbUrl = new URL(adminUrl);
  dbUrl.pathname = "/" + database;
  const db = new Client({ connectionString: dbUrl.toString() });
  await db.connect();
  let child;
  let checks = 0;
  try {
    for (const file of fs
      .readdirSync(path.join(__dirname, "../supabase/migrations"))
      .filter((n) => n.endsWith(".sql"))
      .sort())
      await db.query(
        fs.readFileSync(
          path.join(__dirname, "../supabase/migrations", file),
          "utf8",
        ),
      );
    const url = "http://127.0.0.1:" + (process.env.TEST_API_PORT || 3001),
      appUrl = new URL(dbUrl);
    appUrl.username = "bpo_app";
    appUrl.password = "local-bpo-password";
    child = spawn(process.execPath, ["dist/main"], {
      cwd: path.join(__dirname, ".."),
      env: {
        ...process.env,
        DATABASE_URL: appUrl.toString(),
        PORT: process.env.TEST_API_PORT || "3001",
        NODE_ENV: "test",
        LS_SETUP_TOKEN: "integration-setup-token",
        CORS_ORIGIN: url,
      },
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let logs = "";
    child.stdout.on("data", (d) => (logs += d));
    child.stderr.on("data", (d) => (logs += d));
    for (let i = 0; i < 120; i++) {
      if (child.exitCode !== null)
        throw new Error("API de teste encerrou: " + logs);
      try {
        if ((await fetch(url + "/api/health")).ok) break;
      } catch {}
      await pause(250);
      if (i === 119) throw new Error("API não iniciou: " + logs);
    }
    let cookie = "";
    async function request(
      route,
      body,
      status = 200,
      method,
      anonymous = false,
      headers = {},
    ) {
      const r = await fetch(url + "/api/" + route, {
        method: method || (body ? "POST" : "GET"),
        headers: {
          ...(body ? { "Content-Type": "application/json" } : {}),
          ...(!anonymous && cookie ? { Cookie: cookie } : {}),
          ...headers,
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      const result = await r.json();
      assert.equal(r.status, status, route + ": " + JSON.stringify(result));
      checks++;
      if (r.headers.get("set-cookie") && !anonymous)
        cookie = r.headers.get("set-cookie").split(";")[0];
      return result;
    }
    const setup = {
      token: "integration-setup-token",
      name: "Gestor de teste",
      email: "gestor@example.test",
      password: "Senha-teste-123456",
    };
    await request("finance/data", undefined, 401, undefined, true);
    await request("session/setup", { ...setup, token: "bad" }, 401);
    const created = await request("session/setup", setup, 201);
    assert.ok(created.recoveryCode);
    await request("session/setup", setup, 409);
    await request(
      "session/login",
      { email: setup.email, password: "errada" },
      401,
      undefined,
      true,
    );
    await request("session/login", setup, 200);
    await request("finance/accounts", {}, 403, undefined, false, {
      Origin: "https://malicioso.example",
    });
    const party = await request(
      "finance/catalogs/parties",
      { name: "Indústria cliente e fornecedor", role: "BOTH" },
      201,
    );
    await request(
      "finance/catalogs/parties",
      { name: "indústria cliente e fornecedor", role: "BOTH" },
      409,
    );
    let catalog = await request("finance/catalogs");
    const category = (name) =>
      catalog.categories.find((c) => c.name === name).id;
    const start = "2026-01-01";
    let d = (await request("finance/data")).today;
    const bank = await request(
      "finance/catalogs/accounts",
      {
        name: "Banco principal",
        kind: "BANK",
        bank: "Banco de teste",
        openingDate: start,
        openingBalance: 1000,
      },
      201,
    );
    const cash = await request(
      "finance/catalogs/accounts",
      {
        name: "Dinheiro",
        kind: "CASH",
        openingDate: start,
        openingBalance: 100,
      },
      201,
    );
    const entry = (direction, amount, name, extra = {}) => ({
      direction,
      partyId: party.id,
      categoryId: category(name),
      description: "Lançamento de teste",
      amount,
      competence: d,
      dueDate: d,
      ...extra,
    });
    const create = async (b) => (await request("finance/entries", b, 201)).ids;
    await request("finance/entries", entry("OUT", -1, "Aluguel"), 400);
    await request(
      "finance/entries",
      entry("OUT", 100, "Aluguel", { dueDate: "2026-02-30" }),
      400,
    );
    const [receivable] = await create(entry("IN", 1000, "Venda de produtos"));
    const first = await request(
      "finance/settlements",
      {
        accountId: bank.id,
        date: d,
        method: "PIX",
        allocations: [
          { entryId: receivable, amount: 400, discount: 10, fee: 5 },
        ],
      },
      201,
    );
    assert.equal(first.cash, 38500);
    let data = await request("finance/data");
    assert.equal(
      Number(data.entries.find((e) => e.id === receivable).outstanding),
      60000,
    );
    await request(
      "finance/settlements",
      {
        accountId: bank.id,
        date: d,
        method: "PIX",
        allocations: [{ entryId: receivable, amount: 601 }],
      },
      400,
    );
    const concurrentBody = {
      accountId: bank.id,
      date: d,
      method: "PIX",
      allocations: [{ entryId: receivable, amount: 600 }],
    };
    const concurrent = await Promise.all([
      fetch(url + "/api/finance/settlements", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify(concurrentBody),
      }),
      fetch(url + "/api/finance/settlements", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify(concurrentBody),
      }),
    ]);
    assert.deepEqual(concurrent.map((r) => r.status).sort(), [201, 400]);
    checks++;
    data = await request("finance/data");
    const last = data.settlements.find(
      (s) => s.entry_id === receivable && s.movement_id !== first.id,
    );
    await request(
      "finance/movements/" + last.movement_id + "/reverse",
      { reason: "Correção de teste" },
      201,
    );
    const advance = await request(
      "finance/advances",
      {
        accountId: bank.id,
        date: d,
        method: "PIX",
        partyId: party.id,
        direction: "IN",
        amount: 100,
      },
      201,
    );
    const application = await request(
      "finance/advances/apply",
      { advanceId: advance.id, entryId: receivable, amount: 100, date: d },
      201,
    );
    await request(
      "finance/movements/" + advance.id + "/reverse",
      { reason: "Em uso" },
      409,
    );
    await request(
      "finance/advances/" + application.id + "/reverse",
      { reason: "Correção" },
      201,
    );
    await request(
      "finance/advances/apply",
      { advanceId: advance.id, entryId: receivable, amount: 100, date: d },
      201,
    );
    const [payable] = await create(entry("OUT", 500, "Aluguel"));
    const [material] = await create(
      entry("OUT", 300, "Compra de matéria-prima"),
    );
    const group = await request(
      "finance/settlements",
      {
        accountId: bank.id,
        date: d,
        method: "TRANSFER",
        allocations: [
          { entryId: payable, amount: 200 },
          { entryId: material, amount: 100 },
        ],
      },
      201,
    );
    await request(
      "finance/transfers",
      { from: bank.id, to: cash.id, amount: 100, date: d },
      201,
    );
    catalog = await request("finance/catalogs");
    assert.equal(
      Number(catalog.accounts.find((a) => a.id === bank.id).balance),
      108500,
    );
    assert.equal(
      Number(catalog.accounts.find((a) => a.id === cash.id).balance),
      20000,
    );
    data = await request("finance/data");
    let analysis = engine.analyze(
      data,
      catalog,
      d.slice(0, 7) + "-01",
      engine.addDays(engine.addMonths(d.slice(0, 7) + "-01", 1), -1),
    );
    assert.equal(analysis.available, 128500);
    assert.equal(analysis.totals.revenue, 100000);
    assert.equal(analysis.totals.operating, 50000);
    assert.equal(analysis.totals.financialOut, 1500);
    assert.equal(
      analysis.byCategory.get(category("Juros e tarifas")),
      1500,
      "Taxas e descontos aparecem no orçamento por categoria.",
    );
    assert.equal(
      analysis.totals.incoming,
      48500,
      "Transferências internas não inflam entradas.",
    );
    assert.equal(
      analysis.totals.outgoing,
      30000,
      "Transferências internas não inflam saídas.",
    );
    checks++;
    const installments = await create(
      entry("OUT", 10.01, "Aluguel", {
        installments: 3,
        dueDate: "2027-01-31",
      }),
    );
    data = await request("finance/data");
    const schedule = installments.map((id) =>
      data.entries.find((e) => e.id === id),
    );
    assert.equal(
      schedule.reduce((sum, e) => sum + Number(e.amount), 0),
      1001,
    );
    assert.deepEqual(
      schedule.map((e) => e.due_date),
      ["2027-01-31", "2027-02-28", "2027-03-31"],
    );
    const recurrence = await create(
      entry("OUT", 100, "Aluguel", { repeat: 25, annualAdjustment: 10 }),
    );
    data = await request("finance/data");
    assert.equal(
      Number(data.entries.find((e) => e.id === recurrence[12]).amount),
      11000,
    );
    assert.equal(
      Number(data.entries.find((e) => e.id === recurrence[24]).amount),
      12100,
    );
    const [estimate] = await create(
      entry("OUT", 100, "Aluguel", { estimated: true }),
    );
    await request(
      "finance/settlements",
      {
        accountId: bank.id,
        date: d,
        method: "PIX",
        allocations: [{ entryId: estimate, amount: 100 }],
      },
      400,
    );
    await request(
      "finance/entries/" + estimate,
      entry("OUT", 100, "Aluguel", { estimated: false }),
      200,
      "PATCH",
    );
    await request(
      "finance/entries/" + receivable + "/action",
      {
        action: "RENEGOTIATE",
        reason: "Novo prazo",
        installments: 3,
        dueDate: engine.addMonths(d, 1),
      },
      201,
    );
    data = await request("finance/data");
    assert.equal(
      data.entries
        .filter((e) => e.source_id === receivable)
        .reduce((s, e) => s + Number(e.amount), 0),
      50000,
    );
    assert.ok(
      data.entries
        .filter((e) => e.source_id === receivable)
        .every((e) => !e.recognize_result),
    );
    await request(
      "finance/movements/" + first.id + "/reverse",
      { reason: "Não deve reabrir" },
      409,
    );
    const [lost] = await create(entry("IN", 50, "Venda de produtos"));
    await request(
      "finance/entries/" + lost + "/action",
      {
        action: "COLLECTION",
        reason: "Contato de cobrança",
        date: d,
        nextDate: engine.addDays(d, 3),
      },
      201,
    );
    await request(
      "finance/entries/" + lost + "/action",
      { action: "WRITE_OFF", reason: "Perda confirmada", date: d },
      201,
    );
    await request(
      "finance/refunds",
      {
        originalId: first.id,
        accountId: bank.id,
        date: d,
        amount: 50,
        categoryId: category("Devoluções de vendas"),
        description: "Devolução parcial",
      },
      201,
    );
    await request(
      "finance/loans",
      {
        partyId: party.id,
        accountId: bank.id,
        date: d,
        dueDate: engine.addMonths(d, 1),
        amount: 1000,
        interest: 120,
        installments: 12,
        description: "Capital de giro",
      },
      201,
    );
    await request(
      "finance/costs",
      { month: d.slice(0, 7), amount: 200, note: "Cálculo do gestor" },
      201,
    );
    await request(
      "finance/targets",
      { month: d.slice(0, 7), kind: "REVENUE", amount: 2000 },
      201,
    );
    const csv =
      'referencia;tipo;pessoa;descricao;categoria;valor;competencia;vencimento;estimado\nIMP-001;pagar;Novo fornecedor;"Compra; especial";Compra de matéria-prima;"1.234,56";' +
      d +
      ";" +
      d +
      ";não";
    const file = {
      filename: "titulos.csv",
      content: Buffer.from(csv).toString("base64"),
    };
    const preview = await request("finance/imports/entries/preview", file, 201);
    assert.equal(preview.valid, 1);
    assert.equal(preview.rows[0].entry.amount, 1234.56);
    await request("finance/imports/entries/confirm", file, 201);
    await request("finance/imports/entries/confirm", file, 400);
    const templateResponse = await fetch(url + "/api/finance/template", {
      headers: { Cookie: cookie },
    });
    assert.equal(templateResponse.status, 200);
    const template = new Workbook();
    await template.xlsx.load(Buffer.from(await templateResponse.arrayBuffer()));
    assert.equal(
      template.worksheets[0].getRow(1).getCell(1).text,
      "referencia",
    );
    const ofx =
      "<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKTRANLIST><STMTTRN><DTPOSTED>" +
      d.replaceAll("-", "") +
      "120000<TRNAMT>-300.00<FITID>FIT-001<MEMO>Pagamento agrupado</STMTTRN></BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>";
    const statementFile = {
      accountId: bank.id,
      filename: "extrato.ofx",
      content: Buffer.from(ofx).toString("base64"),
    };
    assert.equal(
      (await request("finance/imports/statements/preview", statementFile, 201))
        .newRows,
      1,
    );
    await request("finance/imports/statements/confirm", statementFile, 201);
    assert.equal(
      (await request("finance/imports/statements/confirm", statementFile, 201))
        .count,
      0,
    );
    data = await request("finance/data");
    const s = data.statements[0];
    await request(
      "finance/matches",
      { statementId: s.id, movements: [{ id: group.id, amount: 150 }] },
      201,
    );
    await request(
      "finance/matches",
      { statementId: s.id, movements: [{ id: group.id, amount: 150 }] },
      201,
    );
    await request(
      "finance/matches",
      { statementId: s.id, movements: [{ id: group.id, amount: 1 }] },
      400,
    );
    await request(
      "finance/movements/" + group.id + "/reverse",
      { reason: "Conciliado" },
      409,
    );
    await request("finance/statements/" + s.id + "/unmatch", {}, 201);
    await request(
      "finance/movements/" + group.id + "/reverse",
      { reason: "Correção após conciliação" },
      201,
    );
    await request(
      "finance/catalogs/accounts/" + bank.id,
      {
        name: bank.name,
        kind: "BANK",
        openingDate: start,
        openingBalance: 2000,
      },
      409,
      "PATCH",
    );
    const csvStatement = {
      accountId: bank.id,
      filename: "extrato.csv",
      content: Buffer.from(
        "data;descricao;valor;identificador\n" +
          d +
          ";Credito nao identificado;2,50;BANK-CSV-002",
      ).toString("base64"),
    };
    assert.equal(
      (await request("finance/imports/statements/preview", csvStatement, 201))
        .newRows,
      1,
    );
    await request("finance/imports/statements/confirm", csvStatement, 201);
    data = await request("finance/data");
    const bankRow = data.statements.find(
      (r) => r.fingerprint === "id:BANK-CSV-002",
    );
    const pendingPayload = {
      accountId: bank.id,
      date: d,
      amount: 2.5,
      description: "Crédito a identificar",
      pending: true,
    };
    const pendingMove = await request(
      "finance/statements/" + bankRow.id + "/record",
      pendingPayload,
      201,
    );
    await request(
      "finance/statements/" + bankRow.id + "/record",
      pendingPayload,
      409,
    );
    data = await request("finance/data");
    catalog = await request("finance/catalogs");
    assert.equal(
      engine.analyze(data, catalog, d.slice(0, 7) + "-01", d).unidentified,
      1,
    );
    await request(
      "finance/movements/" + pendingMove.id + "/category",
      {
        categoryId: category("Juros e rendimentos"),
        reason: "Identificado no extrato",
      },
      200,
      "PATCH",
    );
    const exportResponse = await fetch(
      url + "/api/finance/export?from=2026-01-01&to=2027-12-31",
      { headers: { Cookie: cookie } },
    );
    assert.equal(exportResponse.status, 200);
    const workbook = new Workbook();
    await workbook.xlsx.load(Buffer.from(await exportResponse.arrayBuffer()));
    assert.ok(workbook.getWorksheet("Lançamentos").rowCount > 2);
    assert.ok(workbook.getWorksheet("DRE gerencial").rowCount > 5);
    assert.ok(workbook.getWorksheet("Fluxo de caixa").rowCount > 2);
    assert.ok((await request("finance/history")).length > 20);
    data = await request("finance/data");
    catalog = await request("finance/catalogs");
    analysis = engine.analyze(
      data,
      catalog,
      d.slice(0, 7) + "-01",
      engine.addDays(engine.addMonths(d.slice(0, 7) + "-01", 1), -1),
    );
    assert.equal(analysis.totals.revenue, 105000);
    assert.equal(analysis.totals.deductions, 5000);
    assert.equal(analysis.totals.cogs, 20000);
    assert.equal(analysis.totals.writeoff, 5000);
    // Cópia completa criptografada e restauração verificadas em outro banco temporário.
    const backupDir = path.join(__dirname, "../artifacts/test-backups");
    fs.mkdirSync(backupDir, { recursive: true });
    process.env.BACKUP_DATABASE_URL = appUrl.toString();
    process.env.BACKUP_ENCRYPTION_KEY = crypto
      .randomBytes(32)
      .toString("base64");
    process.env.BACKUP_DIR = backupDir;
    const { backup, decrypt, restore } = require("./backup.cjs");
    const backupFile = await backup();
    const recovered = decrypt(fs.readFileSync(backupFile));
    assert.equal(recovered.tables.entries.length, data.entries.length);
    const restoreName = database + "_restore";
    await admin.query('CREATE DATABASE "' + restoreName + '"');
    const restoreUrl = new URL(dbUrl);
    restoreUrl.pathname = "/" + restoreName;
    const restoreDb = new Client({ connectionString: restoreUrl.toString() });
    await restoreDb.connect();
    try {
      for (const file of fs
        .readdirSync(path.join(__dirname, "../supabase/migrations"))
        .filter((n) => n.endsWith(".sql")))
        await restoreDb.query(
          fs.readFileSync(
            path.join(__dirname, "../supabase/migrations", file),
            "utf8",
          ),
        );
      process.env.LS_RESTORE_CONFIRM = "LS_EMBALAGENS";
      process.env.RESTORE_DATABASE_URL = restoreUrl.toString();
      await restore(backupFile);
      assert.equal(
        Number(
          (await restoreDb.query("SELECT count(*) FROM ls_finance.entries"))
            .rows[0].count,
        ),
        data.entries.length,
      );
      assert.equal(
        Number(
          (await restoreDb.query("SELECT count(*) FROM ls_finance.sessions"))
            .rows[0].count,
        ),
        0,
      );
      const originalEntries = (
        await db.query(
          "SELECT id,amount,competence::text,due_date::text FROM ls_finance.entries ORDER BY id",
        )
      ).rows;
      const restoredEntries = (
        await restoreDb.query(
          "SELECT id,amount,competence::text,due_date::text FROM ls_finance.entries ORDER BY id",
        )
      ).rows;
      assert.deepEqual(
        restoredEntries,
        originalEntries,
        "Backup preserva centavos e datas sem conversão de fuso.",
      );
      assert.deepEqual(
        (
          await restoreDb.query(
            "SELECT id,before_data,after_data FROM ls_finance.audit ORDER BY id",
          )
        ).rows,
        (
          await db.query(
            "SELECT id,before_data,after_data FROM ls_finance.audit ORDER BY id",
          )
        ).rows,
        "Backup preserva objetos e listas do histórico.",
      );
    } finally {
      await restoreDb.end();
      await admin.query('DROP DATABASE "' + restoreName + '" WITH (FORCE)');
    }
    checks++;
    if (process.argv.includes("--browser"))
      await require("./test-ls-browser.cjs").run({
        url,
        email: setup.email,
        password: setup.password,
      });
    const oldCookie = cookie;
    await request("session/logout", {}, 200);
    await request("finance/data", undefined, 401, undefined, false, {
      Cookie: oldCookie,
    });
    await request(
      "session/recover",
      {
        email: setup.email,
        code: created.recoveryCode,
        password: "Nova-senha-teste-123",
      },
      200,
      undefined,
      true,
    );
    await request(
      "session/login",
      { email: setup.email, password: setup.password },
      401,
      undefined,
      true,
    );
    console.log(
      "OK: " +
        checks +
        " verificações HTTP e cenários de dinheiro, concorrência, DRE, importação, conciliação, backup e recuperação.",
    );
  } finally {
    if (child && child.exitCode === null) {
      child.kill();
      await new Promise((resolve) => child.once("exit", resolve));
    }
    await db.end();
    await admin.query('DROP DATABASE "' + database + '" WITH (FORCE)');
    await admin.end();
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
