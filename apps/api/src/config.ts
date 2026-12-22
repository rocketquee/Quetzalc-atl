import { randomBytes } from 'node:crypto';
import { z } from 'zod';

const ConfigSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  HOST: z.string().default('127.0.0.1'),
  DATABASE_URL: z.string().optional(),
  USE_IN_MEMORY_STORE: z.string().optional(),
  QUETZALCOATL_KMS_MASTER_KEY: z.string().optional(),
  JWT_SECRET: z.string().optional(),
  ALLOW_DEV_AUTH: z.string().optional(),
  CORS_ALLOWED_ORIGINS: z.string().optional(),
  TRUST_PROXY: z.string().optional(),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  GITHUB_CLIENT_ID: z.string().optional(),
  GITHUB_CLIENT_SECRET: z.string().optional(),
  GITHUB_WEBHOOK_SECRET: z.string().optional(),
  GITHUB_APP_ID: z.string().optional(),
  GITHUB_PRIVATE_KEY: z.string().optional(),
  GITHUB_DEFAULT_INSTALLATION_ID: z.string().optional(),
});

export interface AppConfig {
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  host: string;
  databaseUrl?: string;
  useInMemoryStore: boolean;
  kmsMasterKeyHex: string;
  jwtSecret: string;
  allowDevAuth: boolean;
  corsAllowedOrigins: string[];
  trustProxy: boolean;
  googleClientId?: string;
  googleClientSecret?: string;
  githubClientId?: string;
  githubClientSecret?: string;
  githubWebhookSecret?: string;
  githubAppId?: string;
  githubPrivateKey?: string;
  githubDefaultInstallationId?: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = ConfigSchema.parse(env);
  const isProd = parsed.NODE_ENV === 'production';

  const databaseUrl =
    parsed.DATABASE_URL && parsed.DATABASE_URL.trim().length > 0
      ? parsed.DATABASE_URL.trim()
      : undefined;

  if (isProd && parsed.USE_IN_MEMORY_STORE === 'true') {
    throw new Error('USE_IN_MEMORY_STORE is not allowed in production');
  }

  if (isProd && !databaseUrl) {
    throw new Error('DATABASE_URL is required in production');
  }

  const useInMemoryStore = isProd
    ? false
    : parsed.USE_IN_MEMORY_STORE === 'true' || !databaseUrl;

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

  const corsAllowedOrigins = parsed.CORS_ALLOWED_ORIGINS
    ? parsed.CORS_ALLOWED_ORIGINS.split(',')
        .map((origin) => origin.trim())
        .filter((origin) => origin.length > 0)
    : [];

  const trustProxy =
    parsed.TRUST_PROXY === 'true'
      ? true
      : parsed.TRUST_PROXY === 'false'
        ? false
        : isProd;

  return {
    nodeEnv: parsed.NODE_ENV,
    port: parsed.PORT,
    host: parsed.HOST,
    databaseUrl,
    useInMemoryStore,
    kmsMasterKeyHex,
    jwtSecret,
    allowDevAuth,
    corsAllowedOrigins,
    trustProxy,
    googleClientId: parsed.GOOGLE_CLIENT_ID || undefined,
    googleClientSecret: parsed.GOOGLE_CLIENT_SECRET || undefined,
    githubClientId: parsed.GITHUB_CLIENT_ID || undefined,
    githubClientSecret: parsed.GITHUB_CLIENT_SECRET || undefined,
    githubWebhookSecret: parsed.GITHUB_WEBHOOK_SECRET || undefined,
    githubAppId: parsed.GITHUB_APP_ID || undefined,
    githubPrivateKey: parsed.GITHUB_PRIVATE_KEY
      ? parsed.GITHUB_PRIVATE_KEY.replace(/\\n/g, '\n')
      : undefined,
    githubDefaultInstallationId:
      parsed.GITHUB_DEFAULT_INSTALLATION_ID || undefined,
  };
}
