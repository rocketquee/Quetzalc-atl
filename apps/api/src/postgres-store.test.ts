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
  customProviders,
  decisions,
  promptHistory,
  providerKeys,
  warnings,
  workspaces,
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

type WorkspaceRow = typeof workspaces.$inferSelect;
type ProviderKeyRow = typeof providerKeys.$inferSelect;
type CustomProviderRow = typeof customProviders.$inferSelect;

function createFakeByokDb(options?: {
  simulateMissingCustomProvidersTable?: boolean;
}) {
  const workspaceRows: WorkspaceRow[] = [];
  const providerKeyRows: ProviderKeyRow[] = [];
  const customProviderRows: CustomProviderRow[] = [];
  const missingCustom = Boolean(options?.simulateMissingCustomProvidersTable);

  const missingTableError = () => {
    const pgErr = new Error('relation "custom_providers" does not exist') as Error & {
      code: string;
    };
    pgErr.code = '42P01';
    const drizzleErr = new Error('Failed query') as Error & { cause: Error };
    drizzleErr.cause = pgErr;
    return drizzleErr;
  };

  function getBucket(tableName: string): Array<Record<string, unknown>> {
    if (tableName === 'workspaces') {
      return workspaceRows as unknown as Array<Record<string, unknown>>;
    }
    if (tableName === 'provider_keys') {
      return providerKeyRows as unknown as Array<Record<string, unknown>>;
    }
    if (tableName === 'custom_providers') {
      if (missingCustom) throw missingTableError();
      return customProviderRows as unknown as Array<Record<string, unknown>>;
    }
    throw new Error(`Unexpected table in fake BYOK db: ${tableName}`);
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
    const clauses = [
      ...query.sql.matchAll(/"([a-z_]+)"\."([a-z_]+)"\s*=\s*\$(\d+)/g),
    ];
    return rows.filter((row) =>
      clauses.every((match) => {
        const colName = match[2];
        const paramIdx = Number(match[3]) - 1;
        if (!colName) return true;
        return row[snakeToCamel(colName)] === query.params[paramIdx];
      }),
    );
  }

  const executor = {
    select() {
      return {
        from(table: PgTable) {
          const tableName = getTableName(table);
          let whereExpr: SQL | undefined;
          let limitCount: number | undefined;
          const execute = () => {
            try {
              let result = filterRows(getBucket(tableName), whereExpr);
              if (limitCount !== undefined) result = result.slice(0, limitCount);
              return Promise.resolve(result);
            } catch (err) {
              return Promise.reject(err);
            }
          };
          const builder = {
            where(expr: SQL) {
              whereExpr = expr;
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
              try {
                const now = new Date();
                const bucket = getBucket(tableName);
                let inserted: Record<string, unknown>;
                if (tableName === 'provider_keys') {
                  inserted = {
                    id: randomUUID(),
                    workspaceId: String(input.workspaceId),
                    ownerUserId: (input.ownerUserId as string | null) ?? null,
                    provider: String(input.provider),
                    scope: String(input.scope ?? 'personal'),
                    storageMode: String(input.storageMode ?? 'server_vault'),
                    label: String(input.label),
                    maskedPreview: String(input.maskedPreview),
                    envelopeJson: input.envelopeJson ?? null,
                    status: 'active',
                    monthlyBudgetUsd:
                      (input.monthlyBudgetUsd as string | null) ?? null,
                    lastValidatedAt: null,
                    createdAt: now,
                  };
                } else if (tableName === 'custom_providers') {
                  inserted = {
                    id: randomUUID(),
                    workspaceId: String(input.workspaceId),
                    ownerUserId: (input.ownerUserId as string | null) ?? null,
                    scope: String(input.scope ?? 'personal'),
                    providerId: String(input.providerId),
                    name: String(input.name),
                    protocol: String(input.protocol ?? 'openai-compatible'),
                    baseUrl: String(input.baseUrl),
                    defaultModel: String(input.defaultModel),
                    requiresApiKey: Boolean(input.requiresApiKey),
                    maskedPreview: (input.maskedPreview as string | null) ?? null,
                    envelopeJson: input.envelopeJson ?? null,
                    extraHeadersJson:
                      (input.extraHeadersJson as Record<string, string>) ?? {},
                    capabilitiesJson: input.capabilitiesJson,
                    priority: Number(input.priority ?? 100),
                    cachedModelsJson:
                      (input.cachedModelsJson as CustomProviderRow['cachedModelsJson']) ??
                      [],
                    createdAt: now,
                    updatedAt: now,
                  };
                } else {
                  throw new Error(`Unexpected insert table: ${tableName}`);
                }
                bucket.push(inserted);
                return Promise.resolve([inserted]);
              } catch (err) {
                return Promise.reject(err);
              }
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
                  try {
                    const matched = filterRows(getBucket(tableName), expr);
                    for (const row of matched) Object.assign(row, patch);
                    return Promise.resolve(matched);
                  } catch (err) {
                    return Promise.reject(err);
                  }
                },
              };
            },
          };
        },
      };
    },
    delete(table: PgTable) {
      const tableName = getTableName(table);
      return {
        where(expr: SQL) {
          const runDelete = () => {
            try {
              const bucket = getBucket(tableName);
              const matched = filterRows(bucket, expr);
              for (const row of matched) {
                const idx = bucket.indexOf(row);
                if (idx >= 0) bucket.splice(idx, 1);
              }
              return Promise.resolve(matched);
            } catch (err) {
              return Promise.reject(err);
            }
          };
          return {
            returning() {
              return runDelete();
            },
            then<TResult1 = Record<string, unknown>[], TResult2 = never>(
              onfulfilled?:
                | ((value: Record<string, unknown>[]) => TResult1 | PromiseLike<TResult1>)
                | null,
              onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
            ) {
              return runDelete().then(onfulfilled, onrejected);
            },
          };
        },
      };
    },
  };

  return {
    db: executor as unknown as QuetzalcoatlDb,
    workspaceRows,
    providerKeyRows,
    customProviderRows,
  };
}

