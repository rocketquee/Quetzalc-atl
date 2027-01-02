import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import {
  Activity,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  GitCompare,
  Loader2,
  Maximize2,
  Minimize2,
  PanelRightOpen,
  Search,
  Terminal,
  X,
  XCircle,
} from 'lucide-react';
import {
  highlightCodeHtml,
  highlightCodeLines,
  normalizeLanguage,
} from '../../lib/syntax.ts';
import { VisualDiffViewer } from './VisualDiffViewer.tsx';

export type InspectorTab = 'viewer' | 'processes' | 'diff';

export interface InspectorDiffItem {
  id: string;
  title: string;
  path?: string;
  before: string;
  after: string;
}

export interface InspectorItem {
  id: string;
  kind: 'code' | 'process';
  title: string;
  language: string;
  code: string;
  status?: 'running' | 'success' | 'error';
  durationLabel?: string;
  subtitle?: string;
  timestamp?: string;
}

export function formatDurationShort(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '0s';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  const sec = ms / 1000;
  if (sec < 60) return `${sec.toFixed(sec < 10 ? 1 : 0)}s`;
  const mins = Math.floor(sec / 60);
  const rem = Math.round(sec % 60);
  return rem > 0 ? `${mins}m ${rem}s` : `${mins}m`;
}

function StatusIcon({
  status,
  className = 'h-3.5 w-3.5',
}: {
  status?: 'running' | 'success' | 'error';
  className?: string;
}) {
  if (status === 'running') {
    return (
      <Loader2
        className={`${className} shrink-0 animate-spin text-[#0f766e]`}
        aria-hidden="true"
      />
    );
  }
  if (status === 'error') {
    return (
      <XCircle
        className={`${className} shrink-0 text-[#e11d48]`}
        aria-hidden="true"
      />
    );
  }
  return (
    <CheckCircle2
      className={`${className} shrink-0 text-[#0f766e]`}
      aria-hidden="true"
    />
  );
}

interface ProcessStepCardProps {
  item: InspectorItem;
  defaultExpanded?: boolean;
  onExpandInPanel?: (item: InspectorItem) => void;
}

export function ProcessStepCard({
  item,
  defaultExpanded = false,
  onExpandInPanel,
}: ProcessStepCardProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [copied, setCopied] = useState(false);

  const statusText =
    item.status === 'running'
      ? 'En ejecución'
      : item.status === 'error'
        ? 'Error'
        : 'Completado';

  const statusPillClass =
    item.status === 'running'
      ? 'border-[#b8dada] bg-[#eff7f6] text-[#0f766e]'
      : item.status === 'error'
        ? 'border-[#fecdd3] bg-[#fff1f2] text-[#be123c]'
        : 'border-[#e2e8f0] bg-[#f8fafc] text-[#475569]';

  const highlighted = useMemo(
    () => (expanded ? highlightCodeHtml(item.code, item.language) : ''),
    [expanded, item.code, item.language],
  );

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(item.code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore clipboard errors
    }
  }

  return (
    <div className="my-2 overflow-hidden rounded-xl border border-[#e2e8f0] bg-[#f8fafc]">
      <div className="flex items-center justify-between gap-2 px-3 py-2 transition-colors hover:bg-[#f1f5f9]/70">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          <StatusIcon status={item.status} />
          <span className="truncate text-[12.5px] font-medium text-[#1e293b]">
            {item.title}
          </span>
          {item.durationLabel && (
            <span className="shrink-0 font-mono text-[11px] text-[#64748b] tabular-nums">
              · {item.durationLabel}
            </span>
          )}
          <span
            className={`hidden shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] font-medium sm:inline-flex ${statusPillClass}`}
          >
            {statusText}
          </span>
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#64748b]" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#64748b]" />
          )}
        </button>

        {onExpandInPanel && (
          <button
            type="button"
            onClick={() => onExpandInPanel(item)}
            title="Abrir y ampliar en el panel lateral"
            className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#e2e8f0] bg-white px-2 py-0.5 text-[11px] font-medium text-[#475569] transition-colors hover:border-[#0f766e] hover:text-[#0f766e]"
          >
            <PanelRightOpen className="h-3 w-3" aria-hidden="true" />
            <span>Ampliar</span>
          </button>
        )}
      </div>

      {expanded && (
        <div className="border-t border-[#e2e8f0] bg-white">
          <div className="flex items-center justify-between gap-2 border-b border-[#f1f5f9] bg-[#f8fafc] px-3 py-1 text-[10.5px] text-[#64748b]">
            <span className="truncate font-mono">
              {item.subtitle || normalizeLanguage(item.language).label}
            </span>
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[#475569] transition-colors hover:bg-[#e2e8f0]/60 hover:text-[#1e293b]"
            >
              {copied ? (
                <Check className="h-3 w-3 text-[#0f766e]" aria-hidden="true" />
              ) : (
                <Copy className="h-3 w-3" aria-hidden="true" />
              )}
              {copied ? 'Copiado' : 'Copiar'}
            </button>
          </div>
          <pre className="qtz-hljs max-h-56 overflow-auto p-3 font-mono text-[12px] leading-[1.6]">
            <code dangerouslySetInnerHTML={{ __html: highlighted }} />
          </pre>
        </div>
      )}
    </div>
  );
}

