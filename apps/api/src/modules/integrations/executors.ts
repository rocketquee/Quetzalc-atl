import type { IntegrationProvider } from '@quetzalcoatl/contracts';

export interface IntegrationExecResult {
  summary: string;
  data: unknown;
}

export class IntegrationActionError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode = 502) {
    super(message);
    this.name = 'IntegrationActionError';
    this.statusCode = statusCode;
  }
}

const INTEGRATION_TIMEOUT_MS = 20_000;

async function fetchWithTimeout(
  fetchImpl: typeof fetch,
  url: string | URL,
  init?: RequestInit,
  timeoutMs = INTEGRATION_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url.toString(), {
      ...init,
      signal: init?.signal ?? controller.signal,
    });
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === 'AbortError';
    throw new IntegrationActionError(
      isTimeout
        ? `Tiempo de espera agotado (${Math.round(timeoutMs / 1000)}s) al consultar el servicio externo.`
        : `Error de red al consultar el servicio externo: ${err instanceof Error ? err.message.slice(0, 140) : 'red no disponible'}.`,
      isTimeout ? 504 : 502,
    );
  } finally {
    clearTimeout(timer);
  }
}

function mapUpstreamStatus(status: number): number {
  if (
    status === 400 ||
    status === 401 ||
    status === 403 ||
    status === 404 ||
    status === 429
  ) {
    return status;
  }
  return 502;
}

async function readErrorSnippet(res: Response): Promise<string> {
  try {
    const text = (await res.text()).replace(/\s+/g, ' ').trim();
    return text ? ` — ${text.slice(0, 180)}` : '';
  } catch {
    return '';
  }
}

