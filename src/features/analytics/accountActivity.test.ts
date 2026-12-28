import { expect, test, vi } from 'vitest';

const fixture = vi.hoisted(() => ({
  account: { accountId: 'fixture-a', sessionRevision: 1, status: 'authenticated', getAccessToken: vi.fn(async () => 'fixture-token') },
  subscription: undefined as (() => void) | undefined,
}));
vi.mock('@/features/account/config', () => ({ API_BASE: 'https://api.fixture.test' }));
vi.mock('@/features/account/store', () => ({
  useAccount: {
    getState: () => fixture.account,
    subscribe: (callback: () => void) => { fixture.subscription = callback; },
  },
  captureAccountSessionOwner: () => {
    const account = fixture.account.accountId, revision = fixture.account.sessionRevision;
    return () => fixture.account.accountId === account && fixture.account.sessionRevision === revision;
  },
}));
vi.mock('@/shared/lib/platform', () => ({ isNativePlatform: () => false }));

import { accountActivityEnabled, initAccountActivity, setAccountActivityEnabled } from './accountActivity';

test('account activity defaults on, honors opt-out and never sends queued samples under another account', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-28T09:00:00Z'));
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  const dnt = vi.fn(() => '0');
  const previousDnt = Object.getOwnPropertyDescriptor(navigator, 'doNotTrack');
  Object.defineProperty(navigator, 'doNotTrack', { configurable: true, get: dnt });
  const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<{ ok: boolean; status: number }>>()
    .mockResolvedValue({ ok: true, status: 200 });
  vi.stubGlobal('fetch', fetchMock);
  localStorage.clear();
  const event = (kind = 'book_open') => window.dispatchEvent(new CustomEvent('dayenglish-activity', { detail: kind }));
  try {
    initAccountActivity();
    expect(accountActivityEnabled(fixture.account.accountId)).toBe(true);
    setAccountActivityEnabled('fixture-a', false);
    expect(accountActivityEnabled('fixture-a')).toBe(false);
    event();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(fetchMock).not.toHaveBeenCalled();

    setAccountActivityEnabled('fixture-a', true);
    window.dispatchEvent(new Event('pointerdown'));
    event();
    await vi.advanceTimersByTimeAsync(500);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const call = fetchMock.mock.calls[0];
    if (!call) throw new Error('Expected an activity request');
    const [url, init] = call;
    expect(url).toBe('https://api.fixture.test/v1/activity');
    const payload = JSON.parse(String(init.body));
    expect(payload.samples.map((sample: { kind: string }) => sample.kind)).toEqual(['book_open']);
    expect(Object.keys(payload.samples[0]).sort()).toEqual(['at','kind','platform']);
    expect(init.keepalive).toBe(true);
    event();
    await vi.advanceTimersByTimeAsync(500);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(29_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1].body)).samples[0].kind).toBe('active');

    event();
    visibility.mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(JSON.parse(String(fetchMock.mock.calls[2]?.[1].body)).samples[0].kind).toBe('book_open');
    expect(fetchMock.mock.calls[2]?.[1].keepalive).toBe(true);
    visibility.mockReturnValue('visible');

    event('practice_answered');
    fixture.account.accountId='fixture-b';
    fixture.account.sessionRevision++;
    fixture.subscription?.();
    expect(accountActivityEnabled('fixture-b')).toBe(true);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(fetchMock).toHaveBeenCalledTimes(3);

    dnt.mockReturnValue('1');
    event();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    dnt.mockReturnValue('0');
    localStorage.setItem('analytics.optOut', '1');
    event();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  } finally {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    if (previousDnt) Object.defineProperty(navigator, 'doNotTrack', previousDnt);
    else Reflect.deleteProperty(navigator, 'doNotTrack');
    localStorage.clear();
  }
});
