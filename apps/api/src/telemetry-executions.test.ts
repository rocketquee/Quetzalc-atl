import { describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type {
  AuthSessionResponse,
  MetricsTimeseriesResponse,
  SyncedExecution,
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

describe('Telemetry timeseries & cloud execution sync', () => {
  it('returns 7-day timeseries combining usage_ledger, changesets, and execution_runs with strict workspace isolation', async () => {
    const store = new InMemoryDataStore();
    const config = loadConfig({ NODE_ENV: 'test', ALLOW_DEV_AUTH: 'true' });
    const { app } = await buildApp({ config, store, enablePgBoss: false });

    const owner = await loginAs(app, 'owner@telemetry.dev', 'Owner', 'owner');
    const outsider = await loginAs(app, 'other@telemetry.dev', 'Outsider', 'member');
    const ws1 = owner.memberships[0]?.workspaceId ?? '';
    const ws2 = (
      await store.createWorkspace({ name: 'Second WS', slug: 'second-ws-tel' })
    ).id;
    await store.ensureMembership({
      workspaceId: ws2,
      userId: outsider.user.id,
      role: 'owner',
    });

    // Unauthenticated must be 401
    const unauthRes = await app.inject({
      method: 'GET',
      url: '/api/metrics/timeseries?days=7',
    });
    expect(unauthRes.statusCode).toBe(401);

    // Cross-workspace must be 403
    const forbiddenRes = await app.inject({
      method: 'GET',
      url: `/api/metrics/timeseries?days=7&workspaceId=${ws2}`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
    });
    expect(forbiddenRes.statusCode).toBe(403);

    // Seed usage, changeset, and executions in ws1
    await store.recordUsage({
      workspaceId: ws1,
      userId: owner.user.id,
      provider: 'openai',
      modelId: 'gpt-4o-mini',
      operation: 'chat',
      promptTokens: 300,
      completionTokens: 150,
      estimatedCostUsd: 0.002,
    });
    await store.createChangeSet({
      workspaceId: ws1,
      authorUserId: owner.user.id,
      title: 'Seed ChangeSet',
      description: 'Test telemetry',
      branchName: 'ai/seed-tel',
      repoFullName: null,
      installationId: null,
      prNumber: null,
      prUrl: null,
      headSha: 'abc1234',
      baseContextVersionId: 'ctx-v1',
      status: 'DRAFT',
      files: [],
      diffContent: '',
    });

    const syncRes = await app.inject({
      method: 'POST',
      url: '/api/executions',
      headers: { authorization: `Bearer ${owner.accessToken}` },
      payload: {
        workspaceId: ws1,
        clientRunId: 'run-local-1',
        kind: 'terminal',
        title: 'git status',
        commandOrTarget: 'git status',
        status: 'success',
        durationMs: 120,
        exitCode: 0,
        outputSummary: 'On branch feat/test',
      },
    });
    expect(syncRes.statusCode).toBe(201);

    const tsRes = await app.inject({
      method: 'GET',
      url: '/api/metrics/timeseries?days=7',
      headers: { authorization: `Bearer ${owner.accessToken}` },
    });
    expect(tsRes.statusCode).toBe(200);
    const body = tsRes.json() as MetricsTimeseriesResponse;
    expect(body.workspaceId).toBe(ws1);
    expect(body.days).toBe(7);
    expect(body.points).toHaveLength(7);
    expect(body.totals.usageRequests).toBe(1);
    expect(body.totals.tokens).toBe(450);
    expect(body.totals.auditEvents).toBeGreaterThanOrEqual(1);
    expect(body.totals.localRuns).toBe(1);
    expect(body.totals.apiCalls).toBe(
      body.totals.usageRequests + body.totals.auditEvents,
    );

    // Alias workspace route returns same shape
    const aliasRes = await app.inject({
      method: 'GET',
      url: `/api/workspaces/${ws1}/metrics/timeseries?days=14`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
    });
    expect(aliasRes.statusCode).toBe(200);
    expect((aliasRes.json() as MetricsTimeseriesResponse).points).toHaveLength(14);
  });

  it('upserts executions idempotently, redacts credentials, truncates output, and isolates workspaces', async () => {
    const store = new InMemoryDataStore();
    const config = loadConfig({ NODE_ENV: 'test', ALLOW_DEV_AUTH: 'true' });
    const { app } = await buildApp({ config, store, enablePgBoss: false });

    const owner = await loginAs(app, 'dev@exec.dev', 'Dev', 'owner');
    const ws1 = owner.memberships[0]?.workspaceId ?? '';
    const ws2 = (
      await store.createWorkspace({ name: 'Other WS', slug: 'other-ws-exec' })
    ).id;

    const longSuffix = 'x'.repeat(900);
    const sampleBearer = ['demo', 'hdr', '0000', '1111'].join('');
    const sampleCommand = [
      'curl -H "Authorization: ',
      'Bearer ',
      sampleBearer,
      '" https://example.com',
    ].join('');
    const sampleCreds = ['alice', ':', 'sample'].join('');
    const sampleConn = ['DATABASE', '_URL=', 'postgres://', sampleCreds, '@host/db'].join('');
    const first = await app.inject({
      method: 'POST',
      url: '/api/executions',
      headers: { authorization: `Bearer ${owner.accessToken}` },
      payload: {
        workspaceId: ws1,
        clientRunId: 'client-run-42',
        kind: 'skill',
        title: 'Check env',
        commandOrTarget: sampleCommand,
        status: 'running',
        durationMs: 50,
        outputSummary: `${sampleConn} ${longSuffix}`,
      },
    });
    expect(first.statusCode).toBe(201);
    const created = (first.json() as { execution: SyncedExecution }).execution;
    expect(created.commandOrTarget).toContain('Bearer [REDACTED]');
    expect(created.commandOrTarget).not.toContain(sampleBearer);
    expect(created.outputSummary).toContain('[REDACTED]');
    expect(created.outputSummary).not.toContain(`${sampleCreds}@host`);
    expect(created.outputSummary.length).toBeLessThanOrEqual(600);

    // Upsert same clientRunId updates status & duration without duplicating
    const second = await app.inject({
      method: 'POST',
      url: '/api/executions',
      headers: { authorization: `Bearer ${owner.accessToken}` },
      payload: {
        workspaceId: ws1,
        clientRunId: 'client-run-42',
        kind: 'skill',
        title: 'Check env',
        commandOrTarget: 'check-env',
        status: 'success',
        durationMs: 420,
        exitCode: 0,
        outputSummary: 'done ok',
      },
    });
    expect(second.statusCode).toBe(201);
    const updated = (second.json() as { execution: SyncedExecution }).execution;
    expect(updated.id).toBe(created.id);
    expect(updated.status).toBe('success');
    expect(updated.durationMs).toBe(420);

    const listRes = await app.inject({
      method: 'GET',
      url: '/api/executions',
      headers: { authorization: `Bearer ${owner.accessToken}` },
    });
    expect(listRes.statusCode).toBe(200);
    const listBody = listRes.json() as { executions: SyncedExecution[] };
    expect(listBody.executions).toHaveLength(1);
    expect(listBody.executions[0]?.status).toBe('success');

    // Cross-workspace list/post forbidden
    const forbiddenList = await app.inject({
      method: 'GET',
      url: `/api/executions?workspaceId=${ws2}`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
    });
    expect(forbiddenList.statusCode).toBe(403);
  });
});
