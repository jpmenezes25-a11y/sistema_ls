import { Injectable } from '@nestjs/common';
import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';

@Injectable()
export class CredentialsCryptoService {
  private readonly key = Buffer.from(process.env.INTEGRATION_CREDENTIALS_MASTER_KEY ?? '', 'base64');

  constructor() {
    if (this.key.length !== 32) throw new Error('INTEGRATION_CREDENTIALS_MASTER_KEY deve ser uma chave base64 de 32 bytes.');
  }

  encrypt(value: object): Buffer {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    const ciphertext = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
    return Buffer.concat([Buffer.from([1]), iv, cipher.getAuthTag(), ciphertext]);
  }

  decrypt<T>(envelope: Buffer): T {
    if (envelope[0] !== 1) throw new Error('Versão de credencial não suportada.');
    const decipher = createDecipheriv('aes-256-gcm', this.key, envelope.subarray(1, 13), { authTagLength: 16 });
    decipher.setAuthTag(envelope.subarray(13, 29));
    return JSON.parse(Buffer.concat([decipher.update(envelope.subarray(29)), decipher.final()]).toString()) as T;
  }
}
