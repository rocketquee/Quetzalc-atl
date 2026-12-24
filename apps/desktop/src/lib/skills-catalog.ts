import type { InstalledSkillInfo } from './desktop-runtime.ts';

export type SkillCategory =
  | 'Diseño UI'
  | 'Código & QA'
  | 'Seguridad'
  | 'Docs'
  | 'Datos'
  | 'Automatización';

export type SkillCapability =
  | 'Solo lectura'
  | 'Terminal'
  | 'Archivos'
  | 'Red'
  | 'Prompt';

export interface CuratedSkillSpec {
  id: string;
  name: string;
  category: SkillCategory;
  capabilities: SkillCapability[];
  summary: string;
  parametersHint: string;
  defaultPromptPlaceholder: string;
  suggestedCommand: string;
  instructions: string;
}

export interface UnifiedSkillRecord {
  id: string;
  name: string;
  category: SkillCategory;
  capabilities: SkillCapability[];
  summary: string;
  parametersHint: string;
  defaultPromptPlaceholder: string;
  suggestedCommand: string;
  instructions: string;
  sourcePath: string;
  scope: 'workspace' | 'global' | 'catalog';
  installedOnDisk: boolean;
  enabled: boolean;
}

const SKILLS_STATE_SLOT = 'qtz_skills_v2';

export const SKILL_CATEGORIES: SkillCategory[] = [
  'Diseño UI',
  'Código & QA',
  'Seguridad',
  'Docs',
  'Datos',
  'Automatización',
];

