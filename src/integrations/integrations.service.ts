import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'crypto';
import { DatabaseService } from '../database/database.service';
import { SessionPayload } from '../auth/session.service';
import { CredentialsCryptoService } from './credentials-crypto.service';

export type OAuthSource = 'google-sheets' | 'bling' | 'conta-azul';
type Provider = { source: 'GOOGLE_SHEETS' | 'BLING' | 'CONTA_AZUL'; authorizeUrl: string; tokenUrl: string; clientId: string; clientSecret: string; redirectUri: string; scope?: string };
type State = { companyId: string; userId: string; source: OAuthSource; exp: number; nonce: string };

@Injectable()
export class IntegrationsService {
  private readonly stateSecret = process.env.JWT_ACCESS_SECRET ?? '';

  constructor(private readonly database: DatabaseService, private readonly crypto: CredentialsCryptoService) {}

  private assertBpo(user: SessionPayload) {
    if (user.kind !== 'BPO_STAFF') throw new ForbiddenException('Somente usuários BPO podem configurar integrações.');
  }

  private provider(source: OAuthSource): Provider {
    const providers: Record<OAuthSource, Provider> = {
      'google-sheets': {
        source: 'GOOGLE_SHEETS',
        authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
        tokenUrl: 'https://oauth2.googleapis.com/token',
        clientId: process.env.GOOGLE_CLIENT_ID ?? '',
        clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? '',
        redirectUri: process.env.GOOGLE_REDIRECT_URI ?? '',
        scope: 'https://www.googleapis.com/auth/spreadsheets.readonly',
      },
      bling: {
        source: 'BLING',
        authorizeUrl: 'https://www.bling.com.br/Api/v3/oauth/authorize',
        tokenUrl: 'https://api.bling.com.br/Api/v3/oauth/token',
        clientId: process.env.BLING_CLIENT_ID ?? '',
        clientSecret: process.env.BLING_CLIENT_SECRET ?? '',
        redirectUri: process.env.BLING_REDIRECT_URI ?? '',
      },
      'conta-azul': {
        source: 'CONTA_AZUL',
        authorizeUrl: process.env.CONTA_AZUL_AUTHORIZE_URL ?? '',
        tokenUrl: 'https://api-v2.contaazul.com/oauth/token',
        clientId: process.env.CONTA_AZUL_CLIENT_ID ?? '',
        clientSecret: process.env.CONTA_AZUL_CLIENT_SECRET ?? '',
        redirectUri: process.env.CONTA_AZUL_REDIRECT_URI ?? '',
      },
    };
    const provider = providers[source];
    if (!provider || !provider.clientId || !provider.clientSecret || !provider.redirectUri || !provider.authorizeUrl) {
      throw new BadRequestException('Integração não configurada no servidor.');
    }
    return provider;
  }

  private signState(state: State) {
    const payload = Buffer.from(JSON.stringify(state)).toString('base64url');
    const signature = createHmac('sha256', this.stateSecret).update(payload).digest('base64url');
    return payload + '.' + signature;
  }

  private readState(value: string): State {
    const [payload, signature] = value.split('.');
    if (!payload || !signature) throw new BadRequestException('State OAuth inválido.');
    const expected = createHmac('sha256', this.stateSecret).update(payload).digest();
    const actual = Buffer.from(signature, 'base64url');
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) throw new BadRequestException('State OAuth inválido.');
    const state = JSON.parse(Buffer.from(payload, 'base64url').toString()) as State;
    if (state.exp < Date.now()) throw new BadRequestException('State OAuth expirado.');
    return state;
  }

  getAuthorizationUrl(source: OAuthSource, companyId: string, user: SessionPayload) {
    this.assertBpo(user);
    const provider = this.provider(source);
    const state = this.signState({ source, companyId, userId: user.sub, exp: Date.now() + 600_000, nonce: randomBytes(16).toString('hex') });
    const url = new URL(provider.authorizeUrl);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('client_id', provider.clientId);
    url.searchParams.set('redirect_uri', provider.redirectUri);
    url.searchParams.set('state', state);
    if (provider.scope) url.searchParams.set('scope', provider.scope);
    return { url: url.toString() };
  }

  async completeOAuth(source: OAuthSource, code: string, signedState: string) {
    const state = this.readState(signedState);
    if (state.source !== source || !code) throw new BadRequestException('Retorno OAuth inválido.');
    const provider = this.provider(source);
    const params = new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: provider.redirectUri });
    const headers: Record<string, string> = { 'content-type': 'application/x-www-form-urlencoded' };
    if (source === 'bling') {
      headers.authorization = 'Basic ' + Buffer.from(provider.clientId + ':' + provider.clientSecret).toString('base64');
      headers['enable-jwt'] = '1';
    } else {
      params.set('client_id', provider.clientId);
      params.set('client_secret', provider.clientSecret);
    }
    const response = await fetch(provider.tokenUrl, { method: 'POST', headers, body: params });
    if (!response.ok) throw new BadRequestException('Não foi possível concluir a autorização da integração.');
    const tokens = await response.json() as Record<string, unknown>;
    await this.saveCredentials(state.companyId, provider.source, tokens);
  }

  async connectOmie(companyId: string, credentials: { appKey: string; appSecret: string }, user: SessionPayload) {
    this.assertBpo(user);
    await this.saveCredentials(companyId, 'OMIE', credentials);
  }

  async saveGoogleSheet(companyId: string, spreadsheetUrl: string, user: SessionPayload) {
    this.assertBpo(user);
    const id = spreadsheetUrl.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/)?.[1];
    if (!id) throw new BadRequestException('URL da planilha Google inválida.');
    await this.saveCredentials(companyId, 'GOOGLE_SHEETS', { spreadsheetId: id });
  }

  private async saveCredentials(companyId: string, source: Provider['source'] | 'OMIE', credentials: object) {
    const existing = await this.database.query<{ credentials: Buffer | null }>(
      'SELECT credentials FROM integration_connections WHERE "companyId" = $1 AND source = $2 LIMIT 1',
      [companyId, source],
    );
    const previous = existing.rowCount && existing.rows[0].credentials
      ? this.crypto.decrypt<Record<string, unknown>>(existing.rows[0].credentials)
      : {};
    const encrypted = this.crypto.encrypt({ ...previous, ...credentials });
    await this.database.query(
      'INSERT INTO integration_connections (id, "companyId", source, status, credentials, "updatedAt") VALUES ($1, $2, $3, \'ACTIVE\', $4, now()) ON CONFLICT ("companyId", source) DO UPDATE SET credentials = EXCLUDED.credentials, status = \'ACTIVE\', "updatedAt" = now(), "lastError" = NULL',
      [randomUUID(), companyId, source, encrypted],
    );
  }
}
