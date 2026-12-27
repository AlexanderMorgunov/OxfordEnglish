import { bounded, DictationError } from './dictation-types';
import type { DictationCapability, DictationMode, DictationSession, DictationUpdate, LocalDictation, SpeechQuality } from './dictation-types';

type SpeechResult = { isFinal: boolean; [rank: number]: { transcript: string } | undefined };
export interface WebRecognizer {
  lang: string; continuous: boolean; interimResults: boolean; maxAlternatives: number;
  processLocally?: boolean; quality?: string;
  onstart: (() => void) | null;
  onaudioend: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onresult: ((event: { results: ArrayLike<SpeechResult> }) => void) | null;
  start(): void; stop(): void; abort(): void;
}
interface RecognizerConstructor {
  new(): WebRecognizer;
  available?(options: { langs: string[]; processLocally: boolean; quality?: string }): Promise<string>;
  install?(options: { langs: string[]; quality?: string }): Promise<boolean>;
}
function constructor(): RecognizerConstructor | undefined {
  const host = window as unknown as { SpeechRecognition?: RecognizerConstructor; webkitSpeechRecognition?: RecognizerConstructor };
  return window.isSecureContext ? host.SpeechRecognition || host.webkitSpeechRecognition : undefined;
}
const options = (recognizer: WebRecognizer, quality: SpeechQuality) => ({ langs: ['en-US'], ...('quality' in recognizer ? { quality } : {}) });

export async function probeWebDictation(signal: AbortSignal, quality: SpeechQuality = 'dictation'): Promise<DictationCapability> {
  const C = constructor();
  const unavailable: DictationCapability = { local: 'unavailable', system: !!C, install: false, native: false };
  if (!C) return unavailable;
  const recognizer = new C();
  if (!('processLocally' in recognizer) || !C.available) return unavailable;
  try {
    const status = await bounded(C.available({ ...options(recognizer, quality), processLocally: true }), signal, 8000);
    const local: LocalDictation = status === 'available' ? 'ready' : ['downloadable', 'downloading'].includes(status) ? status as LocalDictation : 'unavailable';
    return { ...unavailable, local, install: typeof C.install === 'function' };
  } catch (error) { if (signal.aborted) throw error; return unavailable; }
}

let installing: Promise<boolean> | null = null;
export async function installWebDictation(signal: AbortSignal, quality: SpeechQuality = 'dictation'): Promise<void> {
  if (signal.aborted) throw new DictationError('canceled');
  const C = constructor();
  if (!C?.install) throw new DictationError('unsupported');
  const recognizer = new C();
  if (!('processLocally' in recognizer)) throw new DictationError('unsupported');
  if (installing) throw new DictationError('busy');
  const work = C.install(options(recognizer, quality));
  installing = work;
  // Closing the panel cannot cancel a browser-owned language-model download.
  void work.finally(() => { if (installing === work) installing = null; }).catch(() => {});
  if (!await bounded(work, signal, 60_000)) throw new DictationError('language');
}

// Keep the provider's first result for feedback unless a complete alternative matches.
function selectFinal(segments: string[][], matches?: (text: string) => boolean) {
  const first = segments.map(segment => segment[0]!);
  const primary = first.join(' ');
  if (!matches || !primary) return { text: primary, matched: false };
  if (matches(primary)) return { text: primary, matched: true };
  for (const [i, segment] of segments.entries()) {
    for (const alternative of segment.slice(1)) {
      const words = first.slice();
      words[i] = alternative;
      const candidate = words.join(' ');
      if (matches(candidate)) return { text: candidate, matched: true };
    }
  }
  return { text: primary, matched: false };
}

export function startWebDictation(mode: DictationMode, update: (value: DictationUpdate) => void, release: () => void,
  quality: SpeechQuality = 'dictation', matches?: (text: string) => boolean): DictationSession {
  const C = constructor();
  if (!C) throw new DictationError('unsupported');
  const recognition = new C();
  if (mode === 'local' && !('processLocally' in recognition)) throw new DictationError('unsupported');
  recognition.lang = 'en-US'; recognition.continuous = !!matches; recognition.interimResults = true;
  recognition.maxAlternatives = matches ? 3 : 1;
  if ('processLocally' in recognition) recognition.processLocally = mode === 'local';
  if ('quality' in recognition) recognition.quality = quality;
  let resolve!: (text: string) => void, reject!: (error: DictationError) => void;
  const result = new Promise<string>((done, fail) => { resolve = done; reject = fail; });
  let settled = false, listening = false, finishing = false;
  let final: string[][] = [];
  let timer: ReturnType<typeof setTimeout>;
  const clear = () => { clearTimeout(timer); };
  const fail = (code: DictationError['code']) => {
    if (settled) return;
    settled = true; clear(); reject(new DictationError(code));
    try { recognition.abort(); } catch { /* End owns the microphone lease after a successful start. */ }
  };
  const cancel = () => fail('canceled');
  const finalize = () => {
    if (settled || finishing) return;
    finishing = true; clear(); update({ phase: 'finishing' });
    timer = setTimeout(() => fail('timeout'), 5000);
  };
  const stop = () => {
    if (settled || finishing) return;
    if (!listening) { cancel(); return; }
    finalize();
    try { recognition.stop(); } catch { fail('failed'); }
  };
  recognition.onstart = () => {
    if (settled) return;
    listening = true; clear(); update({ phase: 'listening' }); timer = setTimeout(stop, 30_000);
  };
  recognition.onaudioend = finalize;
  recognition.onresult = event => {
    if (settled) return;
    const finals: string[][] = [], preview: string[] = [];
    for (let index = 0; index < event.results.length; index++) {
      const entry = event.results[index]; const text = entry?.[0]?.transcript.trim();
      if (!text) continue;
      preview.push(text);
      if (entry?.isFinal) {
        const candidates = [text];
        for (let rank = 1; rank < recognition.maxAlternatives; rank++) {
          const alternative = entry[rank]?.transcript.trim();
          if (alternative && !candidates.includes(alternative)) candidates.push(alternative);
        }
        finals.push(candidates);
      }
    }
    // Continuous recognition repeats earlier final segments in each result list.
    final = finals;
    update({ preview: preview.join(' ') });
    if (matches && listening && !finishing && finals.length === event.results.length && selectFinal(finals, matches).matched) stop();
  };
  recognition.onerror = ({ error }) => {
    if (error === 'no-speech' && matches && final.length) { finalize(); return; }
    fail(error === 'not-allowed' || error === 'service-not-allowed' ? 'permission'
      : error === 'language-not-supported' ? 'language' : error === 'no-speech' ? 'empty' : error === 'network' ? 'network' : 'failed');
  };
  recognition.onend = () => {
    clear();
    recognition.onstart = null; recognition.onresult = null; recognition.onerror = null; recognition.onaudioend = null; recognition.onend = null;
    release();
    if (settled) return;
    settled = true;
    if (final.length) resolve(selectFinal(final, matches).text); else reject(new DictationError('empty'));
  };
  timer = setTimeout(() => fail('timeout'), 40_000);
  try { recognition.start(); }
  catch {
    clear(); settled = true; release(); reject(new DictationError('failed'));
    recognition.onstart = null; recognition.onresult = null; recognition.onerror = null; recognition.onaudioend = null; recognition.onend = null;
  }
  return { result, stop, cancel };
}
