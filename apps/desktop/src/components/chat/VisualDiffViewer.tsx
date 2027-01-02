import { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  GitCompare,
  PanelRightOpen,
  RotateCcw,
} from 'lucide-react';
import { computeLineDiff, type DiffLineEntry } from '../../lib/checkpoint-store.ts';
import { pushToast } from '../../lib/toast-store.ts';

interface VisualDiffViewerProps {
  title?: string;
  filePath?: string;
  before?: string;
  after?: string;
  entries?: DiffLineEntry[];
  compact?: boolean;
  onCopyResult?: () => void;
  onApply?: () => void;
  applyLabel?: string;
  onOpenInSplitView?: () => void;
}

export function VisualDiffViewer({
  title,
  filePath,
  before = '',
  after = '',
  entries,
  compact = false,
  onApply,
  applyLabel = 'Aplicar (guardar Checkpoint)',
  onOpenInSplitView,
}: VisualDiffViewerProps) {
  const [copied, setCopied] = useState(false);

  const lines = useMemo(
    () => (entries && entries.length > 0 ? entries : computeLineDiff(before, after)),
    [entries, before, after],
  );

  const stats = useMemo(() => {
    let added = 0;
    let deleted = 0;
    for (const l of lines) {
      if (l.type === 'add') added += 1;
      if (l.type === 'del') deleted += 1;
    }
    return { added, deleted };
  }, [lines]);

  async function handleCopy() {
    const result =
      after ||
      lines
        .filter((l) => l.type !== 'del')
        .map((l) => l.text)
        .join('\n');
    try {
      await navigator.clipboard.writeText(result);
      setCopied(true);
      pushToast({ title: 'Código copiado', description: filePath || title, tone: 'jade' });
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore clipboard errors
    }
  }

  return (
    <div className="overflow-hidden rounded-xl border border-[#10B981]/30 bg-[#070B0A] text-[#F8FAFC]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#0C1412] px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <GitCompare className="h-3.5 w-3.5 shrink-0 text-[#10B981]" aria-hidden="true" />
          <span className="truncate font-mono text-[11.5px] font-medium text-[#F8FAFC]">
            {filePath || title || 'Diff propuesto'}
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/5 px-2 py-0.5 font-mono text-[10px] tabular-nums">
            <span className="text-[#34D399]">+{stats.added}</span>
            <span className="text-[#FB7185]">-{stats.deleted}</span>
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {onOpenInSplitView && (
            <button
              type="button"
              onClick={onOpenInSplitView}
              className="inline-flex items-center gap-1 rounded-md border border-white/15 bg-white/5 px-2 py-0.5 text-[10.5px] font-medium text-[#CBD5E1] transition-colors hover:border-[#10B981] hover:text-[#10B981]"
            >
              <PanelRightOpen className="h-3 w-3" aria-hidden="true" />
              Split View
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="inline-flex items-center gap-1 rounded-md border border-white/15 bg-white/5 px-2 py-0.5 text-[10.5px] font-medium text-[#CBD5E1] transition-colors hover:border-[#D4AF37] hover:text-[#FCD34D]"
          >
            {copied ? (
              <Check className="h-3 w-3 text-[#10B981]" aria-hidden="true" />
            ) : (
              <Copy className="h-3 w-3" aria-hidden="true" />
            )}
            {copied ? 'Copiado' : 'Copiar'}
          </button>
          {onApply && (
            <button
              type="button"
              onClick={onApply}
              className="inline-flex items-center gap-1 rounded-md bg-[#10B981] px-2.5 py-0.5 text-[10.5px] font-semibold text-[#070B0A] transition-colors hover:bg-[#34D399]"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              {applyLabel}
            </button>
          )}
        </div>
      </div>

      <div className={`overflow-auto font-mono text-[11.5px] leading-[1.6] ${compact ? 'max-h-52' : 'max-h-80'}`}>
        <table className="w-full border-collapse">
          <tbody>
            {lines.length === 0 ? (
              <tr>
                <td className="px-4 py-4 text-center text-[#94A3B8]">
                  Sin diferencias entre versiones.
                </td>
              </tr>
            ) : (
              lines.map((line, idx) => {
                const rowClass =
                  line.type === 'add'
                    ? 'bg-[#10B981]/14 text-[#A7F3D0]'
                    : line.type === 'del'
                      ? 'bg-[#F43F5E]/14 text-[#FECDD3]'
                      : 'text-[#CBD5E1]';
                const gutterClass =
                  line.type === 'add'
                    ? 'text-[#34D399]'
                    : line.type === 'del'
                      ? 'text-[#FB7185]'
                      : 'text-[#64748B]';
                const prefix = line.type === 'add' ? '+' : line.type === 'del' ? '-' : ' ';
                return (
                  <tr key={idx} className={rowClass}>
                    <td className="w-9 select-none border-r border-white/5 px-2 text-right text-[10px] text-[#64748B] tabular-nums">
                      {line.oldLine ?? ''}
                    </td>
                    <td className="w-9 select-none border-r border-white/5 px-2 text-right text-[10px] text-[#64748B] tabular-nums">
                      {line.newLine ?? ''}
                    </td>
                    <td className={`w-5 select-none pl-2 font-semibold ${gutterClass}`}>
                      {prefix}
                    </td>
                    <td className="whitespace-pre pr-3">{line.text || ' '}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
