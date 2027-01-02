import { CourseDownload } from './CourseDownload';
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Button, PixelImage } from '@/shared/ui';
import { ContentLoadError } from '@/content/ContentLoadError';
import { tr } from '@/features/i18n/uiLang';
import { BackToReader } from '@/features/reader/BackToReader';
import { ExpiryNotice } from '@/features/account/ExpiryNotice';
import { AppearanceThemes } from '@/features/appearance/ThemePicker';
import { AndroidInstallOffer } from '@/features/android-install/AndroidInstallOffer';
import { AnnouncementSlot } from '@/features/announcements/AnnouncementSlot';
import { refreshGameAvailability } from '@/features/games/availability';
import { focusNavigationControl } from '@/layout/navigation-focus';
import { CourseDialog } from './CourseDialog';
import { CourseIdentity, CourseMeter, CourseResumeAction } from './LearningCourseCards';
import { programHref } from './links';
import { countLabel } from './model';
import { useCourseNavigation } from './navigation';
import { useLearningCourses } from './useLearningCourses';
import type { LearningCourse } from './useLearningCourses';
import './course.css';
import './learning.css';

type LearningData = ReturnType<typeof useLearningCourses>;

function chooseCourse(course: LearningCourse) {
  useCourseNavigation.getState().activateCourse(course.id);
}

export function CourseAccessStatus({ data }: { data: LearningData }) {
  const { ru, privatePending, access, general, withdrawnNotice, dismissWithdrawal } = data;
  if (withdrawnNotice) return <div className="learning-notice" role="status">
    <p>{ru ? 'Доступ к предыдущему курсу изменился. Сейчас выбран основной курс. Ваш прогресс сохранён.' : 'Access to the previous course has changed. The general course is now selected. Your progress is saved.'}</p>
    <Button variant="ghost" className="course-button course-quiet" onClick={dismissWithdrawal}>{ru ? 'Понятно' : 'Dismiss'}</Button>
  </div>;
  if (!privatePending) return null;
  return <div className="learning-notice" role="status">
    <p>{access === 'loading' || access === 'session-changed'
      ? ru ? 'Проверяем доступ к текущему курсу…' : 'Checking access to the current course…'
      : ru ? 'Не удалось проверить доступ к текущему курсу. Ваш прогресс сохранён.' : 'Could not check access to the current course. Your progress is saved.'}</p>
    <div className="learning-actions">
      {access !== 'loading' && <Button className="course-button" onClick={() => void refreshGameAvailability()}>{ru ? 'Повторить' : 'Retry'}</Button>}
      <Button className="course-button" onClick={() => chooseCourse(general)}>{ru ? 'Выбрать основной курс' : 'Choose the general course'}</Button>
    </div>
  </div>;
}

function ReviewCard({ data }: { data: LearningData }) {
  const { ru, progress } = data;
  const due = progress.due;
  return <section className="learning-card learning-review" data-tour="review">
    <div className="learning-review-title">
      <PixelImage src="/assets/pixel/nav/review.png" alt="" className="h-8 w-8 shrink-0" />
      <div><h2>{ru ? 'Повторение' : 'Review'}</h2><p>{ru ? 'Интервальные карточки' : 'Spaced repetition'}</p></div>
    </div>
    {due === null ? <p role="status" className="course-muted">
      {progress.status === 'loading' ? ru ? 'Загружаем карточки…' : 'Loading cards…' : ru ? 'Не удалось загрузить число карточек.' : 'Could not load the number of cards.'}
    </p> : due === 0 ? <p>{ru ? 'На сегодня карточек нет.' : 'No cards due today.'}</p> :
      <p className="learning-due"><strong aria-hidden="true">{due}</strong><span className="sr-only">{due} </span>{countLabel(due, ru, 'card').replace(/^\d+\s*/, '')} {ru ? 'к повторению' : 'due for review'}</p>}
    <Link className="course-button" to={due === 0 ? '/vocabulary' : '/review'}>
      {due === 0 ? ru ? 'Открыть словарь' : 'Open vocabulary' : ru ? 'Повторить слова' : 'Review words'}
    </Link>
  </section>;
}

