import type {
  AIProvider,
  ApprovalAction,
  ApprovalEventRecord,
  AuditReportRecord,
  AuditSemaphore,
  AuthProvider,
  AuthUser,
  ByokScope,
  ByokStorageMode,
  ChangeSetFileEntry,
  ChangeSetRecord,
  ChangeSetStatus,
  ContextSnapshot,
  ConversationSummary,
  DecisionImpact,
  DecisionRecord,
  DeterministicAuditSummary,
  InvitationSummary,
  KanbanTask,
  MaskedProviderKey,
  PromptAttachment,
  PromptHistoryEntry,
  PromptTargetAi,
  PromptTaskType,
  SemanticAuditOutput,
  WarningCategory,
  WarningSeverity,
  WorkspaceMember,
  WorkspaceMembershipSummary,
  WorkspaceRole,
  WorkspaceWarning,
} from '@quetzalcoatl/contracts';
import type { EncryptedEnvelope } from '@quetzalcoatl/crypto';

export interface StoredWorkspace {
  id: string;
  name: string;
  slug: string;
  allowedProviders: AIProvider[];
  createdAt: string;
}

export interface StoredSession {
  id: string;
  userId: string;
  refreshTokenHash: string;
  expiresAt: string;
  revokedAt: string | null;
}

export interface StoredInvitation extends InvitationSummary {
  codeHash: string;
}

export interface StoredProviderKey extends MaskedProviderKey {
  envelope: EncryptedEnvelope | null;
}

export interface PkcePendingState {
  state: string;
  provider: AuthProvider;
  codeChallenge: string | null;
  redirectUri: string;
  email?: string;
  createdAt: number;
}

export interface DataStore {
  readonly mode: 'memory' | 'postgres';
  getDefaultWorkspace(): Promise<StoredWorkspace>;
  getWorkspace(workspaceId: string): Promise<StoredWorkspace | null>;

  findOrCreateUserByIdentity(input: {
    provider: AuthProvider;
    providerSubject: string;
    email: string;
    displayName: string;
    avatarUrl?: string | null;
  }): Promise<AuthUser>;
  getUserById(userId: string): Promise<AuthUser | null>;

  createSession(input: {
    userId: string;
    refreshTokenHash: string;
    expiresAt: string;
  }): Promise<StoredSession>;
  findSessionByRefreshHash(refreshTokenHash: string): Promise<StoredSession | null>;
  isSessionActive(sessionId: string): Promise<boolean>;
  revokeSession(sessionId: string): Promise<void>;
  revokeAllUserSessions(userId: string): Promise<void>;

  ensureMembership(input: {
    workspaceId: string;
    userId: string;
    role: WorkspaceRole;
  }): Promise<WorkspaceMembershipSummary>;
  getActiveMembership(
    workspaceId: string,
    userId: string,
  ): Promise<WorkspaceMembershipSummary | null>;
  listUserMemberships(userId: string): Promise<WorkspaceMembershipSummary[]>;
  listWorkspaceMembers(workspaceId: string): Promise<WorkspaceMember[]>;
  revokeMember(
    workspaceId: string,
    targetUserId: string,
  ): Promise<{ ok: boolean; reason?: string }>;

  savePkceState(entry: PkcePendingState): Promise<void>;
  consumePkceState(state: string): Promise<PkcePendingState | null>;

  createInvitation(input: {
    workspaceId: string;
    codeHash: string;
    codeHint: string;
    role: 'admin' | 'member';
    maxUses: number;
    expiresAt: string;
    note?: string;
    createdByUserId: string;
  }): Promise<StoredInvitation>;
  listInvitations(workspaceId: string): Promise<StoredInvitation[]>;
  revokeInvitation(
    workspaceId: string,
    invitationId: string,
  ): Promise<StoredInvitation | null>;
  redeemInvitation(
    codeHash: string,
    userId: string,
  ): Promise<
    | { ok: true; membership: WorkspaceMembershipSummary }
    | { ok: false; status: number; error: string }
  >;

