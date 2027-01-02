import { useState } from 'react';
import { Check, Compass, Cpu, Sparkles } from 'lucide-react';
import { QuetzalcoatlLogo } from '../brand/BrandMarks.tsx';
import {
  EXPERIENCE_MODE_META,
  type ExperienceMode,
} from '../../lib/settings-store.ts';

interface ExperienceOnboardingModalProps {
  open: boolean;
  initialMode: ExperienceMode;
  onComplete: (mode: ExperienceMode) => void;
}

const MODE_ICONS: Record<ExperienceMode, typeof Sparkles> = {
  beginner: Compass,
  intermediate: Sparkles,
  expert: Cpu,
};

const MODES_ORDER: ExperienceMode[] = ['beginner', 'intermediate', 'expert'];

export function ExperienceOnboardingModal({
  open,
  initialMode,
  onComplete,
}: ExperienceOnboardingModalProps) {
  const [selected, setSelected] = useState<ExperienceMode>(initialMode);

  if (!open) return null;

  return (
    <div
      className="qtz-modal-backdrop fixed inset-0 z-[80] flex items-center justify-center bg-[#070B0A]/80 p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label="Bienvenido a Quetzalcóatl v0.3.0 Obsidiana Pro"
    >
      <div className="qtz-modal-panel relative w-full max-w-4xl overflow-hidden rounded-2xl border border-[#10B981]/35 bg-[#070B0A] text-[#F8FAFC] shadow-[0_32px_90px_rgba(0,0,0,0.65)]">
        {/* Top Neo-Aztec accent gradient */}
        <div className="h-1 w-full bg-gradient-to-r from-[#10B981] via-[#D4AF37] to-[#06B6D4]" />

        <div className="px-7 pt-7 pb-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[#D4AF37]/40 bg-[#0D1715]">
                <QuetzalcoatlLogo className="h-8 w-8" variant="dark" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-[20px] font-medium tracking-wide text-[#F8FAFC]">
                    Quetzalcóatl Obsidiana Pro
                  </h2>
                  <span className="rounded-full border border-[#D4AF37]/50 bg-[#D4AF37]/15 px-2.5 py-0.5 font-mono text-[10.5px] font-semibold text-[#FCD34D]">
                    v0.3.0
                  </span>
                </div>
                <p className="mt-0.5 text-[13px] text-[#9DB2AC]">
                  Elige cómo quieres experimentar tu espacio de trabajo. Puedes cambiarlo en cualquier momento desde la barra superior o con <kbd className="rounded border border-white/15 bg-white/5 px-1.5 py-0.5 font-mono text-[10.5px] text-[#F8FAFC]">Ctrl+K</kbd>.
                </p>
              </div>
            </div>
          </div>

          <div className="mt-6 grid gap-3.5 md:grid-cols-3">
            {MODES_ORDER.map((modeId) => {
              const meta = EXPERIENCE_MODE_META[modeId];
              const Icon = MODE_ICONS[modeId];
              const active = selected === modeId;
              return (
                <button
                  key={modeId}
                  type="button"
                  onClick={() => setSelected(modeId)}
                  className={`group flex h-full flex-col rounded-2xl border p-4 text-left transition-all ${
                    active
                      ? 'border-[#10B981] bg-[#0E1E1A] shadow-[0_0_0_1px_rgba(16,185,129,0.35),0_14px_34px_rgba(16,185,129,0.14)]'
                      : 'border-white/10 bg-[#0C1412] hover:border-[#D4AF37]/50 hover:bg-[#101C19]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span
                      className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-white/5"
                      style={{ color: meta.accentHex }}
                    >
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <span
                      className="rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold"
                      style={{
                        color: meta.accentHex,
                        backgroundColor: `${meta.accentHex}22`,
                        border: `1px solid ${meta.accentHex}55`,
                      }}
                    >
                      {meta.badge}
                    </span>
                  </div>

                  <div className="mt-3.5">
                    <div className="flex items-baseline gap-2">
                      <span className="text-[15.5px] font-medium text-[#F8FAFC]">
                        {meta.label}
                      </span>
                      <span className="text-[11.5px] text-[#9DB2AC]">
                        · {meta.shortLabel}
                      </span>
                    </div>
                    <p className="mt-1 text-[12px] leading-relaxed text-[#9DB2AC]">
                      {meta.subtitle}
                    </p>
                  </div>

                  <ul className="mt-4 space-y-2 border-t border-white/10 pt-3">
                    {meta.features.map((feat) => (
                      <li
                        key={feat}
                        className="flex items-start gap-2 text-[11.5px] text-[#D7E3DF]"
                      >
                        <Check
                          className="mt-0.5 h-3.5 w-3.5 shrink-0"
                          style={{ color: meta.accentHex }}
                          aria-hidden="true"
                        />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </button>
              );
            })}
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-4">
            <span className="text-[11.5px] text-[#9DB2AC]">
              Modo seleccionado:{' '}
              <strong className="text-[#F8FAFC]">
                {EXPERIENCE_MODE_META[selected].label} ({EXPERIENCE_MODE_META[selected].shortLabel})
              </strong>
            </span>
            <button
              type="button"
              onClick={() => onComplete(selected)}
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#10B981] px-5 text-[13px] font-semibold text-[#070B0A] transition-colors hover:bg-[#34D399]"
            >
              Comenzar en Quetzalcóatl v0.3.0
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
