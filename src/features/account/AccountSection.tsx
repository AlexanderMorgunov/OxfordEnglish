import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import { Button, Card, Input, PixelImage } from '@/shared/ui';
import { QrScanner } from './QrScanner';
import { useHasCamera } from '@/shared/lib/useHasCamera';
import { TotpEnroll, TotpRecover } from './TotpSection';
import { PlanSection } from './PlanSection';
import { avatarSrc } from './avatar';
import { recoveryFileBody } from './recoveryFile';
import { useUiLang } from '@/features/i18n/uiLang';
import { ApiFailure } from './api';
import { accountsEnabled } from './config';
import { captureAccountSessionOwner, useAccount } from './store';
import { blobList } from './api';
import { sessionRejectionReason } from './session-diagnostics';
import { useBookFileSync } from '@/features/reader/blobSync';
import { useSyncStatus } from '@/features/sync/status';
import type { Device, DeviceStartResponse } from './contract';
import { AccessFlow } from './AccessFlow';
import { useEntitlement } from './entitlement';
import { accessCapabilities } from './access-api';
import { SaveRecoveryKey } from './SaveRecoveryKey';

const mb = (bytes: number): string => (bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0);

function ago(ts: number, ru: boolean): string {
  const s = Math.max(0, Date.now() - ts) / 1000;
  if (s < 45) return ru ? 'только что' : 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return ru ? `${m} мин назад` : `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return ru ? `${h} ч назад` : `${h} h ago`;
  return ru ? `${Math.round(h / 24)} дн назад` : `${Math.round(h / 24)} d ago`;
}

/** Keep the legacy account surface until the server advertises the new access protocol. */
export function AccountSection() {
  if (!accountsEnabled()) return null;
  return <AccountAccessEntry />;
}

function AccountAccessEntry() {
  const ru = useUiLang(s => s.lang) === 'ru';
  const status = useAccount(s => s.status);
  const session = useAccount(s => s.sessionRevision);
  const deviceId = useAccount(s => s.deviceId);
  const pendingKey = useAccount(s => s.pendingRecoveryKey);
  const accountId = useAccount(s => s.accountId);
  const [ready, setReady] = useState<'loading' | 'new' | 'legacy' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [linkDevice, setLinkDevice] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    let timer: number | undefined;
    let delay = 3000;
    const retry = () => {
      if (timer === undefined || document.visibilityState === 'hidden') return;
      window.clearTimeout(timer);
      timer = undefined;
      void check();
    };
    async function check() {
      try {
        const value = await accessCapabilities(abort.signal);
        if (!abort.signal.aborted) setReady(value.enabled ? 'new' : 'legacy');
      } catch (error) {
        if (abort.signal.aborted) return;
        setReady(error instanceof ApiFailure && error.status === 404 ? 'legacy' : 'error');
        // Android WebView can report connectivity before API requests succeed.
        if (error instanceof ApiFailure && error.status === 0) {
          timer = window.setTimeout(retry, delay);
          delay = Math.min(30000, delay * 2);
        }
      }
    }
    setReady('loading');
    void check();
    window.addEventListener('online', retry);
    document.addEventListener('visibilitychange', retry);
    return () => {
      abort.abort();
      window.clearTimeout(timer);
      window.removeEventListener('online', retry);
      document.removeEventListener('visibilitychange', retry);
    };
  }, [attempt]);
  useEffect(() => {
    if (ready !== 'new' || status !== 'authenticated') return;
    const plan = useEntitlement.getState();
    if (!plan.entitlement || plan.quotaStale) void plan.load();
  }, [ready, status, session]);
  useEffect(() => { setConfirmLogout(false); setLinkDevice(false); }, [session]);
  if (ready === 'legacy') return <AccountSectionBody />;
  if (ready !== 'new') return <div><p role="status" className="text-sm text-muted">{ready === 'loading' ? ru ? 'Проверяем доступ…' : 'Checking access…' : ru ? 'Не удалось связаться с сервером.' : 'Could not reach the server.'}</p>{ready === 'error' && <Button onClick={() => setAttempt(v => v + 1)}>{ru ? 'Повторить' : 'Retry'}</Button>}</div>;
  return <div className="settings-account-content">
    {status === 'authenticated' ? <>
      {!pendingKey && <PlanSection ru={ru} />}
      {pendingKey ? <SaveRecoveryKey recoveryKey={pendingKey} accountId={accountId} continueLabel={ru ? 'Готово' : 'Done'} onContinue={() => useAccount.getState().confirmRecoveryKey()} /> : <AccessFlow key={session} initial="manage" />}
      {pendingKey && <PlanSection ru={ru} />}
      <div className="mt-5"><DeviceManager ru={ru} thisDeviceId={deviceId} /></div>
      <Button className="mt-5" variant="ghost" onClick={() => setConfirmLogout(true)}>{ru ? 'Выйти на этом устройстве' : 'Sign out on this device'}</Button>
      {confirmLogout && <div className="settings-confirm mt-3"><p className="text-sm">{ru ? 'Книги, слова и прогресс останутся здесь. Для повторного входа понадобятся логин и пароль, прежний ключ или другое подключённое устройство.' : 'Books, words and progress stay here. Sign in again with your username and password, legacy key or another linked device.'}</p><div className="mt-3 flex flex-wrap gap-2"><Button variant="ghost" onClick={() => setConfirmLogout(false)}>{ru ? 'Отмена' : 'Cancel'}</Button><Button onClick={() => void useAccount.getState().logout()}>{ru ? 'Выйти' : 'Sign out'}</Button></div></div>}
      <DangerZone ru={ru} />
    </> : <>
      {sessionRejectionReason() && <p role="status" className="access-notice">{ru ? 'Нужно снова войти. Локальные книги и прогресс сохранены.' : 'Sign in again. Local books and progress are kept.'}</p>}
      <p className="text-sm text-muted">{ru ? 'Заниматься можно без аккаунта. Войдите, чтобы подключить Pro и синхронизацию.' : 'You can learn without an account. Sign in to connect Pro and sync.'}</p>
      <div className="mt-4 flex flex-wrap gap-3"><Link className="inline-flex min-h-12 items-center justify-center rounded-sm bg-action px-4 py-2 text-sm font-semibold text-on-action" to="/account/register">{ru ? 'Создать аккаунт' : 'Create account'}</Link><Link className="inline-flex min-h-12 items-center justify-center rounded-sm border border-line px-4 py-2 text-sm text-content" to="/account/login">{ru ? 'Войти' : 'Sign in'}</Link></div>
      <button type="button" className="access-text-button" onClick={() => setLinkDevice(v => !v)}>{ru ? 'Уже вошли на другом устройстве?' : 'Already signed in elsewhere?'}</button>
      {linkDevice && <DeviceLinkNew ru={ru} />}
    </>}
  </div>;
}

function AccountSectionBody() {
  const ru = useUiLang((s) => s.lang) === 'ru';
  const status = useAccount((s) => s.status);
  const accountId = useAccount((s) => s.accountId);
  const sessionRevision = useAccount((s) => s.sessionRevision);
  const deviceId = useAccount((s) => s.deviceId);
  const busy = useAccount((s) => s.busy);
  const error = useAccount((s) => s.error);
  const createAccount = useAccount((s) => s.createAccount);
  const pendingRecoveryKey = useAccount((s) => s.pendingRecoveryKey);
  const linkWithKey = useAccount((s) => s.linkWithKey);
  const logout = useAccount((s) => s.logout);
  const [confirmLogout, setConfirmLogout] = useState(false);

  const [savedKey, setSavedKey] = useState<string | null>(null);
  const savedKeyOwner = useRef<(() => boolean) | null>(null);
  const [confirmedSaved, setConfirmedSaved] = useState(false);
  const [showLink, setShowLink] = useState(false);
  const [keyInput, setKeyInput] = useState('');
  const [showDeviceLink, setShowDeviceLink] = useState(false);
  const [showRecover, setShowRecover] = useState(false);
  const clearError = useAccount((s) => s.clearError);
  const [keyReason, setKeyReason] = useState<'created' | 'recovered' | 'rotated'>('created');
  const visibleKey = savedKey && savedKeyOwner.current?.() ? savedKey : pendingRecoveryKey;
  const visibleKeyReason = savedKey && savedKeyOwner.current?.() ? keyReason : 'created';
  useEffect(() => { setConfirmedSaved(false); }, [pendingRecoveryKey]);

  useEffect(() => {
    const clearForeignKey = () => {
      if (!savedKeyOwner.current || savedKeyOwner.current()) return;
      savedKeyOwner.current = null; setSavedKey(null); setConfirmedSaved(false);
    };
    clearForeignKey();
    const storageChanged = (event: StorageEvent) => { if (event.key === 'oxford-account' || event.key === null) clearForeignKey(); };
    window.addEventListener('storage', storageChanged);
    return () => window.removeEventListener('storage', storageChanged);
  }, [accountId, status, sessionRevision]);

  const showSavedKey = (key: string, reason: 'created' | 'recovered' | 'rotated') => {
    const currentAccount = useAccount.getState().accountId;
    if (reason !== 'created' && (!currentAccount || !key.startsWith(`${currentAccount}.`))) return;
    savedKeyOwner.current = captureAccountSessionOwner();
    setSavedKey(key); setKeyReason(reason); setConfirmedSaved(false);
  };

  const errText = error
    ? error === 'invalid_credentials'
      ? ru
        ? 'Неверный ключ восстановления.'
        : 'Wrong recovery key.'
      : error === 'network'
        ? ru
          ? 'Нет сети — попробуйте позже.'
          : 'Offline — try again later.'
        : error === 'rate_limited'
          ? ru
            ? 'Слишком много попыток. Подождите немного и попробуйте снова.'
            : 'Too many attempts. Wait a moment and try again.'
          : ru
            ? 'Не удалось. Попробуйте ещё раз.'
            : 'Something went wrong. Try again.'
    : null;

  const onCreate = async () => {
    try {
      await createAccount();
    } catch {
      // error surfaced via store.error
    }
  };

  const onLink = async () => {
    try {
      await linkWithKey(keyInput);
      setShowLink(false);
      setKeyInput('');
    } catch {
      // error surfaced via store.error
    }
  };

  const currentKey = () => savedKey && savedKeyOwner.current?.() ? savedKey : useAccount.getState().pendingRecoveryKey;
  const copyKey = () => {
    const key = currentKey();
    if (key) void navigator.clipboard?.writeText(key).catch(() => undefined);
  };
  const downloadKey = () => {
    const key = currentKey();
    if (!key) return;
    const body = recoveryFileBody(key, useAccount.getState().accountId, ru);
    const blob = new Blob([body], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'dayenglish-recovery-key.txt';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="settings-account-content">

      {/* Save-your-key screen: after creating an account, and again after a recovery mints a new key. */}
      {visibleKey ? (
        <Card className="border-amber-dim bg-amber-dim/15">
          <p className="mb-2 text-sm text-content">
            {visibleKeyReason === 'rotated'
              ? ru
                ? 'Готово — вот новый ключ. Старый больше не работает, сохраните этот вместо него. Он содержит и ваш ID, поэтому длиннее прежнего.'
                : 'Done — here is the new key. The old one no longer works, so save this in its place. It carries your ID too, which is why it is longer.'
              : visibleKeyReason === 'recovered'
              ? ru
                ? 'Аккаунт восстановлен, и у него новый ключ. Старый больше не работает — сохраните этот вместо него. Он длиннее прежнего, потому что содержит и ваш ID.'
                : 'Your account is back, with a new key. The old one no longer works — save this one in its place. It is longer than before because it also carries your ID.'
              : ru
                ? 'Это ваш ключ восстановления. Сохраните его — без него доступ к облачной копии не восстановить. Мы его не храним.'
                : 'This is your recovery key. Save it — it is the only way back to your cloud copy, and we do not store it.'}
          </p>
          <p className="mb-3 select-all break-all rounded-sm bg-surface px-3 py-2 font-mono text-base text-teal">
            {visibleKey}
          </p>
          <div className="mb-3 flex flex-wrap gap-2">
            <Button size="sm" variant="ghost" onClick={copyKey}>
              {ru ? 'Скопировать' : 'Copy'}
            </Button>
            <Button size="sm" variant="ghost" onClick={downloadKey}>
              {ru ? 'Скачать .txt' : 'Download .txt'}
            </Button>
          </div>
          <label className="mb-3 flex items-center gap-2 text-sm text-muted">
            <input type="checkbox" checked={confirmedSaved} onChange={(e) => setConfirmedSaved(e.target.checked)} />
            {ru ? 'Я сохранил(а) ключ в надёжном месте' : 'I have saved the key somewhere safe'}
          </label>
          <Button size="sm" disabled={!confirmedSaved} onClick={() => { if (currentKey() !== visibleKey) return; setSavedKey(null); useAccount.getState().confirmRecoveryKey(); }}>
            {ru ? 'Готово' : 'Done'}
          </Button>
        </Card>
      ) : status === 'authenticated' ? (
        <div>
          {/* The avatar is derived from the account id, so it needs no state and matches on every
              device. It is here because this block otherwise reads as a console dump — a bare hash is
              a poor thing to greet someone with right after they saved a recovery key. */}
          <PlanSection ru={ru} />
          <div className="mb-1 flex items-center gap-2.5">
            {accountId && (
              <PixelImage
                src={avatarSrc(accountId)}
                alt=""
                className="h-10 w-10 shrink-0 rounded-sm border border-line bg-surface"
              />
            )}
            <div>
              <p className="text-sm text-content">{ru ? 'Вы вошли.' : 'Signed in.'}</p>
              <p className="font-mono text-2xs text-muted">
                {ru ? 'это устройство' : 'this device'}: {deviceId.slice(0, 8)}
              </p>
            </div>
          </div>
          {/* Three independent status lines stacked with nothing between them: the account id ran
              straight into the sync state, which read as one paragraph rather than three facts.
              `space-y` rather than margins on each, so a line that renders nothing — the quota notice
              usually does — leaves no gap behind it. */}
          <div className="space-y-2">
            {accountId && <AccountIdBlock ru={ru} accountId={accountId} />}
          </div>
          <Button size="sm" variant="ghost" className="mt-4" onClick={() => setConfirmLogout(true)}>
            {ru ? 'Выйти' : 'Log out'}
          </Button>
          {confirmLogout && <div className="settings-confirm mt-3">
            <p className="text-sm">{ru ? 'Выйти на этом устройстве? Книги, слова и прогресс останутся здесь. Для повторного входа понадобится ключ или другое подключённое устройство.' : 'Log out on this device? Books, words and progress will stay here. You will need your key or another linked device to sign in again.'}</p>
            <div className="mt-3 flex flex-wrap gap-2"><Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirmLogout(false)}>{ru ? 'Отмена' : 'Cancel'}</Button><Button size="sm" disabled={busy} onClick={() => { setConfirmLogout(false); void logout(); }}>{ru ? 'Подтвердить выход' : 'Confirm logout'}</Button></div>
          </div>}
          <TotpEnroll
            key={sessionRevision}
            ru={ru}
            onNewKey={(composite) => {
              const current = useAccount.getState();
              if (current.accountId !== accountId || current.sessionRevision !== sessionRevision) return;
              showSavedKey(composite, 'rotated');
            }}
          />
          <div className="mt-4">
            <DeviceManager ru={ru} thisDeviceId={deviceId} />
          </div>
          <DangerZone ru={ru} />
        </div>
      ) : (
        <div>
          {sessionRejectionReason() && <p role="status" className="mb-3 rounded-sm border border-amber-dim bg-amber-dim/10 p-3 text-sm text-content">
            {ru ? 'Нужно снова войти. Используйте сохранённый ключ или подтвердите вход с другого устройства. Потеря входа не удаляет локальный прогресс и книги.' : 'Sign in again with your saved key or approve sign-in from another device. Losing sign-in does not delete local progress or books.'}
          </p>}
          <p className="mb-3 text-sm text-muted text-pretty">
            {ru
              ? 'Вход не обязателен — всё работает и хранится на этом устройстве. Аккаунт нужен, чтобы заниматься на нескольких устройствах: синхронизация прогресса, словаря и книг входит в подписку Pro, и её можно попробовать 14 дней бесплатно. Без email — только ключ восстановления.'
              : 'You don’t need an account — everything works and stays on this device. An account lets you study on several devices: syncing progress, vocabulary and books is part of the Pro subscription, and you can try it free for 14 days. No email — just a recovery key.'}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={busy} onClick={() => void onCreate()}>
              {ru ? 'Создать аккаунт' : 'Create account'}
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setShowLink((v) => !v)}>
              {ru ? 'У меня есть ключ' : 'I have a key'}
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => { clearError(); setShowDeviceLink((v) => !v); }}>
              {ru ? 'Уже вошли на другом устройстве?' : 'Already signed in elsewhere?'}
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => { clearError(); setShowRecover((v) => !v); }}>
              {ru ? 'Потеряли ключ?' : 'Lost your key?'}
            </Button>
          </div>
          {showLink && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Input
                value={keyInput}
                onChange={(e) => setKeyInput(e.target.value)}
                placeholder={ru ? 'Ключ восстановления' : 'Recovery key'}
                className="max-w-xs font-mono"
                autoComplete="off"
                spellCheck={false}
              />
              <Button size="sm" disabled={busy || keyInput.trim().length < 8} onClick={() => void onLink()}>
                {ru ? 'Войти' : 'Sign in'}
              </Button>
            </div>
          )}
          {showDeviceLink && <DeviceLinkNew ru={ru} />}
          {showRecover && (
            <TotpRecover
              ru={ru}
              onRecovered={(composite) => {
                setShowRecover(false);
                showSavedKey(composite, 'recovered');
              }}
            />
          )}
          <p className="mt-3 text-2xs text-faint text-pretty">
            {ru ? 'Создавая аккаунт, вы соглашаетесь с ' : 'By creating an account you agree to the '}
            <Link to="/privacy" className="text-teal hover:underline">
              {ru ? 'политикой конфиденциальности' : 'privacy policy'}
            </Link>
            {ru ? '. Без email — только ключ восстановления. Статистика активности включена по умолчанию. Её можно отключить в настройках приватности.' : '. No email — just a recovery key. Activity statistics are on by default. You can disable them in privacy settings.'}
          </p>
        </div>
      )}

      {/* Not while a sub-panel is open. Recovery and device linking each say something specific about
          their own failure, and this generic line printed underneath it — "Не удалось. Попробуйте ещё
          раз." directly below "check the name, take a fresh code" — subtracts from the advice above it. */}
      {errText && !showRecover && !showDeviceLink && (
        <p className="mt-3 font-mono text-2xs text-coral">{errText}</p>
      )}
    </div>
  );
}

/** New (signed-out) device: get a short code, show it, and poll until the already-signed-in device
 *  approves it. On approval the store adopts the session and this component's parent re-renders as
 *  authenticated. The code is high-entropy + short-lived (60 s) — no QR needed. */
function DeviceLinkNew({ ru }: { ru: boolean }) {
  const startDeviceLink = useAccount((s) => s.startDeviceLink);
  const pollDeviceLink = useAccount((s) => s.pollDeviceLink);

  const [req, setReq] = useState<DeviceStartResponse | null>(null);
  const [state, setState] = useState<'idle' | 'waiting' | 'error'>('idle');
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const cancelled = useRef(false);

  useEffect(() => {
    cancelled.current = false;
    return () => {
      cancelled.current = true; // stop the interval AND any in-flight poll from rescheduling after unmount
      if (timer.current) clearInterval(timer.current);
    };
  }, []);

  const start = async () => {
    if (cancelled.current) return;
    if (timer.current) clearInterval(timer.current);
    setState('waiting');
    try {
      const r = await startDeviceLink();
      if (cancelled.current) return; // unmounted during the await
      setReq(r);
      timer.current = setInterval(() => {
        void pollDeviceLink(r.requestId)
          .then((status) => {
            if (cancelled.current) {
              if (timer.current) clearInterval(timer.current);
              return;
            }
            if (status === 'approved') {
              if (timer.current) clearInterval(timer.current);
              // parent flips to the authenticated view
            } else if (status === 'expired') {
              if (timer.current) clearInterval(timer.current);
              void start(); // auto-refresh the code + QR so the scan flow never dead-ends on a manual tap
            }
          })
          .catch(() => undefined);
      }, 2500);
    } catch {
      setState('error');
    }
  };

  return (
    <Card className="mt-3">
      <p className="mb-2 text-sm text-content">
        {ru
          ? 'На устройстве, где вы уже вошли, откройте Настройки → Аккаунт → «Одобрить устройство» и отсканируйте QR (или введите код):'
          : 'On the device where you are already signed in, open Settings → Account → “Approve a device” and scan the QR (or enter the code):'}
      </p>
      {req ? (
        <>
          <div className="mb-2 flex justify-center">
            <div className="rounded-sm bg-white p-2.5">
              <QRCodeSVG value={req.code} size={160} bgColor="#ffffff" fgColor="#000000" level="M" />
            </div>
          </div>
          <p className="mb-2 select-all rounded-sm bg-surface px-3 py-2 text-center font-mono text-lg tracking-widest text-teal">
            {req.code}
          </p>
          <p className="text-2xs text-muted">
            {ru ? 'Ждём одобрения… Код обновляется автоматически.' : 'Waiting for approval… the code auto-refreshes.'}
          </p>
        </>
      ) : (
        <Button size="sm" disabled={state === 'waiting'} onClick={() => void start()}>
          {ru ? 'Получить код' : 'Get a code'}
        </Button>
      )}
      {state === 'error' && (
        <p className="mt-2 font-mono text-2xs text-coral">{ru ? 'Не удалось. Попробуйте ещё раз.' : 'Something went wrong. Try again.'}</p>
      )}
    </Card>
  );
}

/** Delete-account: two-step confirm, then wipes server-side + local (152-ФЗ right to erasure). */
function DangerZone({ ru }: { ru: boolean }) {
  const deleteAccount = useAccount((s) => s.deleteAccount);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(false);

  const onDelete = async () => {
    setBusy(true);
    setErr(false);
    try {
      await deleteAccount();
      // store drops to anonymous; the component re-renders into the signed-out view.
    } catch {
      setErr(true);
      setBusy(false);
    }
  };

  return (
    <div className="mt-6 border-t border-line pt-4">
      {!confirming ? (
        <button type="button" className="font-mono text-2xs text-coral hover:underline" onClick={() => setConfirming(true)}>
          {ru ? 'Удалить аккаунт' : 'Delete account'}
        </button>
      ) : (
        <div className="rounded-sm border border-coral/40 bg-coral/5 p-3">
          <p className="mb-2 text-sm text-content text-pretty">
            {ru
              ? 'Удалить аккаунт и все синхронизированные данные с сервера (прогресс, словарь, книги)? Локальная копия на этом устройстве тоже сотрётся. Действие необратимо.'
              : 'Delete the account and all synced data from the server (progress, vocabulary, books)? The local copy on this device is wiped too. This cannot be undone.'}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirming(false)}>
              {ru ? 'Отмена' : 'Cancel'}
            </Button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void onDelete()}
              className="rounded-sm bg-coral px-3 py-1.5 font-mono text-2xs font-semibold text-on-accent transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              {busy ? (ru ? 'Удаляю…' : 'Deleting…') : ru ? 'Удалить навсегда' : 'Delete forever'}
            </button>
          </div>
          {err && <p className="mt-2 font-mono text-2xs text-coral">{ru ? 'Не удалось — попробуйте позже.' : 'Failed — try again later.'}</p>}
        </div>
      )}
    </div>
  );
}

/** One-line sync state: syncing / synced-N-ago / offline (with the local unsynced count) / error. */
export function SyncStatusLine({ ru }: { ru: boolean }) {
  const phase = useSyncStatus((s) => s.phase);
  const lastSyncedAt = useSyncStatus((s) => s.lastSyncedAt);
  const pending = useSyncStatus((s) => s.pending);

  let text: string;
  let tone = 'text-muted';
  if (phase === 'syncing') {
    text = ru ? 'Синхронизация…' : 'Syncing…';
  } else if (phase === 'offline') {
    const tail = pending ? (ru ? ` — ${pending} изм. сохранено локально` : ` — ${pending} change(s) saved locally`) : '';
    text = (ru ? 'Нет сети' : 'Offline') + tail;
    tone = 'text-amber';
  } else if (phase === 'error') {
    text = ru ? 'Ошибка синхронизации — повторим позже' : 'Sync error — will retry';
    tone = 'text-coral';
  } else if (phase === 'paused') {
    // Deliberately not an error tone: nothing is broken and nothing is lost. Changes keep accumulating
    // locally and go up the moment a plan is active.
    const tail = pending ? (ru ? `, ${pending} изм. ждёт` : `, ${pending} change(s) waiting`) : '';
    text = (ru ? `Выгрузка в облако входит в Pro${tail}` : `Uploading to the cloud is part of Pro${tail}`);
    tone = 'text-amber';
  } else {
    text = lastSyncedAt
      ? (ru ? 'Синхронизировано · ' : 'Synced · ') + ago(lastSyncedAt, ru)
      : ru
        ? 'Готово к синхронизации'
        : 'Ready to sync';
    tone = 'text-teal';
  }
  return <p role="status" className={`font-mono text-2xs ${tone}`}>{text}</p>;
}

/** Opt-in to upload this device's imported book files to the cloud (position/meta already sync). */
export function BookFileSyncToggle({ ru }: { ru: boolean }) {
  const enabled = useBookFileSync((s) => s.enabled);
  const setEnabled = useBookFileSync((s) => s.setEnabled);
  const session = useAccount(s => s.sessionRevision);
  const [quota, setQuota] = useState<{ used: number; limit: number } | null>(null);

  useEffect(() => {
    if (!enabled) {
      setQuota(null);
      return;
    }
    let cancelled = false;
    setQuota(null);
    const owns = captureAccountSessionOwner();
    void (async () => {
      const token = await useAccount.getState().getAccessToken();
      if (!token || cancelled || !owns()) return;
      try {
        const r = await blobList(token);
        if (!cancelled && owns()) setQuota({ used: r.usedBytes, limit: r.limitBytes });
      } catch {
        // best-effort — quota display is non-essential
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [enabled, session]);

  return (
    <label className="mt-3 flex items-start gap-2 text-sm text-muted">
      <input type="checkbox" className="mt-0.5" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
      <span>
        {ru ? 'Синхронизировать файлы книг' : 'Sync book files'}
        <span className="block text-2xs text-faint">
          {/* Says "on all devices" because it now is: without that, the natural reading is that each
              device decides for itself, and the device where it is off quietly hands the others books
              they can never open. */}
          {ru
            ? 'Загружать импортированные книги в облако, чтобы читать их на других устройствах (до 20 МБ на книгу). Настройка общая для аккаунта и действует на всех ваших устройствах.'
            : 'Upload imported books to the cloud to read them on other devices (up to 20 MB per book). This setting belongs to the account and applies on all your devices.'}
        </span>
        {quota && (
          <span className="mt-1 block font-mono text-2xs text-muted">
            {ru ? 'Использовано' : 'Used'}: {mb(quota.used)} / {mb(quota.limit)} {ru ? 'МБ' : 'MB'}
          </span>
        )}
      </span>
    </label>
  );
}

/** Signed-in device: approve a pending code from a new device, and manage/revoke the device list. */
/** Exported for its own test: the approve flow has behaviour worth pinning without the whole page. */
export function DeviceManager({ ru, thisDeviceId }: { ru: boolean; thisDeviceId: string }) {
  const approveDevice = useAccount((s) => s.approveDevice);
  const listDevices = useAccount((s) => s.listDevices);
  const revokeDevice = useAccount((s) => s.revokeDevice);

  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  const [approved, setApproved] = useState<string | null>(null);
  const [approveErr, setApproveErr] = useState<'bad-code' | 'network' | null>(null);
  const [busy, setBusy] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [devices, setDevices] = useState<Device[] | null>(null);
  const hasCamera = useHasCamera();

  const refreshList = () => {
    void listDevices()
      .then(setDevices)
      .catch(() => undefined);
  };

  useEffect(() => {
    if (open) refreshList();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const onApprove = async (override?: string) => {
    const value = (override ?? code).trim();
    if (value.length < 8) return;
    setBusy(true);
    setApproveErr(null);
    setApproved(null);
    try {
      const name = await approveDevice(value);
      setApproved(name ?? (ru ? 'новое устройство' : 'a new device'));
      setCode('');
      refreshList();
    } catch (e) {
      // A request that never arrived says nothing about the code. Calling it wrong or expired sent people
      // back to re-scan a code the server may well have just consumed — after which it really is spent,
      // and the same message appears again for a device that is in fact signed in.
      setApproveErr(e instanceof ApiFailure && e.code === 'network' ? 'network' : 'bad-code');
    } finally {
      setBusy(false);
    }
  };

  const onRevoke = async (id: string) => {
    setBusy(true);
    try {
      await revokeDevice(id);
      refreshList();
    } catch {
      // ignore; list refresh will reflect reality
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
        {ru ? 'Устройства' : 'Devices'}
      </Button>
    );
  }

  return (
    <Card className="mt-3">
      <p className="mb-2 text-sm font-semibold text-content">{ru ? 'Одобрить устройство' : 'Approve a device'}</p>
      {/* The instruction has to match the buttons below it. Sending someone to scan a QR on a machine
          with no camera is how this flow reads as broken — the typed code is the whole path there. */}
      <p className="mb-2 text-2xs text-muted text-pretty">
        {hasCamera
          ? ru
            ? 'На новом устройстве нажмите «Уже вошли на другом устройстве?» — отсканируйте показанный QR или введите код.'
            : 'On the new device, tap “Already signed in elsewhere?” — scan the QR it shows, or enter the code.'
          : ru
            ? 'На новом устройстве нажмите «Уже вошли на другом устройстве?» и введите показанный там код сюда.'
            : 'On the new device, tap “Already signed in elsewhere?” and type the code it shows in here.'}
      </p>
      <div className="mb-1 flex flex-wrap items-center gap-2">
        <Input
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder={ru ? 'Код с нового устройства' : 'Code from the new device'}
          className="max-w-xs font-mono"
          autoComplete="off"
          spellCheck={false}
        />
        <Button size="sm" disabled={busy || code.trim().length < 8} onClick={() => void onApprove()}>
          {ru ? 'Одобрить' : 'Approve'}
        </Button>
        {hasCamera && (
          <Button size="sm" variant="ghost" onClick={() => setScanning((v) => !v)}>
            {scanning ? (ru ? 'Отмена скана' : 'Cancel scan') : ru ? '📷 Сканировать QR' : '📷 Scan QR'}
          </Button>
        )}
      </div>
      {scanning && (
        <QrScanner
          ru={ru}
          accept={(t) => /^[A-Za-z0-9_-]{8,64}$/.test(t)} // our approval code shape (base64url) — ignore stray QRs
          onClose={() => setScanning(false)}
          onResult={(text) => {
            setScanning(false);
            setCode(text);
            void onApprove(text);
          }}
        />
      )}
      {approved && (
        <p className="mb-2 font-mono text-2xs text-teal">
          {ru ? `Одобрено: ${approved}` : `Approved: ${approved}`}
        </p>
      )}
      {approveErr && (
        <p className="mb-2 font-mono text-2xs text-coral">
          {approveErr === 'network'
            ? ru
              ? 'Не удалось связаться с сервером. Проверьте список устройств ниже — возможно, вход уже прошёл.'
              : 'Could not reach the server. Check the device list below — the sign-in may have gone through.'
            : ru
              ? 'Неверный или истёкший код.'
              : 'Wrong or expired code.'}
        </p>
      )}

      <p className="mb-2 mt-4 text-sm font-semibold text-content">{ru ? 'Ваши устройства' : 'Your devices'}</p>
      {devices === null ? (
        <p className="text-2xs text-muted">{ru ? 'Загрузка…' : 'Loading…'}</p>
      ) : devices.length === 0 ? (
        <p className="text-2xs text-muted">{ru ? 'Нет устройств.' : 'No devices.'}</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {devices.map((d) => {
            const isThis = d.deviceId === thisDeviceId;
            return (
              <li key={d.deviceId} className="flex items-center justify-between gap-2 text-sm">
                <span className="text-content">
                  {d.deviceName ?? (ru ? 'Устройство' : 'Device')}{' '}
                  <span className="font-mono text-2xs text-muted">{d.deviceId.slice(0, 8)}</span>
                  {isThis && <span className="ml-1 text-2xs text-teal">{ru ? '· это' : '· this'}</span>}
                </span>
                {!isThis && (
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => void onRevoke(d.deviceId)}>
                    {ru ? 'Отвязать' : 'Revoke'}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

/**
 * The account id, in full and copyable.
 *
 * It used to be truncated to ten of its twenty-two characters with no way to copy it — while the one
 * flow that needs it, recovery after a lost key, demands all of it. The only other place a full id
 * survived was the label inside the authenticator app, which the setup screen now actively steers
 * people away from by offering the key for manual entry first.
 *
 * Safe to show: alone it grants nothing. Recovery still needs a code from the authenticator, and the
 * failure budget a stranger can spend on it is no longer the one the owner's own operations use.
 */
function AccountIdBlock({ ru, accountId }: { ru: boolean; accountId: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="mt-3 rounded-sm border border-line bg-surface-2/40 px-3 py-2.5">
      <p className="mb-1 font-mono text-2xs uppercase tracking-[0.08em] text-muted">
        {ru ? 'id аккаунта' : 'account id'}
      </p>
      <p className="mb-2 select-all break-all font-mono text-sm text-content">{accountId}</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            void navigator.clipboard
              ?.writeText(accountId)
              .then(() => setCopied(true))
              .catch(() => undefined);
          }}
        >
          {copied ? (ru ? 'Скопировано' : 'Copied') : ru ? 'Скопировать' : 'Copy'}
        </Button>
        <span className="text-2xs text-muted text-pretty">
          {ru
            ? 'Не секрет. Понадобится, если ключ восстановления потеряется — сохраните рядом с резервными кодами.'
            : 'Not a secret. You need it if the recovery key is ever lost — keep it with your backup codes.'}
        </span>
      </div>
    </div>
  );
}