function ActiveCourse({ course, data, onSwitch, fromReader }: {
  course: LearningCourse; data: LearningData; onSwitch: () => void; fromReader: boolean;
}) {
  const { ru, lang, progress, learner, courses } = data;
  const model = course.model;
  const known = progress.status === 'ready';
  const candidate = model?.candidate;
  const multiple = known && model && !model.explicit && model.partials.length > 1;
  return <section className="learning-card learning-current-card" data-tour="start">
    <div className="learning-current-head">
      <CourseIdentity course={course} lang={lang} current />
      {courses.length > 1 && <button className="learning-text-button" type="button" aria-haspopup="dialog" onClick={onSwitch}>{ru ? 'Сменить курс' : 'Switch course'}</button>}
    </div>
    {course.specialist && !data.installed ? <CourseDownload /> : <div className="learning-next">
      {course.status === 'error' ? <ContentLoadError retry={course.load} /> :
        course.status !== 'ready' || progress.status === 'loading' ? <p role="status" className="course-muted">{ru ? 'Загружаем курс и прогресс…' : 'Loading course and progress…'}</p> :
        progress.status === 'error' ? <div role="alert" className="course-notice">
          <p>{ru ? 'Не удалось прочитать прогресс. Сохранённые ответы не удалены.' : 'Could not read progress. Saved answers have not been deleted.'}</p>
          <Button className="course-button" onClick={progress.retry}>{ru ? 'Загрузить прогресс' : 'Retry progress'}</Button>
        </div> : model?.allDone ? <>
          <p className="learning-kicker">{ru ? 'Курс завершён' : 'Course complete'}</p>
          <h3>{ru ? 'Все дни пройдены' : 'Every course day is complete'}</h3>
          <p>{ru ? 'Можно повторить любую тему или выбрать другой курс.' : 'Revisit any topic or choose another course.'}</p>
        </> : candidate ? <>
          <p className="learning-kicker">{multiple ? ru ? 'Есть несколько начатых дней' : 'You have several days in progress' :
            model?.explicit || candidate.progress.state === 'in-progress' ? ru ? 'Ваш незавершённый день' : 'Your unfinished day' :
              ru ? 'Следующий день' : 'Next day'}</p>
          <h3>{multiple ? ru ? 'Выберите, что продолжить' : 'Choose what to continue' : tr(candidate.day.title, lang)}</h3>
          {!multiple && <p>{tr(candidate.unit.title, lang)} · {ru ? 'День' : 'Day'} {candidate.unit.days.indexOf(candidate.day) + 1} {ru ? 'из' : 'of'} {candidate.unit.days.length}{candidate.day.level && ` · ${candidate.day.level}`}</p>}
        </> : <p>{ru ? 'В этом курсе пока нет доступных дней.' : 'This course has no available days yet.'}</p>}
      <div className="learning-actions">
        <CourseResumeAction course={course} lang={lang} progressKnown={known} fromReader={fromReader} />
        <Link className="course-button" to={programHref(course, fromReader)}>{ru ? 'Программа курса' : 'Course programme'}</Link>
        {!course.specialist && !learner.placementDone && !model?.allDone &&
          <Link to="/placement" className="course-button course-quiet">{ru ? 'Определить уровень' : 'Find my starting point'}</Link>}
      </div>
    </div>}
    <CourseMeter course={course} lang={lang} progressKnown={known} />
  </section>;
}

