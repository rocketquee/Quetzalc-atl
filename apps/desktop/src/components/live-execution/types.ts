export type ExecutionStepStatus = 'done' | 'in_progress' | 'paused' | 'pending';

export interface LiveExecutionStep {
  id: string;
  label: string;
  detail?: string;
  status: ExecutionStepStatus;
}

export interface ChangeSetFileStat {
  path: string;
  additions: number;
  deletions: number;
  protectedPath?: boolean;
}
