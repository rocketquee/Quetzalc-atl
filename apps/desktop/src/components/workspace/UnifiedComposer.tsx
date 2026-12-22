import { useState } from 'react';
import { AtSign, Image as ImageIcon, Send, Slash } from 'lucide-react';
import type { AIProvider } from '@quetzalcoatl/contracts';
import type { ProviderInfo } from '../../lib/api.ts';

interface UnifiedComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  placeholder?: string;
  disabled?: boolean;
  providers: ProviderInfo[];
  provider: AIProvider;
  modelId: string;
  onProviderChange: (provider: AIProvider) => void;
  onModelChange: (modelId: string) => void;
  contextLabel?: string;
  imageMode?: boolean;
  onToggleImageMode?: () => void;
}

const AT_MENTIONS = [
  '@CONTEXT.md',
  '@packages/crypto',
  '@apps/api',
  '@.github/workflows/ci.yml',
];

const SLASH_COMMANDS = [
  { cmd: '/audit', desc: 'Auditar ChangeSet' },
  { cmd: '/preflight', desc: 'Revisar rutas protegidas' },
  { cmd: '/changeset', desc: 'Proponer rama ai/<id>' },
  { cmd: '/research', desc: 'Registrar hallazgo ADR' },
  { cmd: '/imagen', desc: 'Generar imagen IA' },
];

export function UnifiedComposer({
  value,
  onChange,
  onSubmit,
  placeholder = 'Escribe un mensaje, usa @ para adjuntar contexto o / para comandos…',
  disabled = false,
  providers,
  provider,
  modelId,
  onProviderChange,
  onModelChange,
  contextLabel = 'CONTEXT.md',
  imageMode = false,
  onToggleImageMode,
}: UnifiedComposerProps) {
  const [menuMode, setMenuMode] = useState<'none' | 'at' | 'slash'>('none');
  const currentInfo = providers.find((p) => p.id === provider) ?? providers[0];

  function insertToken(token: string) {
    const sep = value.length > 0 && !value.endsWith(' ') ? ' ' : '';
    onChange(`${value}${sep}${token} `);
    setMenuMode('none');
  }

  return (
    <div className="relative">
      {menuMode === 'at' && (
        <div className="mb-1.5 flex flex-wrap items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--surface-canvas)] p-2">
          <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
            Adjuntar contexto:
          </span>
          {AT_MENTIONS.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => insertToken(item)}
              className="rounded-md border border-[var(--border-default)] bg-[var(--surface-subtle)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-primary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)]"
            >
              {item}
            </button>
          ))}
        </div>
      )}

      {menuMode === 'slash' && (
        <div className="mb-1.5 flex flex-wrap items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--surface-canvas)] p-2">
          <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
            Comandos:
          </span>
          {SLASH_COMMANDS.map((item) => (
            <button
              key={item.cmd}
              type="button"
              onClick={() => insertToken(item.cmd)}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-default)] bg-[var(--surface-subtle)] px-2 py-0.5 text-[11px] text-[var(--text-primary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)]"
            >
              <code className="font-semibold">{item.cmd}</code>
              <span className="text-[10px] text-[var(--text-secondary)]">
                {item.desc}
              </span>
            </button>
          ))}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!disabled && value.trim()) onSubmit();
        }}
        className="min-w-0 rounded-xl border border-[var(--border-default)] bg-[var(--surface-canvas)] p-2.5 focus-within:border-[var(--accent-primary)]"
      >
        <textarea
          rows={2}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              if (!disabled && value.trim()) onSubmit();
            }
          }}
          placeholder={placeholder}
          className="w-full resize-none bg-transparent px-1 text-xs leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
        />

        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-default)] pt-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setMenuMode((m) => (m === 'at' ? 'none' : 'at'))}
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                menuMode === 'at'
                  ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                  : 'border-[var(--border-default)] bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
              title="Adjuntar archivo o contexto"
            >
              <AtSign className="h-3 w-3" />
              Contexto
            </button>

            <button
              type="button"
              onClick={() => setMenuMode((m) => (m === 'slash' ? 'none' : 'slash'))}
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                menuMode === 'slash'
                  ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                  : 'border-[var(--border-default)] bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
              title="Comandos rápidos"
            >
              <Slash className="h-3 w-3" />
              Comando
            </button>

            {onToggleImageMode && (
              <button
                type="button"
                onClick={onToggleImageMode}
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                  imageMode
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                    : 'border-[var(--border-default)] bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
                title="Alternar generación de imagen nativa"
              >
                <ImageIcon className="h-3 w-3" />
                Generar imagen
              </button>
            )}

            <span className="hidden rounded-md bg-[var(--surface-subtle)] px-2 py-1 font-mono text-[10px] text-[var(--text-secondary)] sm:inline">
              {contextLabel}
            </span>
          </div>

          <div className="flex min-w-0 items-center gap-1.5">
            <select
              aria-label="Proveedor IA"
              value={provider}
              onChange={(e) => onProviderChange(e.target.value as AIProvider)}
              className="max-w-[140px] truncate rounded-md border border-[var(--border-default)] bg-[var(--surface-subtle)] px-2 py-1 text-[11px] font-medium text-[var(--text-primary)]"
            >
              {providers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.displayName}
                </option>
              ))}
            </select>
            <select
              aria-label="Modelo IA"
              value={modelId}
              onChange={(e) => onModelChange(e.target.value)}
              className="max-w-[140px] truncate rounded-md border border-[var(--border-default)] bg-[var(--surface-subtle)] px-2 py-1 text-[11px] text-[var(--text-primary)]"
            >
              {(currentInfo?.defaultModels ?? []).map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
            <button
              type="submit"
              disabled={disabled || !value.trim()}
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--button-primary-bg)] text-white hover:bg-[var(--button-primary-hover)] disabled:opacity-40"
              title="Enviar"
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
