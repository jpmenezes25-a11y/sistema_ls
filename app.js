(() => {
  "use strict";
  const $ = (s) => document.querySelector(s),
    E = window.LSFinance;
  const esc = (v) =>
    String(v ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
  const money = (v) =>
      (Number(v || 0) / 100).toLocaleString("pt-BR", {
        style: "currency",
        currency: "BRL",
      }),
    decimal = (v) => (Number(v || 0) / 100).toFixed(2),
    num = (v) => Number(v || 0);
  const day = (v) =>
      v ? String(v).slice(0, 10).split("-").reverse().join("/") : "—",
    month = (v) => v.slice(5, 7) + "/" + v.slice(0, 4),
    pct = (a, b) =>
      b
        ? ((a / b) * 100).toLocaleString("pt-BR", {
            maximumFractionDigits: 1,
          }) + "%"
        : "—";
  const localToday = () =>
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Sao_Paulo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  const state = {
    page: "overview",
    from: localToday().slice(0, 4) + "-01",
    to: localToday().slice(0, 7),
    catalog: null,
    data: null,
    manager: null,
    query: "",
    status: "all",
    category: "",
    rowsPage: 1,
    selected: new Set(),
    frequency: "week",
    account: "",
    importPreview: null,
  };
  const labels = {
    IN: "A receber",
    OUT: "A pagar",
    BANK: "Conta bancária",
    CASH: "Caixa em dinheiro",
    APPLICATION: "Aplicação",
    CREDIT_CARD: "Cartão corporativo",
    CLIENT: "Cliente",
    SUPPLIER: "Fornecedor",
    BOTH: "Cliente e fornecedor",
    REVENUE: "Receita de vendas",
    DEDUCTION: "Dedução de vendas",
    OPERATING: "Despesa operacional",
    FINANCIAL_IN: "Receita financeira",
    FINANCIAL_OUT: "Despesa financeira",
    INVENTORY: "Compra de insumos (incluída no CPV)",
    PRODUCTION: "Produção (incluída no CPV)",
    ASSET: "Investimento em bens",
    EQUITY: "Movimentação dos sócios",
    LIABILITY: "Principal de empréstimos",
    OTHER: "Fora do resultado",
    PIX: "Pix",
    BOLETO: "Boleto",
    TRANSFER: "Transferência",
    CARD: "Cartão",
    CHECK: "Cheque",
    CREDIT: "Crédito",
    SETTLEMENT: "Liquidação",
    ADVANCE: "Adiantamento",
    ADJUSTMENT: "Movimentação direta",
    REFUND: "Devolução",
    CREATE: "Cadastro",
    UPDATE: "Alteração",
    REVERSE: "Estorno",
    MATCH: "Conciliação",
    UNMATCH: "Conciliação desfeita",
    COST: "Custo mensal",
    TARGET: "Meta/orçamento",
    IMPORT: "Importação",
    CANCEL: "Cancelamento",
    WRITE_OFF: "Baixa sem caixa",
    COLLECTION: "Contato de cobrança",
    RENEGOTIATE: "Renegociação",
    LOAN: "Empréstimo",
    APPLY_ADVANCE: "Uso de adiantamento",
    REVERSE_ADVANCE: "Uso de adiantamento desfeito",
    RECORD_STATEMENT: "Registro do extrato",
    CLASSIFY: "Classificação",
  };
  const paths = {
    overview:
      '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
    cash: '<path d="M3 17 9 11l4 4 8-11M15 4h6v6"/>',
    dre: '<path d="M6 3h12v18H6zM9 7h6M9 11h6M9 15h6"/>',
    payables: '<path d="M5 5l14 14M8 19h11V8"/>',
    receivables: '<path d="M19 19 5 5M5 16V5h11"/>',
    performance: '<path d="M4 20V10M10 20V4M16 20v-7M22 20V7"/>',
    accounts:
      '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M6 15h4"/>',
    parties:
      '<circle cx="9" cy="8" r="4"/><path d="M2 21v-2a7 7 0 0 1 14 0v2M17 5a4 4 0 0 1 0 8M18 16a5 5 0 0 1 4 5"/>',
    categories:
      '<path d="M3 3h8l10 10-8 8L3 11z"/><circle cx="7" cy="7" r="1"/>',
    reconciliation: '<path d="M4 5h16M4 12h8M4 19h10M15 12l3 3 4-6"/>',
    imports: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',
    settings:
      '<path d="M4 5h16M4 12h16M4 19h16"/><circle cx="8" cy="5" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="10" cy="19" r="2"/>',
  };
  const pages = [
    ["overview", "Dashboard"],
    ["cash", "Fluxo de caixa"],
    ["payables", "Contas a pagar"],
    ["receivables", "Contas a receber"],
    ["dre", "DRE"],
    ["performance", "Desempenho"],
    ["accounts", "Contas e caixa"],
    ["parties", "Clientes e fornecedores"],
    ["categories", "Categorias"],
    ["reconciliation", "Conciliação"],
    ["imports", "Importações"],
    ["settings", "Configurações"],
  ];
  const icon = (id) =>
    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[id] || paths.overview}</svg>`;
  function toast(message, error = false) {
    const el = $("#toast");
    el.textContent = message;
    el.classList.toggle("error", error);
    el.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => (el.hidden = true), 6000);
  }
  async function api(path, body, method) {
    const response = await fetch("/api/" + path, {
      method: method || (body ? "POST" : "GET"),
      headers: body ? { "Content-Type": "application/json" } : {},
      credentials: "same-origin",
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
    });
    const data = await response.json().catch(() => ({
      message: "Não foi possível ler a resposta do servidor.",
    }));
    if (!response.ok) {
      if (response.status === 401 && !path.startsWith("session/"))
        showAuth("login");
      throw new Error(data.message || "Não foi possível concluir a operação.");
    }
    return data;
  }
  const option = (value, label, selected = "") =>
    `<option value="${esc(value)}" ${String(value) === String(selected) ? "selected" : ""}>${esc(label)}</option>`;
  const select = (name, values, selected = "", placeholder = "Selecione") =>
    `<select name="${esc(name)}" required>${placeholder !== null ? option("", placeholder) : ""}${values.map((v) => option(v[0], v[1], selected)).join("")}</select>`;
  const input = (name, type = "text", value = "", extra = "") =>
    `<input name="${name}" type="${type}" value="${esc(value)}" ${extra}>`;
  const field = (label, html, note = "", full = false) =>
    `<label class="form-field ${full ? "full" : ""}">${label}${html}${note ? `<small>${note}</small>` : ""}</label>`;
  const amountField = (name, label, value = "", allowZero = false) =>
    field(
      label,
      input(
        name,
        "number",
        value,
        `step="0.01" min="${allowZero ? "0" : "0.01"}" max="90000000000" required inputmode="decimal"`,
      ),
    );
  const button = (action, label, id = "", style = "secondary small") =>
    `<button type="button" class="button ${style}" data-action="${action}" ${id ? `data-key="${esc(id)}"` : ""}>${label}</button>`;
  const card = (title, body, note = "", action = "") =>
    `<section class="card"><div class="card-head"><div><h3>${esc(title)}</h3>${note ? `<p>${esc(note)}</p>` : ""}</div>${action}</div>${body}</section>`;
  const kpi = (label, value, note = "", featured = false) =>
    `<div class="kpi ${featured ? "featured" : ""}"><div class="label">${esc(label)}</div><div class="value">${esc(value)}</div><small>${esc(note)}</small></div>`;
  const badge = (label) =>
    `<span class="badge ${label === "Vencido" ? "red" : label === "Liquidado" ? "green" : label === "Estimado" ? "amber" : label === "Parcial" ? "teal" : ""}">${esc(label)}</span>`;
  function table(heads, rows, empty = "Nenhum registro encontrado.") {
    return `<div class="table-wrap"><table><thead><tr>${heads.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.length ? rows.map((row) => `<tr>${row.map((v, i) => `<td ${heads[i]?.includes("R$") ? 'class="numeric"' : ""}>${v}</td>`).join("")}</tr>`).join("") : `<tr><td colspan="${heads.length}" class="empty">${esc(empty)}</td></tr>`}</tbody></table></div>`;
  }
  function paged(heads, rows) {
    const size = 20,
      total = Math.max(1, Math.ceil(rows.length / size));
    state.rowsPage = Math.min(state.rowsPage, total);
    return (
      table(
        heads,
        rows.slice((state.rowsPage - 1) * size, state.rowsPage * size),
      ) +
      `<div class="pagination"><span>${rows.length} registro(s) · página ${state.rowsPage} de ${total}</span><div class="actions">${button("previous", "Anterior")}${button("next", "Próxima")}</div></div>`
    );
  }
  const dateRange = () => [
    state.from + "-01",
    E.addDays(E.addMonths(state.to + "-01", 1), -1),
  ];
  function period() {
    return `<form id="period-form" class="period-fields"><label>De<input type="month" name="from" value="${state.from}" required></label><label>Até<input type="month" name="to" value="${state.to}" required></label><button class="button secondary" type="submit">Aplicar período</button></form>`;
  }
  function modal(title, content, submit, submitLabel = "Salvar") {
    $("#modal-title").textContent = title;
    $("#modal-content").innerHTML =
      `<form id="modal-form"><div class="form-grid">${content}<div class="form-error" role="alert" hidden></div></div>${submit ? `<div class="form-actions"><button class="button secondary" type="button" data-action="close">Cancelar</button><button class="button" type="submit">${submitLabel}</button></div>` : ""}</form>`;
    const dialog = $("#modal");
    if (!dialog.open) dialog.showModal();
    const form = $("#modal-form");
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const error = form.querySelector(".form-error"),
        save = form.querySelector("[type=submit]");
      error.hidden = true;
      if (save) save.disabled = true;
      try {
        const result = await submit(
          Object.fromEntries(new FormData(form)),
          form,
        );
        if (result !== false) {
          dialog.close();
          await load();
          toast("Informações salvas.");
        }
      } catch (e) {
        error.textContent = e.message;
        error.hidden = false;
      } finally {
        if (save) save.disabled = false;
      }
    });
  }
  function showAuth(mode = "login") {
    $("#workspace").hidden = true;
    $("#auth-screen").hidden = false;
    const setup = mode === "setup",
      recover = mode === "recover";
    $("#auth-form-container").innerHTML =
      `<span class="eyebrow">LS EMBALAGENS</span><h2>${setup ? "Bem-vindo ao seu financeiro" : recover ? "Recuperar acesso" : "Bom ter você de volta"}</h2><p>${setup ? "Cadastre o gestor para começar. Este cadastro acontece uma única vez." : recover ? "Use o código de recuperação guardado no cadastro inicial." : "Entre para acompanhar as finanças da empresa."}</p><form id="login-form">${setup ? field("Seu nome", input("name", "text", "", 'required autocomplete="name" maxlength="120"')) + field("Código de ativação", input("token", "password", "", 'required autocomplete="off"'), "Fornecido na configuração do sistema.") : ""}${field("E-mail", input("email", "email", "", 'required autocomplete="username"'))}${recover ? field("Código de recuperação", input("code", "text", "", 'required autocomplete="off"')) : ""}${field(recover ? "Nova senha" : "Senha", input("password", "password", "", 'required minlength="10" maxlength="128" autocomplete="' + (setup || recover ? "new-password" : "current-password") + '"'), setup || recover ? "Pelo menos 10 caracteres." : "")}<div class="form-error" role="alert"></div><button type="submit" class="button">${setup ? "Criar acesso" : recover ? "Redefinir senha" : "Entrar"}</button>${!setup ? `<button class="link-button" type="button" data-auth="${recover ? "login" : "recover"}">${recover ? "Voltar para entrar" : "Esqueci minha senha"}</button>` : ""}</form>`;
    $("#login-form").addEventListener("submit", async (event) => {
      event.preventDefault();
      const f = event.currentTarget,
        b = Object.fromEntries(new FormData(f)),
        submit = f.querySelector("[type=submit]");
      submit.disabled = true;
      f.querySelector(".form-error").textContent = "";
      try {
        const result = await api(
          "session/" + (setup ? "setup" : recover ? "recover" : "login"),
          b,
        );
        if (result.recoveryCode) {
          $("#auth-form-container").innerHTML =
            `<h2>Guarde seu código de recuperação</h2><p>Ele permite redefinir a senha. Guarde em um local seguro, separado da sua senha.</p><code class="recovery-code">${esc(result.recoveryCode)}</code><button id="finish-recovery" class="button">Já guardei, continuar</button>`;
          $("#finish-recovery").onclick = () =>
            recover ? showAuth("login") : enter(result.manager);
        } else await enter(result.manager);
      } catch (e) {
        f.querySelector(".form-error").textContent = e.message;
      } finally {
        submit.disabled = false;
      }
    });
  }
  async function enter(manager, testMode = false) {
    state.manager = manager;
    state.testMode = testMode;
    $("#manager-name").textContent = manager.name;
    $("#logout").hidden = testMode;
    $(".connection").textContent = testMode ? "Modo de testes" : "Conectado";
    $(".side-bottom small").textContent = testMode ? "Acesso local de testes" : "Acesso da empresa";
    $("#auth-screen").hidden = true;
    $("#workspace").hidden = false;
    await load();
  }
  async function load() {
    try {
      const [catalog, data] = await Promise.all([
        api("finance/catalogs"),
        api("finance/data"),
      ]);
      state.catalog = catalog;
      state.data = data;
      $("#updated").textContent =
        "Atualizado às " +
        new Date().toLocaleTimeString("pt-BR", {
          hour: "2-digit",
          minute: "2-digit",
        });
      render();
    } catch (e) {
      toast(e.message, true);
    }
  }
  function chart(rows, key = "revenue", other = "operating") {
    const shown = rows.slice(-12),
      max = Math.max(
        1,
        ...shown.flatMap((r) => [Math.abs(r[key]), Math.abs(r[other])]),
      );
    return `<div class="chart-area" role="img" aria-label="Comparação mensal de receitas e despesas">${shown.map((r) => `<div class="chart-column"><div class="chart-bar-pair"><div class="chart-bar" style="height:${(Math.abs(r[key]) / max) * 100}%" title="${month(r.month)}: ${money(r[key])}"></div><div class="chart-bar secondary" style="height:${(Math.abs(r[other]) / max) * 100}%" title="${month(r.month)}: ${money(r[other])}"></div></div><small>${month(r.month)}</small></div>`).join("")}</div><div class="legend"><span><i></i>Receitas</span><span><i class="light"></i>Despesas operacionais</span></div>`;
  }
  function categoryBars(analysis) {
    const rows = state.catalog.categories
      .filter((c) => c.direction === "OUT")
      .map((c) => ({
        name: c.name,
        amount: analysis.byCategory.get(c.id) || 0,
      }))
      .filter((r) => r.amount > 0)
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 5);
    const max = Math.max(1, ...rows.map((r) => r.amount));
    return rows.length
      ? rows
          .map(
            (r) =>
              `<div class="category-row"><div><span>${esc(r.name)}</span><strong>${money(r.amount)}</strong></div><div class="bar-track"><div class="bar-fill" style="width:${(r.amount / max) * 100}%"></div></div></div>`,
          )
          .join("")
      : '<div class="empty">As categorias aparecerão após seus primeiros lançamentos.</div>';
  }
  function attention(a) {
    const alerts = [];
    if (a.unidentified)
      alerts.push([
        "Movimentos a identificar",
        a.unidentified +
          " movimento(s) já afetam o saldo, mas aguardam classificação na DRE.",
      ]);
    if (a.payables.overdue)
      alerts.push([
        "Pagamentos vencidos",
        money(a.payables.overdue) + " em contas do período.",
      ]);
    if (a.receivables.overdue)
      alerts.push([
        "Recebimentos em atraso",
        money(a.receivables.overdue) + " em títulos do período.",
      ]);
    if (a.missingCosts.length)
      alerts.push([
        "Complete o custo dos produtos vendidos",
        "Falta informar o CPV de " + a.missingCosts.map(month).join(", ") + ".",
      ]);
    if (!state.catalog.accounts.length)
      alerts.push([
        "Configure sua primeira conta",
        "Informe a data de início e o saldo para acompanhar o caixa.",
      ]);
    if (
      !state.data.backup ||
      Date.now() - new Date(state.data.backup.completed_at).getTime() > 3600000
    )
      alerts.push([
        "Cópia de segurança pendente",
        "Nenhuma cópia externa confirmada na última hora. Confira em Configurações.",
      ]);
    return alerts.length
      ? alerts
          .map(
            ([title, description]) =>
              `<div class="alert-row"><span class="alert-icon">!</span><div><b>${esc(title)}</b><p>${esc(description)}</p></div></div>`,
          )
          .join("")
      : '<div class="empty">Nenhuma pendência identificada no período.</div>';
  }
  function render() {
    if (!state.data) return;
    const [from, to] = dateRange(),
      a = E.analyze(state.data, state.catalog, from, to),
      t = a.totals,
      page = pages.find((p) => p[0] === state.page) || pages[0];
    $("#crumb").textContent = page[1];
    $("#nav").innerHTML = pages
      .map(
        ([id, label], i) =>
          `<button class="nav-link ${state.page === id ? "active" : ""} ${i === 6 ? "nav-gap" : ""}" data-page="${id}" ${state.page === id ? 'aria-current="page"' : ""}>${icon(id)}${label}</button>`,
      )
      .join("");
    let subtitle = "Organização no dia a dia. Clareza para decidir.",
      actions = button("new-entry", "+ Novo lançamento", "", ""),
      body = "",
      showPeriod = [
        "overview",
        "cash",
        "dre",
        "performance",
        "payables",
        "receivables",
      ].includes(state.page);
    if (state.page === "overview") {
      subtitle = "Uma visão do caixa, dos compromissos e dos resultados.";
      const next = a.open.filter((e) => e.direction === "OUT").slice(0, 5);
      body = `${!state.catalog.accounts.length ? card("Seu financeiro começa aqui", '<p>Cadastre as contas da empresa, os clientes e fornecedores. Depois registre suas primeiras receitas e despesas.</p><div class="setup-steps">' + button("account", "Criar conta") + button("party", "Cadastrar pessoa") + button("new-entry", "Criar lançamento") + "</div>") : ""}<div class="kpis">${kpi("Saldo disponível", money(a.available), "Contas, aplicações e caixa · hoje", true)}${kpi("A receber", money(a.receivables.total), "Vencimentos no período")}${kpi("A pagar", money(a.payables.total), "Vencimentos no período")}${kpi("Resultado gerencial", money(t.result), a.missingCosts.length ? "CPV pendente: resultado incompleto" : "Por competência")}</div><div class="grid">${card("Receitas e despesas", chart(a.monthly), "Comparação por competência")}${card("Distribuição por categoria", categoryBars(a), "Lançamentos de saída do período")}</div><div class="grid">${card(
        "Próximos pagamentos",
        table(
          ["Vencimento", "Descrição", "Saldo R$"],
          next.map((e) => [
            day(e.due_date),
            esc(e.description) +
              `<small class="secondary-text">${esc(e.party_name)}</small>`,
            money(e.outstanding),
          ]),
        ),
        "Títulos em aberto, incluindo estimativas",
        button("go-payables", "Ver todos"),
      )}${card("Pontos de atenção", attention(a))}</div>`;
    }
    if (["payables", "receivables"].includes(state.page)) {
      const direction = state.page === "payables" ? "OUT" : "IN",
        total = direction === "OUT" ? a.payables : a.receivables;
      subtitle =
        direction === "OUT"
          ? "Organize os compromissos e registre os pagamentos."
          : "Acompanhe os valores a receber e as cobranças.";
      actions =
        button("advance", "Adiantamento") +
        button("new-entry", "+ Novo lançamento", "", "");
      const all = state.data.entries.filter(
        (e) =>
          e.direction === direction && e.due_date >= from && e.due_date <= to,
      );
      let rows = all.filter(
        (e) =>
          (!state.query ||
            (e.description + " " + e.party_name)
              .toLowerCase()
              .includes(state.query.toLowerCase())) &&
          (!state.category || e.category_id === state.category) &&
          (state.status === "all" ||
            E.status(e, state.data.today) === state.status),
      );
      body = `<div class="kpis">${kpi("Saldo em aberto", money(total.total), "Vencimentos no período", true)}${kpi("Vencido", money(total.overdue))}${kpi("Próximos 7 dias", money(total.next7))}${kpi("Títulos no período", all.length.toLocaleString("pt-BR"), "Inclui históricos e previsões")}</div><section class="card"><form id="filters" class="filters"><input name="query" aria-label="Buscar pessoa ou descrição" placeholder="Buscar pessoa ou descrição" value="${esc(state.query)}">${select(
        "status",
        [
          "all",
          "Em aberto",
          "Parcial",
          "Vencido",
          "Liquidado",
          "Estimado",
          "Cancelado",
          "Renegociado",
          "Baixa sem caixa",
        ].map((v) => [v, v === "all" ? "Todas as situações" : v]),
        state.status,
        null,
      )}${select(
        "category",
        state.catalog.categories
          .filter((c) => c.direction === direction)
          .map((c) => [c.id, c.name]),
        state.category,
        "Todas as categorias",
      )}<button class="button secondary">Filtrar</button></form><div class="selection-bar"><span>${state.selected.size} título(s) selecionado(s)</span><div class="actions">${button("settle-selected", direction === "OUT" ? "Pagar selecionados" : "Receber selecionados")}${direction === "IN" ? button("anticipate", "Antecipar recebíveis") : ""}</div></div>${paged(
        [
          "Selecionar",
          "Pessoa / descrição",
          "Categoria",
          "Vencimento",
          "Valor R$",
          "Saldo R$",
          "Situação",
          "Ações",
        ],
        rows.map((e) => [
          `<input type="checkbox" data-select="${e.id}" aria-label="Selecionar ${esc(e.description)}" ${state.selected.has(e.id) ? "checked" : ""} ${e.status !== "OPEN" || e.estimated || !num(e.outstanding) ? "disabled" : ""}>`,
          `<strong>${esc(e.party_name)}</strong><span class="secondary-text">${esc(e.description)}${e.installment_count > 1 ? " · " + e.installment + "/" + e.installment_count : ""}</span>`,
          esc(e.category_name),
          day(e.due_date),
          money(e.amount),
          money(e.outstanding),
          badge(E.status(e, state.data.today)),
          `<div class="row-actions">${button("details", "Detalhes", e.id)}${e.status === "OPEN" && num(e.outstanding) > 0 && !e.estimated ? button("settle", direction === "OUT" ? "Pagar" : "Receber", e.id, "subtle small") : ""}</div>`,
        ]),
      )}</section>`;
    }
    if (state.page === "cash") {
      subtitle = "Saldo realizado e previsão dos compromissos futuros.";
      actions =
        button("transfer", "Transferir entre contas") +
        button("adjustment", "+ Movimentação", "", "");
      const future = E.addMonths(state.data.today, 2),
        end = to > future ? to : future;
      const rows = E.cashflow(
        state.data,
        state.catalog,
        from,
        end,
        state.frequency,
        state.account,
      );
      body = `<div class="kpis">${kpi("Saldo disponível hoje", money(a.available), "Exclui o limite do cartão", true)}${kpi("Entradas do período", money(t.incoming), "Movimentações confirmadas")}${kpi("Saídas do período", money(t.outgoing), "Movimentações confirmadas")}${kpi("Saldo projetado", money(rows.at(-1)?.projected || 0), "Até " + day(end))}</div><section class="card"><div class="card-head"><div><h3>Fluxo de caixa</h3><p>Projeção até ${day(end)}. Títulos vencidos em aberto são previstos para hoje.</p></div><div class="segmented" aria-label="Agrupamento do fluxo">${[
        ["day", "Diário"],
        ["week", "Semanal"],
        ["month", "Mensal"],
      ]
        .map(
          ([v, l]) =>
            `<button type="button" class="${state.frequency === v ? "active" : ""}" data-frequency="${v}">${l}</button>`,
        )
        .join(
          "",
        )}</div></div><label class="form-field">Conta<select id="cash-account">${option("", "Consolidado", state.account)}${state.catalog.accounts.map((v) => option(v.id, v.name, state.account)).join("")}</select></label>${state.account ? '<p class="info">Nesta visão por conta são exibidos apenas movimentos registrados. Os títulos em aberto aparecem na projeção consolidada, pois ainda não têm conta definida.</p>' : ""}${paged(
        [
          "Data / período",
          "Entradas R$",
          "Saídas R$",
          "Previsto entrar R$",
          "Previsto sair R$",
          "Saldo realizado R$",
          "Saldo projetado R$",
        ],
        rows.map((r) => [
          state.frequency === "month" ? month(r.date) : day(r.date),
          money(r.incoming),
          money(r.outgoing),
          money(r.expectedIn),
          money(r.expectedOut),
          money(r.balance),
          `<strong class="${r.projected < 0 ? "negative" : ""}">${money(r.projected)}</strong>`,
        ]),
      )}</section>`;
    }
    if (state.page === "dre") {
      subtitle =
        "Resultado por competência, com o custo informado pelo gestor.";
      actions = button("cost", "Informar CPV mensal", "", "");
      const dre = [
        ["Receita bruta de vendas", t.revenue],
        ["(−) Deduções de vendas", t.deductions],
        ["Receita líquida", t.netRevenue],
        ["(−) Custo dos produtos vendidos", t.cogs],
        ["Resultado bruto", t.gross],
        ["(−) Despesas operacionais", t.operating],
        ["(+) Receitas financeiras", t.financialIn],
        ["(−) Despesas financeiras", t.financialOut],
        ["(−) Perdas com recebíveis", t.writeoff],
        ["Resultado gerencial", t.result],
      ];
      body = `${a.missingCosts.length ? `<div class="info warning">Resultado incompleto: informe o CPV de ${a.missingCosts.map(month).join(", ")}.</div>` : ""}<div class="kpis">${kpi("Receita líquida", money(t.netRevenue), "Por competência", true)}${kpi("CPV informado", money(t.cogs))}${kpi("Despesas operacionais", money(t.operating))}${kpi("Resultado gerencial", money(t.result), "Margem: " + pct(t.result, t.netRevenue))}</div>${card(
        "Demonstração do resultado",
        table(
          ["Descrição", "Valor R$"],
          dre.map(([label, value]) => [
            esc(label),
            `<strong class="${value < 0 ? "negative" : ""}">${money(value)}</strong>`,
          ]),
        ),
        "Estimativas e transferências não entram no resultado.",
      )}<div class="info">Compras de matéria-prima e gastos classificados como produção são considerados no CPV informado pelo gestor. Não são descontados novamente na DRE. Este relatório é gerencial; os impostos são informados com os valores apurados pelo contador.</div>${card(
        "Evolução mensal",
        table(
          [
            "Mês",
            "Receita líquida R$",
            "CPV R$",
            "Despesas R$",
            "Resultado R$",
          ],
          a.monthly.map((r) => [
            month(r.month),
            money(r.netRevenue),
            money(r.cogs),
            money(r.operating),
            money(r.result),
          ]),
        ),
      )}${card(
        "Custos informados",
        table(
          ["Mês", "CPV R$", "Observação", "Ação"],
          state.data.costs
            .filter((c) => c.month >= from && c.month <= to)
            .map((c) => [
              month(c.month),
              money(c.amount),
              esc(c.note),
              button("cost", "Editar", c.month.slice(0, 7)),
            ]),
        ),
      )}`;
    }
    if (state.page === "performance") {
      subtitle = "Compare os meses, acompanhe suas metas e controle os gastos.";
      actions = button("target", "+ Meta ou orçamento", "", "");
      const totalTargets = state.data.targets.filter(
          (r) => !r.category_id && r.month >= from && r.month <= to,
        ),
        revenueTarget = totalTargets
          .filter((r) => r.kind === "REVENUE")
          .reduce((s, r) => s + num(r.amount), 0),
        expenseTarget = totalTargets
          .filter((r) => r.kind === "EXPENSE")
          .reduce((s, r) => s + num(r.amount), 0);
      const totalExpense =
        t.deductions + t.cogs + t.operating + t.financialOut + t.writeoff;
      body = `<div class="kpis">${kpi("Receita / meta", pct(t.revenue, revenueTarget), money(t.revenue) + " de " + money(revenueTarget), true)}${kpi("Despesas / orçamento", pct(totalExpense, expenseTarget), money(totalExpense) + " de " + money(expenseTarget))}${kpi("Margem gerencial", pct(t.result, t.netRevenue), a.missingCosts.length ? "CPV pendente" : "Resultado / receita líquida")}${kpi("Resultado acumulado", money(t.result), "Período selecionado")}</div><div class="grid">${card("Comparação entre meses", chart(a.monthly))}${card("Categorias de saída", categoryBars(a))}</div>${card(
        "Metas e orçamento",
        table(
          [
            "Mês",
            "Tipo",
            "Categoria",
            "Planejado R$",
            "Realizado R$",
            "Atingimento",
            "Ação",
          ],
          state.data.targets
            .filter((r) => r.month >= from && r.month <= to)
            .map((r) => {
              const analysis = E.analyze(
                state.data,
                state.catalog,
                r.month,
                E.addDays(E.addMonths(r.month, 1), -1),
              );
              const realized = r.category_id
                ? analysis.byCategory.get(r.category_id) || 0
                : r.kind === "REVENUE"
                  ? analysis.totals.revenue
                  : analysis.totals.deductions +
                    analysis.totals.cogs +
                    analysis.totals.operating +
                    analysis.totals.financialOut +
                    analysis.totals.writeoff;
              return [
                month(r.month),
                r.kind === "REVENUE"
                  ? "Meta de receita"
                  : "Orçamento de despesa",
                esc(
                  state.catalog.categories.find((c) => c.id === r.category_id)
                    ?.name || "Total",
                ),
                money(r.amount),
                money(realized),
                pct(realized, num(r.amount)),
                button("target", "Editar", r.id),
              ];
            }),
        ),
      )}`;
    }
    if (state.page === "accounts") {
      subtitle = "Contas bancárias, dinheiro, aplicações e cartões da empresa.";
      actions =
        button("loan", "Registrar empréstimo") +
        button("transfer", "Transferência") +
        button("account", "+ Nova conta", "", "");
      body = `<div class="account-grid">${state.catalog.accounts.map((account) => `<section class="account-card"><div class="card-head"><div><h3>${esc(account.name)}</h3><p>${esc(labels[account.kind])}${account.bank ? " · " + esc(account.bank) : ""}</p></div>${badge(account.active ? "Ativa" : "Inativa")}</div><div class="account-value ${num(account.balance) < 0 ? "negative" : ""}">${money(account.balance)}</div><p>Saldo inicial: ${money(account.opening_balance)} em ${day(account.opening_date)}</p><div class="actions" style="margin-top:18px">${button("account", "Editar", account.id)}${button("view-account", "Ver movimentos", account.id)}</div></section>`).join("") || '<div class="empty">Cadastre a primeira conta para começar.</div>'}</div>${card(
        "Movimentações",
        paged(
          [
            "Data",
            "Conta",
            "Descrição",
            "Tipo",
            "Valor R$",
            "Situação",
            "Ações",
          ],
          state.data.movements
            .filter((m) => !state.account || m.account_id === state.account)
            .map((m) => [
              day(m.date),
              esc(m.account_name),
              esc(m.description),
              esc(labels[m.kind] || m.kind),
              `<span class="${num(m.amount) > 0 ? "positive" : "negative"}">${money(m.amount)}</span>`,
              badge(m.reversed_at ? "Estornado" : "Confirmado"),
              m.reversed_at
                ? ""
                : `<div class="row-actions">${button("reverse", "Estornar", m.id)}${m.kind === "SETTLEMENT" ? button("refund", "Devolução", m.id) : ""}${m.kind === "ADJUSTMENT" ? button("classify", "Classificar", m.id) : ""}</div>`,
            ]),
        ),
        "Movimentos efetivos. Para cheques, informe a data de compensação.",
        state.account ? button("all-accounts", "Mostrar todas") : "",
      )}`;
    }
    if (state.page === "parties") {
      subtitle =
        "Um cadastro simples para quem compra e fornece para a empresa.";
      actions = button("party", "+ Cadastrar pessoa", "", "");
      body = card(
        "Clientes e fornecedores",
        table(
          ["Nome", "Tipo", "Situação", "Ação"],
          state.catalog.parties.map((p) => [
            esc(p.name),
            esc(labels[p.role]),
            badge(p.active ? "Ativo" : "Inativo"),
            button("party", "Editar", p.id),
          ]),
        ),
      );
    }
    if (state.page === "categories") {
      subtitle = "Organize seus lançamentos e a composição dos resultados.";
      actions = button("category", "+ Nova categoria", "", "");
      body = card(
        "Plano de categorias",
        table(
          ["Categoria", "Tipo", "Classificação", "Situação", "Ação"],
          state.catalog.categories.map((c) => [
            esc(c.name),
            esc(labels[c.direction]),
            esc(labels[c.group_name]),
            badge(c.active ? "Ativa" : "Inativa"),
            button("category", "Editar", c.id),
          ]),
        ),
        "Insumos e produção são incluídos no CPV mensal, sem desconto duplicado na DRE.",
      );
    }
    if (state.page === "reconciliation") {
      subtitle =
        "Confira o extrato e vincule cada valor às movimentações registradas.";
      actions = button("import-statement", "Importar extrato", "", "");
      const statements = state.data.statements.filter(
        (s) => !state.account || s.account_id === state.account,
      );
      body = `<section class="card"><div class="filters"><label class="form-field">Conta<select id="reconcile-account">${option("", "Todas as contas", state.account)}${state.catalog.accounts.map((a) => option(a.id, a.name, state.account)).join("")}</select></label></div>${paged(
        [
          "Data",
          "Conta / descrição",
          "Valor R$",
          "Conciliado R$",
          "Situação",
          "Ação",
        ],
        statements.map((s) => {
          const matched = state.data.matches
            .filter((m) => m.statement_id === s.id)
            .reduce((sum, m) => sum + num(m.amount), 0);
          return [
            day(s.date),
            esc(
              state.catalog.accounts.find((a) => a.id === s.account_id)?.name,
            ) + `<small class="secondary-text">${esc(s.description)}</small>`,
            money(s.amount),
            money(matched),
            badge(
              matched === Math.abs(num(s.amount))
                ? "Conciliado"
                : matched
                  ? "Parcial"
                  : "Pendente",
            ),
            `<div class="row-actions">${matched < Math.abs(num(s.amount)) ? button("match", "Conciliar", s.id) : ""}${matched ? button("unmatch", "Desfazer", s.id) : ""}</div>`,
          ];
        }),
      )}</section><div class="info">Importar o extrato não cria pagamentos automaticamente. Vincule aos movimentos existentes ou registre uma movimentação identificada. Confira conta, valor e data antes de confirmar.</div>`;
    }
    if (state.page === "imports") {
      subtitle =
        "Use o modelo para importar lançamentos e confira antes de salvar.";
      actions = "";
      body = `<div class="equal-grid">${card("Lançamentos por planilha", '<p>Preencha o modelo com pessoa, categoria, valor, competência e vencimento. Cada linha precisa de uma referência única.</p><div class="actions" style="margin-top:20px">' + button("download-template", "Baixar modelo Excel") + button("import-entries", "Selecionar arquivo", "", "") + "</div>", "Formatos XLSX e CSV · até 1.000 linhas por arquivo")}${card("Extrato bancário", '<p>Selecione a conta e importe as movimentações. O sistema identifica registros já importados antes da confirmação.</p><div class="actions" style="margin-top:20px">' + button("download-statement-template", "Modelo CSV/Excel") + button("import-statement", "Importar OFX ou CSV", "", "") + "</div>", "As movimentações serão conferidas na Conciliação.")}</div><div class="info">Datas: AAAA-MM-DD ou DD/MM/AAAA. Valores: até duas casas decimais. As categorias devem existir; novas pessoas são cadastradas durante a importação. O modelo contém uma linha de exemplo: substitua-a pelos seus dados.</div>`;
    }
    if (state.page === "settings") {
      subtitle = "Acesso, segurança e histórico do financeiro.";
      actions = button("refresh", "Atualizar informações");
      body =
        card(
          "Dados do acesso",
          `<div class="details-list"><p><strong>Empresa:</strong> LS Embalagens</p><p><strong>Gestor:</strong> ${esc(state.manager.name)}</p><p><strong>E-mail:</strong> ${esc(state.manager.email)}</p><p><strong>Recuperação:</strong> utilize o código guardado no cadastro inicial, na opção “Esqueci minha senha”.</p></div>`,
        ) +
        card(
          "Cópias de segurança",
          `<div class="info ${!state.data.backup || Date.now() - new Date(state.data.backup.completed_at).getTime() > 3600000 ? "warning" : ""}">${state.data.backup ? "Última cópia confirmada: " + esc(new Date(state.data.backup.completed_at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })) : "Ainda não existe uma cópia externa confirmada."}</div><p>Objetivo: recuperar dados com perda máxima de uma hora. A execução automática e o destino externo precisam estar configurados no ambiente de hospedagem. Exportações em Excel são relatórios e não substituem a cópia integral do banco.</p>`,
        ) +
        card(
          "Histórico de alterações",
          '<div id="history-results" aria-live="polite">Carregando histórico…</div>',
          "Os registros financeiros são preservados, inclusive após estornos.",
        );
    }
    if (
      a.unidentified &&
      ["overview", "dre", "performance"].includes(state.page)
    )
      body =
        '<div class="info warning">Há ' +
        a.unidentified +
        " movimento(s) a identificar no período. Eles já afetam o saldo bancário, mas o resultado ficará incompleto até a classificação.</div>" +
        body;
    $("#app").innerHTML =
      `<div class="page-heading"><div><span class="eyebrow">CONTROLE E PLANEJAMENTO</span><h1>${esc(page[1])}</h1><p>${esc(subtitle)}</p></div><div class="actions">${actions}</div></div>${showPeriod ? period() : ""}${body}`;
    if (state.page === "settings")
      api("finance/history")
        .then((rows) => {
          if ($("#history-results"))
            $("#history-results").innerHTML = table(
              ["Data", "Ação", "Registro"],
              rows.map((r) => [
                esc(new Date(r.created_at).toLocaleString("pt-BR")),
                esc(labels[r.action] || r.action),
                esc(r.entity),
              ]),
            );
        })
        .catch((e) => toast(e.message, true));
  }
  function accountOptions() {
    return state.catalog.accounts
      .filter((a) => a.active)
      .map((a) => [a.id, a.name]);
  }
  function methods(selected = "TRANSFER") {
    return select(
      "method",
      ["PIX", "BOLETO", "TRANSFER", "CASH", "CARD", "CHECK"].map((k) => [
        k,
        labels[k],
      ]),
      selected,
      null,
    );
  }
  function catalogForm(type, id) {
    const tableName = {
        account: "accounts",
        party: "parties",
        category: "categories",
      }[type],
      old = state.catalog[tableName].find((x) => x.id === id),
      v = old || {};
    let content = field(
      "Nome",
      input("name", "text", v.name || "", 'required maxlength="160"'),
      "",
      true,
    );
    if (type === "account")
      content +=
        field(
          "Tipo de conta",
          select(
            "kind",
            ["BANK", "CASH", "APPLICATION", "CREDIT_CARD"].map((k) => [
              k,
              labels[k],
            ]),
            v.kind || "BANK",
            null,
          ),
        ) +
        field(
          "Banco / instituição",
          input("bank", "text", v.bank || "", 'maxlength="120"'),
        ) +
        field(
          "Data do saldo inicial",
          input(
            "openingDate",
            "date",
            v.opening_date || state.data.today,
            "required",
          ),
        ) +
        field(
          "Saldo inicial (R$)",
          input(
            "openingBalance",
            "number",
            decimal(v.opening_balance),
            'step="0.01" required',
          ),
          "Use saldo negativo para dívidas de cartão.",
        );
    if (type === "party")
      content += field(
        "Tipo",
        select(
          "role",
          ["CLIENT", "SUPPLIER", "BOTH"].map((k) => [k, labels[k]]),
          v.role || "BOTH",
          null,
        ),
        "A mesma pessoa pode ser cliente e fornecedor.",
        true,
      );
    if (type === "category")
      content +=
        field(
          "Tipo",
          select(
            "direction",
            [
              ["OUT", "Saída / pagar"],
              ["IN", "Entrada / receber"],
            ],
            v.direction || "OUT",
            null,
          ),
        ) +
        field(
          "Classificação na DRE",
          select(
            "group",
            Object.keys(labels)
              .filter((k) =>
                [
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
                ].includes(k),
              )
              .map((k) => [k, labels[k]]),
            v.group_name || "OPERATING",
            null,
          ),
        );
    if (old)
      content += field(
        "Situação",
        select(
          "active",
          [
            ["true", "Ativo"],
            ["false", "Inativo"],
          ],
          String(v.active),
          null,
        ),
        "Registros inativos permanecem no histórico.",
        true,
      );
    modal(
      (old ? "Editar " : "Cadastrar ") +
        { account: "conta", party: "pessoa", category: "categoria" }[type],
      content,
      async (b) => {
        if (type === "account") b.openingBalance = Number(b.openingBalance);
        if (old) b.active = b.active === "true";
        await api(
          "finance/catalogs/" + tableName + (old ? "/" + old.id : ""),
          b,
          old ? "PATCH" : "POST",
        );
      },
    );
  }
  function entryForm(id) {
    const e = state.data.entries.find((x) => x.id === id),
      direction = e?.direction || (state.page === "receivables" ? "IN" : "OUT");
    if (!state.catalog.parties.some((p) => p.active)) {
      toast("Cadastre primeiro um cliente ou fornecedor.");
      return catalogForm("party");
    }
    const categories = (dir) =>
        state.catalog.categories
          .filter((c) => c.active && c.direction === dir)
          .map((c) => [c.id, c.name]),
      people = (dir) =>
        state.catalog.parties
          .filter(
            (p) =>
              p.active &&
              (p.role === "BOTH" ||
                p.role === (dir === "IN" ? "CLIENT" : "SUPPLIER")),
          )
          .map((p) => [p.id, p.name]);
    modal(
      e ? "Editar lançamento" : "Novo lançamento",
      field(
        "Tipo",
        select(
          "direction",
          [
            ["OUT", "Conta a pagar"],
            ["IN", "Conta a receber"],
          ],
          direction,
          null,
        ),
      ) +
        field(
          "Cliente ou fornecedor",
          select("partyId", people(direction), e?.party_id),
        ) +
        field(
          "Descrição",
          input(
            "description",
            "text",
            e?.description || "",
            'required maxlength="250"',
          ),
          "",
          true,
        ) +
        field(
          "Categoria",
          select("categoryId", categories(direction), e?.category_id),
        ) +
        amountField(
          "amount",
          e ? "Valor do título (R$)" : "Valor total / valor mensal (R$)",
          e ? decimal(e.amount) : "",
        ) +
        field(
          "Data de competência",
          input(
            "competence",
            "date",
            e?.competence || state.data.today,
            "required",
          ),
          "Mês ao qual pertence no resultado.",
        ) +
        field(
          "Vencimento",
          input("dueDate", "date", e?.due_date || state.data.today, "required"),
        ) +
        (!e
          ? field(
              "Parcelas",
              input(
                "installments",
                "number",
                "1",
                'min="1" max="120" required',
              ),
              "O valor total é dividido entre as parcelas.",
            ) +
            field(
              "Repetir por quantos meses?",
              input("repeat", "number", "1", 'min="1" max="120" required'),
              "Na recorrência, o valor se repete a cada mês.",
            ) +
            field(
              "Reajuste a cada 12 meses (%)",
              input(
                "annualAdjustment",
                "number",
                "0",
                'step="0.01" min="0" max="100"',
              ),
              "Aplica-se somente às repetições.",
            )
          : "") +
        field(
          "Valor estimado?",
          select(
            "estimated",
            [
              ["false", "Não — valor confirmado"],
              ["true", "Sim — previsão a confirmar"],
            ],
            String(e?.estimated || false),
            null,
          ),
          "Estimativas entram na projeção, mas não na DRE ou nas baixas.",
        ),
      async (b) => {
        for (const k of [
          "amount",
          "installments",
          "repeat",
          "annualAdjustment",
        ])
          if (k in b) b[k] = Number(b[k]);
        b.estimated = b.estimated === "true";
        await api(
          "finance/entries" + (e ? "/" + e.id : ""),
          b,
          e ? "PATCH" : "POST",
        );
      },
    );
    $("#modal-form [name=direction]").addEventListener("change", (event) => {
      const dir = event.target.value;
      $("#modal-form [name=categoryId]").innerHTML =
        option("", "Selecione") +
        categories(dir)
          .map(([id, name]) => option(id, name))
          .join("");
      $("#modal-form [name=partyId]").innerHTML =
        option("", "Selecione") +
        people(dir)
          .map(([id, name]) => option(id, name))
          .join("");
    });
  }
  function settle(ids, anticipate = false) {
    const entries = ids
      .map((id) => state.data.entries.find((e) => e.id === id))
      .filter(Boolean);
    if (!entries.length)
      return toast("Selecione pelo menos um título em aberto.");
    if (!accountOptions().length) return catalogForm("account");
    if (
      entries.some(
        (e) =>
          e.direction !== entries[0].direction ||
          e.estimated ||
          e.status !== "OPEN" ||
          !num(e.outstanding),
      )
    )
      return toast(
        "Selecione títulos confirmados, em aberto e do mesmo tipo.",
        true,
      );
    const single = entries.length === 1;
    let content =
      `<div class="full info">${anticipate ? "Antecipação bancária: a taxa será descontada do crédito recebido." : "Informe o principal que será liquidado. Descontos, retenções e encargos ajustam o valor efetivamente movimentado."}</div>` +
      field("Conta", select("accountId", accountOptions())) +
      field(
        "Data efetiva",
        input(
          "date",
          "date",
          state.data.today,
          `required max="${state.data.today}"`,
        ),
        "Para cheque, informe a compensação.",
      ) +
      field("Forma", methods(anticipate ? "CARD" : "TRANSFER")) +
      field(
        "Descrição",
        input(
          "description",
          "text",
          anticipate ? "Antecipação bancária" : "Liquidação financeira",
          "required",
        ),
      );
    for (const e of entries)
      content += amountField(
        "amount_" + e.id,
        esc(e.party_name) + " · saldo " + money(e.outstanding),
        decimal(e.outstanding),
      );
    if (anticipate)
      content += amountField(
        "anticipationFee",
        "Taxa total da antecipação (R$)",
        "0.00",
        true,
      );
    else if (single)
      for (const [key, label] of [
        ["discount", "Desconto"],
        ["interest", "Juros"],
        ["fine", "Multa"],
        ["fee", "Tarifa / taxa"],
        ["withheld", "Retenção"],
      ])
        content += amountField(key, label + " (R$)", "0.00", true);
    modal(
      anticipate
        ? "Antecipar recebíveis"
        : entries[0].direction === "IN"
          ? "Registrar recebimento"
          : "Registrar pagamento",
      content,
      async (b) => {
        const allocations = entries.map((e) => ({
          entryId: e.id,
          amount: Number(b["amount_" + e.id]),
          ...Object.fromEntries(
            ["discount", "interest", "fine", "fee", "withheld"].map((k) => [
              k,
              single && !anticipate ? Number(b[k] || 0) : 0,
            ]),
          ),
        }));
        if (anticipate) {
          const fee = Math.round(Number(b.anticipationFee) * 100),
            total = allocations.reduce(
              (sum, a) => sum + Math.round(a.amount * 100),
              0,
            );
          let remaining = fee;
          allocations.forEach((a, i) => {
            const share =
              i === allocations.length - 1
                ? remaining
                : Math.floor((fee * Math.round(a.amount * 100)) / total);
            a.fee = share / 100;
            remaining -= share;
          });
        }
        await api("finance/settlements", {
          accountId: b.accountId,
          date: b.date,
          method: b.method,
          description: b.description,
          allocations,
        });
        state.selected.clear();
      },
      "Confirmar",
    );
  }
  function entryDetails(id) {
    const e = state.data.entries.find((e) => e.id === id);
    if (!e) return;
    const settlements = state.data.settlements.filter((s) => s.entry_id === id),
      applications = state.data.advances.filter((a) => a.entry_id === id),
      events = state.data.events.filter((x) => x.entry_id === id);
    let body = `<div class="full details-list"><p><strong>${esc(e.party_name)}</strong> · ${esc(e.description)}</p><p>Competência: ${day(e.competence)} · Vencimento: ${day(e.due_date)}</p><p>Valor: <strong>${money(e.amount)}</strong> · Em aberto: <strong>${money(e.outstanding)}</strong></p><p>${badge(E.status(e, state.data.today))}</p></div><div class="full actions">`;
    if (e.status === "OPEN" && num(e.outstanding) > 0) {
      body += button("edit-entry", "Editar / confirmar valor", id);
      if (!e.estimated)
        body +=
          button("settle", e.direction === "OUT" ? "Pagar" : "Receber", id) +
          button("apply-advance", "Usar adiantamento", id) +
          button("renegotiate", "Renegociar", id) +
          button("collection", "Registrar contato", id) +
          button("writeoff", "Baixa sem caixa", id);
      body += button("cancel-entry", "Cancelar título", id);
    }
    body +=
      '</div><div class="full">' +
      table(
        [
          "Data",
          "Principal R$",
          "Desconto R$",
          "Encargos R$",
          "Retenção R$",
          "Situação",
        ],
        settlements.map((s) => {
          const m = state.data.movements.find((m) => m.id === s.movement_id);
          return [
            day(m?.date),
            money(s.principal),
            money(s.discount),
            money(num(s.interest) + num(s.fine) + num(s.fee)),
            money(s.withheld),
            m?.reversed_at ? "Estornado" : "Confirmado",
          ];
        }),
      ) +
      "</div>";
    if (applications.length)
      body +=
        '<div class="full">' +
        table(
          ["Adiantamento usado R$", "Data", "Ação"],
          applications.map((a) => [
            money(a.amount),
            day(a.date),
            a.reversed_at
              ? "Desfeito"
              : button("reverse-advance", "Desfazer uso", a.id),
          ]),
        ) +
        "</div>";
    if (events.length)
      body +=
        '<div class="full">' +
        table(
          ["Data", "Registro", "Observação"],
          events.map((x) => [
            day(x.date),
            esc(labels[x.kind] || x.kind),
            esc(x.note) +
              (x.next_date ? " · Próximo contato: " + day(x.next_date) : ""),
          ]),
        ) +
        "</div>";
    modal("Detalhes do lançamento", body);
  }
  function actionForm(id, action) {
    const e = state.data.entries.find((e) => e.id === id);
    let content = field(
      "Motivo / observação",
      input("reason", "text", "", 'required maxlength="300"'),
      "",
      true,
    );
    if (action === "COLLECTION" || action === "WRITE_OFF")
      content += field(
        "Data",
        input(
          "date",
          "date",
          state.data.today,
          `required max="${state.data.today}"`,
        ),
      );
    if (action === "COLLECTION")
      content += field("Próximo contato", input("nextDate", "date"));
    if (action === "RENEGOTIATE")
      content =
        `<div class="full info">Saldo a renegociar: ${money(e.outstanding)}. Os novos títulos substituem o saldo e não geram receita ou despesa novamente. Encargos adicionais podem ser informados na liquidação.</div>` +
        content +
        field(
          "Novo vencimento inicial",
          input("dueDate", "date", state.data.today, "required"),
        ) +
        field(
          "Quantidade de parcelas",
          input("installments", "number", "1", 'min="1" max="120" required'),
        );
    if (action === "WRITE_OFF")
      content =
        `<div class="full info warning">O saldo de ${money(e.outstanding)} será encerrado sem movimentar dinheiro. Esta operação fica registrada no histórico.</div>` +
        content;
    modal(
      labels[action],
      content,
      async (b) => {
        b.action = action;
        if (b.installments) b.installments = Number(b.installments);
        if (!b.nextDate) delete b.nextDate;
        await api("finance/entries/" + id + "/action", b);
      },
      "Confirmar",
    );
  }
  function transferForm() {
    if (accountOptions().length < 2)
      return toast("Cadastre pelo menos duas contas para transferir.");
    modal(
      "Transferir entre contas",
      field("Origem", select("from", accountOptions())) +
        field("Destino", select("to", accountOptions())) +
        amountField("amount", "Valor (R$)") +
        field(
          "Data",
          input(
            "date",
            "date",
            state.data.today,
            `required max="${state.data.today}"`,
          ),
        ) +
        field(
          "Descrição",
          input(
            "description",
            "text",
            "Transferência entre contas",
            "required",
          ),
          "",
          true,
        ),
      async (b) => {
        b.amount = Number(b.amount);
        await api("finance/transfers", b);
      },
    );
  }
  function advanceForm() {
    if (!accountOptions().length) return catalogForm("account");
    modal(
      "Registrar adiantamento",
      field(
        "Tipo",
        select(
          "direction",
          [
            ["OUT", "Adiantamento a fornecedor"],
            ["IN", "Adiantamento de cliente"],
          ],
          "OUT",
          null,
        ),
      ) +
        field(
          "Pessoa",
          select(
            "partyId",
            state.catalog.parties
              .filter((p) => p.active)
              .map((p) => [p.id, p.name]),
          ),
        ) +
        field("Conta", select("accountId", accountOptions())) +
        amountField("amount", "Valor (R$)") +
        field(
          "Data efetiva",
          input(
            "date",
            "date",
            state.data.today,
            `required max="${state.data.today}"`,
          ),
        ) +
        field("Forma", methods()) +
        field(
          "Descrição",
          input("description", "text", "Adiantamento", "required"),
          "",
          true,
        ),
      async (b) => {
        b.amount = Number(b.amount);
        await api("finance/advances", b);
      },
    );
  }
  function applyAdvanceForm(id) {
    const e = state.data.entries.find((e) => e.id === id),
      advances = state.data.movements
        .filter(
          (m) =>
            m.kind === "ADVANCE" &&
            !m.reversed_at &&
            m.party_id === e.party_id &&
            num(m.amount) > 0 === (e.direction === "IN"),
        )
        .map((m) => ({
          ...m,
          remaining:
            Math.abs(num(m.amount)) -
            state.data.advances
              .filter((a) => a.movement_id === m.id && !a.reversed_at)
              .reduce((s, a) => s + num(a.amount), 0),
        }))
        .filter((m) => m.remaining > 0);
    if (!advances.length)
      return toast("Não há adiantamento disponível para essa pessoa e tipo.");
    modal(
      "Utilizar adiantamento",
      field(
        "Crédito disponível",
        select(
          "advanceId",
          advances.map((m) => [m.id, day(m.date) + " · " + money(m.remaining)]),
        ),
        "",
        true,
      ) +
        amountField(
          "amount",
          "Valor a utilizar (R$)",
          decimal(Math.min(advances[0].remaining, num(e.outstanding))),
        ) +
        field(
          "Data de utilização",
          input(
            "date",
            "date",
            state.data.today,
            `required max="${state.data.today}"`,
          ),
        ),
      async (b) => {
        b.amount = Number(b.amount);
        b.entryId = id;
        await api("finance/advances/apply", b);
      },
    );
  }
  function costForm(key) {
    const m = key || state.to,
      old = state.data.costs.find((c) => c.month.slice(0, 7) === m);
    modal(
      "Custo dos produtos vendidos",
      `<div class="full info">Informe o custo dos produtos vendidos no mês, calculado pelo gestor. Inclua os gastos industriais que compõem esse custo para evitar deduções duplicadas.</div>` +
        field("Mês de competência", input("month", "month", m, "required")) +
        amountField(
          "amount",
          "CPV do mês (R$)",
          decimal(old?.amount || 0),
          true,
        ) +
        field(
          "Observação",
          input("note", "text", old?.note || "", 'maxlength="500"'),
          "",
          true,
        ),
      async (b) => {
        b.amount = Number(b.amount);
        await api("finance/costs", b);
      },
    );
  }
  function targetForm(id) {
    const old = state.data.targets.find((t) => t.id === id);
    const kind = old?.kind || "REVENUE";
    const options = (k) =>
      state.catalog.categories
        .filter(
          (c) => c.active && c.direction === (k === "REVENUE" ? "IN" : "OUT"),
        )
        .map((c) => [c.id, c.name]);
    modal(
      "Meta ou orçamento",
      field(
        "Mês",
        input("month", "month", old?.month.slice(0, 7) || state.to, "required"),
      ) +
        field(
          "Tipo",
          select(
            "kind",
            [
              ["REVENUE", "Meta de receita"],
              ["EXPENSE", "Orçamento de despesa"],
            ],
            kind,
            null,
          ),
        ) +
        field(
          "Categoria (opcional)",
          select(
            "categoryId",
            options(kind),
            old?.category_id || "",
            "Total do mês",
          ),
          "O total e as metas por categoria são independentes.",
        ) +
        amountField(
          "amount",
          "Valor planejado (R$)",
          old ? decimal(old.amount) : "",
          true,
        ),
      async (b) => {
        b.amount = Number(b.amount);
        await api("finance/targets", b);
      },
    );
    const category = $("#modal-form [name=categoryId]");
    category.required = false;
    $("#modal-form [name=kind]").onchange = (event) =>
      (category.innerHTML =
        option("", "Total do mês") +
        options(event.target.value)
          .map(([id, name]) => option(id, name))
          .join(""));
  }
  function adjustmentForm(statement) {
    if (!accountOptions().length) return catalogForm("account");
    const sign = statement ? (num(statement.amount) > 0 ? "IN" : "OUT") : null;
    modal(
      statement ? "Registrar movimento do extrato" : "Movimentação direta",
      `<div class="full info">Use para tarifas, rendimentos, aportes e outras movimentações sem título. Para quitar uma conta a pagar ou receber, utilize a baixa do título.</div>` +
        field(
          "Conta",
          select("accountId", accountOptions(), statement?.account_id),
        ) +
        field(
          "Categoria",
          select(
            "categoryId",
            state.catalog.categories
              .filter((c) => c.active && (!sign || c.direction === sign))
              .map((c) => [
                c.id,
                (c.direction === "IN" ? "Entrada: " : "Saída: ") + c.name,
              ]),
          ),
        ) +
        amountField(
          "amount",
          "Valor (R$)",
          statement ? decimal(Math.abs(num(statement.amount))) : "",
        ) +
        field(
          "Data",
          input(
            "date",
            "date",
            statement?.date || state.data.today,
            `required max="${state.data.today}"`,
          ),
        ) +
        field(
          "Descrição",
          input(
            "description",
            "text",
            statement?.description || "",
            "required",
          ),
          "",
          true,
        ),
      async (b) => {
        b.amount = Number(b.amount);
        if (statement)
          await api("finance/statements/" + statement.id + "/record", b);
        else await api("finance/adjustments", b);
      },
    );
  }
  function refundForm(id) {
    const m = state.data.movements.find((m) => m.id === id),
      direction = num(m.amount) > 0 ? "OUT" : "IN";
    modal(
      "Registrar devolução",
      `<div class="full info">Uma devolução registra uma nova movimentação de dinheiro e preserva a liquidação original. Para corrigir um lançamento incorreto, utilize Estornar.</div>` +
        field("Conta", select("accountId", accountOptions(), m.account_id)) +
        field(
          "Data efetiva",
          input(
            "date",
            "date",
            state.data.today,
            `required max="${state.data.today}"`,
          ),
        ) +
        amountField("amount", "Valor devolvido (R$)") +
        field(
          "Categoria",
          select(
            "categoryId",
            state.catalog.categories
              .filter((c) => c.active && c.direction === direction)
              .map((c) => [c.id, c.name]),
            state.catalog.categories.find(
              (c) =>
                c.name ===
                (direction === "OUT"
                  ? "Devoluções de vendas"
                  : "Estorno de despesas"),
            )?.id,
          ),
        ) +
        field("Motivo", input("description", "text", "", "required"), "", true),
      async (b) => {
        b.originalId = id;
        b.amount = Number(b.amount);
        await api("finance/refunds", b);
      },
    );
  }
  function loanForm() {
    if (!accountOptions().length) return catalogForm("account");
    modal(
      "Registrar empréstimo ou financiamento",
      `<div class="full info">Informe o principal recebido e o total de juros e tarifas do contrato. Serão criados compromissos separados para amortização e encargos, sem contar o principal como despesa na DRE.</div>` +
        field(
          "Banco / credor",
          select(
            "partyId",
            state.catalog.parties
              .filter((p) => p.active && p.role !== "CLIENT")
              .map((p) => [p.id, p.name]),
          ),
        ) +
        field("Conta do crédito", select("accountId", accountOptions())) +
        field(
          "Descrição do contrato",
          input("description", "text", "", "required"),
          "",
          true,
        ) +
        amountField("amount", "Principal recebido (R$)") +
        amountField("interest", "Total de juros e tarifas (R$)", "0.00", true) +
        field(
          "Data do crédito",
          input(
            "date",
            "date",
            state.data.today,
            `required max="${state.data.today}"`,
          ),
        ) +
        field(
          "Primeiro vencimento",
          input(
            "dueDate",
            "date",
            E.addMonths(state.data.today, 1),
            "required",
          ),
        ) +
        field(
          "Parcelas mensais",
          input("installments", "number", "12", 'min="1" max="120" required'),
          "A distribuição é igual; corrija os valores conforme o contrato quando necessário.",
        ),
      async (b) => {
        for (const k of ["amount", "interest", "installments"])
          b[k] = Number(b[k]);
        await api("finance/loans", b);
      },
    );
  }
  function matchForm(id) {
    const s = state.data.statements.find((s) => s.id === id),
      assigned = state.data.matches
        .filter((x) => x.statement_id === id)
        .reduce((sum, x) => sum + num(x.amount), 0),
      remaining = Math.abs(num(s.amount)) - assigned;
    const movements = state.data.movements
      .filter(
        (m) =>
          !m.reversed_at &&
          m.account_id === s.account_id &&
          Math.sign(num(m.amount)) === Math.sign(num(s.amount)),
      )
      .map((m) => ({
        ...m,
        available:
          Math.abs(num(m.amount)) -
          state.data.matches
            .filter((x) => x.movement_id === m.id)
            .reduce((sum, x) => sum + num(x.amount), 0),
      }))
      .filter((m) => m.available > 0);
    modal(
      "Conciliar movimentação",
      `<div class="full info">${esc(s.description)} · ${day(s.date)} · pendente: ${money(remaining)}</div><div class="full">${table(
        ["Selecionar", "Movimento / data", "Disponível R$", "Conciliar R$"],
        movements.map((m) => [
          `<input type="checkbox" name="include_${m.id}" aria-label="Selecionar ${esc(m.description)}">`,
          esc(m.description) +
            `<small class="secondary-text">${day(m.date)}</small>`,
          money(m.available),
          input(
            "match_" + m.id,
            "number",
            decimal(Math.min(m.available, remaining)),
            `step="0.01" min="0.01" max="${decimal(m.available)}" aria-label="Valor a conciliar"`,
          ),
        ]),
      )}</div><div class="full actions">${assigned === 0 ? button("record-statement", "Registrar um novo movimento", id) + button("pending-statement", "Registrar como não identificado", id) : ""}</div>`,
      async (b) => {
        const selected = movements
          .filter((m) => b["include_" + m.id])
          .map((m) => ({ id: m.id, amount: Number(b["match_" + m.id]) }));
        if (!selected.length)
          throw new Error("Selecione pelo menos uma movimentação.");
        await api("finance/matches", { statementId: id, movements: selected });
      },
      "Confirmar conciliação",
    );
  }
  async function fileContent(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(",")[1]);
      reader.onerror = () =>
        reject(new Error("Não foi possível ler o arquivo."));
      reader.readAsDataURL(file);
    });
  }
  function importForm(type) {
    const statement = type === "statements";
    state.importPreview = null;
    modal(
      statement ? "Importar extrato" : "Importar lançamentos",
      (statement
        ? field("Conta", select("accountId", accountOptions()), "", true)
        : "") +
        field(
          "Arquivo",
          `<input type="file" name="file" accept="${statement ? ".ofx,.csv" : ".csv,.xlsx"}" required>`,
          "Até 3 MB e 1.000 linhas por arquivo.",
          true,
        ) +
        '<div id="import-preview" class="full"></div>',
      async (b, form) => {
        const file = form.elements.file.files[0];
        if (!file) throw new Error("Selecione um arquivo.");
        if (file.size > 3000000) throw new Error("Arquivo acima de 3 MB.");
        const signature =
          file.name +
          ":" +
          file.lastModified +
          ":" +
          file.size +
          ":" +
          (b.accountId || "");
        if (
          !state.importPreview ||
          state.importPreview.signature !== signature
        ) {
          const payload = {
            filename: file.name,
            content: await fileContent(file),
            ...(statement ? { accountId: b.accountId } : {}),
          };
          const preview = await api(
            "finance/imports/" + type + "/preview",
            payload,
          );
          state.importPreview = { signature, payload, preview };
          const rows = preview.rows;
          $("#import-preview").innerHTML =
            `<div class="info ${preview.invalid ? "warning" : ""}">${preview.invalid ? "Há " + preview.invalid + " linha(s) inválida(s). Corrija o arquivo antes de confirmar." : statement ? preview.newRows + " novo(s) movimento(s)." : preview.valid + " lançamento(s) prontos para importar."}</div><div class="preview-rows">${table(
              ["Linha", "Resultado"],
              rows.map((r) => [
                r.line,
                esc(
                  r.valid
                    ? r.duplicate
                      ? "Já importado — será ignorado"
                      : statement
                        ? day(r.date) +
                          " · " +
                          r.description +
                          " · " +
                          money(r.amount)
                        : r.entry.description +
                          " · " +
                          money(Math.round(r.entry.amount * 100)) +
                          " · " +
                          r.person
                    : r.error,
                ),
              ]),
            )}</div>`;
          form.querySelector("[type=submit]").textContent = preview.invalid
            ? "Conferir outro arquivo"
            : "Confirmar importação";
          return false;
        }
        if (state.importPreview.preview.invalid)
          throw new Error("Corrija o arquivo e selecione a versão atualizada.");
        const result = await api(
          "finance/imports/" + type + "/confirm",
          state.importPreview.payload,
        );
        state.importPreview = null;
        toast(result.count + " registro(s) importado(s).");
      },
      "Conferir arquivo",
    );
  }
  async function download(path, filename) {
    const response = await fetch("/api/finance/" + path, {
      credentials: "same-origin",
    });
    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.message || "Não foi possível exportar.");
    }
    const url = URL.createObjectURL(await response.blob()),
      a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  document.addEventListener("submit", (event) => {
    const f = event.target;
    if (f.id === "period-form") {
      event.preventDefault();
      const b = Object.fromEntries(new FormData(f));
      if (
        b.from > b.to ||
        Number(b.to.slice(0, 4)) * 12 +
          Number(b.to.slice(5)) -
          Number(b.from.slice(0, 4)) * 12 -
          Number(b.from.slice(5)) >
          59
      )
        return toast("Selecione um período de até 60 meses.", true);
      state.from = b.from;
      state.to = b.to;
      state.rowsPage = 1;
      state.selected.clear();
      render();
    }
    if (f.id === "filters") {
      event.preventDefault();
      Object.assign(state, Object.fromEntries(new FormData(f)), {
        rowsPage: 1,
      });
      state.selected.clear();
      render();
    }
  });
  document.addEventListener("change", (event) => {
    const el = event.target;
    if (el.dataset.select) {
      el.checked
        ? state.selected.add(el.dataset.select)
        : state.selected.delete(el.dataset.select);
      const label = $(".selection-bar>span");
      if (label)
        label.textContent = state.selected.size + " título(s) selecionado(s)";
    }
    if (["cash-account", "reconcile-account"].includes(el.id)) {
      state.account = el.value;
      state.rowsPage = 1;
      render();
    }
  });
  document.addEventListener("click", async (event) => {
    const auth = event.target.closest("[data-auth]");
    if (auth) return showAuth(auth.dataset.auth);
    const nav = event.target.closest("[data-page]");
    if (nav) {
      state.page = nav.dataset.page;
      state.rowsPage = 1;
      state.selected.clear();
      state.query = "";
      state.status = "all";
      state.category = "";
      state.account = "";
      $("#sidebar").classList.remove("open");
      $("#mobile-menu").setAttribute("aria-expanded", "false");
      render();
      return;
    }
    const frequency = event.target.closest("[data-frequency]");
    if (frequency) {
      state.frequency = frequency.dataset.frequency;
      state.rowsPage = 1;
      render();
      return;
    }
    const target = event.target.closest("[data-action]");
    if (!target) return;
    const action = target.dataset.action,
      id = target.dataset.key;
    try {
      if (action === "close") return $("#modal").close();
      if (action === "new-entry") return entryForm();
      if (["account", "party", "category"].includes(action))
        return catalogForm(action, id);
      if (action === "edit-entry") return entryForm(id);
      if (action === "details") return entryDetails(id);
      if (action === "settle") return settle([id]);
      if (action === "settle-selected" || action === "anticipate")
        return settle([...state.selected], action === "anticipate");
      if (action === "advance") return advanceForm();
      if (action === "apply-advance") return applyAdvanceForm(id);
      if (action === "transfer") return transferForm();
      if (action === "cost") return costForm(id);
      if (action === "target") return targetForm(id);
      if (action === "adjustment") return adjustmentForm();
      if (action === "refund") return refundForm(id);
      if (action === "loan") return loanForm();
      if (action === "match") return matchForm(id);
      if (action === "record-statement")
        return adjustmentForm(state.data.statements.find((s) => s.id === id));
      if (action === "pending-statement") {
        const s = state.data.statements.find((s) => s.id === id);
        return modal(
          "Registrar movimento não identificado",
          '<p class="full">O valor entrará no saldo da conta e ficará fora da DRE até você classificá-lo. Confira antes se já existe um movimento para evitar duplicidade.</p>',
          async () => {
            await api("finance/statements/" + id + "/record", {
              accountId: s.account_id,
              date: s.date,
              amount: Math.abs(num(s.amount)) / 100,
              description: s.description,
              pending: true,
            });
          },
          "Confirmar",
        );
      }
      if (action === "classify") {
        const m = state.data.movements.find((m) => m.id === id);
        return modal(
          "Classificar movimentação",
          field(
            "Categoria",
            select(
              "categoryId",
              state.catalog.categories
                .filter(
                  (c) =>
                    c.active &&
                    c.direction === (num(m.amount) > 0 ? "IN" : "OUT"),
                )
                .map((c) => [c.id, c.name]),
              m.category_id,
            ),
          ) + field("Motivo", input("reason", "text", "", "required")),
          async (b) => {
            await api("finance/movements/" + id + "/category", b, "PATCH");
          },
        );
      }
      if (
        ["cancel-entry", "writeoff", "collection", "renegotiate"].includes(
          action,
        )
      )
        return actionForm(
          id,
          {
            "cancel-entry": "CANCEL",
            writeoff: "WRITE_OFF",
            collection: "COLLECTION",
            renegotiate: "RENEGOTIATE",
          }[action],
        );
      if (action === "reverse" || action === "reverse-advance")
        return modal(
          "Estornar registro",
          field(
            "Motivo do estorno",
            input("reason", "text", "", "required"),
            "",
            true,
          ),
          async (b) => {
            await api(
              "finance/" +
                (action === "reverse" ? "movements" : "advances") +
                "/" +
                id +
                "/reverse",
              b,
            );
          },
          "Confirmar estorno",
        );
      if (action === "unmatch")
        return modal(
          "Desfazer conciliação",
          '<p class="full">Os movimentos serão desvinculados do extrato. Nenhum pagamento será estornado.</p>',
          async () => {
            await api("finance/statements/" + id + "/unmatch", {});
          },
          "Desfazer",
        );
      if (action === "view-account") {
        state.account = id;
        state.rowsPage = 1;
        render();
        return;
      }
      if (action === "all-accounts") {
        state.account = "";
        render();
        return;
      }
      if (action === "go-payables") {
        state.page = "payables";
        state.rowsPage = 1;
        render();
        return;
      }
      if (action === "previous") {
        state.rowsPage = Math.max(1, state.rowsPage - 1);
        render();
        return;
      }
      if (action === "next") {
        state.rowsPage++;
        render();
        return;
      }
      if (action === "refresh") return await load();
      if (action === "import-entries") return importForm("entries");
      if (action === "import-statement") {
        if (!accountOptions().length) return catalogForm("account");
        return importForm("statements");
      }
      if (action === "download-template")
        return await download("template", "modelo-lancamentos.xlsx");
      if (action === "download-statement-template")
        return await download("template?type=statement", "modelo-extrato.csv");
    } catch (e) {
      toast(e.message, true);
    }
  });
  $("#close-modal").onclick = () => $("#modal").close();
  $("#modal").addEventListener("click", (event) => {
    if (event.target === $("#modal")) {
      const r = $("#modal").getBoundingClientRect();
      if (
        event.clientX < r.left ||
        event.clientX > r.right ||
        event.clientY < r.top ||
        event.clientY > r.bottom
      )
        $("#modal").close();
    }
  });
  $("#mobile-menu").onclick = () => {
    const open = $("#sidebar").classList.toggle("open");
    $("#mobile-menu").setAttribute("aria-expanded", String(open));
  };
  $("#logout").onclick = async () => {
    try {
      await api("session/logout", {});
      state.data = null;
      state.selected.clear();
      showAuth();
    } catch (e) {
      toast(e.message, true);
    }
  };
  $("#export").onclick = async () => {
    const [from, to] = dateRange();
    try {
      await download(
        "export?from=" + from + "&to=" + to,
        "LS-Embalagens-" + state.from + "-" + state.to + ".xlsx",
      );
    } catch (e) {
      toast(e.message, true);
    }
  };
  api("session/status")
    .then((s) =>
      s.authenticated
        ? enter(s.manager, s.testMode === true)
        : showAuth(s.configured ? "login" : "setup"),
    )
    .catch((error) => {
      $("#auth-form-container").innerHTML =
        "<h2>Não foi possível conectar</h2><p>" +
        esc(error.message) +
        '</p><button class="button" id="retry">Tentar novamente</button>';
      $("#retry").onclick = () => location.reload();
    });
})();
