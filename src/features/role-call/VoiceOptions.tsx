import { useId } from 'react';
import { useUiLang } from '@/features/i18n/uiLang';
import type { DictationError } from '@/features/vocab/dictation-types';
import type { useVoiceOptions } from './useVoiceOptions';

const messages: Record<DictationError['code'], [string, string]> = {
  permission: ['Разрешите доступ к микрофону в настройках приложения или сайта.', 'Allow microphone access in app or site settings.'],
  unsupported: ['Распознавание здесь недоступно.', 'Speech recognition is unavailable.'],
  language: ['Проверьте, установлен ли английский язык (США).', 'Check that US English is installed.'],
  empty: ['Не удалось разобрать речь. Повторите ближе к микрофону.', 'No speech detected. Move closer and try again.'],
  network: ['Сервису нужно подключение к сети.', 'The service needs a network connection.'],
  busy: ['Микрофон занят. Повторите через несколько секунд.', 'Microphone busy. Try again in a few seconds.'],
  canceled: ['Запись отменена.', 'Input canceled.'],
  failed: ['Не удалось распознать ответ.', 'Could not recognize your reply.'],
  timeout: ['Сервис не ответил вовремя.', 'The service timed out.'],
};
export function VoiceMessage({ error }: { error: DictationError['code'] }) {
  const ru = useUiLang(s => s.lang) === 'ru';
  return <p role="alert">{messages[error][ru ? 0 : 1]}</p>;
}

export function VoiceOptions({ voice }: { voice: ReturnType<typeof useVoiceOptions> }) {
  const group = useId();
  const ru = useUiLang(s => s.lang) === 'ru';
  const { cap, mode, select, busy, check, failed, ready } = voice;
  return <>
    <h3>{ru ? 'Распознавание речи' : 'Speech recognition'}</h3>
    {busy && <p role="status">{ru ? 'Подготовка…' : 'Preparing…'}</p>}
    {failed && <p role="alert">{ru ? 'Не удалось включить распознавание на устройстве. Проверьте соединение и повторите загрузку или сравните запись на слух.' : 'Could not enable on-device speech. Check your connection and retry, or compare by ear.'}</p>}
    <label className="rc-choice">
      <input type="radio" name={group} checked={mode === 'local'} onChange={() => select('local')} />
      {ru ? 'На устройстве' : 'On device'}
    </label>
    {!ready && mode === 'local' && !busy && <>
      <p className="rc-note">{cap?.local === 'downloading' ? ru ? 'Идёт загрузка языка.' : 'Language download in progress.'
        : cap?.native ? ru ? 'Проверьте английский (США) в настройках речи Android.' : 'Check US English in Android speech settings.'
        : cap?.local === 'downloadable' ? ru ? 'Нужно загрузить английскую модель браузера.' : 'Download the English browser model.'
        : ru ? 'Локальная проверка недоступна. Можно повторять вслух без проверки.' : 'On-device mode unavailable. Practise aloud without checking.'}</p>
      {cap?.local === 'downloadable' && cap.install &&
        <button className="rc-secondary" onClick={() => void voice.install()}>{ru ? 'Загрузить английский' : 'Download English'}</button>}
      <button className="rc-link" onClick={() => void check()}>{ru ? 'Проверить снова' : 'Check again'}</button>
    </>}
    {cap?.system && <>
      <label className="rc-choice">
        <input type="radio" name={group} checked={mode === 'system'} onChange={() => select('system')} />
        {ru ? 'Системный сервис' : 'System service'}
      </label>
      <p className="rc-note">{ru ? 'Системный сервис браузера или Android может отправлять голос на сервер. Может понадобиться интернет.' : 'The browser or Android system service may send voice to its servers and require internet.'}</p>
    </>}
    <p className="rc-note">{ru ? 'Нажмите «Сказать» и дождитесь сигнала на экране. Сверяем слова, произношение не оцениваем.' : 'Press Speak and wait for the listening prompt. We check words only, without scoring pronunciation.'}</p>
  </>;
}
