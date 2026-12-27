import { useEffect, useRef, useState } from 'react';
import { subscribeDataScope } from '@/features/account/dataScope';
import type { ReadingSection, Speaker } from '@/content/schema';
import { usePackMediaUrl } from '@/content/media-base';
import type { DictationError, DictationMode, DictationPhase, SpeechQuality } from '@/features/vocab/dictation-types';
import { compareReply } from './compare';
import { useCallMedia } from './useCallMedia';

export type CallSpec = NonNullable<ReadingSection['roleCall']>;
type Stage = 'incoming' | 'contacts' | 'contact' | 'dial' | 'wrong' | 'declined' | 'peer' |
  'waiting' | 'reminder' | 'timeout' | 'paused' | 'switch' | 'options' | 'rehearse' |
  'input' | 'fragment' | 'error' | 'mismatch' | 'accepted' | 'summary';
type Reply = { index: number; status: 'matched' | 'helped' | 'skip'; reaction?: number };
export type Role = 'caller' | 'receiver';

export function useCall(section: ReadingSection, spec: CallSpec, close: () => void) {
  const src = usePackMediaUrl();
  const media = useCallMedia();
  const { cancel } = media;
  const [role, setRole] = useState<Role>('receiver');
  const [stage, setStage] = useState<Stage>('incoming');
  const [index, setIndex] = useState(0);
  const [contact, setContact] = useState<Speaker>();
  const [answers, setAnswers] = useState<Reply[]>([]);
  const [reachedEnd, setReachedEnd] = useState(false);
  const [hint, setHint] = useState(false);
  const [translate, setTranslate] = useState(false);
  const [helped, setHelped] = useState(false);
  const [timed, setTimed] = useState(true);
  const [flexible, setFlexible] = useState(false);
  const [diff, setDiff] = useState<ReturnType<typeof compareReply>>();
  const [phase, setPhase] = useState<DictationPhase>('starting');
  const [error, setError] = useState<DictationError['code']>('failed');
  const [preview, setPreview] = useState('');
  const [fragment, setFragment] = useState<{ text: string; reaction: number }>();
  const manualStop = useRef(false);
  const [playing, setPlaying] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const readyAt = useRef(0);
  const lines = section.blocks;
  const caller = lines[0]!.speaker!, receiver = lines[1]!.speaker!;
  const incoming = role === 'receiver';
  const peer = incoming ? caller : receiver;
  const me = incoming ? receiver : caller;
  const line = lines[index]!;
  const live = !['incoming','contacts','contact','dial','wrong','declined','summary'].includes(stage);
  const frozen = ['paused','switch','timeout','options','rehearse'].includes(stage);

  function move(next: Stage) {
    cancel();
    setPlaying(false);
    setStage(next);
  }
  useEffect(() => subscribeDataScope(close), [close]);
  useEffect(() => {
    const hide = () => {
      cancel();
      setPlaying(false);
      if ((live && !frozen) || stage === 'rehearse') setStage('paused');
      if (stage === 'dial') setStage('contact');
    };
    const visibility = () => { if (document.hidden) hide(); };
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', hide);
    return () => {
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', hide);
    };
  }, [cancel, live, frozen, stage]);

  useEffect(() => {
    if (!live || frozen) return;
    const timer = setInterval(() => setElapsed(previous => previous + 1), 1000);
    return () => clearInterval(timer);
  }, [live, frozen]);

  function start(selected: Role) {
    setRole(selected);
    setAnswers([]);
    setReachedEnd(false);
    setIndex(0);
    setContact(undefined);
    setElapsed(0);
    resetHelp();
    move(selected === 'receiver' ? 'incoming' : 'contacts');
  }
  function choose(selected: Role) {
    if (selected === role) return;
    if (live) move('switch');
    else start(selected);
  }
  function resetHelp() {
    setPreview('');
    setFragment(undefined);
    setDiff(undefined);
    setHint(false);
    setHelped(false);
    setTranslate(false);
  }
  function turn(i: number) {
    if (i >= lines.length) { setReachedEnd(true); move('summary'); return; }
    const current = lines[i]!;
    setIndex(i);
    if (current.speaker!.name === me.name) {
      readyAt.current = performance.now();
      move('waiting');
    } else {
      move('peer');
      media.play(src(current.audio!.src), () => { resetHelp(); turn(i + 1); }, 3200);
    }
  }
  function dial(person: Speaker) {
    move('dial');
    media.play(src(spec.dial.src), () => {
      if (person.name === receiver.name) turn(0);
      else move('wrong');
    }, 1000);
  }
  function answer(status: Reply['status'], reaction?: number) {
    setAnswers(previous => [...previous, { index, status, reaction }]);
    resetHelp();
    turn(index + 1);
  }
  function showMismatch() {
    setFragment(undefined);
    setHelped(true);
    move('mismatch');
  }
  function listen(mode: DictationMode, quality: SpeechQuality, previous?: typeof fragment) {
    const reaction = previous?.reaction ?? Math.round(performance.now()-readyAt.current);
    const join = (text: string) => previous ? (previous.text + ' ' + text).trim() : text;
    manualStop.current = false;
    setFragment(previous);
    move('input');
    setPhase('starting');
    setPreview(previous?.text ?? '');
    const alternatives = [
      ...(line.spokenReference ? [line.spokenReference] : []),
      ...(flexible ? line.spokenAlternatives ?? [] : []),
    ];
    const check = (text: string) => compareReply(join(text), line.en, alternatives);
    media.dictate(mode, quality, text => check(text).distance === 0, update => {
      if (update.phase) setPhase(update.phase);
      if (update.preview !== undefined) setPreview(join(update.preview));
    }, text => {
      const comparison = check(text);
      setDiff(comparison);
      if (comparison.cutShort && !manualStop.current) {
        setFragment({ text: join(text), reaction });
        move('fragment');
      } else if (comparison.distance !== 0) {
        showMismatch();
      } else {
        setFragment(undefined);
        move('accepted');
        media.delay(850, () => answer(helped ? 'helped' : 'matched', reaction));
      }
    }, code => { setError(code); move('error'); });
  }
  function replay(url: string) {
    setPlaying(true);
    media.play(src(url), () => setPlaying(false));
  }
  function pause(next: 'options' | 'paused' | 'rehearse' = 'paused') {
    if (next === 'rehearse') setHelped(true);
    move(next);
  }
  function showHint() {
    if (stage === 'reminder') move('waiting');
    setHint(!hint);
    setHelped(true);
  }
  const waiting = stage === 'waiting' && timed && !hint && !translate && !playing;
  const prompt = src((incoming ? spec.callerPrompt : spec.receiverPrompt).src);
  const bye = src(spec.callback.src);
  const ring = src(spec.ring.src);
  const { play, delay } = media;
  useEffect(() => {
    if (stage === 'incoming') {
      let repeats = 0;
      const ringAgain = () => play(ring, () => { if (++repeats < 3) delay(2400, ringAgain); });
      ringAgain();
      return;
    }
    if (!waiting) return;
    const timer = setTimeout(() => {
      setStage('reminder');
      play(prompt, () => delay(10000, () => {
        setStage('timeout');
        if (incoming) play(bye);
      }), 1200);
    }, 8000);
    // The reminder owns its playback and second deadline until move() cancels them.
    return () => clearTimeout(timer);
  }, [stage, waiting, ring, prompt, bye, incoming, cancel, delay, play]);

  return { stage, move, role, incoming, start, choose, index, line, lines, me, peer, receiver, contact,
    select: (person: Speaker) => { setContact(person); move('contact'); }, dial, turn, answers, reachedEnd,
    hint, showHint, translate, toggleTranslation: () => setTranslate(!translate), timed, setTimed,
    flexible, setFlexible, diff, phase, error, preview, fragment, showMismatch, listen,
    stop: () => { manualStop.current = true; media.stop(); }, replay, silent: media.silent,
    skip: () => answer('skip'), pause, elapsed, live };
}
