import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { isTauriRuntime } from './keychain.ts';

export interface TerminalOutputChunk {
  runId: string;
  stream: 'stdout' | 'stderr' | 'system';
  line: string;
}

export interface TerminalExecResult {
  runId: string;
  exitCode: number;
  stdout: string;
  stderr: string;
  durationMs: number;
  cwd: string;
  timedOut: boolean;
}

export interface InstalledSkillInfo {
  id: string;
  name: string;
  description: string;
  sourcePath: string;
  scope: 'workspace' | 'global' | 'preview';
  hasScripts: boolean;
  riskLevel: 'low' | 'medium' | 'high';
}

export interface SkillPreviewInfo {
  slug: string;
  name: string;
  description: string;
  sourceType: 'local' | 'git';
  files: string[];
  hasScripts: boolean;
  riskLevel: 'low' | 'medium' | 'high';
  riskNotes: string[];
}

const DESTRUCTIVE_PATTERNS: Array<{ needle: string; reason: string; needsFlag?: boolean }> = [
  { needle: 'rm -rf', reason: 'Eliminación recursiva forzada (rm -rf)' },
  { needle: 'rm -fr', reason: 'Eliminación recursiva forzada (rm -fr)' },
  {
    needle: 'remove-item',
    reason: 'Eliminación de archivos o carpetas (Remove-Item)',
    needsFlag: true,
  },
  { needle: 'del /s', reason: 'Eliminación recursiva de archivos (del /s)' },
  { needle: 'rmdir /s', reason: 'Eliminación recursiva de directorios (rmdir /s)' },
  { needle: 'format ', reason: 'Formateo de unidad' },
  { needle: 'diskpart', reason: 'Modificación de particiones de disco' },
  { needle: 'clear-disk', reason: 'Borrado de disco' },
  { needle: 'shutdown', reason: 'Apagado o reinicio del sistema' },
  { needle: 'restart-computer', reason: 'Reinicio del equipo' },
  { needle: 'stop-computer', reason: 'Apagado del equipo' },
  { needle: 'git push --force', reason: 'Push forzado en Git (--force)' },
  { needle: 'git push -f', reason: 'Push forzado en Git (-f)' },
  { needle: 'git reset --hard', reason: 'Reinicio destructivo del árbol Git (--hard)' },
  { needle: 'drop table', reason: 'Eliminación de tabla SQL (DROP TABLE)' },
  { needle: 'drop database', reason: 'Eliminación de base de datos SQL (DROP DATABASE)' },
  { needle: 'truncate ', reason: 'Truncado de datos (TRUNCATE)' },
  { needle: 'reg delete', reason: 'Eliminación de clave del Registro de Windows' },
  { needle: 'bcdedit', reason: 'Modificación de arranque del sistema (bcdedit)' },
];

export function detectDestructiveCommand(command: string): string | null {
  const lower = command.toLowerCase();
  for (const item of DESTRUCTIVE_PATTERNS) {
    if (lower.includes(item.needle)) {
      if (
        item.needsFlag &&
        !lower.includes('-recurse') &&
        !lower.includes('-force')
      ) {
        continue;
      }
      return item.reason;
    }
  }
  return null;
}

const PREVIEW_SKILLS_CATALOG: InstalledSkillInfo[] = [
  {
    id: 'ui-ux-pro-max',
    name: 'ui-ux-pro-max',
    description:
      'Inteligencia de diseño UI/UX: arquitectura de información, contraste WCAG, tipografía, gráficas y guías por stack.',
    sourcePath: '.agents/skills/ui-ux-pro-max',
    scope: 'preview',
    hasScripts: true,
    riskLevel: 'medium',
  },
  {
    id: 'logo-generator',
    name: 'logo-generator',
    description:
      'Generación de isotipos geométricos SVG limpios con espacio negativo, proporción precisa y badges vectoriales.',
    sourcePath: '.agents/skills/logo-generator',
    scope: 'preview',
    hasScripts: true,
    riskLevel: 'medium',
  },
  {
    id: 'frontend-design',
    name: 'frontend-design',
    description:
      'Interfaces de producción con dirección estética definida, composición asimétrica, ritmo tipográfico y accesibilidad.',
    sourcePath: '.agents/skills/frontend-design',
    scope: 'preview',
    hasScripts: false,
    riskLevel: 'low',
  },
  {
    id: 'unslop',
    name: 'unslop',
    description:
      'Auditoría y pulido de interfaces para eliminar clichés genéricos, degradados gratuitos, ruido visual y copy inflado.',
    sourcePath: '.agents/skills/unslop',
    scope: 'preview',
    hasScripts: true,
    riskLevel: 'medium',
  },
  {
    id: 'design-system',
    name: 'design-system',
    description:
      'Arquitectura de tokens en tres capas (primitivos, semánticos y de componente) y especificaciones consistentes.',
    sourcePath: '.agents/skills/design-system',
    scope: 'preview',
    hasScripts: false,
    riskLevel: 'low',
  },
  {
    id: 'brand',
    name: 'brand',
    description:
      'Identidad visual, voz de marca y reglas de consistencia para productos y activos de Quetzalcóatl.',
    sourcePath: '.agents/skills/brand',
    scope: 'preview',
    hasScripts: false,
    riskLevel: 'low',
  },
  {
    id: 'ui-styling',
    name: 'ui-styling',
    description:
      'Patrones de componentes accesibles con Tailwind CSS, estados de foco, temas y tablas de alta legibilidad.',
    sourcePath: '.agents/skills/ui-styling',
    scope: 'preview',
    hasScripts: false,
    riskLevel: 'low',
  },
];

