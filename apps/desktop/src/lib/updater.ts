import { getVersion } from '@tauri-apps/api/app';
import { invoke } from '@tauri-apps/api/core';
import { relaunch } from '@tauri-apps/plugin-process';
import { check, type Update } from '@tauri-apps/plugin-updater';
import { isTauriRuntime } from './keychain.ts';

export const APP_FALLBACK_VERSION = '0.2.1';
export const GITHUB_REPO_RELEASES_API =
  'https://api.github.com/repos/rocketquee/Quetzalc-atl/releases/latest';
export const GITHUB_RELEASES_PAGE =
  'https://github.com/rocketquee/Quetzalc-atl/releases/latest';

export interface AvailableAppUpdate {
  currentVersion: string;
  version: string;
  date: string | null;
  body: string;
  releaseUrl: string;
  installerDownloadUrl?: string | null;
  nativeErrorDetail?: string | null;
  isNative: boolean;
  canAutoInstall: boolean;
  installHandle?: Update;
}

export interface UpdateCheckResult {
  available: boolean;
  currentVersion: string;
  update: AvailableAppUpdate | null;
  checkedAt: string;
  source: 'tauri_updater' | 'github_api' | 'none';
  note?: string;
  errorDetail?: string | null;
}

export interface UpdateDownloadProgress {
  stage: 'idle' | 'downloading' | 'installing' | 'restarting' | 'error';
  downloadedBytes: number;
  totalBytes: number | null;
  percent: number;
  error?: string;
}

function extractErrorMessage(err: unknown, fallback: string): string {
  if (typeof err === 'string' && err.trim().length > 0) return err.trim();
  if (err instanceof Error && err.message.trim().length > 0) return err.message.trim();
  if (err && typeof err === 'object') {
    const asObj = err as { message?: unknown; error?: unknown };
    if (typeof asObj.message === 'string' && asObj.message.trim().length > 0) {
      return asObj.message.trim();
    }
    if (typeof asObj.error === 'string' && asObj.error.trim().length > 0) {
      return asObj.error.trim();
    }
    try {
      const json = JSON.stringify(err);
      if (json && json !== '{}') return json.slice(0, 320);
    } catch {
      // ignore serialization errors
    }
  }
  return fallback;
}

function classifyUpdaterError(raw: string): string {
  const lower = raw.toLowerCase();
  if (lower.includes('pubkey') || lower.includes('public key')) {
    return `Falta o es inválida la clave pública de firma (pubkey): ${raw}`;
  }
  if (lower.includes('signature') || lower.includes('minisign') || lower.includes('verify')) {
    return `Firma digital inválida o no coincide con pubkey: ${raw}`;
  }
  if (lower.includes('404') || lower.includes('not found') || lower.includes('valid release json')) {
    return `No se encontró latest.json publicado en GitHub Releases (HTTP 404). Verifica que existan TAURI_SIGNING_PRIVATE_KEY y TAURI_UPDATER_PUBKEY en GitHub Secrets: ${raw}`;
  }
  if (lower.includes('permission') || lower.includes('denied') || lower.includes('access')) {
    return `Permiso denegado durante la actualización: ${raw}`;
  }
  if (lower.includes('timeout') || lower.includes('timed out')) {
    return `Tiempo de espera agotado al conectar con GitHub Releases: ${raw}`;
  }
  return raw;
}

/**
 * Opens an external http(s) URL in the OS default browser on Tauri desktop
 * (avoiding blocked `<a target="_blank">` inside WebView2) or in a new tab on web.
 */
export async function openExternalUrl(url: string): Promise<void> {
  const cleaned = url.trim();
  if (!cleaned.startsWith('https://') && !cleaned.startsWith('http://')) {
    throw new Error('URL externa inválida.');
  }
  if (isTauriRuntime()) {
    await invoke('open_external_url', { url: cleaned });
    return;
  }
  window.open(cleaned, '_blank', 'noopener,noreferrer');
}

export function cleanVersion(raw: string): string {
  return raw.trim().replace(/^v/i, '');
}

/**
 * Returns > 0 if `a > b`, < 0 if `a < b`, 0 if equal (ignoring leading `v`).
 */
export function compareSemver(a: string, b: string): number {
  const pa = cleanVersion(a)
    .split('-')[0]
    ?.split('.')
    .map((n) => Number.parseInt(n, 10) || 0) ?? [0];
  const pb = cleanVersion(b)
    .split('-')[0]
    ?.split('.')
    .map((n) => Number.parseInt(n, 10) || 0) ?? [0];
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i += 1) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va !== vb) return va - vb;
  }
  return 0;
}

