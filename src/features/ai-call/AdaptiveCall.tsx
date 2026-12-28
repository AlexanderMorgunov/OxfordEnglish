import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useAccount } from '@/features/account/store';
import { useEntitlement } from '@/features/account/entitlement';
import { getDataScopeRevision, subscribeDataScope } from '@/features/account/dataScope';
import { useVocabStore } from '@/features/vocab/vocabStore';
import { usePackMediaUrl } from '@/content/media-base';
import { PixelImage, PopoverGroup } from '@/shared/ui';
import { AppIcon } from '@/shared/ui/AppIcon';
import { resumeExclusive, WORD_SPLIT_RE, WORD_TEST_RE } from '@/shared/lib/audio';
import { WordToken } from '@/features/reader/reading-text';
import { AiUpsellLink } from '@/features/ai/AiUpsellLink';
import { useUiLang } from '@/features/i18n/uiLang';
import { Link } from 'react-router-dom';
import { adaptiveCallsEnabled, callAudioUrl, calls, CallError, localCallPilot } from './api';
import type { CallReview, CallSnapshot, CallSource, CallTurn } from './api';
import { callAccess } from './access';
import type { CallAccess } from './access';
import type { AdaptiveCallSpec } from '@/content/schema';
import { useCallDraft } from './useCallDraft';
import './adaptive-call.css';

const BEN_SPEC: AdaptiveCallSpec = {
  id: 'ben-interview', peer: 'Ben', peerRu: 'Бен', peerRuDative: 'Бену',
  portrait: { src: 'media/images/ben-1ace1e49.png', license: { type: 'original' } },
  brief: { en: 'Call Ben, ask how his interview went and agree when to call again. You are busy until 18:00.',
    ru: 'Позвоните другу, узнайте, как прошло его собеседование, и договоритесь о следующем звонке. Вы заняты до 18:00.' },
  goals: ['Узнать, как прошло собеседование', 'Договориться о времени после 18:00', 'Уточнить, кто перезвонит'],
  extraGoals: [
    { id: 'result-timing', title: 'Узнать, когда Бен получит ответ по собеседованию' },
    { id: 'good-luck', title: 'Пожелать Бену удачи на предстоящей встрече' },
  ],
};
type Translation = { state: 'loading' | 'error' | 'ready'; text?: string };
type Translate = (turnId: string, speaker: 'ben' | 'learner') => void;
type Phase = 'idle' | 'starting' | 'ready' | 'sending' | 'playing' | 'ending' | 'result';

function errorText(error: unknown): string {
  if (error instanceof CallError) {
    if (error.code === 'no_plan' || error.code === 'unauthorized') return 'Для звонка нужна активная подписка или пробный период.';
    if (error.code === 'quota_exhausted') return 'Недостаточно бюджета ИИ для следующей реплики. Завершите звонок, чтобы получить разбор.';
    if (error.code === 'ai_provider_budget') return 'ИИ-собеседник временно недоступен. Попробуйте позже.';
    if (error.code === 'call_not_found') return 'Сессия разговора истекла. Начните новый звонок.';
    if (error.code === 'rate_limited') return 'Слишком много открытых звонков. Попробуйте чуть позже.';
    if (error.code === 'call_busy') return 'Собеседник ещё готовит ответ. Попробуйте чуть позже.';
    if (error.code === 'call_voice_quota') return 'Озвучивание сейчас недоступно. Можно продолжить без озвучки.';
    if (error.code === 'call_voice_budget') return 'Бюджета хватит на текстовый разговор.';
  }
  return 'Не удалось получить ответ. Попробуйте ещё раз.';
}

