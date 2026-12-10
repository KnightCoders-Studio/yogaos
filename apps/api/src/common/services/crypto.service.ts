import { Injectable, Optional } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import * as crypto from 'crypto';
import {
  assertProductionSecretsSafe,
  deriveVersionedEncryptionKey,
  parseEncryptionKeysEnv,
} from '../security/production-secret-guard.js';

export interface EncryptedPayload {
  ciphertext: string;
  iv: string;
  tag: string;
  keyVersion: number;
}

@Injectable()
export class CryptoService {
  private readonly saltRounds = 12;
  private readonly isProduction: boolean;
  private readonly currentKeyVersion: number;
  private readonly keysByVersion = new Map<number, Buffer>();

  constructor(@Optional() env: Record<string, string | undefined> = process.env) {
    this.isProduction = env.NODE_ENV === 'production';
    if (this.isProduction) {
      assertProductionSecretsSafe(env);
    }

    const { rawKeysByVersion, activeVersion } = parseEncryptionKeysEnv(env);
    for (const [version, rawKey] of rawKeysByVersion.entries()) {
      this.keysByVersion.set(version, deriveVersionedEncryptionKey(rawKey, version));
    }
    this.currentKeyVersion = activeVersion;

    if (!this.keysByVersion.has(this.currentKeyVersion)) {
      throw new Error(
        `Encryption key for active keyVersion=${this.currentKeyVersion} is not configured.`
      );
    }
  }

  getCurrentKeyVersion(): number {
    return this.currentKeyVersion;
  }

  async hashPassword(password: string): Promise<string> {
    return bcrypt.hash(password, this.saltRounds);
  }

  async comparePassword(password: string, hash: string): Promise<boolean> {
    return bcrypt.compare(password, hash);
  }

  generateRandomToken(bytes = 32): string {
    return crypto.randomBytes(bytes).toString('hex');
  }

  hashToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
  }

  /**
   * Encrypts plaintext using AES-256-GCM with authenticated data (AAD) and keyVersion tracking.
   */
  encryptAesGcm(plainText: string, aad?: string, versionOverride?: number): EncryptedPayload {
    const keyVersion = versionOverride ?? this.currentKeyVersion;
    if (this.isProduction && keyVersion < 2) {
      throw new Error('Legacy keyVersion=1 encryption writes are prohibited in production.');
    }

    const key = this.keysByVersion.get(keyVersion);
    if (!key) {
      throw new Error(`Unsupported encryption keyVersion=${keyVersion}`);
    }

    const iv = crypto.randomBytes(12); // Standard 12-byte IV for GCM
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);

    if (aad) {
      cipher.setAAD(Buffer.from(aad, 'utf8'));
    }

    const encrypted = Buffer.concat([
      cipher.update(Buffer.from(plainText, 'utf8')),
      cipher.final(),
    ]);

    const tag = cipher.getAuthTag();

    return {
      ciphertext: encrypted.toString('hex'),
      iv: iv.toString('hex'),
      tag: tag.toString('hex'),
      keyVersion,
    };
  }

  /**
   * Decrypts ciphertext using AES-256-GCM using the key corresponding to keyVersion.
   */
  decryptAesGcm(
    ciphertextHex: string,
    ivHex: string,
    tagHex: string,
    aad?: string,
    keyVersion = 1
  ): string {
    const key = this.keysByVersion.get(keyVersion);
    if (!key) {
      throw new Error(`Missing decryption key for keyVersion=${keyVersion}`);
    }

    const iv = Buffer.from(ivHex, 'hex');
    const tag = Buffer.from(tagHex, 'hex');
    const encrypted = Buffer.from(ciphertextHex, 'hex');

    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);

    if (aad) {
      decipher.setAAD(Buffer.from(aad, 'utf8'));
    }

    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
    return decrypted.toString('utf8');
  }
}
