import { AlertTriangle, CheckCircle2, Info, Sparkles, X } from 'lucide-react';
import { dismissToast, useToasts, type ToastTone } from '../../lib/toast-store.ts';

const TONE_STYLES: Record<
  ToastTone,
  { border: string; iconColor: string; bar: string; Icon: typeof CheckCircle2 }
> = {
  jade: {
    border: 'border-[#10B981]/45',
    iconColor: 'text-[#10B981]',
    bar: 'bg-[#10B981]',
    Icon: CheckCircle2,
  },
  gold: {
    border: 'border-[#D4AF37]/55',
    iconColor: 'text-[#D4AF37]',
    bar: 'bg-[#D4AF37]',
    Icon: Sparkles,
  },
  cyan: {
    border: 'border-[#06B6D4]/45',
    iconColor: 'text-[#06B6D4]',
    bar: 'bg-[#06B6D4]',
    Icon: Info,
  },
  danger: {
    border: 'border-[#F43F5E]/50',
    iconColor: 'text-[#FB7185]',
    bar: 'bg-[#F43F5E]',
    Icon: AlertTriangle,
  },
};

export function ToastViewport() {
  const items = useToasts();
  if (items.length === 0) return null;

  return (
    <div
      aria-live="polite"
      aria-label="Notificaciones"
      className="pointer-events-none fixed right-4 bottom-10 z-[90] flex w-[340px] max-w-[92vw] flex-col gap-2"
    >
      {items.map((item) => {
        const style = TONE_STYLES[item.tone];
        const Icon = style.Icon;
        return (
          <div
            key={item.id}
            role="status"
            className={`qtz-toast-enter pointer-events-auto relative overflow-hidden rounded-xl border ${style.border} bg-[#070B0A]/95 px-3.5 py-2.5 text-[#F8FAFC] shadow-[0_14px_38px_rgba(0,0,0,0.5)] backdrop-blur-xl`}
          >
            <div className={`absolute top-0 bottom-0 left-0 w-1 ${style.bar}`} />
            <div className="flex items-start gap-2.5 pl-1">
              <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${style.iconColor}`} aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <div className="text-[12.5px] font-medium text-[#F8FAFC]">
                  {item.title}
                </div>
                {item.description && (
                  <div className="mt-0.5 truncate text-[11px] text-[#9DB2AC]">
                    {item.description}
                  </div>
                )}
              </div>
              <button
                type="button"
                aria-label="Cerrar notificación"
                onClick={() => dismissToast(item.id)}
                className="rounded p-0.5 text-[#9DB2AC] transition-colors hover:bg-white/10 hover:text-white"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