function TranslationPanel({ turnId, speaker, translations, translate, caption }: {
  turnId: string; speaker: 'ben' | 'learner'; translations: Record<string, Translation>; translate: Translate;
  caption?: { open: boolean; setOpen: (value: boolean) => void };
}) {
  const [expanded, setExpanded] = useState(false);
  const open = caption?.open ?? expanded;
  const entry = translations[`${turnId}:${speaker}`];
  const panelId = `ac-translation-${speaker}-${turnId}-${caption ? 'caption' : 'transcript'}`;
  function toggle() {
    if (!open && (!entry || entry.state === 'error')) translate(turnId, speaker);
    if (caption) caption.setOpen(!open); else setExpanded(!open);
  }
  return <div className="ac-translation">
    <button type="button" className="ac-link" aria-expanded={open} aria-controls={panelId} onClick={toggle}>{open ? 'Скрыть перевод' : 'Перевод'}</button>
    <div id={panelId} hidden={!open} className="ac-translation-panel" aria-live="polite">
      {entry?.state === 'ready' ? <p lang="ru">{entry.text}</p> : entry?.state === 'error' ? <><p>Не удалось перевести реплику.</p><button type="button" className="ac-link" onClick={() => translate(turnId, speaker)}>Повторить перевод</button></> : <p>Переводим…</p>}
    </div>
  </div>;
}

function PeerWords({ text }: { text: string }) {
  return <p className="ac-ben-words" lang="en">{text.split(WORD_SPLIT_RE).map((token, index) =>
    WORD_TEST_RE.test(token) ? <WordToken key={index} word={token} lookupWord={token.replace(/^['’]+|['’]+$/g, '')} sentence={text} enableContextFetch presentation="call" /> : token
  )}</p>;
}

function Transcript({ transcript, translations, translate, play, playing, peer }: { transcript: CallTurn[]; translations: Record<string, Translation>; translate: Translate; play: (url: string) => void; playing: boolean; peer: string }) {
  const load = useVocabStore(s => s.load);
  useEffect(() => { void load(); }, [load]);
  return <details className="ac-transcript" id="ac-transcript">
    <summary>Расшифровка разговора</summary>
    <p className="ac-muted">Нажмите на любое английское слово в реплике собеседника, чтобы узнать его значение и сохранить в словарь.</p>
    <PopoverGroup>{transcript.map(turn => <div key={turn.turnId} className="ac-turn">
      <div id={`ac-learner-${turn.turnId}`} tabIndex={-1} className="ac-line ac-learner"><small>Вы · {turn.source === 'voice' ? 'голос' : 'текст'}</small><p lang="en">{turn.learner}</p>
        <TranslationPanel turnId={turn.turnId} speaker="learner" translations={translations} translate={translate} />
      </div>
      <div className="ac-line"><small>{peer}</small><PeerWords text={turn.reply} />
        {turn.audioUrl && <button type="button" className="ac-link" disabled={playing} onClick={() => play(turn.audioUrl!)}>▶ Слушать</button>}
        <TranslationPanel turnId={turn.turnId} speaker="ben" translations={translations} translate={translate} />
      </div>
    </div>)}</PopoverGroup>
  </details>;
}

function EvidenceLink({ turnId }: { turnId: string }) {
  return <button type="button" className="ac-link" onClick={() => {
    const transcript = document.getElementById('ac-transcript') as HTMLDetailsElement | null;
    if (transcript) transcript.open = true;
    requestAnimationFrame(() => { const line = document.getElementById(`ac-learner-${turnId}`); line?.focus({ preventScroll: true }); line?.scrollIntoView({ block: 'center' }); });
  }}>К реплике</button>;
}

function Review({ review }: { review: CallReview }) {
  const errors = review.corrections.filter(item => item.kind === 'error');
  const suggestions = review.corrections.filter(item => item.kind === 'suggestion');
  return <div className="ac-review">
    <p>{review.summaryRu}</p>
    <section className="ac-review-errors" aria-labelledby="ac-errors-heading">
      <div className="ac-review-heading">
        <h5 id="ac-errors-heading">Ошибки и исправления</h5>
        {errors.length > 0 && <span className="ac-error-count">{errors.length} {errors.length === 1 ? 'ошибка' : errors.length < 5 ? 'ошибки' : 'ошибок'}</span>}
      </div>
      {!errors.length && <p className="ac-review-no-errors">✓ Существенных ошибок не найдено.</p>}
      {errors.map((item, i) => <div className="ac-line ac-correction" key={i}>
        <div className="ac-correction-example ac-correction-original"><small><span aria-hidden="true">×</span> Ваша реплика</small><p lang="en">{item.original}</p></div>
        <div className="ac-correction-example ac-correction-improved"><small><span aria-hidden="true">✓</span> Как исправить</small><strong lang="en">{item.improved}</strong></div>
        <div className="ac-correction-reason"><small>Почему</small><p>{item.explanationRu}</p></div>
        <EvidenceLink turnId={item.turnId} />
      </div>)}
    </section>
    {suggestions.length > 0 && <><h5>Как звучать естественнее</h5>{suggestions.map((item, i) => <div className="ac-line" key={i}><p lang="en">{item.original}</p><strong lang="en">{item.improved}</strong><p>{item.explanationRu}</p><EvidenceLink turnId={item.turnId} /></div>)}</>}
    {review.strengths.length > 0 && <><h5>Что получилось</h5>{review.strengths.map((item, i) => <div className="ac-line" key={i}><strong lang="en">{item.quote}</strong><p>{item.explanationRu}</p><EvidenceLink turnId={item.turnId} /></div>)}</>}
    <div className="ac-line ac-learner"><h5>Что потренировать</h5><p>{review.nextStepRu}</p></div>
    <p className="ac-muted">Разбор основан на тексте речи.</p>
  </div>;
}

