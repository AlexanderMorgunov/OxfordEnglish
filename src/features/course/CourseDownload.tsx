import { useState } from 'react';
import { Link } from 'react-router-dom';
import { COURSE_ID, pauseFiles, removeFiles, useCourseFiles } from '@/content/course-files';
import { downloadTelephoning } from '@/content/private-telephoning';
import { useUiLang } from '@/features/i18n/uiLang';
import { CourseDialog } from './CourseDialog';
import { useCourseNavigation } from './navigation';

export function CourseDownload({ manage = false, locked = false }: { manage?: boolean; locked?: boolean }) {
  const ru = useUiLang(s => s.lang === 'ru');
  const { phase, bytes, total } = useCourseFiles();
  const [dialog, setDialog] = useState<'remove' | 'network' | null>(null);
  const active = useCourseNavigation(s => s.activePackId === COURSE_ID);
  const running = phase === 'running';
  const ready = phase === 'ready';
  const amount = (value: number) => Math.ceil(value / 1e6) + (ru ? '\u00a0МБ' : '\u00a0MB');
  const start = () => {
    setDialog(null);
    void downloadTelephoning();
  };
  const confirm = () => {
    const connection = 'connection' in navigator ? navigator.connection : undefined;
    if (connection && typeof connection === 'object' && 'type' in connection &&
        (connection.type === 'wifi' || connection.type === 'ethernet')) start();
    else setDialog('network');
  };
  const remove = async () => {
    setDialog(null);
    await removeFiles();
    if (useCourseFiles.getState().phase === 'empty' && useCourseNavigation.getState().activePackId === COURSE_ID)
      useCourseNavigation.getState().activateCourse('dev-english-a2');
  };
  const close = () => setDialog(null);
  if (phase === 'checking' || phase === 'removing') return <p role="status">{ru ? 'Проверяем файлы…' : 'Checking files…'}</p>;
  const percent = Math.min(99, Math.floor(bytes * 100 / total));
  return <div className="course-download">
    {ready ? <span className="learning-current" role="status">✓ {ru ? 'Скачано' : 'Downloaded'} · {amount(bytes)}</span> : <>
      {(running || bytes > 0) && <div>
        <span className="course-muted">{running ? ru ? 'Загрузка' : 'Downloading' : ru ? 'На паузе' : 'Paused'} · {percent}%</span>
        <progress value={percent} max={100} aria-label={ru ? 'Загрузка курса' : 'Course download'} />
      </div>}
      {phase === 'space' && <p role="alert">{ru ? 'Недостаточно места. Освободите память и повторите.' : 'Not enough storage. Free some space and retry.'}</p>}
      {phase === 'error' && <p role="alert">{ru ? 'Не удалось загрузить курс. Проверьте сеть и свободное место.' : 'Download failed. Check your connection and storage.'}</p>}
      {!locked && <button type="button" className="course-button course-primary" onClick={running ? pauseFiles : confirm}>
        {running ? ru ? 'Пауза' : 'Pause' : bytes ? ru ? 'Продолжить загрузку' : 'Resume download' :
          (ru ? 'Скачать · ' : 'Download · ') + amount(total)}
      </button>}
    </>}
    {manage && ready && !locked && <p className="course-muted">{ru ? 'Скачанные уроки и аудио доступны офлайн бессрочно. Звонки с ИИ работают онлайн.' : 'Downloaded lessons and audio are available offline indefinitely. AI calls require internet.'}</p>}
    {manage && (ready || bytes > 0) && <button type="button" className="learning-text-button" onClick={() => setDialog('remove')}>
      {ready ? ru ? 'Удалить с устройства' : 'Remove from device' : ru ? 'Отменить загрузку' : 'Cancel download'}
    </button>}
    {dialog && <CourseDialog title={dialog === 'remove' ? ru ? 'Удалить файлы курса?' : 'Remove course files?' :
      ru ? 'Скачать курс?' : 'Download course?'} closeLabel={ru ? 'Закрыть' : 'Close'} onClose={close}>
      <strong>English for Telephoning</strong>
      {dialog === 'remove' ? <>
        <p>{ru ? 'Прогресс и слова сохранятся.' : 'Progress and vocabulary will be kept.'} {active && (ru ? 'Текущим станет General English.' : 'General English will become current.')}</p>
        <button className="course-button" onClick={remove}>{ru ? 'Удалить файлы' : 'Remove files'}</button>
      </> : <>
        <p>{ru ? 'Уроки и аудио' : 'Lessons and audio'} · {amount(Math.max(total - bytes, 1))}</p>
        <p>{ru ? 'Без Wi-Fi может взиматься плата за мобильный трафик.' : 'Mobile data charges may apply without Wi-Fi.'}</p>
        <button className="course-button course-primary" onClick={start}>{ru ? 'Скачать сейчас' : 'Download now'}</button>
      </>}
      <button className="course-button course-quiet" onClick={close}>{ru ? 'Отмена' : 'Cancel'}</button>
    </CourseDialog>}
  </div>;
}

export function DownloadPreview() {
  const ru = useUiLang(s => s.lang === 'ru');
  return <section className="course-page learning-page">
    <Link to="/courses" className="course-button course-quiet">← {ru ? 'Все курсы' : 'All courses'}</Link>
    <article className="learning-card course-preview">
      <h1>English for Telephoning</h1>
      <p>A2–C1 · {ru ? '30 тем · 90 дней' : '30 topics · 90 days'}</p>
      <h2>{ru ? 'Чему вы научитесь' : 'What you will learn'}</h2>
      <ul>{(ru ? ['Принимать звонки и оставлять сообщения', 'Уточнять номера, даты и время', 'Договариваться о встречах и вести переговоры'] :
        ['Answer calls and leave messages', 'Confirm numbers, dates and times', 'Schedule meetings and negotiate']).map(item => <li key={item}>{item}</li>)}</ul>
      <p className="course-muted">{ru ? 'После скачивания уроки и аудио доступны офлайн без ограничения по времени. Для звонков с ИИ нужен интернет.' : 'Once downloaded, lessons and audio stay available offline indefinitely. AI calls require internet.'}</p>
      <CourseDownload manage />
    </article>
  </section>;
}
