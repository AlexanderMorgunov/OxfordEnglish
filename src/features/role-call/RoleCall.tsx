import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { ReadingSection, Speaker } from '@/content/schema';
import { usePackMediaUrl } from '@/content/media-base';
import { useUiLang, tr } from '@/features/i18n/uiLang';
import { Button, PixelImage } from '@/shared/ui';
import { Dialog } from '@/shared/ui/Dialog';
import { useCall } from './useCall';
import type { CallSpec } from './useCall';
import { useVoiceOptions } from './useVoiceOptions';
import { VoiceOptions, VoiceMessage } from './VoiceOptions';
import { Rehearsal } from './Rehearsal';
import type { Word } from './compare';
import { roleCallAnchor, roleCallId } from '@/features/progress/completion';
import { useSessionResults } from '@/features/progress/sessionResults';
import { recordRoleCall } from './progress';
import { captureDataScope } from '@/features/account/dataScope';
import './role-call.css';

type Props = { section: ReadingSection; call: CallSpec };

function PhoneIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="currentColor">
    <path d="M6.3 2.4c.9-.3 1.6.1 2 1l1.8 4a1.8 1.8 0 0 1-.5 2L8 10.8a15.4 15.4 0 0 0 5.3 5.3l1.5-1.8c.5-.5 1.3-.7 2-.4l3.9 1.8c.9.4 1.2 1.2 1 2.1l-.6 2.4c-.3 1-1.1 1.6-2.1 1.6C10.1 21.8 2.2 13.6 2.2 5c0-1 .6-1.8 1.6-2.1Z" />
  </svg>;
}
function Portrait({ person }: { person: Speaker }) {
  const url = usePackMediaUrl();
  return <PixelImage src={url(person.portrait.src)} alt="" className="rc-portrait" />;
}
function Words({ words }: { words: Word[] }) {
  return <p lang="en">{words.map((word, i) =>
    <span key={i}>{i > 0 && ' '}{word.matched ? word.text : <mark>{word.text}</mark>}</span>)}</p>;
}
function Contacts({ people, target, pick }: { people: Speaker[]; target: string; pick: (person: Speaker) => void }) {
  const [query, search] = useState('');
  const promptId = useId();
  const ru = useUiLang(s => s.lang) === 'ru';
  const searchLabel = ru ? 'Поиск контактов' : 'Search contacts';
  const names = people.filter(p => p.name.toLowerCase().includes(query.trim().toLowerCase()));
  return <>
    <h3 id={promptId}>{ru ? 'Позвоните' : 'Call'} <strong lang="en">{target}</strong></h3>
    <input type="search" value={query} onChange={e => search(e.target.value)}
      aria-label={searchLabel} aria-describedby={promptId} placeholder={searchLabel}/>
    <div className="rc-list">{names.map(p => <button key={p.name} onClick={() => pick(p)}>
      <Portrait person={p}/>{p.name}<span aria-hidden="true">›</span>
    </button>)}</div>
    {!names.length && <button onClick={() => search('')}>{ru ? 'Сбросить поиск' : 'Clear search'}</button>}
  </>;
}

