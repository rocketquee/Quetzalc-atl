import { and, desc, eq, gt, gte, inArray, isNull, lt, lte, sql } from 'drizzle-orm';
import {
  BUILTIN_AI_PROVIDERS,
  GOOGLE_CALENDAR_MIN_SCOPE,
  PROTECTED_PATH_PATTERNS,
  type AIProtocol,
  type AIProvider,
  type ByokScope,
  type ApprovalAction,
  type ApprovalEventRecord,
  type AuditReportRecord,
  type AuditSemaphore,
  type AuthProvider,
  type AuthUser,
  type ChangeSetFileEntry,
  type ChangeSetRecord,
  type ChangeSetStatus,
  type ChatMessageRecord,
  type ChatRole,
  type ChatThread,
  type ChatThreadScope,
  type ContextChunkMatch,
  type ContextSnapshot,
  type ContextSourceType,
  type ConversationSummary,
  type DecisionImpact,
  type DecisionRecord,
  type DeterministicAuditSummary,
  type ExecutionKind,
  type ExecutionStatus,
  type IntegrationProvider,
  type IntegrationStoredStatus,
  type KanbanTask,
  type MetricsTimeseriesPoint,
  type PromptAttachment,
  type PromptHistoryEntry,
  type PromptTargetAi,
  type PromptTaskType,
  type ResearchEntry,
  type ResearchKind,
  type SemanticAuditOutput,
  type SyncedExecution,
  type WarningCategory,
  type WarningSeverity,
  type WorkspaceMember,
  type WorkspaceMembershipSummary,
  type WorkspaceRole,
  type WorkspaceWarning,
} from '@quetzalcoatl/contracts';
import type { EncryptedEnvelope } from '@quetzalcoatl/crypto';
import {
  approvalEvents,
  auditReports,
  authIdentities,
  calendarIntegrations,
  changesets,
  chatMessages,
  chatThreads,
  contextChunks,
  contextVersions,
  conversations,
  createDb,
  customProviders,
  decisions,
  executionRuns,
  invitationCodes,
  kanbanTasks,
  oauthPkceStates,
  promptHistory,
  providerKeys,
  researchEntries,
  sessions,
  usageLedger,
  userIntegrations,
  users,
  warnings,
  webhookDeliveries,
  workspaceMembers,
  workspaces,
  type QuetzalcoatlDb,
} from '@quetzalcoatl/db';
import { buildTimeseriesBuckets } from '../utils/redact.js';
import { loadLocalContextSnapshot } from './context-loader.js';
import type {
  CreateChatMessageInput,
  CreateChatThreadInput,
  CreateCustomProviderStoreInput,
  DataStore,
  PkcePendingState,
  StoredCalendarIntegration,
  StoredContextChunk,
  StoredCustomProvider,
  StoredInvitation,
  StoredProviderKey,
  StoredSession,
  StoredUserIntegration,
  UpdateCustomProviderStoreInput,
  StoredWorkspace,
  UpsertExecutionRunInput,
  UpsertUserIntegrationInput,
  UsageByProviderEntry,
} from './types.js';

export class StorePendingMigrationError extends Error {
  readonly statusCode = 503;
  readonly code = 'MIGRATION_PENDING';

  constructor(message: string) {
    super(message);
    this.name = 'StorePendingMigrationError';
  }
}

export function getPgErrorCode(err: unknown): string | undefined {
  if (!err || typeof err !== 'object') return undefined;
  const record = err as { code?: unknown; cause?: unknown };
  if (typeof record.code === 'string') return record.code;
  if (record.cause && typeof record.cause === 'object') {
    const causeCode = (record.cause as { code?: unknown }).code;
    if (typeof causeCode === 'string') return causeCode;
  }
  return undefined;
}

export class PostgresDataStore implements DataStore {
  readonly mode = 'postgres' as const;
  private readonly pool: { end(): Promise<void> };
  private readonly db: QuetzalcoatlDb;
  private readonly fallbackContext = loadLocalContextSnapshot();
  private warnedMissingCustomProviders = false;

  private warnMissingCustomProvidersOnce(): void {
    if (this.warnedMissingCustomProviders) return;
    this.warnedMissingCustomProviders = true;
    console.warn(
      '[postgres] Tabla custom_providers pendiente de migración (0008_custom_providers.sql); devolviendo lista vacía hasta ejecutar pnpm db:migrate.',
    );
  }

  constructor(
    connectionString: string,
    deps?: { db: QuetzalcoatlDb; pool?: { end(): Promise<void> } },
  ) {
    if (deps) {
      this.db = deps.db;
      this.pool = deps.pool ?? { end: async () => undefined };
      return;
    }
    const { pool, db } = createDb(connectionString);
    this.pool = pool;
    this.db = db;
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  async getDefaultWorkspace(): Promise<StoredWorkspace> {
    const existing = await this.db
      .select()
      .from(workspaces)
      .where(eq(workspaces.slug, 'quetzalcoatl-core'))
      .limit(1);

    if (existing[0]) {
      const mergedAllowed = Array.from(
        new Set([
          ...(existing[0].allowedProviders as AIProvider[]),
          ...BUILTIN_AI_PROVIDERS,
        ]),
      );
      return {
        id: existing[0].id,
        name: existing[0].name,
        slug: existing[0].slug,
        allowedProviders: mergedAllowed,
        createdAt: existing[0].createdAt.toISOString(),
      };
    }

    const [created] = await this.db
      .insert(workspaces)
      .values({
        name: 'Quetzalcóatl Core',
        slug: 'quetzalcoatl-core',
        allowedProviders: [...BUILTIN_AI_PROVIDERS],
      })
      .returning();

    if (!created) throw new Error('Failed to create default workspace');
    return {
      id: created.id,
      name: created.name,
      slug: created.slug,
      allowedProviders: created.allowedProviders as AIProvider[],
      createdAt: created.createdAt.toISOString(),
    };
  }

  async getWorkspace(workspaceId: string): Promise<StoredWorkspace | null> {
    const [row] = await this.db
      .select()
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .limit(1);
    if (!row) return null;
    const mergedAllowed = Array.from(
      new Set([...(row.allowedProviders as AIProvider[]), ...BUILTIN_AI_PROVIDERS]),
    );
    return {
      id: row.id,
      name: row.name,
      slug: row.slug,
      allowedProviders: mergedAllowed,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async createWorkspace(input: {
    name: string;
    slug: string;
  }): Promise<StoredWorkspace> {
    const [row] = await this.db
      .insert(workspaces)
      .values({
        name: input.name,
        slug: input.slug,
        allowedProviders: [...BUILTIN_AI_PROVIDERS],
      })
      .returning();
    if (!row) throw new Error('Failed to create workspace');
    return {
      id: row.id,
      name: row.name,
      slug: row.slug,
      allowedProviders: row.allowedProviders as AIProvider[],
      createdAt: row.createdAt.toISOString(),
    };
  }

  async findOrCreateUserByIdentity(input: {
    provider: AuthProvider;
    providerSubject: string;
    email: string;
    displayName: string;
    avatarUrl?: string | null;
  }): Promise<AuthUser> {
    const emailNormalized = input.email.toLowerCase();

    const [identity] = await this.db
      .select()
      .from(authIdentities)
      .where(
        and(
          eq(authIdentities.provider, input.provider),
          eq(authIdentities.providerSubject, input.providerSubject),
        ),
      )
      .limit(1);

    if (identity) {
      const user = await this.getUserById(identity.userId);
      if (user) return user;
    }

    let [userRow] = await this.db
      .select()
      .from(users)
      .where(eq(users.email, emailNormalized))
      .limit(1);

    if (!userRow) {
      const [created] = await this.db
        .insert(users)
        .values({
          email: emailNormalized,
          displayName: input.displayName,
          avatarUrl: input.avatarUrl ?? null,
          primaryProvider: input.provider,
        })
        .returning();
      userRow = created;
    }

    if (!userRow) throw new Error('Failed to create user');

    await this.db
      .insert(authIdentities)
      .values({
        userId: userRow.id,
        provider: input.provider,
        providerSubject: input.providerSubject,
        email: emailNormalized,
      })
      .onConflictDoNothing();

    return {
      id: userRow.id,
      email: userRow.email,
      displayName: userRow.displayName,
      avatarUrl: userRow.avatarUrl,
      primaryProvider: userRow.primaryProvider as AuthProvider,
    };
  }

  async getUserById(userId: string): Promise<AuthUser | null> {
    const [row] = await this.db
      .select()
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    if (!row) return null;
    return {
      id: row.id,
      email: row.email,
      displayName: row.displayName,
      avatarUrl: row.avatarUrl,
      primaryProvider: row.primaryProvider as AuthProvider,
    };
  }

  async createSession(input: {
    userId: string;
    refreshTokenHash: string;
    expiresAt: string;
  }): Promise<StoredSession> {
    const [row] = await this.db
      .insert(sessions)
      .values({
        userId: input.userId,
        refreshTokenHash: input.refreshTokenHash,
        expiresAt: new Date(input.expiresAt),
      })
      .returning();
    if (!row) throw new Error('Failed to create session');
    return {
      id: row.id,
      userId: row.userId,
      refreshTokenHash: row.refreshTokenHash,
      expiresAt: row.expiresAt.toISOString(),
      revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
    };
  }

  async findSessionByRefreshHash(
    refreshTokenHash: string,
  ): Promise<StoredSession | null> {
    const [row] = await this.db
      .select()
      .from(sessions)
      .where(eq(sessions.refreshTokenHash, refreshTokenHash))
      .limit(1);
    if (!row) return null;
    return {
      id: row.id,
      userId: row.userId,
      refreshTokenHash: row.refreshTokenHash,
      expiresAt: row.expiresAt.toISOString(),
      revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
    };
  }

  async isSessionActive(sessionId: string): Promise<boolean> {
    const [row] = await this.db
      .select()
      .from(sessions)
      .where(and(eq(sessions.id, sessionId), isNull(sessions.revokedAt)))
      .limit(1);
    if (!row) return false;
    return row.expiresAt.getTime() > Date.now();
  }

  async revokeSession(sessionId: string): Promise<void> {
    await this.db
      .update(sessions)
      .set({ revokedAt: new Date() })
      .where(eq(sessions.id, sessionId));
  }

  async revokeAllUserSessions(userId: string): Promise<void> {
    await this.db
      .update(sessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)));
  }

  async ensureMembership(input: {
    workspaceId: string;
    userId: string;
    role: WorkspaceRole;
  }): Promise<WorkspaceMembershipSummary> {
    const ws = await this.getWorkspace(input.workspaceId);
    if (!ws) throw new Error('Workspace not found');

    const [existing] = await this.db
      .select()
      .from(workspaceMembers)
      .where(
        and(
          eq(workspaceMembers.workspaceId, input.workspaceId),
          eq(workspaceMembers.userId, input.userId),
        ),
      )
      .limit(1);

    if (existing) {
      if (existing.status === 'revoked') {
        await this.db
          .update(workspaceMembers)
          .set({ status: 'active', revokedAt: null, role: input.role })
          .where(eq(workspaceMembers.id, existing.id));
        return {
          workspaceId: ws.id,
          workspaceName: ws.name,
          workspaceSlug: ws.slug,
          role: input.role,
          status: 'active',
        };
      }
      return {
        workspaceId: ws.id,
        workspaceName: ws.name,
        workspaceSlug: ws.slug,
        role: existing.role as WorkspaceRole,
        status: existing.status as 'active' | 'revoked',
      };
    }

    await this.db.insert(workspaceMembers).values({
      workspaceId: input.workspaceId,
      userId: input.userId,
      role: input.role,
      status: 'active',
    });

    return {
      workspaceId: ws.id,
      workspaceName: ws.name,
      workspaceSlug: ws.slug,
      role: input.role,
      status: 'active',
    };
  }

  async getActiveMembership(
    workspaceId: string,
    userId: string,
  ): Promise<WorkspaceMembershipSummary | null> {
    const [row] = await this.db
      .select({
        workspaceId: workspaces.id,
        workspaceName: workspaces.name,
        workspaceSlug: workspaces.slug,
        role: workspaceMembers.role,
        status: workspaceMembers.status,
      })
      .from(workspaceMembers)
      .innerJoin(workspaces, eq(workspaceMembers.workspaceId, workspaces.id))
      .where(
        and(
          eq(workspaceMembers.workspaceId, workspaceId),
          eq(workspaceMembers.userId, userId),
          eq(workspaceMembers.status, 'active'),
        ),
      )
      .limit(1);

    if (!row) return null;
    return {
      workspaceId: row.workspaceId,
      workspaceName: row.workspaceName,
      workspaceSlug: row.workspaceSlug,
      role: row.role as WorkspaceRole,
      status: row.status as 'active' | 'revoked',
    };
  }

  async listUserMemberships(
    userId: string,
  ): Promise<WorkspaceMembershipSummary[]> {
    const rows = await this.db
      .select({
        workspaceId: workspaces.id,
        workspaceName: workspaces.name,
        workspaceSlug: workspaces.slug,
        role: workspaceMembers.role,
        status: workspaceMembers.status,
      })
      .from(workspaceMembers)
      .innerJoin(workspaces, eq(workspaceMembers.workspaceId, workspaces.id))
      .where(
        and(
          eq(workspaceMembers.userId, userId),
          eq(workspaceMembers.status, 'active'),
        ),
      );
    return rows.map((r) => ({
      workspaceId: r.workspaceId,
      workspaceName: r.workspaceName,
      workspaceSlug: r.workspaceSlug,
      role: r.role as WorkspaceRole,
      status: r.status as 'active' | 'revoked',
    }));
  }

  async listWorkspaceMembers(workspaceId: string): Promise<WorkspaceMember[]> {
    const rows = await this.db
      .select({
        userId: users.id,
        email: users.email,
        displayName: users.displayName,
        role: workspaceMembers.role,
        status: workspaceMembers.status,
        joinedAt: workspaceMembers.joinedAt,
        revokedAt: workspaceMembers.revokedAt,
      })
      .from(workspaceMembers)
      .innerJoin(users, eq(workspaceMembers.userId, users.id))
      .where(eq(workspaceMembers.workspaceId, workspaceId));

    return rows.map((r) => ({
      userId: r.userId,
      email: r.email,
      displayName: r.displayName,
      role: r.role as WorkspaceRole,
      status: r.status as 'active' | 'revoked',
      joinedAt: r.joinedAt.toISOString(),
      revokedAt: r.revokedAt ? r.revokedAt.toISOString() : null,
    }));
  }

  async revokeMember(
    workspaceId: string,
    targetUserId: string,
  ): Promise<{ ok: boolean; reason?: string }> {
    const members = await this.listWorkspaceMembers(workspaceId);
    const target = members.find((m) => m.userId === targetUserId);
    if (!target || target.status === 'revoked') {
      return { ok: false, reason: 'Miembro no encontrado o ya revocado' };
    }
    if (target.role === 'owner') {
      const activeOwners = members.filter(
        (m) => m.role === 'owner' && m.status === 'active',
      ).length;
      if (activeOwners <= 1) {
        return {
          ok: false,
          reason: 'No se puede revocar al último owner activo del workspace',
        };
      }
    }
    await this.db
      .update(workspaceMembers)
      .set({ status: 'revoked', revokedAt: new Date() })
      .where(
        and(
          eq(workspaceMembers.workspaceId, workspaceId),
          eq(workspaceMembers.userId, targetUserId),
        ),
      );
    await this.revokeAllUserSessions(targetUserId);
    return { ok: true };
  }

  async savePkceState(entry: PkcePendingState): Promise<void> {
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 10 * 60 * 1000);
    await this.db
      .delete(oauthPkceStates)
      .where(lte(oauthPkceStates.expiresAt, now));
    await this.db.insert(oauthPkceStates).values({
      state: entry.state,
      provider: entry.provider,
      codeChallenge: entry.codeChallenge,
      redirectUri: entry.redirectUri,
      email: entry.email ?? null,
      expiresAt,
      createdAt: new Date(entry.createdAt),
    });
  }

