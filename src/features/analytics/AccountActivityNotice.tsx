import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAccount } from '@/features/account/store';
import { useUiLang } from '@/features/i18n/uiLang';
import { accountActivityAllowed } from './accountActivity';

const NOTICE_PREFIX = 'analytics.accountActivityNotice.';

export function AccountActivityNotice() {
  const accountId = useAccount(state => state.status === 'authenticated' ? state.accountId : null);
  const ru = useUiLang(state => state.lang) === 'ru';
  const [visibleFor, setVisibleFor] = useState<string | null>(null);

  useEffect(() => {
    if (!accountId || !accountActivityAllowed(accountId)) {
      setVisibleFor(null);
      return;
    }
    try {
      const key = NOTICE_PREFIX + accountId;
      if (localStorage.getItem(key) === '1') return;
      localStorage.setItem(key, '1');
      setVisibleFor(accountId);
    } catch {
      // The privacy controls remain available if local persistence is unavailable.
    }
  }, [accountId]);
  useEffect(() => {
    const refresh = () => {
      if (!accountActivityAllowed(accountId)) setVisibleFor(null);
    };
    window.addEventListener('dayenglish-account-activity-preference', refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener('dayenglish-account-activity-preference', refresh);
      window.removeEventListener('storage', refresh);
    };
  }, [accountId]);

  if (!accountId || visibleFor !== accountId || !accountActivityAllowed(accountId)) return null;
  return (
    <aside className="mb-4 flex flex-wrap items-center gap-3 rounded-md border border-line bg-surface p-3 text-sm" aria-label={ru ? 'Статистика активности' : 'Activity statistics'}>
      <p className="min-w-0 grow basis-72 text-muted" role="status">
        {ru
          ? 'Статистика активности аккаунта включена. DayEnglish учитывает активное время и виды действий, без содержимого занятий.'
          : 'Account activity statistics are on. DayEnglish records active time and action types without study content.'}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <Link to="/settings/privacy" className="text-teal underline" onClick={() => setVisibleFor(null)}>
          {ru ? 'Настройки приватности' : 'Privacy settings'}
        </Link>
        <button type="button" className="min-h-11 px-2 text-muted hover:text-content" onClick={() => setVisibleFor(null)}>
          {ru ? 'Закрыть' : 'Dismiss'}
        </button>
      </div>
    </aside>
  );
}
