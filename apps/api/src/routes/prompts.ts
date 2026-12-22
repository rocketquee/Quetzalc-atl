import type { FastifyInstance } from 'fastify';
import {
  GeneratePromptRequestSchema,
  type PromptAttachment,
  type PromptTargetAi,
  type PromptTaskType,
} from '@quetzalcoatl/contracts';
import type { MultiAIRouter } from '@quetzalcoatl/ai-gateway';
import { type EnvelopeCipher } from '@quetzalcoatl/crypto';
import type { AppConfig } from '../config.js';
import { authenticateRequest, requireWorkspaceRole } from '../auth/rbac.js';
import type { DataStore } from '../store/types.js';

const TASK_TYPE_LABELS: Record<PromptTaskType, string> = {
  code: 'Implementación de Código',
  audit: 'Auditoría y Seguridad',
  research: 'Investigación / ADR',
  design_ui: 'Diseño / UI-UX',
  docs: 'Documentación Técnica',
  image_design: 'Imagen / Diseño Visual',
};

const TARGET_AI_INSTRUCTIONS: Record<PromptTargetAi, string> = {
  antigravity:
    'Trabaja por pasos claros, lee los archivos antes de editar, verifica con lint/typecheck/test/build y nunca hagas push directo a main.',
  claude:
    'Estructura tu respuesta con bloques claros (<contexto>, <plan>, <cambios>, <verificacion>) respetando las convenciones estrictas de TypeScript.',
  gpt:
    'Prioriza precisión técnica, cambios mínimos y atómicos, validación Zod en bordes y criterios explícitos de aceptación.',
  gemini:
    'Mantén alineación exacta con CONTEXT.md, justifica trade-offs de arquitectura y verifica compatibilidad entre paquetes del monorepo.',
  groq_openrouter:
    'Sé conciso y directo: entrega código o hallazgos estructurados listos para aplicar, evitando texto de relleno.',
};

function buildDeterministicContextualPrompt(params: {
  brief: string;
  taskType: PromptTaskType;
  targetAi: PromptTargetAi;
  contextVersionId: string;
  protectedPaths: string[];
  attachments: PromptAttachment[];
}): string {
  const attachedBlock =
    params.attachments.length > 0
      ? params.attachments
          .map((a) => `- [@${a.kind}] ${a.label} (\`${a.ref}\`)`)
          .join('\n')
      : '- Sin adjuntos adicionales (usar solo CONTEXT.md activo).';

  const protectedList = params.protectedPaths.slice(0, 10).map((p) => `\`${p}\``).join(', ');

  return [
    `# Solicitud para ${params.targetAi.toUpperCase()} — ${TASK_TYPE_LABELS[params.taskType]}`,
    `> Proyecto: **Quetzalcóatl** (App de escritorio Tauri v2 + React 19 + Fastify 5 + PostgreSQL 16/pgvector/pg-boss)`,
    `> Contexto maestro: \`CONTEXT.md\` (\`${params.contextVersionId}\`)`,
    '',
    '## Objetivo',
    params.brief.trim(),
    '',
    '## Elementos adjuntos',
    attachedBlock,
    '',
    '## Restricciones obligatorias de Quetzalcóatl',
    `- **Prohibido push directo a \`main\`**: todo cambio va en rama temporal (\`ai/<id>\` o \`feat/...\`) para revisión del Admin.`,
    `- **Rutas protegidas (alerta roja si se tocan):** ${protectedList}.`,
    '- **Cero fugas de secretos:** no exponer API keys, tokens, `.env` ni credenciales en código o logs.',
    '- **Sistema visual (si toca UI):** `#FFFFFF`, `#F8FAFC`, `#E2E8F0`, `#2563EB` y semáforos discretos (`#16A34A`, `#D97706`, `#DC2626`).',
    '',
    '## Instrucción específica para la IA destino',
    TARGET_AI_INSTRUCTIONS[params.targetAi],
    '',
    '## Entregable esperado',
    '1. Lista exacta de archivos creados/modificados y si alguno es ruta protegida.',
    '2. Resumen conciso de riesgos e impacto (Alto / Medio / Bajo).',
    '3. Comandos ejecutados y resultado real de `pnpm lint`, `pnpm typecheck`, `pnpm test` y `pnpm build`.',
  ].join('\n');
}

