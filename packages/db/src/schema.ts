import type {
  CatalogModel,
  ChangeSetFileEntry,
  PromptAttachment,
  ProviderCapabilities,
} from '@quetzalcoatl/contracts';
import {
  boolean,
  customType,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

const pgVector1536 = customType<{ data: number[]; driverData: string }>({
  dataType() {
    return 'vector(1536)';
  },
  toDriver(value: number[]): string {
    return `[${value.join(',')}]`;
  },
  fromDriver(value: string): number[] {
    return value
      .slice(1, -1)
      .split(',')
      .filter(Boolean)
      .map(Number);
  },
});

export const workspaces = pgTable('workspaces', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  allowedProviders: jsonb('allowed_providers')
    .$type<string[]>()
    .notNull()
    .default([
      'openai',
      'nvidia',
      'gemini',
      'anthropic',
      'groq',
      'openrouter',
      'deepseek',
      'xai',
      'mistral',
      'perplexity',
      'ollama',
      'lmstudio',
    ]),
  monthlyBudgetUsd: numeric('monthly_budget_usd', { precision: 10, scale: 2 }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  email: text('email').notNull().unique(),
  displayName: text('display_name').notNull(),
  avatarUrl: text('avatar_url'),
  primaryProvider: text('primary_provider').notNull().default('google'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const authIdentities = pgTable(
  'auth_identities',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(),
    providerSubject: text('provider_subject').notNull(),
    email: text('email').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('auth_identities_provider_sub_idx').on(
      table.provider,
      table.providerSubject,
    ),
  ],
);

export const sessions = pgTable('sessions', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  refreshTokenHash: text('refresh_token_hash').notNull().unique(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const oauthPkceStates = pgTable(
  'oauth_pkce_states',
  {
    state: text('state').primaryKey(),
    provider: text('provider').notNull(),
    codeChallenge: text('code_challenge'),
    redirectUri: text('redirect_uri').notNull(),
    email: text('email'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('oauth_pkce_states_expires_at_idx').on(table.expiresAt)],
);

export const workspaceMembers = pgTable(
  'workspace_members',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: text('role').notNull().default('member'),
    status: text('status').notNull().default('active'),
    joinedAt: timestamp('joined_at', { withTimezone: true }).defaultNow().notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('workspace_members_ws_user_idx').on(
      table.workspaceId,
      table.userId,
    ),
  ],
);

export const invitationCodes = pgTable('invitation_codes', {
  id: uuid('id').defaultRandom().primaryKey(),
  workspaceId: uuid('workspace_id')
    .notNull()
    .references(() => workspaces.id, { onDelete: 'cascade' }),
  codeHash: text('code_hash').notNull().unique(),
  codeHint: text('code_hint').notNull(),
  role: text('role').notNull().default('member'),
  maxUses: integer('max_uses').notNull().default(1),
  usedCount: integer('used_count').notNull().default(0),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  note: text('note'),
  createdByUserId: uuid('created_by_user_id')
    .notNull()
    .references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const repositories = pgTable('repositories', {
  id: uuid('id').defaultRandom().primaryKey(),
  workspaceId: uuid('workspace_id')
    .notNull()
    .references(() => workspaces.id, { onDelete: 'cascade' }),
  githubInstallationId: text('github_installation_id'),
  repoFullName: text('repo_full_name').notNull(),
  defaultBranch: text('default_branch').notNull().default('main'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const providerKeys = pgTable('provider_keys', {
  id: uuid('id').defaultRandom().primaryKey(),
  workspaceId: uuid('workspace_id')
    .notNull()
    .references(() => workspaces.id, { onDelete: 'cascade' }),
  ownerUserId: uuid('owner_user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  provider: text('provider').notNull(),
  scope: text('scope').notNull().default('personal'),
  storageMode: text('storage_mode').notNull().default('server_vault'),
  label: text('label').notNull(),
  maskedPreview: text('masked_preview').notNull(),
  envelopeJson: jsonb('envelope_json'),
  status: text('status').notNull().default('active'),
  monthlyBudgetUsd: numeric('monthly_budget_usd', { precision: 10, scale: 2 }),
  lastValidatedAt: timestamp('last_validated_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const contextVersions = pgTable('context_versions', {
  id: uuid('id').defaultRandom().primaryKey(),
  workspaceId: uuid('workspace_id')
    .notNull()
    .references(() => workspaces.id, { onDelete: 'cascade' }),
  contextVersionId: text('context_version_id').notNull(),
  commitSha: text('commit_sha'),
  rawContent: text('raw_content').notNull(),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const contextChunks = pgTable('context_chunks', {
  id: uuid('id').defaultRandom().primaryKey(),
  workspaceId: uuid('workspace_id')
    .notNull()
    .references(() => workspaces.id, { onDelete: 'cascade' }),
  contextVersionId: uuid('context_version_id')
    .notNull()
    .references(() => contextVersions.id, { onDelete: 'cascade' }),
  sourcePath: text('source_path').notNull(),
  chunkIndex: integer('chunk_index').notNull(),
  content: text('content').notNull(),
  embedding: pgVector1536('embedding'),
});

export const conversations = pgTable('conversations', {
  id: uuid('id').defaultRandom().primaryKey(),
  workspaceId: uuid('workspace_id')
    .notNull()
    .references(() => workspaces.id, { onDelete: 'cascade' }),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  provider: text('provider').notNull(),
  modelId: text('model_id').notNull(),
  contextVersionId: text('context_version_id').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const messages = pgTable('messages', {
  id: uuid('id').defaultRandom().primaryKey(),
  conversationId: uuid('conversation_id')
    .notNull()
    .references(() => conversations.id, { onDelete: 'cascade' }),
  role: text('role').notNull(),
  content: text('content').notNull(),
  promptTokens: integer('prompt_tokens'),
  completionTokens: integer('completion_tokens'),
  estimatedCostUsd: numeric('estimated_cost_usd', { precision: 10, scale: 6 }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const changesets = pgTable(
  'changesets',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    authorUserId: uuid('author_user_id')
      .notNull()
      .references(() => users.id),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    branchName: text('branch_name').notNull(),
    repoFullName: text('repo_full_name'),
    installationId: text('installation_id'),
    prNumber: integer('pr_number'),
    prUrl: text('pr_url'),
    headSha: text('head_sha'),
    baseContextVersionId: text('base_context_version_id').notNull(),
    status: text('status').notNull().default('DRAFT'),
    needsRebase: boolean('needs_rebase').notNull().default(false),
    filesJson: jsonb('files_json')
      .$type<ChangeSetFileEntry[]>()
      .notNull()
      .default([]),
    diffContent: text('diff_content').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('changesets_workspace_status_idx').on(table.workspaceId, table.status),
    index('changesets_repo_pr_idx').on(table.repoFullName, table.prNumber),
  ],
);

export const webhookDeliveries = pgTable('webhook_deliveries', {
  deliveryId: text('delivery_id').primaryKey(),
  event: text('event').notNull(),
  receivedAt: timestamp('received_at', { withTimezone: true }).defaultNow().notNull(),
});

export const auditReports = pgTable('audit_reports', {
  id: uuid('id').defaultRandom().primaryKey(),
  changesetId: uuid('changeset_id')
    .notNull()
    .references(() => changesets.id, { onDelete: 'cascade' }),
  headSha: text('head_sha').notNull(),
  semaphore: text('semaphore').notNull(),
  deterministicSummary: jsonb('deterministic_summary').notNull(),
  semanticSummary: jsonb('semantic_summary'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const approvalEvents = pgTable('approval_events', {
  id: uuid('id').defaultRandom().primaryKey(),
  changesetId: uuid('changeset_id')
    .notNull()
    .references(() => changesets.id, { onDelete: 'cascade' }),
  actorUserId: uuid('actor_user_id')
    .notNull()
    .references(() => users.id),
  action: text('action').notNull(),
  comment: text('comment'),
  expectedHeadSha: text('expected_head_sha'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const researchEntries = pgTable(
  'research_entries',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    authorUserId: uuid('author_user_id')
      .notNull()
      .references(() => users.id),
    kind: text('kind').notNull().default('finding'),
    title: text('title').notNull(),
    contentMarkdown: text('content_markdown').notNull(),
    linkedChangesetId: uuid('linked_changeset_id').references(() => changesets.id),
    linkedChangesetRef: text('linked_changeset_ref'),
    linkedDecisionCode: text('linked_decision_code'),
    tags: jsonb('tags').$type<string[]>().notNull().default([]),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('research_entries_workspace_kind_idx').on(
      table.workspaceId,
      table.kind,
    ),
  ],
);

export const calendarIntegrations = pgTable(
  'calendar_integrations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    enabled: boolean('enabled').notNull().default(false),
    calendarId: text('calendar_id').notNull().default('primary'),
    scope: text('scope')
      .notNull()
      .default('https://www.googleapis.com/auth/calendar.events'),
    encryptedTokenJson: jsonb('encrypted_token_json'),
    lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }),
    lastSyncStatus: text('last_sync_status').notNull().default('idle'),
    lastSyncError: text('last_sync_error'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('calendar_integrations_ws_user_idx').on(
      table.workspaceId,
      table.userId,
    ),
  ],
);

export const kanbanTasks = pgTable('kanban_tasks', {
  id: uuid('id').defaultRandom().primaryKey(),
  workspaceId: uuid('workspace_id')
    .notNull()
    .references(() => workspaces.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  column: text('column').notNull().default('todo'),
  priority: text('priority').notNull().default('medium'),
  assigneeUserId: uuid('assignee_user_id').references(() => users.id),
  labels: jsonb('labels').$type<string[]>().notNull().default([]),
  dueDate: text('due_date'),
  changesetId: text('changeset_id'),
  researchEntryId: text('research_entry_id'),
  googleCalendarEventId: text('google_calendar_event_id'),
  createdByUserId: uuid('created_by_user_id')
    .notNull()
    .references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const calendarAnnotations = pgTable('calendar_annotations', {
  id: uuid('id').defaultRandom().primaryKey(),
  workspaceId: uuid('workspace_id')
    .notNull()
    .references(() => workspaces.id, { onDelete: 'cascade' }),
  authorUserId: uuid('author_user_id')
    .notNull()
    .references(() => users.id),
  kind: text('kind').notNull().default('note'),
  visibility: text('visibility').notNull().default('shared'),
  title: text('title').notNull(),
  body: text('body').notNull().default(''),
  eventDate: timestamp('event_date', { withTimezone: true }).notNull(),
  googleEventId: text('google_event_id'),
  linkedTaskId: uuid('linked_task_id').references(() => kanbanTasks.id),
  linkedChangesetId: uuid('linked_changeset_id').references(() => changesets.id),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const usageLedger = pgTable('usage_ledger', {
  id: uuid('id').defaultRandom().primaryKey(),
  workspaceId: uuid('workspace_id')
    .notNull()
    .references(() => workspaces.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').references(() => users.id),
  provider: text('provider').notNull(),
  modelId: text('model_id').notNull(),
  operation: text('operation').notNull(),
  promptTokens: integer('prompt_tokens').notNull().default(0),
  completionTokens: integer('completion_tokens').notNull().default(0),
  estimatedCostUsd: numeric('estimated_cost_usd', { precision: 10, scale: 6 })
    .notNull()
    .default('0'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const warnings = pgTable(
  'warnings',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    severity: text('severity').notNull().default('warning'),
    category: text('category').notNull().default('protected_path'),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    status: text('status').notNull().default('open'),
    affectedFiles: jsonb('affected_files').$type<string[]>().notNull().default([]),
    changesetId: text('changeset_id'),
    reviewedByUserId: uuid('reviewed_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('warnings_workspace_status_idx').on(table.workspaceId, table.status),
    index('warnings_workspace_created_idx').on(table.workspaceId, table.createdAt),
  ],
);

export const decisions = pgTable(
  'decisions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    code: text('code').notNull(),
    title: text('title').notNull(),
    summary: text('summary').notNull(),
    impact: text('impact').notNull().default('medium'),
    status: text('status').notNull().default('proposed'),
    affectedFiles: jsonb('affected_files').$type<string[]>().notNull().default([]),
    changesetId: text('changeset_id'),
    prUrl: text('pr_url'),
    authorUserId: uuid('author_user_id')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('decisions_workspace_code_idx').on(table.workspaceId, table.code),
    index('decisions_workspace_created_idx').on(table.workspaceId, table.createdAt),
  ],
);

export const promptHistory = pgTable(
  'prompt_history',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    brief: text('brief').notNull(),
    taskType: text('task_type').notNull(),
    targetAi: text('target_ai').notNull(),
    contextVersionId: text('context_version_id').notNull(),
    attachments: jsonb('attachments')
      .$type<PromptAttachment[]>()
      .notNull()
      .default([]),
    generatedPrompt: text('generated_prompt').notNull(),
    engine: text('engine').notNull().default('deterministic_template'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('prompt_history_workspace_user_created_idx').on(
      table.workspaceId,
      table.userId,
      table.createdAt,
    ),
  ],
);

export const executionRuns = pgTable(
  'execution_runs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    clientRunId: text('client_run_id').notNull(),
    kind: text('kind').notNull().default('terminal'),
    title: text('title').notNull(),
    commandOrTarget: text('command_or_target').notNull(),
    status: text('status').notNull().default('success'),
    durationMs: integer('duration_ms').notNull().default(0),
    exitCode: integer('exit_code'),
    outputSummary: text('output_summary').notNull().default(''),
    startedAt: timestamp('started_at', { withTimezone: true }).defaultNow().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('execution_runs_ws_client_run_idx').on(
      table.workspaceId,
      table.clientRunId,
    ),
    index('execution_runs_ws_started_idx').on(
      table.workspaceId,
      table.startedAt,
    ),
  ],
);

export const chatThreads = pgTable(
  'chat_threads',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    scope: text('scope').notNull().default('personal'),
    ownerUserId: uuid('owner_user_id').references(() => users.id, {
      onDelete: 'cascade',
    }),
    title: text('title').notNull(),
    provider: text('provider').notNull().default('openrouter'),
    model: text('model').notNull().default('openai/gpt-4o-mini'),
    systemPrompt: text('system_prompt'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('chat_threads_ws_scope_owner_idx').on(
      table.workspaceId,
      table.scope,
      table.ownerUserId,
    ),
  ],
);

export const chatMessages = pgTable(
  'chat_messages',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    threadId: uuid('thread_id')
      .notNull()
      .references(() => chatThreads.id, { onDelete: 'cascade' }),
    authorUserId: uuid('author_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    role: text('role').notNull(),
    content: text('content').notNull(),
    provider: text('provider'),
    model: text('model'),
    tokensIn: integer('tokens_in').notNull().default(0),
    tokensOut: integer('tokens_out').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('chat_messages_thread_created_idx').on(
      table.threadId,
      table.createdAt,
    ),
  ],
);

export const userIntegrations = pgTable(
  'user_integrations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(),
    status: text('status').notNull().default('connected'),
    scopes: text('scopes').array().notNull().default([]),
    encryptedAccessToken: jsonb('encrypted_access_token'),
    encryptedRefreshToken: jsonb('encrypted_refresh_token'),
    tokenExpiresAt: timestamp('token_expires_at', { withTimezone: true }),
    accountLabel: text('account_label'),
    metadataJson: jsonb('metadata_json')
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('user_integrations_ws_user_provider_idx').on(
      table.workspaceId,
      table.userId,
      table.provider,
    ),
  ],
);

export const customProviders = pgTable(
  'custom_providers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    ownerUserId: uuid('owner_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    scope: text('scope').notNull().default('personal'),
    providerId: text('provider_id').notNull(),
    name: text('name').notNull(),
    protocol: text('protocol').notNull().default('openai-compatible'),
    baseUrl: text('base_url').notNull(),
    defaultModel: text('default_model').notNull(),
    requiresApiKey: boolean('requires_api_key').notNull().default(true),
    maskedPreview: text('masked_preview'),
    envelopeJson: jsonb('envelope_json'),
    extraHeadersJson: jsonb('extra_headers_json')
      .$type<Record<string, string>>()
      .notNull()
      .default({}),
    capabilitiesJson: jsonb('capabilities_json')
      .$type<ProviderCapabilities>()
      .notNull()
      .default({
        supportsStreaming: true,
        supportsVision: false,
        supportsTools: true,
        supportsReasoning: false,
      }),
    priority: integer('priority').notNull().default(100),
    cachedModelsJson: jsonb('cached_models_json')
      .$type<CatalogModel[]>()
      .notNull()
      .default([]),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('custom_providers_ws_provider_id_idx').on(
      table.workspaceId,
      table.providerId,
    ),
    index('custom_providers_ws_idx').on(table.workspaceId),
  ],
);
