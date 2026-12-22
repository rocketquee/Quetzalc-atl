import { z } from 'zod';

// --- Semantic Context / pgvector ---
export const ContextSourceTypeSchema = z.enum(['context', 'adr', 'research']);
export type ContextSourceType = z.infer<typeof ContextSourceTypeSchema>;

export const ContextChunkMatchSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  contextVersionId: z.string(),
  sourcePath: z.string(),
  sourceType: ContextSourceTypeSchema,
  chunkIndex: z.number().int().nonnegative(),
  content: z.string(),
  score: z.number().min(-1).max(1),
});
export type ContextChunkMatch = z.infer<typeof ContextChunkMatchSchema>;

export const ContextSearchRequestSchema = z.object({
  query: z.string().min(2).max(1000),
  topK: z.number().int().min(1).max(20).default(6),
  sourceTypes: z.array(ContextSourceTypeSchema).optional(),
});
export type ContextSearchRequest = z.infer<typeof ContextSearchRequestSchema>;

export const ContextReindexResultSchema = z.object({
  workspaceId: z.string(),
  contextVersionId: z.string(),
  chunkCount: z.number().int().nonnegative(),
  sourcesIndexed: z.number().int().nonnegative(),
});
export type ContextReindexResult = z.infer<typeof ContextReindexResultSchema>;

// --- Collaborative Research ---
export const ResearchKindSchema = z.enum(['finding', 'adr', 'benchmark', 'rfc']);
export type ResearchKind = z.infer<typeof ResearchKindSchema>;

export const ResearchEntrySchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  authorUserId: z.string(),
  kind: ResearchKindSchema,
  title: z.string(),
  contentMarkdown: z.string(),
  linkedChangesetId: z.string().nullable(),
  linkedDecisionCode: z.string().nullable(),
  tags: z.array(z.string()),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ResearchEntry = z.infer<typeof ResearchEntrySchema>;

export const CreateResearchEntryRequestSchema = z.object({
  kind: ResearchKindSchema.default('finding'),
  title: z.string().min(3).max(180),
  contentMarkdown: z.string().min(5).max(20000),
  linkedChangesetId: z.string().max(100).nullable().optional(),
  linkedDecisionCode: z.string().max(32).nullable().optional(),
  tags: z.array(z.string().min(1).max(40)).max(10).default([]),
});
export type CreateResearchEntryRequest = z.infer<
  typeof CreateResearchEntryRequestSchema
>;

export const UpdateResearchEntryRequestSchema =
  CreateResearchEntryRequestSchema.partial();
export type UpdateResearchEntryRequest = z.infer<
  typeof UpdateResearchEntryRequestSchema
>;

// --- Optional Google Calendar Skill ---
export const GOOGLE_CALENDAR_MIN_SCOPE =
  'https://www.googleapis.com/auth/calendar.events' as const;

export const CalendarSkillStatusSchema = z.object({
  enabled: z.boolean(),
  scope: z.literal(GOOGLE_CALENDAR_MIN_SCOPE),
  calendarId: z.string(),
  connected: z.boolean(),
  oauthConfigured: z.boolean(),
  lastSyncedAt: z.string().nullable(),
  lastSyncStatus: z.enum(['idle', 'synced', 'error']),
  lastSyncError: z.string().nullable(),
});
export type CalendarSkillStatus = z.infer<typeof CalendarSkillStatusSchema>;

export const UpdateCalendarSkillRequestSchema = z.object({
  enabled: z.boolean(),
  calendarId: z.string().min(1).max(160).optional(),
  accessToken: z.string().min(8).max(4096).optional(),
});
export type UpdateCalendarSkillRequest = z.infer<
  typeof UpdateCalendarSkillRequestSchema
>;

export const CalendarSyncResultSchema = z.object({
  syncedCount: z.number().int().nonnegative(),
  skippedReason: z.string().nullable(),
  syncedTaskIds: z.array(z.string()),
});
export type CalendarSyncResult = z.infer<typeof CalendarSyncResultSchema>;
