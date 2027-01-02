import { useEffect, useMemo, useRef, useState } from 'react';
import { CornerDownLeft, Search, Sparkles, X } from 'lucide-react';
import type { InstalledSkillInfo } from '../../lib/desktop-runtime.ts';

export interface PaletteItem {
  id: string;
  group: string;
  label: string;
  hint?: string;
  shortcut?: string;
  badge?: string;
  onSelect: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  navActions: PaletteItem[];
  quickActions: PaletteItem[];
  skills: InstalledSkillInfo[];
  onSelectSkill: (skill: InstalledSkillInfo) => void;
}

/**
 * Lightweight fuzzy subsequence matcher returning a score (>= 0) or -1 if no match.
 */
function fuzzyScore(needle: string, haystack: string): number {
  const n = needle.toLowerCase();
  const h = haystack.toLowerCase();
  if (!n) return 0;
  const direct = h.indexOf(n);
  if (direct !== -1) {
    return 100 - direct * 0.5 + (direct === 0 ? 40 : 0);
  }
  let score = 0;
  let lastIdx = -1;
  for (let i = 0; i < n.length; i += 1) {
    const idx = h.indexOf(n[i]!, lastIdx + 1);
    if (idx === -1) return -1;
    score += idx === lastIdx + 1 ? 10 : 3;
    lastIdx = idx;
  }
  return score;
}

export function CommandPalette({
  open,
  onClose,
  navActions,
  quickActions,
  skills,
  onSelectSkill,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const items = useMemo<PaletteItem[]>(() => {
    const skillItems: PaletteItem[] = skills.map((s) => ({
      id: `skill-${s.id}`,
      group: 'Skills',
      label: s.name,
      hint: s.description.slice(0, 68),
      onSelect: () => onSelectSkill(s),
    }));
    const all = [...quickActions, ...navActions, ...skillItems];
    const needle = query.trim();
    if (!needle) return all.slice(0, 26);

    return all
      .map((item) => {
        const sLabel = fuzzyScore(needle, item.label);
        const sGroup = fuzzyScore(needle, item.group);
        const sHint = item.hint ? fuzzyScore(needle, item.hint) : -1;
        const best = Math.max(sLabel * 1.4, sGroup * 0.9, sHint * 0.7);
        return { item, score: best };
      })
      .filter((entry) => entry.score >= 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 26)
      .map((entry) => entry.item);
  }, [quickActions, navActions, skills, onSelectSkill, query]);

  useEffect(() => {
    itemRefs.current[activeIndex]?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  if (!open) return null;

  return (
    <div
      className="qtz-modal-backdrop fixed inset-0 z-[75] flex items-start justify-center bg-[#070B0A]/65 px-4 pt-[11vh] backdrop-blur-md"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command Palette Universal"
        className="qtz-modal-panel w-full max-w-2xl overflow-hidden rounded-2xl border border-[#10B981]/35 bg-[#070B0A]/95 text-[#F8FAFC] shadow-[0_28px_80px_rgba(0,0,0,0.65)] backdrop-blur-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="h-[2px] w-full bg-gradient-to-r from-[#10B981] via-[#D4AF37] to-[#06B6D4]" />

        <div className="flex items-center gap-3 border-b border-white/10 px-4 py-3.5">
          <Search className="h-4 w-4 shrink-0 text-[#10B981]" strokeWidth={1.8} aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveIndex((prev) =>
                  items.length === 0 ? 0 : (prev + 1) % items.length,
                );
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIndex((prev) =>
                  items.length === 0 ? 0 : (prev - 1 + items.length) % items.length,
                );
              } else if (e.key === 'Enter' && items[activeIndex]) {
                e.preventDefault();
                items[activeIndex].onSelect();
                onClose();
              }
            }}
            placeholder="Escribe un comando, modo, sección de Settings o skill..."
            className="w-full bg-transparent text-[14px] text-[#F8FAFC] placeholder-[#6C857E] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar Command Palette"
            className="rounded-lg p-1 text-[#9DB2AC] transition-colors hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="max-h-[380px] overflow-y-auto p-2">
          {items.length === 0 ? (
            <div className="px-4 py-10 text-center text-[13px] text-[#9DB2AC]">
              Sin resultados para «{query}».
            </div>
          ) : (
            items.map((item, idx) => {
              const selected = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  ref={(el) => {
                    itemRefs.current[idx] = el;
                  }}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => {
                    item.onSelect();
                    onClose();
                  }}
                  className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${
                    selected
                      ? 'border border-[#10B981]/35 bg-[#10B981]/14 text-[#F8FAFC]'
                      : 'border border-transparent text-[#CBD5E1] hover:bg-white/5'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      {selected && (
                        <Sparkles className="h-3 w-3 shrink-0 text-[#D4AF37]" aria-hidden="true" />
                      )}
                      <span className="truncate text-[13px] font-medium text-[#F8FAFC]">
                        {item.label}
                      </span>
                      <span className="shrink-0 rounded-full border border-white/10 bg-white/5 px-1.5 py-0.5 font-mono text-[9.5px] text-[#9DB2AC]">
                        {item.group}
                      </span>
                      {item.badge && (
                        <span className="shrink-0 rounded-full border border-[#D4AF37]/40 bg-[#D4AF37]/15 px-1.5 py-0.5 font-mono text-[9.5px] text-[#FCD34D]">
                          {item.badge}
                        </span>
                      )}
                    </div>
                    {item.hint && (
                      <div className="mt-0.5 truncate text-[11px] text-[#9DB2AC]">
                        {item.hint}
                      </div>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {item.shortcut && (
                      <kbd className="rounded border border-white/15 bg-white/5 px-1.5 py-0.5 font-mono text-[10px] text-[#D7E3DF]">
                        {item.shortcut}
                      </kbd>
                    )}
                    {selected && (
                      <CornerDownLeft className="h-3.5 w-3.5 text-[#10B981]" aria-hidden="true" />
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>

        <footer className="flex items-center justify-between border-t border-white/10 bg-[#0C1412] px-4 py-2 text-[11px] text-[#9DB2AC]">
          <span>↑ ↓ navegar · Enter ejecutar · búsqueda fuzzy</span>
          <div className="flex items-center gap-2">
            <span className="font-mono text-[10px] text-[#D4AF37]">Obsidiana Pro</span>
            <kbd className="rounded border border-white/15 bg-white/5 px-1.5 py-0.5 font-mono text-[10px] text-[#D7E3DF]">
              Esc
            </kbd>
          </div>
        </footer>
      </div>
    </div>
  );
}
