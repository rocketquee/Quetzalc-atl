import { describe, expect, it } from 'vitest';
import { generatePkcePair } from '@quetzalcoatl/crypto';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { InMemoryDataStore } from './store/memory-store.js';

async function loginAs(
  app: Awaited<ReturnType<typeof buildApp>>['app'],
  email: string,
  displayName: string,
  preferredRole?: 'owner' | 'admin' | 'member',
) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/dev-login',
    payload: { email, displayName, provider: 'google', preferredRole },
  });
  expect(res.statusCode).toBe(200);
  return res.json() as {
    accessToken: string;
    refreshToken: string;
    user: { id: string; email: string };
    memberships: Array<{ workspaceId: string; role: string }>;
  };
}

describe('@quetzalcoatl/api integration', () => {
  it('handles invitation codes, RBAC, offboarding, dual BYOK, kanban and security preflight', async () => {
    const store = new InMemoryDataStore();
    const config = loadConfig({ NODE_ENV: 'test', ALLOW_DEV_AUTH: 'true' });
    const { app } = await buildApp({ config, store, enablePgBoss: false });

    // 1. Health check
    const health = await app.inject({ method: 'GET', url: '/health' });
    expect(health.statusCode).toBe(200);
    expect(health.json().storeMode).toBe('memory');

    // 2. Owner logs in and reads shared CONTEXT.md
    const owner = await loginAs(app, 'owner@quetzalcoatl.dev', 'Owner', 'owner');
    const workspaceId = owner.memberships[0]?.workspaceId ?? '';
    expect(workspaceId).toBeTruthy();

    const ctxRes = await app.inject({
      method: 'GET',
      url: `/api/workspaces/${workspaceId}/context/active`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
    });
    expect(ctxRes.statusCode).toBe(200);
    expect(ctxRes.json().context.contextVersionId).toBe('v0.2.0-phase1');

    // 3. Owner creates a single-use invitation code QTZ-XXXX-XXXX
    const invRes = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/invitations`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
      payload: { role: 'member', maxUses: 1, expiresInHours: 24, note: 'Prueba' },
    });
    expect(invRes.statusCode).toBe(201);
    const { code, invitation } = invRes.json() as {
      code: string;
      invitation: { id: string };
    };
    expect(code).toMatch(/^QTZ-[A-Z0-9]{4}-[A-Z0-9]{4}$/);

    // 4. New user redeems invitation code -> gets role 'member'
    const member = await loginAs(app, 'member@quetzalcoatl.dev', 'Member');
    const redeemRes = await app.inject({
      method: 'POST',
      url: '/api/invitations/redeem',
      headers: { authorization: `Bearer ${member.accessToken}` },
      payload: { code },
    });
    expect(redeemRes.statusCode).toBe(200);
    expect(redeemRes.json().membership.role).toBe('member');

    // Reusing exhausted code fails with 409
    const reuseRes = await app.inject({
      method: 'POST',
      url: '/api/invitations/redeem',
      headers: { authorization: `Bearer ${member.accessToken}` },
      payload: { code },
    });
    expect(reuseRes.statusCode).toBe(409);

    // Revoking invitation marks it revoked
    const revokeInvRes = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/invitations/${invitation.id}/revoke`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
    });
    expect(revokeInvRes.statusCode).toBe(200);

    // 5. RBAC: member cannot invite or create workspace keys
    const memberInviteTry = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/invitations`,
      headers: { authorization: `Bearer ${member.accessToken}` },
      payload: { role: 'admin' },
    });
    expect(memberInviteTry.statusCode).toBe(403);

    const memberWsKeyTry = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/keys`,
      headers: { authorization: `Bearer ${member.accessToken}` },
      payload: {
        provider: 'openai',
        scope: 'workspace',
        storageMode: 'server_vault',
        label: 'No permitido',
        apiKey: 'sk-should-not-pass-12345',
      },
    });
    expect(memberWsKeyTry.statusCode).toBe(403);

    // 6. Dual BYOK vault: server_vault encrypted & masked; local_keychain metadata-only
    const rawSecret = 'sk-openai-very-secret-9988';
    const serverKeyRes = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/keys`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
      payload: {
        provider: 'openai',
        scope: 'workspace',
        storageMode: 'server_vault',
        label: 'OpenAI Workspace',
        apiKey: rawSecret,
      },
    });
    expect(serverKeyRes.statusCode).toBe(201);
    const serverKeyId = serverKeyRes.json().key.id as string;
    const storedServerKey = await store.getProviderKeyById(serverKeyId);
    expect(storedServerKey?.envelope).not.toBeNull();
    expect(JSON.stringify(storedServerKey?.envelope)).not.toContain(rawSecret);

    const localKeyRes = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/keys`,
      headers: { authorization: `Bearer ${member.accessToken}` },
      payload: {
        provider: 'anthropic',
        scope: 'personal',
        storageMode: 'local_keychain',
        label: 'Claude solo local',
        last4Hint: '7Z9Q',
      },
    });
    expect(localKeyRes.statusCode).toBe(201);
    const storedLocalKey = await store.getProviderKeyById(
      localKeyRes.json().key.id as string,
    );
    expect(storedLocalKey?.envelope).toBeNull();

    const listKeysRes = await app.inject({
      method: 'GET',
      url: `/api/workspaces/${workspaceId}/keys`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
    });
    expect(listKeysRes.statusCode).toBe(200);
    expect(listKeysRes.body).not.toContain(rawSecret);

    // 7. Kanban task CRUD
    const createTaskRes = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/tasks`,
      headers: { authorization: `Bearer ${member.accessToken}` },
      payload: {
        title: 'Conectar Google Calendar skill',
        column: 'todo',
        priority: 'medium',
        labels: ['calendar'],
        dueDate: '2026-12-30',
      },
    });
    expect(createTaskRes.statusCode).toBe(201);
    const taskId = createTaskRes.json().task.id as string;

    const patchTaskRes = await app.inject({
      method: 'PATCH',
      url: `/api/workspaces/${workspaceId}/tasks/${taskId}`,
      headers: { authorization: `Bearer ${member.accessToken}` },
      payload: { column: 'in_audit', changesetId: 'CS-042' },
    });
    expect(patchTaskRes.statusCode).toBe(200);
    expect(patchTaskRes.json().task.column).toBe('in_audit');

    // 8. Security preflight detects protected paths & leaked API key
    const preflightRes = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/security/preflight`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
      payload: {
        filePaths: ['packages/crypto/src/envelope.ts', '.github/workflows/ci.yml'],
        diffContent: `+const leaked = "sk-${'Z'.repeat(24)}";`,
      },
    });
    expect(preflightRes.statusCode).toBe(200);
    expect(preflightRes.json().report.semaphore).toBe('red');
    expect(preflightRes.json().report.protectedPathsHit).toHaveLength(2);
    expect(preflightRes.json().report.secretFindings).toHaveLength(1);

    // 9. Offboarding immediately revokes member session
    const revokeMemberRes = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/members/${member.user.id}/revoke`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
    });
    expect(revokeMemberRes.statusCode).toBe(200);

    const memberAfterRevoke = await app.inject({
      method: 'GET',
      url: `/api/workspaces/${workspaceId}/tasks`,
      headers: { authorization: `Bearer ${member.accessToken}` },
    });
    expect(memberAfterRevoke.statusCode).toBe(401);

    // Cannot revoke last owner
    const revokeOwnerTry = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/members/${owner.user.id}/revoke`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
    });
    expect(revokeOwnerTry.statusCode).toBe(400);

    await app.close();
  });

  it('bootstraps first PKCE user as owner and requires invitation code for second user', async () => {
    const store = new InMemoryDataStore();
    const config = loadConfig({ NODE_ENV: 'test', ALLOW_DEV_AUTH: 'true' });
    const { app } = await buildApp({ config, store, enablePgBoss: false });

    const pkce1 = generatePkcePair();
    const start1 = await app.inject({
      method: 'POST',
      url: '/api/auth/pkce/start',
      payload: {
        provider: 'google',
        redirectUri: 'http://127.0.0.1:41234/callback',
        codeChallenge: pkce1.codeChallenge,
      },
    });
    expect(start1.statusCode).toBe(200);
    expect(start1.json().usesLoopbackRfc8252).toBe(true);

    const ex1 = await app.inject({
      method: 'POST',
      url: '/api/auth/pkce/exchange',
      payload: {
        provider: 'google',
        code: 'dev-code-1',
        codeVerifier: pkce1.codeVerifier,
        state: start1.json().state,
        email: 'first@quetzalcoatl.dev',
        displayName: 'Primer Owner',
      },
    });
    expect(ex1.statusCode).toBe(200);
    expect(ex1.json().memberships[0]?.role).toBe('owner');

    const pkce2 = generatePkcePair();
    const start2 = await app.inject({
      method: 'POST',
      url: '/api/auth/pkce/start',
      payload: {
        provider: 'github',
        redirectUri: 'http://127.0.0.1:41235/callback',
        codeChallenge: pkce2.codeChallenge,
      },
    });
    const ex2 = await app.inject({
      method: 'POST',
      url: '/api/auth/pkce/exchange',
      payload: {
        provider: 'github',
        code: 'dev-code-2',
        codeVerifier: pkce2.codeVerifier,
        state: start2.json().state,
        email: 'second@quetzalcoatl.dev',
        displayName: 'Invitado',
      },
    });
    expect(ex2.statusCode).toBe(200);
    expect(ex2.json().memberships).toHaveLength(0);

    await app.close();
  });
});
