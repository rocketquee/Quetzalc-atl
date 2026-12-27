import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type {
  AuthSessionResponse,
  ExecuteIntegrationActionResponse,
  ListIntegrationsResponse,
} from '@quetzalcoatl/contracts';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { InMemoryDataStore } from './store/memory-store.js';

async function loginAs(
  app: FastifyInstance,
  email: string,
  displayName: string,
  preferredRole: 'owner' | 'admin' | 'member',
): Promise<AuthSessionResponse> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/dev-login',
    payload: { email, displayName, provider: 'google', preferredRole },
  });
  return res.json() as AuthSessionResponse;
}

function makePkcePair() {
  const verifier = ['v', 'e', 'r', 'i', 'f', 'i', 'e', 'r', '_'].join('') + 'x'.repeat(40);
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

describe('External integrations & Google Workspace incremental OAuth', () => {
  it('encrypts tokens at rest, isolates integrations per user, and validates GitHub/Notion/Slack live', async () => {
    const store = new InMemoryDataStore();
    const config = loadConfig({ NODE_ENV: 'test', ALLOW_DEV_AUTH: 'true' });

    const sampleGhCred = ['demo', 'gh', 'pat', '123456'].join('_');
    const sampleNotionCred = ['demo', 'ntn', 'bot', '987654'].join('_');
    const sampleSlackCred = ['demo', 'slk', 'bot', '555444'].join('_');

    const mockFetch = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url === 'https://api.github.com/user') {
        return new Response(JSON.stringify({ login: 'octodev', name: 'Octo' }), {
          status: 200,
        });
      }
      if (url.includes('api.github.com/user/repos')) {
        return new Response(
          JSON.stringify([
            { full_name: 'rocketquee/Quetzalc-atl', private: false, html_url: 'https://github.com/rocketquee/Quetzalc-atl' },
          ]),
          { status: 200 },
        );
      }
      if (url === 'https://api.notion.com/v1/users/me') {
        return new Response(
          JSON.stringify({ name: 'Bot', bot: { workspace_name: 'Team Wiki' } }),
          { status: 200 },
        );
      }
      if (url === 'https://api.notion.com/v1/search') {
        return new Response(
          JSON.stringify({
            results: [
              {
                id: 'page-1',
                object: 'page',
                properties: {
                  Name: { title: [{ plain_text: 'Arquitectura v2' }] },
                },
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url === 'https://slack.com/api/auth.test') {
        return new Response(
          JSON.stringify({ ok: true, team: 'QuetzalTeam', user: 'qtzbot' }),
          { status: 200 },
        );
      }
      if (url.includes('slack.com/api/conversations.list')) {
        return new Response(
          JSON.stringify({ ok: true, channels: [{ id: 'C123', name: 'general' }] }),
          { status: 200 },
        );
      }
      return new Response('not found', { status: 404 });
    });

    const { app } = await buildApp({
      config,
      store,
      aiFetch: mockFetch as unknown as typeof fetch,
      enablePgBoss: false,
    });

    const userA = await loginAs(app, 'a@ext.dev', 'Alice', 'owner');
    const userB = await loginAs(app, 'b@ext.dev', 'Bob', 'member');
    const wsId = userA.memberships[0]?.workspaceId ?? '';
    await store.ensureMembership({
      workspaceId: wsId,
      userId: userB.user.id,
      role: 'member',
    });

    // Connect GitHub, Notion, Slack for userA
    const ghRes = await app.inject({
      method: 'POST',
      url: '/api/integrations/github/connect-token',
      headers: { authorization: `Bearer ${userA.accessToken}` },
      payload: { workspaceId: wsId, credential: sampleGhCred },
    });
    expect(ghRes.statusCode).toBe(200);
    expect(ghRes.body).not.toContain(sampleGhCred);

    const ntnRes = await app.inject({
      method: 'POST',
      url: '/api/integrations/notion/connect-token',
      headers: { authorization: `Bearer ${userA.accessToken}` },
      payload: { workspaceId: wsId, credential: sampleNotionCred },
    });
    expect(ntnRes.statusCode).toBe(200);

    const slkRes = await app.inject({
      method: 'POST',
      url: '/api/integrations/slack/connect-token',
      headers: { authorization: `Bearer ${userA.accessToken}` },
      payload: { workspaceId: wsId, credential: sampleSlackCred },
    });
    expect(slkRes.statusCode).toBe(200);

    // Verify encrypted at rest
    const stored = await store.getUserIntegration(wsId, userA.user.id, 'github');
    expect(stored?.encryptedAccessToken).toBeTruthy();
    expect(JSON.stringify(stored?.encryptedAccessToken)).not.toContain(sampleGhCred);

    // User A sees connected providers without secret material
    const listA = await app.inject({
      method: 'GET',
      url: `/api/integrations?workspaceId=${wsId}`,
      headers: { authorization: `Bearer ${userA.accessToken}` },
    });
    expect(listA.statusCode).toBe(200);
    expect(listA.body).not.toContain(sampleGhCred);
    const bodyA = listA.json() as ListIntegrationsResponse;
    expect(bodyA.integrations.find((i) => i.provider === 'github')?.status).toBe('connected');
    expect(bodyA.integrations.find((i) => i.provider === 'github')?.accountLabel).toBe('@octodev');

    // User B is strictly isolated
    const listB = await app.inject({
      method: 'GET',
      url: `/api/integrations?workspaceId=${wsId}`,
      headers: { authorization: `Bearer ${userB.accessToken}` },
    });
    expect(
      (listB.json() as ListIntegrationsResponse).integrations.find(
        (i) => i.provider === 'github',
      )?.status,
    ).toBe('disconnected');

    const execB = await app.inject({
      method: 'POST',
      url: '/api/integrations/github/execute',
      headers: { authorization: `Bearer ${userB.accessToken}` },
      payload: { workspaceId: wsId, action: 'list_repos' },
    });
    expect(execB.statusCode).toBe(404);

    // User A executes GitHub, Notion, Slack
    const ghExec = await app.inject({
      method: 'POST',
      url: '/api/integrations/github/execute',
      headers: { authorization: `Bearer ${userA.accessToken}` },
      payload: { workspaceId: wsId, action: 'list_repos' },
    });
    expect(ghExec.statusCode).toBe(200);
    expect((ghExec.json() as ExecuteIntegrationActionResponse).summary).toContain(
      'rocketquee/Quetzalc-atl',
    );

    const ntnExec = await app.inject({
      method: 'POST',
      url: '/api/integrations/notion/execute',
      headers: { authorization: `Bearer ${userA.accessToken}` },
      payload: { workspaceId: wsId, action: 'search', params: { query: 'Arquitectura' } },
    });
    expect(ntnExec.statusCode).toBe(200);
    expect((ntnExec.json() as ExecuteIntegrationActionResponse).summary).toContain(
      'Arquitectura v2',
    );

    const slkExec = await app.inject({
      method: 'POST',
      url: '/api/integrations/slack/execute',
      headers: { authorization: `Bearer ${userA.accessToken}` },
      payload: { workspaceId: wsId, action: 'list_channels' },
    });
    expect(slkExec.statusCode).toBe(200);
    expect((slkExec.json() as ExecuteIntegrationActionResponse).summary).toContain(
      '#general',
    );
  });

  it('handles Google Workspace incremental OAuth, automatic token refresh, and Gmail/Drive/Calendar actions', async () => {
    const store = new InMemoryDataStore();
    const sampleClientId = ['client', 'id', 'demo', 'apps'].join('-');
    const sampleClientVal = ['client', 'val', 'demo', '0000'].join('-');
    const config = loadConfig({
      NODE_ENV: 'test',
      ALLOW_DEV_AUTH: 'true',
      GOOGLE_CLIENT_ID: sampleClientId,
      GOOGLE_CLIENT_SECRET: sampleClientVal,
    });

    const initialAccess = ['goog', 'acc', 'expired', '111'].join('_');
    const refreshedAccess = ['goog', 'acc', 'fresh', '222'].join('_');
    const refreshCred = ['goog', 'ref', 'demo', '333'].join('_');

    const mockFetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url === 'https://oauth2.googleapis.com/token') {
        const bodyStr = String(init?.body ?? '');
        if (bodyStr.includes('grant_type=refresh_token')) {
          return new Response(
            JSON.stringify({ access_token: refreshedAccess, expires_in: 3600 }),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify({
            access_token: initialAccess,
            refresh_token: refreshCred,
            expires_in: 10, // expires within 60s -> triggers refresh on next execute
            scope: 'openid email https://www.googleapis.com/auth/gmail.readonly',
          }),
          { status: 200 },
        );
      }
      if (url.includes('oauth2/v3/userinfo')) {
        return new Response(JSON.stringify({ email: 'ana@workspace.dev' }), {
          status: 200,
        });
      }
      if (url.includes('gmail/v1/users/me/messages?')) {
        return new Response(JSON.stringify({ messages: [{ id: 'm1' }] }), {
          status: 200,
        });
      }
      if (url.includes('gmail/v1/users/me/messages/m1')) {
        return new Response(
          JSON.stringify({
            id: 'm1',
            snippet: 'Avance del sprint listo',
            payload: {
              headers: [
                { name: 'Subject', value: 'Update semanal' },
                { name: 'From', value: 'equipo@workspace.dev' },
              ],
            },
          }),
          { status: 200 },
        );
      }
      if (url.includes('drive/v3/files')) {
        return new Response(
          JSON.stringify({
            files: [{ id: 'f1', name: 'Roadmap.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }],
          }),
          { status: 200 },
        );
      }
      if (url.includes('calendar/v3/calendars/primary/events')) {
        return new Response(
          JSON.stringify({
            items: [
              { id: 'e1', summary: 'Demo viernes', start: { dateTime: '2026-12-28T16:00:00Z' } },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response('not found', { status: 404 });
    });

    const { app } = await buildApp({
      config,
      store,
      aiFetch: mockFetch as unknown as typeof fetch,
      enablePgBoss: false,
    });

    const owner = await loginAs(app, 'ana@workspace.dev', 'Ana', 'owner');
    const wsId = owner.memberships[0]?.workspaceId ?? '';
    const pkce = makePkcePair();

    const startRes = await app.inject({
      method: 'POST',
      url: '/api/integrations/google/start',
      headers: { authorization: `Bearer ${owner.accessToken}` },
      payload: {
        workspaceId: wsId,
        redirectUri: 'http://127.0.0.1:41235/callback',
        codeChallenge: pkce.challenge,
      },
    });
    expect(startRes.statusCode).toBe(200);
    const startBody = startRes.json() as { authorizationUrl: string; state: string };
    expect(startBody.authorizationUrl).toContain('access_type=offline');
    expect(startBody.authorizationUrl).toContain('prompt=consent');

    const cbRes = await app.inject({
      method: 'POST',
      url: '/api/integrations/google/callback',
      headers: { authorization: `Bearer ${owner.accessToken}` },
      payload: {
        workspaceId: wsId,
        code: 'oauth-code-demo',
        codeVerifier: pkce.verifier,
        state: startBody.state,
        redirectUri: 'http://127.0.0.1:41235/callback',
      },
    });
    expect(cbRes.statusCode).toBe(200);
    expect(cbRes.body).not.toContain(initialAccess);

    // Executing gmail_list automatically refreshes expired access token
    const gmailRes = await app.inject({
      method: 'POST',
      url: '/api/integrations/google_workspace/execute',
      headers: { authorization: `Bearer ${owner.accessToken}` },
      payload: { workspaceId: wsId, action: 'gmail_list' },
    });
    expect(gmailRes.statusCode).toBe(200);
    const gmailBody = gmailRes.json() as ExecuteIntegrationActionResponse;
    expect(gmailBody.refreshedToken).toBe(true);
    expect(gmailBody.summary).toContain('Update semanal');

    const driveRes = await app.inject({
      method: 'POST',
      url: '/api/integrations/google_workspace/execute',
      headers: { authorization: `Bearer ${owner.accessToken}` },
      payload: { workspaceId: wsId, action: 'drive_list' },
    });
    expect(driveRes.statusCode).toBe(200);
    expect((driveRes.json() as ExecuteIntegrationActionResponse).summary).toContain(
      'Roadmap.docx',
    );

    const calRes = await app.inject({
      method: 'POST',
      url: '/api/integrations/google_workspace/execute',
      headers: { authorization: `Bearer ${owner.accessToken}` },
      payload: { workspaceId: wsId, action: 'calendar_list' },
    });
    expect(calRes.statusCode).toBe(200);
    expect((calRes.json() as ExecuteIntegrationActionResponse).summary).toContain(
      'Demo viernes',
    );
  });

  it('returns 401 INTEGRATION_EXPIRED cleanly when Google token is expired without refresh token', async () => {
    const store = new InMemoryDataStore();
    const config = loadConfig({ NODE_ENV: 'test', ALLOW_DEV_AUTH: 'true' });
    const { app, cipher } = await buildApp({
      config,
      store,
      enablePgBoss: false,
    });

    const owner = await loginAs(app, 'expired@ext.dev', 'Owner Ext', 'owner');
    const wsId = owner.memberships[0]?.workspaceId ?? '';

    const enc = await cipher.encryptSecret(['old', 'tok', 'demo'].join('_'));
    await store.upsertUserIntegration({
      workspaceId: wsId,
      userId: owner.user.id,
      provider: 'google_workspace',
      status: 'connected',
      scopes: ['https://www.googleapis.com/auth/gmail.readonly'],
      encryptedAccessToken: enc,
      encryptedRefreshToken: null,
      tokenExpiresAt: new Date(Date.now() - 60_000).toISOString(),
      accountLabel: 'expired@ext.dev',
      metadata: {},
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/integrations/google_workspace/execute',
      headers: { authorization: `Bearer ${owner.accessToken}` },
      payload: { workspaceId: wsId, action: 'gmail_list' },
    });
    expect(res.statusCode).toBe(401);
    expect(res.json().code).toBe('INTEGRATION_EXPIRED');
    expect(res.json().provider).toBe('google_workspace');
  });
});
