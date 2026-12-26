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

// --- Master & Personal Persistent Chats ---
export const ChatThreadScopeSchema = z.enum(['master', 'personal']);
export type ChatThreadScope = z.infer<typeof ChatThreadScopeSchema>;

export const ChatThreadSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  scope: ChatThreadScopeSchema,
  ownerUserId: z.string().nullable(),
  title: z.string(),
  provider: AIProviderSchema,
  model: z.string(),
  systemPrompt: z.string().nullable(),
  lastMessagePreview: z.string().nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ChatThread = z.infer<typeof ChatThreadSchema>;

export const ChatMessageRecordSchema = z.object({
  id: z.string(),
  threadId: z.string(),
  authorUserId: z.string().nullable(),
  authorName: z.string().nullable(),
  role: ChatRoleSchema,
  content: z.string(),
  provider: z.string().nullable(),
  model: z.string().nullable(),
  tokensIn: z.number().int().nonnegative(),
  tokensOut: z.number().int().nonnegative(),
  createdAt: z.string(),
});
export type ChatMessageRecord = z.infer<typeof ChatMessageRecordSchema>;

export const CreateChatThreadRequestSchema = z.object({
  workspaceId: z.string().min(1).optional(),
  scope: ChatThreadScopeSchema.default('personal'),
  title: z.string().min(1).max(120).optional(),
  provider: AIProviderSchema.optional(),
  model: z.string().min(1).max(160).optional(),
  systemPrompt: z.string().max(8000).nullable().optional(),
  resetMaster: z.boolean().optional(),
});
export type CreateChatThreadRequest = z.infer<
  typeof CreateChatThreadRequestSchema
>;

export const UpdateChatThreadRequestSchema = z.object({
  title: z.string().min(1).max(120).optional(),
  provider: AIProviderSchema.optional(),
  model: z.string().min(1).max(160).optional(),
  systemPrompt: z.string().max(8000).nullable().optional(),
});
export type UpdateChatThreadRequest = z.infer<
  typeof UpdateChatThreadRequestSchema
>;

export const SendChatMessageRequestSchema = z.object({
  content: z.string().min(1).max(60000),
  provider: AIProviderSchema.optional(),
  model: z.string().min(1).max(160).optional(),
  includeContext: z.boolean().optional(),
});
export type SendChatMessageRequest = z.infer<
  typeof SendChatMessageRequestSchema
>;

export const ListChatsResponseSchema = z.object({
  workspaceId: z.string(),
  master: ChatThreadSchema,
  personal: z.array(ChatThreadSchema),
});
export type ListChatsResponse = z.infer<typeof ListChatsResponseSchema>;

export const ListChatMessagesResponseSchema = z.object({
  thread: ChatThreadSchema,
  messages: z.array(ChatMessageRecordSchema),
  hasMore: z.boolean(),
  nextCursor: z.string().nullable(),
});
export type ListChatMessagesResponse = z.infer<
  typeof ListChatMessagesResponseSchema
>;

export const SendChatMessageResponseSchema = z.object({
  thread: ChatThreadSchema,
  userMessage: ChatMessageRecordSchema,
  assistantMessage: ChatMessageRecordSchema,
  usage: z.object({
    tokensIn: z.number().int().nonnegative(),
    tokensOut: z.number().int().nonnegative(),
    estimatedCostUsd: z.number().nonnegative(),
  }),
});
export type SendChatMessageResponse = z.infer<
  typeof SendChatMessageResponseSchema
>;