  listProviderKeys(
    workspaceId: string,
    requesterUserId: string,
    requesterRole: WorkspaceRole,
  ): Promise<StoredProviderKey[]>;
  getProviderKeyById(keyId: string): Promise<StoredProviderKey | null>;
  createProviderKey(input: {
    workspaceId: string;
    ownerUserId: string | null;
    provider: AIProvider;
    scope: ByokScope;
    storageMode: ByokStorageMode;
    label: string;
    maskedPreview: string;
    envelope: EncryptedEnvelope | null;
    monthlyBudgetUsd?: number;
  }): Promise<StoredProviderKey>;
  updateProviderKeyValidation(
    keyId: string,
    status: 'active' | 'invalid',
  ): Promise<StoredProviderKey | null>;
  deleteProviderKey(keyId: string): Promise<void>;

  getActiveContext(workspaceId: string): Promise<ContextSnapshot>;

  listConversations(
    workspaceId: string,
    userId: string,
  ): Promise<ConversationSummary[]>;
  upsertConversation(input: {
    id?: string;
    workspaceId: string;
    userId: string;
    title: string;
    provider: AIProvider;
    modelId: string;
    contextVersionId: string;
  }): Promise<ConversationSummary>;

  listKanbanTasks(workspaceId: string): Promise<KanbanTask[]>;
  createKanbanTask(input: {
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
  }): Promise<KanbanTask>;
  updateKanbanTask(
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
  ): Promise<KanbanTask | null>;
  deleteKanbanTask(workspaceId: string, taskId: string): Promise<boolean>;

  listWarnings(workspaceId: string): Promise<WorkspaceWarning[]>;
  getWarningById(
    workspaceId: string,
    warningId: string,
  ): Promise<WorkspaceWarning | null>;
  createWarning(input: {
    workspaceId: string;
    severity: WarningSeverity;
    category: WarningCategory;
    title: string;
    description: string;
    affectedFiles: string[];
    changesetId: string | null;
  }): Promise<WorkspaceWarning>;
  reviewWarning(
    workspaceId: string,
    warningId: string,
    reviewerUserId: string,
  ): Promise<WorkspaceWarning | null>;

  listDecisions(workspaceId: string): Promise<DecisionRecord[]>;
  createDecision(input: {
    workspaceId: string;
    title: string;
    summary: string;
    impact: DecisionImpact;
    status: 'approved' | 'proposed';
    affectedFiles: string[];
    changesetId: string | null;
    prUrl: string | null;
    authorUserId: string;
  }): Promise<DecisionRecord>;

  listPromptHistory(
    workspaceId: string,
    userId: string,
  ): Promise<PromptHistoryEntry[]>;
  savePromptHistory(input: {
    workspaceId: string;
    userId: string;
    brief: string;
    taskType: PromptTaskType;
    targetAi: PromptTargetAi;
    contextVersionId: string;
    attachments: PromptAttachment[];
    generatedPrompt: string;
    engine: 'deterministic_template' | 'ai_gateway';
  }): Promise<PromptHistoryEntry>;

  listChangeSets(workspaceId: string): Promise<ChangeSetRecord[]>;
  getChangeSetById(changesetId: string): Promise<ChangeSetRecord | null>;
  findChangeSetByPr(
    repoFullName: string,
    prNumber: number,
  ): Promise<ChangeSetRecord | null>;
  findChangeSetByBranch(branchName: string): Promise<ChangeSetRecord | null>;
  createChangeSet(input: {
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
  }): Promise<ChangeSetRecord>;
  updateChangeSet(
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
  ): Promise<ChangeSetRecord | null>;
  createAuditReport(input: {
    changesetId: string;
    headSha: string;
    semaphore: AuditSemaphore;
    deterministicSummary: DeterministicAuditSummary;
    semanticSummary: SemanticAuditOutput | null;
  }): Promise<AuditReportRecord>;
  createApprovalEvent(input: {
    changesetId: string;
    actorUserId: string;
    action: ApprovalAction;
    comment: string | null;
    expectedHeadSha: string | null;
  }): Promise<ApprovalEventRecord>;
  recordWebhookDelivery(deliveryId: string, event: string): Promise<boolean>;

  close?(): Promise<void>;
}
