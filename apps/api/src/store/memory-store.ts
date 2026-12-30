import { randomUUID } from 'node:crypto';
import {
  BUILTIN_AI_PROVIDERS,
  GOOGLE_CALENDAR_MIN_SCOPE,
  type AIProvider,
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
  type ChatThread,
  type ContextChunkMatch,
  type ContextSnapshot,
  type ContextSourceType,
  type ConversationSummary,
  type DecisionImpact,
  type DecisionRecord,
  type DeterministicAuditSummary,
  type IntegrationProvider,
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
import { cosineSimilarity } from '../modules/context/embeddings.js';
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
  StoredWorkspace,
  UpdateCustomProviderStoreInput,
  UpsertExecutionRunInput,
  UpsertUserIntegrationInput,
  UsageByProviderEntry,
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
  private readonly changesets = new Map<string, ChangeSetRecord>();
  private readonly webhookDeliveries = new Set<string>();
  private readonly contextChunks = new Map<string, StoredContextChunk[]>();
  private readonly researchEntries = new Map<string, ResearchEntry>();
  private readonly calendarIntegrations = new Map<
    string,
    StoredCalendarIntegration
  >();
  private readonly usageRecords: Array<{
    workspaceId: string;
    provider: AIProvider;
    tokens: number;
    estimatedCostUsd: number;
    createdAt: string;
  }> = [];
  private readonly executionRuns = new Map<string, SyncedExecution>();
  private readonly chatThreads = new Map<string, ChatThread>();
  private readonly chatMessages: ChatMessageRecord[] = [];
  private readonly userIntegrations = new Map<string, StoredUserIntegration>();
  private readonly customProviders = new Map<string, StoredCustomProvider>();
  private readonly contextSnapshot: ContextSnapshot;

  constructor() {
    const defaultWs: StoredWorkspace = {
      id: 'ws-quetzalcoatl-main',
      name: 'Quetzalcóatl Core',
      slug: 'quetzalcoatl-core',
      allowedProviders: [...BUILTIN_AI_PROVIDERS],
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

    const seedHeadSha = '9f3c7a2b8d1e4056c2a9f10b3d5e7a8c4b6d2e10';
    const seedAudit: AuditReportRecord = {
      id: 'aud-seed-201',
      changesetId: 'cs-seed-201',
      headSha: seedHeadSha,
      semaphore: 'red',
      deterministicSummary: {
        semaphore: 'red',
        protectedPathsHit: [
          'packages/crypto/src/envelope.ts',
          '.github/workflows/ci.yml',
        ],
        secretFindings: [],
        diffBytes: 1840,
        diffLines: 48,
        exceedsDiffLimit: false,
        failedChecks: [],
        pendingChecks: [],
        checkRuns: [
          { name: 'lint', status: 'completed', conclusion: 'success' },
          { name: 'typecheck', status: 'completed', conclusion: 'success' },
          { name: 'test', status: 'completed', conclusion: 'success' },
          { name: 'gitleaks', status: 'completed', conclusion: 'success' },
          { name: 'protected-paths', status: 'completed', conclusion: 'neutral' },
        ],
        passedAllDeterministic: false,
      },
      semanticSummary: {
        recommendedSemaphore: 'red',
        riskScore: 68,
        summary:
          'Checks de CI en verde, sin secretos detectados. Toca 2 rutas protegidas; requiere revisión explícita de owner/admin antes de fusionar.',
        findings: [
          {
            severity: 'critical',
            file: 'packages/crypto/src/envelope.ts',
            title: 'Ruta protegida de cifrado modificada',
            recommendation:
              'Confirmar que el envelope AES-256-GCM mantiene compatibilidad y cobertura de tests.',
          },
          {
            severity: 'warning',
            file: '.github/workflows/ci.yml',
            title: 'Workflow de CI actualizado',
            recommendation:
              'Verificar que gitleaks y pnpm audit permanezcan obligatorios.',
          },
        ],
        protectedPathAck: true,
        engine: 'deterministic_fallback',
      },
      createdAt: now,
    };

    const seedChangeSet: ChangeSetRecord = {
      id: 'cs-seed-201',
      workspaceId: defaultWs.id,
      authorUserId: 'system',
      title: 'Fase 2 — GitHub App, webhook HMAC y aprobación anti-TOCTOU',
      description:
        'Propuesta demostrativa en rama ai/phase2-audit-demo con Check Runs completados y alerta roja por rutas protegidas.',
      branchName: 'ai/phase2-audit-demo',
      repoFullName: 'rocketquee/Quetzalc-atl',
      installationId: 'demo-inst',
      prNumber: 12,
      prUrl: 'https://github.com/rocketquee/Quetzalc-atl/pull/12',
      headSha: seedHeadSha,
      baseContextVersionId: this.contextSnapshot.contextVersionId,
      status: 'PENDING_ADMIN_APPROVAL',
      needsRebase: false,
      files: [
        {
          path: 'packages/crypto/src/envelope.ts',
          additions: 14,
          deletions: 2,
          protectedPath: true,
          diffLines: [
            { type: 'ctx', text: 'export class EnvelopeCipher {' },
            { type: 'add', text: '  async encryptSecret(plaintext: string) {' },
            { type: 'add', text: '    const dek = randomBytes(32);' },
            { type: 'add', text: '    const iv = randomBytes(12);' },
            { type: 'add', text: '    const cipher = createCipheriv("aes-256-gcm", dek, iv);' },
            { type: 'add', text: '    const wrapped = await this.kms.wrapDek(dek);' },
            { type: 'add', text: '    return { algorithm: "aes-256-gcm", wrapped, ... };' },
            { type: 'ctx', text: '  }' },
            { type: 'ctx', text: '}' },
          ],
        },
        {
          path: '.github/workflows/ci.yml',
          additions: 18,
          deletions: 0,
          protectedPath: true,
          diffLines: [
            { type: 'ctx', text: 'jobs:' },
            { type: 'add', text: '  security:' },
            { type: 'add', text: '    runs-on: ubuntu-latest' },
            { type: 'add', text: '    steps:' },
            { type: 'add', text: '      - uses: gitleaks/gitleaks-action@v2' },
          ],
        },
        {
          path: 'apps/api/src/modules/github/webhook.ts',
          additions: 24,
          deletions: 0,
          diffLines: [
            { type: 'add', text: 'export function verifyGitHubWebhookSignature(rawBody, sig, secret) {' },
            { type: 'add', text: '  return timingSafeEqual(expectedBuf, receivedBuf);' },
            { type: 'add', text: '}' },
          ],
        },
      ],
      diffContent:
        '+ export function verifyGitHubWebhookSignature(rawBody, sig, secret) {\n+   return timingSafeEqual(expectedBuf, receivedBuf);\n+ }',
      latestAudit: seedAudit,
      approvalEvents: [],
      createdAt: now,
      updatedAt: now,
    };
    this.changesets.set(seedChangeSet.id, seedChangeSet);

    const seedResearch: ResearchEntry[] = [
      {
        id: 'res-seed-1',
        workspaceId: defaultWs.id,
        authorUserId: 'system',
        kind: 'benchmark',
        title: 'Evaluación pgvector HNSW vs IVFFlat para contexto multi-repo',
        contentMarkdown:
          'Con vectores de 1536 dimensiones y menos de 500k fragmentos por workspace, el filtro estricto por `workspace_id` + índice HNSW ofrece latencia sub-20ms sin fugas entre equipos.',
        linkedChangesetId: 'cs-seed-201',
        linkedDecisionCode: 'ADR-006',
        tags: ['pgvector', 'rag', 'fase-3'],
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'res-seed-2',
        workspaceId: defaultWs.id,
        authorUserId: 'system',
        kind: 'rfc',
        title: 'Diseño de skill opcional Google Calendar (scope mínimo)',
        contentMarkdown:
          'La sincronización permanece desactivada por defecto para respetar privacidad. Cuando el usuario la habilita, solicita únicamente `calendar.events` mediante OAuth incremental sin alterar la exportación `.ics`.',
        linkedChangesetId: null,
        linkedDecisionCode: 'ADR-001',
        tags: ['calendar', 'oauth', 'privacidad'],
        createdAt: now,
        updatedAt: now,
      },
    ];
    for (const r of seedResearch) {
      this.researchEntries.set(r.id, r);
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

  async createWorkspace(input: {
    name: string;
    slug: string;
  }): Promise<StoredWorkspace> {
    const ws: StoredWorkspace = {
      id: `ws-${randomUUID()}`,
      name: input.name,
      slug: input.slug,
      allowedProviders: [...BUILTIN_AI_PROVIDERS],
      createdAt: new Date().toISOString(),
    };
    this.workspaces.set(ws.id, ws);
    return ws;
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

  async updateProviderKey(
    keyId: string,
    patch: {
      label?: string;
      status?: 'active' | 'invalid';
      monthlyBudgetUsd?: number | null;
      maskedPreview?: string;
      envelope?: StoredProviderKey['envelope'];
    },
  ): Promise<StoredProviderKey | null> {
    const record = this.keys.get(keyId);
    if (!record) return null;
    if (patch.label !== undefined) record.label = patch.label;
    if (patch.status !== undefined) record.status = patch.status;
    if (patch.monthlyBudgetUsd !== undefined) {
      record.monthlyBudgetUsd = patch.monthlyBudgetUsd;
    }
    if (patch.maskedPreview !== undefined) {
      record.maskedPreview = patch.maskedPreview;
    }
    if (patch.envelope !== undefined) {
      record.envelope = patch.envelope;
    }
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
        | 'googleCalendarEventId'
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

  async listChangeSets(workspaceId: string): Promise<ChangeSetRecord[]> {
    return [...this.changesets.values()]
      .filter((cs) => cs.workspaceId === workspaceId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async getChangeSetById(changesetId: string): Promise<ChangeSetRecord | null> {
    return this.changesets.get(changesetId) ?? null;
  }

  async findChangeSetByPr(
    repoFullName: string,
    prNumber: number,
  ): Promise<ChangeSetRecord | null> {
    for (const cs of this.changesets.values()) {
      if (cs.repoFullName === repoFullName && cs.prNumber === prNumber) {
        return cs;
      }
    }
    return null;
  }

  async findChangeSetByBranch(branchName: string): Promise<ChangeSetRecord | null> {
    for (const cs of this.changesets.values()) {
      if (cs.branchName === branchName) return cs;
    }
    return null;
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
    const now = new Date().toISOString();
    const record: ChangeSetRecord = {
      id: `cs-${randomUUID()}`,
      ...input,
      needsRebase: false,
      latestAudit: null,
      approvalEvents: [],
      createdAt: now,
      updatedAt: now,
    };
    this.changesets.set(record.id, record);
    return record;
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
    const cs = this.changesets.get(changesetId);
    if (!cs) return null;
    Object.assign(cs, patch, { updatedAt: new Date().toISOString() });
    return cs;
  }

  async createAuditReport(input: {
    changesetId: string;
    headSha: string;
    semaphore: AuditSemaphore;
    deterministicSummary: DeterministicAuditSummary;
    semanticSummary: SemanticAuditOutput | null;
  }): Promise<AuditReportRecord> {
    const report: AuditReportRecord = {
      id: `aud-${randomUUID()}`,
      changesetId: input.changesetId,
      headSha: input.headSha,
      semaphore: input.semaphore,
      deterministicSummary: input.deterministicSummary,
      semanticSummary: input.semanticSummary,
      createdAt: new Date().toISOString(),
    };
    const cs = this.changesets.get(input.changesetId);
    if (cs) {
      cs.latestAudit = report;
      cs.updatedAt = report.createdAt;
    }
    return report;
  }

  async createApprovalEvent(input: {
    changesetId: string;
    actorUserId: string;
    action: ApprovalAction;
    comment: string | null;
    expectedHeadSha: string | null;
  }): Promise<ApprovalEventRecord> {
    const event: ApprovalEventRecord = {
      id: `apr-${randomUUID()}`,
      changesetId: input.changesetId,
      actorUserId: input.actorUserId,
      action: input.action,
      comment: input.comment,
      expectedHeadSha: input.expectedHeadSha,
      createdAt: new Date().toISOString(),
    };
    const cs = this.changesets.get(input.changesetId);
    if (cs) {
      cs.approvalEvents = [event, ...cs.approvalEvents];
      cs.updatedAt = event.createdAt;
    }
    return event;
  }

  async recordWebhookDelivery(
    deliveryId: string,
    _event: string,
  ): Promise<boolean> {
    if (this.webhookDeliveries.has(deliveryId)) return false;
    this.webhookDeliveries.add(deliveryId);
    return true;
  }

  async replaceContextChunks(
    workspaceId: string,
    _contextVersionId: string,
    chunks: Array<Omit<StoredContextChunk, 'id'>>,
  ): Promise<void> {
    const stored: StoredContextChunk[] = chunks.map((chunk) => ({
      ...chunk,
      workspaceId,
      id: `chk-${randomUUID()}`,
    }));
    this.contextChunks.set(workspaceId, stored);
  }

  async searchContextChunks(
    workspaceId: string,
    queryEmbedding: number[],
    topK: number,
    sourceTypes?: ContextSourceType[],
  ): Promise<ContextChunkMatch[]> {
    const pool = this.contextChunks.get(workspaceId) ?? [];
    const filtered = sourceTypes?.length
      ? pool.filter((c) => sourceTypes.includes(c.sourceType))
      : pool;

    return filtered
      .map((chunk) => ({
        id: chunk.id,
        workspaceId: chunk.workspaceId,
        contextVersionId: chunk.contextVersionId,
        sourcePath: chunk.sourcePath,
        sourceType: chunk.sourceType,
        chunkIndex: chunk.chunkIndex,
        content: chunk.content,
        score: Number(cosineSimilarity(queryEmbedding, chunk.embedding).toFixed(4)),
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, topK);
  }

  async countContextChunks(workspaceId: string): Promise<number> {
    return (this.contextChunks.get(workspaceId) ?? []).length;
  }

  async listResearchEntries(
    workspaceId: string,
    filter?: { kind?: ResearchKind; q?: string },
  ): Promise<ResearchEntry[]> {
    const qNorm = filter?.q?.trim().toLowerCase();
    return [...this.researchEntries.values()]
      .filter((entry) => {
        if (entry.workspaceId !== workspaceId) return false;
        if (filter?.kind && entry.kind !== filter.kind) return false;
        if (qNorm) {
          const hay =
            `${entry.title} ${entry.contentMarkdown} ${entry.tags.join(' ')} ${entry.linkedDecisionCode ?? ''}`.toLowerCase();
          if (!hay.includes(qNorm)) return false;
        }
        return true;
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async getResearchEntryById(
    workspaceId: string,
    entryId: string,
  ): Promise<ResearchEntry | null> {
    const entry = this.researchEntries.get(entryId);
    if (!entry || entry.workspaceId !== workspaceId) return null;
    return entry;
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
    const now = new Date().toISOString();
    const entry: ResearchEntry = {
      id: `res-${randomUUID()}`,
      ...input,
      createdAt: now,
      updatedAt: now,
    };
    this.researchEntries.set(entry.id, entry);
    return entry;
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
    const entry = this.researchEntries.get(entryId);
    if (!entry || entry.workspaceId !== workspaceId) return null;
    if (patch.kind !== undefined) entry.kind = patch.kind;
    if (patch.title !== undefined) entry.title = patch.title;
    if (patch.contentMarkdown !== undefined)
      entry.contentMarkdown = patch.contentMarkdown;
    if (patch.linkedChangesetId !== undefined)
      entry.linkedChangesetId = patch.linkedChangesetId;
    if (patch.linkedDecisionCode !== undefined)
      entry.linkedDecisionCode = patch.linkedDecisionCode;
    if (patch.tags !== undefined) entry.tags = patch.tags;
    entry.updatedAt = new Date().toISOString();
    return entry;
  }

  async deleteResearchEntry(
    workspaceId: string,
    entryId: string,
  ): Promise<boolean> {
    const entry = this.researchEntries.get(entryId);
    if (!entry || entry.workspaceId !== workspaceId) return false;
    return this.researchEntries.delete(entryId);
  }

  async getCalendarIntegration(
    workspaceId: string,
    userId: string,
  ): Promise<StoredCalendarIntegration | null> {
    return this.calendarIntegrations.get(`${workspaceId}:${userId}`) ?? null;
  }

  async getEnabledWorkspaceCalendarIntegration(
    workspaceId: string,
  ): Promise<StoredCalendarIntegration | null> {
    for (const item of this.calendarIntegrations.values()) {
      if (item.workspaceId === workspaceId && item.enabled) return item;
    }
    return null;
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
    const key = `${input.workspaceId}:${input.userId}`;
    const existing = this.calendarIntegrations.get(key);
    const updated: StoredCalendarIntegration = {
      id: existing?.id ?? `cal-${randomUUID()}`,
      workspaceId: input.workspaceId,
      userId: input.userId,
      enabled: input.enabled,
      calendarId: input.calendarId,
      scope: GOOGLE_CALENDAR_MIN_SCOPE,
      encryptedToken:
        input.encryptedToken !== undefined
          ? input.encryptedToken
          : (existing?.encryptedToken ?? null),
      lastSyncedAt:
        input.lastSyncedAt !== undefined
          ? input.lastSyncedAt
          : (existing?.lastSyncedAt ?? null),
      lastSyncStatus: input.lastSyncStatus ?? existing?.lastSyncStatus ?? 'idle',
      lastSyncError:
        input.lastSyncError !== undefined
          ? input.lastSyncError
          : (existing?.lastSyncError ?? null),
      updatedAt: new Date().toISOString(),
    };
    this.calendarIntegrations.set(key, updated);
    return updated;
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
    this.usageRecords.push({
      workspaceId: input.workspaceId,
      provider: input.provider,
      tokens: input.promptTokens + input.completionTokens,
      estimatedCostUsd: input.estimatedCostUsd,
      createdAt: new Date().toISOString(),
    });
  }

  async listUsageByProvider(
    workspaceId: string,
  ): Promise<Record<string, UsageByProviderEntry>> {
    const out: Record<string, UsageByProviderEntry> = {};
    for (const p of BUILTIN_AI_PROVIDERS) {
      out[p] = { requests: 0, tokens: 0, estimatedCostUsd: 0 };
    }
    for (const rec of this.usageRecords) {
      if (rec.workspaceId !== workspaceId) continue;
      const bucket =
        out[rec.provider] ??
        (out[rec.provider] = { requests: 0, tokens: 0, estimatedCostUsd: 0 });
      bucket.requests += 1;
      bucket.tokens += rec.tokens;
      bucket.estimatedCostUsd = Number(
        (bucket.estimatedCostUsd + rec.estimatedCostUsd).toFixed(6),
      );
    }
    return out;
  }

  async getMetricsTimeseries(
    workspaceId: string,
    days: number,
  ): Promise<MetricsTimeseriesPoint[]> {
    const { buckets, since } = buildTimeseriesBuckets(days);
    const byDate = new Map(buckets.map((b) => [b.date, b]));
    const sinceMs = since.getTime();

    for (const rec of this.usageRecords) {
      if (rec.workspaceId !== workspaceId) continue;
      if (Date.parse(rec.createdAt) < sinceMs) continue;
      const bucket = byDate.get(rec.createdAt.slice(0, 10));
      if (!bucket) continue;
      bucket.usageRequests += 1;
      bucket.tokens += rec.tokens;
    }

    for (const cs of this.changesets.values()) {
      if (cs.workspaceId !== workspaceId) continue;
      if (Date.parse(cs.createdAt) >= sinceMs) {
        const bucket = byDate.get(cs.createdAt.slice(0, 10));
        if (bucket) bucket.auditEvents += 1;
      }
      if (cs.latestAudit && Date.parse(cs.latestAudit.createdAt) >= sinceMs) {
        const bucket = byDate.get(cs.latestAudit.createdAt.slice(0, 10));
        if (bucket) bucket.auditEvents += 1;
      }
    }

    for (const run of this.executionRuns.values()) {
      if (run.workspaceId !== workspaceId) continue;
      if (Date.parse(run.startedAt) < sinceMs) continue;
      const bucket = byDate.get(run.startedAt.slice(0, 10));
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
    return Array.from(this.executionRuns.values())
      .filter((r) => r.workspaceId === workspaceId)
      .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))
      .slice(0, safeLimit);
  }

  async upsertExecutionRun(
    input: UpsertExecutionRunInput,
  ): Promise<SyncedExecution> {
    const compositeKey = `${input.workspaceId}:${input.clientRunId}`;
    const existing = this.executionRuns.get(compositeKey);
    const nowIso = new Date().toISOString();
    const record: SyncedExecution = {
      id: existing?.id ?? randomUUID(),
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
      startedAt: input.startedAt,
      createdAt: existing?.createdAt ?? nowIso,
    };
    this.executionRuns.set(compositeKey, record);
    return record;
  }

  private withLastPreview(thread: ChatThread): ChatThread {
    let latest: ChatMessageRecord | undefined;
    for (const msg of this.chatMessages) {
      if (msg.threadId !== thread.id) continue;
      if (!latest || Date.parse(msg.createdAt) >= Date.parse(latest.createdAt)) {
        latest = msg;
      }
    }
    return {
      ...thread,
      lastMessagePreview: latest ? latest.content.slice(0, 96) : null,
    };
  }

  async getOrCreateMasterChatThread(workspaceId: string): Promise<ChatThread> {
    for (const thread of this.chatThreads.values()) {
      if (thread.workspaceId === workspaceId && thread.scope === 'master') {
        return this.withLastPreview(thread);
      }
    }
    const nowIso = new Date().toISOString();
    const created: ChatThread = {
      id: randomUUID(),
      workspaceId,
      scope: 'master',
      ownerUserId: null,
      title: 'Chat Maestro',
      provider: 'openrouter',
      model: 'openai/gpt-4o-mini',
      systemPrompt: null,
      lastMessagePreview: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    this.chatThreads.set(created.id, created);
    return created;
  }

  async listPersonalChatThreads(
    workspaceId: string,
    ownerUserId: string,
  ): Promise<ChatThread[]> {
    return Array.from(this.chatThreads.values())
      .filter(
        (t) =>
          t.workspaceId === workspaceId &&
          t.scope === 'personal' &&
          t.ownerUserId === ownerUserId,
      )
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
      .map((t) => this.withLastPreview(t));
  }

  async getChatThreadById(threadId: string): Promise<ChatThread | null> {
    const found = this.chatThreads.get(threadId);
    return found ? this.withLastPreview(found) : null;
  }

  async createChatThread(input: CreateChatThreadInput): Promise<ChatThread> {
    const nowIso = new Date().toISOString();
    const created: ChatThread = {
      id: randomUUID(),
      workspaceId: input.workspaceId,
      scope: input.scope,
      ownerUserId: input.ownerUserId,
      title: input.title,
      provider: input.provider,
      model: input.model,
      systemPrompt: input.systemPrompt,
      lastMessagePreview: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    this.chatThreads.set(created.id, created);
    return created;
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
    const existing = this.chatThreads.get(threadId);
    if (!existing) return null;
    const updated: ChatThread = {
      ...existing,
      title: patch.title ?? existing.title,
      provider: patch.provider ?? existing.provider,
      model: patch.model ?? existing.model,
      systemPrompt:
        patch.systemPrompt !== undefined
          ? patch.systemPrompt
          : existing.systemPrompt,
      updatedAt: new Date().toISOString(),
    };
    this.chatThreads.set(threadId, updated);
    return this.withLastPreview(updated);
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
    const existing = this.chatThreads.get(threadId);
    if (!existing || existing.scope !== 'master') return null;
    for (let i = this.chatMessages.length - 1; i >= 0; i -= 1) {
      if (this.chatMessages[i]?.threadId === threadId) {
        this.chatMessages.splice(i, 1);
      }
    }
    const updated: ChatThread = {
      ...existing,
      title: patch?.title ?? existing.title,
      provider: patch?.provider ?? existing.provider,
      model: patch?.model ?? existing.model,
      systemPrompt:
        patch?.systemPrompt !== undefined
          ? patch.systemPrompt
          : existing.systemPrompt,
      lastMessagePreview: null,
      updatedAt: new Date().toISOString(),
    };
    this.chatThreads.set(threadId, updated);
    return updated;
  }

  async deleteChatThread(threadId: string): Promise<boolean> {
    const existed = this.chatThreads.delete(threadId);
    if (!existed) return false;
    for (let i = this.chatMessages.length - 1; i >= 0; i -= 1) {
      if (this.chatMessages[i]?.threadId === threadId) {
        this.chatMessages.splice(i, 1);
      }
    }
    return true;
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
    const beforeMs = options?.before ? Date.parse(options.before) : null;
    const filtered = this.chatMessages
      .filter((m) => {
        if (m.threadId !== threadId) return false;
        if (beforeMs !== null && Number.isFinite(beforeMs)) {
          return Date.parse(m.createdAt) < beforeMs;
        }
        return true;
      })
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

    const hasMore = filtered.length > safeLimit;
    const pageDesc = filtered.slice(0, safeLimit);
    const messages = pageDesc.reverse();
    const nextCursor = hasMore ? (messages[0]?.createdAt ?? null) : null;
    return { messages, hasMore, nextCursor };
  }

  async createChatMessage(
    input: CreateChatMessageInput,
  ): Promise<ChatMessageRecord> {
    const nowIso = new Date().toISOString();
    const authorName = input.authorUserId
      ? (this.users.get(input.authorUserId)?.displayName ?? null)
      : null;
    const msg: ChatMessageRecord = {
      id: randomUUID(),
      threadId: input.threadId,
      authorUserId: input.authorUserId,
      authorName,
      role: input.role,
      content: input.content,
      provider: input.provider,
      model: input.model,
      tokensIn: input.tokensIn,
      tokensOut: input.tokensOut,
      createdAt: nowIso,
    };
    this.chatMessages.push(msg);
    const thread = this.chatThreads.get(input.threadId);
    if (thread) {
      this.chatThreads.set(input.threadId, {
        ...thread,
        updatedAt: nowIso,
      });
    }
    return msg;
  }

  async listUserIntegrations(
    workspaceId: string,
    userId: string,
  ): Promise<StoredUserIntegration[]> {
    return Array.from(this.userIntegrations.values()).filter(
      (item) => item.workspaceId === workspaceId && item.userId === userId,
    );
  }

  async getUserIntegration(
    workspaceId: string,
    userId: string,
    provider: IntegrationProvider,
  ): Promise<StoredUserIntegration | null> {
    return (
      this.userIntegrations.get(`${workspaceId}:${userId}:${provider}`) ?? null
    );
  }

  async upsertUserIntegration(
    input: UpsertUserIntegrationInput,
  ): Promise<StoredUserIntegration> {
    const key = `${input.workspaceId}:${input.userId}:${input.provider}`;
    const existing = this.userIntegrations.get(key);
    const nowIso = new Date().toISOString();
    const record: StoredUserIntegration = {
      id: existing?.id ?? randomUUID(),
      workspaceId: input.workspaceId,
      userId: input.userId,
      provider: input.provider,
      status: input.status,
      scopes: input.scopes,
      encryptedAccessToken: input.encryptedAccessToken,
      encryptedRefreshToken:
        input.encryptedRefreshToken !== undefined
          ? input.encryptedRefreshToken
          : (existing?.encryptedRefreshToken ?? null),
      tokenExpiresAt:
        input.tokenExpiresAt !== undefined
          ? input.tokenExpiresAt
          : (existing?.tokenExpiresAt ?? null),
      accountLabel:
        input.accountLabel !== undefined
          ? input.accountLabel
          : (existing?.accountLabel ?? null),
      metadata: input.metadata ?? existing?.metadata ?? {},
      createdAt: existing?.createdAt ?? nowIso,
      updatedAt: nowIso,
    };
    this.userIntegrations.set(key, record);
    return record;
  }

  async deleteUserIntegration(
    workspaceId: string,
    userId: string,
    provider: IntegrationProvider,
  ): Promise<boolean> {
    return this.userIntegrations.delete(`${workspaceId}:${userId}:${provider}`);
  }

  async listCustomProviders(
    workspaceId: string,
    userId: string,
    _role: WorkspaceRole,
  ): Promise<StoredCustomProvider[]> {
    return Array.from(this.customProviders.values())
      .filter(
        (p) =>
          p.workspaceId === workspaceId &&
          (p.scope === 'workspace' || p.ownerUserId === userId),
      )
      .sort((a, b) => a.priority - b.priority || a.name.localeCompare(b.name));
  }

  async getCustomProvider(
    workspaceId: string,
    providerId: string,
  ): Promise<StoredCustomProvider | null> {
    for (const item of this.customProviders.values()) {
      if (item.workspaceId === workspaceId && item.providerId === providerId) {
        return item;
      }
    }
    return null;
  }

  async createCustomProvider(
    input: CreateCustomProviderStoreInput,
  ): Promise<StoredCustomProvider> {
    const nowIso = new Date().toISOString();
    const record: StoredCustomProvider = {
      id: randomUUID(),
      providerId: input.providerId,
      workspaceId: input.workspaceId,
      ownerUserId: input.ownerUserId,
      scope: input.scope,
      name: input.name,
      protocol: input.protocol,
      baseUrl: input.baseUrl,
      defaultModel: input.defaultModel,
      requiresApiKey: input.requiresApiKey,
      maskedPreview: input.maskedPreview,
      envelope: input.envelope,
      extraHeaders: input.extraHeaders,
      capabilities: input.capabilities,
      priority: input.priority,
      cachedModels: input.cachedModels ?? [],
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    this.customProviders.set(record.id, record);
    return record;
  }

  async updateCustomProvider(
    id: string,
    patch: UpdateCustomProviderStoreInput,
  ): Promise<StoredCustomProvider | null> {
    const existing = this.customProviders.get(id);
    if (!existing) return null;
    const updated: StoredCustomProvider = {
      ...existing,
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...(patch.protocol !== undefined ? { protocol: patch.protocol } : {}),
      ...(patch.baseUrl !== undefined ? { baseUrl: patch.baseUrl } : {}),
      ...(patch.defaultModel !== undefined
        ? { defaultModel: patch.defaultModel }
        : {}),
      ...(patch.requiresApiKey !== undefined
        ? { requiresApiKey: patch.requiresApiKey }
        : {}),
      ...(patch.maskedPreview !== undefined
        ? { maskedPreview: patch.maskedPreview }
        : {}),
      ...(patch.envelope !== undefined ? { envelope: patch.envelope } : {}),
      ...(patch.extraHeaders !== undefined
        ? { extraHeaders: patch.extraHeaders }
        : {}),
      ...(patch.capabilities !== undefined
        ? { capabilities: patch.capabilities }
        : {}),
      ...(patch.priority !== undefined ? { priority: patch.priority } : {}),
      ...(patch.cachedModels !== undefined
        ? { cachedModels: patch.cachedModels }
        : {}),
      updatedAt: new Date().toISOString(),
    };
    this.customProviders.set(id, updated);
    return updated;
  }

  async deleteCustomProvider(id: string): Promise<boolean> {
    return this.customProviders.delete(id);
  }

  async close(): Promise<void> {
    // No persistent resources to close in memory mode.
  }
}