  async consumePkceState(state: string): Promise<PkcePendingState | null> {
    const [row] = await this.db
      .delete(oauthPkceStates)
      .where(eq(oauthPkceStates.state, state))
      .returning();
    if (!row || row.expiresAt.getTime() <= Date.now()) {
      return null;
    }
    return {
      state: row.state,
      provider: row.provider as AuthProvider,
      codeChallenge: row.codeChallenge ?? null,
      redirectUri: row.redirectUri,
      email: row.email ?? undefined,
      createdAt: row.createdAt.getTime(),
    };
  }

  async createInvitation(input: {
    workspaceId: string;
    codeHash: string;
    codeHint: string;
    role: 'admin' | 'member';
    maxUses: number;
    expiresAt: string;
    note?: string;
    createdByUserId: string;
  }): Promise<StoredInvitation> {
    const [row] = await this.db
      .insert(invitationCodes)
      .values({
        workspaceId: input.workspaceId,
        codeHash: input.codeHash,
        codeHint: input.codeHint,
        role: input.role,
        maxUses: input.maxUses,
        expiresAt: new Date(input.expiresAt),
        note: input.note ?? null,
        createdByUserId: input.createdByUserId,
      })
      .returning();
    if (!row) throw new Error('Failed to create invitation');
    return {
      id: row.id,
      workspaceId: row.workspaceId,
      codeHash: row.codeHash,
      codeHint: row.codeHint,
      role: row.role as 'admin' | 'member',
      maxUses: row.maxUses,
      usedCount: row.usedCount,
      expiresAt: row.expiresAt.toISOString(),
      revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
      note: row.note,
      createdByUserId: row.createdByUserId,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async listInvitations(workspaceId: string): Promise<StoredInvitation[]> {
    const rows = await this.db
      .select()
      .from(invitationCodes)
      .where(eq(invitationCodes.workspaceId, workspaceId));
    return rows.map((row) => ({
      id: row.id,
      workspaceId: row.workspaceId,
      codeHash: row.codeHash,
      codeHint: row.codeHint,
      role: row.role as 'admin' | 'member',
      maxUses: row.maxUses,
      usedCount: row.usedCount,
      expiresAt: row.expiresAt.toISOString(),
      revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
      note: row.note,
      createdByUserId: row.createdByUserId,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async revokeInvitation(
    workspaceId: string,
    invitationId: string,
  ): Promise<StoredInvitation | null> {
    const [row] = await this.db
      .update(invitationCodes)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(invitationCodes.workspaceId, workspaceId),
          eq(invitationCodes.id, invitationId),
        ),
      )
      .returning();
    if (!row) return null;
    return {
      id: row.id,
      workspaceId: row.workspaceId,
      codeHash: row.codeHash,
      codeHint: row.codeHint,
      role: row.role as 'admin' | 'member',
      maxUses: row.maxUses,
      usedCount: row.usedCount,
      expiresAt: row.expiresAt.toISOString(),
      revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
      note: row.note,
      createdByUserId: row.createdByUserId,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async redeemInvitation(
    codeHash: string,
    userId: string,
  ): Promise<
    | { ok: true; membership: WorkspaceMembershipSummary }
    | { ok: false; status: number; error: string }
  > {
    const [updated] = await this.db
      .update(invitationCodes)
      .set({ usedCount: sql`${invitationCodes.usedCount} + 1` })
      .where(
        and(
          eq(invitationCodes.codeHash, codeHash),
          isNull(invitationCodes.revokedAt),
          gt(invitationCodes.expiresAt, new Date()),
          sql`${invitationCodes.usedCount} < ${invitationCodes.maxUses}`,
        ),
      )
      .returning();

    if (!updated) {
      const [inv] = await this.db
        .select()
        .from(invitationCodes)
        .where(eq(invitationCodes.codeHash, codeHash))
        .limit(1);
      if (!inv) {
        return { ok: false, status: 404, error: 'Código de invitación inválido' };
      }
      if (inv.revokedAt) {
        return { ok: false, status: 410, error: 'Este código fue revocado' };
      }
      if (inv.expiresAt.getTime() <= Date.now()) {
        return { ok: false, status: 410, error: 'Este código ha expirado' };
      }
      if (inv.usedCount >= inv.maxUses) {
        return {
          ok: false,
          status: 409,
          error: 'Este código alcanzó el límite máximo de usos',
        };
      }
      return {
        ok: false,
        status: 409,
        error: 'No fue posible canjear el código de invitación',
      };
    }

    const membership = await this.ensureMembership({
      workspaceId: updated.workspaceId,
      userId,
      role: updated.role as WorkspaceRole,
    });
    return { ok: true, membership };
  }

  async listProviderKeys(
    workspaceId: string,
    requesterUserId: string,
    requesterRole: WorkspaceRole,
  ): Promise<StoredProviderKey[]> {
    const isAdmin = requesterRole === 'owner' || requesterRole === 'admin';
    const rows = await this.db
      .select()
      .from(providerKeys)
      .where(eq(providerKeys.workspaceId, workspaceId));

    return rows
      .filter((k) => {
        if (k.scope === 'personal') return k.ownerUserId === requesterUserId;
        return isAdmin || k.status === 'active';
      })
      .map((r) => ({
        id: r.id,
        workspaceId: r.workspaceId,
        ownerUserId: r.ownerUserId,
        provider: r.provider as AIProvider,
        scope: r.scope as 'personal' | 'workspace',
        storageMode: r.storageMode as 'server_vault' | 'local_keychain',
        label: r.label,
        maskedPreview: r.maskedPreview,
        envelope: (r.envelopeJson as EncryptedEnvelope | null) ?? null,
        status: r.status as 'active' | 'invalid' | 'revoked',
        monthlyBudgetUsd: r.monthlyBudgetUsd ? Number(r.monthlyBudgetUsd) : null,
        lastValidatedAt: r.lastValidatedAt
          ? r.lastValidatedAt.toISOString()
          : null,
        createdAt: r.createdAt.toISOString(),
      }));
  }

  async getProviderKeyById(keyId: string): Promise<StoredProviderKey | null> {
    const [r] = await this.db
      .select()
      .from(providerKeys)
      .where(eq(providerKeys.id, keyId))
      .limit(1);
    if (!r) return null;
    return {
      id: r.id,
      workspaceId: r.workspaceId,
      ownerUserId: r.ownerUserId,
      provider: r.provider as AIProvider,
      scope: r.scope as 'personal' | 'workspace',
      storageMode: r.storageMode as 'server_vault' | 'local_keychain',
      label: r.label,
      maskedPreview: r.maskedPreview,
      envelope: (r.envelopeJson as EncryptedEnvelope | null) ?? null,
      status: r.status as 'active' | 'invalid' | 'revoked',
      monthlyBudgetUsd: r.monthlyBudgetUsd ? Number(r.monthlyBudgetUsd) : null,
      lastValidatedAt: r.lastValidatedAt
        ? r.lastValidatedAt.toISOString()
        : null,
      createdAt: r.createdAt.toISOString(),
    };
  }

  async createProviderKey(input: {
    workspaceId: string;
    ownerUserId: string | null;
    provider: StoredProviderKey['provider'];
    scope: StoredProviderKey['scope'];
    storageMode: StoredProviderKey['storageMode'];
    label: string;
    maskedPreview: string;
    envelope: StoredProviderKey['envelope'];
    monthlyBudgetUsd?: number;
  }): Promise<StoredProviderKey> {
    const [r] = await this.db
      .insert(providerKeys)
      .values({
        workspaceId: input.workspaceId,
        ownerUserId: input.ownerUserId,
        provider: input.provider,
        scope: input.scope,
        storageMode: input.storageMode,
        label: input.label,
        maskedPreview: input.maskedPreview,
        envelopeJson: input.envelope,
        monthlyBudgetUsd:
          input.monthlyBudgetUsd !== undefined
            ? String(input.monthlyBudgetUsd)
            : null,
      })
      .returning();
    if (!r) throw new Error('Failed to create provider key');
    return {
      id: r.id,
      workspaceId: r.workspaceId,
      ownerUserId: r.ownerUserId,
      provider: r.provider as AIProvider,
      scope: r.scope as 'personal' | 'workspace',
      storageMode: r.storageMode as 'server_vault' | 'local_keychain',
      label: r.label,
      maskedPreview: r.maskedPreview,
      envelope: (r.envelopeJson as EncryptedEnvelope | null) ?? null,
      status: r.status as 'active' | 'invalid' | 'revoked',
      monthlyBudgetUsd: r.monthlyBudgetUsd ? Number(r.monthlyBudgetUsd) : null,
      lastValidatedAt: r.lastValidatedAt
        ? r.lastValidatedAt.toISOString()
        : null,
      createdAt: r.createdAt.toISOString(),
    };
  }

  async updateProviderKey(
    keyId: string,
    patch: {
      label?: string;
      status?: 'active' | 'invalid';
      monthlyBudgetUsd?: number | null;
      maskedPreview?: string;
      envelope?: EncryptedEnvelope | null;
    },
  ): Promise<StoredProviderKey | null> {
    const setValues: Record<string, unknown> = {};
    if (patch.label !== undefined) setValues.label = patch.label;
    if (patch.status !== undefined) setValues.status = patch.status;
    if (patch.monthlyBudgetUsd !== undefined) {
      setValues.monthlyBudgetUsd =
        patch.monthlyBudgetUsd !== null ? String(patch.monthlyBudgetUsd) : null;
    }
    if (patch.maskedPreview !== undefined) {
      setValues.maskedPreview = patch.maskedPreview;
    }
    if (patch.envelope !== undefined) {
      setValues.envelopeJson = patch.envelope;
    }
    if (Object.keys(setValues).length === 0) {
      return this.getProviderKeyById(keyId);
    }
    const [r] = await this.db
      .update(providerKeys)
      .set(setValues)
      .where(eq(providerKeys.id, keyId))
      .returning();
    if (!r) return null;
    return this.getProviderKeyById(r.id);
  }

  async updateProviderKeyValidation(
    keyId: string,
    status: 'active' | 'invalid',
  ): Promise<StoredProviderKey | null> {
    const [r] = await this.db
      .update(providerKeys)
      .set({ status, lastValidatedAt: new Date() })
      .where(eq(providerKeys.id, keyId))
      .returning();
    if (!r) return null;
    return this.getProviderKeyById(r.id);
  }

  async deleteProviderKey(keyId: string): Promise<void> {
    await this.db.delete(providerKeys).where(eq(providerKeys.id, keyId));
  }

  async getActiveContext(workspaceId: string): Promise<ContextSnapshot> {
    const [row] = await this.db
      .select()
      .from(contextVersions)
      .where(
        and(
          eq(contextVersions.workspaceId, workspaceId),
          eq(contextVersions.isActive, true),
        ),
      )
      .limit(1);

    if (!row) return this.fallbackContext;
    return {
      contextVersionId: row.contextVersionId,
      commitSha: row.commitSha,
      rawContent: row.rawContent,
      updatedAt: row.createdAt.toISOString(),
      isActive: row.isActive,
      protectedPaths: [...PROTECTED_PATH_PATTERNS],
    };
  }

  async listConversations(
    workspaceId: string,
    userId: string,
  ): Promise<ConversationSummary[]> {
    const rows = await this.db
      .select()
      .from(conversations)
      .where(
        and(
          eq(conversations.workspaceId, workspaceId),
          eq(conversations.userId, userId),
        ),
      );
    return rows.map((r) => ({
      id: r.id,
      workspaceId: r.workspaceId,
      title: r.title,
      provider: r.provider as AIProvider,
      modelId: r.modelId,
      contextVersionId: r.contextVersionId,
      updatedAt: r.updatedAt.toISOString(),
    }));
  }

  async upsertConversation(input: {
    id?: string;
    workspaceId: string;
    userId: string;
    title: string;
    provider: AIProvider;
    modelId: string;
    contextVersionId: string;
  }): Promise<ConversationSummary> {
    const [row] = await this.db
      .insert(conversations)
      .values({
        workspaceId: input.workspaceId,
        userId: input.userId,
        title: input.title,
        provider: input.provider,
        modelId: input.modelId,
        contextVersionId: input.contextVersionId,
      })
      .returning();
    if (!row) throw new Error('Failed to upsert conversation');
    return {
      id: row.id,
      workspaceId: row.workspaceId,
      title: row.title,
      provider: row.provider as AIProvider,
      modelId: row.modelId,
      contextVersionId: row.contextVersionId,
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async listKanbanTasks(workspaceId: string): Promise<KanbanTask[]> {
    const rows = await this.db
      .select()
      .from(kanbanTasks)
      .where(eq(kanbanTasks.workspaceId, workspaceId));
    return rows.map((r) => ({
      id: r.id,
      workspaceId: r.workspaceId,
      title: r.title,
      description: r.description,
      column: r.column as KanbanTask['column'],
      priority: r.priority as KanbanTask['priority'],
      assigneeUserId: r.assigneeUserId,
      labels: r.labels,
      dueDate: r.dueDate,
      changesetId: r.changesetId,
      researchEntryId: r.researchEntryId,
      googleCalendarEventId: r.googleCalendarEventId,
      createdByUserId: r.createdByUserId,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    }));
  }

  async createKanbanTask(input: {
    workspaceId: string;
    title: string;
    description: string;
    column: KanbanTask['column'];
    priority: KanbanTask['priority'];
    assigneeUserId: string | null;
    labels: string[];
    dueDate: string | null;
    changesetId: string | null;
    researchEntryId: string | null;
    createdByUserId: string;
  }): Promise<KanbanTask> {
    const [r] = await this.db
      .insert(kanbanTasks)
      .values(input)
      .returning();
    if (!r) throw new Error('Failed to create task');
    return {
      id: r.id,
      workspaceId: r.workspaceId,
      title: r.title,
      description: r.description,
      column: r.column as KanbanTask['column'],
      priority: r.priority as KanbanTask['priority'],
      assigneeUserId: r.assigneeUserId,
      labels: r.labels,
      dueDate: r.dueDate,
      changesetId: r.changesetId,
      researchEntryId: r.researchEntryId,
      googleCalendarEventId: r.googleCalendarEventId,
      createdByUserId: r.createdByUserId,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    };
  }

  async updateKanbanTask(
    workspaceId: string,
    taskId: string,
    patch: Partial<
      Pick<
        KanbanTask,
        | 'title'
        | 'description'
        | 'column'
        | 'priority'
        | 'assigneeUserId'
        | 'labels'
        | 'dueDate'
        | 'changesetId'
        | 'researchEntryId'
        | 'googleCalendarEventId'
      >
    >,
  ): Promise<KanbanTask | null> {
    const [r] = await this.db
      .update(kanbanTasks)
      .set({ ...patch, updatedAt: new Date() })
      .where(
        and(eq(kanbanTasks.workspaceId, workspaceId), eq(kanbanTasks.id, taskId)),
      )
      .returning();
    if (!r) return null;
    return {
      id: r.id,
      workspaceId: r.workspaceId,
      title: r.title,
      description: r.description,
      column: r.column as KanbanTask['column'],
      priority: r.priority as KanbanTask['priority'],
      assigneeUserId: r.assigneeUserId,
      labels: r.labels,
      dueDate: r.dueDate,
      changesetId: r.changesetId,
      researchEntryId: r.researchEntryId,
      googleCalendarEventId: r.googleCalendarEventId,
      createdByUserId: r.createdByUserId,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    };
  }

  async deleteKanbanTask(workspaceId: string, taskId: string): Promise<boolean> {
    const rows = await this.db
      .delete(kanbanTasks)
      .where(
        and(eq(kanbanTasks.workspaceId, workspaceId), eq(kanbanTasks.id, taskId)),
      )
      .returning({ id: kanbanTasks.id });
    return rows.length > 0;
  }

  private mapWarning(row: typeof warnings.$inferSelect): WorkspaceWarning {
    return {
      id: row.id,
      workspaceId: row.workspaceId,
      severity: row.severity as WarningSeverity,
      category: row.category as WarningCategory,
      title: row.title,
      description: row.description,
      status: row.status as 'open' | 'reviewed',
      affectedFiles: row.affectedFiles,
      changesetId: row.changesetId,
      reviewedByUserId: row.reviewedByUserId,
      reviewedAt: row.reviewedAt ? row.reviewedAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private mapDecision(row: typeof decisions.$inferSelect): DecisionRecord {
    return {
      id: row.id,
      workspaceId: row.workspaceId,
      code: row.code,
      title: row.title,
      summary: row.summary,
      impact: row.impact as DecisionImpact,
      status: row.status as 'approved' | 'proposed' | 'superseded',
      affectedFiles: row.affectedFiles,
      changesetId: row.changesetId,
      prUrl: row.prUrl,
      authorUserId: row.authorUserId,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private mapPromptHistory(
    row: typeof promptHistory.$inferSelect,
  ): PromptHistoryEntry {
    return {
      id: row.id,
      workspaceId: row.workspaceId,
      userId: row.userId,
      brief: row.brief,
      taskType: row.taskType as PromptTaskType,
      targetAi: row.targetAi as PromptTargetAi,
      contextVersionId: row.contextVersionId,
      attachments: row.attachments,
      generatedPrompt: row.generatedPrompt,
      engine: row.engine as 'deterministic_template' | 'ai_gateway',
      createdAt: row.createdAt.toISOString(),
    };
  }

  async listWarnings(workspaceId: string): Promise<WorkspaceWarning[]> {
    const rows = await this.db
      .select()
      .from(warnings)
      .where(eq(warnings.workspaceId, workspaceId))
      .orderBy(desc(warnings.createdAt));
    return rows.map((row) => this.mapWarning(row));
  }

  async getWarningById(
    workspaceId: string,
    warningId: string,
  ): Promise<WorkspaceWarning | null> {
    const [row] = await this.db
      .select()
      .from(warnings)
      .where(
        and(eq(warnings.workspaceId, workspaceId), eq(warnings.id, warningId)),
      )
      .limit(1);
    return row ? this.mapWarning(row) : null;
  }

  async createWarning(input: {
    workspaceId: string;
    severity: WarningSeverity;
    category: WarningCategory;
    title: string;
    description: string;
    affectedFiles: string[];
    changesetId: string | null;
  }): Promise<WorkspaceWarning> {
    const [row] = await this.db
      .insert(warnings)
      .values({
        workspaceId: input.workspaceId,
        severity: input.severity,
        category: input.category,
        title: input.title,
        description: input.description,
        status: 'open',
        affectedFiles: input.affectedFiles,
        changesetId: input.changesetId,
      })
      .returning();
    if (!row) throw new Error('Failed to create warning');
    return this.mapWarning(row);
  }

  async reviewWarning(
    workspaceId: string,
    warningId: string,
    reviewerUserId: string,
  ): Promise<WorkspaceWarning | null> {
    const [row] = await this.db
      .update(warnings)
      .set({
        status: 'reviewed',
        reviewedByUserId: reviewerUserId,
        reviewedAt: new Date(),
      })
      .where(
        and(eq(warnings.workspaceId, workspaceId), eq(warnings.id, warningId)),
      )
      .returning();
    return row ? this.mapWarning(row) : null;
  }

  async listDecisions(workspaceId: string): Promise<DecisionRecord[]> {
    const rows = await this.db
      .select()
      .from(decisions)
      .where(eq(decisions.workspaceId, workspaceId))
      .orderBy(desc(decisions.createdAt));
    return rows.map((row) => this.mapDecision(row));
  }

  async createDecision(input: {
    workspaceId: string;
    title: string;
    summary: string;
    impact: DecisionImpact;
    status: 'approved' | 'proposed';
    affectedFiles: string[];
    changesetId: string | null;
    prUrl: string | null;
    authorUserId: string;
  }): Promise<DecisionRecord> {
    return this.db.transaction(async (tx) => {
      const existingCodes = await tx
        .select({ code: decisions.code })
        .from(decisions)
        .where(eq(decisions.workspaceId, input.workspaceId));

      let maxNum = 0;
      for (const entry of existingCodes) {
        const match = /^ADR-(\d+)$/.exec(entry.code);
        if (match?.[1]) {
          const parsed = Number.parseInt(match[1], 10);
          if (Number.isFinite(parsed) && parsed > maxNum) {
            maxNum = parsed;
          }
        }
      }

      const code = `ADR-${String(maxNum + 1).padStart(3, '0')}`;
      const [row] = await tx
        .insert(decisions)
        .values({
          workspaceId: input.workspaceId,
          code,
          title: input.title,
          summary: input.summary,
          impact: input.impact,
          status: input.status,
          affectedFiles: input.affectedFiles,
          changesetId: input.changesetId,
          prUrl: input.prUrl,
          authorUserId: input.authorUserId,
        })
        .returning();
      if (!row) throw new Error('Failed to create decision');
      return this.mapDecision(row);
    });
  }

  async listPromptHistory(
    workspaceId: string,
    userId: string,
  ): Promise<PromptHistoryEntry[]> {
    const rows = await this.db
      .select()
      .from(promptHistory)
      .where(
        and(
          eq(promptHistory.workspaceId, workspaceId),
          eq(promptHistory.userId, userId),
        ),
      )
      .orderBy(desc(promptHistory.createdAt))
      .limit(25);
    return rows.map((row) => this.mapPromptHistory(row));
  }

  async savePromptHistory(input: {
    workspaceId: string;
    userId: string;
    brief: string;
    taskType: PromptTaskType;
    targetAi: PromptTargetAi;
    contextVersionId: string;
    attachments: PromptAttachment[];
    generatedPrompt: string;
    engine: 'deterministic_template' | 'ai_gateway';
  }): Promise<PromptHistoryEntry> {
    const [row] = await this.db
      .insert(promptHistory)
      .values({
        workspaceId: input.workspaceId,
        userId: input.userId,
        brief: input.brief,
        taskType: input.taskType,
        targetAi: input.targetAi,
        contextVersionId: input.contextVersionId,
        attachments: input.attachments,
        generatedPrompt: input.generatedPrompt,
        engine: input.engine,
      })
      .returning();
    if (!row) throw new Error('Failed to save prompt history');
    return this.mapPromptHistory(row);
  }

  private mapAuditReport(
    row: typeof auditReports.$inferSelect,
  ): AuditReportRecord {
    return {
      id: row.id,
      changesetId: row.changesetId,
      headSha: row.headSha,
      semaphore: row.semaphore as AuditSemaphore,
      deterministicSummary:
        row.deterministicSummary as DeterministicAuditSummary,
      semanticSummary:
        (row.semanticSummary as SemanticAuditOutput | null) ?? null,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private mapApprovalEvent(
    row: typeof approvalEvents.$inferSelect,
  ): ApprovalEventRecord {
    return {
      id: row.id,
      changesetId: row.changesetId,
      actorUserId: row.actorUserId,
      action: row.action as ApprovalAction,
      comment: row.comment,
      expectedHeadSha: row.expectedHeadSha,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private async hydrateChangeSet(
    row: typeof changesets.$inferSelect,
  ): Promise<ChangeSetRecord> {
    const [latestAuditRows, eventRows] = await Promise.all([
      this.db
        .select()
        .from(auditReports)
        .where(eq(auditReports.changesetId, row.id))
        .orderBy(desc(auditReports.createdAt))
        .limit(1),
      this.db
        .select()
        .from(approvalEvents)
        .where(eq(approvalEvents.changesetId, row.id))
        .orderBy(desc(approvalEvents.createdAt)),
    ]);

    return {
      id: row.id,
      workspaceId: row.workspaceId,
      authorUserId: row.authorUserId,
      title: row.title,
      description: row.description,
      branchName: row.branchName,
      repoFullName: row.repoFullName,
      installationId: row.installationId,
      prNumber: row.prNumber,
      prUrl: row.prUrl,
      headSha: row.headSha ?? '',
      baseContextVersionId: row.baseContextVersionId,
      status: row.status as ChangeSetStatus,
      needsRebase: row.needsRebase,
      files: row.filesJson,
      diffContent: row.diffContent,
      latestAudit: latestAuditRows[0]
        ? this.mapAuditReport(latestAuditRows[0])
        : null,
      approvalEvents: eventRows.map((ev) => this.mapApprovalEvent(ev)),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async listChangeSets(workspaceId: string): Promise<ChangeSetRecord[]> {
    const rows = await this.db
      .select()
      .from(changesets)
      .where(eq(changesets.workspaceId, workspaceId))
      .orderBy(desc(changesets.updatedAt));
    return Promise.all(rows.map((row) => this.hydrateChangeSet(row)));
  }

  async getChangeSetById(changesetId: string): Promise<ChangeSetRecord | null> {
    const [row] = await this.db
      .select()
      .from(changesets)
      .where(eq(changesets.id, changesetId))
      .limit(1);
    return row ? this.hydrateChangeSet(row) : null;
  }

  async findChangeSetByPr(
    repoFullName: string,
    prNumber: number,
  ): Promise<ChangeSetRecord | null> {
    const [row] = await this.db
      .select()
      .from(changesets)
      .where(
        and(
          eq(changesets.repoFullName, repoFullName),
          eq(changesets.prNumber, prNumber),
        ),
      )
      .limit(1);
    return row ? this.hydrateChangeSet(row) : null;
  }

  async findChangeSetByBranch(
    branchName: string,
  ): Promise<ChangeSetRecord | null> {
    const [row] = await this.db
      .select()
      .from(changesets)
      .where(eq(changesets.branchName, branchName))
      .limit(1);
    return row ? this.hydrateChangeSet(row) : null;
  }

  async createChangeSet(input: {
    workspaceId: string;
    authorUserId: string;
    title: string;
    description: string;
    branchName: string;
    repoFullName: string | null;
    installationId: string | null;
    prNumber: number | null;
    prUrl: string | null;
    headSha: string;
    baseContextVersionId: string;
    status: ChangeSetStatus;
    files: ChangeSetFileEntry[];
    diffContent: string;
  }): Promise<ChangeSetRecord> {
    const [row] = await this.db
      .insert(changesets)
      .values({
        workspaceId: input.workspaceId,
        authorUserId: input.authorUserId,
        title: input.title,
        description: input.description,
        branchName: input.branchName,
        repoFullName: input.repoFullName,
        installationId: input.installationId,
        prNumber: input.prNumber,
        prUrl: input.prUrl,
        headSha: input.headSha,
        baseContextVersionId: input.baseContextVersionId,
        status: input.status,
        needsRebase: false,
        filesJson: input.files,
        diffContent: input.diffContent,
      })
      .returning();
    if (!row) throw new Error('Failed to create changeset');
    return this.hydrateChangeSet(row);
  }

  async updateChangeSet(
    changesetId: string,
    patch: Partial<{
      status: ChangeSetStatus;
      headSha: string;
      prNumber: number | null;
      prUrl: string | null;
      needsRebase: boolean;
      files: ChangeSetFileEntry[];
      diffContent: string;
    }>,
  ): Promise<ChangeSetRecord | null> {
    const updatePayload: Partial<typeof changesets.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (patch.status !== undefined) updatePayload.status = patch.status;
    if (patch.headSha !== undefined) updatePayload.headSha = patch.headSha;
    if (patch.prNumber !== undefined) updatePayload.prNumber = patch.prNumber;
    if (patch.prUrl !== undefined) updatePayload.prUrl = patch.prUrl;
    if (patch.needsRebase !== undefined)
      updatePayload.needsRebase = patch.needsRebase;
    if (patch.files !== undefined) updatePayload.filesJson = patch.files;
    if (patch.diffContent !== undefined)
      updatePayload.diffContent = patch.diffContent;

    const [row] = await this.db
      .update(changesets)
      .set(updatePayload)
      .where(eq(changesets.id, changesetId))
      .returning();
    return row ? this.hydrateChangeSet(row) : null;
  }

  async createAuditReport(input: {
    changesetId: string;
    headSha: string;
    semaphore: AuditSemaphore;
    deterministicSummary: DeterministicAuditSummary;
    semanticSummary: SemanticAuditOutput | null;
  }): Promise<AuditReportRecord> {
    const [row] = await this.db
      .insert(auditReports)
      .values({
        changesetId: input.changesetId,
        headSha: input.headSha,
        semaphore: input.semaphore,
        deterministicSummary: input.deterministicSummary,
        semanticSummary: input.semanticSummary,
      })
      .returning();
    if (!row) throw new Error('Failed to create audit report');
    return this.mapAuditReport(row);
  }

  async createApprovalEvent(input: {
    changesetId: string;
    actorUserId: string;
    action: ApprovalAction;
    comment: string | null;
    expectedHeadSha: string | null;
  }): Promise<ApprovalEventRecord> {
    const [row] = await this.db
      .insert(approvalEvents)
      .values({
        changesetId: input.changesetId,
        actorUserId: input.actorUserId,
        action: input.action,
        comment: input.comment,
        expectedHeadSha: input.expectedHeadSha,
      })
      .returning();
    if (!row) throw new Error('Failed to create approval event');
    return this.mapApprovalEvent(row);
  }

  async recordWebhookDelivery(
    deliveryId: string,
    event: string,
  ): Promise<boolean> {
    const inserted = await this.db
      .insert(webhookDeliveries)
      .values({ deliveryId, event })
      .onConflictDoNothing()
      .returning({ deliveryId: webhookDeliveries.deliveryId });
    return inserted.length > 0;
  }

  private inferSourceType(sourcePath: string): ContextSourceType {
    if (sourcePath.startsWith('adr/')) return 'adr';
    if (sourcePath.startsWith('research/')) return 'research';
    return 'context';
  }

  private mapResearchEntry(
    row: typeof researchEntries.$inferSelect,
  ): ResearchEntry {
    return {
      id: row.id,
      workspaceId: row.workspaceId,
      authorUserId: row.authorUserId,
      kind: row.kind as ResearchKind,
      title: row.title,
      contentMarkdown: row.contentMarkdown,
      linkedChangesetId: row.linkedChangesetRef ?? row.linkedChangesetId ?? null,
      linkedDecisionCode: row.linkedDecisionCode ?? null,
      tags: row.tags,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private mapCalendarIntegration(
    row: typeof calendarIntegrations.$inferSelect,
  ): StoredCalendarIntegration {
    return {
      id: row.id,
      workspaceId: row.workspaceId,
      userId: row.userId,
      enabled: row.enabled,
      calendarId: row.calendarId,
      scope: row.scope,
      encryptedToken: (row.encryptedTokenJson as EncryptedEnvelope | null) ?? null,
      lastSyncedAt: row.lastSyncedAt ? row.lastSyncedAt.toISOString() : null,
      lastSyncStatus: row.lastSyncStatus as 'idle' | 'synced' | 'error',
      lastSyncError: row.lastSyncError,
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async replaceContextChunks(
    workspaceId: string,
    contextVersionId: string,
    chunks: Array<Omit<StoredContextChunk, 'id'>>,
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      let [versionRow] = await tx
        .select()
        .from(contextVersions)
        .where(
          and(
            eq(contextVersions.workspaceId, workspaceId),
            eq(contextVersions.contextVersionId, contextVersionId),
          ),
        )
        .limit(1);

      if (!versionRow) {
        const [created] = await tx
          .insert(contextVersions)
          .values({
            workspaceId,
            contextVersionId,
            rawContent: this.fallbackContext.rawContent,
            isActive: true,
          })
          .returning();
        versionRow = created;
      }
      if (!versionRow) {
        throw new Error('Failed to resolve active context_versions row');
      }

      await tx
        .delete(contextChunks)
        .where(eq(contextChunks.workspaceId, workspaceId));

      if (chunks.length > 0) {
        await tx.insert(contextChunks).values(
          chunks.map((chunk) => ({
            workspaceId,
            contextVersionId: versionRow.id,
            sourcePath: chunk.sourcePath,
            chunkIndex: chunk.chunkIndex,
            content: chunk.content,
            embedding: chunk.embedding,
          })),
        );
      }
    });
  }

  async searchContextChunks(
    workspaceId: string,
    queryEmbedding: number[],
    topK: number,
    sourceTypes?: ContextSourceType[],
  ): Promise<ContextChunkMatch[]> {
    const vectorLiteral = `[${queryEmbedding.join(',')}]`;
    const scoreExpr = sql<number>`1 - (${contextChunks.embedding} <=> ${vectorLiteral}::vector)`;

    const rows = await this.db
      .select({
        id: contextChunks.id,
        workspaceId: contextChunks.workspaceId,
        contextVersionLabel: contextVersions.contextVersionId,
        sourcePath: contextChunks.sourcePath,
        chunkIndex: contextChunks.chunkIndex,
        content: contextChunks.content,
        score: scoreExpr,
      })
      .from(contextChunks)
      .innerJoin(
        contextVersions,
        eq(contextChunks.contextVersionId, contextVersions.id),
      )
      .where(eq(contextChunks.workspaceId, workspaceId))
      .orderBy(sql`${contextChunks.embedding} <=> ${vectorLiteral}::vector`)
      .limit(Math.max(topK * 2, topK));

    const mapped = rows.map((r) => ({
      id: r.id,
      workspaceId: r.workspaceId,
      contextVersionId: r.contextVersionLabel,
      sourcePath: r.sourcePath,
      sourceType: this.inferSourceType(r.sourcePath),
      chunkIndex: r.chunkIndex,
      content: r.content,
      score: Number(Number(r.score).toFixed(4)),
    }));

    const filtered = sourceTypes?.length
      ? mapped.filter((m) => sourceTypes.includes(m.sourceType))
      : mapped;
    return filtered.slice(0, topK);
  }

  async countContextChunks(workspaceId: string): Promise<number> {
    const [row] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(contextChunks)
      .where(eq(contextChunks.workspaceId, workspaceId));
    return row?.count ?? 0;
  }

  async listResearchEntries(
    workspaceId: string,
    filter?: { kind?: ResearchKind; q?: string },
  ): Promise<ResearchEntry[]> {
    const conditions = [eq(researchEntries.workspaceId, workspaceId)];
    if (filter?.kind) {
      conditions.push(eq(researchEntries.kind, filter.kind));
    }
    const rows = await this.db
      .select()
      .from(researchEntries)
      .where(and(...conditions))
      .orderBy(desc(researchEntries.updatedAt));

    const mapped = rows.map((r) => this.mapResearchEntry(r));
    const qNorm = filter?.q?.trim().toLowerCase();
    if (!qNorm) return mapped;
    return mapped.filter((entry) => {
      const hay =
        `${entry.title} ${entry.contentMarkdown} ${entry.tags.join(' ')} ${entry.linkedDecisionCode ?? ''}`.toLowerCase();
      return hay.includes(qNorm);
    });
  }

  async getResearchEntryById(
    workspaceId: string,
    entryId: string,
  ): Promise<ResearchEntry | null> {
    const [row] = await this.db
      .select()
      .from(researchEntries)
      .where(
        and(
          eq(researchEntries.workspaceId, workspaceId),
          eq(researchEntries.id, entryId),
        ),
      )
      .limit(1);
    return row ? this.mapResearchEntry(row) : null;
  }

  async createResearchEntry(input: {
    workspaceId: string;
    authorUserId: string;
    kind: ResearchKind;
    title: string;
    contentMarkdown: string;
    linkedChangesetId: string | null;
    linkedDecisionCode: string | null;
    tags: string[];
  }): Promise<ResearchEntry> {
    const [row] = await this.db
      .insert(researchEntries)
      .values({
        workspaceId: input.workspaceId,
        authorUserId: input.authorUserId,
        kind: input.kind,
        title: input.title,
        contentMarkdown: input.contentMarkdown,
        linkedChangesetRef: input.linkedChangesetId,
        linkedDecisionCode: input.linkedDecisionCode,
        tags: input.tags,
      })
      .returning();
    if (!row) throw new Error('Failed to create research entry');
    return this.mapResearchEntry(row);
  }

  async updateResearchEntry(
    workspaceId: string,
    entryId: string,
    patch: Partial<{
      kind: ResearchKind;
      title: string;
      contentMarkdown: string;
      linkedChangesetId: string | null;
      linkedDecisionCode: string | null;
      tags: string[];
    }>,
  ): Promise<ResearchEntry | null> {
    const payload: Partial<typeof researchEntries.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (patch.kind !== undefined) payload.kind = patch.kind;
    if (patch.title !== undefined) payload.title = patch.title;
    if (patch.contentMarkdown !== undefined)
      payload.contentMarkdown = patch.contentMarkdown;
    if (patch.linkedChangesetId !== undefined)
      payload.linkedChangesetRef = patch.linkedChangesetId;
    if (patch.linkedDecisionCode !== undefined)
      payload.linkedDecisionCode = patch.linkedDecisionCode;
    if (patch.tags !== undefined) payload.tags = patch.tags;

    const [row] = await this.db
      .update(researchEntries)
      .set(payload)
      .where(
        and(
          eq(researchEntries.workspaceId, workspaceId),
          eq(researchEntries.id, entryId),
        ),
      )
      .returning();
    return row ? this.mapResearchEntry(row) : null;
  }

  async deleteResearchEntry(
    workspaceId: string,
    entryId: string,
  ): Promise<boolean> {
    const deleted = await this.db
      .delete(researchEntries)
      .where(
        and(
          eq(researchEntries.workspaceId, workspaceId),
          eq(researchEntries.id, entryId),
        ),
      )
      .returning({ id: researchEntries.id });
    return deleted.length > 0;
  }

  async getCalendarIntegration(
    workspaceId: string,
    userId: string,
  ): Promise<StoredCalendarIntegration | null> {
    const [row] = await this.db
      .select()
      .from(calendarIntegrations)
      .where(
        and(
          eq(calendarIntegrations.workspaceId, workspaceId),
          eq(calendarIntegrations.userId, userId),
        ),
      )
      .limit(1);
    return row ? this.mapCalendarIntegration(row) : null;
  }

  async getEnabledWorkspaceCalendarIntegration(
    workspaceId: string,
  ): Promise<StoredCalendarIntegration | null> {
    const [row] = await this.db
      .select()
      .from(calendarIntegrations)
      .where(
        and(
          eq(calendarIntegrations.workspaceId, workspaceId),
          eq(calendarIntegrations.enabled, true),
        ),
      )
      .limit(1);
    return row ? this.mapCalendarIntegration(row) : null;
  }

  async upsertCalendarIntegration(input: {
    workspaceId: string;
    userId: string;
    enabled: boolean;
    calendarId: string;
    encryptedToken?: EncryptedEnvelope | null;
    lastSyncedAt?: string | null;
    lastSyncStatus?: 'idle' | 'synced' | 'error';
    lastSyncError?: string | null;
  }): Promise<StoredCalendarIntegration> {
    const existing = await this.getCalendarIntegration(
      input.workspaceId,
      input.userId,
    );
    const nextToken =
      input.encryptedToken !== undefined
        ? input.encryptedToken
        : (existing?.encryptedToken ?? null);
    const nextLastSynced =
      input.lastSyncedAt !== undefined
        ? input.lastSyncedAt
          ? new Date(input.lastSyncedAt)
          : null
        : existing?.lastSyncedAt
          ? new Date(existing.lastSyncedAt)
          : null;

    const [row] = await this.db
      .insert(calendarIntegrations)
      .values({
        workspaceId: input.workspaceId,
        userId: input.userId,
        enabled: input.enabled,
        calendarId: input.calendarId,
        scope: GOOGLE_CALENDAR_MIN_SCOPE,
        encryptedTokenJson: nextToken,
        lastSyncedAt: nextLastSynced,
        lastSyncStatus: input.lastSyncStatus ?? existing?.lastSyncStatus ?? 'idle',
        lastSyncError:
          input.lastSyncError !== undefined
            ? input.lastSyncError
            : (existing?.lastSyncError ?? null),
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [calendarIntegrations.workspaceId, calendarIntegrations.userId],
        set: {
          enabled: input.enabled,
          calendarId: input.calendarId,
          encryptedTokenJson: nextToken,
          lastSyncedAt: nextLastSynced,
          lastSyncStatus:
            input.lastSyncStatus ?? existing?.lastSyncStatus ?? 'idle',
          lastSyncError:
            input.lastSyncError !== undefined
              ? input.lastSyncError
              : (existing?.lastSyncError ?? null),
          updatedAt: new Date(),
        },
      })
      .returning();
    if (!row) throw new Error('Failed to upsert calendar integration');
    return this.mapCalendarIntegration(row);
  }

  async recordUsage(input: {
    workspaceId: string;
    userId: string | null;
    provider: AIProvider;
    modelId: string;
    operation: string;
    promptTokens: number;
    completionTokens: number;
    estimatedCostUsd: number;
  }): Promise<void> {
    await this.db.insert(usageLedger).values({
      workspaceId: input.workspaceId,
      userId: input.userId,
      provider: input.provider,
      modelId: input.modelId,
      operation: input.operation,
      promptTokens: input.promptTokens,
      completionTokens: input.completionTokens,
      estimatedCostUsd: input.estimatedCostUsd.toFixed(6),
    });
  }

  async listUsageByProvider(
    workspaceId: string,
  ): Promise<Record<string, UsageByProviderEntry>> {
    const out: Record<string, UsageByProviderEntry> = {};
    for (const p of BUILTIN_AI_PROVIDERS) {
      out[p] = { requests: 0, tokens: 0, estimatedCostUsd: 0 };
    }
    const rows = await this.db
      .select()
      .from(usageLedger)
      .where(eq(usageLedger.workspaceId, workspaceId));
    for (const row of rows) {
      const key = row.provider;
      const bucket =
        out[key] ?? (out[key] = { requests: 0, tokens: 0, estimatedCostUsd: 0 });
      bucket.requests += 1;
      bucket.tokens += row.promptTokens + row.completionTokens;
      bucket.estimatedCostUsd = Number(
        (bucket.estimatedCostUsd + Number(row.estimatedCostUsd)).toFixed(6),
      );
    }
    return out;
  }

  private mapExecutionRun(
    row: typeof executionRuns.$inferSelect,
  ): SyncedExecution {
    return {
      id: row.id,
      workspaceId: row.workspaceId,
      userId: row.userId,
      clientRunId: row.clientRunId,
      kind: row.kind as ExecutionKind,
      title: row.title,
      commandOrTarget: row.commandOrTarget,
      status: row.status as ExecutionStatus,
      durationMs: row.durationMs,
      exitCode: row.exitCode ?? null,
      outputSummary: row.outputSummary,
      startedAt: row.startedAt.toISOString(),
      createdAt: row.createdAt.toISOString(),
    };
  }

  async getMetricsTimeseries(
    workspaceId: string,
    days: number,
  ): Promise<MetricsTimeseriesPoint[]> {
    const { buckets, since } = buildTimeseriesBuckets(days);
    const byDate = new Map(buckets.map((b) => [b.date, b]));

    const [usageRows, csRows, execRows] = await Promise.all([
      this.db
        .select({
          promptTokens: usageLedger.promptTokens,
          completionTokens: usageLedger.completionTokens,
          createdAt: usageLedger.createdAt,
        })
        .from(usageLedger)
        .where(
          and(
            eq(usageLedger.workspaceId, workspaceId),
            gte(usageLedger.createdAt, since),
          ),
        ),
      this.db
        .select({
          id: changesets.id,
          createdAt: changesets.createdAt,
        })
        .from(changesets)
        .where(eq(changesets.workspaceId, workspaceId)),
      this.db
        .select({
          kind: executionRuns.kind,
          startedAt: executionRuns.startedAt,
        })
        .from(executionRuns)
        .where(
          and(
            eq(executionRuns.workspaceId, workspaceId),
            gte(executionRuns.startedAt, since),
          ),
        ),
    ]);

    for (const row of usageRows) {
      const bucket = byDate.get(row.createdAt.toISOString().slice(0, 10));
      if (!bucket) continue;
      bucket.usageRequests += 1;
      bucket.tokens += row.promptTokens + row.completionTokens;
    }

    const sinceMs = since.getTime();
    for (const cs of csRows) {
      if (cs.createdAt.getTime() < sinceMs) continue;
      const bucket = byDate.get(cs.createdAt.toISOString().slice(0, 10));
      if (bucket) bucket.auditEvents += 1;
    }

    if (csRows.length > 0) {
      const auditRows = await this.db
        .select({ createdAt: auditReports.createdAt })
        .from(auditReports)
        .where(
          and(
            inArray(
              auditReports.changesetId,
              csRows.map((c) => c.id),
            ),
            gte(auditReports.createdAt, since),
          ),
        );
      for (const audit of auditRows) {
        const bucket = byDate.get(audit.createdAt.toISOString().slice(0, 10));
        if (bucket) bucket.auditEvents += 1;
      }
    }

    for (const run of execRows) {
      const bucket = byDate.get(run.startedAt.toISOString().slice(0, 10));
      if (!bucket) continue;
      if (run.kind === 'api') bucket.apiCalls += 1;
      else bucket.localRuns += 1;
    }

    for (const bucket of buckets) {
      bucket.apiCalls += bucket.usageRequests + bucket.auditEvents;
    }

    return buckets;
  }

  async listExecutionRuns(
    workspaceId: string,
    limit = 40,
  ): Promise<SyncedExecution[]> {
    const safeLimit = Math.min(100, Math.max(1, Math.trunc(limit)));
    const rows = await this.db
      .select()
      .from(executionRuns)
      .where(eq(executionRuns.workspaceId, workspaceId))
      .orderBy(desc(executionRuns.startedAt))
      .limit(safeLimit);
    return rows.map((row) => this.mapExecutionRun(row));
  }

  async upsertExecutionRun(
    input: UpsertExecutionRunInput,
  ): Promise<SyncedExecution> {
    const startedDate = new Date(input.startedAt);
    const [row] = await this.db
      .insert(executionRuns)
      .values({
        workspaceId: input.workspaceId,
        userId: input.userId,
        clientRunId: input.clientRunId,
        kind: input.kind,
        title: input.title,
        commandOrTarget: input.commandOrTarget,
        status: input.status,
        durationMs: input.durationMs,
        exitCode: input.exitCode,
        outputSummary: input.outputSummary,
        startedAt: startedDate,
      })
      .onConflictDoUpdate({
        target: [executionRuns.workspaceId, executionRuns.clientRunId],
        set: {
          kind: input.kind,
          title: input.title,
          commandOrTarget: input.commandOrTarget,
          status: input.status,
          durationMs: input.durationMs,
          exitCode: input.exitCode,
          outputSummary: input.outputSummary,
          startedAt: startedDate,
        },
      })
      .returning();
    if (!row) throw new Error('Failed to upsert execution run');
    return this.mapExecutionRun(row);
  }

  private mapChatThread(row: typeof chatThreads.$inferSelect): ChatThread {
    return {
      id: row.id,
      workspaceId: row.workspaceId,
      scope: row.scope as ChatThreadScope,
      ownerUserId: row.ownerUserId ?? null,
      title: row.title,
      provider: row.provider as AIProvider,
      model: row.model,
      systemPrompt: row.systemPrompt ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private async attachLastMessagePreviews(
    threads: ChatThread[],
  ): Promise<ChatThread[]> {
    if (threads.length === 0) return threads;
    const rows = await this.db
      .select({
        threadId: chatMessages.threadId,
        content: chatMessages.content,
        createdAt: chatMessages.createdAt,
      })
      .from(chatMessages)
      .where(
        inArray(
          chatMessages.threadId,
          threads.map((t) => t.id),
        ),
      )
      .orderBy(desc(chatMessages.createdAt));

    const latestByThread = new Map<string, string>();
    for (const row of rows) {
      if (!latestByThread.has(row.threadId)) {
        latestByThread.set(row.threadId, row.content.slice(0, 96));
      }
    }
    return threads.map((t) => ({
      ...t,
      lastMessagePreview: latestByThread.get(t.id) ?? null,
    }));
  }

  async getOrCreateMasterChatThread(workspaceId: string): Promise<ChatThread> {
    const existing = await this.db
      .select()
      .from(chatThreads)
      .where(
        and(
          eq(chatThreads.workspaceId, workspaceId),
          eq(chatThreads.scope, 'master'),
        ),
      )
      .limit(1);
    if (existing[0]) {
      const [withPreview] = await this.attachLastMessagePreviews([
        this.mapChatThread(existing[0]),
      ]);
      return withPreview ?? this.mapChatThread(existing[0]);
    }
    const inserted = await this.db
      .insert(chatThreads)
      .values({
        workspaceId,
        scope: 'master',
        ownerUserId: null,
        title: 'Chat Maestro',
        provider: 'openrouter',
        model: 'openai/gpt-4o-mini',
        systemPrompt: null,
      })
      .onConflictDoNothing()
      .returning();
    if (inserted[0]) {
      return { ...this.mapChatThread(inserted[0]), lastMessagePreview: null };
    }
    const refetched = await this.db
      .select()
      .from(chatThreads)
      .where(
        and(
          eq(chatThreads.workspaceId, workspaceId),
          eq(chatThreads.scope, 'master'),
        ),
      )
      .limit(1);
    if (!refetched[0]) {
      throw new Error('Failed to create master chat thread');
    }
    const [withPreview] = await this.attachLastMessagePreviews([
      this.mapChatThread(refetched[0]),
    ]);
    return withPreview ?? this.mapChatThread(refetched[0]);
  }

  async listPersonalChatThreads(
    workspaceId: string,
    ownerUserId: string,
  ): Promise<ChatThread[]> {
    const rows = await this.db
      .select()
      .from(chatThreads)
      .where(
        and(
          eq(chatThreads.workspaceId, workspaceId),
          eq(chatThreads.scope, 'personal'),
          eq(chatThreads.ownerUserId, ownerUserId),
        ),
      )
      .orderBy(desc(chatThreads.updatedAt));
    return this.attachLastMessagePreviews(rows.map((r) => this.mapChatThread(r)));
  }

  async getChatThreadById(threadId: string): Promise<ChatThread | null> {
    const rows = await this.db
      .select()
      .from(chatThreads)
      .where(eq(chatThreads.id, threadId))
      .limit(1);
    if (!rows[0]) return null;
    const [withPreview] = await this.attachLastMessagePreviews([
      this.mapChatThread(rows[0]),
    ]);
    return withPreview ?? this.mapChatThread(rows[0]);
  }

  async createChatThread(input: CreateChatThreadInput): Promise<ChatThread> {
    const [row] = await this.db
      .insert(chatThreads)
      .values({
        workspaceId: input.workspaceId,
        scope: input.scope,
        ownerUserId: input.ownerUserId,
        title: input.title,
        provider: input.provider,
        model: input.model,
        systemPrompt: input.systemPrompt,
      })
      .returning();
    if (!row) throw new Error('Failed to create chat thread');
    return { ...this.mapChatThread(row), lastMessagePreview: null };
  }

  async updateChatThread(
    threadId: string,
    patch: Partial<{
      title: string;
      provider: AIProvider;
      model: string;
      systemPrompt: string | null;
    }>,
  ): Promise<ChatThread | null> {
    const setValues: Record<string, unknown> = { updatedAt: new Date() };
    if (patch.title !== undefined) setValues.title = patch.title;
    if (patch.provider !== undefined) setValues.provider = patch.provider;
    if (patch.model !== undefined) setValues.model = patch.model;
    if (patch.systemPrompt !== undefined) {
      setValues.systemPrompt = patch.systemPrompt;
    }
    const [row] = await this.db
      .update(chatThreads)
      .set(setValues)
      .where(eq(chatThreads.id, threadId))
      .returning();
    if (!row) return null;
    const [withPreview] = await this.attachLastMessagePreviews([
      this.mapChatThread(row),
    ]);
    return withPreview ?? this.mapChatThread(row);
  }

  async resetMasterChatThread(
    threadId: string,
    patch?: Partial<{
      title: string;
      provider: AIProvider;
      model: string;
      systemPrompt: string | null;
    }>,
  ): Promise<ChatThread | null> {
    const existing = await this.getChatThreadById(threadId);
    if (!existing || existing.scope !== 'master') return null;
    await this.db
      .delete(chatMessages)
      .where(eq(chatMessages.threadId, threadId));
    const setValues: Record<string, unknown> = { updatedAt: new Date() };
    if (patch?.title !== undefined) setValues.title = patch.title;
    if (patch?.provider !== undefined) setValues.provider = patch.provider;
    if (patch?.model !== undefined) setValues.model = patch.model;
    if (patch?.systemPrompt !== undefined) {
      setValues.systemPrompt = patch.systemPrompt;
    }
    const [row] = await this.db
      .update(chatThreads)
      .set(setValues)
      .where(eq(chatThreads.id, threadId))
      .returning();
    if (!row) return null;
    return { ...this.mapChatThread(row), lastMessagePreview: null };
  }

  async deleteChatThread(threadId: string): Promise<boolean> {
    const deleted = await this.db
      .delete(chatThreads)
      .where(eq(chatThreads.id, threadId))
      .returning({ id: chatThreads.id });
    return deleted.length > 0;
  }

  async listChatMessages(
    threadId: string,
    options?: { limit?: number; before?: string },
  ): Promise<{
    messages: ChatMessageRecord[];
    hasMore: boolean;
    nextCursor: string | null;
  }> {
    const safeLimit = Math.min(100, Math.max(1, Math.trunc(options?.limit ?? 50)));
    const conditions = [eq(chatMessages.threadId, threadId)];
    if (options?.before) {
      const beforeDate = new Date(options.before);
      if (!Number.isNaN(beforeDate.getTime())) {
        conditions.push(lt(chatMessages.createdAt, beforeDate));
      }
    }
    const rows = await this.db
      .select({
        id: chatMessages.id,
        threadId: chatMessages.threadId,
        authorUserId: chatMessages.authorUserId,
        authorName: users.displayName,
        role: chatMessages.role,
        content: chatMessages.content,
        provider: chatMessages.provider,
        model: chatMessages.model,
        tokensIn: chatMessages.tokensIn,
        tokensOut: chatMessages.tokensOut,
        createdAt: chatMessages.createdAt,
      })
      .from(chatMessages)
      .leftJoin(users, eq(chatMessages.authorUserId, users.id))
      .where(and(...conditions))
      .orderBy(desc(chatMessages.createdAt))
      .limit(safeLimit + 1);

    const hasMore = rows.length > safeLimit;
    const pageDesc = rows.slice(0, safeLimit);
    const messages: ChatMessageRecord[] = pageDesc.reverse().map((row) => ({
      id: row.id,
      threadId: row.threadId,
      authorUserId: row.authorUserId ?? null,
      authorName: row.authorName ?? null,
      role: row.role as ChatRole,
      content: row.content,
      provider: row.provider ?? null,
      model: row.model ?? null,
      tokensIn: row.tokensIn,
      tokensOut: row.tokensOut,
      createdAt: row.createdAt.toISOString(),
    }));
    const nextCursor = hasMore ? (messages[0]?.createdAt ?? null) : null;
    return { messages, hasMore, nextCursor };
  }

  async createChatMessage(
    input: CreateChatMessageInput,
  ): Promise<ChatMessageRecord> {
    const [row] = await this.db
      .insert(chatMessages)
      .values({
        threadId: input.threadId,
        authorUserId: input.authorUserId,
        role: input.role,
        content: input.content,
        provider: input.provider,
        model: input.model,
        tokensIn: input.tokensIn,
        tokensOut: input.tokensOut,
      })
      .returning();
    if (!row) throw new Error('Failed to create chat message');

    await this.db
      .update(chatThreads)
      .set({ updatedAt: new Date() })
      .where(eq(chatThreads.id, input.threadId));

    let authorName: string | null = null;
    if (row.authorUserId) {
      const userRows = await this.db
        .select({ displayName: users.displayName })
        .from(users)
        .where(eq(users.id, row.authorUserId))
        .limit(1);
      authorName = userRows[0]?.displayName ?? null;
    }

    return {
      id: row.id,
      threadId: row.threadId,
      authorUserId: row.authorUserId ?? null,
      authorName,
      role: row.role as ChatRole,
      content: row.content,
      provider: row.provider ?? null,
      model: row.model ?? null,
      tokensIn: row.tokensIn,
      tokensOut: row.tokensOut,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private mapUserIntegration(
    row: typeof userIntegrations.$inferSelect,
  ): StoredUserIntegration {
    return {
      id: row.id,
      workspaceId: row.workspaceId,
      userId: row.userId,
      provider: row.provider as IntegrationProvider,
      status: row.status as IntegrationStoredStatus,
      scopes: row.scopes ?? [],
      encryptedAccessToken:
        (row.encryptedAccessToken as EncryptedEnvelope | null) ?? null,
      encryptedRefreshToken:
        (row.encryptedRefreshToken as EncryptedEnvelope | null) ?? null,
      tokenExpiresAt: row.tokenExpiresAt ? row.tokenExpiresAt.toISOString() : null,
      accountLabel: row.accountLabel ?? null,
      metadata: row.metadataJson ?? {},
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async listUserIntegrations(
    workspaceId: string,
    userId: string,
  ): Promise<StoredUserIntegration[]> {
    const rows = await this.db
      .select()
      .from(userIntegrations)
      .where(
        and(
          eq(userIntegrations.workspaceId, workspaceId),
          eq(userIntegrations.userId, userId),
        ),
      );
    return rows.map((row) => this.mapUserIntegration(row));
  }

  async getUserIntegration(
    workspaceId: string,
    userId: string,
    provider: IntegrationProvider,
  ): Promise<StoredUserIntegration | null> {
    const rows = await this.db
      .select()
      .from(userIntegrations)
      .where(
        and(
          eq(userIntegrations.workspaceId, workspaceId),
          eq(userIntegrations.userId, userId),
          eq(userIntegrations.provider, provider),
        ),
      )
      .limit(1);
    return rows[0] ? this.mapUserIntegration(rows[0]) : null;
  }

  async upsertUserIntegration(
    input: UpsertUserIntegrationInput,
  ): Promise<StoredUserIntegration> {
    const existing = await this.getUserIntegration(
      input.workspaceId,
      input.userId,
      input.provider,
    );
    const nextRefresh =
      input.encryptedRefreshToken !== undefined
        ? input.encryptedRefreshToken
        : (existing?.encryptedRefreshToken ?? null);
    const nextExpires =
      input.tokenExpiresAt !== undefined
        ? input.tokenExpiresAt
          ? new Date(input.tokenExpiresAt)
          : null
        : existing?.tokenExpiresAt
          ? new Date(existing.tokenExpiresAt)
          : null;
    const nextLabel =
      input.accountLabel !== undefined
        ? input.accountLabel
        : (existing?.accountLabel ?? null);
    const nextMeta = input.metadata ?? existing?.metadata ?? {};

    const [row] = await this.db
      .insert(userIntegrations)
      .values({
        workspaceId: input.workspaceId,
        userId: input.userId,
        provider: input.provider,
        status: input.status,
        scopes: input.scopes,
        encryptedAccessToken: input.encryptedAccessToken,
        encryptedRefreshToken: nextRefresh,
        tokenExpiresAt: nextExpires,
        accountLabel: nextLabel,
        metadataJson: nextMeta,
      })
      .onConflictDoUpdate({
        target: [
          userIntegrations.workspaceId,
          userIntegrations.userId,
          userIntegrations.provider,
        ],
        set: {
          status: input.status,
          scopes: input.scopes,
          encryptedAccessToken: input.encryptedAccessToken,
          encryptedRefreshToken: nextRefresh,
          tokenExpiresAt: nextExpires,
          accountLabel: nextLabel,
          metadataJson: nextMeta,
          updatedAt: new Date(),
        },
      })
      .returning();
    if (!row) throw new Error('Failed to upsert user integration');
    return this.mapUserIntegration(row);
  }

  async deleteUserIntegration(
    workspaceId: string,
    userId: string,
    provider: IntegrationProvider,
  ): Promise<boolean> {
    const deleted = await this.db
      .delete(userIntegrations)
      .where(
        and(
          eq(userIntegrations.workspaceId, workspaceId),
          eq(userIntegrations.userId, userId),
          eq(userIntegrations.provider, provider),
        ),
      )
      .returning({ id: userIntegrations.id });
    return deleted.length > 0;
  }

  private mapCustomProvider(
    row: typeof customProviders.$inferSelect,
  ): StoredCustomProvider {
    return {
      id: row.id,
      providerId: row.providerId,
      workspaceId: row.workspaceId,
      ownerUserId: row.ownerUserId,
      scope: row.scope as ByokScope,
      name: row.name,
      protocol: row.protocol as AIProtocol,
      baseUrl: row.baseUrl,
      defaultModel: row.defaultModel,
      requiresApiKey: row.requiresApiKey,
      maskedPreview: row.maskedPreview,
      envelope: (row.envelopeJson as EncryptedEnvelope | null) ?? null,
      extraHeaders: row.extraHeadersJson ?? {},
      capabilities: row.capabilitiesJson,
      priority: row.priority,
      cachedModels: row.cachedModelsJson ?? [],
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async listCustomProviders(
    workspaceId: string,
    userId: string,
    _role: WorkspaceRole,
  ): Promise<StoredCustomProvider[]> {
    try {
      const rows = await this.db
        .select()
        .from(customProviders)
        .where(eq(customProviders.workspaceId, workspaceId));
      return rows
        .filter((r) => r.scope === 'workspace' || r.ownerUserId === userId)
        .map((r) => this.mapCustomProvider(r))
        .sort((a, b) => a.priority - b.priority || a.name.localeCompare(b.name));
    } catch (err) {
      if (getPgErrorCode(err) === '42P01') {
        this.warnMissingCustomProvidersOnce();
        return [];
      }
      throw err;
    }
  }

  async getCustomProvider(
    workspaceId: string,
    providerId: string,
  ): Promise<StoredCustomProvider | null> {
    try {
      const [row] = await this.db
        .select()
        .from(customProviders)
        .where(
          and(
            eq(customProviders.workspaceId, workspaceId),
            eq(customProviders.providerId, providerId),
          ),
        )
        .limit(1);
      return row ? this.mapCustomProvider(row) : null;
    } catch (err) {
      if (getPgErrorCode(err) === '42P01') {
        this.warnMissingCustomProvidersOnce();
        return null;
      }
      throw err;
    }
  }

  async createCustomProvider(
    input: CreateCustomProviderStoreInput,
  ): Promise<StoredCustomProvider> {
    try {
      const [row] = await this.db
        .insert(customProviders)
        .values({
          workspaceId: input.workspaceId,
          ownerUserId: input.ownerUserId,
          scope: input.scope,
          providerId: input.providerId,
          name: input.name,
          protocol: input.protocol,
          baseUrl: input.baseUrl,
          defaultModel: input.defaultModel,
          requiresApiKey: input.requiresApiKey,
          maskedPreview: input.maskedPreview,
          envelopeJson: input.envelope,
          extraHeadersJson: input.extraHeaders,
          capabilitiesJson: input.capabilities,
          priority: input.priority,
          cachedModelsJson: input.cachedModels ?? [],
        })
        .returning();
      if (!row) throw new Error('Failed to create custom provider');
      return this.mapCustomProvider(row);
    } catch (err) {
      if (getPgErrorCode(err) === '42P01') {
        this.warnMissingCustomProvidersOnce();
        throw new StorePendingMigrationError(
          'La tabla custom_providers aún no está migrada en PostgreSQL. Ejecuta pnpm db:migrate (migración 0008_custom_providers.sql).',
        );
      }
      throw err;
    }
  }

  async updateCustomProvider(
    id: string,
    patch: UpdateCustomProviderStoreInput,
  ): Promise<StoredCustomProvider | null> {
    const setValues: Record<string, unknown> = { updatedAt: new Date() };
    if (patch.name !== undefined) setValues.name = patch.name;
    if (patch.protocol !== undefined) setValues.protocol = patch.protocol;
    if (patch.baseUrl !== undefined) setValues.baseUrl = patch.baseUrl;
    if (patch.defaultModel !== undefined)
      setValues.defaultModel = patch.defaultModel;
    if (patch.requiresApiKey !== undefined)
      setValues.requiresApiKey = patch.requiresApiKey;
    if (patch.maskedPreview !== undefined)
      setValues.maskedPreview = patch.maskedPreview;
    if (patch.envelope !== undefined) setValues.envelopeJson = patch.envelope;
    if (patch.extraHeaders !== undefined)
      setValues.extraHeadersJson = patch.extraHeaders;
    if (patch.capabilities !== undefined)
      setValues.capabilitiesJson = patch.capabilities;
    if (patch.priority !== undefined) setValues.priority = patch.priority;
    if (patch.cachedModels !== undefined)
      setValues.cachedModelsJson = patch.cachedModels;

    try {
      const [row] = await this.db
        .update(customProviders)
        .set(setValues)
        .where(eq(customProviders.id, id))
        .returning();
      return row ? this.mapCustomProvider(row) : null;
    } catch (err) {
      if (getPgErrorCode(err) === '42P01') {
        this.warnMissingCustomProvidersOnce();
        throw new StorePendingMigrationError(
          'La tabla custom_providers aún no está migrada en PostgreSQL. Ejecuta pnpm db:migrate (migración 0008_custom_providers.sql).',
        );
      }
      throw err;
    }
  }

  async deleteCustomProvider(id: string): Promise<boolean> {
    try {
      const deleted = await this.db
        .delete(customProviders)
        .where(eq(customProviders.id, id))
        .returning({ id: customProviders.id });
      return deleted.length > 0;
    } catch (err) {
      if (getPgErrorCode(err) === '42P01') {
        this.warnMissingCustomProvidersOnce();
        throw new StorePendingMigrationError(
          'La tabla custom_providers aún no está migrada en PostgreSQL. Ejecuta pnpm db:migrate (migración 0008_custom_providers.sql).',
        );
      }
      throw err;
    }
  }
}
