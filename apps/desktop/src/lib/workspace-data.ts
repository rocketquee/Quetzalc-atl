import type { ChangeSetFileStat } from '../components/live-execution/index.ts';
import type { DiffFilePreview } from '../components/workspace/RightDock.tsx';

export const PHASE1_CHANGESET_FILES: ChangeSetFileStat[] = [
  { path: 'apps/api/src/routes/invitations.ts', additions: 192, deletions: 0 },
  {
    path: 'packages/crypto/src/envelope.ts',
    additions: 128,
    deletions: 0,
    protectedPath: true,
  },
  {
    path: '.github/workflows/ci.yml',
    additions: 94,
    deletions: 0,
    protectedPath: true,
  },
  { path: 'apps/desktop/src/App.tsx', additions: 112, deletions: 34 },
];

export const PHASE1_DIFF_PREVIEWS: DiffFilePreview[] = [
  {
    path: 'packages/crypto/src/envelope.ts',
    protectedPath: true,
    lines: [
      { type: 'ctx', text: 'export class EnvelopeCipher {' },
      { type: 'add', text: '  async encryptSecret(plaintext: string) {' },
      { type: 'add', text: '    const dek = randomBytes(32);' },
      { type: 'add', text: '    const iv = randomBytes(12);' },
      { type: 'add', text: "    const cipher = createCipheriv('aes-256-gcm', dek, iv);" },
      { type: 'add', text: '    const wrapped = await this.kms.wrapDek(dek);' },
      { type: 'add', text: '    return { algorithm: "aes-256-gcm", wrapped, ... };' },
      { type: 'ctx', text: '  }' },
      { type: 'ctx', text: '}' },
    ],
  },
  {
    path: '.github/workflows/ci.yml',
    protectedPath: true,
    lines: [
      { type: 'add', text: 'jobs:' },
      { type: 'add', text: '  lint-typecheck-test:' },
      { type: 'add', text: '    runs-on: ubuntu-latest' },
      { type: 'add', text: '  secret-scan:' },
      { type: 'add', text: '    uses: gitleaks/gitleaks-action@v2' },
      { type: 'add', text: '  protected-paths-and-supply-chain:' },
      { type: 'add', text: '    run: pnpm audit --audit-level=high' },
    ],
  },
  {
    path: 'apps/api/src/routes/invitations.ts',
    lines: [
      { type: 'ctx', text: "app.post('/api/workspaces/:workspaceId/invitations', async (req) => {" },
      { type: 'add', text: "  const role = await requireWorkspaceRole(reply, store, workspaceId, auth.userId, ['owner', 'admin']);" },
      { type: 'add', text: '  const code = generateInvitationCode(); // QTZ-XXXX-XXXX' },
      { type: 'add', text: '  const codeHash = sha256Hex(code);' },
      { type: 'add', text: '  return reply.code(201).send({ invitation, code });' },
      { type: 'ctx', text: '});' },
    ],
  },
  {
    path: 'apps/desktop/src/App.tsx',
    lines: [
      { type: 'del', text: '<div className="flex h-screen overflow-hidden">' },
      { type: 'add', text: '<div className="flex h-screen overflow-hidden bg-[var(--surface-canvas)]">' },
      { type: 'add', text: '  <Sidebar activityGroups={...} modules={NAV_ITEMS} />' },
      { type: 'add', text: '  <MainWorkspacePane />' },
      { type: 'add', text: '  {dockOpen && <RightDock activeTab={dockTab} />}' },
      { type: 'ctx', text: '</div>' },
    ],
  },
];