export function RoleCall({ section, call }: Props) {
  const ru = useUiLang(s => s.lang) === 'ru';
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const passed = useSessionResults(s => s.results[roleCallId(section.id)]?.solved === true);
  const title = call.required ? ru ? 'Телефонный звонок' : 'Phone call' : ru ? 'Звонок по ролям' : 'Role-play call';
  const anchor = roleCallAnchor(section.id);
  const entry = useRef<HTMLDivElement>(null);
  const returnToSummary = () => {
    close();
    requestAnimationFrame(() => {
      const summary = document.getElementById('day-summary');
      summary?.focus({ preventScroll: true });
      summary?.scrollIntoView({ block: 'start' });
    });
  };
  useEffect(() => {
    if (location.hash === '#role-call' || location.hash === `#${anchor}`) entry.current?.scrollIntoView({ block: 'center' });
  }, [anchor]);
  return <div className="rc-entry" id={anchor} ref={entry} tabIndex={-1}>
    <div><div className="mb-1 flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <h3 className="font-semibold">{title}</h3>
      {call.required && <span role="status" className={`text-sm font-semibold ${passed ? 'text-teal' : 'text-amber'}`}>
        {passed ? ru ? '✓ Пройден' : '✓ Passed' : ru ? 'Не пройден' : 'Not passed'}
      </span>}
    </div>
      <p className="text-sm text-muted">{call.required
        ? passed
          ? ru ? 'Звонок засчитан. Можно повторить его в другой роли.' : 'Call completed. You can practise the other role.'
          : ru ? 'Чтобы завершить день, произнесите все реплики выбранной роли.' : 'To complete the day, say every reply in your chosen role.'
        : ru ? 'Ответьте на звонок или позвоните сами. Попробуйте обе роли.' : 'Answer the phone or make a call. Try both roles.'}</p>
    </div>
    <Button onClick={() => setOpen(true)}><PhoneIcon/>{passed ? ru ? 'Повторить звонок' : 'Repeat call' : ru ? 'Начать звонок' : 'Start call'}</Button>
    {open && <Dialog size="wide" title={title} onClose={close}>
      <CallScreen section={section} call={call} close={close} returnToSummary={returnToSummary} passed={passed}/>
    </Dialog>}
  </div>;
}

