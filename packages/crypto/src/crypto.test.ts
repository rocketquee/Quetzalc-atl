import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { INVITE_CODE_REGEX } from '@quetzalcoatl/contracts';
import {
  EnvelopeCipher,
  LocalMasterKeyKmsProvider,
  detectLeakedSecrets,
  generateInvitationCode,
  generatePkcePair,
  maskApiKey,
  runPreflightSecurityCheck,
  verifyGitHubWebhookSignature,
  verifyPkceS256,
} from './index.js';
import { createHmac } from 'node:crypto';

describe('@quetzalcoatl/crypto', () => {
  it('encrypts and decrypts secrets with EnvelopeCipher AES-256-GCM', async () => {
    const masterKey = randomBytes(32).toString('hex');
    const cipher = new EnvelopeCipher(new LocalMasterKeyKmsProvider(masterKey));
    const original = 'sk-test-secret-value-1234567890';

    const envelope = await cipher.encryptSecret(original);
    expect(envelope.ciphertext).not.toContain(original);
    expect(envelope.algorithm).toBe('aes-256-gcm');

    const decrypted = await cipher.decryptSecret(envelope);
    expect(decrypted).toBe(original);
  });

  it('rejects tampered ciphertext', async () => {
    const masterKey = randomBytes(32).toString('hex');
    const cipher = new EnvelopeCipher(new LocalMasterKeyKmsProvider(masterKey));
    const envelope = await cipher.encryptSecret('sensitive-api-key');

    const tampered = {
      ...envelope,
      ciphertext: Buffer.from('corrupted-data').toString('base64'),
    };
    await expect(cipher.decryptSecret(tampered)).rejects.toThrow();
  });

  it('generates valid QTZ-XXXX-XXXX invitation codes', () => {
    const code = generateInvitationCode();
    expect(code).toMatch(INVITE_CODE_REGEX);
  });

  it('generates and verifies PKCE S256 pairs', () => {
    const pair = generatePkcePair();
    expect(verifyPkceS256(pair.codeVerifier, pair.codeChallenge)).toBe(true);
    expect(verifyPkceS256('wrong-verifier-value', pair.codeChallenge)).toBe(
      false,
    );
  });

  it('verifies GitHub webhook HMAC-SHA256 signatures', () => {
    const secret = 'whsec_test_secret';
    const payload = JSON.stringify({ action: 'opened' });
    const sig =
      'sha256=' + createHmac('sha256', secret).update(payload).digest('hex');

    expect(verifyGitHubWebhookSignature(payload, sig, secret)).toBe(true);
    expect(
      verifyGitHubWebhookSignature(payload, 'sha256=deadbeef', secret),
    ).toBe(false);
    expect(verifyGitHubWebhookSignature(payload, undefined, secret)).toBe(
      false,
    );
  });

  it('masks API keys safely without exposing middle characters', () => {
    const fakeNv = ['nvapi-', 'x'.repeat(20), '9f2a'].join('');
    expect(maskApiKey('sk-ant-api03-secretvalueXYZ9')).toBe('sk-ant-...XYZ9');
    expect(maskApiKey(fakeNv)).toBe('nvapi-...9f2a');
    expect(detectLeakedSecrets(fakeNv).some((f) => f.ruleId === 'nvidia-key')).toBe(
      true,
    );
    expect(maskApiKey('short')).toBe('****');
  });

  it('flags protected paths and leaked secrets as red semaphore', () => {
    const fakeOpenAiKey = `sk-${'A'.repeat(28)}`;
    const report = runPreflightSecurityCheck(
      ['README.md', '.github/workflows/ci.yml', 'packages/crypto/src/envelope.ts', '.env.example'],
      `+ const token = "${fakeOpenAiKey}";`,
    );

    expect(report.semaphore).toBe('red');
    expect(report.requiresOwnerOrAdminApproval).toBe(true);
    expect(report.protectedPathsHit).toContain('.github/workflows/ci.yml');
    expect(report.protectedPathsHit).toContain('packages/crypto/src/envelope.ts');
    expect(report.protectedPathsHit).not.toContain('.env.example');
    expect(report.secretFindings.length).toBeGreaterThan(0);
    expect(detectLeakedSecrets('clean text without secrets')).toHaveLength(0);
  });
});
