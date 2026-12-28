import { Link } from 'react-router-dom';
import type { Entitlement } from './contract';
import { Button } from '@/shared/ui';
import { quotaNotice, quotaOutlivesPlan, useEntitlement } from './entitlement';

export function AiBudget({ ru, entitlement, stale, loading }: { ru: boolean; entitlement: Entitlement; stale: boolean; loading: boolean }) {
  const { ai, plan } = entitlement;
  const percent = Math.min(100, Math.max(0, (ai.limit - ai.used) / ai.limit * 100));
  const formatted = percent > 0 && percent < 1 ? ru ? 'менее 1%' : 'less than 1%'
    : percent < 100 && percent > 99 ? ru ? 'более 99%' : 'more than 99%'
    : `${Math.round(percent)}%`;
  const label = ru ? `Осталось ${formatted}` : `${formatted} left`;
  const date = (value: number) => new Date(value).toLocaleDateString(ru ? 'ru-RU' : 'en-GB', { day: 'numeric', month: 'long' });
  const period = plan === 'trial'
    ? entitlement.trialEndsAt != null && (ru ? `Бюджет действует до ${date(entitlement.trialEndsAt)}` : `Budget available until ${date(entitlement.trialEndsAt)}`)
    : quotaOutlivesPlan(entitlement) ? ru ? 'Бюджет восстановится при продлении' : 'Budget renews when you extend Pro'
      : ai.resetsAt != null && (ru ? `Обновится ${date(ai.resetsAt)}` : `Resets on ${date(ai.resetsAt)}`);
  const notice = quotaNotice(entitlement, ru);
  return <section aria-label={ru ? 'Бюджет ИИ' : 'AI budget'} className="ai-budget">
    <div className="ai-budget-heading">
      <h3>{ru ? 'Бюджет ИИ' : 'AI budget'}</h3>
      {!stale && <strong className={notice ? 'text-amber' : 'text-teal'}>{label}</strong>}
    </div>
    {stale ? <>
      <p role="status" className="text-sm text-muted">{ru ? 'Не удалось проверить бюджет. Повторите, когда связь восстановится.' : 'Could not check your budget. Retry when connected.'}</p>
      <Button variant="ghost" size="sm" disabled={loading} onClick={() => void useEntitlement.getState().load()}>{ru ? 'Повторить проверку' : 'Retry'}</Button>
    </> : <>
      <div className="ai-budget-track" role="progressbar" aria-label={ru ? 'Остаток бюджета ИИ' : 'AI budget remaining'} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-valuetext={label}>
        <div className={notice ? 'bg-amber' : 'bg-teal'} style={{ width: `${percent}%` }} />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {period && <p className="text-sm text-muted">{period}</p>}
        {notice && <button type="button" className="min-h-11 text-sm text-teal underline" disabled={loading} onClick={() => void useEntitlement.getState().load()}>{ru ? 'Обновить бюджет' : 'Refresh budget'}</button>}
      </div>
      {notice && <div role="status" className="rounded-sm border-l-4 border-amber bg-amber-dim/15 p-3 text-sm text-content">
        <strong>{notice.level === 'warn' ? ru ? 'Бюджет почти исчерпан' : 'Budget almost spent'
          : plan === 'trial' ? ru ? 'Бюджет пробного периода исчерпан' : 'Trial budget spent'
          : ru ? 'Бюджет ИИ исчерпан' : 'AI budget spent'}</strong>
        {notice.level === 'spent' && <p className="mt-1">{notice.text}</p>}
        {notice.level === 'spent' && plan === 'pro' && <Link className="inline-flex min-h-11 items-center text-teal underline" to="/support">{ru ? 'Связаться с поддержкой' : 'Contact support'}</Link>}
      </div>}
    </>}
    <p className="text-sm text-muted">{ru ? 'Переводы, упражнения и разговорная практика используют общий бюджет. Звонки с озвучкой расходуют его быстрее.' : 'Translations, exercises and conversation practice share one budget. Voice calls use it faster.'}</p>
    <details className="text-sm">
      <summary className="cursor-pointer py-2 text-teal">{ru ? 'Как расходуется бюджет' : 'How the budget is used'}</summary>
      <p className="mt-2 text-muted">{ru ? 'Бюджет расходуется на новые запросы к ИИ и новую озвучку. Повтор сохранённого перевода или готовой аудиозаписи не расходует его.' : 'New AI requests and speech synthesis use the budget. Reopening a saved translation or replaying audio is free.'}</p>
      <p className="mt-2 text-muted">{ru ? 'Продолжительность разговора и длина реплик влияют на расход. Обычные задания курса доступны всегда.' : 'Conversation length and reply size affect usage. Regular course exercises remain available.'}</p>
    </details>
  </section>;
}
