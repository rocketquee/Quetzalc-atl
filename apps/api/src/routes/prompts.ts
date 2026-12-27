import type { FastifyInstance } from 'fastify';
import {
  GeneratePromptRequestSchema,
  isCustomProviderId,
  type AIProvider,
  type PromptAttachment,
  type PromptTargetAi,
  type PromptTaskType,
} from '@quetzalcoatl/contracts';
import {
  createAdapterFromDefinition,
  resolveEffectiveApiKey,
  type AIProviderAdapter,
  type MultiAIRouter,
} from '@quetzalcoatl/ai-gateway';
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

      let activeContext = {
        contextVersionId: 'none',
        protectedPaths: [] as string[],
      };
      try {
        activeContext = await store.getActiveContext(workspaceId);
      } catch (err) {
        console.warn(
          '[prompts] Fallo cargando CONTEXT.md; usando plantilla base:',
          err instanceof Error ? err.message : 'unknown error',
        );
      }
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
        const localHeader = request.headers['x-local-provider-key'];
        const localPassThroughKey =
          typeof localHeader === 'string' && localHeader.trim().length > 0
            ? localHeader.trim()
            : undefined;

        const defaultPreferred: AIProvider =
          parsed.data.targetAi === 'claude'
            ? 'anthropic'
            : parsed.data.targetAi === 'gemini'
              ? 'gemini'
              : parsed.data.targetAi === 'groq_openrouter'
                ? 'openrouter'
                : 'openai';

        let targetProvider: AIProvider =
          parsed.data.provider ?? defaultPreferred;
        let personalVaultKey: string | undefined;
        let workspaceVaultKey: string | undefined;
        let customAdapter: AIProviderAdapter | undefined;

        const loadVaultKeys = async (prov: AIProvider) => {
          const pRec = storedKeys.find(
            (k) =>
              k.provider === prov &&
              k.scope === 'personal' &&
              k.storageMode === 'server_vault' &&
              k.status === 'active' &&
              k.envelope !== null,
          );
          const wRec = storedKeys.find(
            (k) =>
              k.provider === prov &&
              k.scope === 'workspace' &&
              k.storageMode === 'server_vault' &&
              k.status === 'active' &&
              k.envelope !== null,
          );
          return {
            personal: pRec?.envelope
              ? await cipher.decryptSecret(pRec.envelope)
              : undefined,
            workspace: wRec?.envelope
              ? await cipher.decryptSecret(wRec.envelope)
              : undefined,
          };
        };

        if (isCustomProviderId(targetProvider)) {
          const custom = await store.getCustomProvider(workspaceId, targetProvider);
          if (custom) {
            const loaded = await loadVaultKeys(targetProvider);
            personalVaultKey =
              loaded.personal ??
              (custom.scope === 'personal' && custom.envelope
                ? await cipher.decryptSecret(custom.envelope)
                : undefined);
            workspaceVaultKey =
              loaded.workspace ??
              (custom.scope === 'workspace' && custom.envelope
                ? await cipher.decryptSecret(custom.envelope)
                : undefined);
            customAdapter = createAdapterFromDefinition({
              id: custom.providerId,
              displayName: custom.name,
              protocol: custom.protocol,
              baseUrl: custom.baseUrl,
              requiresApiKey: custom.requiresApiKey,
              capabilities: custom.capabilities,
              priority: custom.priority,
              extraHeaders: custom.extraHeaders,
              defaultModels: [
                {
                  id: custom.defaultModel,
                  label: custom.defaultModel,
                  provider: custom.providerId,
                  brand: custom.name,
                  modality: 'chat',
                  supportsPromptCaching: false,
                },
              ],
            });
          }
        } else {
          const loaded = await loadVaultKeys(targetProvider);
          personalVaultKey = loaded.personal;
          workspaceVaultKey = loaded.workspace;

          // If user didn't force a provider and preferred one has no key, try any active server key
          if (
            !parsed.data.provider &&
            !localPassThroughKey &&
            !personalVaultKey &&
            !workspaceVaultKey
          ) {
            const anyActive = storedKeys.find(
              (k) =>
                k.storageMode === 'server_vault' &&
                k.status === 'active' &&
                k.envelope !== null &&
                router.hasAdapter(k.provider),
            );
            if (anyActive) {
              targetProvider = anyActive.provider;
              const fallbackLoaded = await loadVaultKeys(targetProvider);
              personalVaultKey = fallbackLoaded.personal;
              workspaceVaultKey = fallbackLoaded.workspace;
            }
          }
        }

        const effective = resolveEffectiveApiKey({
          provider: targetProvider,
          localPassThroughKey,
          personalVaultKey,
          workspaceVaultKey,
        });

        const canRun =
          Boolean(effective) ||
          (customAdapter ? !customAdapter.requiresApiKey : false);

        if (canRun) {
          try {
            const workspace = await store.getWorkspace(workspaceId);
            const modelId =
              parsed.data.modelId?.trim() ||
              customAdapter?.defaultModels[0]?.id ||
              router.getAdapter(targetProvider).defaultModels[0]?.id ||
              'gpt-4o-mini';
            let refined = '';
            for await (const chunk of router.routeStream({
              request: {
                provider: targetProvider,
                modelId,
                messages: [
                  {
                    role: 'user',
                    content: `Mejora y deja listo para copiar este prompt sin quitar ninguna restricción de seguridad ni el context_version_id:\n\n${basePrompt}`,
                  },
                ],
                contextVersionId: activeContext.contextVersionId,
              },
              allowedProviders: workspace?.allowedProviders ?? [targetProvider],
              keys: {
                provider: targetProvider,
                localPassThroughKey,
                personalVaultKey,
                workspaceVaultKey,
              },
              customAdapter,
            })) {
              if (chunk.type === 'delta') refined += chunk.text;
            }
            if (refined.trim().length > 0) {
              generatedPrompt = refined.trim();
              engine = 'ai_gateway';
            }
          } catch (err) {
            console.warn(
              `[prompts] AI enhancement falló (${targetProvider}); usando plantilla determinista:`,
              err instanceof Error ? err.message : 'unknown error',
            );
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
