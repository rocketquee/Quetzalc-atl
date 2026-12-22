import { randomUUID } from 'node:crypto';
import { getTableName, type SQL } from 'drizzle-orm';
import { PgDialect, type PgTable } from 'drizzle-orm/pg-core';
import { describe, expect, it, vi } from 'vitest';
import {
  DecisionRecordSchema,
  PromptHistoryEntrySchema,
  WorkspaceWarningSchema,
} from '@quetzalcoatl/contracts';
import type {
  decisions,
  promptHistory,
  warnings,
  QuetzalcoatlDb,
} from '@quetzalcoatl/db';
import { buildApp } from './app.js';
import { signAccessToken } from './auth/jwt.js';
import { loadConfig } from './config.js';
import { PostgresDataStore } from './store/postgres-store.js';

type WarningRow = typeof warnings.$inferSelect;
type DecisionRow = typeof decisions.$inferSelect;
type PromptRow = typeof promptHistory.$inferSelect;

type TableRowMap = {
  warnings: WarningRow;
  decisions: DecisionRow;
  prompt_history: PromptRow;
};

const dialect = new PgDialect();

function createFakeGovernanceDb() {
  const warningRows: WarningRow[] = [];
  const decisionRows: DecisionRow[] = [];
  const promptRows: PromptRow[] = [];
  let clock = Date.parse('2026-12-22T00:00:00.000Z');
  const transactionSpy = vi.fn<() => void>();

  const nextDate = () => {
    clock += 1000;
    return new Date(clock);
  };

  function getBucket(tableName: string): Array<Record<string, unknown>> {
    if (tableName === 'warnings') {
      return warningRows as unknown as Array<Record<string, unknown>>;
    }
    if (tableName === 'decisions') {
      return decisionRows as unknown as Array<Record<string, unknown>>;
    }
    if (tableName === 'prompt_history') {
      return promptRows as unknown as Array<Record<string, unknown>>;
    }
    throw new Error(`Unexpected table in fake db: ${tableName}`);
  }

  function snakeToCamel(col: string): string {
    return col.replace(/_([a-z])/g, (_, ch: string) => ch.toUpperCase());
  }

  function filterRows(
    rows: Array<Record<string, unknown>>,
    expr: SQL | undefined,
  ): Array<Record<string, unknown>> {
    if (!expr) return [...rows];
    const query = dialect.sqlToQuery(expr);
    const clauses = [...query.sql.matchAll(/"([a-z_]+)"\."([a-z_]+)"\s*=\s*\$(\d+)/g)];
    return rows.filter((row) =>
      clauses.every((match) => {
        const colName = match[2];
        const paramIdx = Number(match[3]) - 1;
        if (!colName) return true;
        return row[snakeToCamel(colName)] === query.params[paramIdx];
      }),
    );
  }

  function sortRows(
    rows: Array<Record<string, unknown>>,
    orderExpr: SQL | undefined,
  ): Array<Record<string, unknown>> {
    if (!orderExpr) return rows;
    const query = dialect.sqlToQuery(orderExpr);
    const match = /"([a-z_]+)"\s+(asc|desc)/i.exec(query.sql);
    if (!match?.[1]) return rows;
    const key = snakeToCamel(match[1]);
    const dir = match[2]?.toLowerCase() === 'desc' ? -1 : 1;
    return [...rows].sort((a, b) => {
      const av = a[key];
      const bv = b[key];
      if (av instanceof Date && bv instanceof Date) {
        return (av.getTime() - bv.getTime()) * dir;
      }
      return String(av ?? '').localeCompare(String(bv ?? '')) * dir;
    });
  }

  function projectRows(
    rows: Array<Record<string, unknown>>,
    shape?: Record<string, unknown>,
  ) {
    if (!shape) return rows;
    const keys = Object.keys(shape);
    return rows.map((row) => {
      const out: Record<string, unknown> = {};
      for (const k of keys) out[k] = row[k];
      return out;
    });
  }

  function makeTx() {
    return {
      select(shape?: Record<string, unknown>) {
        return {
          from(table: PgTable) {
            const tableName = getTableName(table);
            let whereExpr: SQL | undefined;
            let orderExpr: SQL | undefined;
            let limitCount: number | undefined;

            const execute = () => {
              let result = filterRows(getBucket(tableName), whereExpr);
              result = sortRows(result, orderExpr);
              if (limitCount !== undefined) {
                result = result.slice(0, limitCount);
              }
              return Promise.resolve(projectRows(result, shape));
            };

            const builder = {
              where(expr: SQL) {
                whereExpr = expr;
                return builder;
              },
              orderBy(expr: SQL) {
                orderExpr = expr;
                return builder;
              },
              limit(count: number) {
                limitCount = count;
                return execute();
              },
              then<TResult1 = unknown, TResult2 = never>(
                onfulfilled?:
                  | ((value: Array<Record<string, unknown>>) => TResult1 | PromiseLike<TResult1>)
                  | null,
                onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
              ) {
                return execute().then(onfulfilled, onrejected);
              },
            };
            return builder;
          },
        };
      },
      insert(table: PgTable) {
        const tableName = getTableName(table);
        return {
          values(input: Record<string, unknown>) {
            return {
              returning() {
                const now = nextDate();
                let inserted: Record<string, unknown>;
                if (tableName === 'warnings') {
                  const row: WarningRow = {
                    id: randomUUID(),
                    workspaceId: String(input.workspaceId),
                    severity: String(input.severity ?? 'warning'),
                    category: String(input.category ?? 'protected_path'),
                    title: String(input.title),
                    description: String(input.description ?? ''),
                    status: String(input.status ?? 'open'),
                    affectedFiles: (input.affectedFiles as string[]) ?? [],
                    changesetId: (input.changesetId as string | null) ?? null,
                    reviewedByUserId: null,
                    reviewedAt: null,
                    createdAt: now,
                  };
                  warningRows.push(row);
                  inserted = row as unknown as Record<string, unknown>;
                } else if (tableName === 'decisions') {
                  const row: DecisionRow = {
                    id: randomUUID(),
                    workspaceId: String(input.workspaceId),
                    code: String(input.code),
                    title: String(input.title),
                    summary: String(input.summary),
                    impact: String(input.impact ?? 'medium'),
                    status: String(input.status ?? 'proposed'),
                    affectedFiles: (input.affectedFiles as string[]) ?? [],
                    changesetId: (input.changesetId as string | null) ?? null,
                    prUrl: (input.prUrl as string | null) ?? null,
                    authorUserId: String(input.authorUserId),
                    createdAt: now,
                  };
                  decisionRows.push(row);
                  inserted = row as unknown as Record<string, unknown>;
                } else if (tableName === 'prompt_history') {
                  const row: PromptRow = {
                    id: randomUUID(),
                    workspaceId: String(input.workspaceId),
                    userId: String(input.userId),
                    brief: String(input.brief),
                    taskType: String(input.taskType),
                    targetAi: String(input.targetAi),
                    contextVersionId: String(input.contextVersionId),
                    attachments:
                      (input.attachments as PromptRow['attachments']) ?? [],
                    generatedPrompt: String(input.generatedPrompt),
                    engine: String(input.engine ?? 'deterministic_template'),
                    createdAt: now,
                  };
                  promptRows.push(row);
                  inserted = row as unknown as Record<string, unknown>;
                } else {
                  throw new Error(`Unexpected insert table: ${tableName}`);
                }
                return Promise.resolve([inserted]);
              },
            };
          },
        };
      },
      update(table: PgTable) {
        const tableName = getTableName(table);
        return {
          set(patch: Record<string, unknown>) {
            return {
              where(expr: SQL) {
                return {
                  returning() {
                    const matched = filterRows(getBucket(tableName), expr);
                    for (const row of matched) {
                      Object.assign(row, patch);
                    }
                    return Promise.resolve(matched);
                  },
                };
              },
            };
          },
        };
      },
    };
  }

  const executor = {
    ...makeTx(),
    async transaction<T>(cb: (tx: ReturnType<typeof makeTx>) => Promise<T>): Promise<T> {
      transactionSpy();
      return cb(makeTx());
    },
  };

  return {
    db: executor as unknown as QuetzalcoatlDb,
    tables: { warningRows, decisionRows, promptRows } satisfies Record<
      string,
      Array<TableRowMap[keyof TableRowMap]>
    >,
    transactionSpy,
  };
}

