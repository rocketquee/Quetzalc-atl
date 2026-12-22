import { describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type {
  AuthSessionResponse,
  CheckRunSummary,
} from '@quetzalcoatl/contracts';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import {
  combineAuditSemaphores,
  runChangeSetAudit,
} from './modules/audit/pipeline.js';
import type { GitHubGateway } from './modules/github/client.js';
import {
  computeGitHubSignature,
  verifyGitHubWebhookSignature,
} from './modules/github/webhook.js';
import { InMemoryDataStore } from './store/memory-store.js';

function createMockGitHub(): GitHubGateway & {
  mergeCalls: Array<{ prNumber: number; expectedHeadSha: string }>;
  commentCalls: Array<{ prNumber: number; body: string }>;
  closeCalls: Array<{ prNumber: number }>;
  listCheckRunsSpy: ReturnType<typeof vi.fn<GitHubGateway['listCheckRuns']>>;
} {
  const mergeCalls: Array<{ prNumber: number; expectedHeadSha: string }> = [];
  const commentCalls: Array<{ prNumber: number; body: string }> = [];
  const closeCalls: Array<{ prNumber: number }> = [];
  const listCheckRunsSpy = vi.fn<GitHubGateway['listCheckRuns']>(async () => [
    { name: 'lint', status: 'completed', conclusion: 'success' },
    { name: 'typecheck', status: 'completed', conclusion: 'success' },
    { name: 'test', status: 'completed', conclusion: 'success' },
    { name: 'gitleaks', status: 'completed', conclusion: 'success' },
  ]);

  let prSeq = 40;
  return {
    isConfigured: true,
    mergeCalls,
    commentCalls,
    closeCalls,
    listCheckRunsSpy,
    async createBranchAndCommit(input) {
      return {
        headSha: `abcdef1234567890abcdef1234567890abcdef${String(prSeq)}`,
        branchName: input.branchName,
        simulated: false,
      };
    },
    async openPullRequest(input) {
      prSeq += 1;
      return {
        prNumber: prSeq,
        prUrl: `https://github.com/${input.repoFullName}/pull/${prSeq}`,
        simulated: false,
      };
    },
    listCheckRuns: listCheckRunsSpy,
    async mergePullRequest(input) {
      mergeCalls.push({
        prNumber: input.prNumber,
        expectedHeadSha: input.expectedHeadSha,
      });
      return {
        merged: true,
        mergeSha: 'merged0000000000000000000000000000000001',
        simulated: false,
      };
    },
    async commentOnPullRequest(params) {
      commentCalls.push({ prNumber: params.prNumber, body: params.body });
      return { ok: true, simulated: false };
    },
    async closePullRequest(params) {
      closeCalls.push({ prNumber: params.prNumber });
      return { closed: true, simulated: false };
    },
  };
}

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

describe('Phase 2: GitHub App webhook HMAC, audit pipeline invariants, RBAC, and anti-TOCTOU', () => {
  it('verifies HMAC-SHA256 webhook signatures strictly and rejects duplicates idempotently', async () => {
    const secret = 'whsec_test_secret_1234567890';
    const raw = JSON.stringify({
      action: 'completed',
      repository: { full_name: 'rocketquee/Quetzalc-atl' },
      check_run: {
        head_sha: '9f3c7a2b8d1e4056c2a9f10b3d5e7a8c4b6d2e10',
        pull_requests: [{ number: 12 }],
      },
    });
    const validSig = computeGitHubSignature(raw, secret);
    expect(verifyGitHubWebhookSignature(raw, validSig, secret)).toBe(true);
    expect(
      verifyGitHubWebhookSignature(raw + ' ', validSig, secret),
    ).toBe(false);
    expect(
      verifyGitHubWebhookSignature(raw, 'sha256=deadbeef', secret),
    ).toBe(false);

    const store = new InMemoryDataStore();
    const github = createMockGitHub();
    const config = loadConfig({
      NODE_ENV: 'test',
      ALLOW_DEV_AUTH: 'true',
      GITHUB_WEBHOOK_SECRET: secret,
    });
    const { app } = await buildApp({
      config,
      store,
      github,
      enablePgBoss: false,
    });

    // Invalid signature -> 401
    const badSigRes = await app.inject({
      method: 'POST',
      url: '/api/webhooks/github',
      headers: {
        'content-type': 'application/json',
        'x-hub-signature-256': 'sha256=' + '0'.repeat(64),
        'x-github-delivery': 'deliv-bad-1',
        'x-github-event': 'check_run',
      },
      payload: raw,
    });
    expect(badSigRes.statusCode).toBe(401);

    // Missing delivery header -> 400
    const missingDelivery = await app.inject({
      method: 'POST',
      url: '/api/webhooks/github',
      headers: {
        'content-type': 'application/json',
        'x-hub-signature-256': validSig,
        'x-github-event': 'check_run',
      },
      payload: raw,
    });
    expect(missingDelivery.statusCode).toBe(400);

    // Valid delivery -> 200 and runs audit once
    const firstDelivery = await app.inject({
      method: 'POST',
      url: '/api/webhooks/github',
      headers: {
        'content-type': 'application/json',
        'x-hub-signature-256': validSig,
        'x-github-delivery': 'deliv-ok-1',
        'x-github-event': 'check_run',
      },
      payload: raw,
    });
    expect(firstDelivery.statusCode).toBe(200);
    expect(firstDelivery.json().duplicate).toBe(false);
    expect(github.listCheckRunsSpy).toHaveBeenCalledTimes(1);

    // Duplicate delivery -> 200 duplicate:true without re-running audit
    const duplicateDelivery = await app.inject({
      method: 'POST',
      url: '/api/webhooks/github',
      headers: {
        'content-type': 'application/json',
        'x-hub-signature-256': validSig,
        'x-github-delivery': 'deliv-ok-1',
        'x-github-event': 'check_run',
      },
      payload: raw,
    });
    expect(duplicateDelivery.statusCode).toBe(200);
    expect(duplicateDelivery.json().duplicate).toBe(true);
    expect(github.listCheckRunsSpy).toHaveBeenCalledTimes(1);

    await app.close();
  });

  it('enforces inviolable rule: AI semantic auditor cannot override failed checks, secrets, or protected paths', async () => {
    expect(combineAuditSemaphores('red', 'green')).toBe('red');
    expect(combineAuditSemaphores('amber', 'green')).toBe('amber');
    expect(combineAuditSemaphores('green', 'red')).toBe('red');

    const store = new InMemoryDataStore();
    const github = createMockGitHub();
    const config = loadConfig({ NODE_ENV: 'test', ALLOW_DEV_AUTH: 'true' });
    const { app, router, cipher } = await buildApp({
      config,
      store,
      github,
      enablePgBoss: false,
    });
    const ws = await store.getDefaultWorkspace();

    const overlyOptimisticAi = async () => ({
      recommendedSemaphore: 'green' as const,
      riskScore: 5,
      summary: 'Todo se ve bien.',
      findings: [],
      protectedPathAck: false,
      engine: 'ai_gateway' as const,
    });

    // 1. Failed deterministic check run -> BLOCKED + red
    const csFailedCheck = await store.createChangeSet({
      workspaceId: ws.id,
      authorUserId: 'user-1',
      title: 'Test failed check run',
      description: '',
      branchName: 'ai/failed-check-1',
      repoFullName: 'rocketquee/Quetzalc-atl',
      installationId: 'inst-1',
      prNumber: 90,
      prUrl: 'https://github.com/rocketquee/Quetzalc-atl/pull/90',
      headSha: '1111111111111111111111111111111111111111',
      baseContextVersionId: 'v0.2.0-phase1',
      status: 'AUDITING',
      files: [{ path: 'apps/desktop/src/App.tsx', additions: 2, deletions: 1 }],
      diffContent: '+ const x = 1;',
    });

    const failingRuns: CheckRunSummary[] = [
      { name: 'lint', status: 'completed', conclusion: 'success' },
      { name: 'test', status: 'completed', conclusion: 'failure' },
    ];
    const failedResult = await runChangeSetAudit({
      store,
      github,
      router,
      cipher,
      changesetId: csFailedCheck.id,
      overrideCheckRuns: failingRuns,
      overrideSemanticAuditor: overlyOptimisticAi,
    });
    expect(failedResult.report.semaphore).toBe('red');
    expect(failedResult.changeset.status).toBe('BLOCKED');

    // 2. Secret finding in diff -> BLOCKED + red
    const fakeSecret = ['sk', '-live-', '1234567890abcdefghijklmnop'].join('');
    const csSecret = await store.createChangeSet({
      workspaceId: ws.id,
      authorUserId: 'user-1',
      title: 'Test leaked secret',
      description: '',
      branchName: 'ai/secret-leak-1',
      repoFullName: 'rocketquee/Quetzalc-atl',
      installationId: 'inst-1',
      prNumber: 91,
      prUrl: 'https://github.com/rocketquee/Quetzalc-atl/pull/91',
      headSha: '2222222222222222222222222222222222222222',
      baseContextVersionId: 'v0.2.0-phase1',
      status: 'AUDITING',
      files: [{ path: 'apps/api/src/routes/chat.ts', additions: 1, deletions: 0 }],
      diffContent: `+ const token = "${fakeSecret}";`,
    });
    const secretResult = await runChangeSetAudit({
      store,
      github,
      router,
      cipher,
      changesetId: csSecret.id,
      overrideCheckRuns: [
        { name: 'lint', status: 'completed', conclusion: 'success' },
      ],
      overrideSemanticAuditor: overlyOptimisticAi,
    });
    expect(secretResult.report.semaphore).toBe('red');
    expect(secretResult.changeset.status).toBe('BLOCKED');
    expect(secretResult.report.deterministicSummary.secretFindings.length).toBeGreaterThan(0);

    // 3. Protected path without semantic ack -> forced red + warning created
    const csProtected = await store.createChangeSet({
      workspaceId: ws.id,
      authorUserId: 'user-1',
      title: 'Test protected path',
      description: '',
      branchName: 'ai/protected-1',
      repoFullName: 'rocketquee/Quetzalc-atl',
      installationId: 'inst-1',
      prNumber: 92,
      prUrl: 'https://github.com/rocketquee/Quetzalc-atl/pull/92',
      headSha: '3333333333333333333333333333333333333333',
      baseContextVersionId: 'v0.2.0-phase1',
      status: 'AUDITING',
      files: [{ path: 'packages/crypto/src/envelope.ts', additions: 4, deletions: 1 }],
      diffContent: '+ // adjust cipher helper',
    });
    const protectedResult = await runChangeSetAudit({
      store,
      github,
      router,
      cipher,
      changesetId: csProtected.id,
      overrideCheckRuns: [
        { name: 'lint', status: 'completed', conclusion: 'success' },
      ],
      overrideSemanticAuditor: overlyOptimisticAi,
    });
    expect(protectedResult.report.semaphore).toBe('red');
    expect(protectedResult.changeset.status).toBe('PENDING_ADMIN_APPROVAL');
    const warningsList = await store.listWarnings(ws.id);
    expect(
      warningsList.some(
        (w) => w.changesetId === csProtected.id && w.severity === 'critical',
      ),
    ).toBe(true);

    await app.close();
  });

  it('enforces RBAC 403, anti-TOCTOU 409, and logs approval_events for approve/request-changes/reject', async () => {
    const secret = 'whsec_toctou_secret_987654321';
    const store = new InMemoryDataStore();
    const github = createMockGitHub();
    const config = loadConfig({
      NODE_ENV: 'test',
      ALLOW_DEV_AUTH: 'true',
      GITHUB_WEBHOOK_SECRET: secret,
    });
    const { app } = await buildApp({
      config,
      store,
      github,
      enablePgBoss: false,
    });

    const owner = await loginAs(app, 'owner@p2.dev', 'Owner', 'owner');
    const member = await loginAs(app, 'member@p2.dev', 'Member', 'member');
    const workspaceId = owner.memberships[0]?.workspaceId ?? '';

    // Create ChangeSet on ai/<id> branch
    const createRes = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/changesets`,
      headers: { authorization: `Bearer ${member.accessToken}` },
      payload: {
        title: 'Add metrics tooltip helper',
        description: 'Safe UI helper update.',
        files: [
          {
            path: 'apps/desktop/src/lib/format.ts',
            content: 'export const fmt = (n: number) => `${n}`;',
            additions: 1,
            deletions: 0,
          },
        ],
        checkRuns: [
          { name: 'lint', status: 'completed', conclusion: 'success' },
          { name: 'test', status: 'completed', conclusion: 'success' },
        ],
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = createRes.json().changeset as {
      id: string;
      branchName: string;
      headSha: string;
      prNumber: number;
      status: string;
    };
    expect(created.branchName.startsWith('ai/')).toBe(true);
    expect(created.status).toBe('PENDING_ADMIN_APPROVAL');

    // Member -> 403 on approve, request-changes, reject
    const memberApprove = await app.inject({
      method: 'POST',
      url: `/api/changesets/${created.id}/approve`,
      headers: { authorization: `Bearer ${member.accessToken}` },
      payload: { expectedHeadSha: created.headSha },
    });
    expect(memberApprove.statusCode).toBe(403);

    const memberRequestChanges = await app.inject({
      method: 'POST',
      url: `/api/changesets/${created.id}/request-changes`,
      headers: { authorization: `Bearer ${member.accessToken}` },
      payload: { comment: 'Please tweak formatting.' },
    });
    expect(memberRequestChanges.statusCode).toBe(403);

    const memberReject = await app.inject({
      method: 'POST',
      url: `/api/changesets/${created.id}/reject`,
      headers: { authorization: `Bearer ${member.accessToken}` },
      payload: { comment: 'Not needed.' },
    });
    expect(memberReject.statusCode).toBe(403);

    // Wrong expectedHeadSha -> 409 HEAD_SHA_MISMATCH
    const mismatchRes = await app.inject({
      method: 'POST',
      url: `/api/changesets/${created.id}/approve`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
      payload: { expectedHeadSha: '0000000000000000000000000000000000000000' },
    });
    expect(mismatchRes.statusCode).toBe(409);
    expect(mismatchRes.json().code).toBe('HEAD_SHA_MISMATCH');

    // Request changes -> CHANGES_REQUESTED + PR comment + approval_events
    const reqChangesRes = await app.inject({
      method: 'POST',
      url: `/api/changesets/${created.id}/request-changes`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
      payload: { comment: 'Agrega manejo de valores NaN.' },
    });
    expect(reqChangesRes.statusCode).toBe(200);
    expect(reqChangesRes.json().changeset.status).toBe('CHANGES_REQUESTED');
    expect(github.commentCalls).toHaveLength(1);

    // Push to main flags needsRebase -> 409 NEEDS_REBASE
    const pushMainRaw = JSON.stringify({
      ref: 'refs/heads/main',
      repository: { full_name: 'rocketquee/Quetzalc-atl' },
    });
    await app.inject({
      method: 'POST',
      url: '/api/webhooks/github',
      headers: {
        'content-type': 'application/json',
        'x-hub-signature-256': computeGitHubSignature(pushMainRaw, secret),
        'x-github-delivery': 'deliv-push-main-1',
        'x-github-event': 'push',
      },
      payload: pushMainRaw,
    });
    const rebaseBlocked = await app.inject({
      method: 'POST',
      url: `/api/changesets/${created.id}/approve`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
      payload: { expectedHeadSha: created.headSha },
    });
    expect(rebaseBlocked.statusCode).toBe(409);
    expect(rebaseBlocked.json().code).toBe('NEEDS_REBASE');

    // Clear needsRebase and approve -> MERGED with expectedHeadSha
    await store.updateChangeSet(created.id, { needsRebase: false });
    const approveRes = await app.inject({
      method: 'POST',
      url: `/api/changesets/${created.id}/approve`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
      payload: { expectedHeadSha: created.headSha, comment: 'LGTM' },
    });
    expect(approveRes.statusCode).toBe(200);
    expect(approveRes.json().changeset.status).toBe('MERGED');
    expect(github.mergeCalls).toEqual([
      { prNumber: created.prNumber, expectedHeadSha: created.headSha },
    ]);
    expect(approveRes.json().changeset.approvalEvents).toHaveLength(2);

    // Second ChangeSet rejected -> closes PR + REJECTED
    const createSecond = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/changesets`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
      payload: {
        title: 'Discard draft proposal',
        files: [
          {
            path: 'apps/desktop/src/lib/unused.ts',
            content: 'export const u = 1;',
            additions: 1,
            deletions: 0,
          },
        ],
        checkRuns: [
          { name: 'lint', status: 'completed', conclusion: 'success' },
        ],
      },
    });
    const second = createSecond.json().changeset as {
      id: string;
      prNumber: number;
    };
    const rejectRes = await app.inject({
      method: 'POST',
      url: `/api/changesets/${second.id}/reject`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
      payload: { comment: 'Fuera de alcance.' },
    });
    expect(rejectRes.statusCode).toBe(200);
    expect(rejectRes.json().changeset.status).toBe('REJECTED');
    expect(github.closeCalls).toEqual([{ prNumber: second.prNumber }]);

    await app.close();
  });
});
