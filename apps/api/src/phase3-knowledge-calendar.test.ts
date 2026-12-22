import { describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  GOOGLE_CALENDAR_MIN_SCOPE,
  type AuthSessionResponse,
} from '@quetzalcoatl/contracts';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import {
  buildGoogleCalendarOAuthUrl,
  runCalendarSync,
  type GoogleCalendarGateway,
} from './modules/calendar/google-calendar.js';
import {
  EMBEDDING_DIMENSIONS,
  embedTextDeterministic,
} from './modules/context/embeddings.js';
import { runContextReindex } from './modules/context/indexer.js';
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

describe('Phase 3: pgvector reindex/search isolation, collaborative research RBAC, and Google Calendar skill', () => {
  it('reindexes CONTEXT.md, ADRs, and research into 1536-dim vectors with strict workspace isolation', async () => {
    const vec = embedTextDeterministic('seguridad bóveda AES-256-GCM');
    expect(vec).toHaveLength(EMBEDDING_DIMENSIONS);
    const norm = Math.sqrt(vec.reduce((sum, n) => sum + n * n, 0));
    expect(norm).toBeCloseTo(1, 3);

    const store = new InMemoryDataStore();
    const config = loadConfig({ NODE_ENV: 'test', ALLOW_DEV_AUTH: 'true' });
    const { app } = await buildApp({ config, store, enablePgBoss: false });

    const owner = await loginAs(app, 'owner@rag.dev', 'Owner', 'owner');
    const ws1 = owner.memberships[0]?.workspaceId ?? '';
    const ws2 = (
      await store.createWorkspace({ name: 'Isolated WS2', slug: 'isolated-ws2' })
    ).id;
    await store.ensureMembership({
      workspaceId: ws2,
      userId: owner.user.id,
      role: 'owner',
    });

    await store.createResearchEntry({
      workspaceId: ws2,
      authorUserId: owner.user.id,
      kind: 'finding',
      title: 'Hallazgo exclusivo WS2',
      contentMarkdown: 'Palabra clave secreta zephyrquantumvector99 solo en ws2.',
      linkedChangesetId: null,
      linkedDecisionCode: null,
      tags: ['privado'],
    });

    const reindex1 = await runContextReindex({ store, workspaceId: ws1 });
    const reindex2 = await runContextReindex({ store, workspaceId: ws2 });
    expect(reindex1.chunkCount).toBeGreaterThan(0);
    expect(reindex2.chunkCount).toBeGreaterThan(0);

    // Search in WS1 for WS2-only term -> must NEVER return WS2 chunks
    const ws1Search = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${ws1}/context/search`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
      payload: { query: 'zephyrquantumvector99', topK: 5 },
    });
    expect(ws1Search.statusCode).toBe(200);
    const ws1Matches = ws1Search.json().matches as Array<{
      workspaceId: string;
      content: string;
    }>;
    expect(ws1Matches.every((m) => m.workspaceId === ws1)).toBe(true);
    expect(
      ws1Matches.some((m) => m.content.includes('zephyrquantumvector99')),
    ).toBe(false);

    // Search in WS2 -> finds its own research entry
    const ws2Search = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${ws2}/context/search`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
      payload: {
        query: 'zephyrquantumvector99',
        topK: 3,
        sourceTypes: ['research'],
      },
    });
    expect(ws2Search.statusCode).toBe(200);
    const ws2Matches = ws2Search.json().matches as Array<{
      workspaceId: string;
      sourcePath: string;
      content: string;
    }>;
    expect(ws2Matches.length).toBeGreaterThan(0);
    expect(ws2Matches[0]?.workspaceId).toBe(ws2);
    expect(ws2Matches[0]?.content).toContain('zephyrquantumvector99');

    await app.close();
  });

  it('supports collaborative research CRUD, filtering, ChangeSet/ADR links, and RBAC', async () => {
    const store = new InMemoryDataStore();
    const config = loadConfig({ NODE_ENV: 'test', ALLOW_DEV_AUTH: 'true' });
    const { app } = await buildApp({ config, store, enablePgBoss: false });

    const owner = await loginAs(app, 'owner@res.dev', 'Owner', 'owner');
    const memberA = await loginAs(app, 'a@res.dev', 'Member A', 'member');
    const memberB = await loginAs(app, 'b@res.dev', 'Member B', 'member');
    const wsId = owner.memberships[0]?.workspaceId ?? '';

    const createRes = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${wsId}/research`,
      headers: { authorization: `Bearer ${memberA.accessToken}` },
      payload: {
        kind: 'rfc',
        title: 'Estrategia de reindexación incremental',
        contentMarkdown: 'Re-indexar `context_chunks` solo cuando cambie el SHA.',
        linkedChangesetId: 'cs-seed-201',
        linkedDecisionCode: 'ADR-006',
        tags: ['pgvector', 'rfc'],
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = createRes.json().entry as { id: string; title: string };

    // Filter by kind and query
    const listFiltered = await app.inject({
      method: 'GET',
      url: `/api/workspaces/${wsId}/research?kind=rfc&q=reindexaci%C3%B3n`,
      headers: { authorization: `Bearer ${memberB.accessToken}` },
    });
    expect(listFiltered.statusCode).toBe(200);
    expect(listFiltered.json().entries).toHaveLength(1);

    // Other member cannot edit or delete -> 403
    const forbiddenEdit = await app.inject({
      method: 'PATCH',
      url: `/api/workspaces/${wsId}/research/${created.id}`,
      headers: { authorization: `Bearer ${memberB.accessToken}` },
      payload: { title: 'Edición no autorizada' },
    });
    expect(forbiddenEdit.statusCode).toBe(403);

    const forbiddenDelete = await app.inject({
      method: 'DELETE',
      url: `/api/workspaces/${wsId}/research/${created.id}`,
      headers: { authorization: `Bearer ${memberB.accessToken}` },
    });
    expect(forbiddenDelete.statusCode).toBe(403);

    // Author can edit -> 200
    const authorEdit = await app.inject({
      method: 'PATCH',
      url: `/api/workspaces/${wsId}/research/${created.id}`,
      headers: { authorization: `Bearer ${memberA.accessToken}` },
      payload: { title: 'Estrategia v2 de reindexación incremental' },
    });
    expect(authorEdit.statusCode).toBe(200);
    expect(authorEdit.json().entry.title).toContain('v2');

    // Owner can edit/delete -> 200
    const ownerDelete = await app.inject({
      method: 'DELETE',
      url: `/api/workspaces/${wsId}/research/${created.id}`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
    });
    expect(ownerDelete.statusCode).toBe(200);

    await app.close();
  });

  it('keeps Google Calendar skill disabled by default, uses minimal scope, encrypts token, and syncs due tasks', async () => {
    const oauthUrl = new URL(
      buildGoogleCalendarOAuthUrl({
        clientId: 'g-cal-client.apps.googleusercontent.com',
        redirectUri: 'http://127.0.0.1:41234/calendar/callback',
        state: 'st-123',
        codeChallenge: 'chal-123',
      }),
    );
    expect(oauthUrl.searchParams.get('scope')).toBe(GOOGLE_CALENDAR_MIN_SCOPE);
    expect(oauthUrl.searchParams.get('include_granted_scopes')).toBe('true');
    expect(oauthUrl.searchParams.get('code_challenge_method')).toBe('S256');

    const upsertEventSpy = vi.fn<GoogleCalendarGateway['upsertEvent']>(
      async (input) => ({
        eventId: `ev-${input.dueDate}`,
        simulated: false,
      }),
    );
    const calendarGateway: GoogleCalendarGateway = {
      upsertEvent: upsertEventSpy,
    };

    const store = new InMemoryDataStore();
    const config = loadConfig({ NODE_ENV: 'test', ALLOW_DEV_AUTH: 'true' });
    const { app, cipher } = await buildApp({
      config,
      store,
      calendarGateway,
      enablePgBoss: false,
    });

    const owner = await loginAs(app, 'owner@cal.dev', 'Owner', 'owner');
    const wsId = owner.memberships[0]?.workspaceId ?? '';

    // Disabled by default
    const initialStatus = await app.inject({
      method: 'GET',
      url: `/api/workspaces/${wsId}/calendar/skill`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
    });
    expect(initialStatus.statusCode).toBe(200);
    expect(initialStatus.json().skill.enabled).toBe(false);
    expect(initialStatus.json().skill.scope).toBe(GOOGLE_CALENDAR_MIN_SCOPE);

    // Sync while disabled -> 409 and worker skips cleanly
    const syncDisabledHttp = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${wsId}/calendar/sync`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
      payload: {},
    });
    expect(syncDisabledHttp.statusCode).toBe(409);

    const skippedWorker = await runCalendarSync({
      store,
      cipher,
      calendarGateway,
      workspaceId: wsId,
      userId: owner.user.id,
    });
    expect(skippedWorker.skippedReason).toBe('skill_disabled');
    expect(upsertEventSpy).not.toHaveBeenCalled();

    // Enable with token -> token is encrypted and NEVER returned in GET
    const secretToken = 'ya29.test_calendar_access_token_xyz';
    const enableRes = await app.inject({
      method: 'PUT',
      url: `/api/workspaces/${wsId}/calendar/skill`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
      payload: {
        enabled: true,
        calendarId: 'primary',
        accessToken: secretToken,
      },
    });
    expect(enableRes.statusCode).toBe(200);
    expect(enableRes.json().skill.enabled).toBe(true);
    expect(enableRes.json().skill.connected).toBe(true);
    expect(enableRes.body).not.toContain(secretToken);

    // Sync now updates tasks that have dueDate
    const syncRes = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${wsId}/calendar/sync`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
      payload: {},
    });
    expect(syncRes.statusCode).toBe(200);
    expect(syncRes.json().syncedCount).toBeGreaterThanOrEqual(3);
    expect(upsertEventSpy).toHaveBeenCalled();

    const tasksAfter = await store.listKanbanTasks(wsId);
    const dated = tasksAfter.filter((t) => t.dueDate);
    expect(dated.every((t) => Boolean(t.googleCalendarEventId))).toBe(true);

    await app.close();
  });
});
