import type { FastifyInstance, FastifyReply } from 'fastify';
import {
  ExtractDocumentRequestSchema,
  GenerateDocumentRequestSchema,
} from '@quetzalcoatl/contracts';
import { authenticateRequest, requireWorkspaceRole } from '../auth/rbac.js';
import type { AppConfig } from '../config.js';
import {
  DocumentExtractError,
  extractDocumentFromBase64,
} from '../modules/documents/extractor.js';
import { generateOfficeDocument } from '../modules/documents/generator.js';
import type { DataStore } from '../store/types.js';

export async function registerDocumentRoutes(
  app: FastifyInstance,
  deps: { store: DataStore; config: AppConfig },
) {
  const { store, config } = deps;

  async function authorizeOptionalWorkspace(
    workspaceIdRaw: string | undefined,
    userId: string,
    reply: FastifyReply,
  ): Promise<boolean> {
    const cleaned = workspaceIdRaw?.trim();
    if (!cleaned) return true;
    const role = await requireWorkspaceRole(reply, store, cleaned, userId, [
      'owner',
      'admin',
      'member',
    ]);
    return Boolean(role);
  }

  app.post(
    '/api/documents/extract',
    { bodyLimit: 16 * 1024 * 1024 },
    async (request, reply) => {
      const auth = await authenticateRequest(
        request,
        reply,
        store,
        config.jwtSecret,
      );
      if (!auth) return;

      const parsed = ExtractDocumentRequestSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: 'Payload de extracción inválido.',
          details: parsed.error.flatten(),
        });
      }

      const allowed = await authorizeOptionalWorkspace(
        parsed.data.workspaceId,
        auth.userId,
        reply,
      );
      if (!allowed) return;

      try {
        const result = await extractDocumentFromBase64(parsed.data);
        return reply.send(result);
      } catch (err) {
        if (err instanceof DocumentExtractError) {
          return reply.code(err.statusCode).send({ error: err.message });
        }
        return reply.code(500).send({
          error:
            err instanceof Error
              ? err.message
              : 'No se pudo procesar el documento.',
        });
      }
    },
  );

  app.post('/api/documents/generate', async (request, reply) => {
    const auth = await authenticateRequest(
      request,
      reply,
      store,
      config.jwtSecret,
    );
    if (!auth) return;

    const parsed = GenerateDocumentRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'Payload de generación de documento inválido.',
        details: parsed.error.flatten(),
      });
    }

    const allowed = await authorizeOptionalWorkspace(
      parsed.data.workspaceId,
      auth.userId,
      reply,
    );
    if (!allowed) return;

    try {
      const generated = await generateOfficeDocument(parsed.data);
      reply.header('Content-Type', generated.mimeType);
      reply.header(
        'Content-Disposition',
        `attachment; filename="${generated.fileName}"`,
      );
      reply.header('X-Document-Format', generated.format);
      reply.header('Access-Control-Expose-Headers', 'Content-Disposition, X-Document-Format');
      return reply.send(generated.buffer);
    } catch (err) {
      return reply.code(500).send({
        error:
          err instanceof Error
            ? err.message
            : 'No se pudo generar el documento solicitado.',
      });
    }
  });
}
