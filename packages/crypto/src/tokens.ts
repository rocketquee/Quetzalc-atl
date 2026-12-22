import {
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from 'node:crypto';

const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateInvitationCode(): string {
  const segment = () => {
    let out = '';
    for (let i = 0; i < 4; i++) {
      out += INVITE_ALPHABET[randomInt(0, INVITE_ALPHABET.length)] ?? 'X';
    }
    return out;
  };
  return `QTZ-${segment()}-${segment()}`;
}

export function sha256Hex(input: string): string {
  return createHash('sha256').update(input, 'utf8').digest('hex');
}

export function generateSecureToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

export function generatePkcePair(): {
  codeVerifier: string;
  codeChallenge: string;
  method: 'S256';
} {
  const codeVerifier = randomBytes(32).toString('base64url');
  const codeChallenge = createHash('sha256')
    .update(codeVerifier, 'ascii')
    .digest('base64url');
  return { codeVerifier, codeChallenge, method: 'S256' };
}

export function verifyPkceS256(
  codeVerifier: string,
  expectedCodeChallenge: string,
): boolean {
  const actual = createHash('sha256')
    .update(codeVerifier, 'ascii')
    .digest('base64url');
  const a = Buffer.from(actual, 'utf8');
  const b = Buffer.from(expectedCodeChallenge, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function verifyGitHubWebhookSignature(
  payloadRaw: string | Buffer,
  signatureHeader: string | undefined,
  secret: string,
): boolean {
  if (!signatureHeader || !signatureHeader.startsWith('sha256=')) return false;
  const expected =
    'sha256=' +
    createHmac('sha256', secret).update(payloadRaw).digest('hex');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(signatureHeader, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
