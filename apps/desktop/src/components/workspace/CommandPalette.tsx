import { useEffect, useMemo, useRef, useState } from 'react';
import { CornerDownLeft, Search, X } from 'lucide-react';
import type { InstalledSkillInfo } from '../../lib/desktop-runtime.ts';

export interface PaletteItem {
  id: string;
  group: string;
  label: string;
  hint?: string;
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

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const items = useMemo<PaletteItem[]>(() => {
    const skillItems: PaletteItem[] = skills.map((s) => ({
      id: `skill-${s.id}`,
      group: 'Skills',
      label: s.name,
      hint: s.description.slice(0, 64),
      onSelect: () => onSelectSkill(s),
    }));
    const all = [...quickActions, ...navActions, ...skillItems];
    const needle = query.trim().toLowerCase();
    if (!needle) return all.slice(0, 18);
    return all
      .filter(
        (item) =>
          item.label.toLowerCase().includes(needle) ||
          item.group.toLowerCase().includes(needle) ||
          (item.hint?.toLowerCase().includes(needle) ?? false),
      )
      .slice(0, 18);
  }, [quickActions, navActions, skills, onSelectSkill, query]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-[#101828]/40 px-4 pt-20"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Búsqueda rápida y comandos"
        className="w-full max-w-xl overflow-hidden rounded-2xl border border-[#E6E8F0] bg-white shadow-[0_20px_50px_rgba(16,24,40,0.2)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 border-b border-[#E6E8F0] px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-[#667085]" strokeWidth={1.6} aria-hidden="true" />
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
            placeholder="Ir a vista, skill o acción..."
            className="w-full bg-transparent text-[13.5px] text-[#101828] placeholder-[#667085] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar búsqueda"
            className="rounded-md p-1 text-[#667085] hover:bg-[#F7F8FB] hover:text-[#101828]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto p-2">
          {items.length === 0 ? (
            <div className="px-4 py-8 text-center text-[13px] text-[#667085]">
              Sin resultados para «{query}».
            </div>
          ) : (
            items.map((item, idx) => {
              const selected = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => {
                    item.onSelect();
                    onClose();
                  }}
                  className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left transition-colors ${
                    selected
                      ? 'bg-[#EEF0FF] text-[#101828]'
                      : 'text-[#475467] hover:bg-[#F7F8FB]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-[13px] font-medium text-[#101828]">
                        {item.label}
                      </span>
                      <span className="rounded border border-[#E6E8F0] bg-white px-1.5 py-0.5 text-[10px] text-[#667085]">
                        {item.group}
                      </span>
                    </div>
                    {item.hint && (
                      <div className="truncate text-[11px] text-[#667085]">
                        {item.hint}
                      </div>
                    )}
                  </div>
                  {selected && (
                    <CornerDownLeft className="h-3.5 w-3.5 shrink-0 text-[#635BFF]" aria-hidden="true" />
                  )}
                </button>
              );
            })
          )}
        </div>

        <footer className="flex items-center justify-between border-t border-[#E6E8F0] bg-[#F7F8FB] px-4 py-2 text-[11px] text-[#667085]">
          <span>Navega con ↑ ↓ y confirma con Enter</span>
          <kbd className="rounded border border-[#E6E8F0] bg-white px-1.5 py-0.5 font-mono text-[10px] text-[#475467]">
            Esc
          </kbd>
        </footer>
      </div>
    </div>
  );
}