export const CURATED_SKILLS_CATALOG: CuratedSkillSpec[] = [
  {
    id: 'ui-ux-pro-max',
    name: 'ui-ux-pro-max',
    category: 'Diseño UI',
    capabilities: ['Solo lectura', 'Prompt', 'Archivos'],
    summary:
      'Audita arquitectura de información, contraste WCAG AA, escala tipográfica, densidad y micro-interacciones.',
    parametersHint: 'Vista, componente o archivo TSX/CSS a evaluar',
    defaultPromptPlaceholder:
      'Revisa jerarquía visual, contraste y estados de foco en OverviewModule.tsx',
    suggestedCommand: 'Get-ChildItem "apps/desktop/src/modules"',
    instructions: `# ui-ux-pro-max\n\nRevisa interfaces de escritorio, web y móvil con foco en:\n- Arquitectura de información clara y escanable\n- Contraste WCAG AA (>=4.5:1) y foco visible por teclado\n- Ritmo espacial en múltiplos de 4px y tipografía tabular para cifras\n- Consistencia entre tokens semánticos y componentes`,
  },
  {
    id: 'frontend-design',
    name: 'frontend-design',
    category: 'Diseño UI',
    capabilities: ['Prompt', 'Archivos'],
    summary:
      'Diseña pantallas de producción con dirección estética definida, atmósfera cuidada y código modular.',
    parametersHint: 'Objetivo de la pantalla y tono visual deseado',
    defaultPromptPlaceholder:
      'Diseña un panel lateral para inspeccionar PRs con estética Jade/Obsidiana',
    suggestedCommand: 'Get-ChildItem "apps/desktop/src/components"',
    instructions: `# frontend-design\n\nConstruye interfaces memorables y funcionales:\n- Define propósito, tono y ancla visual antes de editar\n- Usa variables CSS semánticas y composición asimétrica cuando aporte claridad\n- Respeta accesibilidad, rendimiento y estados vacío/cargando/error`,
  },
  {
    id: 'logo-generator',
    name: 'logo-generator',
    category: 'Diseño UI',
    capabilities: ['Prompt', 'Archivos'],
    summary:
      'Crea isotipos SVG geométricos nítidos y badges vectoriales con espacio negativo equilibrado.',
    parametersHint: 'Nombre, concepto central y tamaños objetivo (20px / 64px)',
    defaultPromptPlaceholder:
      'Propón 3 variantes SVG minimalistas inspiradas en viento y geometría',
    suggestedCommand: 'Get-ChildItem "apps/desktop/src/components/brand"',
    instructions: `# logo-generator\n\nGenera logotipos vectoriales limpios:\n- viewBox cuadrado (0 0 100 100) con mínimo 40% de espacio negativo\n- Trazos precisos legibles desde 16px hasta 512px\n- Variantes monocromáticas y con pigmento de marca`,
  },
  {
    id: 'unslop',
    name: 'unslop',
    category: 'Diseño UI',
    capabilities: ['Solo lectura', 'Prompt', 'Archivos'],
    summary:
      'Elimina clichés genéricos de IA: copy inflado, emojis decorativos, brillos excesivos y desorden espacial.',
    parametersHint: 'Pantalla o módulo a pulir en modo editorial',
    defaultPromptPlaceholder:
      'Pule el copy y espaciado de SettingsModule.tsx para hacerlo directo y sobrio',
    suggestedCommand: 'git diff --stat',
    instructions: `# unslop\n\nPulido por capas:\n1. Espaciado y alineación en rejilla de 4px\n2. Color contenido con acentos con propósito\n3. Copy breve, sin signos de exclamación ni hype\n4. Iconos vectoriales uniformes y estados claros`,
  },
  {
    id: 'code-auditor',
    name: 'code-auditor',
    category: 'Seguridad',
    capabilities: ['Solo lectura', 'Prompt', 'Archivos'],
    summary:
      'Revisa diffs, rutas protegidas, exposición de secretos y reglas RBAC antes de abrir o aprobar un PR.',
    parametersHint: 'Rama, archivo o área sensible a auditar',
    defaultPromptPlaceholder:
      'Audita los cambios recientes buscando fugas de llaves o faltas de validación Zod',
    suggestedCommand: 'git status -s',
    instructions: `# code-auditor\n\nChecklist de auditoría:\n- Nunca exponer secretos ni tokens en frontend, logs o git\n- Verificar rutas protegidas (.env*, crypto, auth, migraciones, workflows)\n- Confirmar autorización por rol (owner/admin/member) en endpoints críticos`,
  },
  {
    id: 'api-tester',
    name: 'api-tester',
    category: 'Código & QA',
    capabilities: ['Red', 'Terminal', 'Prompt'],
    summary:
      'Verifica contratos HTTP, latencia, cabeceras CORS y respuestas de error del Control Plane en Render.',
    parametersHint: 'Endpoint o flujo a probar (ej. /health, /api/auth)',
    defaultPromptPlaceholder:
      'Genera pruebas de humo para validar /health, CORS de Tauri y manejo de 401',
    suggestedCommand:
      'Invoke-RestMethod -Uri "https://quetzalc-atl.onrender.com/health"',
    instructions: `# api-tester\n\nEjecuta verificaciones de API:\n- Comprobar disponibilidad, latencia y storeMode en /health\n- Validar códigos HTTP 400/401/403/409 en casos negativos\n- Confirmar cabeceras Access-Control-Allow-Origin para http://tauri.localhost`,
  },
  {
    id: 'sql-optimizer',
    name: 'sql-optimizer',
    category: 'Datos',
    capabilities: ['Solo lectura', 'Prompt'],
    summary:
      'Revisa consultas SQL, índices en PostgreSQL y búsquedas vectoriales pgvector para reducir latencia.',
    parametersHint: 'Consulta SQL, tabla o migración a analizar',
    defaultPromptPlaceholder:
      'Analiza el índice y filtro por workspace_id en context_chunks',
    suggestedCommand: 'Get-ChildItem "packages/db/drizzle"',
    instructions: `# sql-optimizer\n\nOptimización segura para PostgreSQL + pgvector:\n- Asegurar aislamiento por workspace_id en toda consulta\n- Revisar planes EXPLAIN, índices compuestos y límites de paginación\n- Proponer migraciones aditivas y reversibles`,
  },
  {
    id: 'release-notes',
    name: 'release-notes',
    category: 'Docs',
    capabilities: ['Terminal', 'Prompt'],
    summary:
      'Redacta notas de versión claras a partir de commits y PRs recientes sin lenguaje promocional.',
    parametersHint: 'Rango de commits o versión objetivo (ej. v0.2.0)',
    defaultPromptPlaceholder:
      'Resume los cambios de los últimos 10 commits para notas de release v0.2.0',
    suggestedCommand: 'git log -n 10 --oneline',
    instructions: `# release-notes\n\nEstructura sugerida:\n- Novedades funcionales\n- Correcciones y estabilidad\n- Requisitos de despliegue o migraciones\n- Cambios de seguridad`,
  },
  {
    id: 'git-workflow',
    name: 'git-workflow',
    category: 'Automatización',
    capabilities: ['Terminal', 'Solo lectura'],
    summary:
      'Inspecciona ramas, estado del árbol, commits pendientes y prepara cambios seguros para Pull Request.',
    parametersHint: 'Operación de verificación o rama destino',
    defaultPromptPlaceholder:
      'Verifica que no haya archivos sensibles antes de preparar el PR a main',
    suggestedCommand: 'git branch -vv; git status -s',
    instructions: `# git-workflow\n\nConvenciones del repositorio:\n- Nunca hacer push directo a main\n- Crear ramas descriptivas (feat/, fix/, chore/)\n- Confirmar que .env y .pem estén ignorados antes de commit`,
  },
  {
    id: 'env-doctor',
    name: 'env-doctor',
    category: 'Seguridad',
    capabilities: ['Solo lectura', 'Terminal'],
    summary:
      'Diagnostica versiones locales de Node, pnpm y Rust, e identifica variables requeridas sin imprimir secretos.',
    parametersHint: 'Componente a diagnosticar (desktop, api, ci)',
    defaultPromptPlaceholder:
      'Diagnostica el entorno local para compilar frontend y verificar requisitos Tauri',
    suggestedCommand: 'node -v; pnpm --version; git --version',
    instructions: `# env-doctor\n\nDiagnóstico seguro:\n- Nunca imprimir valores de archivos .env ni tokens\n- Comprobar versiones mínimas (Node >=22, pnpm >=9)\n- Reportar claramente dependencias faltantes para build nativo`,
  },
];

