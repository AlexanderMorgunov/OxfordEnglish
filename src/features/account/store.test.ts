import { vi, test, expect, beforeEach } from 'vitest';
import type { Session } from './contract';

vi.mock('./config', () => ({ API_BASE: 'https://api.test', accountsEnabled: () => true }));
vi.mock('./api', () => ({
  ApiFailure: class ApiFailure extends Error {
    constructor(public code: string, public status: number, message?: string) {
      super(message ?? code);
    }
  },
  register: vi.fn(),
  login: vi.fn(),
  refresh: vi.fn(),
  logout: vi.fn(),
  listDevices: vi.fn(),
  deviceStart: vi.fn(),
  devicePoll: vi.fn(),
  deviceApprove: vi.fn(),
  deviceRevoke: vi.fn(),
  totpRecover: vi.fn(),
}));

import * as api from './api';
import { useAccount } from './store';
import { splitCredential, deriveVerifier } from './keys';
import { captureDataScope, invalidateDataScope } from './dataScope';
import { useWorkbenchDraft } from '@/features/vocab/workbench-draft';
import { useSessionResults } from '@/features/progress/sessionResults';

const session = (over: Partial<Session> = {}): Session => ({
  accountId: 'acc-1',
  deviceId: useAccount.getState().deviceId,
  accessToken: 'access-1',
  refreshToken: 'refresh-1',
  accessExpiresAt: Date.now() + 3_600_000,
  ...over,
});

beforeEach(() => {
  invalidateDataScope();
  localStorage.clear();
  sessionStorage.clear();
  useAccount.getState().confirmRecoveryKey();
  vi.clearAllMocks();
  useAccount.setState({ status: 'anonymous', accountId: null, accessToken: null, accessExpiresAt: 0, error: null });
});

test('an uncertain registration retries the same credentials and recovers an existing account', async () => {
  vi.mocked(api.register).mockRejectedValueOnce(new api.ApiFailure('network', 0));
  await expect(useAccount.getState().createAccount()).rejects.toThrow();
  vi.mocked(api.register).mockRejectedValueOnce(new api.ApiFailure('account_exists', 409));
  vi.mocked(api.login).mockResolvedValueOnce(session());
  const key = await useAccount.getState().createAccount();
  expect(api.register).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(vi.mocked(api.register).mock.calls[1]?.[0]) === JSON.stringify(vi.mocked(api.register).mock.calls[0]?.[0])).toBe(true);
  expect(api.login).toHaveBeenCalledWith(vi.mocked(api.register).mock.calls[0]?.[0]);
  expect(useAccount.getState().pendingRecoveryKey === key).toBe(true);
  useAccount.getState().confirmRecoveryKey();
  expect(useAccount.getState().pendingRecoveryKey).toBeNull();
  expect(sessionStorage.getItem('dayenglish.registration-draft')).toBeNull();
});

test('concurrent registration creates one account and retains its unconfirmed recovery key', async () => {
  vi.mocked(api.register).mockResolvedValue(session());
  const [one, two] = await Promise.all([useAccount.getState().createAccount(), useAccount.getState().createAccount()]);
  expect(one === two).toBe(true);
  expect(api.register).toHaveBeenCalledTimes(1);
  expect(useAccount.getState().pendingRecoveryKey === one).toBe(true);
  expect(sessionStorage.getItem('dayenglish.registration-draft')).not.toBeNull();
});

test('a late registration response cannot replace a different login or expose its key', async () => {
  let finish: (value: Session) => void = () => undefined;
  vi.mocked(api.register).mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  const registration = useAccount.getState().createAccount();
  const rejected = expect(registration).rejects.toMatchObject({ name: 'AbortError' });
  await vi.waitFor(() => expect(api.register).toHaveBeenCalledOnce());
  vi.mocked(api.login).mockResolvedValue(session({ accountId: 'other-account' }));
  await useAccount.getState().linkWithKey('0000-0000-0000-0000-0000-0000-00');
  finish(session());
  await rejected;
  expect(useAccount.getState().accountId).toBe('other-account');
  expect(useAccount.getState().pendingRecoveryKey).toBeNull();
  expect(sessionStorage.getItem('dayenglish.registration-draft')).toBeNull();
});

test('a cross-tab account change removes the unfinished registration key', async () => {
  vi.mocked(api.register).mockResolvedValue(session());
  await useAccount.getState().createAccount();
  expect(useAccount.getState().pendingRecoveryKey).not.toBeNull();
  localStorage.setItem('oxford-account', JSON.stringify({ ...session({ accountId: 'other-account' }), incarnation: 'another-login' }));
  window.dispatchEvent(new StorageEvent('storage', { key: 'oxford-account' }));
  expect(useAccount.getState().pendingRecoveryKey).toBeNull();
  expect(sessionStorage.getItem('dayenglish.registration-draft')).toBeNull();
});

