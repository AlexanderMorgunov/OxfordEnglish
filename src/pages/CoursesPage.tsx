import { AutoUpdates } from '@/features/course/CourseUpdates';
import { CourseDownload } from '@/features/course/CourseDownload';
import { useCourseFiles } from '@/content/course-files';
import { useState, useRef, useSyncExternalStore } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button } from '@/shared/ui';
import { BackToReader } from '@/features/reader/BackToReader';
import { subscribeDataScope, getDataOwnerRevision } from '@/features/account/dataScope';
import { CourseCatalogueCard } from '@/features/course/LearningCourseCards';
import { CourseAccessStatus } from '@/features/course/LearningToday';
import { useLearningCourses } from '@/features/course/useLearningCourses';
import { useBrowsePosition } from '@/features/course/useBrowsePosition';
import '@/features/course/course.css';
import '@/features/course/learning.css';

export function CoursesPage() {
  const owner = useSyncExternalStore(subscribeDataScope, getDataOwnerRevision);
  return <CourseCatalogue key={owner} />;
}

function CourseCatalogue() {
  const data = useLearningCourses();
  const { courses, active, progress, ru, lang } = data;
  const fromReader = useSearchParams()[0].get('from') === 'reader';
  const [filter, setFilter] = useState<'all' | 'saved' | 'started'>('all');
  const [query, setQuery] = useState('');
  const phase = useCourseFiles(s => s.phase);
  const stored = useCourseFiles(s => s.bytes > 0);
  const visible = courses.filter(course => {
    if (filter === 'saved' && course.specialist && !['ready', 'running', 'paused', 'error', 'space'].includes(phase)) return false;
    if (filter === 'started' && !course.model?.done && !course.model?.partials.length &&
        !progress.attempts.some(item => item.exerciseId.startsWith('tel-') === course.specialist)) return false;
    return [course.title, course.description[lang], course.level].join(' ').toLowerCase().includes(query.trim().toLowerCase());
  });
  const specialists = visible.filter(course => course.specialist && course !== active);
  const known = progress.status === 'ready';
  const root = useRef<HTMLElement>(null);
  const capture = useBrowsePosition(`courses:${fromReader}`, progress.status !== 'loading', root);

  return <section className="course-page learning-page" ref={root} onClickCapture={capture} data-onboarding-ready={progress.status !== 'loading'}>
    <BackToReader />
    <div className="course-page-title learning-title">
      <div>
        <h1 tabIndex={-1}>{ru ? 'Курсы' : 'Courses'}</h1>

      </div>
    </div>
    {data.native && <AutoUpdates />}
    <CourseAccessStatus data={data} />
    {data.native && !data.allowed && data.access !== 'loading' && data.access !== 'session-changed' && stored &&
      <section className="learning-card">
        <h2>English for Telephoning</h2>
        <p>{data.access === 'denied' ? ru ? 'Доступ к курсу закрыт.' : 'Course access has been withdrawn.' :
          ru ? 'Чтобы продолжить, подключитесь к интернету для проверки доступа.' : 'Connect to the internet to check course access.'}</p>
        <CourseDownload manage locked />
      </section>}
    {progress.status === 'error' && <div role="alert" className="learning-notice">
      <p>{ru ? 'Не удалось загрузить прогресс. Сохранённые ответы не удалены.' : 'Could not load progress. Saved answers have not been deleted.'}</p>
      <Button className="course-button" onClick={progress.retry}>{ru ? 'Повторить' : 'Retry'}</Button>
    </div>}
    {progress.status === 'loading' && <p role="status" className="course-muted">{ru ? 'Загружаем прогресс…' : 'Loading progress…'}</p>}
    {courses.length > 1 && <div className="course-filters">
      <input type="search" placeholder={ru ? 'Название или тема' : 'Course or topic'} aria-label={ru ? 'Поиск курсов' : 'Search courses'} value={query} onChange={event => setQuery(event.target.value)} />
      <div className="learning-actions">
        {(['all', 'saved', 'started'] as const).map(key => key === 'saved' && !data.native ? null :
          <button className="course-button" type="button" key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>
            {key === 'all' ? ru ? 'Все' : 'All' : key === 'saved' ? ru ? 'На устройстве' : 'On device' : ru ? 'Начатые' : 'Started'}
          </button>)}
      </div>
    </div>}
    {!visible.length && <p role="status">{ru ? 'Подходящих курсов нет.' : 'No matching courses.'} <button className="learning-text-button" onClick={() => { setQuery(''); setFilter('all'); }}>{ru ? 'Сбросить' : 'Reset'}</button></p>}
    {active && visible.includes(active) && <section className="learning-catalogue-section">
      <CourseCatalogueCard course={active} lang={lang} current progressKnown={known} fromReader={fromReader} />
    </section>}
    {visible.includes(data.general) && data.general !== active && <section className="learning-catalogue-section">
      <h2>{ru ? 'Основной курс' : 'General course'}</h2>
      <CourseCatalogueCard course={data.general} lang={lang} current={active?.id === data.general.id} progressKnown={known} fromReader={fromReader} />
    </section>}
    {specialists.length > 0 && <section className="learning-catalogue-section">
      <h2>{ru ? 'Специальные курсы' : 'Specialist courses'}</h2>
      <div className="learning-catalogue-grid">
        {specialists.map(course => <CourseCatalogueCard key={course.id} course={course} lang={lang} current={active?.id === course.id} progressKnown={known} fromReader={fromReader} />)}
      </div>
    </section>}
  </section>;
}
