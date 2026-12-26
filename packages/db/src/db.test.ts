import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getTableColumns, getTableName } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import * as dbModule from './index.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const drizzleDir = resolve(__dirname, '../drizzle');

describe('@quetzalcoatl/db schema & migrations', () => {
  it('exports all required database tables', () => {
    const tables = {
      workspaces: dbModule.workspaces,
      users: dbModule.users,
      authIdentities: dbModule.authIdentities,
      sessions: dbModule.sessions,
      oauthPkceStates: dbModule.oauthPkceStates,
      workspaceMembers: dbModule.workspaceMembers,
      invitationCodes: dbModule.invitationCodes,
      repositories: dbModule.repositories,
      providerKeys: dbModule.providerKeys,
      contextVersions: dbModule.contextVersions,
      contextChunks: dbModule.contextChunks,
      conversations: dbModule.conversations,
      messages: dbModule.messages,
      changesets: dbModule.changesets,
      auditReports: dbModule.auditReports,
      approvalEvents: dbModule.approvalEvents,
      researchEntries: dbModule.researchEntries,
      kanbanTasks: dbModule.kanbanTasks,
      calendarAnnotations: dbModule.calendarAnnotations,
      usageLedger: dbModule.usageLedger,
      warnings: dbModule.warnings,
      decisions: dbModule.decisions,
      promptHistory: dbModule.promptHistory,
      webhookDeliveries: dbModule.webhookDeliveries,
      calendarIntegrations: dbModule.calendarIntegrations,
      executionRuns: dbModule.executionRuns,
      chatThreads: dbModule.chatThreads,
      chatMessages: dbModule.chatMessages,
      userIntegrations: dbModule.userIntegrations,
    };

    for (const [exportName, table] of Object.entries(tables)) {
      expect(table, `Missing export ${exportName}`).toBeDefined();
      expect(getTableName(table).length).toBeGreaterThan(0);
    }
  });

  it('defines exact oauth_pkce_states columns', () => {
    expect(getTableName(dbModule.oauthPkceStates)).toBe('oauth_pkce_states');
    const columns = getTableColumns(dbModule.oauthPkceStates);
    expect(Object.keys(columns).sort()).toEqual([
      'codeChallenge',
      'createdAt',
      'email',
      'expiresAt',
      'provider',
      'redirectUri',
      'state',
    ]);
  });

  it('exports pg-boss queue constants and factory', () => {
    expect(dbModule.JOB_QUEUES).toEqual({
      AUDIT_CHANGESET: 'audit-changeset',
      REINDEX_CONTEXT: 'reindex-context',
      CALENDAR_SYNC: 'calendar-sync',
    });
    expect(typeof dbModule.createJobQueue).toBe('function');
  });

  it('defines exact warnings, decisions, and prompt_history columns', () => {
    expect(getTableName(dbModule.warnings)).toBe('warnings');
    expect(Object.keys(getTableColumns(dbModule.warnings)).sort()).toEqual([
      'affectedFiles',
      'category',
      'changesetId',
      'createdAt',
      'description',
      'id',
      'reviewedAt',
      'reviewedByUserId',
      'severity',
      'status',
      'title',
      'workspaceId',
    ]);

    expect(getTableName(dbModule.decisions)).toBe('decisions');
    expect(Object.keys(getTableColumns(dbModule.decisions)).sort()).toEqual([
      'affectedFiles',
      'authorUserId',
      'changesetId',
      'code',
      'createdAt',
      'id',
      'impact',
      'prUrl',
      'status',
      'summary',
      'title',
      'workspaceId',
    ]);

    expect(getTableName(dbModule.promptHistory)).toBe('prompt_history');
    expect(Object.keys(getTableColumns(dbModule.promptHistory)).sort()).toEqual([
      'attachments',
      'brief',
      'contextVersionId',
      'createdAt',
      'engine',
      'generatedPrompt',
      'id',
      'targetAi',
      'taskType',
      'userId',
      'workspaceId',
    ]);

    expect(getTableName(dbModule.webhookDeliveries)).toBe('webhook_deliveries');
    expect(
      Object.keys(getTableColumns(dbModule.webhookDeliveries)).sort(),
    ).toEqual(['deliveryId', 'event', 'receivedAt']);

    const changesetCols = Object.keys(getTableColumns(dbModule.changesets));
    expect(changesetCols).toContain('description');
    expect(changesetCols).toContain('repoFullName');
    expect(changesetCols).toContain('installationId');
    expect(changesetCols).toContain('prUrl');
    expect(changesetCols).toContain('filesJson');
    expect(changesetCols).toContain('diffContent');

    const researchCols = Object.keys(getTableColumns(dbModule.researchEntries));
    expect(researchCols).toContain('linkedChangesetRef');
    expect(researchCols).toContain('linkedDecisionCode');
    expect(researchCols).toContain('tags');
    expect(researchCols).toContain('updatedAt');

    expect(getTableName(dbModule.calendarIntegrations)).toBe(
      'calendar_integrations',
    );
    expect(
      Object.keys(getTableColumns(dbModule.calendarIntegrations)).sort(),
    ).toEqual([
      'calendarId',
      'enabled',
      'encryptedTokenJson',
      'id',
      'lastSyncError',
      'lastSyncStatus',
      'lastSyncedAt',
      'scope',
      'updatedAt',
      'userId',
      'workspaceId',
    ]);

    expect(getTableName(dbModule.executionRuns)).toBe('execution_runs');
    expect(Object.keys(getTableColumns(dbModule.executionRuns)).sort()).toEqual([
      'clientRunId',
      'commandOrTarget',
      'createdAt',
      'durationMs',
      'exitCode',
      'id',
      'kind',
      'outputSummary',
      'startedAt',
      'status',
      'title',
      'userId',
      'workspaceId',
    ]);

    expect(getTableName(dbModule.chatThreads)).toBe('chat_threads');
    expect(Object.keys(getTableColumns(dbModule.chatThreads)).sort()).toEqual([
      'createdAt',
      'id',
      'model',
      'ownerUserId',
      'provider',
      'scope',
      'systemPrompt',
      'title',
      'updatedAt',
      'workspaceId',
    ]);

    expect(getTableName(dbModule.chatMessages)).toBe('chat_messages');
    expect(Object.keys(getTableColumns(dbModule.chatMessages)).sort()).toEqual([
      'authorUserId',
      'content',
      'createdAt',
      'id',
      'model',
      'provider',
      'role',
      'threadId',
      'tokensIn',
      'tokensOut',
    ]);

    expect(getTableName(dbModule.userIntegrations)).toBe('user_integrations');
    expect(Object.keys(getTableColumns(dbModule.userIntegrations)).sort()).toEqual([
      'accountLabel',
      'createdAt',
      'encryptedAccessToken',
      'encryptedRefreshToken',
      'id',
      'metadataJson',
      'provider',
      'scopes',
      'status',
      'tokenExpiresAt',
      'updatedAt',
      'userId',
      'workspaceId',
    ]);
  });

  it('includes valid 0000..0007 SQL migrations', async () => {
    const initialSql = await readFile(
      resolve(drizzleDir, '0000_initial.sql'),
      'utf8',
    );
    const onlineSql = await readFile(
      resolve(drizzleDir, '0001_online_ready.sql'),
      'utf8',
    );
    const govSql = await readFile(
      resolve(drizzleDir, '0002_governance_and_prompts.sql'),
      'utf8',
    );
    const phase2Sql = await readFile(
      resolve(drizzleDir, '0003_phase2_changesets_webhooks.sql'),
      'utf8',
    );
    const phase3Sql = await readFile(
      resolve(drizzleDir, '0004_phase3_knowledge_calendar.sql'),
      'utf8',
    );
    const execSql = await readFile(
      resolve(drizzleDir, '0005_v2_executions_timeseries.sql'),
      'utf8',
    );
    const chatsSql = await readFile(
      resolve(drizzleDir, '0006_chat_threads_and_messages.sql'),
      'utf8',
    );
    const integrationsSql = await readFile(
      resolve(drizzleDir, '0007_user_integrations.sql'),
      'utf8',
    );

    expect(initialSql).toContain('CREATE EXTENSION IF NOT EXISTS vector');
    expect(onlineSql).toContain('CREATE TABLE IF NOT EXISTS oauth_pkce_states');
    expect(onlineSql).toContain('oauth_pkce_states');
    expect(onlineSql).toContain('expires_at');
    expect(onlineSql).toContain('ON sessions (user_id)');
    expect(onlineSql).toContain('ON provider_keys (workspace_id, provider)');
    expect(onlineSql).toContain('ON kanban_tasks (workspace_id, "column")');
    expect(onlineSql).toContain('ON invitation_codes (workspace_id)');
    expect(onlineSql).toContain('ON context_versions (workspace_id, is_active)');

    expect(govSql).toContain('CREATE TABLE IF NOT EXISTS warnings');
    expect(govSql).toContain('CREATE TABLE IF NOT EXISTS decisions');
    expect(govSql).toContain('CREATE TABLE IF NOT EXISTS prompt_history');
    expect(govSql).toContain('ON DELETE CASCADE');
    expect(govSql).toContain('ON DELETE SET NULL');
    expect(govSql).toContain('CREATE UNIQUE INDEX IF NOT EXISTS decisions_workspace_code_idx');
    expect(govSql).toContain('ON decisions (workspace_id, code)');
    expect(govSql).toContain('warnings_workspace_status_idx');
    expect(govSql).toContain('warnings_workspace_created_idx');
    expect(govSql).toContain('decisions_workspace_created_idx');
    expect(govSql).toContain('prompt_history_workspace_user_created_idx');

    expect(phase2Sql).toContain('ALTER TABLE changesets');
    expect(phase2Sql).toContain('files_json');
    expect(phase2Sql).toContain('diff_content');
    expect(phase2Sql).toContain('CREATE TABLE IF NOT EXISTS webhook_deliveries');
    expect(phase2Sql).toContain('changesets_workspace_status_idx');
    expect(phase2Sql).toContain('changesets_repo_pr_idx');
    expect(phase2Sql).toContain('audit_reports_changeset_created_idx');
    expect(phase2Sql).toContain('approval_events_changeset_created_idx');

    expect(phase3Sql).toContain('ALTER TABLE research_entries');
    expect(phase3Sql).toContain('linked_changeset_ref');
    expect(phase3Sql).toContain('linked_decision_code');
    expect(phase3Sql).toContain('context_chunks_workspace_idx');
    expect(phase3Sql).toContain('CREATE TABLE IF NOT EXISTS calendar_integrations');
    expect(phase3Sql).toContain('calendar_integrations_ws_user_idx');

    expect(execSql).toContain('CREATE TABLE IF NOT EXISTS execution_runs');
    expect(execSql).toContain('execution_runs_ws_client_run_idx');
    expect(execSql).toContain('execution_runs_ws_started_idx');
    expect(execSql).toContain('usage_ledger_ws_created_idx');

    expect(chatsSql).toContain('CREATE TABLE IF NOT EXISTS chat_threads');
    expect(chatsSql).toContain('CREATE TABLE IF NOT EXISTS chat_messages');
    expect(chatsSql).toContain('chat_threads_ws_scope_owner_idx');
    expect(chatsSql).toContain('chat_messages_thread_created_idx');

    expect(integrationsSql).toContain('CREATE TABLE IF NOT EXISTS user_integrations');
    expect(integrationsSql).toContain('user_integrations_ws_user_provider_idx');
  });
});
