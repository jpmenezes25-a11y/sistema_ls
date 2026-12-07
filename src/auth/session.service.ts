import { Injectable, UnauthorizedException } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'crypto';

export type SessionPayload = { sub: string; email: string; kind: 'BPO_STAFF' | 'CLIENT_USER'; exp: number };

const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');

@Injectable()
export class SessionService {
  private readonly secret: string;

  constructor() {
    const secret = process.env.JWT_ACCESS_SECRET;
    if (!secret || secret.length < 32) throw new Error('JWT_ACCESS_SECRET deve ter ao menos 32 caracteres.');
    this.secret = secret;
  }

  sign(user: { id: string; email: string; kind: 'BPO_STAFF' | 'CLIENT_USER' }) {
    const payload: SessionPayload = { sub: user.id, email: user.email, kind: user.kind, exp: Math.floor(Date.now() / 1000) + 900 };
    const signed = encode({ alg: 'HS256', typ: 'JWT' }) + '.' + encode(payload);
    const signature = createHmac('sha256', this.secret).update(signed).digest('base64url');
    return signed + '.' + signature;
  }

  verify(token: string): SessionPayload {
    const [header, payload, signature] = token.split('.');
    if (!header || !payload || !signature) throw new UnauthorizedException();
    const signed = header + '.' + payload;
    const expected = createHmac('sha256', this.secret).update(signed).digest();
    const actual = Buffer.from(signature, 'base64url');
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) throw new UnauthorizedException();
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString()) as SessionPayload;
    if (!parsed.sub || parsed.exp <= Math.floor(Date.now() / 1000)) throw new UnauthorizedException();
    return parsed;
  }
}
