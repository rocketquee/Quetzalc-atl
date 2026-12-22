import { z } from 'zod';
import {
  AuditSemaphoreSchema,
  SecretFindingSchema,
} from './security.js';

export const ChangeSetStatusSchema = z.enum([
  'DRAFT',
  'AUDITING',
  'PENDING_ADMIN_APPROVAL',
  'CHANGES_REQUESTED',
  'BLOCKED',
  'MERGED',
  'REJECTED',
]);
export type ChangeSetStatus = z.infer<typeof ChangeSetStatusSchema>;

export const CheckRunSummarySchema = z.object({
  name: z.string().min(1).max(160),
  status: z.enum(['queued', 'in_progress', 'completed']),
  conclusion: z
    .enum([
      'success',
      'failure',
      'neutral',
      'cancelled',
      'timed_out',
      'action_required',
      'skipped',
    ])
    .nullable(),
  detailsUrl: z.string().nullable().optional(),
});
export type CheckRunSummary = z.infer<typeof CheckRunSummarySchema>;

export const SemanticAuditFindingSchema = z.object({
  severity: z.enum(['critical', 'warning', 'info']),
  file: z.string().nullable().optional(),
  title: z.string(),
  recommendation: z.string(),
});
export type SemanticAuditFinding = z.infer<typeof SemanticAuditFindingSchema>;

export const SemanticAuditOutputSchema = z.object({
  recommendedSemaphore: AuditSemaphoreSchema,
  riskScore: z.number().int().min(0).max(100),
  summary: z.string(),
  findings: z.array(SemanticAuditFindingSchema).default([]),
  protectedPathAck: z.boolean().default(false),
  engine: z
    .enum(['ai_gateway', 'deterministic_fallback'])
    .default('deterministic_fallback'),
});
export type SemanticAuditOutput = z.infer<typeof SemanticAuditOutputSchema>;

export const DeterministicAuditSummarySchema = z.object({
  semaphore: AuditSemaphoreSchema,
  protectedPathsHit: z.array(z.string()),
  secretFindings: z.array(SecretFindingSchema),
  diffBytes: z.number().int().nonnegative(),
  diffLines: z.number().int().nonnegative(),
  exceedsDiffLimit: z.boolean(),
  failedChecks: z.array(z.string()),
  pendingChecks: z.array(z.string()),
  checkRuns: z.array(CheckRunSummarySchema),
  passedAllDeterministic: z.boolean(),
});
export type DeterministicAuditSummary = z.infer<
  typeof DeterministicAuditSummarySchema
>;

export const AuditReportRecordSchema = z.object({
  id: z.string(),
  changesetId: z.string(),
  headSha: z.string(),
  semaphore: AuditSemaphoreSchema,
  deterministicSummary: DeterministicAuditSummarySchema,
  semanticSummary: SemanticAuditOutputSchema.nullable(),
  createdAt: z.string(),
});
export type AuditReportRecord = z.infer<typeof AuditReportRecordSchema>;

export const ApprovalActionSchema = z.enum([
  'approve_merge',
  'request_changes',
  'reject',
]);
export type ApprovalAction = z.infer<typeof ApprovalActionSchema>;

export const ApprovalEventRecordSchema = z.object({
  id: z.string(),
  changesetId: z.string(),
  actorUserId: z.string(),
  action: ApprovalActionSchema,
  comment: z.string().nullable(),
  expectedHeadSha: z.string().nullable(),
  createdAt: z.string(),
});
export type ApprovalEventRecord = z.infer<typeof ApprovalEventRecordSchema>;

export const DiffLineEntrySchema = z.object({
  type: z.enum(['ctx', 'add', 'del']),
  text: z.string(),
});
export type DiffLineEntry = z.infer<typeof DiffLineEntrySchema>;

export const ChangeSetFileEntrySchema = z.object({
  path: z.string().min(1).max(400),
  content: z.string().max(500_000).optional(),
  additions: z.number().int().nonnegative().default(0),
  deletions: z.number().int().nonnegative().default(0),
  protectedPath: z.boolean().optional(),
  diffLines: z.array(DiffLineEntrySchema).optional(),
});
export type ChangeSetFileEntry = z.infer<typeof ChangeSetFileEntrySchema>;

export const ChangeSetRecordSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  authorUserId: z.string(),
  title: z.string(),
  description: z.string(),
  branchName: z.string(),
  repoFullName: z.string().nullable(),
  installationId: z.string().nullable(),
  prNumber: z.number().int().positive().nullable(),
  prUrl: z.string().nullable(),
  headSha: z.string(),
  baseContextVersionId: z.string(),
  status: ChangeSetStatusSchema,
  needsRebase: z.boolean(),
  files: z.array(ChangeSetFileEntrySchema),
  diffContent: z.string(),
  latestAudit: AuditReportRecordSchema.nullable(),
  approvalEvents: z.array(ApprovalEventRecordSchema),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ChangeSetRecord = z.infer<typeof ChangeSetRecordSchema>;

export const CreateChangeSetRequestSchema = z.object({
  title: z.string().min(3).max(180),
  description: z.string().max(4000).default(''),
  baseBranch: z.string().min(1).max(120).default('main'),
  repoFullName: z.string().min(3).max(200).optional(),
  installationId: z.string().min(1).max(64).optional(),
  files: z.array(ChangeSetFileEntrySchema).min(1).max(100),
  diffContent: z.string().max(1_000_000).optional(),
  checkRuns: z.array(CheckRunSummarySchema).max(50).optional(),
  triggerAudit: z.boolean().default(true),
});
export type CreateChangeSetRequest = z.infer<
  typeof CreateChangeSetRequestSchema
>;

export const ApproveChangeSetRequestSchema = z.object({
  expectedHeadSha: z.string().min(7).max(64),
  comment: z.string().max(2000).optional(),
  mergeMethod: z.enum(['squash', 'merge', 'rebase']).default('squash'),
});
export type ApproveChangeSetRequest = z.infer<
  typeof ApproveChangeSetRequestSchema
>;

export const RequestChangesChangeSetRequestSchema = z.object({
  comment: z.string().min(3).max(2000),
});
export type RequestChangesChangeSetRequest = z.infer<
  typeof RequestChangesChangeSetRequestSchema
>;

export const RejectChangeSetRequestSchema = z.object({
  comment: z.string().max(2000).optional(),
});
export type RejectChangeSetRequest = z.infer<
  typeof RejectChangeSetRequestSchema
>;
