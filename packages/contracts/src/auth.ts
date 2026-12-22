import { z } from 'zod';

export const AUTH_PROVIDERS = ['google', 'github', 'magic_link'] as const;
export const AuthProviderSchema = z.enum(AUTH_PROVIDERS);
export type AuthProvider = z.infer<typeof AuthProviderSchema>;

export const WORKSPACE_ROLES = ['owner', 'admin', 'member'] as const;
export const WorkspaceRoleSchema = z.enum(WORKSPACE_ROLES);
export type WorkspaceRole = z.infer<typeof WorkspaceRoleSchema>;

export const PkceStartRequestSchema = z.object({
  provider: AuthProviderSchema,
  redirectUri: z.string().url(),
  codeChallenge: z.string().min(43).max(128).optional(),
  email: z.string().email().optional(),
});
export type PkceStartRequest = z.infer<typeof PkceStartRequestSchema>;

export const PkceStartResponseSchema = z.object({
  provider: AuthProviderSchema,
  state: z.string(),
  authorizationUrl: z.string(),
  usesLoopbackRfc8252: z.boolean(),
  isConfigured: z.boolean().default(false),
  note: z.string(),
});
export type PkceStartResponse = z.infer<typeof PkceStartResponseSchema>;

export const PkceExchangeRequestSchema = z.object({
  provider: AuthProviderSchema,
  code: z.string().min(1),
  codeVerifier: z.string().min(43).max(128),
  state: z.string().min(1),
  redirectUri: z.string().url().optional(),
  email: z.string().email().optional(),
  displayName: z.string().min(1).max(120).optional(),
});
export type PkceExchangeRequest = z.infer<typeof PkceExchangeRequestSchema>;

export const DevLoginRequestSchema = z.object({
  email: z.string().email(),
  displayName: z.string().min(1).max(120),
  provider: AuthProviderSchema.default('google'),
  preferredRole: WorkspaceRoleSchema.optional(),
});
export type DevLoginRequest = z.infer<typeof DevLoginRequestSchema>;

export const AuthUserSchema = z.object({
  id: z.string(),
  email: z.string().email(),
  displayName: z.string(),
  avatarUrl: z.string().nullable(),
  primaryProvider: AuthProviderSchema,
});
export type AuthUser = z.infer<typeof AuthUserSchema>;

export const WorkspaceMembershipSummarySchema = z.object({
  workspaceId: z.string(),
  workspaceName: z.string(),
  workspaceSlug: z.string(),
  role: WorkspaceRoleSchema,
  status: z.enum(['active', 'revoked']),
});
export type WorkspaceMembershipSummary = z.infer<
  typeof WorkspaceMembershipSummarySchema
>;

export const AuthSessionResponseSchema = z.object({
  accessToken: z.string(),
  refreshToken: z.string(),
  expiresInSeconds: z.number().int().positive(),
  user: AuthUserSchema,
  memberships: z.array(WorkspaceMembershipSummarySchema),
});
export type AuthSessionResponse = z.infer<typeof AuthSessionResponseSchema>;

export const RefreshRequestSchema = z.object({
  refreshToken: z.string().min(16),
});
export type RefreshRequest = z.infer<typeof RefreshRequestSchema>;
