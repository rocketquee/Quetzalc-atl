import {
  SemanticAuditOutputSchema,
  type AIProvider,
  type AuditReportRecord,
  type AuditSemaphore,
  type ChangeSetRecord,
  type ChangeSetStatus,
  type CheckRunSummary,
  type DeterministicAuditSummary,
  type SemanticAuditOutput,
} from '@quetzalcoatl/contracts';
import type { MultiAIRouter } from '@quetzalcoatl/ai-gateway';
import {
  runPreflightSecurityCheck,
  type EnvelopeCipher,
} from '@quetzalcoatl/crypto';
import type { GitHubGateway } from '../github/client.js';
import type { DataStore } from '../../store/types.js';

const SEMAPHORE_RANK: Record<AuditSemaphore, number> = {
  green: 0,
  amber: 1,
  red: 2,
};

/**
 * Inviolable rule: combines deterministic and semantic semaphores by always
 * taking the higher risk level. The AI auditor can escalate risk, never lower it.
 */
export function combineAuditSemaphores(
  deterministic: AuditSemaphore,
  semantic: AuditSemaphore,
): AuditSemaphore {
  return SEMAPHORE_RANK[semantic] > SEMAPHORE_RANK[deterministic]
    ? semantic
    : deterministic;
}

export interface RunChangeSetAuditInput {
  store: DataStore;
  github: GitHubGateway;
  router: MultiAIRouter;
  cipher: EnvelopeCipher;
  changesetId: string;
  overrideCheckRuns?: CheckRunSummary[];
  overrideSemanticAuditor?: (ctx: {
    changeset: ChangeSetRecord;
    deterministicSummary: DeterministicAuditSummary;
    contextVersionId: string;
  }) => Promise<SemanticAuditOutput>;
}

export interface RunChangeSetAuditResult {
  changeset: ChangeSetRecord;
  report: AuditReportRecord;
}

function buildFallbackSemanticSummary(
  deterministic: DeterministicAuditSummary,
): SemanticAuditOutput {
  const findings: SemanticAuditOutput['findings'] = [];

  for (const path of deterministic.protectedPathsHit) {
    findings.push({
      severity: 'critical',
      file: path,
      title: 'Ruta protegida modificada',
      recommendation:
        'Verificar supply chain, permisos y requerir aprobación explícita de owner/admin.',
    });
  }
  for (const secret of deterministic.secretFindings) {
    findings.push({
      severity: 'critical',
      file: null,
      title: `Posible secreto detectado (${secret.label})`,
      recommendation:
        'Revocar inmediatamente la credencial expuesta y eliminarla del diff.',
    });
  }
  for (const check of deterministic.failedChecks) {
    findings.push({
      severity: 'critical',
      file: null,
      title: `Check determinista fallido: ${check}`,
      recommendation: 'Corregir el fallo en la rama ai/<id> antes de aprobar.',
    });
  }
  if (deterministic.exceedsDiffLimit) {
    findings.push({
      severity: 'warning',
      file: null,
      title: 'Tamaño de diff excede el límite de auditoría',
      recommendation:
        'Dividir la propuesta en ChangeSets más pequeños para revisión segura.',
    });
  }

  const riskScore =
    deterministic.secretFindings.length > 0 ||
    deterministic.failedChecks.length > 0
      ? 92
      : deterministic.protectedPathsHit.length > 0
        ? 72
        : deterministic.exceedsDiffLimit
          ? 55
          : deterministic.pendingChecks.length > 0
            ? 35
            : 12;

  return {
    recommendedSemaphore: deterministic.semaphore,
    riskScore,
    summary:
      findings.length === 0
        ? 'Checks deterministas en verde y sin rutas protegidas ni secretos detectados.'
        : `Auditoría determinista detectó ${findings.length} hallazgo(s); revisar antes de fusionar a main.`,
    findings,
    protectedPathAck: deterministic.protectedPathsHit.length > 0,
    engine: 'deterministic_fallback',
  };
}

