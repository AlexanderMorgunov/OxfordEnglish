import { beforeEach, expect, test, vi } from 'vitest';

vi.mock('./config', () => ({ API_BASE: 'https://api.test', accountsEnabled: () => true }));
vi.mock('./api', () => ({
  ApiFailure: class ApiFailure extends Error {
    constructor(public code: string, public status: number) { super(code); }
  },
  refresh: vi.fn(),
}));

beforeEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.resetModules();
  localStorage.clear();
});

test('cold start retains a legacy persisted session when refresh is offline', async () => {
  const persisted = { accountId: 'synthetic-account', deviceId: 'synthetic-device', refreshToken: 'synthetic-refresh' };
  localStorage.setItem('oxford-account', JSON.stringify(persisted));
  const api = await import('./api');
  vi.mocked(api.refresh).mockRejectedValue(new api.ApiFailure('network', 0));
  const { useAccount } = await import('./store');
  expect(useAccount.getState().status).toBe('authenticated');
  expect(useAccount.getState().accessToken).toBeNull();
  await useAccount.getState().refresh();
  expect(useAccount.getState().status).toBe('authenticated');
  const pending = JSON.parse(localStorage.getItem('oxford-account')!);
  expect(pending).toEqual({ ...persisted, rotationId: expect.any(String) });
  expect(api.refresh).toHaveBeenCalledWith(persisted.refreshToken, pending.rotationId);
  const { sessionDiagnostics } = await import('./session-diagnostics');
  expect(sessionDiagnostics().map(({ event }) => event)).toEqual(['session_present', 'refresh_network']);
  vi.resetModules();
  const restartedApi = await import('./api');
  vi.mocked(restartedApi.refresh).mockResolvedValue({ ...persisted, refreshToken: 'synthetic-successor', accessToken: 'synthetic-access', accessExpiresAt: Date.now() + 600_000 });
  const { useAccount: restarted } = await import('./store');
  expect(await restarted.getState().getAccessToken()).toBe('synthetic-access');
  expect(restartedApi.refresh).toHaveBeenLastCalledWith(persisted.refreshToken, pending.rotationId);
  expect(JSON.parse(localStorage.getItem('oxford-account')!)).not.toHaveProperty('rotationId');
});

test.each(['{}', '{', 'null'])('damaged account storage %s boots anonymously with safe diagnostics', async (raw) => {
  localStorage.setItem('oxford-account', raw);
  const { useAccount } = await import('./store');
  expect(useAccount.getState().status).toBe('anonymous');
  const { sessionDiagnostics } = await import('./session-diagnostics');
  expect(sessionDiagnostics().some(({ event }) => event === 'storage_invalid' || event === 'storage_read_failed')).toBe(true);
  expect(JSON.stringify(sessionDiagnostics())).not.toContain(raw.length > 2 ? raw : 'synthetic-secret');
});

test('a legacy session without device identity retains its refresh credential', async () => {
  localStorage.setItem('oxford-account', JSON.stringify({ accountId: 'synthetic-account', refreshToken: 'synthetic-refresh' }));
  const api = await import('./api');
  vi.mocked(api.refresh).mockResolvedValue({ accountId: 'synthetic-account', deviceId: 'original-device', refreshToken: 'synthetic-next', accessToken: 'synthetic-access', accessExpiresAt: Date.now() + 600_000 });
  const { useAccount } = await import('./store');
  expect(useAccount.getState().status).toBe('authenticated');
  expect(await useAccount.getState().getAccessToken()).toBe('synthetic-access');
  expect(useAccount.getState().deviceId).toBe('original-device');
});

test('a malformed stored rotation identity is regenerated before refresh', async () => {
  localStorage.setItem('oxford-account', JSON.stringify({ accountId: 'synthetic-account', deviceId: 'synthetic-device', refreshToken: 'synthetic-refresh', rotationId: 'bad' }));
  const api = await import('./api');
  const { RotationIdSchema } = await import('./contract');
  vi.mocked(api.refresh).mockImplementation(async (token, rotationId) => {
    expect(token).toBe('synthetic-refresh');
    expect(RotationIdSchema.safeParse(rotationId).success).toBe(true);
    return { accountId: 'synthetic-account', deviceId: 'synthetic-device', refreshToken: 'synthetic-next', accessToken: 'synthetic-access', accessExpiresAt: Date.now() + 600_000 };
  });
  const { useAccount } = await import('./store');
  expect(await useAccount.getState().getAccessToken()).toBe('synthetic-access');
  expect(JSON.parse(localStorage.getItem('oxford-account')!)).not.toHaveProperty('rotationId');
});
