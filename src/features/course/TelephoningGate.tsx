import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useTelephoningAllowed, useTelephoningAvailability, refreshGameAvailability } from '@/features/games/availability';
import { useUiLang } from '@/features/i18n/uiLang';
import { Button } from '@/shared/ui';

export function TelephoningGate({ children }: { children: ReactNode }) {
  const allowed = useTelephoningAllowed();
  const access = useTelephoningAvailability(state => state.access);
  const ru = useUiLang(state => state.lang === 'ru');
  if (allowed) return children;
  if (access === 'loading') return <p role="status">{ru ? 'Проверяем доступ…' : 'Checking access…'}</p>;
  const denied = access === 'denied' || access === 'session-changed';
  return <section className="course-page">
    <h1>{ru ? 'Курс недоступен' : 'Course unavailable'}</h1>
    <p>{denied ? (ru ? 'Этот курс пока недоступен для вашего аккаунта.' : 'This course is currently unavailable to your account.') : (ru ? 'Не удалось проверить доступ к курсу.' : 'Could not check course access.')}</p>
    <div className="mt-4 flex flex-wrap gap-2">
      {!denied && <Button onClick={() => void refreshGameAvailability()}>{ru ? 'Повторить' : 'Retry'}</Button>}
      <Link className="course-button course-quiet" to="/syllabus">{ru ? 'К курсам' : 'Back to courses'}</Link>
    </div>
  </section>;
}