async function runAiSemanticAudit(params: {
  store: DataStore;
  router: MultiAIRouter;
  cipher: EnvelopeCipher;
  changeset: ChangeSetRecord;
  deterministic: DeterministicAuditSummary;
  contextVersionId: string;
}): Promise<SemanticAuditOutput> {
  const { store, router, cipher, changeset, deterministic, contextVersionId } =
    params;

  const keys = await store.listProviderKeys(
    changeset.workspaceId,
    changeset.authorUserId,
    'owner',
  );
  const vaultKey = keys.find(
    (k) =>
      k.status === 'active' &&
      k.storageMode === 'server_vault' &&
      k.envelope !== null,
  );
  if (!vaultKey?.envelope) {
    return buildFallbackSemanticSummary(deterministic);
  }

  try {
    const apiKey = await cipher.decryptSecret(vaultKey.envelope);
    const provider = vaultKey.provider as AIProvider;
    const modelId = router.getAdapter(provider).defaultModels[0]?.id;
    if (!modelId) {
      return buildFallbackSemanticSummary(deterministic);
    }

    const systemPrompt = [
      'Eres el Auditor Semántico de seguridad de Quetzalcóatl.',
      `Contexto maestro: ${contextVersionId}.`,
      'Responde ÚNICAMENTE con un objeto JSON válido con las claves:',
      '{ "recommendedSemaphore": "green"|"amber"|"red", "riskScore": 0..100, "summary": string, "findings": [{ "severity": "critical"|"warning"|"info", "file": string|null, "title": string, "recommendation": string }], "protectedPathAck": boolean }.',
      'Regla inviolable: nunca recomiendes green si hay rutas protegidas, secretos o checks fallidos.',
    ].join('\n');

    const userPrompt = JSON.stringify({
      title: changeset.title,
      branchName: changeset.branchName,
      files: changeset.files.map((f) => ({
        path: f.path,
        additions: f.additions,
        deletions: f.deletions,
      })),
      deterministicSummary: {
        semaphore: deterministic.semaphore,
        protectedPathsHit: deterministic.protectedPathsHit,
        secretCount: deterministic.secretFindings.length,
        failedChecks: deterministic.failedChecks,
        pendingChecks: deterministic.pendingChecks,
        exceedsDiffLimit: deterministic.exceedsDiffLimit,
      },
      diffPreview: changeset.diffContent.slice(0, 8000),
    });

    const workspace = await store.getWorkspace(changeset.workspaceId);
    let rawText = '';
    for await (const event of router.routeStream({
      request: {
        provider,
        modelId,
        systemPrompt,
        messages: [{ role: 'user', content: userPrompt }],
        contextVersionId,
      },
      allowedProviders: workspace?.allowedProviders ?? [provider],
      keys: { provider, personalVaultKey: apiKey },
    })) {
      if (event.type === 'delta') rawText += event.text;
    }

    const jsonMatch = /\{[\s\S]*\}/.exec(rawText);
    if (!jsonMatch?.[0]) {
      return buildFallbackSemanticSummary(deterministic);
    }
    const parsedJson = JSON.parse(jsonMatch[0]) as Record<string, unknown>;
    const validated = SemanticAuditOutputSchema.safeParse({
      ...parsedJson,
      engine: 'ai_gateway',
    });
    if (!validated.success) {
      return buildFallbackSemanticSummary(deterministic);
    }
    return validated.data;
  } catch {
    return buildFallbackSemanticSummary(deterministic);
  }
}

