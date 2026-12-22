import type { AuthProvider } from '@quetzalcoatl/contracts';

export interface ExchangeOAuthCodeParams {
  provider: AuthProvider;
  code: string;
  codeVerifier: string;
  redirectUri: string;
  clientId?: string;
  clientSecret?: string;
}

export interface OAuthUserProfile {
  providerSubject: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
}

interface GoogleTokenResponse {
  access_token?: string;
  error?: string;
  error_description?: string;
}

interface GoogleUserInfoResponse {
  sub?: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
  picture?: string;
}

interface GitHubTokenResponse {
  access_token?: string;
  error?: string;
  error_description?: string;
}

interface GitHubUserResponse {
  id?: number | string;
  login?: string;
  name?: string | null;
  email?: string | null;
  email_verified?: boolean;
  avatar_url?: string | null;
}

interface GitHubEmailEntry {
  email: string;
  primary: boolean;
  verified: boolean;
}

async function exchangeGoogleCode(
  params: ExchangeOAuthCodeParams,
  fetchImpl: typeof fetch,
): Promise<OAuthUserProfile> {
  if (!params.clientId || !params.clientSecret) {
    throw new Error(
      'Faltan GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET para el intercambio OAuth con Google',
    );
  }

  const body = new URLSearchParams({
    code: params.code,
    client_id: params.clientId,
    client_secret: params.clientSecret,
    redirect_uri: params.redirectUri,
    grant_type: 'authorization_code',
    code_verifier: params.codeVerifier,
  });

  const tokenRes = await fetchImpl('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  const tokenData = (await tokenRes.json()) as GoogleTokenResponse;
  if (!tokenRes.ok || !tokenData.access_token) {
    throw new Error(
      tokenData.error_description ??
        tokenData.error ??
        `Error al intercambiar código OAuth de Google (${tokenRes.status})`,
    );
  }

  const userRes = await fetchImpl(
    'https://openidconnect.googleapis.com/v1/userinfo',
    {
      method: 'GET',
      headers: { authorization: `Bearer ${tokenData.access_token}` },
    },
  );

  if (!userRes.ok) {
    throw new Error(
      `No se pudo obtener el perfil de Google (${userRes.status})`,
    );
  }

  const userInfo = (await userRes.json()) as GoogleUserInfoResponse;
  if (userInfo.email_verified !== true) {
    throw new Error('La cuenta de Google no tiene un correo verificado');
  }
  if (!userInfo.sub || !userInfo.email) {
    throw new Error('Perfil de Google incompleto (falta sub o email)');
  }

  const email = userInfo.email.toLowerCase();
  return {
    providerSubject: userInfo.sub,
    email,
    displayName:
      userInfo.name?.trim() || email.split('@')[0] || 'Usuario Google',
    avatarUrl: userInfo.picture ?? null,
  };
}

async function exchangeGitHubCode(
  params: ExchangeOAuthCodeParams,
  fetchImpl: typeof fetch,
): Promise<OAuthUserProfile> {
  if (!params.clientId || !params.clientSecret) {
    throw new Error(
      'Faltan GITHUB_CLIENT_ID y GITHUB_CLIENT_SECRET para el intercambio OAuth con GitHub',
    );
  }

  const tokenRes = await fetchImpl(
    'https://github.com/login/oauth/access_token',
    {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        client_id: params.clientId,
        client_secret: params.clientSecret,
        code: params.code,
        redirect_uri: params.redirectUri,
        code_verifier: params.codeVerifier,
      }),
    },
  );

  const tokenData = (await tokenRes.json()) as GitHubTokenResponse;
  if (!tokenRes.ok || !tokenData.access_token) {
    throw new Error(
      tokenData.error_description ??
        tokenData.error ??
        `Error al intercambiar código OAuth de GitHub (${tokenRes.status})`,
    );
  }

  const authHeaders = {
    authorization: `Bearer ${tokenData.access_token}`,
    accept: 'application/vnd.github+json',
    'user-agent': 'quetzalcoatl-api',
  };

  const userRes = await fetchImpl('https://api.github.com/user', {
    method: 'GET',
    headers: authHeaders,
  });

  if (!userRes.ok) {
    throw new Error(
      `No se pudo obtener el perfil de GitHub (${userRes.status})`,
    );
  }

  const user = (await userRes.json()) as GitHubUserResponse;
  if (user.id === undefined || user.id === null) {
    throw new Error('Perfil de GitHub incompleto (falta id)');
  }

  let resolvedEmail =
    user.email && user.email_verified !== false ? user.email.trim() : '';

  if (!resolvedEmail) {
    const emailsRes = await fetchImpl('https://api.github.com/user/emails', {
      method: 'GET',
      headers: authHeaders,
    });
    if (!emailsRes.ok) {
      throw new Error(
        `No se pudieron consultar los correos de GitHub (${emailsRes.status})`,
      );
    }
    const emails = (await emailsRes.json()) as GitHubEmailEntry[];
    const primaryVerified = emails.find((entry) => entry.primary && entry.verified);
    if (!primaryVerified) {
      throw new Error(
        'La cuenta de GitHub no tiene un correo primario verificado',
      );
    }
    resolvedEmail = primaryVerified.email.trim();
  }

  const email = resolvedEmail.toLowerCase();
  return {
    providerSubject: String(user.id),
    email,
    displayName:
      user.name?.trim() || user.login || email.split('@')[0] || 'Usuario GitHub',
    avatarUrl: user.avatar_url ?? null,
  };
}

export async function exchangeOAuthCode(
  params: ExchangeOAuthCodeParams,
  fetchImpl: typeof fetch = fetch,
): Promise<OAuthUserProfile> {
  if (params.provider === 'google') {
    return exchangeGoogleCode(params, fetchImpl);
  }
  if (params.provider === 'github') {
    return exchangeGitHubCode(params, fetchImpl);
  }
  throw new Error(
    'Magic Link requiere verificación de correo por SMTP; integración SMTP pendiente para producción.',
  );
}