test('first signup adopts drafts but invalidates in-flight work from the anonymous scope', async () => {
  const owned = captureDataScope();
  useWorkbenchDraft.getState().setDraft({ text: 'My unfinished translation.', owned });
  useWorkbenchDraft.getState().setMode('ai', owned);
  useSessionResults.getState().setDraft('signup.exercise', 'answer', 'Was');
  useSessionResults.getState().record('signup.exercise', false, []);
  vi.mocked(api.register).mockResolvedValue(session({ created: true }));
  await useAccount.getState().createAccount();
  expect(owned()).toBe(false);
  expect(useWorkbenchDraft.getState().draft.text).toBe('My unfinished translation.');
  expect(useWorkbenchDraft.getState().draft.owned()).toBe(true);
  expect(useWorkbenchDraft.getState().mode).toBe('ai');
  expect(useSessionResults.getState().drafts['signup.exercise']?.answer).toBe('Was');
  expect(useSessionResults.getState().results['signup.exercise']?.attempts).toBe(1);
  useWorkbenchDraft.getState().setDraft({ text: 'Late old callback', owned });
  expect(useWorkbenchDraft.getState().draft.text).toBe('My unfinished translation.');
});

test('signup after another owner signed out does not adopt their navigation drafts', async () => {
  localStorage.setItem('oxford-account', JSON.stringify({
    accountId: '', deviceId: 'd', refreshToken: '', dataOwner: 'previous-owner', fileOwner: 'previous-owner',
  }));
  useWorkbenchDraft.getState().setDraft({ text: 'Previous private text', owned: captureDataScope() });
  useSessionResults.getState().setDraft('signup.exercise', 'answer', 'Previous private answer');
  vi.mocked(api.register).mockResolvedValue(session({ created: true }));
  await useAccount.getState().createAccount();
  expect(useWorkbenchDraft.getState().draft.text).toBe('');
  expect(useSessionResults.getState().drafts).toEqual({});
});

test('linking an existing account does not adopt anonymous navigation drafts', async () => {
  useWorkbenchDraft.getState().setDraft({ text: 'Local draft', owned: captureDataScope() });
  vi.mocked(api.devicePoll).mockResolvedValue({ status: 'approved', session: session() });
  await useAccount.getState().pollDeviceLink('fixture-request');
  expect(useWorkbenchDraft.getState().draft.text).toBe('');
});

test('createAccount registers with derived credentials, returns the key, and persists the session', async () => {
  vi.mocked(api.register).mockResolvedValue(session({ created: true }));
  const key = await useAccount.getState().createAccount();

  expect(key).toMatch(/^[0-9A-Z-]+$/); // a formatted recovery key
  expect(api.register).toHaveBeenCalledTimes(1);
  const arg = vi.mocked(api.register).mock.calls[0]![0];
  expect(arg.accountId).toEqual(expect.any(String));
  expect(arg.verifier).toEqual(expect.any(String));
  expect(arg.accountId).not.toBe(arg.verifier); // distinct derivations, never the raw key

  expect(useAccount.getState().status).toBe('authenticated');
  expect(useAccount.getState().accountId).toBe('acc-1');
  expect(JSON.parse(localStorage.getItem('oxford-account')!).refreshToken).toBe('refresh-1');
  // Access token is kept in memory, never persisted.
  expect(localStorage.getItem('oxford-account')).not.toContain('access-1');
});

test('getAccessToken single-flights refresh: two concurrent callers → one refresh call', async () => {
  // Authenticated with an already-expired access token + a persisted refresh token.
  localStorage.setItem('oxford-account', JSON.stringify({ accountId: 'acc-1', deviceId: 'd', refreshToken: 'refresh-1' }));
  useAccount.setState({ status: 'authenticated', accountId: 'acc-1', accessToken: 'stale', accessExpiresAt: Date.now() - 1000 });

  let resolve!: (s: Session) => void;
  vi.mocked(api.refresh).mockReturnValue(new Promise<Session>((r) => { resolve = r; }));

  const p = Promise.all([useAccount.getState().getAccessToken(), useAccount.getState().getAccessToken()]);
  await vi.waitFor(() => expect(api.refresh).toHaveBeenCalledOnce());
  resolve(session({ accessToken: 'fresh', refreshToken: 'refresh-2' }));
  const [a, b] = await p;

  expect(api.refresh).toHaveBeenCalledTimes(1); // single-flight
  expect(a).toBe('fresh');
  expect(b).toBe('fresh');
  expect(JSON.parse(localStorage.getItem('oxford-account')!).refreshToken).toBe('refresh-2'); // rotated
});

test('a reused refresh token drops the session to anonymous (local data untouched)', async () => {
  localStorage.setItem('oxford-account', JSON.stringify({ accountId: 'acc-1', deviceId: 'd', refreshToken: 'refresh-1' }));
  useAccount.setState({ status: 'authenticated', accountId: 'acc-1', accessToken: 'x', accessExpiresAt: Date.now() - 1 });
  vi.mocked(api.refresh).mockRejectedValue(new api.ApiFailure('refresh_reused', 401));

  await useAccount.getState().refresh();

  expect(useAccount.getState().status).toBe('anonymous');
  expect(JSON.parse(localStorage.getItem('oxford-account')!).refreshToken).toBe('');
});