export async function getCurrentAppVersion(): Promise<string> {
  if (!isTauriRuntime()) return APP_FALLBACK_VERSION;
  try {
    const v = await getVersion();
    return cleanVersion(v) || APP_FALLBACK_VERSION;
  } catch {
    return APP_FALLBACK_VERSION;
  }
}

interface GithubReleaseAsset {
  name?: string;
  browser_download_url?: string;
}

function pickWindowsInstallerUrl(assets?: GithubReleaseAsset[]): string | null {
  if (!Array.isArray(assets) || assets.length === 0) return null;
  const setupExe = assets.find(
    (a) =>
      typeof a.name === 'string' &&
      /setup\.exe$/i.test(a.name) &&
      typeof a.browser_download_url === 'string',
  );
  if (setupExe?.browser_download_url) return setupExe.browser_download_url;
  const anyExe = assets.find(
    (a) =>
      typeof a.name === 'string' &&
      /\.exe$/i.test(a.name) &&
      typeof a.browser_download_url === 'string',
  );
  if (anyExe?.browser_download_url) return anyExe.browser_download_url;
  const msi = assets.find(
    (a) =>
      typeof a.name === 'string' &&
      /\.msi$/i.test(a.name) &&
      typeof a.browser_download_url === 'string',
  );
  return msi?.browser_download_url ?? null;
}

async function checkGithubLatestReleaseReadOnly(
  currentVersion: string,
  checkedAt: string,
  isNative: boolean,
  nativeErrorDetail?: string | null,
): Promise<UpdateCheckResult> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetch(GITHUB_REPO_RELEASES_API, {
      method: 'GET',
      headers: { Accept: 'application/vnd.github+json' },
      signal: controller.signal,
    });
    if (res.status === 404) {
      return {
        available: false,
        currentVersion,
        update: null,
        checkedAt,
        source: 'github_api',
        note: nativeErrorDetail
          ? `Aún no hay releases publicados (updater nativo: ${nativeErrorDetail}).`
          : 'Aún no hay releases publicados en GitHub.',
        errorDetail: nativeErrorDetail ?? null,
      };
    }
    if (!res.ok) {
      const ghErr = `No se pudo consultar GitHub Releases (HTTP ${res.status}).`;
      const combined = nativeErrorDetail ? `${ghErr} | Updater: ${nativeErrorDetail}` : ghErr;
      return {
        available: false,
        currentVersion,
        update: null,
        checkedAt,
        source: 'none',
        note: combined,
        errorDetail: combined,
      };
    }
    const json = (await res.json()) as {
      tag_name?: string;
      published_at?: string;
      body?: string;
      html_url?: string;
      assets?: GithubReleaseAsset[];
    };
    const latestTag = cleanVersion(json.tag_name ?? '');
    if (!latestTag || compareSemver(latestTag, currentVersion) <= 0) {
      return {
        available: false,
        currentVersion,
        update: null,
        checkedAt,
        source: 'github_api',
        note: nativeErrorDetail
          ? `Ya tienes la versión más reciente (v${currentVersion}). Nota del updater: ${nativeErrorDetail}`
          : 'Ya tienes la versión más reciente.',
        errorDetail: nativeErrorDetail ?? null,
      };
    }

    const installerDownloadUrl = pickWindowsInstallerUrl(json.assets);
    return {
      available: true,
      currentVersion,
      update: {
        currentVersion,
        version: latestTag,
        date: json.published_at ?? null,
        body: json.body?.trim() || 'Mejoras y correcciones en esta versión.',
        releaseUrl: json.html_url || GITHUB_RELEASES_PAGE,
        installerDownloadUrl,
        nativeErrorDetail: nativeErrorDetail ?? null,
        isNative,
        canAutoInstall: false,
      },
      checkedAt,
      source: 'github_api',
      note: isNative
        ? nativeErrorDetail
          ? `Actualización v${latestTag} disponible para descarga manual. Updater nativo: ${nativeErrorDetail}`
          : `Actualización v${latestTag} detectada (sin firma Ed25519 para instalar en un clic).`
        : 'Modo vista previa web: puedes descargar el instalador desde GitHub Releases.',
      errorDetail: nativeErrorDetail ?? null,
    };
  } catch (err) {
    const ghMsg = extractErrorMessage(
      err,
      'No se pudo comprobar actualizaciones (sin conexión o límite de API).',
    );
    const combined = nativeErrorDetail ? `${ghMsg} | Updater: ${nativeErrorDetail}` : ghMsg;
    return {
      available: false,
      currentVersion,
      update: null,
      checkedAt,
      source: 'none',
      note: combined,
      errorDetail: combined,
    };
  } finally {
    window.clearTimeout(timer);
  }
}