interface CodeProcessInspectorProps {
  open: boolean;
  activeTab: InspectorTab;
  onTabChange: (tab: InspectorTab) => void;
  activeItem: InspectorItem | null;
  onSelectItem: (item: InspectorItem) => void;
  recentCodeItems: InspectorItem[];
  processes: InspectorItem[];
  diffItems?: InspectorDiffItem[];
  initialWidth?: number;
  onWidthChange?: (width: number) => void;
  onApplyDiff?: (diff: InspectorDiffItem) => void;
  onClose: () => void;
}

export function CodeProcessInspector({
  open,
  activeTab,
  onTabChange,
  activeItem,
  onSelectItem,
  recentCodeItems,
  processes,
  diffItems = [],
  initialWidth = 460,
  onWidthChange,
  onApplyDiff,
  onClose,
}: CodeProcessInspectorProps) {
  const [panelWidth, setPanelWidth] = useState(initialWidth);
  const panelWidthRef = useRef(panelWidth);
  panelWidthRef.current = panelWidth;
  const [fullscreen, setFullscreen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchCursor, setSearchCursor] = useState(0);
  const dragRef = useRef<{ startX: number; startWidth: number } | null>(null);
  const lineRefs = useRef<Record<number, HTMLTableRowElement | null>>({});

  useEffect(() => {
    setSearchQuery('');
    setSearchCursor(0);
  }, [activeItem?.id]);

  useEffect(() => {
    function handleMove(e: MouseEvent) {
      if (!dragRef.current) return;
      const delta = dragRef.current.startX - e.clientX;
      const next = Math.min(760, Math.max(340, dragRef.current.startWidth + delta));
      setPanelWidth(next);
    }
    function handleUp() {
      if (dragRef.current && onWidthChange) {
        onWidthChange(panelWidthRef.current);
      }
      dragRef.current = null;
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    }
    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleUp);
    return () => {
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
    };
  }, [onWidthChange]);

  function startResize(e: ReactMouseEvent<HTMLDivElement>) {
    e.preventDefault();
    dragRef.current = { startX: e.clientX, startWidth: panelWidth };
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  }

  const lines = useMemo(
    () =>
      activeItem ? highlightCodeLines(activeItem.code, activeItem.language) : [],
    [activeItem],
  );

  const rawLines = useMemo(
    () => (activeItem ? activeItem.code.split('\n') : []),
    [activeItem],
  );

  const matchLineIndexes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const hits: number[] = [];
    rawLines.forEach((line, idx) => {
      if (line.toLowerCase().includes(q)) hits.push(idx);
    });
    return hits;
  }, [rawLines, searchQuery]);

  const matchSet = useMemo(() => new Set(matchLineIndexes), [matchLineIndexes]);
  const runningCount = processes.filter((p) => p.status === 'running').length;

  useEffect(() => {
    if (matchLineIndexes.length === 0) return;
    const targetIdx = matchLineIndexes[searchCursor % matchLineIndexes.length];
    if (targetIdx === undefined) return;
    lineRefs.current[targetIdx]?.scrollIntoView({
      block: 'center',
      behavior: 'smooth',
    });
  }, [searchCursor, matchLineIndexes]);

  async function handleCopyActive() {
    if (!activeItem) return;
    try {
      await navigator.clipboard.writeText(activeItem.code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore clipboard errors
    }
  }

  if (!open) return null;

  const langInfo = normalizeLanguage(activeItem?.language);

  const innerContent = (
    <div className="flex h-full min-h-0 flex-col bg-white">
      {/* Inspector Header Tabs */}
      <header className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-[#e2e8f0] bg-[#f8fafc] px-2.5">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onTabChange('viewer')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[12px] font-medium transition-colors ${
              activeTab === 'viewer'
                ? 'bg-white text-[#1e293b] shadow-[inset_0_0_0_1px_#e2e8f0]'
                : 'text-[#64748b] hover:text-[#1e293b]'
            }`}
          >
            <Code2 className="h-3.5 w-3.5 text-[#0f766e]" aria-hidden="true" />
            <span>Código / Salida</span>
          </button>
          <button
            type="button"
            onClick={() => onTabChange('processes')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[12px] font-medium transition-colors ${
              activeTab === 'processes'
                ? 'bg-white text-[#1e293b] shadow-[inset_0_0_0_1px_#e2e8f0]'
                : 'text-[#64748b] hover:text-[#1e293b]'
            }`}
          >
            <Activity className="h-3.5 w-3.5 text-[#0f766e]" aria-hidden="true" />
            <span>Procesos ({processes.length})</span>
            {runningCount > 0 && (
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#0f766e]" />
            )}
          </button>
          <button
            type="button"
            onClick={() => onTabChange('diff')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[12px] font-medium transition-colors ${
              activeTab === 'diff'
                ? 'bg-white text-[#1e293b] shadow-[inset_0_0_0_1px_#e2e8f0]'
                : 'text-[#64748b] hover:text-[#1e293b]'
            }`}
          >
            <GitCompare className="h-3.5 w-3.5 text-[#D4AF37]" aria-hidden="true" />
            <span>Diff ({diffItems.length})</span>
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setFullscreen((prev) => !prev)}
            title={fullscreen ? 'Salir de pantalla completa' : 'Expandir a pantalla completa'}
            aria-label={fullscreen ? 'Salir de pantalla completa' : 'Expandir a pantalla completa'}
            className="rounded-md p-1.5 text-[#64748b] transition-colors hover:bg-[#e2e8f0]/60 hover:text-[#1e293b]"
          >
            {fullscreen ? (
              <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              setFullscreen(false);
              onClose();
            }}
            title="Cerrar inspector"
            aria-label="Cerrar inspector"
            className="rounded-md p-1.5 text-[#64748b] transition-colors hover:bg-[#e2e8f0]/60 hover:text-[#1e293b]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </header>

      {activeTab === 'diff' ? (
        <div className="flex-1 space-y-3 overflow-y-auto p-3.5">
          {diffItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#e2e8f0] bg-[#f8fafc] px-6 py-12 text-center">
              <GitCompare className="h-7 w-7 text-[#94a3b8]" aria-hidden="true" />
              <div className="mt-2.5 text-[13px] font-medium text-[#1e293b]">
                Sin diffs pendientes
              </div>
              <p className="mt-1 max-w-xs text-[11.5px] text-[#64748b]">
                Cuando la IA proponga cambios en formato <code>```diff</code> o una acción HITL, aparecerán aquí para compararlos en Split View.
              </p>
            </div>
          ) : (
            diffItems.map((diff) => (
              <VisualDiffViewer
                key={diff.id}
                title={diff.title}
                filePath={diff.path}
                before={diff.before}
                after={diff.after}
                onApply={onApplyDiff ? () => onApplyDiff(diff) : undefined}
              />
            ))
          )}
        </div>
      ) : activeTab === 'viewer' ? (
        activeItem ? (
          <div className="flex min-h-0 flex-1 flex-col">
            {/* Active Item Meta & Actions */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e2e8f0] bg-white px-3.5 py-2.5">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  {activeItem.kind === 'process' ? (
                    <StatusIcon status={activeItem.status} />
                  ) : (
                    <Terminal
                      className="h-3.5 w-3.5 shrink-0 text-[#0f766e]"
                      aria-hidden="true"
                    />
                  )}
                  <span className="truncate text-[13px] font-medium text-[#1e293b]">
                    {activeItem.title}
                  </span>
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-[#64748b]">
                  <span className="rounded bg-[#f1f5f9] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#475569]">
                    {langInfo.label}
                  </span>
                  <span className="font-mono tabular-nums">
                    {lines.length} línea{lines.length === 1 ? '' : 's'}
                  </span>
                  {activeItem.durationLabel && (
                    <span className="font-mono tabular-nums">
                      · {activeItem.durationLabel}
                    </span>
                  )}
                  {activeItem.timestamp && (
                    <span className="font-mono tabular-nums">
                      · {activeItem.timestamp}
                    </span>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={() => void handleCopyActive()}
                className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg border border-[#e2e8f0] bg-[#f8fafc] px-2.5 text-[11.5px] font-medium text-[#1e293b] transition-colors hover:border-[#0f766e] hover:text-[#0f766e]"
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5 text-[#0f766e]" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {copied ? 'Copiado' : 'Copiar'}
              </button>
            </div>

            {/* Search bar */}
            <div className="flex items-center gap-2 border-b border-[#e2e8f0] bg-[#f8fafc]/70 px-3 py-1.5">
              <Search className="h-3.5 w-3.5 shrink-0 text-[#64748b]" aria-hidden="true" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setSearchCursor(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && matchLineIndexes.length > 0) {
                    e.preventDefault();
                    setSearchCursor((prev) => (prev + 1) % matchLineIndexes.length);
                  }
                }}
                placeholder="Buscar en código o salida..."
                className="min-w-0 flex-1 bg-transparent text-[12px] text-[#1e293b] placeholder:text-[#94a3b8] focus:outline-none"
              />
              {searchQuery.trim() && (
                <div className="flex shrink-0 items-center gap-1 text-[10.5px] text-[#64748b] tabular-nums">
                  <span>
                    {matchLineIndexes.length === 0
                      ? '0 coincid.'
                      : `${(searchCursor % matchLineIndexes.length) + 1}/${matchLineIndexes.length}`}
                  </span>
                  {matchLineIndexes.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setSearchCursor((prev) => (prev + 1) % matchLineIndexes.length)
                      }
                      className="rounded px-1 py-0.5 text-[#475569] hover:bg-[#e2e8f0]"
                    >
                      Sig.
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setSearchCursor(0);
                    }}
                    className="rounded p-0.5 hover:bg-[#e2e8f0]"
                    aria-label="Limpiar búsqueda"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>

            {/* Recent code snippets switcher */}
            {recentCodeItems.length > 1 && (
              <div className="flex items-center gap-1.5 overflow-x-auto border-b border-[#e2e8f0] bg-white px-3 py-1.5">
                {recentCodeItems.slice(0, 8).map((item) => {
                  const selected = item.id === activeItem.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onSelectItem(item)}
                      className={`inline-flex max-w-[160px] shrink-0 items-center gap-1 rounded-md border px-2 py-0.5 text-[10.5px] font-medium transition-colors ${
                        selected
                          ? 'border-[#0f766e] bg-[#eff7f6] text-[#0f766e]'
                          : 'border-[#e2e8f0] bg-[#f8fafc] text-[#64748b] hover:text-[#1e293b]'
                      }`}
                    >
                      <span className="truncate">{item.title}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Line-numbered code viewport */}
            <div className="qtz-hljs min-h-0 flex-1 overflow-auto bg-[#fbfcfd]">
              <table className="w-full border-collapse font-mono text-[12.5px] leading-[1.6]">
                <tbody>
                  {lines.map((htmlLine, idx) => {
                    const isMatch = matchSet.has(idx);
                    const isFocused =
                      isMatch &&
                      matchLineIndexes.length > 0 &&
                      matchLineIndexes[searchCursor % matchLineIndexes.length] === idx;
                    return (
                      <tr
                        key={idx}
                        ref={(el) => {
                          lineRefs.current[idx] = el;
                        }}
                        className={
                          isFocused
                            ? 'bg-[#fef3c7]'
                            : isMatch
                              ? 'bg-[#fffbeb]'
                              : 'hover:bg-[#f1f5f9]/60'
                        }
                      >
                        <td className="w-11 select-none border-r border-[#e2e8f0]/80 bg-[#f8fafc] px-2.5 text-right align-top text-[11px] text-[#94a3b8] tabular-nums">
                          {idx + 1}
                        </td>
                        <td className="px-3.5 align-top whitespace-pre">
                          <span
                            dangerouslySetInnerHTML={{
                              __html: htmlLine || '&nbsp;',
                            }}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#f1f5f9] text-[#64748b]">
              <Code2 className="h-5 w-5" aria-hidden="true" />
            </span>
            <p className="mt-3 text-[13px] font-medium text-[#1e293b]">
              Inspector listo
            </p>
            <p className="mt-1 max-w-[260px] text-[12px] text-[#64748b]">
              Pulsa <strong>Ampliar</strong> en cualquier bloque de código o proceso del chat para verlo con números de línea y búsqueda.
            </p>
          </div>
        )
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto bg-[#fbfcfd]">
          {processes.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center p-6 text-center">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#f1f5f9] text-[#64748b]">
                <Activity className="h-5 w-5" aria-hidden="true" />
              </span>
              <p className="mt-3 text-[13px] font-medium text-[#1e293b]">
                Sin procesos aún
              </p>
              <p className="mt-1 max-w-[260px] text-[12px] text-[#64748b]">
                Aquí aparecerán respuestas de IA, consultas de extensiones, exportaciones y ejecuciones de terminal de la sesión.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#e2e8f0]">
              {processes.map((proc) => {
                const isSelected = activeItem?.id === proc.id && activeTab === 'processes';
                return (
                  <button
                    key={proc.id}
                    type="button"
                    onClick={() => {
                      onSelectItem(proc);
                      onTabChange('viewer');
                    }}
                    className={`flex w-full items-start gap-2.5 px-3.5 py-2.5 text-left transition-colors hover:bg-[#f1f5f9]/80 ${
                      isSelected ? 'bg-[#eff7f6]' : 'bg-white'
                    }`}
                  >
                    <div className="mt-0.5">
                      <StatusIcon status={proc.status} className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[12.5px] font-medium text-[#1e293b]">
                          {proc.title}
                        </span>
                        {proc.durationLabel && (
                          <span className="shrink-0 font-mono text-[10.5px] text-[#64748b] tabular-nums">
                            {proc.durationLabel}
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-[#64748b]">
                        <span className="truncate">
                          {proc.subtitle || normalizeLanguage(proc.language).label}
                        </span>
                        {proc.timestamp && (
                          <span className="shrink-0 font-mono tabular-nums">
                            {proc.timestamp}
                          </span>
                        )}
                      </div>
                    </div>
                    <ChevronRight
                      className="mt-1 h-3.5 w-3.5 shrink-0 text-[#94a3b8]"
                      aria-hidden="true"
                    />
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );

  if (fullscreen) {
    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-[#0a1210]/45 p-4 backdrop-blur-[2px] md:p-8"
        onClick={() => setFullscreen(false)}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Inspector de código y procesos"
          className="flex h-full w-full max-w-[1240px] flex-col overflow-hidden rounded-2xl border border-[#e2e8f0] bg-white shadow-2xl"
          onClick={(e) => e.stopPropagation()}
        >
          {innerContent}
        </div>
      </div>
    );
  }

  return (
    <aside
      style={{ width: panelWidth }}
      className="relative flex h-full shrink-0 border-l border-[#e2e8f0] bg-white transition-[width] duration-150"
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Redimensionar inspector"
        onMouseDown={startResize}
        className="absolute inset-y-0 -left-1 z-10 w-2 cursor-col-resize hover:bg-[#0f766e]/20"
      />
      <div className="min-w-0 flex-1 overflow-hidden">{innerContent}</div>
    </aside>
  );
}
