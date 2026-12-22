import { createHash, createSign } from 'node:crypto';
import type { CheckRunSummary } from '@quetzalcoatl/contracts';

export class GitHubConflictError extends Error {
  readonly statusCode = 409;
  constructor(message: string) {
    super(message);
    this.name = 'GitHubConflictError';
  }
}

export interface CreateBranchAndCommitInput {
  repoFullName: string;
  installationId: string;
  baseBranch: string;
  branchName: string;
  commitMessage: string;
  files: Array<{ path: string; content: string }>;
}

export interface OpenPullRequestInput {
  repoFullName: string;
  installationId: string;
  headBranch: string;
  baseBranch: string;
  title: string;
  body: string;
}

export interface MergePullRequestInput {
  repoFullName: string;
  installationId: string;
  prNumber: number;
  expectedHeadSha: string;
  commitTitle: string;
  mergeMethod: 'squash' | 'merge' | 'rebase';
}

export interface GitHubGateway {
  readonly isConfigured: boolean;
  createBranchAndCommit(
    input: CreateBranchAndCommitInput,
  ): Promise<{ headSha: string; branchName: string; simulated: boolean }>;
  openPullRequest(
    input: OpenPullRequestInput,
  ): Promise<{ prNumber: number; prUrl: string; simulated: boolean }>;
  listCheckRuns(params: {
    repoFullName: string;
    installationId: string;
    ref: string;
  }): Promise<CheckRunSummary[]>;
  mergePullRequest(
    input: MergePullRequestInput,
  ): Promise<{ merged: boolean; mergeSha: string; simulated: boolean }>;
  commentOnPullRequest(params: {
    repoFullName: string;
    installationId: string;
    prNumber: number;
    body: string;
  }): Promise<{ ok: boolean; simulated: boolean }>;
  closePullRequest(params: {
    repoFullName: string;
    installationId: string;
    prNumber: number;
  }): Promise<{ closed: boolean; simulated: boolean }>;
}

export interface GitHubAppClientOptions {
  appId?: string;
  privateKey?: string;
  apiBaseUrl?: string;
  fetchImpl?: typeof fetch;
}

interface CachedToken {
  token: string;
  expiresAtMs: number;
}

function base64Url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

function deterministicSha(seed: string): string {
  return createHash('sha1').update(seed).digest('hex');
}

export const MINIMUM_GITHUB_APP_PERMISSIONS = {
  contents: 'write',
  pull_requests: 'write',
  checks: 'read',
  metadata: 'read',
} as const;

export class GitHubAppClient implements GitHubGateway {
  readonly isConfigured: boolean;
  private readonly appId?: string;
  private readonly privateKey?: string;
  private readonly apiBaseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly tokenCache = new Map<string, CachedToken>();

  constructor(options: GitHubAppClientOptions = {}) {
    this.appId = options.appId;
    this.privateKey = options.privateKey?.replace(/\\n/g, '\n');
    this.apiBaseUrl = (options.apiBaseUrl ?? 'https://api.github.com').replace(
      /\/+$/,
      '',
    );
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.isConfigured = Boolean(this.appId && this.privateKey);
  }

  private signAppJwt(): string {
    if (!this.appId || !this.privateKey) {
      throw new Error('GitHub App credentials are not configured');
    }
    const now = Math.floor(Date.now() / 1000);
    const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const payload = base64Url(
      JSON.stringify({
        iat: now - 60,
        exp: now + 540,
        iss: this.appId,
      }),
    );
    const signingInput = `${header}.${payload}`;
    const signer = createSign('RSA-SHA256');
    signer.update(signingInput);
    signer.end();
    const signature = signer.sign(this.privateKey).toString('base64url');
    return `${signingInput}.${signature}`;
  }

