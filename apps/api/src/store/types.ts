import type {
  AIProtocol,
  AIProvider,
  ApprovalAction,
  ApprovalEventRecord,
  AuditReportRecord,
  AuditSemaphore,
  AuthProvider,
  AuthUser,
  ByokScope,
  ByokStorageMode,
  CatalogModel,
  ChangeSetFileEntry,
  ChangeSetRecord,
  ChangeSetStatus,
  ChatMessageRecord,
  ChatRole,
  ChatThread,
  ChatThreadScope,
  ContextChunkMatch,
  ContextSourceType,
  ContextSnapshot,
  ConversationSummary,
  CustomProviderRecord,
  DecisionImpact,
  DecisionRecord,
  DeterministicAuditSummary,
  ExecutionKind,
  ExecutionStatus,
  IntegrationProvider,
  IntegrationStoredStatus,
  InvitationSummary,
  KanbanTask,
  MaskedProviderKey,
  MetricsTimeseriesPoint,
  PromptAttachment,
  PromptHistoryEntry,
  PromptTargetAi,
  PromptTaskType,
  ProviderCapabilities,
  ResearchEntry,
  ResearchKind,
  SemanticAuditOutput,
  SyncedExecution,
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

export interface StoredCustomProvider extends CustomProviderRecord {
  envelope: EncryptedEnvelope | null;
}

export interface CreateCustomProviderStoreInput {
  workspaceId: string;
  ownerUserId: string | null;
  scope: ByokScope;
  providerId: string;
  name: string;
  protocol: AIProtocol;
  baseUrl: string;
  defaultModel: string;
  requiresApiKey: boolean;
  maskedPreview: string | null;
  envelope: EncryptedEnvelope | null;
  extraHeaders: Record<string, string>;
  capabilities: ProviderCapabilities;
  priority: number;
  cachedModels?: CatalogModel[];
}

export interface UpdateCustomProviderStoreInput {
  name?: string;
  protocol?: AIProtocol;
  baseUrl?: string;
  defaultModel?: string;
  requiresApiKey?: boolean;
  maskedPreview?: string | null;
  envelope?: EncryptedEnvelope | null;
  extraHeaders?: Record<string, string>;
  capabilities?: ProviderCapabilities;
  priority?: number;
  cachedModels?: CatalogModel[];
}

export interface PkcePendingState {
  state: string;
  provider: AuthProvider;
  codeChallenge: string | null;
  redirectUri: string;
  email?: string;
  createdAt: number;
}

export interface StoredContextChunk {
  id: string;
  workspaceId: string;
  contextVersionId: string;
  sourcePath: string;
  sourceType: ContextSourceType;
  chunkIndex: number;
  content: string;
  embedding: number[];
}

export interface StoredCalendarIntegration {
  id: string;
  workspaceId: string;
  userId: string;
  enabled: boolean;
  calendarId: string;
  scope: string;
  encryptedToken: EncryptedEnvelope | null;
  lastSyncedAt: string | null;
  lastSyncStatus: 'idle' | 'synced' | 'error';
  lastSyncError: string | null;
  updatedAt: string;
}

export interface UsageByProviderEntry {
  requests: number;
  tokens: number;
  estimatedCostUsd: number;
}

export interface UpsertExecutionRunInput {
  workspaceId: string;
  userId: string;
  clientRunId: string;
  kind: ExecutionKind;
  title: string;
  commandOrTarget: string;
  status: ExecutionStatus;
  durationMs: number;
  exitCode: number | null;
  outputSummary: string;
  startedAt: string;
}

export interface CreateChatThreadInput {
  workspaceId: string;
  scope: ChatThreadScope;
  ownerUserId: string | null;
  title: string;
  provider: AIProvider;
  model: string;
  systemPrompt: string | null;
}

export interface CreateChatMessageInput {
  threadId: string;
  authorUserId: string | null;
  role: ChatRole;
  content: string;
  provider: string | null;
  model: string | null;
  tokensIn: number;
  tokensOut: number;
}

export interface StoredUserIntegration {
  id: string;
  workspaceId: string;
  userId: string;
  provider: IntegrationProvider;
  status: IntegrationStoredStatus;
  scopes: string[];
  encryptedAccessToken: EncryptedEnvelope | null;
  encryptedRefreshToken: EncryptedEnvelope | null;
  tokenExpiresAt: string | null;
  accountLabel: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface UpsertUserIntegrationInput {
  workspaceId: string;
  userId: string;
  provider: IntegrationProvider;
  status: IntegrationStoredStatus;
  scopes: string[];
  encryptedAccessToken: EncryptedEnvelope | null;
  encryptedRefreshToken?: EncryptedEnvelope | null;
  tokenExpiresAt?: string | null;
  accountLabel?: string | null;
  metadata?: Record<string, unknown>;
}

export interface DataStore {
  readonly mode: 'memory' | 'postgres';
  getDefaultWorkspace(): Promise<StoredWorkspace>;
  getWorkspace(workspaceId: string): Promise<StoredWorkspace | null>;
  createWorkspace(input: { name: string; slug: string }): Promise<StoredWorkspace>;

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
  updateProviderKey(
    keyId: string,
    patch: {
      label?: string;
      status?: 'active' | 'invalid';
      monthlyBudgetUsd?: number | null;
      maskedPreview?: string;
      envelope?: EncryptedEnvelope | null;
    },
  ): Promise<StoredProviderKey | null>;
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
        | 'googleCalendarEventId'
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

  replaceContextChunks(
    workspaceId: string,
    contextVersionId: string,
    chunks: Array<Omit<StoredContextChunk, 'id'>>,
  ): Promise<void>;
  searchContextChunks(
    workspaceId: string,
    queryEmbedding: number[],
    topK: number,
    sourceTypes?: ContextSourceType[],
  ): Promise<ContextChunkMatch[]>;
  countContextChunks(workspaceId: string): Promise<number>;

  listResearchEntries(
    workspaceId: string,
    filter?: { kind?: ResearchKind; q?: string },
  ): Promise<ResearchEntry[]>;
  getResearchEntryById(
    workspaceId: string,
    entryId: string,
  ): Promise<ResearchEntry | null>;
  createResearchEntry(input: {
    workspaceId: string;
    authorUserId: string;
    kind: ResearchKind;
    title: string;
    contentMarkdown: string;
    linkedChangesetId: string | null;
    linkedDecisionCode: string | null;
    tags: string[];
  }): Promise<ResearchEntry>;
  updateResearchEntry(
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
  ): Promise<ResearchEntry | null>;
  deleteResearchEntry(workspaceId: string, entryId: string): Promise<boolean>;

  getCalendarIntegration(
    workspaceId: string,
    userId: string,
  ): Promise<StoredCalendarIntegration | null>;
  getEnabledWorkspaceCalendarIntegration(
    workspaceId: string,
  ): Promise<StoredCalendarIntegration | null>;
  upsertCalendarIntegration(input: {
    workspaceId: string;
    userId: string;
    enabled: boolean;
    calendarId: string;
    encryptedToken?: EncryptedEnvelope | null;
    lastSyncedAt?: string | null;
    lastSyncStatus?: 'idle' | 'synced' | 'error';
    lastSyncError?: string | null;
  }): Promise<StoredCalendarIntegration>;

  recordUsage(input: {
    workspaceId: string;
    userId: string | null;
    provider: AIProvider;
    modelId: string;
    operation: string;
    promptTokens: number;
    completionTokens: number;
    estimatedCostUsd: number;
  }): Promise<void>;
  listUsageByProvider(
    workspaceId: string,
  ): Promise<Record<string, UsageByProviderEntry>>;
  getMetricsTimeseries(
    workspaceId: string,
    days: number,
  ): Promise<MetricsTimeseriesPoint[]>;

  listExecutionRuns(
    workspaceId: string,
    limit?: number,
  ): Promise<SyncedExecution[]>;
  upsertExecutionRun(input: UpsertExecutionRunInput): Promise<SyncedExecution>;

  getOrCreateMasterChatThread(workspaceId: string): Promise<ChatThread>;
  listPersonalChatThreads(
    workspaceId: string,
    ownerUserId: string,
  ): Promise<ChatThread[]>;
  getChatThreadById(threadId: string): Promise<ChatThread | null>;
  createChatThread(input: CreateChatThreadInput): Promise<ChatThread>;
  updateChatThread(
    threadId: string,
    patch: Partial<{
      title: string;
      provider: AIProvider;
      model: string;
      systemPrompt: string | null;
    }>,
  ): Promise<ChatThread | null>;
  resetMasterChatThread(
    threadId: string,
    patch?: Partial<{
      title: string;
      provider: AIProvider;
      model: string;
      systemPrompt: string | null;
    }>,
  ): Promise<ChatThread | null>;
  deleteChatThread(threadId: string): Promise<boolean>;
  listChatMessages(
    threadId: string,
    options?: { limit?: number; before?: string },
  ): Promise<{
    messages: ChatMessageRecord[];
    hasMore: boolean;
    nextCursor: string | null;
  }>;
  createChatMessage(input: CreateChatMessageInput): Promise<ChatMessageRecord>;

  listUserIntegrations(
    workspaceId: string,
    userId: string,
  ): Promise<StoredUserIntegration[]>;
  getUserIntegration(
    workspaceId: string,
    userId: string,
    provider: IntegrationProvider,
  ): Promise<StoredUserIntegration | null>;
  upsertUserIntegration(
    input: UpsertUserIntegrationInput,
  ): Promise<StoredUserIntegration>;
  deleteUserIntegration(
    workspaceId: string,
    userId: string,
    provider: IntegrationProvider,
  ): Promise<boolean>;

  listCustomProviders(
    workspaceId: string,
    userId: string,
    role: WorkspaceRole,
  ): Promise<StoredCustomProvider[]>;
  getCustomProvider(
    workspaceId: string,
    providerId: string,
  ): Promise<StoredCustomProvider | null>;
  createCustomProvider(
    input: CreateCustomProviderStoreInput,
  ): Promise<StoredCustomProvider>;
  updateCustomProvider(
    id: string,
    patch: UpdateCustomProviderStoreInput,
  ): Promise<StoredCustomProvider | null>;
  deleteCustomProvider(id: string): Promise<boolean>;

  close?(): Promise<void>;
}
