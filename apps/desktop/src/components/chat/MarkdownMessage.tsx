import { useMemo, useState, type ReactNode } from 'react';
import { Check, Copy, PanelRightOpen } from 'lucide-react';
import { highlightCodeHtml, normalizeLanguage } from '../../lib/syntax.ts';
import { ProcessStepCard, type InspectorItem } from './CodeProcessInspector.tsx';

interface MarkdownMessageProps {
  content: string;
  onInspectItem?: (item: InspectorItem) => void;
}

const PROCESS_LANGS = new Set([
  'process',
  'tool',
  'step',
  'output',
  'log',
  'terminal',
  'console',
  'diff',
  'patch',
]);

function parseFenceMeta(rawInfo: string): {
  lang: string;
  isProcess: boolean;
  title?: string;
  status?: 'running' | 'success' | 'error';
  durationLabel?: string;
} {
  const trimmed = rawInfo.trim();
  const firstToken = (trimmed.split(/\s+/)[0] ?? '').toLowerCase();
  const statusMatch = /\bstatus=(running|success|error|ok|failed)\b/i.exec(trimmed);
  const durationMatch = /\bduration=([^\s]+)/i.exec(trimmed);
  const titleMatch = /\btitle="([^"]+)"/i.exec(trimmed);
  const isProcess =
    PROCESS_LANGS.has(firstToken) ||
    firstToken.startsWith('process:') ||
    Boolean(statusMatch);

  let status: 'running' | 'success' | 'error' | undefined;
  if (statusMatch?.[1]) {
    const s = statusMatch[1].toLowerCase();
    if (s === 'running') status = 'running';
    else if (s === 'error' || s === 'failed') status = 'error';
    else status = 'success';
  } else if (isProcess) {
    status = 'success';
  }

  let title = titleMatch?.[1];
  if (!title && firstToken.startsWith('process:')) {
    title = firstToken.slice('process:'.length) || undefined;
  }

  return {
    lang: firstToken.startsWith('process:') ? 'bash' : firstToken,
    isProcess,
    title,
    status,
    durationLabel: durationMatch?.[1],
  };
}

function CodeBlock({
  id,
  language,
  code,
  onInspectItem,
}: {
  id: string;
  language: string;
  code: string;
  onInspectItem?: (item: InspectorItem) => void;
}) {
  const [copied, setCopied] = useState(false);
  const langInfo = normalizeLanguage(language);
  const lineCount = useMemo(() => code.split('\n').length, [code]);
  const highlighted = useMemo(
    () => highlightCodeHtml(code, language),
    [code, language],
  );

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore clipboard errors
    }
  }

  function handleExpand() {
    onInspectItem?.({
      id,
      kind: 'code',
      title: `${langInfo.label} · ${lineCount} línea${lineCount === 1 ? '' : 's'}`,
      language: langInfo.id,
      code,
    });
  }

  return (
    <div className="my-3 overflow-hidden rounded-xl border border-[#e2e8f0] bg-[#f8fafc]">
      <div className="flex items-center justify-between gap-2 border-b border-[#e2e8f0] bg-[#f1f5f9]/85 px-3 py-1.5 text-[11px] text-[#475569]">
        <div className="flex min-w-0 items-center gap-2">
          <span className="font-mono font-medium text-[#1e293b]">
            {langInfo.label}
          </span>
          <span className="font-mono text-[10px] text-[#94a3b8] tabular-nums">
            {lineCount} línea{lineCount === 1 ? '' : 's'}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium text-[#475569] transition-colors hover:bg-white hover:text-[#1e293b]"
          >
            {copied ? (
              <Check className="h-3 w-3 text-[#0f766e]" aria-hidden="true" />
            ) : (
              <Copy className="h-3 w-3" aria-hidden="true" />
            )}
            {copied ? 'Copiado' : 'Copiar'}
          </button>
          {onInspectItem && (
            <button
              type="button"
              onClick={handleExpand}
              title="Ampliar código en el panel derecho con números de línea"
              className="inline-flex items-center gap-1 rounded-md border border-[#e2e8f0] bg-white px-2 py-0.5 text-[11px] font-medium text-[#0f766e] transition-colors hover:border-[#0f766e] hover:bg-[#eff7f6]"
            >
              <PanelRightOpen className="h-3 w-3" aria-hidden="true" />
              <span>Ampliar</span>
            </button>
          )}
        </div>
      </div>
      <pre className="qtz-hljs overflow-x-auto bg-[#fbfcfd] p-3.5 font-mono text-[12.5px] leading-[1.6]">
        <code dangerouslySetInnerHTML={{ __html: highlighted }} />
      </pre>
    </div>
  );
}

function renderInline(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\(https?:\/\/[^)]+\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={key++}
          className="rounded bg-[#ebf1ef] px-1.5 py-0.5 font-mono text-[12px] text-[#0f5c5c]"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={key++} className="font-semibold text-[#1e293b]">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(<em key={key++}>{token.slice(1, -1)}</em>);
    } else if (token.startsWith('[')) {
      const sep = token.indexOf('](');
      if (sep > 0) {
        const label = token.slice(1, sep);
        const href = token.slice(sep + 2, -1);
        nodes.push(
          <a
            key={key++}
            href={href}
            target="_blank"
            rel="noreferrer"
            className="text-[#0f5c5c] underline underline-offset-2 hover:text-[#0b4747]"
          >
            {label}
          </a>,
        );
      } else {
        nodes.push(token);
      }
    }
    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

function parseTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  return /^\|?[\s:-]+\|[\s|:-]+\|?$/.test(line.trim());
}

export function MarkdownMessage({
  content,
  onInspectItem,
}: MarkdownMessageProps) {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let i = 0;
  let blockKey = 0;

  while (i < lines.length) {
    const line = lines[i] ?? '';

    // Fenced code or process/diff/output block
    if (line.trim().startsWith('```')) {
      const rawInfo = line.trim().slice(3).trim();
      const meta = parseFenceMeta(rawInfo);
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !(lines[i] ?? '').trim().startsWith('```')) {
        codeLines.push(lines[i] ?? '');
        i += 1;
      }
      i += 1;
      const codeText = codeLines.join('\n');
      const currentKey = blockKey++;
      const blockId = `md-block-${currentKey}-${codeText.length}-${meta.lang || 'txt'}`;

      if (meta.isProcess) {
        const defaultTitle =
          meta.lang === 'diff' || meta.lang === 'patch'
            ? 'Cambios en archivos (diff)'
            : meta.lang === 'terminal' || meta.lang === 'console'
              ? 'Salida de terminal'
              : 'Proceso ejecutado';
        const procItem: InspectorItem = {
          id: blockId,
          kind: 'process',
          title: meta.title ?? defaultTitle,
          language: meta.lang || 'plaintext',
          code: codeText,
          status: meta.status ?? 'success',
          durationLabel: meta.durationLabel,
          subtitle: `${codeLines.length} línea${codeLines.length === 1 ? '' : 's'}`,
        };
        blocks.push(
          <ProcessStepCard
            key={currentKey}
            item={procItem}
            onExpandInPanel={onInspectItem}
          />,
        );
      } else {
        blocks.push(
          <CodeBlock
            key={currentKey}
            id={blockId}
            language={meta.lang}
            code={codeText}
            onInspectItem={onInspectItem}
          />,
        );
      }
      continue;
    }

    // Markdown table
    if (
      line.includes('|') &&
      i + 1 < lines.length &&
      isTableSeparator(lines[i + 1] ?? '')
    ) {
      const headers = parseTableRow(line);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && (lines[i] ?? '').includes('|')) {
        const rowLine = lines[i] ?? '';
        if (rowLine.trim().length === 0) break;
        rows.push(parseTableRow(rowLine));
        i += 1;
      }
      blocks.push(
        <div
          key={blockKey++}
          className="my-2.5 overflow-x-auto rounded-xl border border-[#e2e8f0]"
        >
          <table className="w-full border-collapse text-left text-[12.5px]">
            <thead className="bg-[#f8fafc] text-[#1e293b]">
              <tr>
                {headers.map((h, idx) => (
                  <th
                    key={idx}
                    className="border-b border-[#e2e8f0] px-3 py-2 font-semibold"
                  >
                    {renderInline(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e2e8f0]/70 bg-white">
              {rows.map((r, rIdx) => (
                <tr key={rIdx}>
                  {headers.map((_, cIdx) => (
                    <td key={cIdx} className="px-3 py-2 text-[#334155]">
                      {renderInline(r[cIdx] ?? '')}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    // Heading
    const headingMatch = /^(#{1,3})\s+(.*)$/.exec(line);
    if (headingMatch) {
      const level = headingMatch[1]?.length ?? 1;
      const text = headingMatch[2] ?? '';
      const cls =
        level === 1
          ? 'mt-3 mb-1.5 font-display text-[16px] font-semibold text-[#1e293b]'
          : level === 2
            ? 'mt-2.5 mb-1 font-display text-[15px] font-semibold text-[#1e293b]'
            : 'mt-2 mb-1 font-display text-[14px] font-semibold text-[#1e293b]';
      blocks.push(
        <div key={blockKey++} className={cls}>
          {renderInline(text)}
        </div>,
      );
      i += 1;
      continue;
    }

    // Unordered list
    if (/^\s*[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i] ?? '')) {
        items.push((lines[i] ?? '').replace(/^\s*[-*]\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ul key={blockKey++} className="my-1.5 list-disc space-y-1 pl-5">
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item)}</li>
          ))}
        </ul>,
      );
      continue;
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i] ?? '')) {
        items.push((lines[i] ?? '').replace(/^\s*\d+\.\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ol key={blockKey++} className="my-1.5 list-decimal space-y-1 pl-5">
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item)}</li>
          ))}
        </ol>,
      );
      continue;
    }

    // Blank line
    if (line.trim().length === 0) {
      i += 1;
      continue;
    }

    // Paragraph
    const paraLines: string[] = [line];
    i += 1;
    while (
      i < lines.length &&
      (lines[i] ?? '').trim().length > 0 &&
      !(lines[i] ?? '').trim().startsWith('```') &&
      !/^(#{1,3})\s+/.test(lines[i] ?? '') &&
      !/^\s*[-*]\s+/.test(lines[i] ?? '') &&
      !/^\s*\d+\.\s+/.test(lines[i] ?? '')
    ) {
      paraLines.push(lines[i] ?? '');
      i += 1;
    }
    blocks.push(
      <p key={blockKey++} className="my-1.5 whitespace-pre-wrap leading-[1.6] text-[#1e293b]">
        {renderInline(paraLines.join('\n'))}
      </p>,
    );
  }

  return (
    <div className="qtz-chat-message space-y-1 text-[14.5px] leading-[1.6] tracking-[0.01em] text-[#1e293b]">
      {blocks}
    </div>
  );
}