export function loadEnabledSkillsMap(workspaceId: string): Record<string, boolean> {
  try {
    const raw = window.localStorage.getItem(`${SKILLS_STATE_SLOT}.${workspaceId}`);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, boolean>;
  } catch {
    return {};
  }
}

export function saveEnabledSkillsMap(
  workspaceId: string,
  map: Record<string, boolean>,
): void {
  try {
    window.localStorage.setItem(
      `${SKILLS_STATE_SLOT}.${workspaceId}`,
      JSON.stringify(map),
    );
  } catch {
    // ignore storage errors
  }
}

export function mergeInstalledWithCatalog(
  installed: InstalledSkillInfo[],
  enabledMap: Record<string, boolean>,
): UnifiedSkillRecord[] {
  const catalogById = new Map(CURATED_SKILLS_CATALOG.map((c) => [c.id, c]));
  const seen = new Set<string>();
  const unified: UnifiedSkillRecord[] = [];

  for (const item of installed) {
    const curated = catalogById.get(item.id);
    seen.add(item.id);
    const onDisk = item.scope === 'workspace' || item.scope === 'global';
    const capabilities: SkillCapability[] = curated
      ? curated.capabilities
      : item.hasScripts
        ? ['Terminal', 'Archivos', 'Prompt']
        : ['Solo lectura', 'Prompt'];

    unified.push({
      id: item.id,
      name: item.name,
      category: curated?.category ?? 'Automatización',
      capabilities,
      summary: curated?.summary ?? item.description,
      parametersHint:
        curated?.parametersHint ?? 'Objetivo, archivo o parámetro para esta skill',
      defaultPromptPlaceholder:
        curated?.defaultPromptPlaceholder ??
        `Aplica ${item.name} sobre el objetivo indicado`,
      suggestedCommand:
        curated?.suggestedCommand ?? `Get-ChildItem "${item.sourcePath}"`,
      instructions:
        curated?.instructions ??
        `# ${item.name}\n\n${item.description}\n\nUbicación: \`${item.sourcePath}\``,
      sourcePath: item.sourcePath,
      scope:
        item.scope === 'workspace' || item.scope === 'global'
          ? item.scope
          : 'catalog',
      installedOnDisk: onDisk,
      enabled: enabledMap[item.id] ?? true,
    });
  }

  for (const spec of CURATED_SKILLS_CATALOG) {
    if (seen.has(spec.id)) continue;
    unified.push({
      id: spec.id,
      name: spec.name,
      category: spec.category,
      capabilities: spec.capabilities,
      summary: spec.summary,
      parametersHint: spec.parametersHint,
      defaultPromptPlaceholder: spec.defaultPromptPlaceholder,
      suggestedCommand: spec.suggestedCommand,
      instructions: spec.instructions,
      sourcePath: `.agents/skills/${spec.id}`,
      scope: 'catalog',
      installedOnDisk: false,
      enabled: enabledMap[spec.id] ?? true,
    });
  }

  return unified;
}