describe('PostgresDataStore NVIDIA NIM BYOK persistence & 42P01 resilience', () => {
  it('saves, masks, validates, and syncs ranked NVIDIA models against PostgresDataStore', async () => {
    const fake = createFakeByokDb();
    const workspaceId = randomUUID();
    const ownerId = randomUUID();
    fake.workspaceRows.push({
      id: workspaceId,
      name: 'Quetzalcóatl Core',
      slug: 'quetzalcoatl-core',
      allowedProviders: ['openai', 'nvidia', 'gemini'],
      monthlyBudgetUsd: null,
      createdAt: new Date('2026-12-27T00:00:00.000Z'),
    });

    const store = new PostgresDataStore('postgres://unused', { db: fake.db });
    vi.spyOn(store, 'isSessionActive').mockResolvedValue(true);
    vi.spyOn(store, 'getActiveMembership').mockResolvedValue({
      workspaceId,
      workspaceName: 'Quetzalcóatl Core',
      workspaceSlug: 'quetzalcoatl-core',
      role: 'owner',
      status: 'active',
    });

    const nvidiaModelsPayload = {
      data: [
        { id: 'nvidia/nv-embedqa-e5-v5' },
        { id: 'meta/llama-guard-3-8b' },
        { id: 'meta/llama-3.1-8b-instruct' },
        { id: 'meta/llama-3.3-70b-instruct' },
        { id: 'deepseek-ai/deepseek-r1' },
        { id: 'nvidia/llama-3.1-nemotron-ultra-253b-v1' },
      ],
    };

    const aiFetch = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/models')) {
        return new Response(JSON.stringify(nvidiaModelsPayload), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: 'OK' } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const config = loadConfig({ NODE_ENV: 'test', ALLOW_DEV_AUTH: 'true' });
    const { app } = await buildApp({
      config,
      store,
      aiFetch,
      enablePgBoss: false,
    });
    const token = signAccessToken(
      {
        sub: ownerId,
        sid: randomUUID(),
        email: 'owner@nvidia.test',
        provider: 'google',
      },
      config.jwtSecret,
    );

    const mockNvidiaKey = ['nvapi-', 'pgtest', '1234567890abcdef'].join('');

    // Invalid short API key must return 400 with Spanish message, never 500
    const badRes = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/keys`,
      headers: { authorization: `Bearer ${token}` },
      payload: {
        provider: 'nvidia',
        scope: 'personal',
        storageMode: 'server_vault',
        label: 'NVIDIA Bad',
        apiKey: 'abc',
      },
    });
    expect(badRes.statusCode).toBe(400);
    expect(badRes.json().error).toMatch(/8 caracteres/i);

    // Valid NVIDIA key save
    const saveRes = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/keys`,
      headers: { authorization: `Bearer ${token}` },
      payload: {
        provider: 'nvidia',
        scope: 'personal',
        storageMode: 'server_vault',
        label: 'NVIDIA Principal',
        apiKey: mockNvidiaKey,
      },
    });
    expect(saveRes.statusCode).toBe(201);
    const savedKey = saveRes.json().key;
    expect(savedKey.provider).toBe('nvidia');
    expect(savedKey.maskedPreview).toBe('nvapi-...cdef');
    expect(saveRes.body).not.toContain(mockNvidiaKey);
    expect(saveRes.body).not.toContain('envelope');
    expect(fake.providerKeyRows).toHaveLength(1);

    // Read masked keys back from PostgresDataStore
    const listRes = await app.inject({
      method: 'GET',
      url: `/api/workspaces/${workspaceId}/keys`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(listRes.statusCode).toBe(200);
    expect(listRes.json().keys).toHaveLength(1);
    expect(listRes.json().keys[0].maskedPreview).toBe('nvapi-...cdef');
    expect(listRes.body).not.toContain(mockNvidiaKey);

    // Validate persisted encrypted key (2-level check)
    const testRes = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/ai/keys/test`,
      headers: { authorization: `Bearer ${token}` },
      payload: { provider: 'nvidia' },
    });
    expect(testRes.statusCode).toBe(200);
    expect(testRes.json().validation.valid).toBe(true);
    expect(testRes.json().validation.levels).toEqual({
      authNetwork: 'ok',
      inference: 'ok',
    });
    expect(fake.providerKeyRows[0]?.lastValidatedAt).toBeInstanceOf(Date);

    // Sync NVIDIA models: ranked & filtered by default
    const syncFiltered = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/ai/models/sync`,
      headers: { authorization: `Bearer ${token}` },
      payload: { provider: 'nvidia' },
    });
    expect(syncFiltered.statusCode).toBe(200);
    const filteredJson = syncFiltered.json();
    expect(filteredJson.totalCount).toBe(6);
    expect(filteredJson.filteredOutCount).toBe(2);
    expect(filteredJson.recommendedModelId).toBe(
      'deepseek-ai/deepseek-r1',
    );
    expect(filteredJson.models.map((m: { id: string }) => m.id)).toEqual([
      'deepseek-ai/deepseek-r1',
      'nvidia/llama-3.1-nemotron-ultra-253b-v1',
      'meta/llama-3.3-70b-instruct',
      'meta/llama-3.1-8b-instruct',
    ]);

    // Sync with includeAll returns filtered non-chat models as well
    const syncAll = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/ai/models/sync`,
      headers: { authorization: `Bearer ${token}` },
      payload: { provider: 'nvidia', includeAll: true },
    });
    expect(syncAll.statusCode).toBe(200);
    expect(syncAll.json().count).toBe(6);
    expect(syncAll.json().filteredOutCount).toBe(0);

    // Saving the exact same NVIDIA key again deduplicates (200, updates label, no second row)
    const dupSaveRes = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/keys`,
      headers: { authorization: `Bearer ${token}` },
      payload: {
        provider: 'nvidia',
        scope: 'personal',
        storageMode: 'server_vault',
        label: 'NVIDIA Actualizada',
        apiKey: mockNvidiaKey,
      },
    });
    expect(dupSaveRes.statusCode).toBe(200);
    expect(dupSaveRes.json().deduplicated).toBe(true);
    expect(dupSaveRes.json().key.label).toBe('NVIDIA Actualizada');
    expect(fake.providerKeyRows).toHaveLength(1);

    // Simulate pre-existing duplicate rows and clean them via /keys/deduplicate
    const existingEnvelope = fake.providerKeyRows[0]!.envelopeJson;
    fake.providerKeyRows.push({
      ...fake.providerKeyRows[0]!,
      id: randomUUID(),
      label: 'NVIDIA Copia Antigua',
      createdAt: new Date('2026-12-20T00:00:00.000Z'),
      envelopeJson: existingEnvelope,
    });
    expect(fake.providerKeyRows).toHaveLength(2);

    const dedupeRes = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/keys/deduplicate`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(dedupeRes.statusCode).toBe(200);
    expect(dedupeRes.json().removedCount).toBe(1);
    expect(dedupeRes.json().keys).toHaveLength(1);
    expect(fake.providerKeyRows).toHaveLength(1);

    await app.close();
  });

  it('keeps GET /ai/models healthy when custom_providers table is missing (42P01) and returns 503 on custom create', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const fake = createFakeByokDb({
        simulateMissingCustomProvidersTable: true,
      });
      const workspaceId = randomUUID();
      const ownerId = randomUUID();
      fake.workspaceRows.push({
        id: workspaceId,
        name: 'Quetzalcóatl Core',
        slug: 'quetzalcoatl-core',
        allowedProviders: ['openai', 'nvidia'],
        monthlyBudgetUsd: null,
        createdAt: new Date('2026-12-27T00:00:00.000Z'),
      });

      const store = new PostgresDataStore('postgres://unused', { db: fake.db });
      vi.spyOn(store, 'isSessionActive').mockResolvedValue(true);
      vi.spyOn(store, 'getActiveMembership').mockResolvedValue({
        workspaceId,
        workspaceName: 'Quetzalcóatl Core',
        workspaceSlug: 'quetzalcoatl-core',
        role: 'owner',
        status: 'active',
      });

      const config = loadConfig({ NODE_ENV: 'test', ALLOW_DEV_AUTH: 'true' });
      const { app } = await buildApp({ config, store, enablePgBoss: false });
      const token = signAccessToken(
        {
          sub: ownerId,
          sid: randomUUID(),
          email: 'owner@mig.test',
          provider: 'google',
        },
        config.jwtSecret,
      );

      // Built-in NVIDIA key save + GET /ai/models MUST succeed even without migration 0008
      const mockKey = ['nvapi-', 'nomig', '9876543210fedcba'].join('');
      const saveRes = await app.inject({
        method: 'POST',
        url: `/api/workspaces/${workspaceId}/keys`,
        headers: { authorization: `Bearer ${token}` },
        payload: {
          provider: 'nvidia',
          scope: 'personal',
          storageMode: 'server_vault',
          label: 'NVIDIA Sin Migracion 0008',
          apiKey: mockKey,
        },
      });
      expect(saveRes.statusCode).toBe(201);

      const modelsRes = await app.inject({
        method: 'GET',
        url: `/api/workspaces/${workspaceId}/ai/models`,
        headers: { authorization: `Bearer ${token}` },
      });
      expect(modelsRes.statusCode).toBe(200);
      const nvidiaEntry = modelsRes
        .json()
        .providers.find((p: { provider: string }) => p.provider === 'nvidia');
      expect(nvidiaEntry?.activeSource).toBe('personal_vault');

      // Creating a custom provider MUST return 503 MIGRATION_PENDING instead of opaque 500
      const customRes = await app.inject({
        method: 'POST',
        url: `/api/workspaces/${workspaceId}/ai/custom-providers`,
        headers: { authorization: `Bearer ${token}` },
        payload: {
          name: 'Together AI',
          protocol: 'openai-compatible',
          baseUrl: 'https://api.together.xyz/v1',
          defaultModel: 'meta-llama/Llama-3.3-70B-Instruct-Turbo',
          scope: 'personal',
        },
      });
      expect(customRes.statusCode).toBe(503);
      expect(customRes.json().code).toBe('MIGRATION_PENDING');
      expect(customRes.json().error).toMatch(/0008_custom_providers/);

      await app.close();
    } finally {
      warnSpy.mockRestore();
      errSpy.mockRestore();
    }
  });
});
