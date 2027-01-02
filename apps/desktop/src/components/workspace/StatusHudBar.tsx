import {
  Activity,
  Command,
  DollarSign,
  History,
  Sparkles,
  Zap,
} from 'lucide-react';
import {
  EXPERIENCE_MODE_META,
  type ExperienceMode,
} from '../../lib/settings-store.ts';
import type { BackendHealthState } from '../../modules/OverviewModule.tsx';

interface StatusHudBarProps {
  experienceMode: ExperienceMode;
  onCycleMode: () => void;
  healthState: BackendHealthState;
  healthLatencyMs: number | null;
  storeMode?: string | null;
  sessionTokens: number;
  sessionCostUsd: number;
  checkpointCount: number;
  appVersion: string;
  onOpenPalette: () => void;
  onOpenTimeMachine: () => void;
  onRefreshHealth: () => void;
}

export function StatusHudBar({
  experienceMode,
  onCycleMode,
  healthState,
  healthLatencyMs,
  storeMode,
  sessionTokens,
  sessionCostUsd,
  checkpointCount,
  appVersion,
  onOpenPalette,
  onOpenTimeMachine,
  onRefreshHealth,
}: StatusHudBarProps) {
  const modeMeta = EXPERIENCE_MODE_META[experienceMode];

  const dotClass =
    healthState === 'live'
      ? 'bg-[#10B981]'
      : healthState === 'sleeping' || healthState === 'checking'
        ? 'bg-[#F59E0B] animate-pulse'
        : 'bg-[#F43F5E]';

  const statusText =
    healthState === 'live'
      ? `Render Live${storeMode === 'postgres' ? ' · Aiven' : ''}`
      : healthState === 'sleeping'
        ? 'Render Sleeping'
        : healthState === 'checking'
          ? 'Verificando...'
          : 'API sin conexión';

  return (
    <footer
      aria-label="HUD de estado y telemetría"
      className="flex h-7 shrink-0 items-center justify-between gap-3 border-t border-[#10B981]/25 bg-[#070B0A] px-3 font-mono text-[10.5px] text-[#9DB2AC]"
    >
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          onClick={onCycleMode}
          title="Clic para cambiar modo adaptativo"
          className="inline-flex items-center gap-1.5 rounded px-1.5 py-0.5 transition-colors hover:bg-white/10"
          style={{ color: modeMeta.accentHex }}
        >
          <Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span className="font-semibold">
            {modeMeta.label}
          </span>
        </button>

        <span className="h-3 w-px bg-white/15" aria-hidden="true" />

        <button
          type="button"
          onClick={onRefreshHealth}
          title="Verificar conexión y latencia"
          className="inline-flex items-center gap-1.5 rounded px-1.5 py-0.5 transition-colors hover:bg-white/10 hover:text-[#F8FAFC]"
        >
          <span className={`h-1.5 w-1.5 rounded-full ${dotClass}`} aria-hidden="true" />
          <span className="truncate">{statusText}</span>
          {experienceMode !== 'beginner' && healthLatencyMs !== null && (
            <span className="text-[#06B6D4] tabular-nums">{healthLatencyMs}ms</span>
          )}
        </button>

        {experienceMode !== 'beginner' && (
          <>
            <span className="hidden h-3 w-px bg-white/15 sm:block" aria-hidden="true" />
            <button
              type="button"
              onClick={onOpenTimeMachine}
              title="Abrir historial de checkpoints (Time Machine)"
              className="hidden items-center gap-1 rounded px-1.5 py-0.5 transition-colors hover:bg-white/10 hover:text-[#FCD34D] sm:inline-flex"
            >
              <History className="h-3 w-3 text-[#D4AF37]" aria-hidden="true" />
              <span className="tabular-nums">{checkpointCount} cp</span>
            </button>
          </>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-3">
        {experienceMode !== 'beginner' && (
          <>
            <div
              className="hidden items-center gap-1 text-[#D7E3DF] md:flex"
              title="Tokens estimados de la sesión actual"
            >
              <Zap className="h-3 w-3 text-[#10B981]" aria-hidden="true" />
              <span className="tabular-nums">
                {sessionTokens.toLocaleString('en-US')} tok
              </span>
            </div>
            <div
              className="hidden items-center gap-0.5 text-[#FCD34D] md:flex"
              title="Costo FinOps estimado de la sesión (USD)"
            >
              <DollarSign className="h-3 w-3" aria-hidden="true" />
              <span className="tabular-nums">
                {sessionCostUsd.toFixed(4)}
              </span>
            </div>
          </>
        )}

        {experienceMode === 'expert' && (
          <div className="hidden items-center gap-1 text-[#06B6D4] lg:flex">
            <Activity className="h-3 w-3" aria-hidden="true" />
            <span>FinOps Live</span>
          </div>
        )}

        <span className="hidden text-[#6C857E] sm:inline">v{appVersion}</span>

        <button
          type="button"
          onClick={onOpenPalette}
          className="inline-flex items-center gap-1 rounded border border-[#10B981]/35 bg-[#10B981]/10 px-1.5 py-0.5 text-[#34D399] transition-colors hover:bg-[#10B981]/20"
        >
          <Command className="h-2.5 w-2.5" aria-hidden="true" />
          <span>Ctrl+K</span>
        </button>
      </div>
    </footer>
  );
}