function CallScreen({ section, call, close, returnToSummary, passed }: Props & { close: () => void; returnToSummary: () => void; passed: boolean }) {
  const lang = useUiLang(s => s.lang);
  const ru = lang === 'ru';
  const flexibleHintId = useId();
  const url = usePackMediaUrl();
  const voice = useVoiceOptions();
  const c = useCall(section, call, close);
  const { stage, me, peer, line, index, lines, incoming, role, contact, move, turn } = c;
  const display = useRef<HTMLDivElement>(null);
  const [setup, setSetup] = useState(false);
  const previous = lines[index - 1];
  const count = lines.filter(b => b.speaker!.name === me.name).length;
  const accepted = c.answers.filter(answer => answer.status !== 'skip').length;
  const completed = stage === 'summary' && c.reachedEnd && count > 0 && accepted === count;
  const usedHint = c.answers.some(answer => answer.status === 'helped');
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'error'>('idle');
  const [currentScope] = useState(() => captureDataScope());
  const save = useCallback(() => {
    setSaveStatus('saving');
    void recordRoleCall(section.id, usedHint, currentScope).then(
      () => setSaveStatus('idle'),
      () => setSaveStatus('error')
    );
  }, [section.id, usedHint, currentScope]);
  useEffect(() => {
    if (call.required && completed && !passed) save();
  }, [call.required, completed, passed, save]);
  const swap = () => c.start(incoming ? 'caller' : 'receiver');
  const resume = () => c.fragment ? move('fragment') : turn(index);
  const restart = () => c.start(role);
  const showOther = ru ? 'Поменяться ролями' : 'Swap roles';
  const back = ru ? 'Продолжить' : 'Continue';
  const restartText = ru ? 'Начать заново' : 'Start again';
  const openOptions = () => { setSetup(false); c.pause('options'); };
  const canRecord = typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
  const active = ['waiting','input','fragment','peer','accepted','error','mismatch','reminder'].includes(stage);
  const answer = () => { if (voice.ready) c.listen(voice.mode, voice.quality); else openOptions(); };
  const finishReply = () => { if (voice.ready) c.listen(voice.mode, voice.quality, c.fragment); else openOptions(); };
  const respond = <button className="rc-primary" onClick={answer}>
    {voice.ready ? ru ? 'Сказать' : 'Speak' : ru ? 'Настроить микрофон' : 'Set up microphone'}
  </button>;
  const skip = <button className="rc-link" onClick={c.skip}>{ru ? 'Пропустить без проверки' : 'Skip without checking'}</button>;
  const sample = <button className="rc-link" onClick={() => c.replay(line.audio!.src)}>{ru ? 'Слушать образец' : 'Play example'}</button>;
  const compare = canRecord && <button className="rc-link" onClick={() => c.pause('rehearse')}>{ru ? 'Сравнить на слух' : 'Compare by ear'}</button>;
  const end = <button className="rc-round rc-end" onClick={() => c.pause()}><span><PhoneIcon/></span>{ru ? 'Завершить' : 'End call'}</button>;
  const clock = [Math.floor(c.elapsed / 60), c.elapsed % 60].map(v => String(v).padStart(2, '0')).join(':');
  const roles = <div className="rc-roles" role="group" aria-label={ru ? 'Ваша роль' : 'Your role'}>
    {(['receiver', 'caller'] as const).map((r, i) => {
      const person = lines[1-i]!.speaker!;
      return <button key={r} aria-pressed={r === role} onClick={() => c.choose(r)}>
        <Portrait person={person}/><span><strong>{i ? ru ? 'Исходящий' : 'Outgoing' : ru ? 'Входящий' : 'Incoming'}</strong>
        <small>{ru ? 'Вы — ' : 'You are '}{person.name}</small></span>
      </button>;
    })}
  </div>;
  useEffect(() => {
    const screen = display.current;
    if (!screen) return;
    screen.scrollTop = 0;
    if (stage === 'incoming') return;
    if (stage !== 'reminder' && stage !== 'accepted') screen.focus({ preventScroll: true });
    screen.closest('.rc-phone')?.scrollIntoView({ block: 'nearest' });
  }, [stage, index]);

  function bubble(i: number) {
    const b = lines[i]!;
    return <div className="rc-bubble"><p lang="en">{b.en}</p>
      {ru && b.ru && <><button className="rc-link" aria-expanded={c.translate} onClick={c.toggleTranslation}>{c.translate ? 'Скрыть перевод' : 'Перевод'}</button>
      {c.translate && <p className="rc-note">{b.ru}</p>}</>}
    </div>;
  }
  function content(): ReactNode {
    switch (stage) {
      case 'incoming':
      case 'dial': {
        const ringing = stage === 'incoming';
        const person = ringing ? peer : contact!;
        return <div className="rc-ringing">
          <div><h3>{person.name}</h3><p>{ringing ? ru ? 'Входящий звонок' : 'Incoming call' : ru ? 'Соединяем…' : 'Calling…'}</p></div>
          <div className="rc-halo"><Portrait person={person}/></div>
          <div className="rc-keys">
            <button className="rc-round rc-end" onClick={() => move(ringing ? 'declined' : 'contact')}><span><PhoneIcon/></span>
              {ringing ? ru ? 'Отклонить' : 'Decline' : ru ? 'Завершить' : 'End call'}</button>
            {ringing && <button className="rc-round" onClick={() => turn(0)}><span><PhoneIcon/></span>{ru ? 'Ответить' : 'Answer'}</button>}
          </div>
        </div>;
      }
      case 'contacts': return <Contacts people={call.contacts} target={peer.name} pick={c.select}/>;
      case 'contact': return <>
        <button className="rc-link" onClick={() => move('contacts')}>← {ru ? 'Контакты' : 'Contacts'}</button>
        <div className="rc-center"><Portrait person={contact!}/><h3>{contact!.name}</h3></div>
        <button className="rc-primary" onClick={() => c.dial(contact!)}><PhoneIcon/>{ru ? 'Позвонить' : 'Call'}</button>
      </>;
      case 'wrong': return <>
        <h3>{ru ? 'Ошиблись номером' : 'Wrong number'}</h3><p>{ru ? 'Вам нужен контакт ' : 'Find '}{peer.name}.</p>
        <button className="rc-primary" onClick={() => move('contacts')}>{ru ? 'К контактам' : 'Back to contacts'}</button>
      </>;
      case 'declined': return <>
        <h3>{ru ? 'Вызов отклонён' : 'Call declined'}</h3>
        <button className="rc-primary" onClick={restart}>{ru ? 'Повторить вызов' : 'Try again'}</button>
        <button onClick={swap}>{showOther}</button>
      </>;
      case 'peer': return <>{bubble(index)}<div className="rc-center" role="status"><h3>{ru ? 'Говорит ' : 'Speaking · '}{peer.name}</h3></div>{end}</>;
      case 'waiting':
      case 'reminder': return <>
        {stage === 'reminder' ? <p role="status" lang="en" className="rc-bubble">Hello? Are you there?</p> : previous && bubble(index - 1)}
        <div className="rc-center">
          <h3 role="status">{ru ? 'Ваша реплика' : 'Your turn'}</h3>
          {c.hint ? <div className="rc-hint"><p lang="en">{line.en}</p>{ru && <p>{line.ru}</p>}{sample} {compare}</div>
            : <p className="rc-note">{voice.ready
              ? ru ? 'Нажмите «Сказать», затем ответьте вслух.' : 'Press Speak, then reply aloud.'
              : ru ? 'Выберите распознавание или повторите по образцу.' : 'Set up recognition or repeat the example.'}</p>}
          {voice.ready && voice.mode === 'system' && <p className="rc-note">
            {ru ? 'Системный сервис может отправить голос на сервер.' : 'The system service may send your voice to a server.'}
          </p>}
          {respond}
          {!voice.ready && !c.hint && canRecord ? <div className="rc-rehearse-actions">
            {compare}<button className="rc-link" onClick={c.skip}>{ru ? 'Пропустить' : 'Skip'}</button>
          </div> : skip}
        </div>
        <div className="rc-keys">
          {previous && <button onClick={() => { if (stage === 'reminder') move('waiting'); c.replay(previous.audio!.src); }}>{ru ? 'Повторить' : 'Replay'}</button>}
          <button aria-expanded={c.hint} onClick={c.showHint}>{c.hint ? ru ? 'Скрыть' : 'Hide' : ru ? 'Подсказка' : 'Hint'}</button>
          {end}
        </div>
      </>;
      case 'input': return <>
        <h3 role="status">{c.phase === 'listening' ? ru ? 'Говорите…' : 'Listening…' : c.phase === 'starting' ? ru ? 'Подключаем микрофон…' : 'Opening microphone…' : ru ? 'Проверяем слова…' : 'Checking words…'}</h3>
        {c.preview && <p lang="en">{c.preview}</p>}
        {c.phase === 'listening' && <>
          <p className="rc-note">{ru ? 'Можно делать паузы. Когда закончите, нажмите «Готово».' : 'Take your time. Press Done when you finish.'}</p>
          <button className="rc-primary" onClick={c.stop}>{ru ? 'Готово' : 'Done'}</button>
        </>}
        <button onClick={resume}>{ru ? 'Отменить' : 'Cancel'}</button>
      </>;
      case 'fragment': return <>
        <h3 role="status">{ru ? 'Запись остановилась' : 'Recording stopped'}</h3>
        <p className="rc-bubble" lang="en">{c.fragment!.text}</p>
        <p className="rc-note">{ru ? 'Нажмите «Договорить» и скажите только оставшуюся часть.' : 'Press Finish reply and say just the rest.'}</p>
        <button className="rc-primary" onClick={finishReply}>{ru ? 'Договорить' : 'Finish reply'}</button>
        <button onClick={answer}>{ru ? 'Сказать заново' : 'Start reply over'}</button>
        <button className="rc-link" onClick={c.showMismatch}>{ru ? 'Проверить как есть' : 'Check as is'}</button>
        {skip}
      </>;
      case 'accepted': return <h3 role="status">{ru ? 'Ответ принят' : 'Reply accepted'}</h3>;
      case 'mismatch': return <>
        <h3 lang="en">Sorry, could you say that again?</h3>
        <div className="rc-bubble" role="status">
          <small>{ru ? 'Распознано' : 'Recognized'}</small><Words words={c.diff!.heard}/>
          <small>{ru ? 'Ожидалось' : 'Expected'}</small><Words words={c.diff!.expected}/>
        </div>
        <p className="rc-note">{ru ? 'Распознавание могло ошибиться. Попробуйте ещё раз.' : 'Recognition can make mistakes. Try again.'}</p>
        <div>{sample} {compare}</div>
        <button className="rc-primary" onClick={answer}>{ru ? 'Сказать ещё раз' : 'Speak again'}</button>{skip}
      </>;
      case 'error': return <>
        <h3>{ru ? 'Ответ не проверен' : 'Reply not checked'}</h3>
        <VoiceMessage error={c.error}/>
        {call.required && <p className="rc-note">{ru ? 'Можно повторить попытку сейчас или вернуться к звонку позже. Для зачёта нужно проверить все реплики.' : 'Retry now or return to the call later. All replies must be checked to pass.'}</p>}
        <button className="rc-primary" onClick={finishReply}>{ru ? 'Повторить попытку' : 'Try again'}</button>
        {c.fragment && <button onClick={resume}>{ru ? 'К началу реплики' : 'Back to saved words'}</button>}
        <button onClick={openOptions}>{ru ? 'Настроить микрофон' : 'Microphone settings'}</button>
        {sample}{compare}{skip}
      </>;
      case 'options': return <>
        <VoiceOptions voice={voice}/>
        <label className="rc-choice"><input type="checkbox" checked={c.timed} onChange={e => c.setTimed(e.target.checked)}/>{ru ? 'Переспрос через 8 секунд' : 'Prompt after 8 seconds'}</label>
        <button className="rc-primary" onClick={resume}>{back}</button>{skip}
      </>;
      case 'rehearse': return <Rehearsal sample={url(line.audio!.src)} text={line.en} back={resume}/>;
      case 'timeout': return <>
        <Portrait person={peer}/><h3>{ru ? 'Звонок прерван' : 'Call interrupted'}</h3>
        <p lang="en">{incoming ? 'Maybe you’re busy. I’ll call back later.' : 'I think we’ve lost the connection. Call me back.'}</p>
        <button className="rc-primary" onClick={resume}>{ru ? 'Продолжить разговор' : 'Resume call'}</button>
        <button onClick={restart}>{restartText}</button>
      </>;
      case 'switch':
      case 'paused': return <>
        <Portrait person={peer}/><h3>{stage === 'switch' ? ru ? 'Сменить роль?' : 'Swap roles?' : ru ? 'Звонок на паузе' : 'Call paused'}</h3>
        {stage === 'switch' && <p>{ru ? 'Новый звонок начнётся сначала.' : 'The new call starts from the beginning.'}</p>}
        <button className="rc-primary" onClick={resume}>{back}</button>
        {stage === 'switch' ? <button onClick={swap}>{showOther}</button> : <button onClick={() => move('summary')}>{ru ? 'Завершить звонок' : 'End call'}</button>}
      </>;
      case 'summary': return <>
        <h3>{call.required ? completed ? passed ? ru ? 'Звонок пройден' : 'Call passed' : ru ? 'Ответы приняты' : 'Replies accepted' : passed ? ru ? 'Повтор не завершён' : 'Repeat not completed' : ru ? 'Звонок не пройден' : 'Call not passed' : ru ? 'Звонок завершён' : 'Call ended'}</h3>
        <p>{ru ? 'Принято реплик' : 'Replies accepted'} · {accepted} / {count}</p>
        {call.required && !completed && <p className="rc-note">{passed
          ? ru ? 'Предыдущий зачёт сохранён.' : 'Your previous pass is saved.'
          : ru ? 'Для зачёта нужны все реплики. Можно повторить или вернуться позже.' : 'All replies are required to pass. You can retry or return later.'}</p>}
        {call.required && completed && !passed && <p role="status" className="rc-note">{saveStatus === 'error'
          ? ru ? 'Не удалось сохранить зачёт.' : 'Could not save your result.'
          : ru ? 'Сохраняем результат…' : 'Saving result…'}</p>}
        {c.answers.map(a => <button key={a.index} className="rc-bubble" onClick={() => c.replay(lines[a.index]!.audio!.src)}>
          <span lang="en">{lines[a.index]!.en}</span><br/>
          <small>{a.status === 'skip' ? ru ? 'Пропущено' : 'Skipped' : a.status === 'helped' ? ru ? 'С помощью' : 'With help' : ru ? 'Самостоятельно' : 'Unassisted'}
            {a.reaction !== undefined && (ru ? ' · до нажатия ' : ' · before tapping ') + (a.reaction/1000).toFixed(1) + (ru ? ' с' : ' s')}</small>
        </button>)}
        <p className="rc-note">{ru ? 'Сверяли слова. Нажмите на фразу, чтобы послушать образец.' : 'Checked words only. Tap a phrase to hear the example.'}</p>
        {call.required ? <>
          {completed && !passed ? saveStatus === 'error' && <button className="rc-primary" onClick={save}>{ru ? 'Сохранить результат' : 'Save result'}</button>
            : completed ? <button className="rc-primary" onClick={returnToSummary}>{ru ? 'К итогам дня' : 'Back to day summary'}</button>
            : <button className="rc-primary" onClick={restart}>{ru ? 'Повторить звонок' : 'Retry call'}</button>}
          {!completed && <button onClick={returnToSummary}>{ru ? 'Вернуться к итогам' : 'Back to day summary'}</button>}
          <button disabled={!passed && saveStatus === 'saving'} onClick={swap}>{showOther}</button>
          {completed && <button disabled={!passed && saveStatus === 'saving'} onClick={restart}>{restartText}</button>}
        </> : <>
          <button className="rc-primary" onClick={swap}>{showOther}</button>
          <button onClick={restart}>{restartText}</button>
        </>}
      </>;
    }
  }

  return <div className={c.live ? 'rc-layout rc-live' : 'rc-layout'}>
    <div className="rc-brief">
      {section.image && <PixelImage src={url(section.image.src)} alt="" className="rc-scene"/>}
      <p>{ru ? 'Вы — ' : 'You are '}{me.name}. {me.location && tr(me.location, lang) + '. '}
        {stage !== 'contacts' && (incoming ? ru ? 'Ответьте на звонок.' : 'Answer the call.' : ru ? 'Найдите в контактах ' + peer.name + ' и позвоните.' : 'Call ' + peer.name + ' from Contacts.')}</p>
      {roles}
      {!c.live && <details open={setup} onToggle={e => setSetup(e.currentTarget.open)}>
        <summary>{ru ? 'Настройки звонка' : 'Call settings'}</summary>
        <div>
          <label className="rc-choice">
            <input type="checkbox" aria-describedby={flexibleHintId} checked={c.flexible} onChange={e => c.setFlexible(e.target.checked)}/>
            {ru ? 'Принимать другие правильные формулировки' : 'Accept alternative correct answers'}
          </label>
          <p id={flexibleHintId} className="rc-choice-hint text-muted">
            {ru ? 'Можно использовать сокращённые и альтернативные фразы, предусмотренные уроком.' : 'You can use shorter replies and other phrasings included in the lesson.'}
          </p>
        </div>
        <label className="rc-choice"><input type="checkbox" checked={c.timed} onChange={e => c.setTimed(e.target.checked)}/>{ru ? 'Переспрос через 8 секунд' : 'Prompt after 8 seconds'}</label>
        <VoiceOptions voice={voice}/>
      </details>}
      {c.live && <p className="rc-mode">{c.flexible ? ru ? 'С вариантами' : 'Flexible' : ru ? 'По образцу' : 'Exact words'} · {!voice.ready ? ru ? 'Без проверки' : 'Unchecked' : voice.mode === 'system' ? ru ? 'Системный сервис' : 'System service' : ru ? 'На устройстве' : 'On device'}
        {stage === 'waiting' && <button className="rc-link" onClick={openOptions}>{ru ? 'Настройки' : 'Settings'}</button>}</p>}
    </div>
    <div className="rc-phone">
      <div className={'rc-glass' + (stage === 'contacts' || stage === 'contact' ? ' rc-light' : '')}>
        <div className="rc-status" aria-hidden="true"><span>{new Date().toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'})}</span><i/><span>▂▄▆ ▰</span></div>
        <div className="rc-display" ref={display} tabIndex={-1}>
          {active && <>
            <div className="rc-peer"><Portrait person={peer}/><strong>{peer.name}</strong><time>{clock}</time>
              <button aria-label={ru ? 'Пауза' : 'Pause'} onClick={() => c.pause()}>Ⅱ</button>
            </div>
            <div className="rc-track" aria-label={(ru ? 'Реплика ' : 'Line ') + (index+1) + ' / ' + lines.length}>
              {lines.map((b, i) => <i key={b.id} className={i < index ? 'past' : i === index ? 'now' : ''}/>)}
            </div>
          </>}
          {c.silent && <p role="status" className="rc-note">{ru ? 'Аудио недоступно. Можно продолжить по тексту.' : 'Audio unavailable. Continue with text.'}</p>}
          {content()}
        </div>
      </div>
    </div>
  </div>;
}