export function LearningToday() {
  const data = useLearningCourses();
  const { ru, lang, courses, active, progress } = data;
  const [params] = useSearchParams();
  const fromReader = params.get('from') === 'reader';
  const [picker, setPicker] = useState(false);
  const root = useRef<HTMLElement>(null);
  const others = courses.filter(course => course.id !== active?.id);
  const ready = !!active && active.status === 'ready' && progress.status !== 'loading';
  const activeId = active?.id;
  useEffect(() => { if (!activeId || courses.length < 2) setPicker(false); }, [activeId, courses.length]);
  const switchCourse = (course: LearningCourse) => {
    chooseCourse(course);
    setPicker(false);
    requestAnimationFrame(() => {
      root.current?.querySelector('h1')?.focus({ preventScroll: true });
      window.scrollTo({ top: 0, behavior: 'instant' });
    });
  };

  return <section ref={root} className="course-page learning-page" data-onboarding-ready={ready} aria-label={ru ? 'Сегодня' : 'Today'}>
    <BackToReader />
    <ExpiryNotice ru={ru} />
    <div className="course-page-title learning-title">
      <h1 tabIndex={-1}>{ru ? 'Сегодня' : 'Today'}</h1>
    </div>
    <CourseAccessStatus data={data} />
    <div className="learning-today-grid">
      {active && <ActiveCourse key={active.id} course={active} data={data} onSwitch={() => setPicker(true)} fromReader={fromReader} />}
      <ReviewCard data={data} />
    </div>
    {(others.length > 0 || !active) && <section className="learning-other-section">
      <div className="learning-section-head">
        <h2>{ru ? 'Другие доступные курсы' : 'Other available courses'}</h2>
        <Link className="learning-text-button" to={`/courses${fromReader ? '?from=reader' : ''}`}>{ru ? 'Все курсы' : 'All courses'}</Link>
      </div>
      <div className="learning-other-list">
        {others.map(course => <article className="learning-card learning-other-card" key={course.id}>
          <CourseIdentity course={course} lang={lang} heading="h3" />
          {progress.status === 'ready' && course.model && <p className="learning-other-progress">{course.model.done} {ru ? 'из' : 'of'} {course.model.total} {ru ? 'дней пройдено' : 'days complete'}</p>}
          <div className="learning-actions">
            {course.specialist && !data.installed ? <CourseDownload /> : <Button className="course-button" onClick={() => switchCourse(course)}>{ru ? 'Сделать текущим' : 'Set as current'}</Button>}
            <Link className="course-button course-quiet" to={programHref(course, fromReader)}>{ru ? 'Программа' : 'Programme'}</Link>
          </div>
        </article>)}
      </div>
    </section>}
    <AnnouncementSlot placement="today" onDismiss={() => focusNavigationControl(root.current?.querySelector<HTMLElement>('[data-course-focus="resume"]') ?? root.current?.querySelector('h1'))} />
    <AndroidInstallOffer ready={ready} />
    <AppearanceThemes placement="today" />
    {picker && active && courses.length > 1 && <CourseDialog title={ru ? 'Сменить курс' : 'Switch course'} closeLabel={ru ? 'Закрыть выбор курса' : 'Close course selection'} onClose={() => setPicker(false)}>
      <p className="course-muted">{ru ? 'Прогресс каждого курса сохраняется.' : 'Progress is saved separately for each course.'}</p>
      <div className="course-partials">
        {courses.map(course => course.specialist && !data.installed ?
          <Link key={course.id} to={programHref(course, fromReader)} className="course-button learning-picker-item">{course.title} · {ru ? 'Скачать' : 'Download'}</Link> : <button key={course.id} className="course-button learning-picker-item" type="button" aria-pressed={course.id === active.id}
          onClick={() => switchCourse(course)}>
          <span className="learning-course-art"><PixelImage src={course.artwork} alt="" /></span>
          <span className="min-w-0"><strong className="block">{course.title}</strong><span className="course-muted">{course.level} · {countLabel(course.days, ru, 'day')}</span></span>
        </button>)}
      </div>
    </CourseDialog>}
  </section>;
}
