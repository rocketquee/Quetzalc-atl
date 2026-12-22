import type { FastifyInstance } from 'fastify';
import type { MultiAIRouter } from '@quetzalcoatl/ai-gateway';
import type { EnvelopeCipher } from '@quetzalcoatl/crypto';
import type { JobQueueHandle } from '@quetzalcoatl/db';
import type { AppConfig } from '../config.js';
import { runChangeSetAudit } from '../modules/audit/pipeline.js';
import type { GitHubGateway } from '../modules/github/client.js';
import { verifyGitHubWebhookSignature } from '../modules/github/webhook.js';
import type { DataStore } from '../store/types.js';

interface GitHubWebhookPayload {
  action?: string;
  ref?: string;
  repository?: { full_name?: string };
  pull_request?: {
    number?: number;
    head?: { sha?: string; ref?: string };
  };
  check_run?: {
    head_sha?: string;
    pull_requests?: Array<{ number?: number }>;
  };
  check_suite?: {
    head_sha?: string;
    head_branch?: string;
    pull_requests?: Array<{ number?: number }>;
  };
}

export async function registerWebhookRoutes(
  app: FastifyInstance,
  deps: {
    store: DataStore;
    config: AppConfig;
    github: GitHubGateway;
    router: MultiAIRouter;
    cipher: EnvelopeCipher;
    jobQueue: JobQueueHandle | null;
  },
) {
  const { store, config, github, router, cipher, jobQueue } = deps;

  async function scheduleAudit(
    workspaceId: string,
    changesetId: string,
    headSha: string,
  ) {
    if (jobQueue) {
      await jobQueue.enqueueAuditChangeset({
        workspaceId,
        changesetId,
        headSha,
      });
      return 'queued' as const;
    }
    await runChangeSetAudit({ store, github, router, cipher, changesetId });
    return 'completed' as const;
  }

  await app.register(async (scoped) => {
    scoped.addContentTypeParser(
      'application/json',
      { parseAs: 'buffer' },
      (_req, body, done) => {
        done(null, body);
      },
    );

    scoped.post('/api/webhooks/github', async (request, reply) => {
      if (!config.githubWebhookSecret) {
        return reply.code(503).send({
          error:
            'GITHUB_WEBHOOK_SECRET no está configurado en el servidor API.',
        });
      }

      const rawBody = Buffer.isBuffer(request.body)
        ? request.body
        : Buffer.from(
            typeof request.body === 'string'
              ? request.body
              : JSON.stringify(request.body ?? {}),
            'utf8',
          );

      const sigHeader = request.headers['x-hub-signature-256'];
      const signature = Array.isArray(sigHeader) ? sigHeader[0] : sigHeader;
      if (
        !verifyGitHubWebhookSignature(
          rawBody,
          signature,
          config.githubWebhookSecret,
        )
      ) {
        return reply
          .code(401)
          .send({ error: 'Firma HMAC-SHA256 de webhook inválida' });
      }

      const deliveryHeader = request.headers['x-github-delivery'];
      const deliveryId = Array.isArray(deliveryHeader)
        ? deliveryHeader[0]
        : deliveryHeader;
      if (!deliveryId || deliveryId.trim().length === 0) {
        return reply
          .code(400)
          .send({ error: 'Header X-GitHub-Delivery requerido' });
      }

      const eventHeader = request.headers['x-github-event'];
      const event =
        (Array.isArray(eventHeader) ? eventHeader[0] : eventHeader) ??
        'unknown';

      const isNew = await store.recordWebhookDelivery(deliveryId, event);
      if (!isNew) {
        return reply.code(200).send({ ok: true, duplicate: true, event });
      }

      let payload: GitHubWebhookPayload;
      try {
        payload = JSON.parse(rawBody.toString('utf8')) as GitHubWebhookPayload;
      } catch {
        return reply.code(400).send({ error: 'JSON de webhook inválido' });
      }

      const repoFullName = payload.repository?.full_name ?? '';

      if (
        event === 'pull_request' &&
        (payload.action === 'opened' ||
          payload.action === 'synchronize' ||
          payload.action === 'reopened')
      ) {
        const prNumber = payload.pull_request?.number;
        const headSha = payload.pull_request?.head?.sha;
        const headRef = payload.pull_request?.head?.ref;

        let target =
          repoFullName && prNumber
            ? await store.findChangeSetByPr(repoFullName, prNumber)
            : null;
        if (!target && headRef) {
          target = await store.findChangeSetByBranch(headRef);
        }

        if (target && headSha) {
          await store.updateChangeSet(target.id, {
            headSha,
            prNumber: prNumber ?? target.prNumber,
            status: 'AUDITING',
          });
          const mode = await scheduleAudit(
            target.workspaceId,
            target.id,
            headSha,
          );
          return reply.code(200).send({
            ok: true,
            duplicate: false,
            event,
            changesetId: target.id,
            auditMode: mode,
          });
        }
      }

      if (
        (event === 'check_run' || event === 'check_suite') &&
        payload.action === 'completed'
      ) {
        const prList =
          event === 'check_run'
            ? (payload.check_run?.pull_requests ?? [])
            : (payload.check_suite?.pull_requests ?? []);
        const prNumber = prList[0]?.number;
        const branchRef = payload.check_suite?.head_branch;

        let target =
          repoFullName && prNumber
            ? await store.findChangeSetByPr(repoFullName, prNumber)
            : null;
        if (!target && branchRef) {
          target = await store.findChangeSetByBranch(branchRef);
        }

        if (target) {
          const mode = await scheduleAudit(
            target.workspaceId,
            target.id,
            target.headSha,
          );
          return reply.code(200).send({
            ok: true,
            duplicate: false,
            event,
            changesetId: target.id,
            auditMode: mode,
          });
        }
      }

      if (event === 'push' && payload.ref === 'refs/heads/main' && repoFullName) {
        const defaultWs = await store.getDefaultWorkspace();
        const openChangesets = await store.listChangeSets(defaultWs.id);
        let flagged = 0;
        for (const cs of openChangesets) {
          if (
            cs.repoFullName === repoFullName &&
            cs.status !== 'MERGED' &&
            cs.status !== 'REJECTED'
          ) {
            await store.updateChangeSet(cs.id, { needsRebase: true });
            flagged += 1;
          }
        }
        return reply.code(200).send({
          ok: true,
          duplicate: false,
          event,
          flaggedNeedsRebase: flagged,
        });
      }

      return reply.code(200).send({ ok: true, duplicate: false, event });
    });
  });
}
