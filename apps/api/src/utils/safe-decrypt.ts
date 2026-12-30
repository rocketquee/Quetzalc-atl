import type { EncryptedEnvelope, EnvelopeCipher } from '@quetzalcoatl/crypto';

export const KMS_DECRYPT_ERROR_MESSAGE =
  'La llave cifrada no pudo descifrarse con la clave KMS actual. Vuelve a guardarla en Proveedores y API Keys.';

export type SafeDecryptResult =
  | { ok: true; value: string }
  | { ok: false; error: string };

/**
 * Decrypts a server-vault envelope without leaking uncaught crypto exceptions as HTTP 500
 * (for example after rotating `QUETZALCOATL_KMS_MASTER_KEY`).
 */
export async function safeDecryptSecret(
  cipher: EnvelopeCipher,
  envelope: EncryptedEnvelope | null | undefined,
): Promise<SafeDecryptResult> {
  if (!envelope) {
    return {
      ok: false,
      error: 'Sobre cifrado no disponible. Vuelve a guardar la llave.',
    };
  }
  try {
    const value = await cipher.decryptSecret(envelope);
    return { ok: true, value };
  } catch (err) {
    console.warn(
      '[kms] Fallo al descifrar sobre KMS:',
      err instanceof Error ? err.message : 'unknown error',
    );
    return { ok: false, error: KMS_DECRYPT_ERROR_MESSAGE };
  }
}
