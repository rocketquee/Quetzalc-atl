import { createHash } from 'node:crypto';
import {
  GOOGLE_CALENDAR_MIN_SCOPE,
  type CalendarSyncResult,
} from '@quetzalcoatl/contracts';
import type { EnvelopeCipher } from '@quetzalcoatl/crypto';
import type { DataStore } from '../../store/types.js';

export interface CalendarEventUpsertInput {
  accessToken: string;
  calendarId: string;
  existingEventId?: string | null;
  summary: string;
  description: string;
  dueDate: string; // YYYY-MM-DD
}

export interface GoogleCalendarGateway {
  upsertEvent(
    input: CalendarEventUpsertInput,
  ): Promise<{ eventId: string; simulated: boolean }>;
}

export function buildGoogleCalendarOAuthUrl(params: {
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
}): string {
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.searchParams.set('client_id', params.clientId);
  url.searchParams.set('redirect_uri', params.redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', GOOGLE_CALENDAR_MIN_SCOPE);
  url.searchParams.set('include_granted_scopes', 'true');
  url.searchParams.set('state', params.state);
  url.searchParams.set('code_challenge', params.codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  url.searchParams.set('access_type', 'offline');
  url.searchParams.set('prompt', 'consent select_account');
  return url.toString();
}

export class GoogleCalendarClient implements GoogleCalendarGateway {
  private readonly fetchImpl: typeof fetch;

  constructor(options?: { fetchImpl?: typeof fetch }) {
    this.fetchImpl = options?.fetchImpl ?? fetch;
  }

  async upsertEvent(
    input: CalendarEventUpsertInput,
  ): Promise<{ eventId: string; simulated: boolean }> {
    if (input.accessToken.startsWith('sim:')) {
      const eventId =
        input.existingEventId ||
        `gcal-${createHash('sha1').update(`${input.calendarId}:${input.summary}:${input.dueDate}`).digest('hex').slice(0, 12)}`;
      return { eventId, simulated: true };
    }

    const encodedCal = encodeURIComponent(input.calendarId);
    const endpoint = input.existingEventId
      ? `https://www.googleapis.com/calendar/v3/calendars/${encodedCal}/events/${encodeURIComponent(input.existingEventId)}`
      : `https://www.googleapis.com/calendar/v3/calendars/${encodedCal}/events`;
    const method = input.existingEventId ? 'PATCH' : 'POST';

    const res = await this.fetchImpl(endpoint, {
      method,
      headers: {
        Authorization: `Bearer ${input.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        summary: input.summary,
        description: input.description,
        start: { date: input.dueDate },
        end: { date: input.dueDate },
      }),
    });

    if (!res.ok) {
      throw new Error(`Google Calendar API error: HTTP ${res.status}`);
    }
    const body = (await res.json()) as { id: string };
    return { eventId: body.id, simulated: false };
  }
}

export async function runCalendarSync(input: {
  store: DataStore;
  cipher: EnvelopeCipher;
  calendarGateway: GoogleCalendarGateway;
  workspaceId: string;
  userId?: string;
  taskId?: string;
}): Promise<CalendarSyncResult> {
  const { store, cipher, calendarGateway, workspaceId, userId, taskId } = input;

  const integration = userId
    ? await store.getCalendarIntegration(workspaceId, userId)
    : await store.getEnabledWorkspaceCalendarIntegration(workspaceId);

  if (!integration || !integration.enabled) {
    return {
      syncedCount: 0,
      skippedReason: 'skill_disabled',
      syncedTaskIds: [],
    };
  }

  if (!integration.encryptedToken) {
    await store.upsertCalendarIntegration({
      workspaceId: integration.workspaceId,
      userId: integration.userId,
      enabled: integration.enabled,
      calendarId: integration.calendarId,
      encryptedToken: null,
      lastSyncStatus: 'error',
      lastSyncError: 'Token OAuth incremental de calendar.events pendiente.',
    });
    return {
      syncedCount: 0,
      skippedReason: 'missing_oauth_token',
      syncedTaskIds: [],
    };
  }

  const accessToken = await cipher.decryptSecret(integration.encryptedToken);
  const allTasks = await store.listKanbanTasks(workspaceId);
  const targetTasks = allTasks.filter((t) => {
    if (!t.dueDate) return false;
    if (taskId && t.id !== taskId) return false;
    return true;
  });

  const syncedTaskIds: string[] = [];
  try {
    for (const task of targetTasks) {
      const result = await calendarGateway.upsertEvent({
        accessToken,
        calendarId: integration.calendarId,
        existingEventId: task.googleCalendarEventId,
        summary: `[Quetzalcóatl] ${task.title}`,
        description: task.description || `Columna: ${task.column} · Prioridad: ${task.priority}`,
        dueDate: task.dueDate ?? '',
      });
      await store.updateKanbanTask(workspaceId, task.id, {
        googleCalendarEventId: result.eventId,
      });
      syncedTaskIds.push(task.id);
    }

    await store.upsertCalendarIntegration({
      workspaceId: integration.workspaceId,
      userId: integration.userId,
      enabled: integration.enabled,
      calendarId: integration.calendarId,
      encryptedToken: integration.encryptedToken,
      lastSyncedAt: new Date().toISOString(),
      lastSyncStatus: 'synced',
      lastSyncError: null,
    });

    return {
      syncedCount: syncedTaskIds.length,
      skippedReason: null,
      syncedTaskIds,
    };
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Error sincronizando Google Calendar';
    await store.upsertCalendarIntegration({
      workspaceId: integration.workspaceId,
      userId: integration.userId,
      enabled: integration.enabled,
      calendarId: integration.calendarId,
      encryptedToken: integration.encryptedToken,
      lastSyncStatus: 'error',
      lastSyncError: message,
    });
    throw err;
  }
}
