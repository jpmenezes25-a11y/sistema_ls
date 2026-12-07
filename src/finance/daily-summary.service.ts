import { Injectable, ServiceUnavailableException, ConflictException } from "@nestjs/common";
import { randomUUID } from "crypto";
import { DatabaseService } from "../database/database.service";
import { BrevoService, BrevoDeliveryError } from "../auth/brevo.service";
import { FinanceService } from "./finance.service";
import { dailySummaryEmail, SummaryEntry, SummaryManager } from "./daily-summary.email";
import { today } from "./finance.utils";

@Injectable()
export class DailySummaryService {
  constructor(private db: DatabaseService, private finance: FinanceService, private brevo: BrevoService) {}

  async send() {
    if (process.env.DAILY_SUMMARY_ENABLED !== "true") return { status: "disabled" };
    this.brevo.assertSummaryConfiguration();
    const day = today();
    const snapshot = await this.db.transaction(async (client) => {
      const manager = (await client.query<SummaryManager>(
        "SELECT name,email,company_name FROM ls_finance.manager LIMIT 1",
      )).rows[0];
      if (!manager) return null;
      const entries = await this.finance.entries(client, day);
      return { manager, email: dailySummaryEmail(day, manager, entries as SummaryEntry[]) };
    });
    if (!snapshot) return { status: "no_manager", date: day };
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(snapshot.manager.email))
      throw new ServiceUnavailableException("O e-mail do gestor cadastrado é inválido.");

    const attemptId = randomUUID();
    // Reserva persistida antes da chamada externa: concorrência e reinícios não repetem o envio.
    const claim = await this.db.query(`
      INSERT INTO ls_finance.daily_email_summaries(summary_date,status,attempt_id)
      VALUES($1,'sending',$2)
      ON CONFLICT(summary_date) DO UPDATE SET status='sending',attempt_id=excluded.attempt_id,
        attempted_at=now(),error_code=NULL
      WHERE daily_email_summaries.status='failed'
      RETURNING summary_date`, [day, attemptId]);
    if (!claim.rowCount) {
      const previous = (await this.db.query(
        "SELECT status FROM ls_finance.daily_email_summaries WHERE summary_date=$1", [day],
      )).rows[0];
      if (previous?.status === "sent") return { status: "already_sent", date: day };
      throw new ConflictException("Resumo em processamento ou com entrega incerta. Confira os logs transacionais do Brevo antes de tentar novamente.");
    }

    let messageId: string | null;
    try {
      messageId = await this.brevo.sendDailySummary(snapshot.manager, snapshot.email, attemptId);
    } catch (error) {
      const rejected = error instanceof BrevoDeliveryError && error.definitelyRejected;
      await this.db.query(`UPDATE ls_finance.daily_email_summaries
        SET status=$3,error_code=$4 WHERE summary_date=$1 AND attempt_id=$2`,
      [day, attemptId, rejected ? "failed" : "uncertain", rejected ? error.code : "delivery_uncertain"]);
      throw new ServiceUnavailableException(rejected
        ? "Brevo recusou o envio do resumo. Confira a chave, o remetente e os créditos antes de repetir."
        : "Não foi possível confirmar a entrega. Confira os logs do Brevo antes de reenviar.");
    }
    // Se esta gravação falhar, a reserva permanece bloqueada; o envio nunca é repetido automaticamente.
    await this.db.query(`UPDATE ls_finance.daily_email_summaries
      SET status='sent',message_id=$3,sent_at=now(),error_code=NULL
      WHERE summary_date=$1 AND attempt_id=$2`, [day, attemptId, messageId]);
    return { status: "sent", date: day, payableCount: snapshot.email.payableCount,
      receivableCount: snapshot.email.receivableCount };
  }
}
