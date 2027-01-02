import { useCallback, useState } from 'react';
import type { ExperienceMode } from './settings-store.ts';

export interface SlashCommandDef {
  id: string;
  command: string;
  label: string;
  description: string;
  accent: 'jade' | 'cyan' | 'gold' | 'danger';
  sampleArg: string;
}

export const BUILTIN_SLASH_COMMANDS: SlashCommandDef[] = [
  {
    id: 'explicar',
    command: '/explicar',
    label: 'Explicar paso a paso',
    description: 'Desglosa un concepto o bloque de código adaptado a tu modo activo.',
    accent: 'jade',
    sampleArg: '<pega código o tema>',
  },
  {
    id: 'corregir',
    command: '/corregir',
    label: 'Corregir errores',
    description: 'Detecta bugs, tipos rotos o edge cases y propone una solución limpia.',
    accent: 'danger',
    sampleArg: '<pega error o código>',
  },
  {
    id: 'optimizar',
    command: '/optimizar',
    label: 'Optimizar y refactorizar',
    description: 'Mejora rendimiento, legibilidad, modularidad y arquitectura.',
    accent: 'cyan',
    sampleArg: '<pega código a mejorar>',
  },
  {
    id: 'auditar',
    command: '/auditar',
    label: 'Auditar seguridad',
    description: 'Revisa vulnerabilidades, fugas de secretos y buenas prácticas.',
    accent: 'gold',
    sampleArg: '<pega código o diseño>',
  },
  {
    id: 'resumir',
    command: '/resumir',
    label: 'Resumir en puntos clave',
    description: 'Sintetiza documentos, diffs o conversaciones largas en acciones concretas.',
    accent: 'jade',
    sampleArg: '<pega texto a sintetizar>',
  },
];

export function buildAdaptiveSlashPrompt(
  commandId: string,
  mode: ExperienceMode,
  userText: string,
): string {
  const target = userText.trim();
  const levelInstruction =
    mode === 'beginner'
      ? 'Usa un lenguaje claro, analogías sencillas y ejemplos cortos sin jerga innecesaria.'
      : mode === 'expert'
        ? 'Sé riguroso y técnico: incluye trade-offs, complejidad, edge cases y recomendaciones de arquitectura.'
        : 'Usa un tono profesional, directo y estructurado con pasos accionables.';

  switch (commandId) {
    case 'explicar':
      return `Explica paso a paso lo siguiente. ${levelInstruction}\n\n${target || '[Inserta aquí el código o concepto a explicar]'}`;
    case 'corregir':
      return `Detecta los errores en el siguiente código o problema, explica la causa raíz y propón una corrección limpia (si aplica, incluye un bloque \`\`\`diff). ${levelInstruction}\n\n${target || '[Inserta aquí el error o código]'}`;
    case 'optimizar':
      return `Optimiza rendimiento, legibilidad y arquitectura de lo siguiente manteniendo compatibilidad. Propón cambios puntuales en formato \`\`\`diff cuando corresponda. ${levelInstruction}\n\n${target || '[Inserta aquí el código a optimizar]'}`;
    case 'auditar':
      return `Realiza una auditoría de seguridad y buenas prácticas (inyecciones, auth, validación, secretos, race conditions, rendimiento). Clasifica hallazgos por severidad (Crítica / Alta / Media / Baja). ${levelInstruction}\n\n${target || '[Inserta aquí el código o flujo a auditar]'}`;
    case 'resumir':
      return `Resume lo siguiente en puntos clave accionables, decisiones tomadas y pendientes. ${levelInstruction}\n\n${target || '[Inserta aquí el texto o conversación a resumir]'}`;
    default:
      return target;
  }
}

export interface CustomPromptItem {
  id: string;
  title: string;
  shortcut?: string;
  category: string;
  content: string;
  updatedAt: string;
}

const STORAGE_KEY = 'qtz_custom_prompts_v1';

const DEFAULT_CUSTOM_PROMPTS: CustomPromptItem[] = [
  {
    id: 'prompt-arch-review',
    title: 'Revisión rápida de PR / ChangeSet',
    shortcut: 'pr-review',
    category: 'Auditoría',
    content:
      'Revisa este ChangeSet enfocándote en seguridad, rutas protegidas, regresiones funcionales y cobertura de pruebas. Devuelve un veredicto claro: Aprobar / Pedir ajustes / Bloquear.',
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'prompt-adr-draft',
    title: 'Redactar decisión técnica (ADR)',
    shortcut: 'adr',
    category: 'Arquitectura',
    content:
      'Redacta un ADR conciso con las secciones: Contexto, Decisión, Alternativas evaluadas, Consecuencias (positivas y negativas) y Nivel de impacto (Alto / Medio / Bajo).',
    updatedAt: new Date().toISOString(),
  },
];

function loadPrompts(): CustomPromptItem[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_CUSTOM_PROMPTS;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return DEFAULT_CUSTOM_PROMPTS;
    return parsed as CustomPromptItem[];
  } catch {
    return DEFAULT_CUSTOM_PROMPTS;
  }
}

function savePrompts(items: CustomPromptItem[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {
    // ignore quota errors
  }
}

export function usePromptLibrary() {
  const [prompts, setPrompts] = useState<CustomPromptItem[]>(() => loadPrompts());

  const addPrompt = useCallback(
    (input: Omit<CustomPromptItem, 'id' | 'updatedAt'>) => {
      const nextItem: CustomPromptItem = {
        ...input,
        id: `prompt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        updatedAt: new Date().toISOString(),
      };
      setPrompts((prev) => {
        const next = [nextItem, ...prev];
        savePrompts(next);
        return next;
      });
      return nextItem;
    },
    [],
  );

  const updatePrompt = useCallback(
    (id: string, patch: Partial<Omit<CustomPromptItem, 'id'>>) => {
      setPrompts((prev) => {
        const next = prev.map((item) =>
          item.id === id
            ? { ...item, ...patch, updatedAt: new Date().toISOString() }
            : item,
        );
        savePrompts(next);
        return next;
      });
    },
    [],
  );

  const deletePrompt = useCallback((id: string) => {
    setPrompts((prev) => {
      const next = prev.filter((item) => item.id !== id);
      savePrompts(next);
      return next;
    });
  }, []);

  return {
    prompts,
    addPrompt,
    updatePrompt,
    deletePrompt,
  };
}