test('logout revokes server-side and clears the session', async () => {
  localStorage.setItem('oxford-account', JSON.stringify({ accountId: 'acc-1', deviceId: 'd', refreshToken: 'refresh-1' }));
  useAccount.setState({ status: 'authenticated', accountId: 'acc-1', accessToken: 'x', accessExpiresAt: Date.now() + 1000 });
  vi.mocked(api.logout).mockResolvedValue(undefined);

  await useAccount.getState().logout();

  expect(api.logout).toHaveBeenCalledWith('refresh-1');
  expect(useAccount.getState().status).toBe('anonymous');
  expect(useAccount.getState().accountId).toBeNull();
});

test('pollDeviceLink adopts the session on approval (this device becomes signed in)', async () => {
  vi.mocked(api.devicePoll).mockResolvedValue({ status: 'approved', session: session({ accessToken: 'linked', refreshToken: 'refresh-linked' }) });

  const status = await useAccount.getState().pollDeviceLink('req-1');

  expect(status).toBe('approved');
  expect(useAccount.getState().status).toBe('authenticated');
  expect(useAccount.getState().accessToken).toBe('linked');
  expect(JSON.parse(localStorage.getItem('oxford-account')!).refreshToken).toBe('refresh-linked');
});

test('pollDeviceLink while pending leaves the device anonymous', async () => {
  vi.mocked(api.devicePoll).mockResolvedValue({ status: 'pending' });

  const status = await useAccount.getState().pollDeviceLink('req-1');

  expect(status).toBe('pending');
  expect(useAccount.getState().status).toBe('anonymous');
});

test('approveDevice sends the code with a fresh access token and returns the new device name', async () => {
  localStorage.setItem('oxford-account', JSON.stringify({ accountId: 'acc-1', deviceId: 'd', refreshToken: 'refresh-1' }));
  useAccount.setState({ status: 'authenticated', accountId: 'acc-1', accessToken: 'access-1', accessExpiresAt: Date.now() + 3_600_000 });
  vi.mocked(api.deviceApprove).mockResolvedValue({ deviceName: 'New Phone' });

  const name = await useAccount.getState().approveDevice('  CODE1234  ');

  expect(name).toBe('New Phone');
  expect(api.deviceApprove).toHaveBeenCalledWith('access-1', 'CODE1234'); // trimmed
});

test('revokeDevice calls the API with a fresh access token', async () => {
  localStorage.setItem('oxford-account', JSON.stringify({ accountId: 'acc-1', deviceId: 'd', refreshToken: 'refresh-1' }));
  useAccount.setState({ status: 'authenticated', accountId: 'acc-1', accessToken: 'access-1', accessExpiresAt: Date.now() + 3_600_000 });
  vi.mocked(api.deviceRevoke).mockResolvedValue(undefined);

  await useAccount.getState().revokeDevice('device-x');

  expect(api.deviceRevoke).toHaveBeenCalledWith('access-1', 'device-x');
});

test('recoverWithTotp rebinds a NEW key onto the account and returns a composite credential', async () => {
  vi.mocked(api.totpRecover).mockResolvedValue(session({ accountId: 'acc-original' }));

  const composite = await useAccount.getState().recoverWithTotp('acc-original', '123456');

  const arg = vi.mocked(api.totpRecover).mock.calls[0]![0];
  expect(arg.accountId).toBe('acc-original');
  expect(arg.code).toBe('123456');
  expect(arg.verifier).toEqual(expect.any(String));

  // The composite must carry the id and a key that derives the verifier just sent.
  const parts = splitCredential(composite);
  expect(parts.accountId).toBe('acc-original');
  expect(await deriveVerifier(parts.key)).toBe(arg.verifier);

  expect(useAccount.getState().status).toBe('authenticated');
  expect(useAccount.getState().accountId).toBe('acc-original');
});

test('the composite carries the id the SERVER returned, not the one that was typed', async () => {
  // A typo in the typed id would otherwise be baked into the only credential the user has left.
  vi.mocked(api.totpRecover).mockResolvedValue(session({ accountId: 'acc-canonical' }));
  const composite = await useAccount.getState().recoverWithTotp('  acc-canonical  ', ' 123456 ');

  expect(splitCredential(composite).accountId).toBe('acc-canonical');
  expect(vi.mocked(api.totpRecover).mock.calls[0]![0].accountId).toBe('acc-canonical'); // trimmed
});

test('a failed recovery surfaces the server code and leaves the session alone', async () => {
  vi.mocked(api.totpRecover).mockRejectedValue(new api.ApiFailure('totp_invalid', 401));
  await expect(useAccount.getState().recoverWithTotp('acc-1', '000000')).rejects.toThrow();
  expect(useAccount.getState().error).toBe('totp_invalid');
  expect(useAccount.getState().status).toBe('anonymous');
});
