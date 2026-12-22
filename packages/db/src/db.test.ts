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

  it('includes valid 0000_initial.sql and 0001_online_ready.sql migrations', async () => {
    const initialSql = await readFile(
      resolve(drizzleDir, '0000_initial.sql'),
      'utf8',
    );
    const onlineSql = await readFile(
      resolve(drizzleDir, '0001_online_ready.sql'),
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
  });
});
