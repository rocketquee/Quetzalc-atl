import { useMemo, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight, Minus, Plus } from 'lucide-react';
import {
  ACCENT_PRESETS,
  MONO_FONT_STACKS,
  UI_FONT_STACKS,
  type AppSettings,
} from '../../lib/settings-store.ts';
import { highlightCodeLines } from '../../lib/syntax.ts';

export function SettingSectionHeader({
  title,
  description,
  badge,
}: {
  title: string;
  description: string;
  badge?: string;
}) {
  return (
    <div className="mb-5 border-b border-[#e2e8f0] pb-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-display text-[19px] font-medium tracking-tight text-[#1e293b]">
          {title}
        </h2>
        {badge && (
          <span className="rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--accent-primary)]">
            {badge}
          </span>
        )}
      </div>
      <p className="mt-1 text-[13px] text-[#64748b]">{description}</p>
    </div>
  );
}

export function SettingGroupTitle({ children }: { children: ReactNode }) {
  return (
    <h3 className="mb-2 mt-5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#64748b] first:mt-0">
      {children}
    </h3>
  );
}

export function SettingRow({
  label,
  description,
  highlight = false,
  children,
}: {
  label: string;
  description?: string;
  highlight?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-4 rounded-xl border px-3.5 py-2.5 transition-colors ${
        highlight
          ? 'border-[#f59e0b]/60 bg-[#fffbeb]/80'
          : 'border-transparent hover:border-[#e2e8f0] hover:bg-[#f8fafc]/80'
      }`}
    >
      <div className="min-w-[200px] flex-1">
        <div className="text-[13px] font-medium text-[#1e293b]">{label}</div>
        {description && (
          <div className="mt-0.5 text-[11.5px] leading-snug text-[#64748b]">
            {description}
          </div>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2">{children}</div>
    </div>
  );
}

export function SegmentedPills<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: Array<{ id: T; label: string }>;
  onChange: (next: T) => void;
}) {
  return (
    <div className="inline-flex rounded-xl border border-[#e2e8f0] bg-[#f1f5f9]/85 p-0.5">
      {options.map((opt) => {
        const active = value === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            onClick={() => onChange(opt.id)}
            className={`rounded-[9px] px-3 py-1 text-[12px] font-medium transition-all duration-150 ${
              active
                ? 'bg-white text-[var(--accent-primary)] shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
                : 'text-[#64748b] hover:text-[#1e293b]'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

export function ToggleSwitch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-[22px] w-10 shrink-0 items-center rounded-full transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] ${
        checked ? 'bg-[var(--accent-primary)]' : 'bg-[#cbd5e1]'
      }`}
    >
      <span
        className={`inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform duration-150 ${
          checked ? 'translate-x-[21px]' : 'translate-x-[3px]'
        }`}
      />
    </button>
  );
}

export function FineSlider({
  value,
  min,
  max,
  step,
  unit = '',
  format,
  onChange,
}: {
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  format?: (v: number) => string;
  onChange: (next: number) => void;
}) {
  const clamp = (v: number) =>
    Number(Math.min(max, Math.max(min, v)).toFixed(3));
  const label = format ? format(value) : `${value}${unit}`;
  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={() => onChange(clamp(value - step))}
        aria-label="Disminuir"
        className="flex h-6 w-6 items-center justify-center rounded-md border border-[#e2e8f0] bg-white text-[#64748b] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)]"
      >
        <Minus className="h-3 w-3" />
      </button>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(clamp(Number(e.target.value)))}
        className="h-1.5 w-28 cursor-pointer accent-[var(--accent-primary)]"
      />
      <button
        type="button"
        onClick={() => onChange(clamp(value + step))}
        aria-label="Incrementar"
        className="flex h-6 w-6 items-center justify-center rounded-md border border-[#e2e8f0] bg-white text-[#64748b] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)]"
      >
        <Plus className="h-3 w-3" />
      </button>
      <span className="w-14 text-right font-mono text-[11.5px] font-medium text-[#1e293b] tabular-nums">
        {label}
      </span>
    </div>
  );
}

export function SelectableCard({
  active,
  title,
  description,
  icon,
  badge,
  onClick,
}: {
  active: boolean;
  title: string;
  description: string;
  icon: ReactNode;
  badge?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex flex-col items-start gap-2 rounded-xl border p-3.5 text-left transition-all duration-150 ${
        active
          ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] shadow-[0_0_0_1px_var(--accent-primary)]'
          : 'border-[#e2e8f0] bg-white hover:border-[#cbd5e1] hover:bg-[#f8fafc]'
      }`}
    >
      <div className="flex w-full items-center justify-between gap-2">
        <span
          className={`flex h-8 w-8 items-center justify-center rounded-lg ${
            active
              ? 'bg-[var(--accent-primary)] text-white'
              : 'bg-[#f1f5f9] text-[#475569]'
          }`}
        >
          {icon}
        </span>
        {(badge || active) && (
          <span
            className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
              active
                ? 'bg-[var(--accent-primary)] text-white'
                : 'bg-[#f1f5f9] text-[#475569]'
            }`}
          >
            {active ? 'Activo' : badge}
          </span>
        )}
      </div>
      <div>
        <div className="text-[13px] font-medium text-[#1e293b]">{title}</div>
        <div className="mt-0.5 text-[11.5px] leading-snug text-[#64748b]">
          {description}
        </div>
      </div>
    </button>
  );
}

export function AdvancedAccordion({
  title = 'Configuración avanzada',
  defaultOpen = false,
  children,
}: {
  title?: string;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="mt-4 overflow-hidden rounded-xl border border-[#e2e8f0] bg-[#f8fafc]/60">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-[12.5px] font-medium text-[#475569] transition-colors hover:bg-[#f1f5f9] hover:text-[#1e293b]"
      >
        <span>{title}</span>
        {open ? (
          <ChevronDown className="h-4 w-4 text-[#64748b]" />
        ) : (
          <ChevronRight className="h-4 w-4 text-[#64748b]" />
        )}
      </button>
      {open && (
        <div className="space-y-1 border-t border-[#e2e8f0] bg-white p-2">
          {children}
        </div>
      )}
    </div>
  );
}

export function ChatAppearancePreview({ settings }: { settings: AppSettings }) {
  const accent = ACCENT_PRESETS[settings.accentPreset] ?? ACCENT_PRESETS.emerald;
  const uiFont = UI_FONT_STACKS[settings.uiFont] ?? UI_FONT_STACKS.bahnschrift;
  const isDark = settings.theme === 'dark';

  return (
    <div
      className={`mb-5 overflow-hidden rounded-2xl border p-4 transition-colors ${
        isDark
          ? 'border-white/10 bg-[#0f171e] text-[#e2e8f0]'
          : 'border-[#e2e8f0] bg-[#f8fafc] text-[#1e293b]'
      }`}
      style={{
        fontFamily: uiFont.stack,
        fontWeight: uiFont.weight,
        fontVariationSettings: `"wght" ${uiFont.varWeight}, "wdth" 100`,
        WebkitFontSmoothing:
          settings.fontSmoothing === 'subpixel' ? 'subpixel-antialiased' : 'antialiased',
      }}
    >
      <div className="mb-2.5 flex items-center justify-between text-[10.5px] uppercase tracking-wider text-[#64748b]">
        <span>Vista previa en vivo</span>
        <span className="font-mono">
          {uiFont.label} · {settings.fontSizePx}px · lh {settings.lineHeight}
        </span>
      </div>
      <div className="space-y-2.5">
        <div className="flex justify-end">
          <div
            className="max-w-[78%] rounded-2xl px-3.5 py-2 text-white"
            style={{
              backgroundColor: accent.primary,
              fontSize: `${settings.fontSizePx}px`,
              lineHeight: settings.lineHeight,
            }}
          >
            Resume los cambios del sprint en 2 puntos.
          </div>
        </div>
        <div className="flex justify-start">
          <div
            className={`max-w-[84%] rounded-2xl border px-3.5 py-2 ${
              isDark
                ? 'border-white/10 bg-[#16212a] text-[#e2e8f0]'
                : 'border-[#e2e8f0] bg-white text-[#1e293b]'
            }`}
            style={{
              fontSize: `${settings.fontSizePx}px`,
              lineHeight: settings.lineHeight,
            }}
          >
            Listo: se endureció el auto-updater de Tauri v2 y se activó el inspector de código con resaltado suave.
          </div>
        </div>
      </div>
    </div>
  );
}

const SAMPLE_TS_CODE = `// Ejemplo de vista previa en vivo
export async function syncWorkspace(id: string): Promise<number> {
  const res = await fetch(\`/api/workspaces/\${id}/health\`);
  if (!res.ok) throw new Error(\`HTTP \${res.status}\`);
  const data = (await res.json()) as { count: number };
  return data.count ?? 0;
}`;

export function CodeEditorPreview({ settings }: { settings: AppSettings }) {
  const mono = MONO_FONT_STACKS[settings.monoFont] ?? MONO_FONT_STACKS.jetbrains;
  const lines = useMemo(
    () => highlightCodeLines(SAMPLE_TS_CODE, 'typescript'),
    [],
  );
  const isDarkCode =
    settings.syntaxTheme === 'one_dark' ||
    settings.syntaxTheme === 'dracula' ||
    settings.syntaxTheme === 'monokai';

  return (
    <div
      data-syntax-theme={settings.syntaxTheme}
      className={`mb-5 overflow-hidden rounded-2xl border ${
        isDarkCode ? 'border-white/15 bg-[#1e222a]' : 'border-[#e2e8f0] bg-white'
      }`}
    >
      <div
        className={`flex items-center justify-between border-b px-3.5 py-1.5 text-[11px] ${
          isDarkCode
            ? 'border-white/10 bg-black/25 text-[#94a3b8]'
            : 'border-[#e2e8f0] bg-[#f8fafc] text-[#64748b]'
        }`}
      >
        <span className="font-mono font-medium">syncWorkspace.ts</span>
        <span className="font-mono text-[10px]">
          {mono.label} · tab {settings.tabSize}
        </span>
      </div>
      <div className="qtz-hljs overflow-x-auto p-3">
        <table
          className="w-full border-collapse text-[12px] leading-[1.6]"
          style={{
            fontFamily: mono.stack,
            fontVariantLigatures: settings.fontLigatures ? 'normal' : 'none',
            tabSize: settings.tabSize,
          }}
        >
          <tbody>
            {lines.map((html, idx) => (
              <tr key={idx}>
                {settings.lineNumbers && (
                  <td className="w-8 select-none pr-3 text-right align-top text-[10.5px] text-[#94a3b8] tabular-nums">
                    {idx + 1}
                  </td>
                )}
                <td
                  className={
                    settings.wordWrap ? 'whitespace-pre-wrap break-words' : 'whitespace-pre'
                  }
                >
                  <span dangerouslySetInnerHTML={{ __html: html || '&nbsp;' }} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
