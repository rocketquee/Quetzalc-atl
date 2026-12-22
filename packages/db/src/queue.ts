import PgBoss from 'pg-boss';

export const JOB_QUEUES = {
  AUDIT_CHANGESET: 'audit-changeset',
  REINDEX_CONTEXT: 'reindex-context',
  CALENDAR_SYNC: 'calendar-sync',
} as const;

export type JobQueueName = (typeof JOB_QUEUES)[keyof typeof JOB_QUEUES];

export interface AuditChangesetPayload {
  workspaceId: string;
  changesetId: string;
  headSha: string;
}

export interface ReindexContextPayload {
  workspaceId: string;
  commitSha: string | null;
}

export interface CalendarSyncPayload {
  workspaceId: string;
  taskId?: string;
  annotationId?: string;
}

export interface JobQueueHandlers {
  onAuditChangeset?: (payload: AuditChangesetPayload) => Promise<void>;
  onReindexContext?: (payload: ReindexContextPayload) => Promise<void>;
  onCalendarSync?: (payload: CalendarSyncPayload) => Promise<void>;
}

export interface JobQueueHandle {
  boss: PgBoss;
  enqueueAuditChangeset(payload: AuditChangesetPayload): Promise<string | null>;
  enqueueReindexContext(payload: ReindexContextPayload): Promise<string | null>;
  enqueueCalendarSync(payload: CalendarSyncPayload): Promise<string | null>;
  stop(): Promise<void>;
}

export async function createJobQueue(
  connectionString: string,
  handlers?: JobQueueHandlers,
): Promise<JobQueueHandle> {
  const boss = new PgBoss({
    connectionString,
    schema: 'pgboss',
  });

  boss.on('error', (error) => {
    console.error('[pg-boss] error:', error);
  });

  await boss.start();
  await boss.createQueue(JOB_QUEUES.AUDIT_CHANGESET);
  await boss.createQueue(JOB_QUEUES.REINDEX_CONTEXT);
  await boss.createQueue(JOB_QUEUES.CALENDAR_SYNC);

  await boss.work<AuditChangesetPayload>(
    JOB_QUEUES.AUDIT_CHANGESET,
    async (jobs) => {
      for (const job of jobs) {
        console.log(
          `[pg-boss:${JOB_QUEUES.AUDIT_CHANGESET}] job=${job.id} workspace=${job.data.workspaceId} changeset=${job.data.changesetId} headSha=${job.data.headSha}`,
        );
        if (handlers?.onAuditChangeset) {
          await handlers.onAuditChangeset(job.data);
        }
      }
    },
  );

  await boss.work<ReindexContextPayload>(
    JOB_QUEUES.REINDEX_CONTEXT,
    async (jobs) => {
      for (const job of jobs) {
        console.log(
          `[pg-boss:${JOB_QUEUES.REINDEX_CONTEXT}] job=${job.id} workspace=${job.data.workspaceId} commitSha=${job.data.commitSha ?? 'none'}`,
        );
        if (handlers?.onReindexContext) {
          await handlers.onReindexContext(job.data);
        }
      }
    },
  );

  await boss.work<CalendarSyncPayload>(
    JOB_QUEUES.CALENDAR_SYNC,
    async (jobs) => {
      for (const job of jobs) {
        console.log(
          `[pg-boss:${JOB_QUEUES.CALENDAR_SYNC}] job=${job.id} workspace=${job.data.workspaceId} task=${job.data.taskId ?? 'none'} annotation=${job.data.annotationId ?? 'none'}`,
        );
        if (handlers?.onCalendarSync) {
          await handlers.onCalendarSync(job.data);
        }
      }
    },
  );

  return {
    boss,
    enqueueAuditChangeset(payload) {
      return boss.send(JOB_QUEUES.AUDIT_CHANGESET, payload);
    },
    enqueueReindexContext(payload) {
      return boss.send(JOB_QUEUES.REINDEX_CONTEXT, payload);
    },
    enqueueCalendarSync(payload) {
      return boss.send(JOB_QUEUES.CALENDAR_SYNC, payload);
    },
    async stop() {
      await boss.stop({ graceful: true, close: true });
    },
  };
}
