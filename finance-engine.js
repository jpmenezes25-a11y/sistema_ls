(function (root, factory) {
  const engine = factory();
  if (typeof module === "object" && module.exports) module.exports = engine;
  else root.LSFinance = engine;
})(typeof window === "object" ? window : globalThis, function () {
  "use strict";
  const n = (value) => Number(value || 0);
  function addDays(day, amount) {
    const d = new Date(day + "T12:00:00Z");
    d.setUTCDate(d.getUTCDate() + amount);
    return d.toISOString().slice(0, 10);
  }
  function addMonths(day, amount) {
    const d = new Date(day + "T12:00:00Z"),
      dom = d.getUTCDate();
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() + amount);
    d.setUTCDate(
      Math.min(
        dom,
        new Date(
          Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0),
        ).getUTCDate(),
      ),
    );
    return d.toISOString().slice(0, 10);
  }
  function status(e, today) {
    if (e.status === "CANCELED") return "Cancelado";
    if (e.status === "RENEGOTIATED") return "Renegociado";
    if (e.status === "LOST") return "Baixa sem caixa";
    if (e.estimated) return "Estimado";
    if (n(e.outstanding) === 0) return "Liquidado";
    if (e.due_date < today) return "Vencido";
    if (n(e.paid) + n(e.applied) > 0) return "Parcial";
    return "Em aberto";
  }
  function analyze(data, catalog, from, to) {
    const monthly = [];
    for (let m = from.slice(0, 7) + "-01"; m <= to; m = addMonths(m, 1))
      monthly.push({
        month: m.slice(0, 7),
        revenue: 0,
        deductions: 0,
        cogs: 0,
        operating: 0,
        financialIn: 0,
        financialOut: 0,
        writeoff: 0,
        incoming: 0,
        outgoing: 0,
        result: 0,
        costEntered: false,
      });
    const map = new Map(monthly.map((m) => [m.month, m]));
    const inPeriod = (day) => day >= from && day <= to;
    const categories = new Map(catalog.categories.map((c) => [c.id, c]));
    const byCategory = new Map();
    function apply(day, group, direction, amount, categoryId) {
      const m = map.get(day.slice(0, 7));
      if (!m) return;
      const sign = direction === "IN" ? 1 : -1;
      const key = {
        REVENUE: "revenue",
        DEDUCTION: "deductions",
        OPERATING: "operating",
        FINANCIAL_IN: "financialIn",
        FINANCIAL_OUT: "financialOut",
      }[group];
      if (key)
        m[key] +=
          amount * (key === "revenue" || key === "financialIn" ? sign : -sign);
      if (categoryId)
        byCategory.set(categoryId, (byCategory.get(categoryId) || 0) + amount);
    }
    for (const e of data.entries) {
      if (
        e.status !== "CANCELED" &&
        !e.estimated &&
        e.recognize_result &&
        inPeriod(e.competence)
      )
        apply(
          e.competence,
          e.group_name,
          e.direction,
          n(e.amount),
          e.category_id,
        );
    }
    for (const cost of data.costs) {
      const m = map.get(cost.month.slice(0, 7));
      if (m) {
        m.cogs = n(cost.amount);
        m.costEntered = true;
      }
    }
    const activeMovements = data.movements.filter((m) => !m.reversed_at);
    const activeMap = new Map(activeMovements.map((m) => [m.id, m]));
    for (const movement of activeMovements) {
      if (
        ["ADJUSTMENT", "REFUND"].includes(movement.kind) &&
        inPeriod(movement.date)
      ) {
        const category = categories.get(movement.category_id);
        if (category)
          apply(
            movement.date,
            category.group_name,
            n(movement.amount) > 0 ? "IN" : "OUT",
            Math.abs(n(movement.amount)),
            category.id,
          );
      }
    }
    for (const s of data.settlements) {
      const movement = activeMap.get(s.movement_id);
      if (!movement || !inPeriod(movement.date)) continue;
      const m = map.get(movement.date.slice(0, 7));
      const chargeCategory =
        catalog.categories.find(
          (c) =>
            c.name === "Juros e tarifas" && c.group_name === "FINANCIAL_OUT",
        ) ??
        catalog.categories.find(
          (c) => c.direction === "OUT" && c.group_name === "FINANCIAL_OUT",
        );
      const incomeCategory =
        catalog.categories.find(
          (c) =>
            c.name === "Juros e rendimentos" && c.group_name === "FINANCIAL_IN",
        ) ??
        catalog.categories.find(
          (c) => c.direction === "IN" && c.group_name === "FINANCIAL_IN",
        );
      const charge =
        n(movement.amount) > 0
          ? n(s.discount) + n(s.fee)
          : n(s.interest) + n(s.fine) + n(s.fee);
      const income =
        n(movement.amount) > 0 ? n(s.interest) + n(s.fine) : n(s.discount);
      if (chargeCategory)
        byCategory.set(
          chargeCategory.id,
          (byCategory.get(chargeCategory.id) || 0) + charge,
        );
      if (incomeCategory)
        byCategory.set(
          incomeCategory.id,
          (byCategory.get(incomeCategory.id) || 0) + income,
        );
      if (n(movement.amount) > 0) {
        m.financialIn += n(s.interest) + n(s.fine);
        m.financialOut += n(s.discount) + n(s.fee);
      } else {
        m.financialOut += n(s.interest) + n(s.fine) + n(s.fee);
        m.financialIn += n(s.discount);
      }
    }
    for (const event of data.events) {
      if (event.kind !== "WRITE_OFF" || !inPeriod(event.date)) continue;
      const entry = data.entries.find((e) => e.id === event.entry_id);
      const m = map.get(event.date.slice(0, 7));
      if (entry?.direction === "IN") m.writeoff += n(event.amount);
      else m.financialIn += n(event.amount);
    }
    const cashAccounts = new Set(
      catalog.accounts.filter((a) => a.kind !== "CREDIT_CARD").map((a) => a.id),
    );
    const internalTransfers = new Set(
      activeMovements
        .filter((m) => m.kind === "TRANSFER" && cashAccounts.has(m.account_id))
        .map((m) => m.transfer_id)
        .filter(
          (id) =>
            activeMovements.filter(
              (m) => m.transfer_id === id && cashAccounts.has(m.account_id),
            ).length === 2,
        ),
    );
    for (const move of activeMovements) {
      if (
        cashAccounts.has(move.account_id) &&
        !internalTransfers.has(move.transfer_id) &&
        inPeriod(move.date)
      ) {
        const m = map.get(move.date.slice(0, 7));
        if (n(move.amount) > 0) m.incoming += n(move.amount);
        else m.outgoing -= n(move.amount);
      }
    }
    for (const m of monthly) {
      m.netRevenue = m.revenue - m.deductions;
      m.gross = m.netRevenue - m.cogs;
      m.result =
        m.gross - m.operating + m.financialIn - m.financialOut - m.writeoff;
      m.cash = m.incoming - m.outgoing;
    }
    const keys = [
      "revenue",
      "deductions",
      "cogs",
      "operating",
      "financialIn",
      "financialOut",
      "writeoff",
      "incoming",
      "outgoing",
      "result",
      "netRevenue",
      "gross",
      "cash",
    ];
    const totals = Object.fromEntries(
      keys.map((k) => [k, monthly.reduce((sum, m) => sum + m[k], 0)]),
    );
    const available = catalog.accounts
      .filter((a) => cashAccounts.has(a.id) && a.opening_date <= data.today)
      .reduce((sum, a) => sum + n(a.balance), 0);
    const open = data.entries.filter(
      (e) => e.status === "OPEN" && n(e.outstanding) > 0,
    );
    const pending = (direction) => {
      const rows = open.filter(
        (e) => e.direction === direction && inPeriod(e.due_date),
      );
      return {
        total: rows.reduce((s, e) => s + n(e.outstanding), 0),
        overdue: rows
          .filter((e) => e.due_date < data.today)
          .reduce((s, e) => s + n(e.outstanding), 0),
        next7: rows
          .filter(
            (e) =>
              e.due_date >= data.today && e.due_date <= addDays(data.today, 7),
          )
          .reduce((s, e) => s + n(e.outstanding), 0),
      };
    };
    return {
      monthly,
      totals,
      available,
      payables: pending("OUT"),
      receivables: pending("IN"),
      open,
      byCategory,
      missingCosts: monthly
        .filter((m) => m.revenue > 0 && !m.costEntered)
        .map((m) => m.month),
      unidentified: activeMovements.filter(
        (m) =>
          m.category_name === "Movimentação a identificar" && inPeriod(m.date),
      ).length,
    };
  }
  function cashflow(
    data,
    catalog,
    from,
    to,
    frequency = "day",
    accountId = "",
  ) {
    const accounts = catalog.accounts.filter((a) =>
        accountId ? a.id === accountId : a.kind !== "CREDIT_CARD",
      ),
      ids = new Set(accounts.map((a) => a.id));
    let moves = data.movements.filter(
      (m) => !m.reversed_at && ids.has(m.account_id),
    );
    if (!accountId) {
      const internal = new Set(
        moves
          .filter((m) => m.kind === "TRANSFER")
          .map((m) => m.transfer_id)
          .filter(
            (id) => moves.filter((m) => m.transfer_id === id).length === 2,
          ),
      );
      moves = moves.filter((m) => !internal.has(m.transfer_id));
    }
    const buckets = new Map();
    let actual =
        accounts
          .filter((a) => a.opening_date < from)
          .reduce((s, a) => s + n(a.opening_balance), 0) +
        moves.filter((m) => m.date < from).reduce((s, m) => s + n(m.amount), 0),
      projection = actual;
    for (let d = from; d <= to; d = addDays(d, 1)) {
      const movement = moves.filter((m) => m.date === d);
      const opening = accounts
        .filter((a) => a.opening_date === d)
        .reduce((s, a) => s + n(a.opening_balance), 0);
      const incoming = movement
          .filter((m) => n(m.amount) > 0)
          .reduce((s, m) => s + n(m.amount), 0),
        outgoing = -movement
          .filter((m) => n(m.amount) < 0)
          .reduce((s, m) => s + n(m.amount), 0);
      if (d <= data.today) {
        actual += opening + incoming - outgoing;
        projection = actual;
      }
      const due = accountId
        ? []
        : data.entries.filter(
            (e) =>
              e.status === "OPEN" &&
              n(e.outstanding) > 0 &&
              (e.due_date < data.today ? data.today : e.due_date) === d,
          );
      const expectedIn = due
          .filter((e) => e.direction === "IN")
          .reduce((s, e) => s + n(e.outstanding), 0),
        expectedOut = due
          .filter((e) => e.direction === "OUT")
          .reduce((s, e) => s + n(e.outstanding), 0);
      if (d >= data.today)
        projection +=
          opening * (d > data.today ? 1 : 0) + expectedIn - expectedOut;
      let key = d;
      if (frequency === "month") key = d.slice(0, 7);
      if (frequency === "week") {
        const day = new Date(d + "T12:00:00Z").getUTCDay();
        key = addDays(d, -((day + 6) % 7));
      }
      const row = buckets.get(key) || {
        date: key,
        incoming: 0,
        outgoing: 0,
        expectedIn: 0,
        expectedOut: 0,
        balance: actual,
        projected: projection,
        opening: 0,
      };
      row.incoming += incoming;
      row.outgoing += outgoing;
      row.expectedIn += expectedIn;
      row.expectedOut += expectedOut;
      row.balance = actual;
      row.projected = projection;
      row.opening += opening;
      buckets.set(key, row);
    }
    return [...buckets.values()];
  }
  return { analyze, cashflow, status, addDays, addMonths };
});
