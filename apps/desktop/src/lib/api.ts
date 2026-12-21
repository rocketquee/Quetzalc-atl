import type {
  AIProvider,
  AuthProvider,
  AuthSessionResponse,
  ByokScope,
  ByokStorageMode,
  ContextSnapshot,
  CreateInvitationResponse,
  InvitationSummary,
  KanbanColumn,
  KanbanPriority,
  KanbanTask,
  MaskedProviderKey,
  PreflightSecurityReport,
  WorkspaceMember,
  WorkspaceRole,
} from '@quetzalcoatl/contracts';

const API_BASE = '';

export interface ProviderInfo {
  id: AIProvider;
  displayName: string;
  defaultModels: Array<{ id: string; label: string; provider: AIProvider }>;
}

async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
  token?: string | null,
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string> | undefined) ?? {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });
  if (!res.ok) {
    let message = `Error HTTP ${res.status}`;
    try {
      const err = (await res.json()) as { error?: string };
      if (err.error) message = err.error;
    } catch {
      // ignore json error
    }
    throw new Error(message);
  }
  return (await res.json()) as T;
}

export const api = {
  devLogin(payload: {
    email: string;
    displayName: string;
    provider: AuthProvider;
    preferredRole?: WorkspaceRole;
  }) {
    return apiFetch<AuthSessionResponse>('/api/auth/dev-login', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  me(token: string) {
    return apiFetch<{
      user: AuthSessionResponse['user'];
      memberships: AuthSessionResponse['memberships'];
      defaultWorkspace: {
        id: string;
        name: string;
        slug: string;
        allowedProviders: AIProvider[];
      };
    }>('/api/auth/me', {}, token);
  },

  listProviders() {
    return apiFetch<{ providers: ProviderInfo[] }>('/api/providers');
  },

  getActiveContext(workspaceId: string, token: string) {
    return apiFetch<{ context: ContextSnapshot }>(
      `/api/workspaces/${workspaceId}/context/active`,
      {},
      token,
    );
  },

  listKeys(workspaceId: string, token: string) {
    return apiFetch<{ keys: MaskedProviderKey[] }>(
      `/api/workspaces/${workspaceId}/keys`,
      {},
      token,
    );
  },

  createKey(
    workspaceId: string,
    token: string,
    payload: {
      provider: AIProvider;
      scope: ByokScope;
      storageMode: ByokStorageMode;
      label: string;
      apiKey?: string;
      last4Hint?: string;
    },
  ) {
    return apiFetch<{ key: MaskedProviderKey }>(
      `/api/workspaces/${workspaceId}/keys`,
      { method: 'POST', body: JSON.stringify(payload) },
      token,
    );
  },

  deleteKey(workspaceId: string, keyId: string, token: string) {
    return apiFetch<{ ok: boolean }>(
      `/api/workspaces/${workspaceId}/keys/${keyId}`,
      { method: 'DELETE' },
      token,
    );
  },

  listTasks(workspaceId: string, token: string) {
    return apiFetch<{ tasks: KanbanTask[] }>(
      `/api/workspaces/${workspaceId}/tasks`,
      {},
      token,
    );
  },

  createTask(
    workspaceId: string,
    token: string,
    payload: {
      title: string;
      description?: string;
      column: KanbanColumn;
      priority: KanbanPriority;
      labels: string[];
      dueDate?: string | null;
      changesetId?: string | null;
    },
  ) {
    return apiFetch<{ task: KanbanTask }>(
      `/api/workspaces/${workspaceId}/tasks`,
      { method: 'POST', body: JSON.stringify(payload) },
      token,
    );
  },

  updateTask(
    workspaceId: string,
    taskId: string,
    token: string,
    patch: Partial<{
      column: KanbanColumn;
      priority: KanbanPriority;
      title: string;
      dueDate: string | null;
    }>,
  ) {
    return apiFetch<{ task: KanbanTask }>(
      `/api/workspaces/${workspaceId}/tasks/${taskId}`,
      { method: 'PATCH', body: JSON.stringify(patch) },
      token,
    );
  },

  listInvitations(workspaceId: string, token: string) {
    return apiFetch<{ invitations: InvitationSummary[] }>(
      `/api/workspaces/${workspaceId}/invitations`,
      {},
      token,
    );
  },

  createInvitation(
    workspaceId: string,
    token: string,
    payload: { role: 'admin' | 'member'; maxUses: number; expiresInHours: number; note?: string },
  ) {
    return apiFetch<CreateInvitationResponse>(
      `/api/workspaces/${workspaceId}/invitations`,
      { method: 'POST', body: JSON.stringify(payload) },
      token,
    );
  },

  revokeInvitation(workspaceId: string, invitationId: string, token: string) {
    return apiFetch<{ invitation: InvitationSummary }>(
      `/api/workspaces/${workspaceId}/invitations/${invitationId}/revoke`,
      { method: 'POST' },
      token,
    );
  },

  redeemInvitation(token: string, code: string) {
    return apiFetch<{ membership: AuthSessionResponse['memberships'][number] }>(
      '/api/invitations/redeem',
      { method: 'POST', body: JSON.stringify({ code }) },
      token,
    );
  },

  listMembers(workspaceId: string, token: string) {
    return apiFetch<{ members: WorkspaceMember[] }>(
      `/api/workspaces/${workspaceId}/members`,
      {},
      token,
    );
  },

  revokeMember(workspaceId: string, memberUserId: string, token: string) {
    return apiFetch<{ ok: boolean }>(
      `/api/workspaces/${workspaceId}/members/${memberUserId}/revoke`,
      { method: 'POST' },
      token,
    );
  },

  runPreflight(
    workspaceId: string,
    token: string,
    payload: { filePaths: string[]; diffContent: string },
  ) {
    return apiFetch<{ report: PreflightSecurityReport }>(
      `/api/workspaces/${workspaceId}/security/preflight`,
      { method: 'POST', body: JSON.stringify(payload) },
      token,
    );
  },

  async streamChat(params: {
    workspaceId: string;
    token: string;
    provider: AIProvider;
    modelId: string;
    messages: Array<{ role: 'user' | 'assistant'; content: string }>;
    localProviderKey?: string | null;
    onDelta: (text: string) => void;
    onError: (err: string) => void;
  }) {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${params.token}`,
    };
    if (params.localProviderKey) {
      headers['x-local-provider-key'] = params.localProviderKey;
    }

    const res = await fetch(
      `/api/workspaces/${params.workspaceId}/chat/stream`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          provider: params.provider,
          modelId: params.modelId,
          messages: params.messages,
          includeContext: true,
        }),
      },
    );

    if (!res.ok || !res.body) {
      const errBody = await res.text();
      params.onError(errBody || `HTTP ${res.status}`);
      return;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith('data:')) continue;
          const payload = JSON.parse(trimmed.slice(5).trim()) as {
            type: string;
            text?: string;
            error?: string;
          };
          if (payload.type === 'delta' && payload.text) {
            params.onDelta(payload.text);
          } else if (payload.type === 'error' && payload.error) {
            params.onError(payload.error);
          }
        }
      }
    } finally {
      reader.releaseLock();
    }
  },
};