export function AdaptiveCall({ spec = BEN_SPEC }: { spec?: AdaptiveCallSpec }) {
  const revision = useSyncExternalStore(subscribeDataScope, getDataScopeRevision);
  const entitlement = useEntitlement(s => s.entitlement);
  const status = useAccount(s => s.status);
  useEffect(() => {
    if (location.hash === '#adaptive-call') document.getElementById('adaptive-call')?.scrollIntoView({ block: 'start' });
  }, []);
  if (!adaptiveCallsEnabled) return null;
  const access = localCallPilot ? 'available' : callAccess(status, entitlement, Date.now());
  return <CallSession key={`${revision}:${spec.id}`} access={access} spec={spec} />;
}

function CallAccessOffer({ access }: { access: Exclude<CallAccess, 'available'> }) {
  const ru = useUiLang(s => s.lang) === 'ru';
  const loading = useEntitlement(s => s.loading);
  const load = useEntitlement(s => s.load);
  return <div className="ac-access-offer" data-access={access}>
    {access === 'plans' ? <>
      <div className="ac-access-brand"><AppIcon name="pro" />DayEnglish Pro</div>
      <h4>{ru ? 'Разговорная практика в Pro' : 'Speaking practice with Pro'}</h4>
      <p id="ac-access-note">{ru ? 'Живой разговор по телефону, перевод реплик и разбор ошибок. Доступно с Pro или пробным периодом.' : 'Practise a live phone conversation, translate replies and review your mistakes. Available with Pro or a free trial.'}</p>
      <Link className="ac-access-cta" to="/pro#pro-purchase">{ru ? 'Выбрать период Pro' : 'Choose a Pro period'} <span aria-hidden="true">→</span></Link>
    </> : access === 'quota' ? <>
      <h4>{ru ? 'Лимит AI на этот период исчерпан' : 'AI budget for this period is spent'}</h4>
      <p id="ac-access-note"><AiUpsellLink task={{ source: 'lesson' }} /></p>
      <Link className="ac-link" to="/settings/account">{ru ? 'Посмотреть бюджет' : 'View budget'}</Link>
      <button className="ac-secondary" type="button" disabled={loading} onClick={() => void load()}>{ru ? 'Обновить бюджет' : 'Refresh budget'}</button>
    </> : <>
      <h4>{access === 'unknown' ? ru ? 'Проверка доступа к звонку' : 'Checking call access' : ru ? 'Недостаточно бюджета ИИ для звонка' : 'Not enough AI budget for a call'}</h4>
      <p id="ac-access-note" role="status">{access === 'unknown'
        ? loading ? ru ? 'Проверяем подписку…' : 'Checking your subscription…' : ru ? 'Не удалось проверить подписку. Обновите данные аккаунта.' : 'Could not check your subscription. Refresh your account details.'
        : ru ? 'Посмотрите остаток бюджета в настройках аккаунта.' : 'Check your remaining AI budget in account settings.'}</p>
      <button className="ac-secondary" type="button" disabled={loading} onClick={() => void load()}>{ru ? 'Проверить подписку' : 'Check subscription'}</button>
    </>}
  </div>;
}

type PendingCallStart = { id: string; identity: string; expiresAt: number; textOnly: boolean; extras: string[] };

