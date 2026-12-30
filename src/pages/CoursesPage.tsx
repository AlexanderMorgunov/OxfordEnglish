import { useRef, useSyncExternalStore } from 'react';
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
  const specialists = courses.filter(course => course.specialist);
  const known = progress.status === 'ready';
  const root = useRef<HTMLElement>(null);
  const capture = useBrowsePosition(`courses:${fromReader}`, progress.status !== 'loading', root);

  return <section className="course-page learning-page" ref={root} onClickCapture={capture} data-onboarding-ready={progress.status !== 'loading'}>
    <BackToReader />
    <div className="course-page-title learning-title">
      <div>
        <h1 tabIndex={-1}>{ru ? 'Курсы' : 'Courses'}</h1>
        <p>{ru ? 'Выберите бесплатную программу английского для вашей цели — общий курс или разговорную практику в специальных курсах.' : 'Choose a free English programme that fits your goal — general English or specialist conversation practice.'}</p>
      </div>
    </div>
    <CourseAccessStatus data={data} />
    {progress.status === 'error' && <div role="alert" className="learning-notice">
      <p>{ru ? 'Не удалось загрузить прогресс. Сохранённые ответы не удалены.' : 'Could not load progress. Saved answers have not been deleted.'}</p>
      <Button className="course-button" onClick={progress.retry}>{ru ? 'Повторить' : 'Retry'}</Button>
    </div>}
    {progress.status === 'loading' && <p role="status" className="course-muted">{ru ? 'Загружаем прогресс…' : 'Loading progress…'}</p>}
    <section className="learning-catalogue-section">
      <h2>{ru ? 'Основной курс' : 'General course'}</h2>
      <CourseCatalogueCard course={data.general} lang={lang} current={active?.id === data.general.id} progressKnown={known} fromReader={fromReader} />
    </section>
    {specialists.length > 0 && <section className="learning-catalogue-section">
      <h2>{ru ? 'Специальные курсы' : 'Specialist courses'}</h2>
      <div className="learning-catalogue-grid">
        {specialists.map(course => <CourseCatalogueCard key={course.id} course={course} lang={lang} current={active?.id === course.id} progressKnown={known} fromReader={fromReader} />)}
      </div>
    </section>}
  </section>;
}
