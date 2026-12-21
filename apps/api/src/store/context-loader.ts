import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROTECTED_PATH_PATTERNS, type ContextSnapshot } from '@quetzalcoatl/contracts';

const __dirname = dirname(fileURLToPath(import.meta.url));

export function loadLocalContextSnapshot(): ContextSnapshot {
  const candidates = [
    resolve(process.cwd(), 'CONTEXT.md'),
    resolve(__dirname, '../../../../CONTEXT.md'),
    resolve(__dirname, '../../../CONTEXT.md'),
  ];

  for (const candidate of candidates) {
    try {
      const rawContent = readFileSync(candidate, 'utf8');
      const versionMatch = /context_version_id:\s*([^\r\n]+)/.exec(rawContent);
      const contextVersionId = versionMatch?.[1]?.trim() ?? 'v0.2.0-phase1';
      return {
        contextVersionId,
        commitSha: null,
        rawContent,
        updatedAt: new Date().toISOString(),
        isActive: true,
        protectedPaths: [...PROTECTED_PATH_PATTERNS],
      };
    } catch {
      // try next candidate
    }
  }

  return {
    contextVersionId: 'v0.2.0-phase1',
    commitSha: null,
    rawContent: '# CONTEXT.md — Quetzalcóatl\nContexto maestro por defecto.',
    updatedAt: new Date().toISOString(),
    isActive: true,
    protectedPaths: [...PROTECTED_PATH_PATTERNS],
  };
}
