import { useCallback, useEffect, useState } from 'react';

export type CheckpointImpact = 'low' | 'medium' | 'high';
export type CheckpointStatus = 'active' | 'restored';

export interface CheckpointRecord {
  id: string;
  timestamp: string;
  title: string;
  summary: string;
  targetPath: string;
  beforeContent: string;
  afterContent: string;
  actionKind: 'diff' | 'tool' | 'extension' | 'manual';
  impact: CheckpointImpact;
  status: CheckpointStatus;
}

export interface DiffLineEntry {
  type: 'ctx' | 'add' | 'del';
  text: string;
  oldLine?: number;
  newLine?: number;
}

const STORAGE_KEY = 'qtz_checkpoints_v1';
const MAX_CHECKPOINTS = 60;
const CHECKPOINT_EVENT = 'qtz:checkpoints-updated';

function readCheckpoints(): CheckpointRecord[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as CheckpointRecord[]) : [];
  } catch {
    return [];
  }
}

function writeCheckpoints(records: CheckpointRecord[]): void {
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(records.slice(0, MAX_CHECKPOINTS)),
    );
    window.dispatchEvent(new CustomEvent(CHECKPOINT_EVENT));
  } catch {
    // ignore storage errors
  }
}

export function createCheckpointSync(
  input: Omit<CheckpointRecord, 'id' | 'timestamp' | 'status'>,
): CheckpointRecord {
  const record: CheckpointRecord = {
    ...input,
    id: `cp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    status: 'active',
  };
  const next = [record, ...readCheckpoints()].slice(0, MAX_CHECKPOINTS);
  writeCheckpoints(next);
  return record;
}

export function useCheckpoints() {
  const [checkpoints, setCheckpoints] = useState<CheckpointRecord[]>(() =>
    readCheckpoints(),
  );

  useEffect(() => {
    const sync = () => setCheckpoints(readCheckpoints());
    window.addEventListener(CHECKPOINT_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(CHECKPOINT_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const createCheckpoint = useCallback(
    (input: Omit<CheckpointRecord, 'id' | 'timestamp' | 'status'>) => {
      const rec = createCheckpointSync(input);
      setCheckpoints(readCheckpoints());
      return rec;
    },
    [],
  );

  const restoreCheckpoint = useCallback((id: string): CheckpointRecord | null => {
    const current = readCheckpoints();
    const target = current.find((c) => c.id === id) ?? null;
    if (!target) return null;
    const next = current.map((c) =>
      c.id === id ? { ...c, status: 'restored' as const } : c,
    );
    writeCheckpoints(next);
    setCheckpoints(next);
    window.dispatchEvent(
      new CustomEvent('qtz:checkpoint-restored', { detail: target }),
    );
    return target;
  }, []);

  const deleteCheckpoint = useCallback((id: string) => {
    const next = readCheckpoints().filter((c) => c.id !== id);
    writeCheckpoints(next);
    setCheckpoints(next);
  }, []);

  const clearCheckpoints = useCallback(() => {
    writeCheckpoints([]);
    setCheckpoints([]);
  }, []);

  return {
    checkpoints,
    createCheckpoint,
    restoreCheckpoint,
    deleteCheckpoint,
    clearCheckpoints,
  };
}

/**
 * Computes a clean line-by-line diff (LCS for moderate inputs, linear fallback for huge files).
 */
export function computeLineDiff(before: string, after: string): DiffLineEntry[] {
  const a = before.length === 0 ? [] : before.replace(/\r\n/g, '\n').split('\n');
  const b = after.length === 0 ? [] : after.replace(/\r\n/g, '\n').split('\n');

  if (a.length === 0 && b.length === 0) return [];
  if (a.length * b.length > 40_000) {
    const fallback: DiffLineEntry[] = [];
    const maxLen = Math.max(a.length, b.length);
    for (let i = 0; i < maxLen; i += 1) {
      if (a[i] === b[i] && a[i] !== undefined) {
        fallback.push({ type: 'ctx', text: a[i] ?? '', oldLine: i + 1, newLine: i + 1 });
      } else {
        if (a[i] !== undefined) fallback.push({ type: 'del', text: a[i] ?? '', oldLine: i + 1 });
        if (b[i] !== undefined) fallback.push({ type: 'add', text: b[i] ?? '', newLine: i + 1 });
      }
    }
    return fallback;
  }

  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () =>
    new Array<number>(n + 1).fill(0),
  );

  for (let i = m - 1; i >= 0; i -= 1) {
    for (let j = n - 1; j >= 0; j -= 1) {
      if (a[i] === b[j]) {
        dp[i]![j] = (dp[i + 1]?.[j + 1] ?? 0) + 1;
      } else {
        dp[i]![j] = Math.max(dp[i + 1]?.[j] ?? 0, dp[i]?.[j + 1] ?? 0);
      }
    }
  }

  const result: DiffLineEntry[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      result.push({ type: 'ctx', text: a[i] ?? '', oldLine: i + 1, newLine: j + 1 });
      i += 1;
      j += 1;
    } else if ((dp[i + 1]?.[j] ?? 0) >= (dp[i]?.[j + 1] ?? 0)) {
      result.push({ type: 'del', text: a[i] ?? '', oldLine: i + 1 });
      i += 1;
    } else {
      result.push({ type: 'add', text: b[j] ?? '', newLine: j + 1 });
      j += 1;
    }
  }
  while (i < m) {
    result.push({ type: 'del', text: a[i] ?? '', oldLine: i + 1 });
    i += 1;
  }
  while (j < n) {
    result.push({ type: 'add', text: b[j] ?? '', newLine: j + 1 });
    j += 1;
  }
  return result;
}

export function parseUnifiedDiff(raw: string): {
  before: string;
  after: string;
  entries: DiffLineEntry[];
  filePath?: string;
} {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const beforeLines: string[] = [];
  const afterLines: string[] = [];
  const entries: DiffLineEntry[] = [];
  let oldLn = 1;
  let newLn = 1;
  let filePath: string | undefined;

  for (const line of lines) {
    if (line.startsWith('+++ ')) {
      filePath = line.slice(4).replace(/^b\//, '').trim();
      continue;
    }
    if (line.startsWith('--- ') || line.startsWith('@@') || line.startsWith('diff --git') || line.startsWith('index ')) {
      continue;
    }
    if (line.startsWith('+')) {
      const text = line.slice(1);
      afterLines.push(text);
      entries.push({ type: 'add', text, newLine: newLn });
      newLn += 1;
    } else if (line.startsWith('-')) {
      const text = line.slice(1);
      beforeLines.push(text);
      entries.push({ type: 'del', text, oldLine: oldLn });
      oldLn += 1;
    } else {
      const text = line.startsWith(' ') ? line.slice(1) : line;
      beforeLines.push(text);
      afterLines.push(text);
      entries.push({ type: 'ctx', text, oldLine: oldLn, newLine: newLn });
      oldLn += 1;
      newLn += 1;
    }
  }

  return {
    before: beforeLines.join('\n'),
    after: afterLines.join('\n'),
    entries,
    filePath,
  };
}
