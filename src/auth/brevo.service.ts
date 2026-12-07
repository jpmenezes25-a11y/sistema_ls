import { Injectable, ServiceUnavailableException } from '@nestjs/common';

export class BrevoDeliveryError extends Error {
  constructor(public readonly definitelyRejected: boolean, public readonly code: string) {
    super('Falha no envio transacional Brevo.');
  }
}

@Injectable()
export class BrevoService {
  private readonly apiKey = process.env.BREVO_API_KEY;
  private readonly senderEmail = process.env.BREVO_SENDER_EMAIL;
  private readonly senderName = process.env.BREVO_SENDER_NAME ?? 'Nexa Finance';
  private readonly templateId = process.env.BREVO_LOGIN_TEMPLATE_ID;

  assertSummaryConfiguration() {
    if (!this.apiKey?.trim() || !this.senderEmail ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(this.senderEmail))
      throw new ServiceUnavailableException('Configure BREVO_API_KEY e BREVO_SENDER_EMAIL para enviar o resumo.');
  }

  async sendDailySummary(
    recipient: { email: string; name: string },
    content: { subject: string; htmlContent: string; textContent: string },
    idempotencyKey: string,
  ): Promise<string | null> {
    this.assertSummaryConfiguration();
    let response: Response;
    try {
      response = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: { 'api-key': this.apiKey!, accept: 'application/json', 'content-type': 'application/json' },
        body: JSON.stringify({
          sender: { email: this.senderEmail, name: process.env.BREVO_SENDER_NAME || 'LS Embalagens' },
          to: [{ email: recipient.email, name: recipient.name }],
          subject: content.subject, htmlContent: content.htmlContent, textContent: content.textContent,
          headers: { idempotencyKey }, tags: ['resumo-financeiro-diario'],
        }),
        signal: AbortSignal.timeout(15000),
      });
    } catch {
      throw new BrevoDeliveryError(false, 'network_or_timeout');
    }
    const result = await response.json().catch(() => ({})) as { code?: string; message?: string; messageId?: string };
    if (!response.ok) {
      if (result.code === 'duplicate_parameter' && /idempotency.*already.*processed/i.test(result.message ?? '')) return null;
      throw new BrevoDeliveryError(response.status >= 400 && response.status < 500 && response.status !== 408,
        'brevo_http_' + response.status);
    }
    return typeof result.messageId === 'string' ? result.messageId : null;
  }

  async sendLoginCode(email: string, code: string): Promise<void> {
    if (process.env.EMAIL_TRANSPORT === 'mock') {
      console.info('[local-auth] Código para ' + email + ': ' + code);
      return;
    }
    if (!this.apiKey || !this.senderEmail) throw new ServiceUnavailableException('Serviço de e-mail não configurado.');
    const body = this.templateId
      ? { to: [{ email }], templateId: Number(this.templateId), params: { CODE: code } }
      : {
          sender: { email: this.senderEmail, name: this.senderName },
          to: [{ email }],
          subject: 'Seu código de acesso Nexa',
          textContent: 'Seu código de acesso é ' + code + '. Ele expira em 10 minutos.',
        };
    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': this.apiKey, accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new ServiceUnavailableException('Não foi possível enviar o código de acesso.');
  }
}
