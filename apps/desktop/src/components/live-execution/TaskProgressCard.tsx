import { CheckCircle2, Circle, Loader2, PauseCircle } from 'lucide-react';
import type { LiveExecutionStep } from './types.ts';

interface TaskProgressCardProps {
  title?: string;
  steps: LiveExecutionStep[];
}

export function TaskProgressCard({ title, steps }: TaskProgressCardProps) {
  return (
    <section className="overflow-hidden rounded-xl border border-[var(--progress-card-border)] bg-[var(--progress-card-bg)]">
      {title && (
        <header className="border-b border-[var(--progress-card-border)] px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
          {title}
        </header>
      )}
      <ul className="divide-y divide-[var(--progress-card-border)]">
        {steps.map((step) => {
          const isActive = step.status === 'in_progress' || step.status === 'paused';
          return (
            <li
              key={step.id}
              className={`flex items-center justify-between gap-3 px-4 py-2.5 text-xs ${
                isActive ? 'bg-[var(--progress-row-active-bg)]' : ''
              }`}
            >
              <div className="flex min-w-0 items-center gap-2.5">
                {step.status === 'done' && (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--status-pass)]" />
                )}
                {step.status === 'in_progress' && (
                  <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full ring-2 ring-[var(--accent-border)]">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent-primary)]" />
                  </span>
                )}
                {step.status === 'paused' && (
                  <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full ring-2 ring-[var(--status-warn-border)]">
                    <PauseCircle className="h-3.5 w-3.5 text-[var(--status-warn)]" />
                  </span>
                )}
                {step.status === 'pending' && (
                  <Circle className="h-4 w-4 shrink-0 text-[var(--border-muted)]" />
                )}
                <span
                  className={`truncate ${
                    step.status === 'pending'
                      ? 'text-[var(--text-secondary)]'
                      : 'font-medium text-[var(--text-primary)]'
                  }`}
                >
                  {step.label}
                </span>
              </div>
              {step.detail && (
                <span className="shrink-0 font-mono text-[11px] text-[var(--text-secondary)]">
                  {step.detail}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
