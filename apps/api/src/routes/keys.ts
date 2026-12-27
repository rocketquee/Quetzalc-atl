import type { FastifyInstance } from 'fastify';
import {
  CreateProviderKeyRequestSchema,
  type MaskedProviderKey,
} from '@quetzalcoatl/contracts';
import type { MultiAIRouter } from '@quetzalcoatl/ai-gateway';
import { maskApiKey, type EnvelopeCipher } from '@quetzalcoatl/crypto';
import type { AppConfig } from '../config.js';
import { authenticateRequest, requireWorkspaceRole } from '../auth/rbac.js';
import type { DataStore, StoredProviderKey } from '../store/types.js';

function maskKeyRecord(record: StoredProviderKey): MaskedProviderKey {
  const { envelope: _neverExpose, ...publicFields } = record;
  return publicFields;
}

export async function registerKeyRoutes(
  app: FastifyInstance,
  deps: {
    store: DataStore;
    config: AppConfig;
    cipher: EnvelopeCipher;
    router: MultiAIRouter;
  },
) {
  const { store, config, cipher, router } = deps;

  app.get('/api/workspaces/:workspaceId/keys', async (request, reply) => {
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

    const records = await store.listProviderKeys(workspaceId, auth.userId, role);
    return reply.send({ keys: records.map(maskKeyRecord) });
  });

  app.post('/api/workspaces/:workspaceId/keys', async (request, reply) => {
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

    const parsed = CreateProviderKeyRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      let friendlyError = 'Payload inválido.';
      if (firstIssue) {
        const field = firstIssue.path[0];
        if (field === 'apiKey' && firstIssue.code === 'too_small') {
          friendlyError = 'La API key debe tener al menos 8 caracteres.';
        } else if (field === 'apiKey' && firstIssue.code === 'too_big') {
          friendlyError = 'La API key excede el máximo de 512 caracteres.';
        } else if (field === 'provider') {
          friendlyError = 'Proveedor de IA no reconocido.';
        } else if (field === 'label') {
          friendlyError = 'La etiqueta es obligatoria (1 a 80 caracteres).';
        } else if (firstIssue.message) {
          friendlyError = firstIssue.message;
        }
      }
      return reply
        .code(400)
        .send({ error: friendlyError, details: parsed.error.flatten() });
    }

    if (
      parsed.data.scope === 'workspace' &&
      role !== 'owner' &&
      role !== 'admin'
    ) {
      return reply.code(403).send({
        error: 'Solo owner o admin pueden gestionar API keys del workspace',
      });
    }

    const isLocal = parsed.data.storageMode === 'local_keychain';
    const envelope =
      isLocal || !parsed.data.apiKey
        ? null
        : await cipher.encryptSecret(parsed.data.apiKey);

    const maskedPreview = isLocal
      ? `Keychain...${parsed.data.last4Hint ?? 'LOCL'}`
      : maskApiKey(parsed.data.apiKey ?? '');

    const record = await store.createProviderKey({
      workspaceId,
      ownerUserId: parsed.data.scope === 'personal' ? auth.userId : null,
      provider: parsed.data.provider,
      scope: parsed.data.scope,
      storageMode: parsed.data.storageMode,
      label: parsed.data.label,
      maskedPreview,
      envelope,
      monthlyBudgetUsd: parsed.data.monthlyBudgetUsd,
    });

    return reply.code(201).send({ key: maskKeyRecord(record) });
  });

  app.post(
    '/api/workspaces/:workspaceId/keys/:keyId/validate',
    async (request, reply) => {
      const auth = await authenticateRequest(
        request,
        reply,
        store,
        config.jwtSecret,
      );
      if (!auth) return;
      const { workspaceId, keyId } = request.params as {
        workspaceId: string;
        keyId: string;
      };
      const role = await requireWorkspaceRole(reply, store, workspaceId, auth.userId, [
        'owner',
        'admin',
        'member',
      ]);
      if (!role) return;

      const record = await store.getProviderKeyById(keyId);
      if (!record || record.workspaceId !== workspaceId) {
        return reply.code(404).send({ error: 'Llave no encontrada' });
      }
      if (
        record.scope === 'personal' &&
        record.ownerUserId !== auth.userId
      ) {
        return reply.code(403).send({ error: 'Acceso denegado a esta llave' });
      }

      if (record.storageMode === 'local_keychain') {
        const localHeader = request.headers['x-local-provider-key'];
        if (typeof localHeader !== 'string' || localHeader.length < 8) {
          return reply.code(400).send({
            error:
              'Para validar una llave local_keychain envía el header efímero x-local-provider-key',
          });
        }
        const validation = await router
          .getAdapter(record.provider)
          .validateKey(localHeader);
        await store.updateProviderKeyValidation(
          record.id,
          validation.valid ? 'active' : 'invalid',
        );
        return reply.send({ validation });
      }

      if (!record.envelope) {
        return reply.code(500).send({ error: 'Sobre cifrado no disponible' });
      }
      const plaintext = await cipher.decryptSecret(record.envelope);
      const validation = await router
        .getAdapter(record.provider)
        .validateKey(plaintext);
      await store.updateProviderKeyValidation(
        record.id,
        validation.valid ? 'active' : 'invalid',
      );
      return reply.send({ validation });
    },
  );

  app.delete(
    '/api/workspaces/:workspaceId/keys/:keyId',
    async (request, reply) => {
      const auth = await authenticateRequest(
        request,
        reply,
        store,
        config.jwtSecret,
      );
      if (!auth) return;
      const { workspaceId, keyId } = request.params as {
        workspaceId: string;
        keyId: string;
      };
      const role = await requireWorkspaceRole(reply, store, workspaceId, auth.userId, [
        'owner',
        'admin',
        'member',
      ]);
      if (!role) return;

      const record = await store.getProviderKeyById(keyId);
      if (!record || record.workspaceId !== workspaceId) {
        return reply.code(404).send({ error: 'Llave no encontrada' });
      }
      if (record.scope === 'workspace' && role !== 'owner' && role !== 'admin') {
        return reply.code(403).send({
          error: 'Solo owner o admin pueden eliminar llaves del workspace',
        });
      }
      if (
        record.scope === 'personal' &&
        record.ownerUserId !== auth.userId
      ) {
        return reply.code(403).send({ error: 'No puedes eliminar esta llave' });
      }

      await store.deleteProviderKey(record.id);
      return reply.send({ ok: true });
    },
  );
}
