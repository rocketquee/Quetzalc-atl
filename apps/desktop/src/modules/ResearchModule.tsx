import { FileText, Link2 } from 'lucide-react';

export function ResearchModule() {
  const initialAdrs = [
    {
      id: 'ADR-001',
      title: 'Tauri v2 + React 19 como app de escritorio',
      status: 'Aprobado',
      ref: 'CONTEXT.md',
    },
    {
      id: 'ADR-003',
      title: 'Bóveda BYOK dual (AES-256-GCM + modo local OS Keychain)',
      status: 'Aprobado',
      ref: 'packages/crypto',
    },
    {
      id: 'ADR-006',
      title: 'Cola pg-boss sobre PostgreSQL 16 (sin Redis en MVP)',
      status: 'Aprobado',
      ref: 'packages/db',
    },
    {
      id: 'ADR-007',
      title: 'Invitaciones QTZ-XXXX-XXXX y offboarding inmediato',
      status: 'Implementado',
      ref: 'apps/api/src/routes/invitations.ts',
    },
  ];

  return (
    <div className="h-full overflow-y-auto px-6 py-5">
      <div className="mx-auto max-w-4xl space-y-4">
        <div>
          <h1 className="text-lg font-semibold text-[var(--text-primary)]">
            Investigaciones
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Registro compacto de ADRs y hallazgos técnicos. Búsqueda semántica <code className="font-mono">pgvector</code> planificada para Fase 3.
          </p>
        </div>

        <div className="divide-y divide-[var(--border-default)] overflow-hidden rounded-xl border border-[var(--border-default)] bg-[var(--surface-canvas)]">
          {initialAdrs.map((adr) => (
            <article
              key={adr.id}
              className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 hover:bg-[var(--surface-subtle)]"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span className="inline-flex shrink-0 items-center gap-1 font-mono text-[11px] font-semibold text-[var(--accent-primary)]">
                  <FileText className="h-3.5 w-3.5" />
                  {adr.id}
                </span>
                <span className="truncate text-xs font-medium text-[var(--text-primary)]">
                  {adr.title}
                </span>
              </div>
              <div className="flex items-center gap-3">
                <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[var(--text-secondary)]">
                  <Link2 className="h-3 w-3" />
                  {adr.ref}
                </span>
                <span className="rounded-full border border-[var(--status-pass-border)] bg-[var(--status-pass-bg)] px-2 py-0.5 text-[10px] font-medium text-[var(--status-pass)]">
                  {adr.status}
                </span>
              </div>
            </article>
          ))}
        </div>
      </div>
    </div>
  );
}
