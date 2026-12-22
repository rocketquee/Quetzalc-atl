import { randomUUID } from 'node:crypto';
import type {
  AuthProvider,
  AuthUser,
  ContextSnapshot,
  ConversationSummary,
  DecisionImpact,
  DecisionRecord,
  KanbanTask,
  PromptAttachment,
  PromptHistoryEntry,
  PromptTargetAi,
  PromptTaskType,
  WarningCategory,
  WarningSeverity,
  WorkspaceMember,
  WorkspaceMembershipSummary,
  WorkspaceRole,
  WorkspaceWarning,
} from '@quetzalcoatl/contracts';
import { loadLocalContextSnapshot } from './context-loader.js';
import type {
  DataStore,
  PkcePendingState,
  StoredInvitation,
  StoredProviderKey,
  StoredSession,
  StoredWorkspace,
} from './types.js';

interface StoredMembership {
  workspaceId: string;
  userId: string;
  role: WorkspaceRole;
  status: 'active' | 'revoked';
  joinedAt: string;
  revokedAt: string | null;
}

export class InMemoryDataStore implements DataStore {
  readonly mode = 'memory' as const;

  private readonly workspaces = new Map<string, StoredWorkspace>();
  private readonly users = new Map<string, AuthUser>();
  private readonly identityToUser = new Map<string, string>();
  private readonly sessions = new Map<string, StoredSession>();
  private readonly refreshHashToSession = new Map<string, string>();
  private readonly memberships = new Map<string, StoredMembership>();
  private readonly invitations = new Map<string, StoredInvitation>();
  private readonly inviteHashToId = new Map<string, string>();
  private readonly keys = new Map<string, StoredProviderKey>();
  private readonly pkceStates = new Map<string, PkcePendingState>();
  private readonly conversations = new Map<string, ConversationSummary>();
  private readonly tasks = new Map<string, KanbanTask>();
  private readonly warnings = new Map<string, WorkspaceWarning>();
  private readonly decisions = new Map<string, DecisionRecord>();
  private readonly promptHistory: PromptHistoryEntry[] = [];
  private readonly contextSnapshot: ContextSnapshot;

  constructor() {
    const defaultWs: StoredWorkspace = {
      id: 'ws-quetzalcoatl-main',
      name: 'Quetzalcóatl Core',
      slug: 'quetzalcoatl-core',
      allowedProviders: ['openai', 'gemini', 'anthropic', 'groq', 'openrouter'],
      createdAt: new Date().toISOString(),
    };
    this.workspaces.set(defaultWs.id, defaultWs);
    this.contextSnapshot = loadLocalContextSnapshot();

    const now = new Date().toISOString();
    const seedTasks: KanbanTask[] = [
      {
        id: 'task-seed-1',
        workspaceId: defaultWs.id,
        title: 'Configurar Google OAuth 2.0 + PKCE en consola GCP',
        description:
          'Registrar cliente con URI loopback RFC 8252 y guardar client_secret solo en el backend.',
        column: 'todo',
        priority: 'high',
        assigneeUserId: null,
        labels: ['auth', 'fase-1'],
        dueDate: new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10),
        changesetId: null,
        researchEntryId: null,
        googleCalendarEventId: null,
        createdByUserId: 'system',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'task-seed-2',
        workspaceId: defaultWs.id,
        title: 'Validar bóveda BYOK dual (server_vault + OS Keychain)',
        description:
          'Probar cifrado AES-256-GCM y envío efímero x-local-provider-key con API key de prueba.',
        column: 'in_progress',
        priority: 'high',
        assigneeUserId: null,
        labels: ['seguridad', 'byok'],
        dueDate: new Date(Date.now() + 4 * 86400000).toISOString().slice(0, 10),
        changesetId: null,
        researchEntryId: null,
        googleCalendarEventId: null,
        createdByUserId: 'system',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'task-seed-3',
        workspaceId: defaultWs.id,
        title: 'Registrar GitHub App de privilegio mínimo (Fase 2)',
        description:
          'Activar Branch Protection en main y webhook HMAC-SHA256 hacia /api/webhooks/github.',
        column: 'in_audit',
        priority: 'medium',
        assigneeUserId: null,
        labels: ['github', 'fase-2'],
        dueDate: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
        changesetId: 'CS-001',
        researchEntryId: null,
        googleCalendarEventId: null,
        createdByUserId: 'system',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'task-seed-4',
        workspaceId: defaultWs.id,
        title: 'Documentación base y arquitectura aprobada (Fase 0)',
        description:
          'Publicados CONTEXT.md, ARQUITECTURA.md, ROADMAP.md e INCONSISTENCIAS_Y_RIESGOS.md en main.',
        column: 'done',
        priority: 'low',
        assigneeUserId: null,
        labels: ['docs', 'fase-0'],
        dueDate: null,
        changesetId: null,
        researchEntryId: null,
        googleCalendarEventId: null,
        createdByUserId: 'system',
        createdAt: now,
        updatedAt: now,
      },
    ];
    for (const task of seedTasks) {
      this.tasks.set(task.id, task);
    }