export async function runChangeSetAudit(
  input: RunChangeSetAuditInput,
): Promise<RunChangeSetAuditResult> {
  const { store, github, router, cipher, changesetId } = input;
  const changeset = await store.getChangeSetById(changesetId);
  if (!changeset) {
    throw new Error(`ChangeSet ${changesetId} no encontrado`);
  }

  const context = await store.getActiveContext(changeset.workspaceId);

  const checkRuns: CheckRunSummary[] = input.overrideCheckRuns
    ? input.overrideCheckRuns
    : github.isConfigured && changeset.repoFullName && changeset.installationId
      ? await github
          .listCheckRuns({
            repoFullName: changeset.repoFullName,
            installationId: changeset.installationId,
            ref: changeset.headSha,
          })
          .catch(() => [])
      : [];

  const filePaths = changeset.files.map((f) => f.path);
  const preflight = runPreflightSecurityCheck(filePaths, changeset.diffContent);

  const failedChecks = checkRuns
    .filter(
      (run) =>
        run.status === 'completed' &&
        run.conclusion !== null &&
        run.conclusion !== 'success' &&
        run.conclusion !== 'neutral' &&
        run.conclusion !== 'skipped',
    )
    .map((run) => run.name);

  const pendingChecks = checkRuns
    .filter((run) => run.status !== 'completed')
    .map((run) => run.name);

  const deterministicSemaphore: AuditSemaphore =
    preflight.secretFindings.length > 0 ||
    failedChecks.length > 0 ||
    preflight.protectedPathsHit.length > 0
      ? 'red'
      : preflight.exceedsDiffLimit || pendingChecks.length > 0
        ? 'amber'
        : 'green';

  const deterministicSummary: DeterministicAuditSummary = {
    semaphore: deterministicSemaphore,
    protectedPathsHit: preflight.protectedPathsHit,
    secretFindings: preflight.secretFindings,
    diffBytes: preflight.diffBytes,
    diffLines: preflight.diffLines,
    exceedsDiffLimit: preflight.exceedsDiffLimit,
    failedChecks,
    pendingChecks,
    checkRuns,
    passedAllDeterministic:
      preflight.secretFindings.length === 0 &&
      failedChecks.length === 0 &&
      !preflight.exceedsDiffLimit &&
      pendingChecks.length === 0 &&
      preflight.protectedPathsHit.length === 0,
  };

  const semanticRaw = input.overrideSemanticAuditor
    ? await input.overrideSemanticAuditor({
        changeset,
        deterministicSummary,
        contextVersionId: context.contextVersionId,
      })
    : await runAiSemanticAudit({
        store,
        router,
        cipher,
        changeset,
        deterministic: deterministicSummary,
        contextVersionId: context.contextVersionId,
      });

  // Inviolable rule: AI semantic auditor can NEVER override deterministic failures
  // or unacknowledged protected path modifications.
  const semanticFindings = [...semanticRaw.findings];
  let enforcedSemanticSemaphore = semanticRaw.recommendedSemaphore;
  if (
    deterministicSummary.protectedPathsHit.length > 0 &&
    !semanticRaw.protectedPathAck
  ) {
    enforcedSemanticSemaphore = 'red';
    semanticFindings.unshift({
      severity: 'critical',
      file: deterministicSummary.protectedPathsHit[0] ?? null,
      title: 'Alerta reforzada: rutas protegidas sin reconocimiento explícito',
      recommendation:
        'El auditor semántico no reconoció el cambio en ruta protegida; se fuerza alerta roja.',
    });
  }

  const semanticSummary: SemanticAuditOutput = {
    ...semanticRaw,
    recommendedSemaphore: enforcedSemanticSemaphore,
    findings: semanticFindings,
  };

  const finalSemaphore = combineAuditSemaphores(
    deterministicSemaphore,
    semanticSummary.recommendedSemaphore,
  );

  // Create governance warning when protected paths are hit (avoid duplicates).
  if (deterministicSummary.protectedPathsHit.length > 0) {
    const existingWarnings = await store.listWarnings(changeset.workspaceId);
    const alreadyOpen = existingWarnings.some(
      (w) =>
        w.changesetId === changeset.id &&
        w.category === 'protected_path' &&
        w.status === 'open',
    );
    if (!alreadyOpen) {
      await store.createWarning({
        workspaceId: changeset.workspaceId,
        severity: 'critical',
        category: 'protected_path',
        title: `Rutas protegidas tocadas en ${changeset.branchName}`,
        description: `El ChangeSet afecta ${deterministicSummary.protectedPathsHit.join(', ')}. Exige revisión de owner/admin antes de fusionar.`,
        affectedFiles: deterministicSummary.protectedPathsHit,
        changesetId: changeset.id,
      });
    }
  }

  const isBlocked =
    deterministicSummary.secretFindings.length > 0 ||
    deterministicSummary.failedChecks.length > 0 ||
    deterministicSummary.exceedsDiffLimit ||
    semanticSummary.riskScore >= 85;

  const nextStatus: ChangeSetStatus = isBlocked
    ? 'BLOCKED'
    : 'PENDING_ADMIN_APPROVAL';

  const report = await store.createAuditReport({
    changesetId: changeset.id,
    headSha: changeset.headSha,
    semaphore: finalSemaphore,
    deterministicSummary,
    semanticSummary,
  });

  const updated = await store.updateChangeSet(changeset.id, {
    status: nextStatus,
  });

  if (!updated) {
    throw new Error(`No se pudo actualizar ChangeSet ${changeset.id}`);
  }

  return { changeset: updated, report };
}