export async function exchangeGoogleIntegrationCode(
  params: {
    clientId: string;
    clientSecret: string;
    code: string;
    codeVerifier: string;
    redirectUri: string;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<{
  accessToken: string;
  refreshToken: string | null;
  expiresIn: number;
  scope: string;
  accountEmail: string | null;
}> {
  const body = new URLSearchParams({
    client_id: params.clientId,
    client_secret: params.clientSecret,
    code: params.code,
    code_verifier: params.codeVerifier,
    redirect_uri: params.redirectUri,
    grant_type: 'authorization_code',
  });

  const tokenRes = await fetchWithTimeout(
    fetchImpl,
    'https://oauth2.googleapis.com/token',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    },
  );

  if (!tokenRes.ok) {
    const snippet = await readErrorSnippet(tokenRes);
    throw new IntegrationActionError(
      `No se pudo completar OAuth de Google (HTTP ${tokenRes.status})${snippet}.`,
      400,
    );
  }

  const tokenJson = (await tokenRes.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
  };
  if (!tokenJson.access_token) {
    throw new IntegrationActionError('Google no devolvió access_token.', 502);
  }

  let accountEmail: string | null = null;
  try {
    const infoRes = await fetchImpl(
      'https://www.googleapis.com/oauth2/v3/userinfo',
      {
        headers: { Authorization: `Bearer ${tokenJson.access_token}` },
      },
    );
    if (infoRes.ok) {
      const info = (await infoRes.json()) as { email?: string };
      accountEmail = info.email ?? null;
    }
  } catch {
    // non-fatal
  }

  return {
    accessToken: tokenJson.access_token,
    refreshToken: tokenJson.refresh_token ?? null,
    expiresIn: tokenJson.expires_in ?? 3600,
    scope: tokenJson.scope ?? '',
    accountEmail,
  };
}

export async function refreshGoogleAccessToken(
  params: {
    clientId: string;
    clientSecret: string;
    refreshToken: string;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<{
  accessToken: string;
  expiresIn: number;
}> {
  const body = new URLSearchParams({
    client_id: params.clientId,
    client_secret: params.clientSecret,
    refresh_token: params.refreshToken,
    grant_type: 'refresh_token',
  });

  const res = await fetchWithTimeout(
    fetchImpl,
    'https://oauth2.googleapis.com/token',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    },
  );
  if (!res.ok) {
    const snippet = await readErrorSnippet(res);
    throw new IntegrationActionError(
      `No se pudo refrescar el token de Google (HTTP ${res.status})${snippet}. Reconecta la extensión.`,
      401,
    );
  }
  const json = (await res.json()) as {
    access_token?: string;
    expires_in?: number;
  };
  if (!json.access_token) {
    throw new IntegrationActionError(
      'Respuesta inválida al refrescar token de Google.',
      502,
    );
  }
  return {
    accessToken: json.access_token,
    expiresIn: json.expires_in ?? 3600,
  };
}

export async function validateProviderToken(
  provider: Exclude<IntegrationProvider, 'google_workspace'>,
  credential: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ accountLabel: string; metadata: Record<string, unknown> }> {
  if (provider === 'github') {
    const res = await fetchWithTimeout(fetchImpl, 'https://api.github.com/user', {
      headers: {
        Authorization: `Bearer ${credential}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'Quetzalcoatl-Control-Plane',
      },
    });
    if (!res.ok) {
      const snippet = await readErrorSnippet(res);
      throw new IntegrationActionError(
        `GitHub rechazó el token (HTTP ${res.status})${snippet}.`,
        mapUpstreamStatus(res.status),
      );
    }
    const data = (await res.json()) as { login?: string; name?: string };
    return {
      accountLabel: data.login ? `@${data.login}` : (data.name ?? 'GitHub'),
      metadata: { login: data.login ?? null },
    };
  }

  if (provider === 'notion') {
    const res = await fetchWithTimeout(
      fetchImpl,
      'https://api.notion.com/v1/users/me',
      {
        headers: {
          Authorization: `Bearer ${credential}`,
          'Notion-Version': '2022-06-28',
        },
      },
    );
    if (!res.ok) {
      const snippet = await readErrorSnippet(res);
      throw new IntegrationActionError(
        `Notion rechazó el token (HTTP ${res.status})${snippet}.`,
        mapUpstreamStatus(res.status),
      );
    }
    const data = (await res.json()) as { name?: string; bot?: { workspace_name?: string } };
    return {
      accountLabel: data.bot?.workspace_name || data.name || 'Notion',
      metadata: { botName: data.name ?? null },
    };
  }

  // Slack
  const res = await fetchWithTimeout(fetchImpl, 'https://slack.com/api/auth.test', {
    method: 'POST',
    headers: { Authorization: `Bearer ${credential}` },
  });
  if (!res.ok) {
    const snippet = await readErrorSnippet(res);
    throw new IntegrationActionError(
      `Slack no respondió correctamente (HTTP ${res.status})${snippet}.`,
      mapUpstreamStatus(res.status),
    );
  }
  const data = (await res.json()) as {
    ok?: boolean;
    team?: string;
    user?: string;
    error?: string;
  };
  if (!data.ok) {
    throw new IntegrationActionError(
      `Slack rechazó el token (${data.error ?? 'invalid_auth'}).`,
      401,
    );
  }
  return {
    accountLabel: data.team ? `${data.team} (${data.user ?? 'bot'})` : 'Slack',
    metadata: { team: data.team ?? null, user: data.user ?? null },
  };
}

function getHeader(
  headers: Array<{ name?: string; value?: string }> | undefined,
  name: string,
): string {
  return (
    headers?.find((h) => h.name?.toLowerCase() === name.toLowerCase())?.value ??
    ''
  );
}

function encodeRfc2822Base64Url(params: {
  to: string;
  subject: string;
  body: string;
}): string {
  const raw = [
    `To: ${params.to}`,
    `Subject: ${params.subject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    '',
    params.body,
  ].join('\r\n');
  return Buffer.from(raw, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

async function execGoogleAction(
  action: string,
  params: Record<string, unknown>,
  accessToken: string,
  fetchImpl: typeof fetch,
): Promise<IntegrationExecResult> {
  const authHeaders = { Authorization: `Bearer ${accessToken}` };

  if (action === 'test') {
    const res = await fetchWithTimeout(
      fetchImpl,
      'https://www.googleapis.com/oauth2/v3/userinfo',
      { headers: authHeaders },
    );
    if (!res.ok) {
      const snippet = await readErrorSnippet(res);
      throw new IntegrationActionError(
        `Google devolvió HTTP ${res.status}${snippet}.`,
        mapUpstreamStatus(res.status),
      );
    }
    const info = (await res.json()) as { email?: string; name?: string };
    return {
      summary: `Conexión Google Workspace activa (${info.email ?? info.name ?? 'OK'}).`,
      data: info,
    };
  }

  if (action === 'gmail_list') {
    const q = typeof params.query === 'string' ? params.query.trim() : '';
    const maxResults = Math.min(10, Math.max(1, Number(params.maxResults ?? 5)));
    const url = new URL('https://gmail.googleapis.com/gmail/v1/users/me/messages');
    url.searchParams.set('maxResults', String(maxResults));
    if (q) url.searchParams.set('q', q);

    const listRes = await fetchWithTimeout(fetchImpl, url, { headers: authHeaders });
    if (!listRes.ok) {
      const snippet = await readErrorSnippet(listRes);
      throw new IntegrationActionError(
        `Gmail list falló (HTTP ${listRes.status})${snippet}.`,
        mapUpstreamStatus(listRes.status),
      );
    }
    const listJson = (await listRes.json()) as {
      messages?: Array<{ id: string }>;
    };
    const ids = (listJson.messages ?? []).slice(0, maxResults);
    const items = [];
    for (const entry of ids) {
      const msgRes = await fetchImpl(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(entry.id)}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date`,
        { headers: authHeaders },
      );
      if (!msgRes.ok) continue;
      const msg = (await msgRes.json()) as {
        id: string;
        snippet?: string;
        payload?: { headers?: Array<{ name?: string; value?: string }> };
      };
      items.push({
        id: msg.id,
        subject: getHeader(msg.payload?.headers, 'Subject') || '(sin asunto)',
        from: getHeader(msg.payload?.headers, 'From'),
        date: getHeader(msg.payload?.headers, 'Date'),
        snippet: msg.snippet ?? '',
      });
    }
    const summary =
      items.length === 0
        ? 'Gmail: no se encontraron correos para esa consulta.'
        : [
            `### Correos recientes (${items.length})`,
            ...items.map(
              (m) => `- **${m.subject}** — ${m.from || 'desconocido'}\n  ${m.snippet}`,
            ),
          ].join('\n');
    return { summary, data: { messages: items } };
  }

  if (action === 'gmail_send') {
    const to = typeof params.to === 'string' ? params.to.trim() : '';
    const subject =
      typeof params.subject === 'string' ? params.subject.trim() : '';
    const body = typeof params.body === 'string' ? params.body : '';
    if (!to || !subject || !body) {
      throw new IntegrationActionError(
        'gmail_send requiere to, subject y body.',
        400,
      );
    }
    const raw = encodeRfc2822Base64Url({ to, subject, body });
    const sendRes = await fetchWithTimeout(
      fetchImpl,
      'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
      {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ raw }),
      },
    );
    if (!sendRes.ok) {
      const snippet = await readErrorSnippet(sendRes);
      throw new IntegrationActionError(
        `Gmail send falló (HTTP ${sendRes.status})${snippet}.`,
        mapUpstreamStatus(sendRes.status),
      );
    }
    const sent = (await sendRes.json()) as { id?: string };
    return {
      summary: `Correo enviado a ${to} con asunto "${subject}".`,
      data: sent,
    };
  }

  if (action === 'drive_list') {
    const q = typeof params.query === 'string' ? params.query.trim() : '';
    const url = new URL('https://www.googleapis.com/drive/v3/files');
    url.searchParams.set('pageSize', String(Math.min(15, Number(params.pageSize ?? 8))));
    url.searchParams.set('fields', 'files(id,name,mimeType,modifiedTime,webViewLink)');
    if (q) {
      const safeQ = q.replace(/'/g, "\\'");
      url.searchParams.set('q', `name contains '${safeQ}' and trashed = false`);
    } else {
      url.searchParams.set('q', 'trashed = false');
    }
    const res = await fetchWithTimeout(fetchImpl, url, { headers: authHeaders });
    if (!res.ok) {
      const snippet = await readErrorSnippet(res);
      throw new IntegrationActionError(
        `Google Drive falló (HTTP ${res.status})${snippet}.`,
        mapUpstreamStatus(res.status),
      );
    }
    const json = (await res.json()) as {
      files?: Array<{ id: string; name: string; mimeType: string; webViewLink?: string }>;
    };
    const files = json.files ?? [];
    const summary =
      files.length === 0
        ? 'Google Drive: no se encontraron archivos.'
        : [
            `### Archivos en Google Drive (${files.length})`,
            ...files.map((f) => `- **${f.name}** (\`${f.id}\`) · ${f.mimeType}`),
          ].join('\n');
    return { summary, data: { files } };
  }

  if (action === 'drive_read') {
    const fileId = typeof params.fileId === 'string' ? params.fileId.trim() : '';
    if (!fileId) {
      throw new IntegrationActionError('drive_read requiere fileId.', 400);
    }
    const mimeType =
      typeof params.mimeType === 'string' ? params.mimeType : '';
    const isGoogleDoc = mimeType.includes('vnd.google-apps.document');
    const isGoogleSheet = mimeType.includes('vnd.google-apps.spreadsheet');
    const url = isGoogleDoc
      ? `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/export?mimeType=text/plain`
      : isGoogleSheet
        ? `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/export?mimeType=text/csv`
        : `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`;
    const res = await fetchWithTimeout(fetchImpl, url, { headers: authHeaders });
    if (!res.ok) {
      const snippet = await readErrorSnippet(res);
      throw new IntegrationActionError(
        `No se pudo leer el archivo de Drive (HTTP ${res.status})${snippet}.`,
        mapUpstreamStatus(res.status),
      );
    }
    const content = (await res.text()).slice(0, 20_000);
    return {
      summary: `### Contenido de archivo Drive (${fileId})\n${content}`,
      data: { fileId, content },
    };
  }

  if (action === 'calendar_list') {
    const url = new URL(
      'https://www.googleapis.com/calendar/v3/calendars/primary/events',
    );
    url.searchParams.set('singleEvents', 'true');
    url.searchParams.set('orderBy', 'startTime');
    url.searchParams.set('timeMin', new Date().toISOString());
    url.searchParams.set('maxResults', String(Math.min(15, Number(params.maxResults ?? 8))));
    const res = await fetchWithTimeout(fetchImpl, url, { headers: authHeaders });
    if (!res.ok) {
      const snippet = await readErrorSnippet(res);
      throw new IntegrationActionError(
        `Google Calendar falló (HTTP ${res.status})${snippet}.`,
        mapUpstreamStatus(res.status),
      );
    }
    const json = (await res.json()) as {
      items?: Array<{
        id: string;
        summary?: string;
        start?: { dateTime?: string; date?: string };
      }>;
    };
    const events = json.items ?? [];
    const summary =
      events.length === 0
        ? 'Google Calendar: no hay próximos eventos.'
        : [
            `### Próximos eventos (${events.length})`,
            ...events.map(
              (ev) =>
                `- **${ev.summary || '(sin título)'}** — ${ev.start?.dateTime ?? ev.start?.date ?? ''}`,
            ),
          ].join('\n');
    return { summary, data: { events } };
  }

  if (action === 'calendar_create') {
    const title = typeof params.title === 'string' ? params.title.trim() : '';
    const startIso = typeof params.start === 'string' ? params.start.trim() : '';
    const endIso = typeof params.end === 'string' ? params.end.trim() : '';
    if (!title || !startIso || !endIso) {
      throw new IntegrationActionError(
        'calendar_create requiere title, start y end (ISO).',
        400,
      );
    }
    const res = await fetchWithTimeout(
      fetchImpl,
      'https://www.googleapis.com/calendar/v3/calendars/primary/events',
      {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          summary: title,
          description:
            typeof params.description === 'string' ? params.description : undefined,
          start: { dateTime: startIso },
          end: { dateTime: endIso },
        }),
      },
    );
    if (!res.ok) {
      const snippet = await readErrorSnippet(res);
      throw new IntegrationActionError(
        `No se pudo crear el evento (HTTP ${res.status})${snippet}.`,
        mapUpstreamStatus(res.status),
      );
    }
    const created = (await res.json()) as { id?: string; htmlLink?: string };
    return {
      summary: `Evento "${title}" creado en Google Calendar.`,
      data: created,
    };
  }

  throw new IntegrationActionError(
    `Acción de Google Workspace no soportada: ${action}`,
    400,
  );
}

async function execGitHubAction(
  action: string,
  params: Record<string, unknown>,
  token: string,
  fetchImpl: typeof fetch,
): Promise<IntegrationExecResult> {
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'Quetzalcoatl-Control-Plane',
  };

  if (action === 'test') {
    const info = await validateProviderToken('github', token, fetchImpl);
    return {
      summary: `Conexión GitHub activa (${info.accountLabel}).`,
      data: info,
    };
  }

  if (action === 'list_repos') {
    const res = await fetchWithTimeout(
      fetchImpl,
      'https://api.github.com/user/repos?sort=updated&per_page=10',
      { headers },
    );
    if (!res.ok) {
      const snippet = await readErrorSnippet(res);
      throw new IntegrationActionError(
        `GitHub repos falló (HTTP ${res.status})${snippet}.`,
        mapUpstreamStatus(res.status),
      );
    }
    const repos = (await res.json()) as Array<{
      full_name: string;
      private: boolean;
      html_url: string;
    }>;
    const summary =
      repos.length === 0
        ? 'GitHub: no hay repositorios visibles.'
        : [
            `### Repositorios recientes (${repos.length})`,
            ...repos.map(
              (r) => `- **${r.full_name}** (${r.private ? 'privado' : 'público'})`,
            ),
          ].join('\n');
    return { summary, data: { repos } };
  }

  if (action === 'list_issues') {
    const repo = typeof params.repo === 'string' ? params.repo.trim() : '';
    if (!repo || !repo.includes('/')) {
      throw new IntegrationActionError('list_issues requiere repo (owner/repo).', 400);
    }
    const res = await fetchWithTimeout(
      fetchImpl,
      `https://api.github.com/repos/${repo}/issues?state=open&per_page=10`,
      { headers },
    );
    if (!res.ok) {
      const snippet = await readErrorSnippet(res);
      throw new IntegrationActionError(
        `GitHub issues falló (HTTP ${res.status})${snippet}.`,
        mapUpstreamStatus(res.status),
      );
    }
    const issues = (await res.json()) as Array<{
      number: number;
      title: string;
      html_url: string;
    }>;
    const summary =
      issues.length === 0
        ? `GitHub (${repo}): sin issues abiertos.`
        : [
            `### Issues abiertos en ${repo} (${issues.length})`,
            ...issues.map((i) => `- **#${i.number}** ${i.title}`),
          ].join('\n');
    return { summary, data: { issues } };
  }

  if (action === 'create_issue') {
    const repo = typeof params.repo === 'string' ? params.repo.trim() : '';
    const title = typeof params.title === 'string' ? params.title.trim() : '';
    const body = typeof params.body === 'string' ? params.body : '';
    if (!repo || !repo.includes('/') || !title) {
      throw new IntegrationActionError(
        'create_issue requiere repo (owner/repo) y title.',
        400,
      );
    }
    const res = await fetchWithTimeout(
      fetchImpl,
      `https://api.github.com/repos/${repo}/issues`,
      {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, body }),
      },
    );
    if (!res.ok) {
      const snippet = await readErrorSnippet(res);
      throw new IntegrationActionError(
        `No se pudo crear el issue (HTTP ${res.status})${snippet}.`,
        mapUpstreamStatus(res.status),
      );
    }
    const created = (await res.json()) as { number: number; html_url: string };
    return {
      summary: `Issue #${created.number} creado en ${repo}.`,
      data: created,
    };
  }

  throw new IntegrationActionError(`Acción de GitHub no soportada: ${action}`, 400);
}

async function execNotionAction(
  action: string,
  params: Record<string, unknown>,
  token: string,
  fetchImpl: typeof fetch,
): Promise<IntegrationExecResult> {
  const headers = {
    Authorization: `Bearer ${token}`,
    'Notion-Version': '2022-06-28',
    'Content-Type': 'application/json',
  };

  if (action === 'test') {
    const info = await validateProviderToken('notion', token, fetchImpl);
    return {
      summary: `Conexión Notion activa (${info.accountLabel}).`,
      data: info,
    };
  }

  if (action === 'search') {
    const query = typeof params.query === 'string' ? params.query.trim() : '';
    const res = await fetchWithTimeout(fetchImpl, 'https://api.notion.com/v1/search', {
      method: 'POST',
      headers,
      body: JSON.stringify({ query, page_size: 8 }),
    });
    if (!res.ok) {
      const snippet = await readErrorSnippet(res);
      throw new IntegrationActionError(
        `Notion search falló (HTTP ${res.status})${snippet}.`,
        mapUpstreamStatus(res.status),
      );
    }
    const json = (await res.json()) as {
      results?: Array<{
        id: string;
        object: string;
        properties?: Record<string, { title?: Array<{ plain_text?: string }> }>;
      }>;
    };
    const items = (json.results ?? []).map((r) => {
      const titleProp = Object.values(r.properties ?? {}).find((p) =>
        Array.isArray(p?.title),
      );
      const title =
        titleProp?.title?.map((t) => t.plain_text ?? '').join('') || '(sin título)';
      return { id: r.id, object: r.object, title };
    });
    const summary =
      items.length === 0
        ? 'Notion: sin resultados.'
        : [
            `### Resultados en Notion (${items.length})`,
            ...items.map((i) => `- **${i.title}** (\`${i.id}\`) · ${i.object}`),
          ].join('\n');
    return { summary, data: { results: items } };
  }

  if (action === 'read_page') {
    const pageId = typeof params.pageId === 'string' ? params.pageId.trim() : '';
    if (!pageId) {
      throw new IntegrationActionError('read_page requiere pageId.', 400);
    }
    const res = await fetchWithTimeout(
      fetchImpl,
      `https://api.notion.com/v1/blocks/${encodeURIComponent(pageId)}/children?page_size=50`,
      { headers },
    );
    if (!res.ok) {
      const snippet = await readErrorSnippet(res);
      throw new IntegrationActionError(
        `No se pudo leer la página de Notion (HTTP ${res.status})${snippet}.`,
        mapUpstreamStatus(res.status),
      );
    }
    const json = (await res.json()) as {
      results?: Array<{
        type?: string;
        [key: string]: unknown;
      }>;
    };
    const lines: string[] = [];
    for (const block of json.results ?? []) {
      const kind = block.type;
      if (!kind) continue;
      const body = block[kind] as { rich_text?: Array<{ plain_text?: string }> } | undefined;
      const text = body?.rich_text?.map((t) => t.plain_text ?? '').join('').trim();
      if (text) lines.push(text);
    }
    return {
      summary: `### Página Notion (${pageId})\n${lines.join('\n') || '(sin bloques de texto)'}`,
      data: { pageId, lines },
    };
  }

  throw new IntegrationActionError(`Acción de Notion no soportada: ${action}`, 400);
}

async function execSlackAction(
  action: string,
  params: Record<string, unknown>,
  token: string,
  fetchImpl: typeof fetch,
): Promise<IntegrationExecResult> {
  const headers = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };

  if (action === 'test') {
    const info = await validateProviderToken('slack', token, fetchImpl);
    return {
      summary: `Conexión Slack activa (${info.accountLabel}).`,
      data: info,
    };
  }

  if (action === 'list_channels') {
    const res = await fetchWithTimeout(
      fetchImpl,
      'https://slack.com/api/conversations.list?limit=15&types=public_channel,private_channel',
      { headers },
    );
    if (!res.ok) {
      const snippet = await readErrorSnippet(res);
      throw new IntegrationActionError(
        `Slack falló (HTTP ${res.status})${snippet}.`,
        mapUpstreamStatus(res.status),
      );
    }
    const json = (await res.json()) as {
      ok?: boolean;
      error?: string;
      channels?: Array<{ id: string; name: string }>;
    };
    if (!json.ok) {
      throw new IntegrationActionError(
        `Slack rechazó list_channels (${json.error ?? 'error'}).`,
        502,
      );
    }
    const channels = json.channels ?? [];
    const summary =
      channels.length === 0
        ? 'Slack: no hay canales visibles.'
        : [
            `### Canales de Slack (${channels.length})`,
            ...channels.map((c) => `- **#${c.name}** (\`${c.id}\`)`),
          ].join('\n');
    return { summary, data: { channels } };
  }

  if (action === 'post_message') {
    const channel =
      typeof params.channel === 'string' ? params.channel.trim() : '';
    const text = typeof params.text === 'string' ? params.text.trim() : '';
    if (!channel || !text) {
      throw new IntegrationActionError(
        'post_message requiere channel y text.',
        400,
      );
    }
    const res = await fetchWithTimeout(
      fetchImpl,
      'https://slack.com/api/chat.postMessage',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ channel, text }),
      },
    );
    if (!res.ok) {
      const snippet = await readErrorSnippet(res);
      throw new IntegrationActionError(
        `Slack post_message falló (HTTP ${res.status})${snippet}.`,
        mapUpstreamStatus(res.status),
      );
    }
    const json = (await res.json()) as { ok?: boolean; error?: string; ts?: string };
    if (!json.ok) {
      throw new IntegrationActionError(
        `Slack no pudo enviar el mensaje (${json.error ?? 'error'}).`,
        502,
      );
    }
    return {
      summary: `Mensaje enviado al canal ${channel} en Slack.`,
      data: json,
    };
  }

  throw new IntegrationActionError(`Acción de Slack no soportada: ${action}`, 400);
}

export async function executeIntegrationAction(
  provider: IntegrationProvider,
  action: string,
  params: Record<string, unknown>,
  accessToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<IntegrationExecResult> {
  switch (provider) {
    case 'google_workspace':
      return execGoogleAction(action, params, accessToken, fetchImpl);
    case 'github':
      return execGitHubAction(action, params, accessToken, fetchImpl);
    case 'notion':
      return execNotionAction(action, params, accessToken, fetchImpl);
    case 'slack':
      return execSlackAction(action, params, accessToken, fetchImpl);
  }
}
