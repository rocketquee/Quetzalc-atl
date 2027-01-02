import { useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import type { CheckpointImpact } from '../../lib/checkpoint-store.ts';
import { VisualDiffViewer } from './VisualDiffViewer.tsx';

export interface ProposedAction {
  id: string;
  title: string;
  description: string;
  targetPath: string;
  impact: CheckpointImpact;
  actionKind: 'diff' | 'tool' | 'extension';
  params: Record<string, unknown>;
  beforeContent?: string;
  afterContent?: string;
  status: 'pending' | 'approved' | 'rejected';
}

interface ActionApprovalCardProps {
  action: ProposedAction;
  showParamsDefault?: boolean;
  onApprove: (action: ProposedAction) => void;
  onReject: (action: ProposedAction) => void;
  onOpenInSplitView?: (action: ProposedAction) => void;
}

const IMPACT_STYLES: Record<CheckpointImpact, { label: string; cls: string }> = {
  low: {
    label: 'Impacto Bajo',
    cls: 'border-[#10B981]/40 bg-[#10B981]/15 text-[#34D399]',
  },
  medium: {
    label: 'Impacto Medio',
    cls: 'border-[#F59E0B]/45 bg-[#F59E0B]/15 text-[#FCD34D]',
  },
  high: {
    label: 'Impacto Alto',
    cls: 'border-[#F43F5E]/50 bg-[#F43F5E]/15 text-[#FDA4AF]',
  },
};

export function ActionApprovalCard({
  action,
  showParamsDefault = false,
  onApprove,
  onReject,
  onOpenInSplitView,
}: ActionApprovalCardProps) {
  const [showParams, setShowParams] = useState(showParamsDefault);
  const impact = IMPACT_STYLES[action.impact];
  const hasDiff =
    typeof action.beforeContent === 'string' &&
    typeof action.afterContent === 'string';

  return (
    <div className="my-2 overflow-hidden rounded-2xl border border-[#D4AF37]/45 bg-[#070B0A] text-[#F8FAFC] shadow-[0_12px_32px_rgba(0,0,0,0.28)]">
      <div className="h-[2px] w-full bg-gradient-to-r from-[#D4AF37] via-[#10B981] to-transparent" />

      <div className="space-y-3 p-3.5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex min-w-0 items-start gap-2.5">
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#D4AF37]/40 bg-[#D4AF37]/15 text-[#FCD34D]">
              <ShieldAlert className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[13px] font-medium text-[#F8FAFC]">
                  {action.title}
                </span>
                <span
                  className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold ${impact.cls}`}
                >
                  {impact.label}
                </span>
              </div>
              <p className="mt-0.5 text-[12px] text-[#9DB2AC]">
                {action.description}
              </p>
              <div className="mt-1 font-mono text-[10.5px] text-[#06B6D4]">
                Objetivo: {action.targetPath}
              </div>
            </div>
          </div>

          {action.status === 'approved' && (
            <span className="inline-flex items-center gap-1 rounded-full border border-[#10B981]/40 bg-[#10B981]/15 px-2.5 py-1 font-mono text-[10.5px] font-semibold text-[#34D399]">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              Aprobado · Checkpoint
            </span>
          )}
          {action.status === 'rejected' && (
            <span className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/5 px-2.5 py-1 font-mono text-[10.5px] text-[#9DB2AC]">
              <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
              Rechazado
            </span>
          )}
        </div>

        <div>
          <button
            type="button"
            onClick={() => setShowParams((prev) => !prev)}
            className="inline-flex items-center gap-1 font-mono text-[10.5px] text-[#D4AF37] hover:underline"
          >
            {showParams ? (
              <ChevronDown className="h-3 w-3" aria-hidden="true" />
            ) : (
              <ChevronRight className="h-3 w-3" aria-hidden="true" />
            )}
            {showParams ? 'Ocultar parámetros' : 'Ver parámetros exactos'}
          </button>
          {showParams && (
            <pre className="mt-1.5 max-h-40 overflow-auto rounded-lg border border-white/10 bg-[#0C1412] p-2.5 font-mono text-[11px] text-[#CBD5E1]">
              {JSON.stringify(action.params, null, 2)}
            </pre>
          )}
        </div>

        {hasDiff && (
          <VisualDiffViewer
            filePath={action.targetPath}
            before={action.beforeContent}
            after={action.afterContent}
            compact
            onOpenInSplitView={
              onOpenInSplitView ? () => onOpenInSplitView(action) : undefined
            }
          />
        )}

        {action.status === 'pending' && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-2.5">
            <span className="text-[11px] text-[#9DB2AC]">
              Al aprobar se guarda un checkpoint automático en Time Machine.
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onReject(action)}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 text-[12px] font-medium text-[#CBD5E1] transition-colors hover:border-[#F43F5E]/50 hover:bg-[#F43F5E]/15 hover:text-[#FDA4AF]"
              >
                <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                Rechazar
              </button>
              <button
                type="button"
                onClick={() => onApprove(action)}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#10B981] px-3.5 text-[12px] font-semibold text-[#070B0A] transition-colors hover:bg-[#34D399]"
              >
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                Aprobar
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
