import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { ContentLoadError } from '@/content/ContentLoadError';
import { useTelephoningStore } from '@/content/store';
import { useUiLang, tr } from '@/features/i18n/uiLang';
import { dayExerciseIds, requiredRoleCalls, roleCallId, solvedExerciseIds } from '@/features/progress/completion';
import { useCourseProgress } from './useCourseProgress';
import { courseModel } from './model';
import { useCompleteAnnouncementVisit } from '@/features/announcements/model';
import { telephoningAnnouncement } from '@/features/announcements/telephoning';

export function TelephoningOverview() {
  const lang = useUiLang((state) => state.lang);
  const ru = lang === 'ru';
  const { pack, status, load } = useTelephoningStore();
  const progress = useCourseProgress();
  const solved = solvedExerciseIds(progress.attempts);
  const model = pack && progress.status === 'ready' ? courseModel(pack, progress.attempts, null, null) : null;
  useCompleteAnnouncementVisit(telephoningAnnouncement, status === 'ready' && !!pack);
  useEffect(() => { void load(); }, [load]);

  return (
    <section className="course-page">
      <Link to="/syllabus" className="course-button course-quiet course-back">← {ru ? 'Все курсы' : 'All courses'}</Link>
      <div className="course-page-title">
        <div>
          <h1 className="telephoning-title">English for Telephoning</h1>
          <p>{ru ? 'Английский для телефонных разговоров' : 'English for phone conversations'}{pack && model && ` · ${model.groups[0]?.level ?? pack.course.level}–${model.groups.at(-1)?.level ?? pack.course.level} · ${model.total} ${ru ? 'дней' : 'days'}`}</p>
        </div>
      </div>
      {progress.status === 'error' && <p role="status" className="mb-4 text-sm text-muted">
        {ru ? 'Не удалось загрузить прогресс.' : 'Could not load progress.'}{' '}
        <button className="min-h-11 text-teal underline" onClick={progress.retry}>{ru ? 'Повторить' : 'Retry'}</button>
      </p>}
      {status === 'error' ? <ContentLoadError retry={load} /> : !pack ? (
        <p role="status">{ru ? 'Загружаем уроки…' : 'Loading lessons…'}</p>
      ) : pack.units.map((unit) => {
        const doneDays = unit.days.filter(day => model?.byId.get(day.id)?.progress.state === 'done').length;
        const done = unit.days.length > 0 && doneDays === unit.days.length;
        return (
        <section className="mb-6" key={unit.id}>
          <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg font-semibold">{tr(unit.title, lang)}</h2>
            {model && <span className={`text-sm ${done ? 'font-semibold text-teal' : 'text-muted'}`}>
              {done ? ru ? '✓ Юнит пройден' : '✓ Unit completed' : `${doneDays} ${ru ? 'из' : 'of'} ${unit.days.length} ${ru ? 'дней' : 'days'}`}
            </span>}
          </div>
          <ol className="grid gap-2">
            {unit.days.map((day) => {
              const state = model?.byId.get(day.id)?.progress.state;
              const calls = requiredRoleCalls(day);
              const callPassed = calls.length > 0 && calls.every(section => solved.has(roleCallId(section.id)));
              const onlyCallLeft = !callPassed && calls.length > 0 && dayExerciseIds(day).every(id => solved.has(id));
              return (
              <li key={day.id}>
                <Link className="course-topic telephoning-topic" to={`/course/${unit.id}/day/${day.id}`}>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">{tr(day.title, lang)}</span>
                    {state && calls.length > 0 && <span className={`block text-sm ${callPassed ? 'text-muted' : 'text-amber'}`}>
                      {callPassed ? ru ? 'Звонок пройден' : 'Call passed' : onlyCallLeft ? ru ? 'Остался звонок' : 'Call remaining' : ru ? 'Звонок не пройден' : 'Call not passed'}
                    </span>}
                  </span>
                  {state && <span className={`shrink-0 text-sm ${state === 'done' ? 'text-teal' : state === 'in-progress' ? 'text-amber' : 'text-muted'}`}>
                    {state === 'done' ? ru ? '✓ Пройдено' : '✓ Completed' : state === 'in-progress' ? ru ? 'В процессе' : 'In progress' : ru ? 'Не начато' : 'Not started'}
                  </span>}
                </Link>
              </li>
              );
            })}
          </ol>
        </section>
        );
      })}
    </section>
  );
}
