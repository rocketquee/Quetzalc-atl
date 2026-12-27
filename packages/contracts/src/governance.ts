import { z } from 'zod';
import { AIProviderSchema } from './byok.js';
import { KanbanColumnSchema } from './kanban.js';
import { WorkspaceRoleSchema } from './auth.js';

// --- Metrics / Progress ---
export const WorkspaceMetricsSchema = z.object({
  kpis: z.object({
    kanbanCompletionPct: z.number().min(0).max(100),
    totalTasks: z.number().int().nonnegative(),
    totalChangesets: z.number().int().nonnegative(),
    auditedChangesets: z.number().int().nonnegative(),
    configuredProvidersCount: z.number().int().nonnegative(),
    openWarningsCount: z.number().int().nonnegative(),
    criticalWarningsCount: z.number().int().nonnegative(),
  }),
  kanbanByColumn: z.array(
    z.object({
      column: KanbanColumnSchema,
      label: z.string(),
      count: z.number().int().nonnegative(),
    }),
  ),
  auditBreakdown: z.array(
    z.object({
      status: z.enum(['approved', 'in_review', 'blocked']),
      label: z.string(),
      count: z.number().int().nonnegative(),
    }),
  ),
  providerUsage: z.array(
    z.object({
      provider: AIProviderSchema,
      label: z.string(),
      tokens: z.number().int().nonnegative(),
      requests: z.number().int().nonnegative(),
      configuredKeys: z.number().int().nonnegative(),
    }),
  ),
  memberActivity: z.array(
    z.object({
      userId: z.string(),
      displayName: z.string(),
      role: WorkspaceRoleSchema,
      tasksAssigned: z.number().int().nonnegative(),
      actionsCount: z.number().int().nonnegative(),
    }),
  ),
});
export type WorkspaceMetrics = z.infer<typeof WorkspaceMetricsSchema>;

// --- Governance: Warnings, Decisions (ADRs) & Impact ---
export const WarningSeveritySchema = z.enum(['critical', 'warning', 'info']);
export type WarningSeverity = z.infer<typeof WarningSeveritySchema>;

export const WarningCategorySchema = z.enum([
  'protected_path',
  'stale_context',
  'byok_budget',
  'ci_failure',
]);
export type WarningCategory = z.infer<typeof WarningCategorySchema>;

export const WorkspaceWarningSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  severity: WarningSeveritySchema,
  category: WarningCategorySchema,
  title: z.string(),
  description: z.string(),
  status: z.enum(['open', 'reviewed']),
  affectedFiles: z.array(z.string()),
  changesetId: z.string().nullable(),
  reviewedByUserId: z.string().nullable(),
  reviewedAt: z.string().nullable(),
  createdAt: z.string(),
});
export type WorkspaceWarning = z.infer<typeof WorkspaceWarningSchema>;

export const DecisionImpactSchema = z.enum(['high', 'medium', 'low']);
export type DecisionImpact = z.infer<typeof DecisionImpactSchema>;

export const DecisionRecordSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  code: z.string(),
  title: z.string(),
  summary: z.string(),
  impact: DecisionImpactSchema,
  status: z.enum(['approved', 'proposed', 'superseded']),
  affectedFiles: z.array(z.string()),
  changesetId: z.string().nullable(),
  prUrl: z.string().nullable(),
  authorUserId: z.string(),
  createdAt: z.string(),
});
export type DecisionRecord = z.infer<typeof DecisionRecordSchema>;

export const CreateDecisionRequestSchema = z.object({
  title: z.string().min(3).max(160),
  summary: z.string().min(5).max(4000),
  impact: DecisionImpactSchema.default('medium'),
  status: z.enum(['approved', 'proposed']).default('proposed'),
  affectedFiles: z.array(z.string().min(1).max(300)).max(20).default([]),
  changesetId: z.string().max(64).nullable().optional(),
  prUrl: z.string().max(300).nullable().optional(),
});
export type CreateDecisionRequest = z.infer<typeof CreateDecisionRequestSchema>;

// --- Prompt Studio ---
export const PromptTaskTypeSchema = z.enum([
  'code',
  'audit',
  'research',
  'design_ui',
  'docs',
  'image_design',
]);
export type PromptTaskType = z.infer<typeof PromptTaskTypeSchema>;

export const PromptTargetAiSchema = z.enum([
  'antigravity',
  'claude',
  'gpt',
  'gemini',
  'groq_openrouter',
]);
export type PromptTargetAi = z.infer<typeof PromptTargetAiSchema>;

export const PromptAttachmentSchema = z.object({
  kind: z.enum(['task', 'research', 'file']),
  ref: z.string().min(1).max(200),
  label: z.string().min(1).max(200),
});
export type PromptAttachment = z.infer<typeof PromptAttachmentSchema>;

export const GeneratePromptRequestSchema = z.object({
  brief: z.string().min(5).max(4000),
  taskType: PromptTaskTypeSchema,
  targetAi: PromptTargetAiSchema,
  attachments: z.array(PromptAttachmentSchema).max(12).default([]),
  useAiEnhancement: z.boolean().default(false),
  provider: AIProviderSchema.optional(),
  modelId: z.string().min(1).max(160).optional(),
});
export type GeneratePromptRequest = z.infer<typeof GeneratePromptRequestSchema>;

export const PromptHistoryEntrySchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  userId: z.string(),
  brief: z.string(),
  taskType: PromptTaskTypeSchema,
  targetAi: PromptTargetAiSchema,
  contextVersionId: z.string(),
  attachments: z.array(PromptAttachmentSchema),
  generatedPrompt: z.string(),
  engine: z.enum(['deterministic_template', 'ai_gateway']),
  createdAt: z.string(),
});
export type PromptHistoryEntry = z.infer<typeof PromptHistoryEntrySchema>;
