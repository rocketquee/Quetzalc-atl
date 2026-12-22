import { ChevronDown, ChevronRight, Loader2 } from 'lucide-react';

interface ActivityHeaderProps {
  elapsedLabel: string;
  completedSteps: number;
  totalSteps: number;
  isRunning?: boolean;
  expanded: boolean;
  onToggle: () => void;
}

export function ActivityHeader({
  elapsedLabel,
  completedSteps,
  totalSteps,
  isRunning = false,
  expanded,
  onToggle,
}: ActivityHeaderProps) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={expanded}
      className="group inline-flex items-center gap-2 rounded-lg px-2 py-1 text-xs transition-colors hover:bg-[var(--surface-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]"
    >
      {isRunning ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent-primary)]" />
      ) : (
        <span className="h-2 w-2 rounded-full bg-[var(--status-pass)]" />
      )}
      <span className="font-medium text-[var(--activity-header-accent)] tabular-nums">
        Worked for {elapsedLabel}
      </span>
      <ChevronRight className="h-3.5 w-3.5 text-[var(--text-muted)]" />
      <span className="text-[var(--activity-header-fg)] tabular-nums">
        {completedSteps}/{totalSteps} steps
      </span>
      {expanded ? (
        <ChevronDown className="h-3.5 w-3.5 text-[var(--text-muted)] transition-transform" />
      ) : (
        <ChevronRight className="h-3.5 w-3.5 text-[var(--text-muted)] transition-transform" />
      )}
    </button>
  );
}