export async function getDefaultCwd(): Promise<string> {
  if (isTauriRuntime()) {
    return invoke<string>('terminal_get_default_cwd');
  }
  return 'e:\\Quetzalcóatl';
}

export async function subscribeTerminalOutput(
  onChunk: (chunk: TerminalOutputChunk) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) {
    return () => {};
  }
  return listen<TerminalOutputChunk>('terminal://output', (event) => {
    onChunk(event.payload);
  });
}

export async function execTerminalCommand(params: {
  runId: string;
  command: string;
  cwd?: string;
  allowDestructive?: boolean;
  onPreviewChunk?: (chunk: TerminalOutputChunk) => void;
}): Promise<TerminalExecResult> {
  const destructive = detectDestructiveCommand(params.command);
  if (destructive && !params.allowDestructive) {
    throw new Error(`CONFIRMATION_REQUIRED:${destructive}`);
  }

  if (isTauriRuntime()) {
    return invoke<TerminalExecResult>('terminal_exec_command', {
      runId: params.runId,
      command: params.command,
      cwd: params.cwd ?? null,
      allowDestructive: Boolean(params.allowDestructive),
    });
  }

  // Honest browser preview fallback (no simulated OS shell)
  const started = performance.now();
  const cwd = params.cwd || 'e:\\Quetzalcóatl';
  const normalized = params.command.trim().toLowerCase();
  let stdout = '';
  let stderr = '';
  let exitCode = 0;

  if (normalized === 'help') {
    stdout = [
      'Vista previa web detectada (sin acceso nativo a powershell.exe).',
      'Comandos de diagnóstico disponibles aquí: help, pwd, skills, status',
      'Instala y abre la app nativa Tauri v2 (.exe/.msi) para ejecutar comandos reales del sistema.',
    ].join('\n');
  } else if (normalized === 'pwd') {
    stdout = cwd;
  } else if (normalized === 'skills') {
    stdout = PREVIEW_SKILLS_CATALOG.map((s) => `${s.id} (${s.riskLevel})`).join('\n');
  } else if (normalized === 'status') {
    stdout = 'runtime=web-preview | shell=disabled | native-tauri=required';
  } else {
    stderr =
      'Ejecución real de powershell.exe deshabilitada en vista previa web. Abre Quetzalcóatl Desktop (Tauri v2) para ejecutar este comando en el sistema.';
    exitCode = 126;
  }

  const lines = (stdout || stderr).split('\n').filter(Boolean);
  for (const line of lines) {
    params.onPreviewChunk?.({
      runId: params.runId,
      stream: exitCode === 0 ? 'stdout' : 'stderr',
      line,
    });
  }

  return {
    runId: params.runId,
    exitCode,
    stdout,
    stderr,
    durationMs: Math.round(performance.now() - started),
    cwd,
    timedOut: false,
  };
}

export async function listInstalledSkills(
  workspaceRoot?: string,
): Promise<InstalledSkillInfo[]> {
  if (isTauriRuntime()) {
    return invoke<InstalledSkillInfo[]>('skills_list_installed', {
      workspaceRoot: workspaceRoot ?? null,
    });
  }
  return PREVIEW_SKILLS_CATALOG;
}

export async function previewSkillSource(source: string): Promise<SkillPreviewInfo> {
  if (isTauriRuntime()) {
    return invoke<SkillPreviewInfo>('skills_preview_source', { source });
  }
  const trimmed = source.trim();
  if (!trimmed) {
    throw new Error('Indica una ruta local o URL HTTPS de repositorio Git.');
  }
  const isGit = trimmed.startsWith('https://');
  const rawSlug = trimmed
    .replace(/\/+$/, '')
    .split(/[/\\]/)
    .pop()
    ?.replace(/\.git$/i, '') ?? 'custom-skill';
  return {
    slug: rawSlug.toLowerCase().replace(/[^a-z0-9-_]/g, '-'),
    name: rawSlug,
    description: isGit
      ? `Previsualización de repositorio externo: ${trimmed}`
      : `Previsualización local (requiere Tauri Desktop para leer SKILL.md en disco): ${trimmed}`,
    sourceType: isGit ? 'git' : 'local',
    files: ['SKILL.md (validación completa en Tauri Desktop)'],
    hasScripts: false,
    riskLevel: isGit ? 'medium' : 'low',
    riskNotes: [
      'Para validar e instalar archivos reales en .agents/skills/, ejecuta Quetzalcóatl Desktop (Tauri v2).',
    ],
  };
}

export async function readSkillDoc(sourcePath: string): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  try {
    return await invoke<string>('skills_read_doc', { sourcePath });
  } catch {
    return null;
  }
}

export async function installSkillSource(
  source: string,
  targetRoot?: string,
): Promise<InstalledSkillInfo> {
  if (isTauriRuntime()) {
    return invoke<InstalledSkillInfo>('skills_install', {
      source,
      targetRoot: targetRoot ?? null,
    });
  }
  throw new Error(
    'La instalación en disco (.agents/skills/) requiere la aplicación de escritorio Tauri v2.',
  );
}