describe('PostgresDataStore governance & prompt history persistence', () => {
  it('does not retain in-memory caches for warnings, decisions, or prompt history', () => {
    const fake = createFakeGovernanceDb();
    const store = new PostgresDataStore('postgres://unused', { db: fake.db });

    expect('warningsCache' in store).toBe(false);
    expect('decisionsCache' in store).toBe(false);
    expect('promptHistoryCache' in store).toBe(false);
  });

  it('persists warnings round-trip and enforces WorkspaceWarningSchema', async () => {
    const fake = createFakeGovernanceDb();
    const store = new PostgresDataStore('postgres://unused', { db: fake.db });
    const workspaceId = randomUUID();
    const otherWorkspaceId = randomUUID();
    const reviewerId = randomUUID();

    const created = await store.createWarning({
      workspaceId,
      severity: 'critical',
      category: 'protected_path',
      title: 'Cambio en packages/crypto',
      description: 'Se modificó el módulo de cifrado BYOK.',
      affectedFiles: ['packages/crypto/src/envelope.ts'],
      changesetId: 'CS-201',
    });
    const parsedCreated = WorkspaceWarningSchema.parse(created);
    expect(parsedCreated.status).toBe('open');
    expect(fake.tables.warningRows).toHaveLength(1);

    const fetched = await store.getWarningById(workspaceId, created.id);
    expect(fetched?.id).toBe(created.id);
    expect(await store.getWarningById(otherWorkspaceId, created.id)).toBeNull();

    const list = await store.listWarnings(workspaceId);
    expect(list).toHaveLength(1);
    expect(WorkspaceWarningSchema.parse(list[0]).title).toBe(
      'Cambio en packages/crypto',
    );

    const reviewed = await store.reviewWarning(workspaceId, created.id, reviewerId);
    expect(reviewed).not.toBeNull();
    const parsedReviewed = WorkspaceWarningSchema.parse(reviewed);
    expect(parsedReviewed.status).toBe('reviewed');
    expect(parsedReviewed.reviewedByUserId).toBe(reviewerId);
    expect(parsedReviewed.reviewedAt).toBeTruthy();

    expect(
      await store.reviewWarning(workspaceId, randomUUID(), reviewerId),
    ).toBeNull();
  });

  it('computes ADR sequence numbers inside a transaction handling gaps', async () => {
    const fake = createFakeGovernanceDb();
    const workspaceId = randomUUID();
    const authorId = randomUUID();
    fake.tables.decisionRows.push(
      {
        id: randomUUID(),
        workspaceId,
        code: 'ADR-001',
        title: 'Base architecture',
        summary: 'Tauri v2 desktop app.',
        impact: 'high',
        status: 'approved',
        affectedFiles: [],
        changesetId: null,
        prUrl: null,
        authorUserId: authorId,
        createdAt: new Date('2026-12-20T00:00:00.000Z'),
      },
      {
        id: randomUUID(),
        workspaceId,
        code: 'ADR-007',
        title: 'Invitations',
        summary: 'QTZ-XXXX-XXXX code format.',
        impact: 'medium',
        status: 'approved',
        affectedFiles: [],
        changesetId: 'CS-101',
        prUrl: null,
        authorUserId: authorId,
        createdAt: new Date('2026-12-21T00:00:00.000Z'),
      },
    );

    const store = new PostgresDataStore('postgres://unused', { db: fake.db });
    const created = await store.createDecision({
      workspaceId,
      title: 'SQL persistence for governance',
      summary: 'Persist warnings, ADRs, and prompts in PostgreSQL.',
      impact: 'medium',
      status: 'approved',
      affectedFiles: ['packages/db/src/schema.ts'],
      changesetId: 'CS-108',
      prUrl: 'https://github.com/rocketquee/Quetzalc-atl/pull/12',
      authorUserId: authorId,
    });

    expect(fake.transactionSpy).toHaveBeenCalledTimes(1);
    const parsed = DecisionRecordSchema.parse(created);
    expect(parsed.code).toBe('ADR-008');

    const listed = await store.listDecisions(workspaceId);
    expect(listed).toHaveLength(3);
    expect(listed[0]?.code).toBe('ADR-008');
  });

  it('persists prompt history ordered descending, capped at 25, isolated per workspace/user', async () => {
    const fake = createFakeGovernanceDb();
    const store = new PostgresDataStore('postgres://unused', { db: fake.db });
    const workspaceId = randomUUID();
    const otherWorkspaceId = randomUUID();
    const userA = randomUUID();
    const userB = randomUUID();

    for (let i = 1; i <= 28; i += 1) {
      const saved = await store.savePromptHistory({
        workspaceId,
        userId: userA,
        brief: `Prompt #${i}`,
        taskType: 'code',
        targetAi: 'claude',
        contextVersionId: 'v0.2.0-phase1',
        attachments: [{ kind: 'file', ref: 'CONTEXT.md', label: 'CONTEXT.md' }],
        generatedPrompt: `Generated prompt body #${i}`,
        engine: 'deterministic_template',
      });
      PromptHistoryEntrySchema.parse(saved);
    }

    await store.savePromptHistory({
      workspaceId,
      userId: userB,
      brief: 'Other user prompt',
      taskType: 'audit',
      targetAi: 'gpt',
      contextVersionId: 'v0.2.0-phase1',
      attachments: [],
      generatedPrompt: 'Other user body',
      engine: 'deterministic_template',
    });
    await store.savePromptHistory({
      workspaceId: otherWorkspaceId,
      userId: userA,
      brief: 'Other workspace prompt',
      taskType: 'docs',
      targetAi: 'gemini',
      contextVersionId: 'v0.2.0-phase1',
      attachments: [],
      generatedPrompt: 'Other workspace body',
      engine: 'deterministic_template',
    });

    const historyA = await store.listPromptHistory(workspaceId, userA);
    expect(historyA).toHaveLength(25);
    expect(historyA[0]?.brief).toBe('Prompt #28');
    expect(historyA[24]?.brief).toBe('Prompt #4');
    for (const entry of historyA) {
      PromptHistoryEntrySchema.parse(entry);
    }

    const historyB = await store.listPromptHistory(workspaceId, userB);
    expect(historyB).toHaveLength(1);
    expect(historyB[0]?.brief).toBe('Other user prompt');
  });

  it('serves governance and prompt HTTP routes end-to-end with PostgresDataStore', async () => {
    const fake = createFakeGovernanceDb();
    const store = new PostgresDataStore('postgres://unused', { db: fake.db });
    const workspaceId = randomUUID();
    const ownerId = randomUUID();
    const memberId = randomUUID();
    const ownerSessionId = randomUUID();
    const memberSessionId = randomUUID();

    vi.spyOn(store, 'isSessionActive').mockResolvedValue(true);
    vi.spyOn(store, 'getActiveMembership').mockImplementation(
      async (wsId, userId) => {
        if (wsId !== workspaceId) return null;
        if (userId === ownerId) {
          return {
            workspaceId,
            workspaceName: 'Quetzalcóatl Core',
            workspaceSlug: 'quetzalcoatl-core',
            role: 'owner',
            status: 'active',
          };
        }
        if (userId === memberId) {
          return {
            workspaceId,
            workspaceName: 'Quetzalcóatl Core',
            workspaceSlug: 'quetzalcoatl-core',
            role: 'member',
            status: 'active',
          };
        }
        return null;
      },
    );
    vi.spyOn(store, 'getActiveContext').mockResolvedValue({
      contextVersionId: 'v0.2.0-phase1',
      commitSha: null,
      rawContent: '# CONTEXT',
      updatedAt: new Date().toISOString(),
      isActive: true,
      protectedPaths: ['.env', 'packages/crypto/**'],
    });
    vi.spyOn(store, 'listProviderKeys').mockResolvedValue([]);

    const warning = await store.createWarning({
      workspaceId,
      severity: 'critical',
      category: 'protected_path',
      title: 'Protected path touched',
      description: 'Needs owner review.',
      affectedFiles: ['packages/crypto/src/envelope.ts'],
      changesetId: 'CS-300',
    });

    const config = loadConfig({ NODE_ENV: 'test', ALLOW_DEV_AUTH: 'true' });
    const { app } = await buildApp({ config, store, enablePgBoss: false });

    const ownerToken = signAccessToken(
      {
        sub: ownerId,
        sid: ownerSessionId,
        email: 'owner@pg.test',
        provider: 'google',
      },
      config.jwtSecret,
    );
    const memberToken = signAccessToken(
      {
        sub: memberId,
        sid: memberSessionId,
        email: 'member@pg.test',
        provider: 'google',
      },
      config.jwtSecret,
    );

    const memberBlock = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/governance/warnings/${warning.id}/review`,
      headers: { authorization: `Bearer ${memberToken}` },
    });
    expect(memberBlock.statusCode).toBe(403);

    const ownerReview = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/governance/warnings/${warning.id}/review`,
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    expect(ownerReview.statusCode).toBe(200);
    expect(WorkspaceWarningSchema.parse(ownerReview.json().warning).status).toBe(
      'reviewed',
    );

    const createAdr = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/governance/decisions`,
      headers: { authorization: `Bearer ${memberToken}` },
      payload: {
        title: 'Member proposal downgraded to proposed',
        summary: 'Verify RBAC status downgrade against SQL store.',
        impact: 'low',
        status: 'approved',
        affectedFiles: ['packages/db/src/schema.ts'],
      },
    });
    expect(createAdr.statusCode).toBe(201);
    const createdDecision = DecisionRecordSchema.parse(
      createAdr.json().decision,
    );
    expect(createdDecision.status).toBe('proposed');
    expect(createdDecision.code).toBe('ADR-001');

    const genPrompt = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/prompts/generate`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: {
        brief: 'Preparar migración de GitHub App para Fase 2.',
        taskType: 'audit',
        targetAi: 'antigravity',
        attachments: [],
      },
    });
    expect(genPrompt.statusCode).toBe(201);
    PromptHistoryEntrySchema.parse(genPrompt.json().prompt);

    const listPrompts = await app.inject({
      method: 'GET',
      url: `/api/workspaces/${workspaceId}/prompts`,
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    expect(listPrompts.statusCode).toBe(200);
    expect(listPrompts.json().prompts).toHaveLength(1);

    await app.close();
  });
});
