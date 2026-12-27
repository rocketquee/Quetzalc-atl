import { getVersion } from '@tauri-apps/api/app';
import { relaunch } from '@tauri-apps/plugin-process';
import { check, type Update } from '@tauri-apps/plugin-updater';
import { isTauriRuntime } from './keychain.ts';

export const APP_FALLBACK_VERSION = '0.2.0';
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
}

export interface UpdateDownloadProgress {
  stage: 'idle' | 'downloading' | 'installing' | 'restarting' | 'error';
  downloadedBytes: number;
  totalBytes: number | null;
  percent: number;
  error?: string;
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

async function checkGithubLatestReleaseReadOnly(
  currentVersion: string,
  checkedAt: string,
  isNative: boolean,
  fallbackNote?: string,
): Promise<UpdateCheckResult> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 8000);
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
        note: 'Aún no hay releases publicados en GitHub.',
      };
    }
    if (!res.ok) {
      return {
        available: false,
        currentVersion,
        update: null,
        checkedAt,
        source: 'none',
        note:
          fallbackNote ??
          `No se pudo consultar GitHub Releases (HTTP ${res.status}).`,
      };
    }
    const json = (await res.json()) as {
      tag_name?: string;
      published_at?: string;
      body?: string;
      html_url?: string;
    };
    const latestTag = cleanVersion(json.tag_name ?? '');
    if (!latestTag || compareSemver(latestTag, currentVersion) <= 0) {
      return {
        available: false,
        currentVersion,
        update: null,
        checkedAt,
        source: 'github_api',
        note: 'Ya tienes la versión más reciente.',
      };
    }
    return {
      available: true,
      currentVersion,
      update: {
        currentVersion,
        version: latestTag,
        date: json.published_at ?? null,
        body: json.body?.trim() || 'Mejoras y correcciones en esta versión.',
        releaseUrl: json.html_url || GITHUB_RELEASES_PAGE,
        isNative,
        canAutoInstall: false,
      },
      checkedAt,
      source: 'github_api',
      note: isNative
        ? fallbackNote ??
          'Actualización detectada (instalación automática requiere firma Ed25519 configurada).'
        : 'Modo vista previa web: puedes ver las novedades en solo lectura.',
    };
  } catch {
    return {
      available: false,
      currentVersion,
      update: null,
      checkedAt,
      source: 'none',
      note:
        fallbackNote ??
        'No se pudo comprobar actualizaciones (sin conexión o límite de API).',
    };
  } finally {
    window.clearTimeout(timer);
  }
}

export async function checkForAppUpdate(): Promise<UpdateCheckResult> {
  const checkedAt = new Date().toISOString();
  const currentVersion = await getCurrentAppVersion();

  if (!isTauriRuntime()) {
    return checkGithubLatestReleaseReadOnly(currentVersion, checkedAt, false);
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
        isNative: true,
        canAutoInstall: true,
        installHandle: update,
      },
      checkedAt,
      source: 'tauri_updater',
      note: `Nueva versión disponible: v${nextVersion}`,
    };
  } catch {
    // Safely fall back to read-only GitHub release check if pubkey or latest.json isn't published yet
    return checkGithubLatestReleaseReadOnly(
      currentVersion,
      checkedAt,
      true,
      'Consulta directa vía GitHub Releases (configura pubkey y firma Ed25519 para instalar dentro de la app).',
    );
  }
}

export async function downloadAndInstallUpdate(
  update: AvailableAppUpdate,
  onProgress: (progress: UpdateDownloadProgress) => void,
): Promise<void> {
  if (!update.canAutoInstall || !update.installHandle) {
    throw new Error(
      'La instalación automática solo está disponible en la app de escritorio firmada (Tauri).',
    );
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
    onProgress({
      stage: 'error',
      downloadedBytes,
      totalBytes,
      percent: 0,
      error:
        err instanceof Error
          ? err.message
          : 'No se pudo descargar o instalar la actualización.',
    });
    throw err;
  }
}

export function formatMegabytes(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