export async function checkForAppUpdate(): Promise<UpdateCheckResult> {
  const checkedAt = new Date().toISOString();
  const currentVersion = await getCurrentAppVersion();

  if (!isTauriRuntime()) {
    return checkGithubLatestReleaseReadOnly(currentVersion, checkedAt, false, null);
  }

  try {
    const update = await check();
    if (!update) {
      return {
        available: false,
        currentVersion,
        update: null,
        checkedAt,
        source: 'tauri_updater',
        note: 'Ya tienes la versión más reciente.',
      };
    }
    const nextVersion = cleanVersion(update.version);
    if (compareSemver(nextVersion, currentVersion) <= 0) {
      return {
        available: false,
        currentVersion,
        update: null,
        checkedAt,
        source: 'tauri_updater',
        note: 'Ya tienes la versión más reciente.',
      };
    }
    return {
      available: true,
      currentVersion,
      update: {
        currentVersion,
        version: nextVersion,
        date: update.date ?? null,
        body: update.body?.trim() || 'Mejoras y correcciones en esta versión.',
        releaseUrl: GITHUB_RELEASES_PAGE,
        installerDownloadUrl: null,
        nativeErrorDetail: null,
        isNative: true,
        canAutoInstall: true,
        installHandle: update,
      },
      checkedAt,
      source: 'tauri_updater',
      note: `Nueva versión disponible: v${nextVersion}`,
    };
  } catch (err) {
    const rawDetail = extractErrorMessage(
      err,
      'Error desconocido al consultar el updater nativo.',
    );
    const classified = classifyUpdaterError(rawDetail);
    // Surface exact native error detail while offering direct installer download from GitHub Releases
    return checkGithubLatestReleaseReadOnly(
      currentVersion,
      checkedAt,
      true,
      classified,
    );
  }
}

export async function downloadAndInstallUpdate(
  update: AvailableAppUpdate,
  onProgress: (progress: UpdateDownloadProgress) => void,
): Promise<void> {
  if (!update.canAutoInstall || !update.installHandle) {
    const message =
      update.nativeErrorDetail ||
      'La instalación automática requiere un release firmado con TAURI_SIGNING_PRIVATE_KEY y pubkey.';
    onProgress({
      stage: 'error',
      downloadedBytes: 0,
      totalBytes: null,
      percent: 0,
      error: message,
    });
    throw new Error(message);
  }

  let downloadedBytes = 0;
  let totalBytes: number | null = null;

  onProgress({
    stage: 'downloading',
    downloadedBytes: 0,
    totalBytes: null,
    percent: 0,
  });

  try {
    await update.installHandle.downloadAndInstall((event) => {
      if (event.event === 'Started') {
        totalBytes = event.data.contentLength ?? null;
        onProgress({
          stage: 'downloading',
          downloadedBytes: 0,
          totalBytes,
          percent: 0,
        });
      } else if (event.event === 'Progress') {
        downloadedBytes += event.data.chunkLength;
        const percent =
          totalBytes && totalBytes > 0
            ? Math.min(100, Math.round((downloadedBytes / totalBytes) * 100))
            : 0;
        onProgress({
          stage: 'downloading',
          downloadedBytes,
          totalBytes,
          percent,
        });
      } else if (event.event === 'Finished') {
        onProgress({
          stage: 'installing',
          downloadedBytes,
          totalBytes: totalBytes ?? downloadedBytes,
          percent: 100,
        });
      }
    });

    onProgress({
      stage: 'restarting',
      downloadedBytes,
      totalBytes: totalBytes ?? downloadedBytes,
      percent: 100,
    });
    await relaunch();
  } catch (err) {
    const rawMsg = extractErrorMessage(
      err,
      'No se pudo descargar o instalar la actualización.',
    );
    const classified = classifyUpdaterError(rawMsg);
    onProgress({
      stage: 'error',
      downloadedBytes,
      totalBytes,
      percent: 0,
      error: classified,
    });
    throw new Error(classified);
  }
}

export function formatMegabytes(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