    const seedWarnings: WorkspaceWarning[] = [
      {
        id: 'warn-seed-1',
        workspaceId: defaultWs.id,
        severity: 'critical',
        category: 'protected_path',
        title: 'Rutas protegidas modificadas en #CS-101',
        description:
          'El ChangeSet toca packages/crypto/src/envelope.ts y .github/workflows/ci.yml. Exige revisión y cierre de owner/admin antes de fusionar a main.',
        status: 'open',
        affectedFiles: [
          'packages/crypto/src/envelope.ts',
          '.github/workflows/ci.yml',
        ],
        changesetId: 'CS-101',
        reviewedByUserId: null,
        reviewedAt: null,
        createdAt: now,
      },
      {
        id: 'warn-seed-2',
        workspaceId: defaultWs.id,
        severity: 'warning',
        category: 'byok_budget',
        title: 'Proveedores BYOK pendientes de vincular',
        description:
          'Configura al menos una API key cifrada (server_vault o OS Keychain) para habilitar el refinamiento IA en Prompt Studio y Chat Multi-IA.',
        status: 'open',
        affectedFiles: [],
        changesetId: null,
        reviewedByUserId: null,
        reviewedAt: null,
        createdAt: now,
      },
      {
        id: 'warn-seed-3',
        workspaceId: defaultWs.id,
        severity: 'info',
        category: 'stale_context',
        title: 'CONTEXT.md sincronizado en v0.2.0-phase1',
        description:
          'Todos los módulos del workspace operan sobre la misma versión maestra de contexto.',
        status: 'reviewed',
        affectedFiles: ['CONTEXT.md'],
        changesetId: null,
        reviewedByUserId: 'system',
        reviewedAt: now,
        createdAt: now,
      },
    ];
    for (const w of seedWarnings) {
      this.warnings.set(w.id, w);
    }

