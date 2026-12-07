export interface SummaryEntry {
  direction: string;
  status: string;
  due_date: string;
  party_name: string;
  description: string;
  outstanding: string;
  estimated: boolean;
}

export interface SummaryManager {
  name: string;
  email: string;
  company_name: string;
}

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[char]!));

export function summaryMoney(value: bigint) {
  return "R$ " + new Intl.NumberFormat("pt-BR").format(value / 100n) +
    "," + (value % 100n).toString().padStart(2, "0");
}

export function dailySummaryEmail(day: string, manager: SummaryManager, entries: SummaryEntry[]) {
  const displayDate = day.split("-").reverse().join("/");
  const open = entries.filter((entry) => entry.due_date === day &&
    entry.status === "OPEN" && BigInt(entry.outstanding) > 0n);
  const payable = open.filter((entry) => entry.direction === "OUT");
  const receivable = open.filter((entry) => entry.direction === "IN");
  const total = (items: SummaryEntry[]) => items.reduce((sum, entry) => sum + BigInt(entry.outstanding), 0n);
  const textSection = (title: string, items: SummaryEntry[]) => [
    `${title}: ${items.length} conta(s) — ${summaryMoney(total(items))}`,
    ...(items.length ? items.map((entry) =>
      `• ${entry.party_name} — ${entry.description}: ${summaryMoney(BigInt(entry.outstanding))}${entry.estimated ? " (estimativa)" : ""}`,
    ) : ["Nenhuma conta prevista para hoje."]),
  ].join("\n");
  const htmlSection = (title: string, items: SummaryEntry[]) => `
    <h2 style="font-size:18px;color:#143f50;margin:24px 0 8px">${title}</h2>
    <p><strong>${items.length} conta(s) · ${summaryMoney(total(items))}</strong></p>
    ${items.length ? `<table style="width:100%;border-collapse:collapse" cellpadding="8">
      <thead><tr style="background:#eef3f5;text-align:left"><th scope="col">Cliente/fornecedor</th><th scope="col">Descrição</th><th scope="col">Saldo em aberto</th></tr></thead>
      <tbody>${items.map((entry) => `<tr style="border-bottom:1px solid #dde5e9"><td>${escapeHtml(entry.party_name)}</td><td>${escapeHtml(entry.description)}${entry.estimated ? " <em>(estimativa)</em>" : ""}</td><td style="white-space:nowrap">${summaryMoney(BigInt(entry.outstanding))}</td></tr>`).join("")}</tbody>
    </table>` : "<p>Nenhuma conta prevista para hoje.</p>"}`;
  const note = "Valores correspondem ao saldo em aberto no momento do envio. Recebimentos previstos não são confirmações de crédito. Este resumo considera somente vencimentos de hoje, sem incluir contas de dias anteriores.";
  return {
    subject: `${manager.company_name} | Resumo financeiro de ${displayDate}`,
    textContent: [
      `Olá, ${manager.name}!`, `Resumo financeiro de ${displayDate} — ${manager.company_name}`,
      textSection("Contas a pagar hoje", payable), textSection("Contas a receber hoje", receivable), note,
    ].join("\n\n"),
    htmlContent: `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="margin:0;background:#f3f6f8;color:#20343e;font-family:Arial,sans-serif"><main style="max-width:720px;margin:24px auto;padding:24px;background:white;border-radius:12px"><p style="color:#526773">${escapeHtml(manager.company_name)}</p><h1 style="font-size:24px;color:#132d46">Resumo financeiro · ${displayDate}</h1><p>Olá, ${escapeHtml(manager.name)}!</p>${htmlSection("Contas a pagar hoje", payable)}${htmlSection("Contas a receber hoje", receivable)}<p style="font-size:12px;line-height:1.6;color:#526773;margin-top:24px">${note}</p></main></body></html>`,
    payableCount: payable.length,
    receivableCount: receivable.length,
  };
}
