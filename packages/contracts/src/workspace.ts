import { z } from 'zod';
import { WorkspaceRoleSchema } from './auth.js';

export const INVITE_CODE_REGEX = /^QTZ-[A-Z0-9]{4}-[A-Z0-9]{4}$/;

export const CreateInvitationRequestSchema = z.object({
  role: z.enum(['admin', 'member']).default('member'),
  expiresInHours: z.number().int().min(1).max(24 * 30).default(72),
  maxUses: z.number().int().min(1).max(100).default(1),
  note: z.string().max(160).optional(),
});
export type CreateInvitationRequest = z.infer<
  typeof CreateInvitationRequestSchema
>;

export const InvitationSummarySchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  codeHint: z.string(),
  role: z.enum(['admin', 'member']),
  maxUses: z.number().int(),
  usedCount: z.number().int(),
  expiresAt: z.string(),
  revokedAt: z.string().nullable(),
  note: z.string().nullable(),
  createdByUserId: z.string(),
  createdAt: z.string(),
});
export type InvitationSummary = z.infer<typeof InvitationSummarySchema>;

export const CreateInvitationResponseSchema = z.object({
  invitation: InvitationSummarySchema,
  code: z.string().regex(INVITE_CODE_REGEX),
});
export type CreateInvitationResponse = z.infer<
  typeof CreateInvitationResponseSchema
>;

export const RedeemInvitationRequestSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(INVITE_CODE_REGEX, 'Formato esperado: QTZ-XXXX-XXXX'),
});
export type RedeemInvitationRequest = z.infer<
  typeof RedeemInvitationRequestSchema
>;

export const WorkspaceMemberSchema = z.object({
  userId: z.string(),
  email: z.string().email(),
  displayName: z.string(),
  role: WorkspaceRoleSchema,
  status: z.enum(['active', 'revoked']),
  joinedAt: z.string(),
  revokedAt: z.string().nullable(),
});
export type WorkspaceMember = z.infer<typeof WorkspaceMemberSchema>;