    const seedDecisions: DecisionRecord[] = [
      {
        id: 'dec-seed-1',
        workspaceId: defaultWs.id,
        code: 'ADR-001',
        title: 'Tauri v2 + React 19 como app de escritorio instalable',
        summary:
          'Prioriza binarios ligeros (~10–15 MB), OS Keychain nativo y loopback OAuth RFC 8252 sobre Electron.',
        impact: 'high',
        status: 'approved',
        affectedFiles: ['apps/desktop/src-tauri/Cargo.toml', 'apps/desktop/src-tauri/src/lib.rs'],
        changesetId: 'CS-101',
        prUrl: 'https://github.com/rocketquee/Quetzalc-atl/pull/new/feat/phase-1-foundation',
        authorUserId: 'system',
        createdAt: now,
      },
      {
        id: 'dec-seed-2',
        workspaceId: defaultWs.id,
        code: 'ADR-003',
        title: 'Bóveda BYOK dual (AES-256-GCM + OS Keychain solo local)',
        summary:
          'Combina Envelope Encryption en servidor para auditorías y sincronización con un modo opcional solo local sin persistencia en BD.',
        impact: 'high',
        status: 'approved',
        affectedFiles: ['packages/crypto/src/envelope.ts', 'apps/api/src/routes/keys.ts'],
        changesetId: 'CS-101',
        prUrl: 'https://github.com/rocketquee/Quetzalc-atl/pull/new/feat/phase-1-foundation',
        authorUserId: 'system',
        createdAt: now,
      },
      {
        id: 'dec-seed-3',
        workspaceId: defaultWs.id,
        code: 'ADR-006',
        title: 'Cola pg-boss sobre PostgreSQL 16 (sin Redis en MVP)',
        summary:
          'Reduce costos e infraestructura en Fases 1–2 manteniendo colas tipadas y migraciones idempotentes.',
        impact: 'medium',
        status: 'approved',
        affectedFiles: ['packages/db/src/queue.ts', 'packages/db/drizzle/0001_online_ready.sql'],
        changesetId: 'CS-101',
        prUrl: null,
        authorUserId: 'system',
        createdAt: now,
      },
      {
        id: 'dec-seed-4',
        workspaceId: defaultWs.id,
        code: 'ADR-007',
        title: 'Invitaciones QTZ-XXXX-XXXX y offboarding inmediato',
        summary:
          'Canje atómico en BD con revocación instantánea de sesiones y protección del último owner activo.',
        impact: 'medium',
        status: 'approved',
        affectedFiles: ['apps/api/src/routes/invitations.ts', 'apps/api/src/store/postgres-store.ts'],
        changesetId: 'CS-101',
        prUrl: null,
        authorUserId: 'system',
        createdAt: now,
      },
    ];
    for (const d of seedDecisions) {
      this.decisions.set(d.id, d);
    }
  }

  private membershipKey(workspaceId: string, userId: string): string {
    return `${workspaceId}:${userId}`;
  }

  async getDefaultWorkspace(): Promise<StoredWorkspace> {
    const ws = this.workspaces.get('ws-quetzalcoatl-main');
    if (!ws) throw new Error('Default workspace missing');
    return ws;
  }

  async getWorkspace(workspaceId: string): Promise<StoredWorkspace | null> {
    return this.workspaces.get(workspaceId) ?? null;
  }

  async findOrCreateUserByIdentity(input: {
    provider: AuthProvider;
    providerSubject: string;
    email: string;
    displayName: string;
    avatarUrl?: string | null;
  }): Promise<AuthUser> {
    const identityKey = `${input.provider}:${input.providerSubject}`;
    const existingByIdentity = this.identityToUser.get(identityKey);
    if (existingByIdentity) {
      const u = this.users.get(existingByIdentity);
      if (u) return u;
    }

    const emailNormalized = input.email.toLowerCase();
    for (const user of this.users.values()) {
      if (user.email.toLowerCase() === emailNormalized) {
        this.identityToUser.set(identityKey, user.id);
        return user;
      }
    }

    const user: AuthUser = {
      id: `usr-${randomUUID()}`,
      email: emailNormalized,
      displayName: input.displayName,
      avatarUrl: input.avatarUrl ?? null,
      primaryProvider: input.provider,
    };
    this.users.set(user.id, user);
    this.identityToUser.set(identityKey, user.id);
    return user;
  }

  async getUserById(userId: string): Promise<AuthUser | null> {
    return this.users.get(userId) ?? null;
  }

  async createSession(input: {
    userId: string;
    refreshTokenHash: string;
    expiresAt: string;
  }): Promise<StoredSession> {
    const session: StoredSession = {
      id: `ses-${randomUUID()}`,
      userId: input.userId,
      refreshTokenHash: input.refreshTokenHash,
      expiresAt: input.expiresAt,
      revokedAt: null,
    };
    this.sessions.set(session.id, session);
    this.refreshHashToSession.set(session.refreshTokenHash, session.id);
    return session;
  }

  async findSessionByRefreshHash(
    refreshTokenHash: string,
  ): Promise<StoredSession | null> {
    const id = this.refreshHashToSession.get(refreshTokenHash);
    if (!id) return null;
    return this.sessions.get(id) ?? null;
  }

  async isSessionActive(sessionId: string): Promise<boolean> {
    const session = this.sessions.get(sessionId);
    if (!session || session.revokedAt) return false;
    return new Date(session.expiresAt).getTime() > Date.now();
  }

  async revokeSession(sessionId: string): Promise<void> {
    const session = this.sessions.get(sessionId);
    if (session && !session.revokedAt) {
      session.revokedAt = new Date().toISOString();
    }
  }

  async revokeAllUserSessions(userId: string): Promise<void> {
    const now = new Date().toISOString();
    for (const session of this.sessions.values()) {
      if (session.userId === userId && !session.revokedAt) {
        session.revokedAt = now;
      }
    }
  }

  async ensureMembership(input: {
    workspaceId: string;
    userId: string;
    role: WorkspaceRole;
  }): Promise<WorkspaceMembershipSummary> {
    const ws = this.workspaces.get(input.workspaceId);
    if (!ws) throw new Error('Workspace not found');

    const key = this.membershipKey(input.workspaceId, input.userId);
    const existing = this.memberships.get(key);
    const member: StoredMembership = existing ?? {
      workspaceId: input.workspaceId,
      userId: input.userId,
      role: input.role,
      status: 'active',
      joinedAt: new Date().toISOString(),
      revokedAt: null,
    };
    if (existing && existing.status === 'revoked') {
      member.status = 'active';
      member.revokedAt = null;
      member.role = input.role;
    }
    this.memberships.set(key, member);
    return {
      workspaceId: ws.id,
      workspaceName: ws.name,
      workspaceSlug: ws.slug,
      role: member.role,
      status: member.status,
    };
  }

  async getActiveMembership(
    workspaceId: string,
    userId: string,
  ): Promise<WorkspaceMembershipSummary | null> {
    const m = this.memberships.get(this.membershipKey(workspaceId, userId));
    if (!m || m.status !== 'active') return null;
    const ws = this.workspaces.get(workspaceId);
    if (!ws) return null;
    return {
      workspaceId: ws.id,
      workspaceName: ws.name,
      workspaceSlug: ws.slug,
      role: m.role,
      status: m.status,
    };
  }

  async listUserMemberships(
    userId: string,
  ): Promise<WorkspaceMembershipSummary[]> {
    const out: WorkspaceMembershipSummary[] = [];
    for (const m of this.memberships.values()) {
      if (m.userId === userId && m.status === 'active') {
        const ws = this.workspaces.get(m.workspaceId);
        if (ws) {
          out.push({
            workspaceId: ws.id,
            workspaceName: ws.name,
            workspaceSlug: ws.slug,
            role: m.role,
            status: m.status,
          });
        }
      }
    }
    return out;
  }

  async listWorkspaceMembers(workspaceId: string): Promise<WorkspaceMember[]> {
    const out: WorkspaceMember[] = [];
    for (const m of this.memberships.values()) {
      if (m.workspaceId !== workspaceId) continue;
      const user = this.users.get(m.userId);
      if (!user) continue;
      out.push({
        userId: user.id,
        email: user.email,
        displayName: user.displayName,
        role: m.role,
        status: m.status,
        joinedAt: m.joinedAt,
        revokedAt: m.revokedAt,
      });
    }
    return out;
  }

  async revokeMember(
    workspaceId: string,
    targetUserId: string,
  ): Promise<{ ok: boolean; reason?: string }> {
    const target = this.memberships.get(
      this.membershipKey(workspaceId, targetUserId),
    );
    if (!target || target.status === 'revoked') {
      return { ok: false, reason: 'Miembro no encontrado o ya revocado' };
    }
    if (target.role === 'owner') {
      let activeOwners = 0;
      for (const m of this.memberships.values()) {
        if (
          m.workspaceId === workspaceId &&
          m.role === 'owner' &&
          m.status === 'active'
        ) {
          activeOwners++;
        }
      }
      if (activeOwners <= 1) {
        return {
          ok: false,
          reason: 'No se puede revocar al último owner activo del workspace',
        };
      }
    }
    target.status = 'revoked';
    target.revokedAt = new Date().toISOString();
    await this.revokeAllUserSessions(targetUserId);
    return { ok: true };
  }

  async savePkceState(entry: PkcePendingState): Promise<void> {
    const cutoff = Date.now() - 10 * 60 * 1000;
    for (const [k, v] of this.pkceStates.entries()) {
      if (v.createdAt <= cutoff) {
        this.pkceStates.delete(k);
      }
    }
    this.pkceStates.set(entry.state, entry);
  }

  async consumePkceState(state: string): Promise<PkcePendingState | null> {
    const entry = this.pkceStates.get(state) ?? null;
    if (!entry) return null;
    this.pkceStates.delete(state);
    if (entry.createdAt + 10 * 60 * 1000 <= Date.now()) {
      return null;
    }
    return entry;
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
    const inv: StoredInvitation = {
      id: `inv-${randomUUID()}`,
      workspaceId: input.workspaceId,
      codeHash: input.codeHash,
      codeHint: input.codeHint,
      role: input.role,
      maxUses: input.maxUses,
      usedCount: 0,
      expiresAt: input.expiresAt,
      revokedAt: null,
      note: input.note ?? null,
      createdByUserId: input.createdByUserId,
      createdAt: new Date().toISOString(),
    };
    this.invitations.set(inv.id, inv);
    this.inviteHashToId.set(inv.codeHash, inv.id);
    return inv;
  }

  async listInvitations(workspaceId: string): Promise<StoredInvitation[]> {
    return [...this.invitations.values()].filter(
      (i) => i.workspaceId === workspaceId,
    );
  }

  async revokeInvitation(
    workspaceId: string,
    invitationId: string,
  ): Promise<StoredInvitation | null> {
    const inv = this.invitations.get(invitationId);
    if (!inv || inv.workspaceId !== workspaceId) return null;
    inv.revokedAt = new Date().toISOString();
    return inv;
  }

  async redeemInvitation(
    codeHash: string,
    userId: string,
  ): Promise<
    | { ok: true; membership: WorkspaceMembershipSummary }
    | { ok: false; status: number; error: string }
  > {
    const invId = this.inviteHashToId.get(codeHash);
    const inv = invId ? this.invitations.get(invId) : undefined;
    if (!inv) {
      return { ok: false, status: 404, error: 'Código de invitación inválido' };
    }
    if (inv.revokedAt) {
      return { ok: false, status: 410, error: 'Este código fue revocado' };
    }
    if (new Date(inv.expiresAt).getTime() <= Date.now()) {
      return { ok: false, status: 410, error: 'Este código ha expirado' };
    }
    if (inv.usedCount >= inv.maxUses) {
      return {
        ok: false,
        status: 409,
        error: 'Este código alcanzó el límite máximo de usos',
      };
    }

    inv.usedCount += 1;
    const membership = await this.ensureMembership({
      workspaceId: inv.workspaceId,
      userId,
      role: inv.role,
    });
    return { ok: true, membership };
  }

  async listProviderKeys(
    workspaceId: string,
    requesterUserId: string,
    requesterRole: WorkspaceRole,
  ): Promise<StoredProviderKey[]> {
    const isAdmin = requesterRole === 'owner' || requesterRole === 'admin';
    return [...this.keys.values()].filter((k) => {
      if (k.workspaceId !== workspaceId) return false;
      if (k.scope === 'personal') return k.ownerUserId === requesterUserId;
      return isAdmin || k.status === 'active';
    });
  }

  async getProviderKeyById(keyId: string): Promise<StoredProviderKey | null> {
    return this.keys.get(keyId) ?? null;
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
    const record: StoredProviderKey = {
      id: `key-${randomUUID()}`,
      workspaceId: input.workspaceId,
      ownerUserId: input.ownerUserId,
      provider: input.provider,
      scope: input.scope,
      storageMode: input.storageMode,
      label: input.label,
      maskedPreview: input.maskedPreview,
      envelope: input.envelope,
      status: 'active',
      monthlyBudgetUsd: input.monthlyBudgetUsd ?? null,
      lastValidatedAt: null,
      createdAt: new Date().toISOString(),
    };
    this.keys.set(record.id, record);
    return record;
  }

  async updateProviderKeyValidation(
    keyId: string,
    status: 'active' | 'invalid',
  ): Promise<StoredProviderKey | null> {
    const record = this.keys.get(keyId);
    if (!record) return null;
    record.status = status;
    record.lastValidatedAt = new Date().toISOString();
    return record;
  }

  async deleteProviderKey(keyId: string): Promise<void> {
    this.keys.delete(keyId);
  }

  async getActiveContext(_workspaceId: string): Promise<ContextSnapshot> {
    return this.contextSnapshot;
  }

  async listConversations(
    workspaceId: string,
    userId: string,
  ): Promise<ConversationSummary[]> {
    return [...this.conversations.values()].filter(
      (c) => c.workspaceId === workspaceId && c.id.startsWith(`${userId}:`),
    );
  }

  async upsertConversation(input: {
    id?: string;
    workspaceId: string;
    userId: string;
    title: string;
    provider: ConversationSummary['provider'];
    modelId: string;
    contextVersionId: string;
  }): Promise<ConversationSummary> {
    const id = input.id ?? `${input.userId}:${randomUUID()}`;
    const conv: ConversationSummary = {
      id,
      workspaceId: input.workspaceId,
      title: input.title,
      provider: input.provider,
      modelId: input.modelId,
      contextVersionId: input.contextVersionId,
      updatedAt: new Date().toISOString(),
    };
    this.conversations.set(id, conv);
    return conv;
  }

  async listKanbanTasks(workspaceId: string): Promise<KanbanTask[]> {
    return [...this.tasks.values()].filter((t) => t.workspaceId === workspaceId);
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
    const now = new Date().toISOString();
    const task: KanbanTask = {
      id: `task-${randomUUID()}`,
      workspaceId: input.workspaceId,
      title: input.title,
      description: input.description,
      column: input.column,
      priority: input.priority,
      assigneeUserId: input.assigneeUserId,
      labels: input.labels,
      dueDate: input.dueDate,
      changesetId: input.changesetId,
      researchEntryId: input.researchEntryId,
      googleCalendarEventId: null,
      createdByUserId: input.createdByUserId,
      createdAt: now,
      updatedAt: now,
    };
    this.tasks.set(task.id, task);
    return task;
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
      >
    >,
  ): Promise<KanbanTask | null> {
    const task = this.tasks.get(taskId);
    if (!task || task.workspaceId !== workspaceId) return null;
    Object.assign(task, patch, { updatedAt: new Date().toISOString() });
    return task;
  }

  async deleteKanbanTask(workspaceId: string, taskId: string): Promise<boolean> {
    const task = this.tasks.get(taskId);
    if (!task || task.workspaceId !== workspaceId) return false;
    return this.tasks.delete(taskId);
  }

  async listWarnings(workspaceId: string): Promise<WorkspaceWarning[]> {
    return [...this.warnings.values()].filter(
      (w) => w.workspaceId === workspaceId,
    );
  }

  async getWarningById(
    workspaceId: string,
    warningId: string,
  ): Promise<WorkspaceWarning | null> {
    const w = this.warnings.get(warningId);
    if (!w || w.workspaceId !== workspaceId) return null;
    return w;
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
    const warning: WorkspaceWarning = {
      id: `warn-${randomUUID()}`,
      workspaceId: input.workspaceId,
      severity: input.severity,
      category: input.category,
      title: input.title,
      description: input.description,
      status: 'open',
      affectedFiles: input.affectedFiles,
      changesetId: input.changesetId,
      reviewedByUserId: null,
      reviewedAt: null,
      createdAt: new Date().toISOString(),
    };
    this.warnings.set(warning.id, warning);
    return warning;
  }

  async reviewWarning(
    workspaceId: string,
    warningId: string,
    reviewerUserId: string,
  ): Promise<WorkspaceWarning | null> {
    const w = this.warnings.get(warningId);
    if (!w || w.workspaceId !== workspaceId) return null;
    w.status = 'reviewed';
    w.reviewedByUserId = reviewerUserId;
    w.reviewedAt = new Date().toISOString();
    return w;
  }

  async listDecisions(workspaceId: string): Promise<DecisionRecord[]> {
    return [...this.decisions.values()].filter(
      (d) => d.workspaceId === workspaceId,
    );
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
    const nextNum =
      [...this.decisions.values()].filter(
        (d) => d.workspaceId === input.workspaceId,
      ).length + 8;
    const record: DecisionRecord = {
      id: `dec-${randomUUID()}`,
      workspaceId: input.workspaceId,
      code: `ADR-${String(nextNum).padStart(3, '0')}`,
      title: input.title,
      summary: input.summary,
      impact: input.impact,
      status: input.status,
      affectedFiles: input.affectedFiles,
      changesetId: input.changesetId,
      prUrl: input.prUrl,
      authorUserId: input.authorUserId,
      createdAt: new Date().toISOString(),
    };
    this.decisions.set(record.id, record);
    return record;
  }

  async listPromptHistory(
    workspaceId: string,
    userId: string,
  ): Promise<PromptHistoryEntry[]> {
    return this.promptHistory
      .filter((p) => p.workspaceId === workspaceId && p.userId === userId)
      .slice(0, 25);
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
    const entry: PromptHistoryEntry = {
      id: `prm-${randomUUID()}`,
      ...input,
      createdAt: new Date().toISOString(),
    };
    this.promptHistory.unshift(entry);
    return entry;
  }

  async close(): Promise<void> {
    // No persistent resources to close in memory mode.
  }
}