function readPendingStart(key: string, spec: AdaptiveCallSpec): PendingCallStart | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(key) ?? 'null') as PendingCallStart | null;
    if (!value || !/^[0-9a-f-]{36}$/i.test(value.id) || !Number.isFinite(value.expiresAt) || value.expiresAt <= Date.now() ||
        typeof value.textOnly !== 'boolean' || !Array.isArray(value.extras) || value.extras.length > 2 ||
        value.extras.some(id => !spec.extraGoals.some(goal => goal.id === id))) return null;
    if (value.identity !== JSON.stringify([spec.id, [...value.extras].sort(), value.textOnly])) return null;
    return value;
  } catch { return null; }
}

function CallSession({ access, spec }: { access: CallAccess; spec: AdaptiveCallSpec }) {
  const available = access === 'available';
  const mediaUrl = usePackMediaUrl();
  const startStorageKey = 'dayenglish-call-start:' + (useAccount.getState().accountId ?? 'pilot') + ':' + spec.id;
  const [initialStart] = useState(() => readPendingStart(startStorageKey, spec));
  const [extras, setExtras] = useState<string[]>(initialStart?.extras ?? []);
  const [phase, setPhase] = useState<Phase>('idle');
  const [call, setCall] = useState<CallSnapshot | null>(null);
  const [error, setError] = useState('');
  const [offerText, setOfferText] = useState(initialStart?.textOnly ?? false);
  const [budgetBlocked, setBudgetBlocked] = useState(false);
  const [captions, setCaptions] = useState(false);
  const [captionOpen, setCaptionOpen] = useState(false);
  const [hint, setHint] = useState(false);
  const [rate, setRate] = useState(1);
  const [translations, setTranslations] = useState<Record<string, Translation>>({});
  const [review, setReview] = useState<CallReview | null>(null);
  const [reviewState, setReviewState] = useState<'idle' | 'loading' | 'error' | 'unavailable' | 'ready'>('idle');
  const draft = useCallDraft();
  const draftRef = useRef<HTMLTextAreaElement>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const sessionId = useRef<string | null>(null);
  const retry = useRef<{ id: string; text: string; source: CallSource } | null>(null);
  const startRetry = useRef<PendingCallStart | null>(initialStart);
  const sessionRequest = useRef(false);
  const translationRequests = useRef(new Set<string>());
  const latest = call?.transcript.at(-1);

  const stopAudio = useCallback(() => {
    if (audio.current) { audio.current.onended = null; audio.current.onerror = null; audio.current.pause(); audio.current = null; }
    setPlaying(false);
  }, []);

  useEffect(() => {
    const hidden = () => { if (document.hidden) stopAudio(); };
    document.addEventListener('visibilitychange', hidden);
    return () => {
      document.removeEventListener('visibilitychange', hidden); stopAudio(); controller.current?.abort();
      if (sessionId.current) void calls.end(sessionId.current).catch(() => {});
    };
  }, [stopAudio]);

  function play(url: string, done?: () => void) {
    stopAudio(); draft.cancel();
    const element = new Audio(callAudioUrl(url));
    audio.current = element;
    setPlaying(true);
    const finish = () => { if (audio.current === element) { audio.current = null; setPlaying(false); done?.(); } };
    element.onended = finish;
    element.onerror = () => { setError('Не удалось воспроизвести голос собеседника. Можно прочитать субтитры.'); setCaptions(true); finish(); };
    resumeExclusive(element, rate);
  }

  async function start(textOnly = false) {
    if (sessionRequest.current || !available) return;
    sessionRequest.current = true; controller.current?.abort();
    const op = new AbortController(); controller.current = op;
    stopAudio(); draft.clear(); setCall(null); setPhase('starting'); setError(''); setOfferText(false); setBudgetBlocked(false); setCaptions(false); setCaptionOpen(false); setHint(false);
    setTranslations({}); translationRequests.current.clear(); setReview(null); setReviewState('idle'); retry.current = null;
    try {
      const identity = JSON.stringify([spec.id, [...extras].sort(), textOnly]);
      let pending = startRetry.current;
      if (!pending || pending.identity !== identity || pending.expiresAt <= Date.now() || typeof pending.id !== 'string') {
        pending = { id: crypto.randomUUID(), identity, expiresAt: Date.now() + 45 * 60_000, textOnly, extras: [...extras] };
      }
      startRetry.current = pending;
      try { sessionStorage.setItem(startStorageKey, JSON.stringify(pending)); } catch { /* Memory retry remains available. */ }
      const next = await calls.start(spec.id, extras, op.signal, textOnly, pending.id);
      if (op.signal.aborted) return;
      if ((next.scenarioId ?? 'ben-interview') !== spec.id) throw new CallError('ai_unavailable');
      startRetry.current = null;
      try { sessionStorage.removeItem(startStorageKey); } catch { /* No persisted retry to remove. */ }
      sessionId.current = next.ended ? null : next.sessionId; setCall(next); setPhase(next.ended ? 'result' : 'ready');
      draftRef.current?.focus({ preventScroll: true });
    } catch (reason) { if (!op.signal.aborted) { setError(reason instanceof CallError && reason.code === 'quota_exhausted' ? 'Недостаточно бюджета ИИ для звонка. Проверьте остаток в настройках аккаунта.' : errorText(reason)); setOfferText(textOnly || reason instanceof CallError && ['call_voice_quota', 'call_voice_budget'].includes(reason.code)); setPhase('idle'); } }
    finally { if (!op.signal.aborted) sessionRequest.current = false; }
  }

  async function submit() {
    if (!call || phase !== 'ready' || draft.recording || !draft.text.trim() || sessionRequest.current) return;
    const op = controller.current;
    if (!op) return;
    sessionRequest.current = true; setError(''); setPhase('sending'); stopAudio();
    const text = draft.text.trim();
    const pending = retry.current?.text === text && retry.current.source === draft.source ? retry.current : { id: crypto.randomUUID(), text, source: draft.source };
    retry.current = pending;
    try {
      const next = await calls.turn(call.sessionId, pending.id, text, pending.source, op.signal);
      if (op.signal.aborted) return;
      retry.current = null; draft.clear(); setCall(next); setCaptions(false); setCaptionOpen(false); setHint(false);
      if (next.ended) sessionId.current = null;
      const reply = next.transcript.at(-1);
      if (reply?.audioUrl && !document.hidden) {
        setPhase('playing'); play(reply.audioUrl, () => setPhase(next.ended ? 'result' : 'ready'));
      } else {
        setCaptions(true); setPhase(next.ended ? 'result' : 'ready');
        if (reply?.voiceStatus === 'budget') setError('Бюджета хватило на текстовый ответ. Продолжайте без озвучки.');
        else if (!reply?.audioUrl && reply?.voiceStatus !== 'text') setError('Озвучивание сейчас недоступно. Можно продолжить разговор в текстовом режиме.');
      }
    } catch (reason) { if (!op.signal.aborted) { setError(errorText(reason)); setBudgetBlocked(reason instanceof CallError && ['quota_exhausted', 'no_plan'].includes(reason.code)); setPhase('ready'); } }
    finally { if (!op.signal.aborted) sessionRequest.current = false; }
  }

  async function finish() {
    if (!call || sessionRequest.current || !controller.current) return;
    const op = controller.current;
    sessionRequest.current = true; stopAudio(); draft.cancel(); setPhase('ending'); setError('');
    try { const next = await calls.end(call.sessionId, op.signal); if (!op.signal.aborted) { sessionId.current = null; setCall(next); setPhase('result'); } }
    catch (reason) { if (!op.signal.aborted) { setError(errorText(reason)); setPhase('ready'); } }
    finally { if (!op.signal.aborted) sessionRequest.current = false; }
  }

  function translate(turnId: string, speaker: 'ben' | 'learner') {
    if (!call || !controller.current) return;
    const key = `${turnId}:${speaker}`;
    if (translationRequests.current.has(key) || translations[key]?.state === 'ready') return;
    const op = controller.current;
    translationRequests.current.add(key); setTranslations(prev => ({ ...prev, [key]: { state: 'loading' } }));
    void calls.translate(call.sessionId, turnId, speaker, op.signal).then(result => {
      if (!op.signal.aborted) setTranslations(prev => ({ ...prev, [key]: { state: 'ready', text: result.translation } }));
    }, () => { if (!op.signal.aborted) setTranslations(prev => ({ ...prev, [key]: { state: 'error' } })); })
      .finally(() => { if (!op.signal.aborted) translationRequests.current.delete(key); });
  }

  const requestReview = useCallback(async () => {
    if (!call?.transcript.length || !controller.current) return;
    const op = controller.current;
    setReviewState('loading');
    try { const result = await calls.review(call.sessionId, op.signal); if (!op.signal.aborted) { setReview(result.review); setReviewState('ready'); } }
    catch (reason) { if (!op.signal.aborted) setReviewState(reason instanceof CallError && reason.code === 'call_review_unavailable' ? 'unavailable' : 'error'); }
  }, [call]);
  useEffect(() => { if (phase === 'result' && reviewState === 'idle') void requestReview(); }, [phase, reviewState, requestReview]);
  useEffect(() => { if (phase === 'playing' && !playing) setPhase(call?.ended ? 'result' : 'ready'); }, [phase, playing, call?.ended]);

  const live = call && phase !== 'result';
  const ready = phase === 'ready' && !budgetBlocked;
  const shownGoals = call?.goalsText ?? spec.goals;
  const completed = call?.goals.filter(Boolean).length ?? 0;
  const locked = call === null && !available;
  return <div className="ac-shell" id="adaptive-call">
    <div className="ac-brief">
      <h3>Свободный звонок с ИИ</h3>
      {!call && access !== 'available' && <CallAccessOffer access={access} />}
      <p>{spec.brief.ru ?? spec.brief.en}</p>
      <ul className="ac-goals">{shownGoals.map((goal, i) => <li key={goal}><span aria-hidden="true">{call?.goals[i] ? '✓' : '○'}</span>{goal}</li>)}</ul>
      {!call && spec.extraGoals.length > 0 && <fieldset className="ac-extras" disabled={locked || phase === 'starting'}><legend>Дополнительные задачи</legend>{spec.extraGoals.map(({ id, title }) => <label key={id}><input type="checkbox" checked={extras.includes(id)} onChange={e => setExtras(old => e.target.checked ? [...old, id] : old.filter(value => value !== id))} />{title}</label>)}</fieldset>}
    </div>
    <div className="ac-phone" data-locked={locked || undefined}>
      <div className="ac-status" role="status">{locked ? 'Звонок недоступен' : phase === 'result' ? 'Звонок завершён' : phase === 'starting' ? 'Подключаемся…' : phase === 'sending' ? `${spec.peerRu} отвечает…` : live ? 'На связи' : 'Готов к звонку'}</div>
      <div className="ac-person"><PixelImage src={mediaUrl(spec.portrait.src)} alt="" className="ac-avatar" /><h4>{spec.peer}</h4><p>{spec.peerRole?.ru ?? spec.peerRole?.en ?? 'Ваш друг'} · English</p>{live && <small>Цели: {completed} из {shownGoals.length}</small>}</div>
      {!call && <button className="ac-primary" type="button" disabled={!available || phase === 'starting'} aria-describedby={locked ? 'ac-access-note' : undefined} onClick={() => void start(offerText)}>{offerText ? 'Начать без озвучки' : 'Позвонить ' + spec.peerRuDative}</button>}
      {live && <>
        {call.textOnly && <p role="status" className="ac-muted">Текстовый режим</p>}
        <div className="ac-reply"><small>{spec.peerRu} на линии</small>
          {latest ? <><p lang={captions || !latest.audioUrl ? 'en' : 'ru'}>{captions || !latest.audioUrl ? latest.reply : 'Прослушайте ответ собеседника'}</p><div className="ac-controls">{latest.audioUrl && <button type="button" className="ac-link" onClick={() => { setCaptions(!captions); if (captions) setCaptionOpen(false); }}>{captions ? 'Скрыть субтитры' : 'Субтитры'}</button>}{latest.audioUrl && <button type="button" className="ac-link" disabled={playing || draft.recording || phase === 'sending'} onClick={() => play(latest.audioUrl!)}>▶ Повторить</button>}{latest.audioUrl && <button type="button" className="ac-link" onClick={() => { const next = rate === 1 ? 0.75 : 1; setRate(next); if (audio.current) audio.current.playbackRate = next; }}>{rate}×</button>}</div>
            <TranslationPanel key={latest.turnId} turnId={latest.turnId} speaker="ben" translations={translations} translate={translate} caption={{ open: captionOpen, setOpen: open => { setCaptionOpen(open); if (open) setCaptions(true); } }} />
          </> : <p>Скажите первую реплику на английском.</p>}
        </div>
        <label htmlFor="ac-draft">Ваша реплика</label>
        <div className="ac-draft"><textarea id="ac-draft" ref={draftRef} rows={2} maxLength={320} disabled={!ready || draft.recording || playing} value={draft.text} placeholder="Скажите или напишите по-английски…" onChange={e => draft.edit(e.target.value)} />
          <button className="ac-clear" type="button" aria-label="Очистить реплику" title="Сказать заново" disabled={!ready || !draft.text || playing} onClick={() => { draft.clear(); retry.current = null; requestAnimationFrame(() => draftRef.current?.focus()); }}>×</button></div>
        <p role="status" className="ac-muted">{budgetBlocked ? 'Черновик реплики сохранён. Можно завершить звонок.' : draft.notice || (draft.text ? 'Проверьте реплику, продолжите запись или отправьте её.' : 'Нажмите «Говорить» или введите текст.')}</p>
        <div className="ac-controls ac-actions"><button type="button" className="ac-secondary" disabled={!ready || playing} onClick={draft.recording ? draft.stop : draft.start}>{draft.recording ? 'Закончить реплику' : '🎙 Говорить'}</button><button type="button" className="ac-primary" disabled={!ready || draft.recording || playing || !draft.text.trim()} onClick={() => void submit()}>Отправить</button></div>
        <div className="ac-controls ac-actions"><button className="ac-link" type="button" aria-expanded={hint} aria-controls={hint ? "ac-hint" : undefined} onClick={() => setHint(value => !value)}>{hint ? 'Скрыть подсказку' : 'Нужна подсказка'}</button><button type="button" className={budgetBlocked ? 'ac-primary' : 'ac-end'} disabled={phase === 'sending' || phase === 'ending'} onClick={() => void finish()}>{budgetBlocked ? 'Завершить и посмотреть разбор' : 'Завершить звонок'}</button></div>
        {hint && <div id="ac-hint" className="ac-hint">
          {call.nextHint ? <><small>{call.nextHint.goal}</small><p>Можно сказать так:</p><p lang="en" className="ac-hint-example">{call.nextHint.example}</p><small>Произнесите эту фразу или скажите по-своему.</small></> : <p>{call.goalHints[call.goals.findIndex(goal => !goal)] ?? 'Попрощайтесь с собеседником.'}</p>}
        </div>}
      </>}
      {call && phase === 'result' && <>
        <h4>{call.goals.every(Boolean) ? 'Вы договорились!' : 'Итог разговора'}</h4>
        {call.outcome ? <p className="ac-agreement">{call.outcome}</p> : call.agreement && <p className="ac-agreement">{call.agreement.time} · {call.agreement.caller === 'learner' ? `Вы позвоните ${spec.peerRuDative}` : call.agreement.caller === 'ben' ? `${spec.peerRu} позвонит вам` : 'Уточните, кто позвонит'}</p>}
        <p>Основные цели: {call.goals.slice(0, call.mainGoalCount).filter(Boolean).length} из {call.mainGoalCount}.</p>
        {call.extraGoals.length > 0 && <p>Дополнительные задачи: {call.goals.slice(call.mainGoalCount).filter(Boolean).length} из {call.extraGoals.length}.</p>}
        {call.transcript.length > 0 && <><h4>Разбор диалога</h4><div aria-live="polite">{reviewState === 'loading' || reviewState === 'idle' ? <p>Анализируем разговор…</p> : reviewState === 'error' ? <><p>Не удалось получить разбор.</p><button className="ac-link" onClick={() => void requestReview()}>Повторить разбор</button></> : reviewState === 'unavailable' ? <p>Не удалось получить разбор после нескольких попыток. Расшифровка разговора доступна ниже.</p> : review && <Review review={review} />}</div>
          <Transcript transcript={call.transcript} translations={translations} translate={translate} play={play} playing={playing} peer={spec.peer} /></>}
        <button className="ac-primary" type="button" onClick={() => { stopAudio(); controller.current?.abort(); sessionId.current = null; setCall(null); setPhase('idle'); setError(''); }}>Позвонить снова</button>
      </>}
      {error && <p className="ac-error" role="alert">{error}</p>}
    </div>
  </div>;
}
