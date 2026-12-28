import { API_BASE } from '@/features/account/config';
import { captureAccountSessionOwner, useAccount } from '@/features/account/store';
import { isNativePlatform } from '@/shared/lib/platform';

const PREFERENCE_PREFIX = 'analytics.accountActivity.';
const SLOT_MS = 30_000;
const IDLE_MS = 120_000;
const EVENTS = new Set([
  'day_complete', 'practice_answered', 'book_open', 'review_session_completed',
  'text_translate_free_success', 'text_translate_ai_success',
]);
type Sample = { at: number; kind: string; platform: 'web' | 'android' };
let queued: Sample[] = [];
const sampledSlots = new Map<string, number>();
let owner = '';
let revision = -1;
let flushing = false;
let initialized = false;
let lastInteraction = 0;
let lastTick = 0;
let flushTimer: number | undefined;

function scheduleFlush(): void {
  if (flushTimer !== undefined) return;
  flushTimer = window.setTimeout(() => {
    flushTimer = undefined;
    void flush();
  }, 500);
}

export function accountActivityEnabled(accountId: string | null): boolean {
  try { return Boolean(accountId && localStorage.getItem(PREFERENCE_PREFIX + accountId) !== '0'); }
  catch { return false; }
}
export function accountActivityAllowed(accountId: string | null): boolean {
  try {
    return Boolean(API_BASE && accountActivityEnabled(accountId) &&
      localStorage.getItem('analytics.optOut') !== '1' &&
      navigator.doNotTrack !== '1' && navigator.doNotTrack !== 'yes');
  } catch { return false; }
}
export function setAccountActivityEnabled(accountId: string, enabled: boolean): void {
  if (enabled) localStorage.removeItem(PREFERENCE_PREFIX + accountId);
  else localStorage.setItem(PREFERENCE_PREFIX + accountId, '0');
  queued = [];
  sampledSlots.clear();
  lastTick = Date.now();
  lastInteraction = enabled ? lastTick : 0;
  window.dispatchEvent(new Event('dayenglish-account-activity-preference'));
}

function eligible(): boolean {
  const account = useAccount.getState();
  if (owner !== account.accountId || revision !== account.sessionRevision) {
    queued = [];
    sampledSlots.clear();
    owner = account.accountId ?? '';
    revision = account.sessionRevision;
    lastInteraction = 0;
    lastTick = Date.now();
  }
  return account.status === 'authenticated' && accountActivityAllowed(owner);
}

function enqueue(kind: string, at: number): void {
  if (!eligible()) { queued = []; return; }
  if (!navigator.onLine || document.visibilityState !== 'visible') return;
  const slot = Math.floor(at / SLOT_MS);
  if (sampledSlots.get(kind) === slot) return;
  sampledSlots.set(kind, slot);
  queued.push({ at, kind, platform: isNativePlatform() ? 'android' : 'web' });
  if (queued.length > 50) queued.shift();
  if (kind !== 'active') scheduleFlush();
}

async function flush(): Promise<void> {
  if (!eligible()) { queued = []; return; }
  if (flushing || !navigator.onLine || !queued.length) return;
  flushing = true;
  const owns = captureAccountSessionOwner();
  const batch = queued.filter(s => s.at >= Date.now() - 120_000);
  queued = [];
  let retry = false;
  try {
    if (!batch.length) return;
    const token = await useAccount.getState().getAccessToken();
    if (!token || !owns() || !eligible()) return;
    // No content, URLs or arbitrary properties are included.
    const response = await fetch(API_BASE + '/v1/activity', {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
      body: JSON.stringify({ samples: batch }), signal: AbortSignal.timeout(10_000), keepalive: true,
    });
    if (!response.ok && (response.status >= 500 || response.status === 429) && owns() && eligible()) {
      retry = true;
      queued = [...batch, ...queued].slice(-50);
    }
  } catch {
    if (owns() && eligible()) {
      retry = true;
      queued = [...batch, ...queued].slice(-50);
    }
  } finally {
    flushing = false;
    if (!retry && queued.length) scheduleFlush();
  }
}

export function initAccountActivity(): void {
  if (initialized || !API_BASE) return;
  initialized = true;
  const interact = () => { if (eligible() && document.visibilityState === 'visible') lastInteraction = Date.now(); };
  for (const name of ['pointerdown', 'keydown', 'scroll']) window.addEventListener(name, interact, { passive: true });
  document.addEventListener('visibilitychange', () => {
    lastTick = Date.now();
    lastInteraction = 0;
    if (document.visibilityState === 'hidden') void flush();
  });
  window.addEventListener('pagehide', () => { void flush(); });
  useAccount.subscribe(() => { eligible(); });
  window.addEventListener('dayenglish-activity', event => {
    const kind = (event as CustomEvent<unknown>).detail;
    if (typeof kind !== 'string' || !EVENTS.has(kind)) return;
    interact();
    enqueue(kind, Date.now());
  });
  window.setInterval(() => {
    const now = Date.now();
    if (eligible() && document.visibilityState === 'visible' && navigator.onLine &&
        now - lastTick >= SLOT_MS - 500 && now - lastTick <= SLOT_MS + 5000 &&
        lastInteraction > 0 && now - lastInteraction <= IDLE_MS) enqueue('active', now - 1);
    lastTick = now;
    void flush();
  }, SLOT_MS);
}
