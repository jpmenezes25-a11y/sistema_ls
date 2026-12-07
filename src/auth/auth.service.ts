import { HttpException, HttpStatus, Injectable, UnauthorizedException } from '@nestjs/common';
import { randomInt, randomUUID, scrypt as scryptCallback, timingSafeEqual } from 'crypto';
import { promisify } from 'util';
import { DatabaseService } from '../database/database.service';
import { BrevoService } from './brevo.service';
import { SessionService } from './session.service';

const scrypt = promisify(scryptCallback);
const genericMessage = 'Código inválido ou expirado.';

type UserRecord = { id: string; email: string; kind: 'BPO_STAFF' | 'CLIENT_USER' };
type LoginCode = { id: string; code_hash: string; salt: string; attempts: number };

@Injectable()
export class AuthService {
  constructor(
    private readonly database: DatabaseService,
    private readonly brevo: BrevoService,
    private readonly sessions: SessionService,
  ) {}

  private normalizeEmail(email: string) {
    return email.trim().toLocaleLowerCase('pt-BR');
  }

  private async hash(code: string, salt: string) {
    return (await scrypt(code, salt, 64)) as Buffer;
  }

  async requestCode(rawEmail: string): Promise<void> {
    const email = this.normalizeEmail(rawEmail);
    const user = await this.database.query<UserRecord>(
      'SELECT id, email, kind FROM users WHERE lower(email) = $1 AND "isActive" = true LIMIT 1',
      [email],
    );
    if (!user.rowCount) return;

    const rate = await this.database.query<{ count: string }>(
      'SELECT count(*) FROM login_codes WHERE email = $1 AND "createdAt" > now() - interval \'15 minutes\'',
      [email],
    );
    if (Number(rate.rows[0].count) >= 3) throw new HttpException('Aguarde alguns minutos antes de solicitar outro código.', HttpStatus.TOO_MANY_REQUESTS);

    const code = String(randomInt(0, 100_000_000)).padStart(8, '0');
    const salt = randomUUID();
    const hash = await this.hash(code, salt);
    await this.database.transaction(async client => {
      await client.query('UPDATE login_codes SET "consumedAt" = now() WHERE email = $1 AND "consumedAt" IS NULL', [email]);
      await client.query(
        'INSERT INTO login_codes (id, email, "codeHash", salt, "expiresAt") VALUES ($1, $2, $3, $4, now() + interval \'10 minutes\')',
        [randomUUID(), email, hash.toString('base64'), salt],
      );
    });
    await this.brevo.sendLoginCode(user.rows[0].email, code);
  }

  async verifyCode(rawEmail: string, code: string) {
    const email = this.normalizeEmail(rawEmail);
    const valid = await this.database.transaction(async client => {
      const result = await client.query<LoginCode>(
        'SELECT id, "codeHash" as code_hash, salt, attempts FROM login_codes WHERE email = $1 AND "consumedAt" IS NULL AND "expiresAt" > now() ORDER BY "createdAt" DESC LIMIT 1 FOR UPDATE',
        [email],
      );
      if (!result.rowCount || result.rows[0].attempts >= 5) return false;
      const record = result.rows[0];
      const expected = Buffer.from(record.code_hash, 'base64');
      const actual = await this.hash(code, record.salt);
      if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
        await client.query('UPDATE login_codes SET attempts = attempts + 1 WHERE id = $1', [record.id]);
        return false;
      }
      await client.query('UPDATE login_codes SET "consumedAt" = now() WHERE id = $1', [record.id]);
      return true;
    });
    if (!valid) throw new UnauthorizedException(genericMessage);

    const user = await this.database.query<UserRecord>(
      'SELECT id, email, kind FROM users WHERE lower(email) = $1 AND "isActive" = true LIMIT 1',
      [email],
    );
    if (!user.rowCount) throw new UnauthorizedException(genericMessage);
    return { accessToken: this.sessions.sign(user.rows[0]), tokenType: 'Bearer', expiresIn: 900 };
  }
}
