import { z } from 'zod';

// --- Metrics Timeseries ---
export const MetricsTimeseriesPointSchema = z.object({
  date: z.string(), // YYYY-MM-DD (UTC)
  label: z.string(),
  apiCalls: z.number().int().nonnegative(),
  usageRequests: z.number().int().nonnegative(),
  auditEvents: z.number().int().nonnegative(),
  localRuns: z.number().int().nonnegative(),
  tokens: z.number().int().nonnegative(),
});
export type MetricsTimeseriesPoint = z.infer<
  typeof MetricsTimeseriesPointSchema
>;

export const MetricsTimeseriesResponseSchema = z.object({
  workspaceId: z.string(),
  days: z.number().int().min(1).max(90),
  points: z.array(MetricsTimeseriesPointSchema),
  totals: z.object({
    apiCalls: z.number().int().nonnegative(),
    usageRequests: z.number().int().nonnegative(),
    auditEvents: z.number().int().nonnegative(),
    localRuns: z.number().int().nonnegative(),
    tokens: z.number().int().nonnegative(),
  }),
});
export type MetricsTimeseriesResponse = z.infer<
  typeof MetricsTimeseriesResponseSchema
>;

// --- Synced Execution Runs ---
export const ExecutionKindSchema = z.enum(['terminal', 'skill', 'api']);
export type ExecutionKind = z.infer<typeof ExecutionKindSchema>;

export const ExecutionStatusSchema = z.enum(['running', 'success', 'error']);
export type ExecutionStatus = z.infer<typeof ExecutionStatusSchema>;

export const SyncedExecutionSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  userId: z.string(),
  clientRunId: z.string(),
  kind: ExecutionKindSchema,
  title: z.string(),
  commandOrTarget: z.string(),
  status: ExecutionStatusSchema,
  durationMs: z.number().int().nonnegative(),
  exitCode: z.number().int().nullable(),
  outputSummary: z.string(),
  startedAt: z.string(),
  createdAt: z.string(),
});
export type SyncedExecution = z.infer<typeof SyncedExecutionSchema>;

export const CreateSyncedExecutionRequestSchema = z.object({
  workspaceId: z.string().min(1).optional(),
  clientRunId: z.string().min(1).max(120),
  kind: ExecutionKindSchema,
  title: z.string().min(1).max(160),
  commandOrTarget: z.string().min(1).max(500),
  status: ExecutionStatusSchema,
  durationMs: z.number().int().min(0).max(86_400_000).default(0),
  exitCode: z.number().int().nullable().optional(),
  outputSummary: z.string().max(2000).default(''),
  startedAt: z.string().datetime().optional(),
});
export type CreateSyncedExecutionRequest = z.infer<
  typeof CreateSyncedExecutionRequestSchema
>;

export const ListExecutionsResponseSchema = z.object({
  workspaceId: z.string(),
  executions: z.array(SyncedExecutionSchema),
});
export type ListExecutionsResponse = z.infer<
  typeof ListExecutionsResponseSchema
>;
