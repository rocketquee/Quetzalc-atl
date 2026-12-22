import { z } from 'zod';

export const KANBAN_COLUMNS = [
  'todo',
  'in_progress',
  'in_audit',
  'done',
] as const;
export const KanbanColumnSchema = z.enum(KANBAN_COLUMNS);
export type KanbanColumn = z.infer<typeof KanbanColumnSchema>;

export const KANBAN_PRIORITIES = ['low', 'medium', 'high'] as const;
export const KanbanPrioritySchema = z.enum(KANBAN_PRIORITIES);
export type KanbanPriority = z.infer<typeof KanbanPrioritySchema>;

export const KanbanTaskSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  title: z.string(),
  description: z.string(),
  column: KanbanColumnSchema,
  priority: KanbanPrioritySchema,
  assigneeUserId: z.string().nullable(),
  labels: z.array(z.string()),
  dueDate: z.string().nullable(),
  changesetId: z.string().nullable(),
  researchEntryId: z.string().nullable(),
  googleCalendarEventId: z.string().nullable(),
  createdByUserId: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type KanbanTask = z.infer<typeof KanbanTaskSchema>;

export const CreateKanbanTaskRequestSchema = z.object({
  title: z.string().min(1).max(160),
  description: z.string().max(4000).default(''),
  column: KanbanColumnSchema.default('todo'),
  priority: KanbanPrioritySchema.default('medium'),
  assigneeUserId: z.string().nullable().optional(),
  labels: z.array(z.string().min(1).max(32)).max(10).default([]),
  dueDate: z.string().nullable().optional(),
  changesetId: z.string().nullable().optional(),
  researchEntryId: z.string().nullable().optional(),
});
export type CreateKanbanTaskRequest = z.infer<
  typeof CreateKanbanTaskRequestSchema
>;

export const UpdateKanbanTaskRequestSchema = z.object({
  title: z.string().min(1).max(160).optional(),
  description: z.string().max(4000).optional(),
  column: KanbanColumnSchema.optional(),
  priority: KanbanPrioritySchema.optional(),
  assigneeUserId: z.string().nullable().optional(),
  labels: z.array(z.string().min(1).max(32)).max(10).optional(),
  dueDate: z.string().nullable().optional(),
  changesetId: z.string().nullable().optional(),
  researchEntryId: z.string().nullable().optional(),
});
export type UpdateKanbanTaskRequest = z.infer<
  typeof UpdateKanbanTaskRequestSchema
>;
