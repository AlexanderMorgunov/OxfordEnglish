import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Button, PixelImage } from '@/shared/ui';
import { ContentLoadError } from '@/content/ContentLoadError';
import { useTelephoningStore } from '@/content/store';
import { useTelephoningAllowed } from '@/features/games/availability';
import publicCatalog from '@/seo/public-catalog.json';
import { useUiLang, tr } from '@/features/i18n/uiLang';
import { dayExerciseIds, requiredRoleCalls, roleCallId, solvedExerciseIds } from '@/features/progress/completion';
import { BackToReader } from '@/features/reader/BackToReader';
import { useCompleteAnnouncementVisit } from '@/features/announcements/model';
import { telephoningAnnouncement } from '@/features/announcements/telephoning';
import { useCourseProgress } from './useCourseProgress';
import { courseModel, countLabel } from './model';
import { useCourseNavigation } from './navigation';
import { useBrowsePosition } from './useBrowsePosition';
import { CourseMeter, CourseResumeAction } from './LearningCourseCards';
import { lessonHref } from './links';
import { telephoningCourseInfo, TELEPHONING_PACK_ID } from './useLearningCourses';
import { useTelephoningTopicArt } from './useTelephoningTopicArt';
import './learning.css';

export function TelephoningPublicSummary() {
  const lang = useUiLang(state => state.lang);
  const course = publicCatalog.telephoning;
  return <section className="course-page learning-page">
    <Link to="/courses" className="course-button course-quiet course-back">← {lang === 'ru' ? 'Все курсы' : 'All courses'}</Link>
    <div className="learning-card learning-program-head">
      <h1>{course.title}</h1>
      <p>{course.description[lang]}</p>
      <p className="course-muted">{course.practice[lang]}</p>
      <p className="learning-course-meta">{course.level} · {countLabel(course.topics, lang === 'ru', 'topic')} · {countLabel(course.days, lang === 'ru', 'day')}</p>
    </div>
  </section>;
}
export function TelephoningOverview() {
  const lang = useUiLang(state => state.lang);
  const ru = lang === 'ru';
  const { pack, status, load } = useTelephoningStore();
  const allowed = useTelephoningAllowed();
  const progress = useCourseProgress();
  const root = useRef<HTMLElement>(null);
  const navigate = useNavigate();
  const start = useSearchParams()[0].get('start') === '1';
  const fromReader = useSearchParams()[0].get('from') === 'reader';
  const work = useCourseNavigation(s => s.workByPack[TELEPHONING_PACK_ID] ?? null);
  const activePackId = useCourseNavigation(s => s.activePackId);
  const expanded = useCourseNavigation(s => s.packId === TELEPHONING_PACK_ID ? s.expanded : null);
  const expandedTopics = useCourseNavigation(s => s.packId === TELEPHONING_PACK_ID ? s.expandedTopics : null);
  const solved = useMemo(() => solvedExerciseIds(progress.attempts), [progress.attempts]);
  const model = useMemo(() => pack ? courseModel(pack, progress.attempts, work, null) : null, [pack, progress.attempts, work]);
  const ready = status === 'ready' && !!pack && !!model && progress.status !== 'loading';
  const known = progress.status === 'ready';
  const candidate = model?.candidate;
  const currentGroup = model?.groups.find(group => group.units.some(unit => unit.id === candidate?.unit.id));
  const initialLevel = currentGroup?.level ?? model?.groups[0]?.level;
  const initialTopic = candidate?.unit.id ?? model?.groups[0]?.units[0]?.id;
  const open = expanded ?? (initialLevel ? [initialLevel] : []);
  const topics = expandedTopics ?? (initialTopic ? [initialTopic] : []);
  useEffect(() => {
    if (allowed && start && progress.status === 'ready' && candidate && !model?.allDone) {
      void navigate(lessonHref(candidate, fromReader), { replace: true });
    }
  }, [allowed, start, progress.status, candidate, model?.allDone, navigate, fromReader]);
  const course = telephoningCourseInfo(pack, model, status, load);
  const topicArt = useTelephoningTopicArt(!!pack && status === 'ready');
  useCompleteAnnouncementVisit(telephoningAnnouncement, status === 'ready' && !!pack);
  useEffect(() => { if (allowed) void load(); }, [allowed, load]);
  useLayoutEffect(() => { if (pack) useCourseNavigation.getState().prepare(pack.manifest.id); }, [pack]);
  useEffect(() => {
    if (!ready) return;
    if (expanded === null && initialLevel) useCourseNavigation.getState().setExpanded([initialLevel]);
    if (expandedTopics === null && initialTopic) useCourseNavigation.getState().setExpandedTopics([initialTopic]);
  }, [ready, expanded, expandedTopics, initialLevel, initialTopic]);
  const capture = useBrowsePosition(`${TELEPHONING_PACK_ID}:overview:${fromReader}`, ready, root);

  return <section ref={root} className="course-page learning-page" onClickCapture={capture} data-onboarding-ready={ready}>
    <BackToReader />
    <Link to={`/courses${fromReader ? '?from=reader' : ''}`} className="course-button course-quiet course-back" data-course-focus="back-courses">← {ru ? 'Все курсы' : 'All courses'}</Link>
    <div className="learning-card learning-program-head">
      <div className="learning-program-intro">
        <div className="learning-course-art"><PixelImage src={course.artwork} alt="" /></div>
        <div className="min-w-0">
          {activePackId === course.id && <span className="learning-current">{ru ? 'Текущий курс' : 'Current course'}</span>}
          <h1 tabIndex={-1}>English for Telephoning</h1>
          <p>{course.description[lang]}</p>
          <p className="learning-course-meta"><span className="course-badge">{course.level}</span> {countLabel(course.topics, ru, 'topic')} · {countLabel(course.days, ru, 'day')}</p>
        </div>
        <div className="learning-actions">
          <CourseResumeAction course={course} lang={lang} progressKnown={known} fromReader={fromReader} />
          {activePackId !== course.id ? <Button className="course-button" onClick={() => {
            useCourseNavigation.getState().activateCourse(course.id);
            navigate(`/${fromReader ? '?from=reader' : ''}`);
          }}>{ru ? 'Сделать текущим' : 'Set as current'}</Button> :
            <Link className="course-button course-quiet" to={`/${fromReader ? '?from=reader' : ''}`}>{ru ? 'К «Сегодня»' : 'Back to Today'}</Link>}
        </div>
      </div>
      <CourseMeter course={course} lang={lang} progressKnown={known} />
      <p className="mt-3 text-sm leading-relaxed text-muted">{publicCatalog.telephoning.practice[lang]}</p>
    </div>
    {progress.status === 'error' && <div role="alert" className="learning-notice">
      <p>{ru ? 'Не удалось загрузить прогресс. Сохранённые ответы не удалены.' : 'Could not load progress. Saved answers have not been deleted.'}</p>
      <Button className="course-button" onClick={progress.retry}>{ru ? 'Повторить' : 'Retry'}</Button>
    </div>}
    {status === 'error' ? <ContentLoadError retry={load} /> : !ready ? (
      <p role="status" className="course-muted">{ru ? 'Загружаем курс и прогресс…' : 'Loading course and progress…'}</p>
    ) : model && <div className="learning-program">
      {model.groups.map(group => {
        const isOpen = open.includes(group.level);
        return <section key={group.level} className="learning-card learning-program-level">
          <h2>
            <button type="button" className="learning-level-toggle course-level-toggle" aria-expanded={isOpen}
              aria-controls={`tel-level-${group.level}`} data-course-focus={`level:${group.level}`}
              onClick={() => useCourseNavigation.getState().setExpanded(isOpen ? open.filter(level => level !== group.level) : [...open, group.level])}>
              <strong>{group.level}</strong><span>{countLabel(group.units.length, ru, 'topic')} · {countLabel(group.total, ru, 'day')}</span>
              {known && <span>{group.done} {ru ? 'из' : 'of'} {group.total}</span>}
              <span className="learning-toggle-arrow" aria-hidden="true">{isOpen ? '⌃' : '⌄'}</span>
            </button>
          </h2>
          <div id={`tel-level-${group.level}`} hidden={!isOpen}>
            {group.units.map(unit => {
              const topicOpen = topics.includes(unit.id);
              const art = topicArt(unit.id);
              const doneDays = unit.days.filter(day => model.byId.get(day.id)?.progress.state === 'done').length;
              return <section key={unit.id} className="learning-program-topic">
                <h3>
                  <button type="button" className="learning-topic-toggle" aria-expanded={topicOpen} aria-controls={`tel-topic-${unit.id}`}
                    data-course-focus={`topic:${unit.id}`}
                    onClick={() => useCourseNavigation.getState().setExpandedTopics(topicOpen ? topics.filter(id => id !== unit.id) : [...topics, unit.id])}>
                    {art && <PixelImage src={art} alt="" className="learning-topic-art" key={art} />}
                    <span className="min-w-0 flex-1">{tr(unit.title, lang)}</span>
                    {known && <span className="course-muted">{doneDays} {ru ? 'из' : 'of'} {unit.days.length}</span>}
                    <span className="learning-toggle-arrow" aria-hidden="true">{topicOpen ? '⌃' : '⌄'}</span>
                  </button>
                </h3>
                <ol id={`tel-topic-${unit.id}`} className="learning-program-days" hidden={!topicOpen}>
                  {unit.days.map((day, index) => {
                    const entry = model.byId.get(day.id);
                    if (!entry) return null;
                    const state = entry.progress.state;
                    const required = requiredRoleCalls(day);
                    const callPassed = required.length > 0 && required.every(section => solved.has(roleCallId(section.id)));
                    const onlyCallLeft = !callPassed && required.length > 0 && dayExerciseIds(day).every(id => solved.has(id));
                    const callLabel = callPassed ? ru ? 'Звонок пройден' : 'Call passed'
                      : onlyCallLeft ? ru ? 'Остался звонок' : 'Call remaining'
                        : ru ? 'Обязательный звонок не пройден' : 'Required call not passed';
                    const stateLabel = state === 'done' ? ru ? 'Пройдено' : 'Completed'
                      : state === 'in-progress' ? ru ? 'В процессе' : 'In progress' : ru ? 'Не начато' : 'Not started';
                    return <li key={day.id}>
                      <Link className="learning-program-day" data-current={candidate?.day.id === day.id} data-course-focus={`day:${day.id}`} to={lessonHref(entry, fromReader)}>
                        {known && <span className={state === 'done' ? 'text-teal' : state === 'in-progress' ? 'text-amber' : 'text-muted'} aria-hidden="true">{state === 'done' ? '✓' : state === 'in-progress' ? '◐' : '○'}</span>}
                        <span className="min-w-0 flex-1">
                          <span className="block">{ru ? 'День' : 'Day'} {index + 1}. {tr(day.title, lang)}</span>
                          {known && <span className="block course-muted">{stateLabel}{required.length > 0 && ` · ${callLabel}`}</span>}
                        </span>
                        <span aria-hidden="true">›</span>
                      </Link>
                    </li>;
                  })}
                </ol>
              </section>;
            })}
          </div>
        </section>;
      })}
    </div>}
  </section>;
}
