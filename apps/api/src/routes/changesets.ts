import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import {
  ApproveChangeSetRequestSchema,
  CreateChangeSetRequestSchema,
  RejectChangeSetRequestSchema,
  RequestChangesChangeSetRequestSchema,
} from '@quetzalcoatl/contracts';
import type { MultiAIRouter } from '@quetzalcoatl/ai-gateway';
import type { EnvelopeCipher } from '@quetzalcoatl/crypto';
import type { JobQueueHandle } from '@quetzalcoatl/db';
import { authenticateRequest, requireWorkspaceRole } from '../auth/rbac.js';
import type { AppConfig } from '../config.js';
import { runChangeSetAudit } from '../modules/audit/pipeline.js';
import {
  GitHubConflictError,
  type GitHubGateway,
} from '../modules/github/client.js';
import type { DataStore } from '../store/types.js';

function slugifyBranchSegment(title: string): string {
  const cleaned = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28);
  return cleaned.length > 0 ? cleaned : 'proposal';
}

export async function registerChangeSetRoutes(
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

  app.get('/api/workspaces/:workspaceId/changesets', async (request, reply) => {
    const auth = await authenticateRequest(
      request,
      reply,
      store,
      config.jwtSecret,
    );
    if (!auth) return;
    const { workspaceId } = request.params as { workspaceId: string };
    const role = await requireWorkspaceRole(reply, store, workspaceId, auth.userId, [
      'owner',
      'admin',
      'member',
    ]);
    if (!role) return;

    const changesets = await store.listChangeSets(workspaceId);
    return reply.send({ changesets });
  });

  app.post('/api/workspaces/:workspaceId/changesets', async (request, reply) => {
    const auth = await authenticateRequest(
      request,
      reply,
      store,
      config.jwtSecret,
    );
    if (!auth) return;
    const { workspaceId } = request.params as { workspaceId: string };
    const role = await requireWorkspaceRole(reply, store, workspaceId, auth.userId, [
      'owner',
      'admin',
      'member',
    ]);
    if (!role) return;

    const parsed = CreateChangeSetRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: 'Payload inválido', details: parsed.error.flatten() });
    }

    const shortId = randomUUID().slice(0, 8);
    const branchName = `ai/${slugifyBranchSegment(parsed.data.title)}-${shortId}`;
    const repoFullName =
      parsed.data.repoFullName ?? 'rocketquee/Quetzalc-atl';
    const installationId =
      parsed.data.installationId ??
      config.githubDefaultInstallationId ??
      'local-sim';

    const commitResult = await github.createBranchAndCommit({
      repoFullName,
      installationId,
      baseBranch: parsed.data.baseBranch,
      branchName,
      commitMessage: `feat(ai): ${parsed.data.title}`,
      files: parsed.data.files.map((f) => ({
        path: f.path,
        content: f.content ?? '',
      })),
    });

    const prResult = await github.openPullRequest({
      repoFullName,
      installationId,
      headBranch: branchName,
      baseBranch: parsed.data.baseBranch,
      title: parsed.data.title,
      body:
        parsed.data.description ||
        `Propuesta generada por Quetzalcóatl en rama \`${branchName}\`. Requiere auditoría y aprobación del Admin.`,
    });

    const context = await store.getActiveContext(workspaceId);
    const diffContent =
      parsed.data.diffContent ??
      parsed.data.files
        .map((f) => {
          const lines =
            f.diffLines?.map(
              (l) => `${l.type === 'add' ? '+' : l.type === 'del' ? '-' : ' '} ${l.text}`,
            ) ?? (f.content ? f.content.split('\n').map((l) => `+ ${l}`) : []);
          return `--- ${f.path}\n${lines.join('\n')}`;
        })
        .join('\n');

    let created = await store.createChangeSet({
      workspaceId,
      authorUserId: auth.userId,
      title: parsed.data.title,
      description: parsed.data.description,
      branchName,
      repoFullName,
      installationId,
      prNumber: prResult.prNumber,
      prUrl: prResult.prUrl,
      headSha: commitResult.headSha,
      baseContextVersionId: context.contextVersionId,
      status: parsed.data.triggerAudit ? 'AUDITING' : 'DRAFT',
      files: parsed.data.files,
      diffContent,
    });

    if (parsed.data.triggerAudit) {
      if (jobQueue && !parsed.data.checkRuns) {
        await jobQueue.enqueueAuditChangeset({
          workspaceId,
          changesetId: created.id,
          headSha: created.headSha,
        });
      } else {
        const audited = await runChangeSetAudit({
          store,
          github,
          router,
          cipher,
          changesetId: created.id,
          overrideCheckRuns: parsed.data.checkRuns,
        });
        created = audited.changeset;
      }
    }

    return reply.code(201).send({
      changeset: created,
      simulatedGitHub: commitResult.simulated || prResult.simulated,
    });
  });

  app.post('/api/changesets/:id/audit', async (request, reply) => {
    const auth = await authenticateRequest(
      request,
      reply,
      store,
      config.jwtSecret,
    );
    if (!auth) return;
    const { id } = request.params as { id: string };
    const existing = await store.getChangeSetById(id);
    if (!existing) {
      return reply.code(404).send({ error: 'ChangeSet no encontrado' });
    }
    const role = await requireWorkspaceRole(
      reply,
      store,
      existing.workspaceId,
      auth.userId,
      ['owner', 'admin', 'member'],
    );
    if (!role) return;

    const result = await runChangeSetAudit({
      store,
      github,
      router,
      cipher,
      changesetId: existing.id,
    });
    return reply.send({ changeset: result.changeset, report: result.report });
  });

  app.post('/api/changesets/:id/approve', async (request, reply) => {
    const auth = await authenticateRequest(
      request,
      reply,
      store,
      config.jwtSecret,
    );
    if (!auth) return;
    const { id } = request.params as { id: string };
    const existing = await store.getChangeSetById(id);
    if (!existing) {
      return reply.code(404).send({ error: 'ChangeSet no encontrado' });
    }

    const role = await requireWorkspaceRole(
      reply,
      store,
      existing.workspaceId,
      auth.userId,
      ['owner', 'admin'],
    );
    if (!role) return;

    const parsed = ApproveChangeSetRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: 'Payload inválido', details: parsed.error.flatten() });
    }

    if (
      existing.status === 'BLOCKED' ||
      existing.status === 'MERGED' ||
      existing.status === 'REJECTED'
    ) {
      return reply.code(409).send({
        error: `No se puede aprobar un ChangeSet en estado ${existing.status}.`,
        code: 'INVALID_STATUS',
        status: existing.status,
      });
    }

    if (existing.needsRebase) {
      return reply.code(409).send({
        error:
          'main avanzó desde la última auditoría. Realiza rebase y vuelve a auditar antes de fusionar.',
        code: 'NEEDS_REBASE',
      });
    }

    const latestAudit = existing.latestAudit;
    if (
      !latestAudit ||
      parsed.data.expectedHeadSha !== existing.headSha ||
      parsed.data.expectedHeadSha !== latestAudit.headSha
    ) {
      return reply.code(409).send({
        error:
          'El commit head cambió después de la última auditoría (protección anti-TOCTOU). Re-audita antes de aprobar.',
        code: 'HEAD_SHA_MISMATCH',
        expectedHeadSha: parsed.data.expectedHeadSha,
        currentHeadSha: existing.headSha,
        auditedHeadSha: latestAudit?.headSha ?? null,
      });
    }

    if (existing.repoFullName && existing.installationId && existing.prNumber) {
      try {
        await github.mergePullRequest({
          repoFullName: existing.repoFullName,
          installationId: existing.installationId,
          prNumber: existing.prNumber,
          expectedHeadSha: parsed.data.expectedHeadSha,
          commitTitle: `${existing.title} (#${existing.prNumber})`,
          mergeMethod: parsed.data.mergeMethod,
        });
      } catch (err) {
        if (err instanceof GitHubConflictError) {
          return reply.code(409).send({
            error: err.message,
            code: 'GITHUB_HEAD_CONFLICT',
          });
        }
        throw err;
      }
    }

    const approvalEvent = await store.createApprovalEvent({
      changesetId: existing.id,
      actorUserId: auth.userId,
      action: 'approve_merge',
      comment: parsed.data.comment ?? null,
      expectedHeadSha: parsed.data.expectedHeadSha,
    });

    const updated = await store.updateChangeSet(existing.id, {
      status: 'MERGED',
    });
    return reply.send({ changeset: updated, approvalEvent });
  });

  app.post('/api/changesets/:id/request-changes', async (request, reply) => {
    const auth = await authenticateRequest(
      request,
      reply,
      store,
      config.jwtSecret,
    );
    if (!auth) return;
    const { id } = request.params as { id: string };
    const existing = await store.getChangeSetById(id);
    if (!existing) {
      return reply.code(404).send({ error: 'ChangeSet no encontrado' });
    }

    const role = await requireWorkspaceRole(
      reply,
      store,
      existing.workspaceId,
      auth.userId,
      ['owner', 'admin'],
    );
    if (!role) return;

    const parsed = RequestChangesChangeSetRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: 'Payload inválido', details: parsed.error.flatten() });
    }

    if (existing.repoFullName && existing.installationId && existing.prNumber) {
      await github.commentOnPullRequest({
        repoFullName: existing.repoFullName,
        installationId: existing.installationId,
        prNumber: existing.prNumber,
        body: `### Ajustes solicitados desde Quetzalcóatl\n\n${parsed.data.comment}`,
      });
    }

    const approvalEvent = await store.createApprovalEvent({
      changesetId: existing.id,
      actorUserId: auth.userId,
      action: 'request_changes',
      comment: parsed.data.comment,
      expectedHeadSha: existing.headSha,
    });

    const updated = await store.updateChangeSet(existing.id, {
      status: 'CHANGES_REQUESTED',
    });
    return reply.send({ changeset: updated, approvalEvent });
  });

  app.post('/api/changesets/:id/reject', async (request, reply) => {
    const auth = await authenticateRequest(
      request,
      reply,
      store,
      config.jwtSecret,
    );
    if (!auth) return;
    const { id } = request.params as { id: string };
    const existing = await store.getChangeSetById(id);
    if (!existing) {
      return reply.code(404).send({ error: 'ChangeSet no encontrado' });
    }

    const role = await requireWorkspaceRole(
      reply,
      store,
      existing.workspaceId,
      auth.userId,
      ['owner', 'admin'],
    );
    if (!role) return;

    const parsed = RejectChangeSetRequestSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: 'Payload inválido', details: parsed.error.flatten() });
    }

    if (existing.repoFullName && existing.installationId && existing.prNumber) {
      if (parsed.data.comment) {
        await github.commentOnPullRequest({
          repoFullName: existing.repoFullName,
          installationId: existing.installationId,
          prNumber: existing.prNumber,
          body: `### ChangeSet rechazado desde Quetzalcóatl\n\n${parsed.data.comment}`,
        });
      }
      await github.closePullRequest({
        repoFullName: existing.repoFullName,
        installationId: existing.installationId,
        prNumber: existing.prNumber,
      });
    }

    const approvalEvent = await store.createApprovalEvent({
      changesetId: existing.id,
      actorUserId: auth.userId,
      action: 'reject',
      comment: parsed.data.comment ?? null,
      expectedHeadSha: existing.headSha,
    });

    const updated = await store.updateChangeSet(existing.id, {
      status: 'REJECTED',
    });
    return reply.send({ changeset: updated, approvalEvent });
  });
}
