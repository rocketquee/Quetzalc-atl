import {
  MAX_AUDIT_DIFF_BYTES,
  MAX_AUDIT_DIFF_LINES,
  type PreflightSecurityReport,
  type SecretFinding,
} from '@quetzalcoatl/contracts';

export function maskApiKey(rawKey: string): string {
  const trimmed = rawKey.trim();
  if (trimmed.length <= 8) return '****';
  const last4 = trimmed.slice(-4);
  const prefixMatch =
    /^(nvapi-|sk-or-v1-|sk-ant-|sk-|AIza|gsk_|xai-|pplx-|ghp_|github_pat_)/.exec(
      trimmed,
    );
  const prefix = prefixMatch ? prefixMatch[1] : '';
  return `${prefix}...${last4}`;
}

const SECRET_RULES: ReadonlyArray<{
  ruleId: string;
  label: string;
  regex: RegExp;
}> = [
  {
    ruleId: 'nvidia-key',
    label: 'Posible API key de NVIDIA NIM',
    regex: /\bnvapi-[A-Za-z0-9_-]{20,}\b/g,
  },
  {
    ruleId: 'openai-key',
    label: 'Posible API key de OpenAI / compatible',
    regex: /\bsk-[A-Za-z0-9_-]{20,}\b/g,
  },
  {
    ruleId: 'anthropic-key',
    label: 'Posible API key de Anthropic',
    regex: /\bsk-ant-[A-Za-z0-9_-]{16,}\b/g,
  },
  {
    ruleId: 'google-api-key',
    label: 'Posible API key de Google / Gemini',
    regex: /\bAIza[0-9A-Za-z_-]{20,}\b/g,
  },
  {
    ruleId: 'groq-api-key',
    label: 'Posible API key de Groq',
    regex: /\bgsk_[A-Za-z0-9]{20,}\b/g,
  },
  {
    ruleId: 'github-token',
    label: 'Posible token personal de GitHub',
    regex: /\b(?:ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g,
  },
  {
    ruleId: 'private-key-pem',
    label: 'Bloque de llave privada PEM',
    regex: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g,
  },
];

export function detectLeakedSecrets(text: string): SecretFinding[] {
  const findings: SecretFinding[] = [];
  for (const rule of SECRET_RULES) {
    const matches = text.matchAll(rule.regex);
    for (const match of matches) {
      const token = match[0];
      const preview =
        token.length > 12
          ? `${token.slice(0, 6)}...${token.slice(-4)}`
          : '****';
      findings.push({
        ruleId: rule.ruleId,
        label: rule.label,
        preview,
      });
    }
  }
  return findings;
}

const PROTECTED_REGEXES: ReadonlyArray<RegExp> = [
  /^\.env(\..+)?$/,
  /^packages\/crypto\//,
  /^apps\/api\/src\/modules\/auth\//,
  /^apps\/api\/src\/routes\/auth\.ts$/,
  /^packages\/db\/drizzle\//,
  /^packages\/db\/src\/schema\.ts$/,
  /^\.github\/workflows\//,
  /(^|\/)package\.json$/,
  /^pnpm-lock\.yaml$/,
  /^apps\/desktop\/src-tauri\/Cargo\.(toml|lock)$/,
];

export function isProtectedPath(filePath: string): boolean {
  const normalized = filePath.replace(/\\/g, '/').replace(/^\.\//, '');
  if (normalized === '.env.example' || normalized.endsWith('/.env.example')) {
    return false;
  }
  return PROTECTED_REGEXES.some((re) => re.test(normalized));
}

export function evaluateProtectedPaths(filePaths: string[]): string[] {
  const unique = new Set<string>();
  for (const path of filePaths) {
    const normalized = path.replace(/\\/g, '/').replace(/^\.\//, '');
    if (isProtectedPath(normalized)) {
      unique.add(normalized);
    }
  }
  return [...unique];
}

export function runPreflightSecurityCheck(
  filePaths: string[],
  diffContent: string,
): PreflightSecurityReport {
  const protectedPathsHit = evaluateProtectedPaths(filePaths);
  const secretFindings = detectLeakedSecrets(diffContent);
  const diffBytes = Buffer.byteLength(diffContent, 'utf8');
  const diffLines = diffContent.length === 0 ? 0 : diffContent.split('\n').length;
  const exceedsDiffLimit =
    diffBytes > MAX_AUDIT_DIFF_BYTES || diffLines > MAX_AUDIT_DIFF_LINES;

  let semaphore: 'green' | 'amber' | 'red' = 'green';
  const reasons: string[] = [];

  if (secretFindings.length > 0) {
    semaphore = 'red';
    reasons.push(
      `Se detectaron ${secretFindings.length} posible(s) secreto(s) o API key(s).`,
    );
  }
  if (protectedPathsHit.length > 0) {
    semaphore = 'red';
    reasons.push(
      `Se tocaron ${protectedPathsHit.length} ruta(s) protegida(s) que requieren aprobación de owner/admin.`,
    );
  }
  if (exceedsDiffLimit) {
    if (semaphore === 'green') semaphore = 'amber';
    reasons.push(
      `El diff excede el límite recomendado (${diffBytes} bytes / ${diffLines} líneas).`,
    );
  }

  return {
    semaphore,
    protectedPathsHit,
    secretFindings,
    diffBytes,
    diffLines,
    exceedsDiffLimit,
    requiresOwnerOrAdminApproval:
      protectedPathsHit.length > 0 || secretFindings.length > 0,
    summary:
      reasons.length > 0
        ? reasons.join(' ')
        : 'Sin hallazgos de secretos ni modificaciones en rutas protegidas.',
  };
}
