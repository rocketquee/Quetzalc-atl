import { useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Database,
  FileCode2,
  FileCog,
  FileText,
  ShieldAlert,
} from 'lucide-react';
import type { ChangeSetFileStat } from './types.ts';

interface ChangeSetReviewCardProps {
  files: ChangeSetFileStat[];
  defaultExpanded?: boolean;
  runningTasksCount?: number;
  footerLabel?: string;
  branchName?: string;
  headSha?: string;
  prNumber?: number | null;
  prUrl?: string | null;
  onReview: () => void;
  onSelectFile?: (path: string) => void;
}

function getFileIcon(path: string) {
  if (path.endsWith('.yml') || path.endsWith('.yaml') || path.endsWith('.json') || path.endsWith('.toml')) {
    return FileCog;
  }
  if (path.endsWith('.sql')) {
    return Database;
  }
  if (path.endsWith('.md')) {
    return FileText;
  }
  return FileCode2;
}

function shortenPath(path: string): string {
  const parts = path.split('/');
  if (parts.length <= 3) return path;
  return `…/${parts.slice(-3).join('/')}`;
}

export function ChangeSetReviewCard({
  files,
  defaultExpanded = true,
  runningTasksCount = 0,
  footerLabel,
  branchName = 'feat/phase-2-github-audit',
  headSha,
  prNumber,
  prUrl,
  onReview,
  onSelectFile,
}: ChangeSetReviewCardProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);

  const totalAdditions = files.reduce((sum, f) => sum + f.additions, 0);
  const totalDeletions = files.reduce((sum, f) => sum + f.deletions, 0);

  return (
    <section className="overflow-hidden rounded-xl border border-[var(--review-card-border)] bg-[var(--review-card-bg)]">
      <div className="flex items-center justify-between gap-3 border-b border-[var(--review-card-border)] bg-[var(--review-card-header-bg)] px-4 py-2.5">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          className="inline-flex min-w-0 items-center gap-2 text-xs text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]"
        >
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />
          )}
          <span className="font-semibold tabular-nums">
            {files.length} {files.length === 1 ? 'file' : 'files'} changed
          </span>
          <span className="font-mono text-[11px] font-medium text-[var(--status-pass)] tabular-nums">
            +{totalAdditions}
          </span>
          <span className="font-mono text-[11px] font-medium text-[var(--status-fail)] tabular-nums">
            -{totalDeletions}
          </span>
        </button>

        <button
          type="button"
          onClick={onReview}
          className="shrink-0 rounded-lg border border-[var(--button-secondary-border)] bg-[var(--button-secondary-bg)] px-3 py-1 text-xs font-medium text-[var(--button-secondary-fg)] transition-colors hover:border-[var(--button-secondary-hover-border)] hover:text-[var(--button-secondary-hover-fg)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]"
        >
          Review
        </button>
      </div>

      {expanded && (
        <ul className="divide-y divide-[var(--review-card-border)]">
          {files.map((file) => {
            const Icon = getFileIcon(file.path);
            return (
              <li
                key={file.path}
                onClick={() => onSelectFile?.(file.path)}
                className={`flex items-center justify-between gap-3 px-4 py-2 text-xs hover:bg-[var(--surface-subtle)] ${
                  onSelectFile ? 'cursor-pointer' : ''
                }`}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <Icon className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />
                  <code
                    title={file.path}
                    className="truncate font-mono text-[11px] text-[var(--text-primary)]"
                  >
                    {shortenPath(file.path)}
                  </code>
                  {file.protectedPath && (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded border border-[var(--status-fail-border)] bg-[var(--status-fail-bg)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--status-fail)]">
                      <ShieldAlert className="h-2.5 w-2.5" />
                      Protegido
                    </span>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-2 font-mono text-[11px] tabular-nums">
                  <span className="text-[var(--status-pass)]">+{file.additions}</span>
                  <span className="text-[var(--status-fail)]">-{file.deletions}</span>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <footer className="flex items-center justify-between border-t border-[var(--review-card-border)] bg-[var(--review-card-footer-bg)] px-4 py-1.5 text-[11px] text-[var(--text-secondary)]">
        <span className="inline-flex items-center gap-1.5 tabular-nums">
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              runningTasksCount > 0
                ? 'bg-[var(--accent-primary)]'
                : 'bg-[var(--status-pass)]'
            }`}
          />
          {footerLabel ??
            (runningTasksCount > 0
              ? `${runningTasksCount} ${runningTasksCount === 1 ? 'task' : 'tasks'} running`
              : 'All checks completed')}
        </span>
        <span className="inline-flex min-w-0 items-center gap-2 font-mono text-[10px]">
          <span className="truncate">branch: {branchName}</span>
          {headSha && (
            <span className="shrink-0 rounded border border-[var(--border-default)] bg-[var(--surface-canvas)] px-1.5 py-0.2 text-[var(--text-primary)] tabular-nums">
              {headSha.slice(0, 7)}
            </span>
          )}
          {prNumber &&
            (prUrl ? (
              <a
                href={prUrl}
                target="_blank"
                rel="noreferrer"
                className="shrink-0 text-[var(--accent-primary)] hover:underline"
              >
                PR #{prNumber}
              </a>
            ) : (
              <span className="shrink-0">PR #{prNumber}</span>
            ))}
        </span>
      </footer>
    </section>
  );
}