export async function registerPromptRoutes(
  app: FastifyInstance,
  deps: {
    store: DataStore;
    config: AppConfig;
    cipher: EnvelopeCipher;
    router: MultiAIRouter;
  },
) {
  const { store, config, cipher, router } = deps;

  app.get('/api/workspaces/:workspaceId/prompts', async (request, reply) => {
    const auth = await authenticateRequest(
      request,
      reply,
      store,
      config.jwtSecret,
    );
    if (!auth) return;
    const { workspaceId } = request.params as { workspaceId: string };
    const role = await requireWorkspaceRole(reply, store, workspaceId, auth.userId, [
      'owner',
      'admin',
      'member',
    ]);
    if (!role) return;

    const prompts = await store.listPromptHistory(workspaceId, auth.userId);
    return reply.send({ prompts });
  });

  app.post(
    '/api/workspaces/:workspaceId/prompts/generate',
    async (request, reply) => {
      const auth = await authenticateRequest(
        request,
        reply,
        store,
        config.jwtSecret,
      );
      if (!auth) return;
      const { workspaceId } = request.params as { workspaceId: string };
      const role = await requireWorkspaceRole(reply, store, workspaceId, auth.userId, [
        'owner',
        'admin',
        'member',
      ]);
      if (!role) return;

      const parsed = GeneratePromptRequestSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: 'Payload inválido', details: parsed.error.flatten() });
      }

      const activeContext = await store.getActiveContext(workspaceId);
      const basePrompt = buildDeterministicContextualPrompt({
        brief: parsed.data.brief,
        taskType: parsed.data.taskType,
        targetAi: parsed.data.targetAi,
        contextVersionId: activeContext.contextVersionId,
        protectedPaths: activeContext.protectedPaths,
        attachments: parsed.data.attachments,
      });

      let generatedPrompt = basePrompt;
      let engine: 'deterministic_template' | 'ai_gateway' =
        'deterministic_template';

      if (parsed.data.useAiEnhancement) {
        const storedKeys = await store.listProviderKeys(
          workspaceId,
          auth.userId,
          role,
        );
        const preferredProvider =
          parsed.data.targetAi === 'claude'
            ? 'anthropic'
            : parsed.data.targetAi === 'gemini'
              ? 'gemini'
              : parsed.data.targetAi === 'groq_openrouter'
                ? 'groq'
                : 'openai';
        const matchKey = storedKeys.find(
          (k) =>
            k.provider === preferredProvider &&
            k.storageMode === 'server_vault' &&
            k.status === 'active' &&
            k.envelope !== null,
        );
        if (matchKey?.envelope) {
          try {
            const apiKey = await cipher.decryptSecret(matchKey.envelope);
            const workspace = await store.getWorkspace(workspaceId);
            const modelId =
              router.getAdapter(preferredProvider).defaultModels[0]?.id ??
              'gpt-4o-mini';
            let refined = '';
            for await (const chunk of router.routeStream({
              request: {
                provider: preferredProvider,
                modelId,
                messages: [
                  {
                    role: 'user',
                    content: `Mejora y deja listo para copiar este prompt sin quitar ninguna restricción de seguridad ni el context_version_id:\n\n${basePrompt}`,
                  },
                ],
                contextVersionId: activeContext.contextVersionId,
              },
              allowedProviders: workspace?.allowedProviders ?? [preferredProvider],
              keys: { provider: preferredProvider, personalVaultKey: apiKey },
            })) {
              if (chunk.type === 'delta') refined += chunk.text;
            }
            if (refined.trim().length > 0) {
              generatedPrompt = refined.trim();
              engine = 'ai_gateway';
            }
          } catch {
            // Fall back safely to deterministic template when provider call fails
            engine = 'deterministic_template';
          }
        }
      }

      const entry = await store.savePromptHistory({
        workspaceId,
        userId: auth.userId,
        brief: parsed.data.brief,
        taskType: parsed.data.taskType,
        targetAi: parsed.data.targetAi,
        contextVersionId: activeContext.contextVersionId,
        attachments: parsed.data.attachments,
        generatedPrompt,
        engine,
      });

      return reply.code(201).send({ prompt: entry });
    },
  );
}