  private async getInstallationToken(installationId: string): Promise<string> {
    const cached = this.tokenCache.get(installationId);
    if (cached && cached.expiresAtMs > Date.now() + 60_000) {
      return cached.token;
    }

    const appJwt = this.signAppJwt();
    const res = await this.fetchImpl(
      `${this.apiBaseUrl}/app/installations/${encodeURIComponent(installationId)}/access_tokens`,
      {
        method: 'POST',
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${appJwt}`,
          'X-GitHub-Api-Version': '2022-11-28',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          permissions: MINIMUM_GITHUB_APP_PERMISSIONS,
        }),
      },
    );

    if (!res.ok) {
      throw new Error(`GitHub App token error: HTTP ${res.status}`);
    }
    const data = (await res.json()) as { token: string; expires_at: string };
    this.tokenCache.set(installationId, {
      token: data.token,
      expiresAtMs: Date.parse(data.expires_at),
    });
    return data.token;
  }

  private async request<T>(
    installationId: string,
    path: string,
    init: RequestInit = {},
  ): Promise<T> {
    const token = await this.getInstallationToken(installationId);
    const res = await this.fetchImpl(`${this.apiBaseUrl}${path}`, {
      ...init,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        'Content-Type': 'application/json',
        ...((init.headers as Record<string, string> | undefined) ?? {}),
      },
    });
    if (res.status === 409) {
      const text = await res.text();
      throw new GitHubConflictError(
        `GitHub rechazó la operación por conflicto (409): ${text.slice(0, 200)}`,
      );
    }
    if (!res.ok) {
      throw new Error(`GitHub API ${path} error: HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  }

  async createBranchAndCommit(
    input: CreateBranchAndCommitInput,
  ): Promise<{ headSha: string; branchName: string; simulated: boolean }> {
    if (!this.isConfigured) {
      return {
        headSha: deterministicSha(
          `${input.repoFullName}:${input.branchName}:${input.commitMessage}:${Date.now()}`,
        ),
        branchName: input.branchName,
        simulated: true,
      };
    }

    const baseRef = await this.request<{ object: { sha: string } }>(
      input.installationId,
      `/repos/${input.repoFullName}/git/ref/heads/${encodeURIComponent(input.baseBranch)}`,
    );
    const baseCommitSha = baseRef.object.sha;

    const baseCommit = await this.request<{ tree: { sha: string } }>(
      input.installationId,
      `/repos/${input.repoFullName}/git/commits/${baseCommitSha}`,
    );

    const tree = await this.request<{ sha: string }>(
      input.installationId,
      `/repos/${input.repoFullName}/git/trees`,
      {
        method: 'POST',
        body: JSON.stringify({
          base_tree: baseCommit.tree.sha,
          tree: input.files.map((f) => ({
            path: f.path,
            mode: '100644',
            type: 'blob',
            content: f.content,
          })),
        }),
      },
    );

    const commit = await this.request<{ sha: string }>(
      input.installationId,
      `/repos/${input.repoFullName}/git/commits`,
      {
        method: 'POST',
        body: JSON.stringify({
          message: input.commitMessage,
          tree: tree.sha,
          parents: [baseCommitSha],
        }),
      },
    );

    await this.request(
      input.installationId,
      `/repos/${input.repoFullName}/git/refs`,
      {
        method: 'POST',
        body: JSON.stringify({
          ref: `refs/heads/${input.branchName}`,
          sha: commit.sha,
        }),
      },
    );

    return {
      headSha: commit.sha,
      branchName: input.branchName,
      simulated: false,
    };
  }

  async openPullRequest(
    input: OpenPullRequestInput,
  ): Promise<{ prNumber: number; prUrl: string; simulated: boolean }> {
    if (!this.isConfigured) {
      const pseudoNum =
        100 +
        (Number.parseInt(
          deterministicSha(`${input.repoFullName}:${input.headBranch}`).slice(0, 4),
          16,
        ) %
          800);
      return {
        prNumber: pseudoNum,
        prUrl: `https://github.com/${input.repoFullName}/pull/${pseudoNum}`,
        simulated: true,
      };
    }

    const pr = await this.request<{ number: number; html_url: string }>(
      input.installationId,
      `/repos/${input.repoFullName}/pulls`,
      {
        method: 'POST',
        body: JSON.stringify({
          title: input.title,
          body: input.body,
          head: input.headBranch,
          base: input.baseBranch,
        }),
      },
    );
    return {
      prNumber: pr.number,
      prUrl: pr.html_url,
      simulated: false,
    };
  }

  async listCheckRuns(params: {
    repoFullName: string;
    installationId: string;
    ref: string;
  }): Promise<CheckRunSummary[]> {
    if (!this.isConfigured) {
      return [];
    }
    const data = await this.request<{
      check_runs: Array<{
        name: string;
        status: 'queued' | 'in_progress' | 'completed';
        conclusion: CheckRunSummary['conclusion'];
        html_url: string | null;
      }>;
    }>(
      params.installationId,
      `/repos/${params.repoFullName}/commits/${encodeURIComponent(params.ref)}/check-runs`,
    );
    return data.check_runs.map((run) => ({
      name: run.name,
      status: run.status,
      conclusion: run.conclusion,
      detailsUrl: run.html_url,
    }));
  }

  async mergePullRequest(
    input: MergePullRequestInput,
  ): Promise<{ merged: boolean; mergeSha: string; simulated: boolean }> {
    if (!this.isConfigured) {
      return {
        merged: true,
        mergeSha: deterministicSha(
          `merge:${input.repoFullName}:${input.prNumber}:${input.expectedHeadSha}`,
        ),
        simulated: true,
      };
    }

    const res = await this.request<{ merged: boolean; sha: string }>(
      input.installationId,
      `/repos/${input.repoFullName}/pulls/${input.prNumber}/merge`,
      {
        method: 'PUT',
        body: JSON.stringify({
          sha: input.expectedHeadSha,
          commit_title: input.commitTitle,
          merge_method: input.mergeMethod,
        }),
      },
    );
    return {
      merged: res.merged,
      mergeSha: res.sha,
      simulated: false,
    };
  }

  async commentOnPullRequest(params: {
    repoFullName: string;
    installationId: string;
    prNumber: number;
    body: string;
  }): Promise<{ ok: boolean; simulated: boolean }> {
    if (!this.isConfigured) {
      return { ok: true, simulated: true };
    }
    await this.request(
      params.installationId,
      `/repos/${params.repoFullName}/issues/${params.prNumber}/comments`,
      {
        method: 'POST',
        body: JSON.stringify({ body: params.body }),
      },
    );
    return { ok: true, simulated: false };
  }

  async closePullRequest(params: {
    repoFullName: string;
    installationId: string;
    prNumber: number;
  }): Promise<{ closed: boolean; simulated: boolean }> {
    if (!this.isConfigured) {
      return { closed: true, simulated: true };
    }
    await this.request(
      params.installationId,
      `/repos/${params.repoFullName}/pulls/${params.prNumber}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ state: 'closed' }),
      },
    );
    return { closed: true, simulated: false };
  }
}
