import { useTelephoningAvailability } from '@/features/games/availability';
import { checkCourse, pauseUpdate, setAutoUpdates, useUpdates } from '@/content/course-updates';
import { useUiLang } from '@/features/i18n/uiLang';

export function AutoUpdates() {
  const ru = useUiLang(s => s.lang === 'ru');
  const auto = useUpdates(s => s.auto);
  return <label className="flex min-h-11 items-center gap-3">
    <input type="checkbox" className="size-5 shrink-0" checked={auto} onChange={event => setAutoUpdates(event.target.checked)} />
    {ru ? 'Автообновление курсов по Wi-Fi' : 'Auto-update courses over Wi-Fi'}
  </label>;
}

export function CourseUpdates({ specialist }: { specialist: boolean }) {
  const course = specialist ? 'phone' : 'general';
  const { phase, delta, loaded } = useUpdates(s => s[course]);
  const ru = useUiLang(s => s.lang === 'ru');
  const online = useTelephoningAvailability(s => s.access === 'allowed');
  if (specialist && !online && phase !== 'ready') return <p className="course-muted">
    {ru ? 'Для проверки обновлений подключитесь к интернету.' : 'Connect to check for updates.'}
  </p>;
  const bytes = delta?.bytes ?? 0;
  const size = bytes >= 1000000 ? (bytes / 1000000).toLocaleString(ru ? 'ru' : 'en', { maximumFractionDigits: 1 }) + (ru ? ' МБ' : ' MB')
    : Math.ceil(bytes / 1000) + (ru ? ' КБ' : ' KB');
  const notes = delta?.release.notes?.[ru ? 'ru' : 'en'];
  const count = delta?.changed.length ?? 0;
  const ready = phase === 'ready';
  const loading = phase === 'loading';
  const checking = phase === 'checking';
  const label = ready ? (ru ? 'Применить и перезапустить' : 'Apply and restart') :
    loading ? (ru ? 'Пауза' : 'Pause') : phase === 'failed' ? (ru ? 'Повторить' : 'Retry') :
      phase === 'paused' ? (ru ? 'Продолжить загрузку' : 'Resume download') :
        delta ? (ru ? 'Обновить' : 'Update') + (bytes ? ' · ' + size : '') :
          ru ? 'Проверить обновления' : 'Check for updates';
  return <div className="grid min-w-0 gap-2">
    <div role="status" className="course-muted">
      {checking ? (ru ? 'Проверяем обновления…' : 'Checking for updates…') :
        ready ? (ru ? 'Обновление установится при следующем запуске.' : 'The update will apply on next launch.') :
          phase === 'failed' ? (ru ? 'Не удалось обновить курс. Текущая версия доступна.' : 'Update failed. Your current course is available.') :
            loading ? (ru ? 'Загружаем обновление…' : 'Downloading update…') :
              phase === 'paused' ? (ru ? 'Загрузка приостановлена' : 'Download paused') :
                phase === 'current' ? (ru ? 'Курс обновлён' : 'Up to date') :
                  delta && <><strong>{ru ? 'Доступно обновление' : 'Update available'}</strong>
                    <p>{notes || (ru ? 'Изменено файлов · ' : 'Changed files · ') + (count + delta.removed.length)}</p></>}
    </div>
    {loading && <progress className="w-full" aria-label={ru ? 'Загрузка обновления' : 'Update download'} max={bytes || 1} value={loaded} />}
    {!checking && <button type="button" className="course-button course-quiet justify-self-start"
      onClick={() => ready ? location.reload() : loading ? pauseUpdate(course) : void checkCourse(course, !!delta)}>{label}</button>}
  </div>;
}
