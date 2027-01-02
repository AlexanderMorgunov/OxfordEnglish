import { useCourseFiles } from '@/content/course-files';
import { DownloadPreview } from './CourseDownload';
import './course.css';
import './learning.css';
import { useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { usesCourseDownloads, useTelephoningAllowed, useTelephoningAvailability, refreshGameAvailability } from '@/features/games/availability';
import { useUiLang } from '@/features/i18n/uiLang';
import { Button } from '@/shared/ui';

export function TelephoningGate({ children, publicSummary }: { children: ReactNode; publicSummary?: ReactNode }) {
  const { pathname, search } = useLocation();
  const epoch = useTelephoningAvailability(state => state.epoch);
  return <CourseAccess key={`${epoch}:${pathname}${search}`} publicSummary={publicSummary}>{children}</CourseAccess>;
}

function CourseAccess({ children, publicSummary }: { children: ReactNode; publicSummary?: ReactNode }) {
  const installed = useCourseFiles(s => s.phase === 'ready');
  const allowed = useTelephoningAllowed();
  const access = useTelephoningAvailability(state => state.access);
  const ru = useUiLang(state => state.lang === 'ru');
  const [entered, setEntered] = useState(allowed);
  if (allowed && !entered) setEntered(true);
  const suspended = entered && !allowed && (access === 'suspended' || access === 'allowed');
  if (allowed || suspended) return <>
    <div inert={suspended} aria-hidden={suspended || undefined} className={suspended ? 'invisible' : undefined}>
      {usesCourseDownloads() && !installed ? <DownloadPreview /> : children}
    </div>
    {suspended && <div role="status" className="fixed inset-x-4 top-20 z-50 mx-auto flex max-w-sm items-center justify-between gap-3 rounded-md border border-line bg-surface p-3 shadow-lg">
      <span>{ru ? 'Проверяем доступ к курсу…' : 'Checking course access…'}</span>
      <Button onClick={() => void refreshGameAvailability()}>{ru ? 'Повторить' : 'Retry'}</Button>
    </div>}
  </>;
  if (access === 'loading') return <>{publicSummary}<p role="status">{ru ? 'Проверяем доступ…' : 'Checking access…'}</p></>;
  const denied = access === 'denied' || access === 'session-changed';
  const showSummary = !denied && !!publicSummary;
  const Heading = showSummary ? 'h2' : 'h1';
  return <>{showSummary && publicSummary}<section className="course-page">
    <Heading>{ru ? 'Курс недоступен' : 'Course unavailable'}</Heading>
    <p>{denied ? (ru ? 'Этот курс пока недоступен для вашего аккаунта.' : 'This course is currently unavailable to your account.') : (ru ? 'Не удалось проверить доступ к курсу.' : 'Could not check course access.')}</p>
    <div className="mt-4 flex flex-wrap gap-2">
      {!denied && <Button onClick={() => void refreshGameAvailability()}>{ru ? 'Повторить' : 'Retry'}</Button>}
      <Link className="course-button course-quiet" to="/courses">{ru ? 'К курсам' : 'Back to courses'}</Link>
    </div>
  </section></>;
}
