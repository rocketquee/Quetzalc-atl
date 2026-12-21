import { invoke } from '@tauri-apps/api/core';

const memoryFallback = new Map<string, string>();

export function isTauriRuntime(): boolean {
  return (
    typeof window !== 'undefined' &&
    '__TAURI_INTERNALS__' in (window as unknown as Record<string, unknown>)
  );
}

/**
 * Stores secrets (refresh_token or optional local-only BYOK API keys) in OS Keychain
 * when running inside Tauri v2 desktop, or ephemeral session memory in Vite web preview.
 */
export async function keychainSet(account: string, secret: string): Promise<void> {
  if (isTauriRuntime()) {
    await invoke('keychain_set', { account, secret });
    return;
  }
  memoryFallback.set(account, secret);
}

export async function keychainGet(account: string): Promise<string | null> {
  if (isTauriRuntime()) {
    return invoke<string | null>('keychain_get', { account });
  }
  return memoryFallback.get(account) ?? null;
}

export async function keychainDelete(account: string): Promise<void> {
  if (isTauriRuntime()) {
    await invoke('keychain_delete', { account });
    return;
  }
  memoryFallback.delete(account);
}
