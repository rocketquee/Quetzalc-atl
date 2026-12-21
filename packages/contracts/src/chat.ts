import { z } from 'zod';
import { AIProviderSchema } from './byok.js';

export const ChatRoleSchema = z.enum(['system', 'user', 'assistant']);
export type ChatRole = z.infer<typeof ChatRoleSchema>;

export const ChatMessageInputSchema = z.object({
  role: ChatRoleSchema,
  content: z.string().min(1).max(60000),
});
export type ChatMessageInput = z.infer<typeof ChatMessageInputSchema>;

export const ChatStreamRequestSchema = z.object({
  conversationId: z.string().optional(),
  provider: AIProviderSchema,
  modelId: z.string().min(1).max(160),
  messages: z.array(ChatMessageInputSchema).min(1).max(60),
  temperature: z.number().min(0).max(2).optional(),
  maxTokens: z.number().int().min(1).max(32000).optional(),
  includeContext: z.boolean().default(true),
});
export type ChatStreamRequest = z.infer<typeof ChatStreamRequestSchema>;

export const ContextSnapshotSchema = z.object({
  contextVersionId: z.string(),
  commitSha: z.string().nullable(),
  rawContent: z.string(),
  updatedAt: z.string(),
  isActive: z.boolean(),
  protectedPaths: z.array(z.string()),
});
export type ContextSnapshot = z.infer<typeof ContextSnapshotSchema>;

export const ConversationSummarySchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  title: z.string(),
  provider: AIProviderSchema,
  modelId: z.string(),
  contextVersionId: z.string(),
  updatedAt: z.string(),
});
export type ConversationSummary = z.infer<typeof ConversationSummarySchema>;
