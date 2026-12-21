import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
} from 'node:crypto';

export interface EncryptedEnvelope {
  algorithm: 'aes-256-gcm';
  keyVersion: string;
  dekEncrypted: string;
  dekIv: string;
  dekAuthTag: string;
  ciphertext: string;
  iv: string;
  authTag: string;
}

export interface KmsProvider {
  readonly keyVersion: string;
  wrapDek(dek: Buffer): Promise<{
    dekEncrypted: string;
    dekIv: string;
    dekAuthTag: string;
  }>;
  unwrapDek(wrapped: {
    dekEncrypted: string;
    dekIv: string;
    dekAuthTag: string;
  }): Promise<Buffer>;
}

/**
 * Local KEK implementation for development, tests and single-host Docker deploys.
 * In cloud production, swap for AWS KMS / GCP Cloud KMS implementing KmsProvider.
 */
export class LocalMasterKeyKmsProvider implements KmsProvider {
  readonly keyVersion: string;
  private readonly masterKey: Buffer;

  constructor(masterKeyHex: string, keyVersion = 'local-v1') {
    if (!/^[0-9a-fA-F]{64}$/.test(masterKeyHex)) {
      throw new Error(
        'Master key must be a 64-character hex string (32 bytes for AES-256-GCM).',
      );
    }
    this.masterKey = Buffer.from(masterKeyHex, 'hex');
    this.keyVersion = keyVersion;
  }

  async wrapDek(dek: Buffer) {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.masterKey, iv);
    const encrypted = Buffer.concat([cipher.update(dek), cipher.final()]);
    const authTag = cipher.getAuthTag();
    return {
      dekEncrypted: encrypted.toString('base64'),
      dekIv: iv.toString('base64'),
      dekAuthTag: authTag.toString('base64'),
    };
  }

  async unwrapDek(wrapped: {
    dekEncrypted: string;
    dekIv: string;
    dekAuthTag: string;
  }): Promise<Buffer> {
    const decipher = createDecipheriv(
      'aes-256-gcm',
      this.masterKey,
      Buffer.from(wrapped.dekIv, 'base64'),
    );
    decipher.setAuthTag(Buffer.from(wrapped.dekAuthTag, 'base64'));
    return Buffer.concat([
      decipher.update(Buffer.from(wrapped.dekEncrypted, 'base64')),
      decipher.final(),
    ]);
  }
}

export class EnvelopeCipher {
  constructor(private readonly kms: KmsProvider) {}

  async encryptSecret(plaintext: string): Promise<EncryptedEnvelope> {
    const dek = randomBytes(32);
    const iv = randomBytes(12);
    try {
      const cipher = createCipheriv('aes-256-gcm', dek, iv);
      const ciphertext = Buffer.concat([
        cipher.update(plaintext, 'utf8'),
        cipher.final(),
      ]);
      const authTag = cipher.getAuthTag();
      const wrapped = await this.kms.wrapDek(dek);
      return {
        algorithm: 'aes-256-gcm',
        keyVersion: this.kms.keyVersion,
        dekEncrypted: wrapped.dekEncrypted,
        dekIv: wrapped.dekIv,
        dekAuthTag: wrapped.dekAuthTag,
        ciphertext: ciphertext.toString('base64'),
        iv: iv.toString('base64'),
        authTag: authTag.toString('base64'),
      };
    } finally {
      dek.fill(0);
    }
  }

  async decryptSecret(envelope: EncryptedEnvelope): Promise<string> {
    const dek = await this.kms.unwrapDek({
      dekEncrypted: envelope.dekEncrypted,
      dekIv: envelope.dekIv,
      dekAuthTag: envelope.dekAuthTag,
    });
    try {
      const decipher = createDecipheriv(
        'aes-256-gcm',
        dek,
        Buffer.from(envelope.iv, 'base64'),
      );
      decipher.setAuthTag(Buffer.from(envelope.authTag, 'base64'));
      const plaintext = Buffer.concat([
        decipher.update(Buffer.from(envelope.ciphertext, 'base64')),
        decipher.final(),
      ]);
      return plaintext.toString('utf8');
    } finally {
      dek.fill(0);
    }
  }
}
