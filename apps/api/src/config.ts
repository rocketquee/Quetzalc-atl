import { randomBytes } from 'node:crypto';
import { z } from 'zod';

const ConfigSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  HOST: z.string().default('127.0.0.1'),
  DATABASE_URL: z.string().optional(),
  QUETZALCOATL_KMS_MASTER_KEY: z.string().optional(),
  JWT_SECRET: z.string().optional(),
  ALLOW_DEV_AUTH: z.string().optional(),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GITHUB_CLIENT_ID: z.string().optional(),
  GITHUB_WEBHOOK_SECRET: z.string().optional(),
});

export interface AppConfig {
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  host: string;
  databaseUrl?: string;
  kmsMasterKeyHex: string;
  jwtSecret: string;
  allowDevAuth: boolean;
  googleClientId?: string;
  githubClientId?: string;
  githubWebhookSecret?: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = ConfigSchema.parse(env);
  const isProd = parsed.NODE_ENV === 'production';

  const kmsMasterKeyHex =
    parsed.QUETZALCOATL_KMS_MASTER_KEY && parsed.QUETZALCOATL_KMS_MASTER_KEY.length > 0
      ? parsed.QUETZALCOATL_KMS_MASTER_KEY
      : isProd
        ? (() => {
            throw new Error(
              'QUETZALCOATL_KMS_MASTER_KEY is required in production',
            );
          })()
        : randomBytes(32).toString('hex');

  const jwtSecret =
    parsed.JWT_SECRET && parsed.JWT_SECRET.length >= 16
      ? parsed.JWT_SECRET
      : isProd
        ? (() => {
            throw new Error('JWT_SECRET (>=16 chars) is required in production');
          })()
        : randomBytes(32).toString('hex');

  const allowDevAuth =
    !isProd &&
    (parsed.ALLOW_DEV_AUTH === undefined || parsed.ALLOW_DEV_AUTH === 'true');

  return {
    nodeEnv: parsed.NODE_ENV,
    port: parsed.PORT,
    host: parsed.HOST,
    databaseUrl:
      parsed.DATABASE_URL && parsed.DATABASE_URL.length > 0
        ? parsed.DATABASE_URL
        : undefined,
    kmsMasterKeyHex,
    jwtSecret,
    allowDevAuth,
    googleClientId: parsed.GOOGLE_CLIENT_ID || undefined,
    githubClientId: parsed.GITHUB_CLIENT_ID || undefined,
    githubWebhookSecret: parsed.GITHUB_WEBHOOK_SECRET || undefined,
  };
}
