import { z } from 'zod';

export const INTEGRATION_PROVIDERS = [
  'google_workspace',
  'github',
  'notion',
  'slack',
] as const;

export const IntegrationProviderSchema = z.enum(INTEGRATION_PROVIDERS);
export type IntegrationProvider = z.infer<typeof IntegrationProviderSchema>;

export const IntegrationStoredStatusSchema = z.enum([
  'connected',
  'revoked',
  'error',
]);
export type IntegrationStoredStatus = z.infer<
  typeof IntegrationStoredStatusSchema
>;

export const GOOGLE_WORKSPACE_SCOPE_PRESETS = [
  {
    id: 'gmail_read',
    label: 'Gmail (lectura)',
    scope: 'https://www.googleapis.com/auth/gmail.readonly',
  },
  {
    id: 'gmail_send',
    label: 'Gmail (envío)',
    scope: 'https://www.googleapis.com/auth/gmail.send',
  },
  {
    id: 'drive_read',
    label: 'Google Drive (lectura)',
    scope: 'https://www.googleapis.com/auth/drive.readonly',
  },
  {
    id: 'calendar_events',
    label: 'Google Calendar',
    scope: 'https://www.googleapis.com/auth/calendar.events',
  },
  {
    id: 'docs',
    label: 'Google Docs',
    scope: 'https://www.googleapis.com/auth/documents',
  },
  {
    id: 'sheets',
    label: 'Google Sheets',
    scope: 'https://www.googleapis.com/auth/spreadsheets',
  },
] as const;

export const DEFAULT_GOOGLE_WORKSPACE_SCOPES = GOOGLE_WORKSPACE_SCOPE_PRESETS.map(
  (p) => p.scope,
);

export const UserIntegrationSummarySchema = z.object({
  id: z.string().nullable(),
  workspaceId: z.string(),
  provider: IntegrationProviderSchema,
  status: z.enum(['connected', 'disconnected', 'revoked', 'error']),
  scopes: z.array(z.string()),
  accountLabel: z.string().nullable(),
  tokenExpiresAt: z.string().nullable(),
  metadata: z.record(z.unknown()),
  updatedAt: z.string().nullable(),
});
export type UserIntegrationSummary = z.infer<
  typeof UserIntegrationSummarySchema
>;

export const ListIntegrationsResponseSchema = z.object({
  workspaceId: z.string(),
  googleOAuthConfigured: z.boolean(),
  integrations: z.array(UserIntegrationSummarySchema),
});
export type ListIntegrationsResponse = z.infer<
  typeof ListIntegrationsResponseSchema
>;

export const StartGoogleIntegrationRequestSchema = z.object({
  workspaceId: z.string().min(1).optional(),
  redirectUri: z.string().url(),
  codeChallenge: z.string().min(43).max(128),
  scopes: z.array(z.string().min(1).max(200)).min(1).max(12).optional(),
});
export type StartGoogleIntegrationRequest = z.infer<
  typeof StartGoogleIntegrationRequestSchema
>;

export const StartGoogleIntegrationResponseSchema = z.object({
  authorizationUrl: z.string().url(),
  state: z.string(),
  scopes: z.array(z.string()),
});
export type StartGoogleIntegrationResponse = z.infer<
  typeof StartGoogleIntegrationResponseSchema
>;

export const CompleteGoogleIntegrationRequestSchema = z.object({
  workspaceId: z.string().min(1).optional(),
  code: z.string().min(1),
  codeVerifier: z.string().min(43).max(128),
  state: z.string().min(1),
  redirectUri: z.string().url(),
});
export type CompleteGoogleIntegrationRequest = z.infer<
  typeof CompleteGoogleIntegrationRequestSchema
>;

export const ConnectTokenIntegrationRequestSchema = z.object({
  workspaceId: z.string().min(1).optional(),
  credential: z.string().min(8).max(400),
  accountLabel: z.string().max(160).optional(),
});
export type ConnectTokenIntegrationRequest = z.infer<
  typeof ConnectTokenIntegrationRequestSchema
>;

export const ExecuteIntegrationActionRequestSchema = z.object({
  workspaceId: z.string().min(1).optional(),
  action: z.string().min(1).max(60),
  params: z.record(z.unknown()).default({}),
});
export type ExecuteIntegrationActionRequest = z.infer<
  typeof ExecuteIntegrationActionRequestSchema
>;

export const ExecuteIntegrationActionResponseSchema = z.object({
  provider: IntegrationProviderSchema,
  action: z.string(),
  summary: z.string(),
  data: z.unknown(),
  refreshedToken: z.boolean().optional(),
});
export type ExecuteIntegrationActionResponse = z.infer<
  typeof ExecuteIntegrationActionResponseSchema
>;
