import { useCourseFiles } from '@/content/course-files';
import { usesCourseDownloads } from '@/features/games/availability';
import { CourseUpdates } from './CourseUpdates';
import { CourseDownload } from './CourseDownload';
import { useCourseNavigation } from './navigation';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, PixelImage } from '@/shared/ui';
import { tr } from '@/features/i18n/uiLang';
import type { UiLang } from '@/features/i18n/uiLang';
import { ContentLoadError } from '@/content/ContentLoadError';
import { CourseDialog } from './CourseDialog';
import { countLabel } from './model';
import type { LearningCourse } from './useLearningCourses';
import { lessonHref, programHref } from './links';

export function CourseIdentity({ course, lang, current = false, heading = 'h2' }: {
  course: LearningCourse; lang: UiLang; current?: boolean; heading?: 'h2' | 'h3';
}) {
  const ru = lang === 'ru';
  const Heading = heading;
  return <div className="learning-course-identity">
    <div className="learning-course-art"><PixelImage src={course.artwork} alt="" /></div>
    <div className="min-w-0">
      {current && <span className="learning-current">{ru ? 'Текущий курс' : 'Current course'}</span>}
      <Heading>{course.title}</Heading>
      <p className="learning-course-meta">
        <span className="course-badge">{course.level}</span>
        <span>{countLabel(course.topics, ru, 'topic')} · {countLabel(course.days, ru, 'day')}</span>
      </p>
    </div>
  </div>;
}

export function CourseMeter({ course, lang, progressKnown }: {
  course: LearningCourse; lang: UiLang; progressKnown: boolean;
}) {
  const ru = lang === 'ru';
  if (!progressKnown || !course.model) return null;
  const { done, total } = course.model;
  const label = ru ? 'Пройдено дней' : 'Days complete';
  return <div className="learning-meter">
    <div><span>{label}</span><strong>{done} {ru ? 'из' : 'of'} {total}</strong></div>
    <div className="learning-meter-track" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={Math.max(1, total)} aria-valuenow={done}>
      <span style={{ width: `${total ? (done / total) * 100 : 0}%` }} />
    </div>
  </div>;
}

export function CourseResumeAction({ course, lang, progressKnown, short = false, fromReader = false }: {
  course: LearningCourse; lang: UiLang; progressKnown: boolean; short?: boolean; fromReader?: boolean;
}) {
  const [choosing, setChoosing] = useState(false);
  const ru = lang === 'ru';
  const model = course.model;
  if (course.status !== 'ready' || !progressKnown || !model?.candidate || model.allDone) return null;
  const { candidate, partials, explicit } = model;
  const choose = !explicit && partials.length > 1;
  const continuing = explicit || candidate.progress.state === 'in-progress';
  const label = continuing
    ? ru ? short ? 'Продолжить' : 'Продолжить день' : short ? 'Continue' : 'Continue day'
    : ru ? short ? 'Начать' : 'Начать день' : short ? 'Start' : 'Start day';
  return <>
    {choose ? <Button className="course-button course-primary" onClick={() => setChoosing(true)}>
      {ru ? 'Выбрать день' : 'Choose a day'}
    </Button> : <Link className="course-button course-primary" data-course-focus={short ? `resume:${course.id}` : 'resume'} to={lessonHref(candidate, fromReader)}>{label}</Link>}
    {!short && !choose && partials.length > 1 && <Button variant="ghost" className="course-button course-quiet" onClick={() => setChoosing(true)}>{ru ? 'Другие начатые' : 'Other started days'}</Button>}
    {choosing && <CourseDialog title={ru ? 'Что продолжим?' : 'What will you continue?'} closeLabel={ru ? 'Закрыть выбор дня' : 'Close day choices'} onClose={() => setChoosing(false)}>
      <p className="course-muted">{ru ? 'Начатые дни по порядку курса.' : 'Started days in course order.'}</p>
      <div className="course-partials">
        {partials.map(entry => <Link key={entry.day.id} className="course-button course-partial-choice" to={lessonHref(entry, fromReader)} onClick={() => setChoosing(false)}>
          <strong>{tr(entry.day.title, lang)}</strong>
          <span>{tr(entry.unit.title, lang)} · {entry.progress.completed}/{entry.progress.total} {ru ? 'верно' : 'correct'}</span>
        </Link>)}
      </div>
    </CourseDialog>}
  </>;
}

export function CourseCatalogueCard({ course, lang, current, progressKnown, fromReader }: {
  course: LearningCourse; lang: UiLang; current: boolean; progressKnown: boolean; fromReader: boolean;
}) {
  const ru = lang === 'ru';
  const native = usesCourseDownloads();
  const installed = useCourseFiles(s => s.phase === 'ready');
  const downloadable = native && course.specialist;
  return <article className="learning-card learning-catalogue-card" data-current={current}>
    <CourseIdentity course={course} lang={lang} current={current} heading="h3" />
    <div className="learning-catalogue-copy">
      {!current && <p>{course.description[lang]}</p>}
      {native && !course.specialist && <span className="learning-current">{ru ? 'В приложении' : 'Included'}</span>}
      {downloadable && installed && <CourseDownload manage />}
      {native && (!downloadable || installed) && <CourseUpdates specialist={course.specialist} />}
      {course.status === 'error' ? <ContentLoadError retry={course.load} /> :
        <CourseMeter course={course} lang={lang} progressKnown={progressKnown} />}
    </div>
    <div className="learning-actions">
      {downloadable && !installed && <CourseDownload manage />}
      {!native && course.specialist && !course.model && course.status !== 'error' ?
        <Link className="course-button course-primary" to={programHref(course, fromReader) + (fromReader ? '&start=1' : '?start=1')}>{ru ? 'Начать курс' : 'Start course'}</Link> :
        native && !current && (!downloadable || installed) ?
        <Button className="course-button course-primary" onClick={() => useCourseNavigation.getState().activateCourse(course.id)}>{ru ? 'Сделать текущим' : 'Set as current'}</Button> :
        <CourseResumeAction course={course} lang={lang} progressKnown={progressKnown} short fromReader={fromReader} />}
      <Link className="course-button" data-course-focus={`program:${course.id}`} to={programHref(course, fromReader)}>{ru ? native ? 'Программа' : 'Программа курса' : 'Course programme'}</Link>
    </div>
  </article>;
}
