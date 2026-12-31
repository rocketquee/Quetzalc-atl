import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Download,
  ExternalLink,
  Loader2,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import { MarkdownMessage } from '../chat/MarkdownMessage.tsx';
import {
  formatMegabytes,
  openExternalUrl,
  type AvailableAppUpdate,
  type UpdateDownloadProgress,
} from '../../lib/updater.ts';

interface Props {
  open: boolean;
  update: AvailableAppUpdate | null;
  progress: UpdateDownloadProgress;
  onLater: () => void;
  onInstall: () => void;
}

function formatReleaseDate(raw: string | null): string | null {
  if (!raw) return null;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleDateString('es-MX', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

export function UpdateModal({
  open,
  update,
  progress,
  onLater,
  onInstall,
}: Props) {
  const [linkError, setLinkError] = useState<string | null>(null);
  const [openingUrl, setOpeningUrl] = useState(false);

  if (!open || !update) return null;

  const isBusy =
    progress.stage === 'downloading' ||
    progress.stage === 'installing' ||
    progress.stage === 'restarting';
  const dateLabel = formatReleaseDate(update.date);
  const fallbackDownloadUrl = update.installerDownloadUrl || update.releaseUrl;

  async function handleOpenExternal(url: string) {
    setLinkError(null);
    setOpeningUrl(true);
    try {
      await openExternalUrl(url);
    } catch (err) {
      setLinkError(
        err instanceof Error
          ? err.message
          : typeof err === 'string'
            ? err
            : 'No se pudo abrir el enlace externo.',
      );
    } finally {
      setOpeningUrl(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A1210]/60 p-5 backdrop-blur-[3px]"
      onClick={() => {
        if (!isBusy) onLater();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Actualización disponible v${update.version}`}
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[85vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[#1B2D28]/25 bg-white shadow-2xl"
      >
        {/* Obsidian header */}
        <div className="flex items-start justify-between gap-3 bg-[#0A1210] px-6 py-5 text-white">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-[#22D3EE]/30 bg-[#0F5C5C]/45 px-2.5 py-0.5 text-[11px] font-medium text-[#CCFBF1]">
              <Sparkles className="h-3 w-3 text-[#22D3EE]" aria-hidden="true" />
              Nueva versión disponible
            </div>
            <h2 className="font-display text-[19px] font-semibold tracking-tight text-white">
              Actualizar Quetzalcóatl
            </h2>
            <div className="flex flex-wrap items-center gap-2 font-mono text-[12px] text-[#98ACB0]">
              <span className="rounded bg-white/10 px-2 py-0.5 text-[#E5E7EB]">
                v{update.currentVersion}
              </span>
              <ArrowRight className="h-3.5 w-3.5 text-[#22D3EE]" aria-hidden="true" />
              <span className="rounded bg-[#0F5C5C] px-2 py-0.5 font-semibold text-white">
                v{update.version}
              </span>
              {dateLabel && (
                <span className="font-sans text-[11.5px] text-[#98ACB0]">
                  · {dateLabel}
                </span>
              )}
            </div>
          </div>
          {!isBusy && (
            <button
              type="button"
              onClick={onLater}
              aria-label="Cerrar aviso de actualización"
              className="rounded-lg p-1.5 text-[#98ACB0] transition-colors hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Changelog */}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
          <div>
            <div className="mb-2 text-[11.5px] font-semibold uppercase tracking-wider text-[#64748b]">
              Qué cambió
            </div>
            <div className="rounded-xl border border-[#e2e8f0] bg-[#f8fafc] p-4 text-[13px] leading-relaxed text-[#1e293b]">
              <MarkdownMessage content={update.body} />
            </div>
          </div>

          {!update.canAutoInstall && (
            <div className="flex items-start gap-2.5 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-4 py-3 text-[12px] text-[#92400E]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#D97706]" aria-hidden="true" />
              <div className="min-w-0 space-y-1">
                <p className="font-medium">
                  {update.isNative
                    ? 'Auto-instalación en espera de firma Ed25519 (puedes descargar el .exe directo).'
                    : 'Estás en vista previa web (solo lectura).'}
                </p>
                <p className="text-[11.5px] text-[#78350F]">
                  {update.isNative
                    ? 'Configura TAURI_SIGNING_PRIVATE_KEY y TAURI_UPDATER_PUBKEY en GitHub Secrets para habilitar la actualización en 1 clic sin navegador.'
                    : 'Puedes revisar las novedades aquí o descargar el instalador desde GitHub Releases.'}
                </p>
                {update.nativeErrorDetail && (
                  <p className="mt-1 break-words rounded-md bg-white/70 px-2 py-1 font-mono text-[10.5px] text-[#78350F]">
                    Diagnóstico: {update.nativeErrorDetail}
                  </p>
                )}
              </div>
            </div>
          )}

          {isBusy && (
            <div className="space-y-2 rounded-xl border border-[#B8DADA] bg-[#EFF7F6] px-4 py-3.5">
              <div className="flex items-center justify-between text-[12px] font-medium text-[#0B4747]">
                <span className="inline-flex items-center gap-2">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  {progress.stage === 'downloading'
                    ? 'Descargando actualización...'
                    : progress.stage === 'installing'
                      ? 'Instalando paquete...'
                      : 'Reiniciando Quetzalcóatl...'}
                </span>
                <span className="font-mono tabular-nums">
                  {progress.totalBytes
                    ? `${progress.percent}%`
                    : formatMegabytes(progress.downloadedBytes)}
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-white">
                <div
                  className="h-full rounded-full bg-[#0F5C5C] transition-all duration-300"
                  style={{
                    width: progress.totalBytes
                      ? `${Math.max(4, progress.percent)}%`
                      : '60%',
                  }}
                />
              </div>
              <div className="flex justify-between font-mono text-[11px] text-[#475569] tabular-nums">
                <span>
                  {formatMegabytes(progress.downloadedBytes)}
                  {progress.totalBytes
                    ? ` / ${formatMegabytes(progress.totalBytes)}`
                    : ' descargados'}
                </span>
                <span>No cierres la ventana</span>
              </div>
            </div>
          )}

          {progress.stage === 'error' && progress.error && (
            <div className="space-y-2 rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-4 py-3 text-[12px] text-[#BE123C]">
              <div>
                <strong>No se pudo completar la actualización:</strong>{' '}
                <span className="break-words font-mono text-[11.5px]">
                  {progress.error}
                </span>
              </div>
              <button
                type="button"
                onClick={() => void handleOpenExternal(fallbackDownloadUrl)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#FECDD3] bg-white px-2.5 py-1 text-[11.5px] font-medium text-[#BE123C] hover:bg-[#FFE4E6]"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                {update.installerDownloadUrl
                  ? 'Descargar instalador (.exe) en navegador'
                  : 'Abrir release en navegador'}
              </button>
            </div>
          )}

          {linkError && (
            <div className="rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-4 py-2.5 text-[12px] text-[#BE123C]">
              <strong>No se pudo abrir el navegador:</strong> {linkError}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#e2e8f0] bg-[#f8fafc] px-6 py-4">
          <button
            type="button"
            disabled={openingUrl}
            onClick={() => void handleOpenExternal(update.releaseUrl)}
            className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#475569] hover:text-[#0F5C5C] hover:underline disabled:opacity-50"
          >
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            Ver en GitHub
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isBusy}
              onClick={onLater}
              className="rounded-xl border border-[#e2e8f0] bg-white px-4 py-2 text-[12.5px] font-medium text-[#1e293b] transition-colors hover:border-[#cbd5e1] disabled:opacity-50"
            >
              Más tarde
            </button>

            {update.canAutoInstall ? (
              <button
                type="button"
                disabled={isBusy}
                onClick={onInstall}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F5C5C] px-4 py-2 text-[12.5px] font-medium text-white shadow-[0_8px_20px_-8px_rgba(15,92,92,0.55)] transition-colors hover:bg-[#0B4747] disabled:opacity-50"
              >
                {isBusy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : progress.stage === 'error' ? (
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {progress.stage === 'error'
                  ? 'Reintentar descarga'
                  : 'Actualizar y reiniciar'}
              </button>
            ) : (
              <button
                type="button"
                disabled={openingUrl}
                onClick={() => void handleOpenExternal(fallbackDownloadUrl)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F5C5C] px-4 py-2 text-[12.5px] font-medium text-white transition-colors hover:bg-[#0B4747] disabled:opacity-50"
              >
                {openingUrl ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {update.installerDownloadUrl
                  ? 'Descargar instalador (.exe)'
                  : 'Abrir release'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
