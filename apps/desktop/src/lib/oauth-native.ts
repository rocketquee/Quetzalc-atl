import { invoke } from '@tauri-apps/api/core';

export interface LoopbackReservation {
  port: number;
  redirectUri: string;
}

export interface OAuthCallbackResult {
  code: string | null;
  state: string | null;
  error: string | null;
}

export function reserveDesktopLoopback(): Promise<LoopbackReservation> {
  return invoke<LoopbackReservation>('oauth_reserve_loopback');
}

export function openBrowserAndWaitCallback(
  authorizationUrl: string,
): Promise<OAuthCallbackResult> {
  return invoke<OAuthCallbackResult>('oauth_open_and_wait_callback', {
    authorizationUrl,
  });
}

export function cancelDesktopOAuth(): Promise<void> {
  return invoke<void>('oauth_cancel_loopback');
}
