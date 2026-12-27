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
  return <article className="learning-card learning-catalogue-card">
    <CourseIdentity course={course} lang={lang} current={current} heading="h3" />
    <div className="learning-catalogue-copy">
      <p>{course.description[lang]}</p>
      {course.status === 'error' ? <ContentLoadError retry={course.load} /> :
        <CourseMeter course={course} lang={lang} progressKnown={progressKnown} />}
    </div>
    <div className="learning-actions">
      <CourseResumeAction course={course} lang={lang} progressKnown={progressKnown} short fromReader={fromReader} />
      <Link className="course-button" data-course-focus={`program:${course.id}`} to={programHref(course, fromReader)}>{ru ? 'Программа курса' : 'Course programme'}</Link>
    </div>
  </article>;
}
