import PgBoss from 'pg-boss';

export const JOB_QUEUES = {
  AUDIT_CHANGESET: 'audit-changeset',
  REINDEX_CONTEXT: 'reindex-context',
  CALENDAR_SYNC: 'calendar-sync',
} as const;

export type JobQueueName = (typeof JOB_QUEUES)[keyof typeof JOB_QUEUES];

export async function createJobQueue(connectionString: string) {
  const boss = new PgBoss({
    connectionString,
    schema: 'pgboss',
  });
  await boss.start();
  await boss.createQueue(JOB_QUEUES.AUDIT_CHANGESET);
  await boss.createQueue(JOB_QUEUES.REINDEX_CONTEXT);
  await boss.createQueue(JOB_QUEUES.CALENDAR_SYNC);
  return boss;
}
