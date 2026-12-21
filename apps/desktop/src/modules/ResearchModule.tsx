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
    <div className="space-y-6">
      <div className="border-b border-[#E2E8F0] pb-4">
        <h1 className="text-xl font-semibold text-[#0F172A]">Investigaciones</h1>
        <p className="mt-1 text-sm text-[#475569]">
          Hub de hallazgos y decisiones técnicas (ADRs). La edición colaborativa y búsqueda semántica con <code className="text-xs">pgvector</code> se activan en Fase 3.
        </p>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        {initialAdrs.map((adr) => (
          <article
            key={adr.id}
            className="space-y-2 rounded-xl border border-[#E2E8F0] bg-white p-4"
          >
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2563EB]">
                <FileText className="h-3.5 w-3.5" />
                {adr.id}
              </span>
              <span className="rounded-full border border-[#BBF7D0] bg-[#F0FDF4] px-2 py-0.5 text-[10px] font-medium text-[#16A34A]">
                {adr.status}
              </span>
            </div>
            <h2 className="text-sm font-medium text-[#0F172A]">{adr.title}</h2>
            <div className="inline-flex items-center gap-1 font-mono text-[11px] text-[#475569]">
              <Link2 className="h-3 w-3" />
              {adr.ref}
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
