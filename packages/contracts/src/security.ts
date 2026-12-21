import { z } from 'zod';

/**
 * Canonical list of protected repository paths.
 * Any ChangeSet touching these triggers a red alert and requires owner/admin approval.
 */
export const PROTECTED_PATH_PATTERNS = [
  '.env',
  '.env.*',
  'packages/crypto/**',
  'apps/api/src/modules/auth/**',
  'apps/api/src/routes/auth.ts',
  'packages/db/drizzle/**',
  'packages/db/src/schema.ts',
  '.github/workflows/**',
  'package.json',
  '**/package.json',
  'pnpm-lock.yaml',
  'apps/desktop/src-tauri/Cargo.toml',
  'apps/desktop/src-tauri/Cargo.lock',
] as const;

export const MAX_AUDIT_DIFF_BYTES = 150 * 1024;
export const MAX_AUDIT_DIFF_LINES = 2500;

export const AuditSemaphoreSchema = z.enum(['green', 'amber', 'red']);
export type AuditSemaphore = z.infer<typeof AuditSemaphoreSchema>;

export const SecretFindingSchema = z.object({
  ruleId: z.string(),
  label: z.string(),
  preview: z.string(),
});
export type SecretFinding = z.infer<typeof SecretFindingSchema>;

export const PreflightSecurityRequestSchema = z.object({
  filePaths: z.array(z.string().min(1).max(400)).max(500).default([]),
  diffContent: z.string().max(1_000_000).default(''),
});
export type PreflightSecurityRequest = z.infer<
  typeof PreflightSecurityRequestSchema
>;

export const PreflightSecurityReportSchema = z.object({
  semaphore: AuditSemaphoreSchema,
  protectedPathsHit: z.array(z.string()),
  secretFindings: z.array(SecretFindingSchema),
  diffBytes: z.number().int().nonnegative(),
  diffLines: z.number().int().nonnegative(),
  exceedsDiffLimit: z.boolean(),
  requiresOwnerOrAdminApproval: z.boolean(),
  summary: z.string(),
});
export type PreflightSecurityReport = z.infer<
  typeof PreflightSecurityReportSchema
>;
