import { prepareAudioInput } from '@/shared/lib/audio';
import { claimAudioInput } from '@/shared/lib/audio-input';

export interface Take {
  blob: Blob;
  seconds: number;
  gaps?: number;
}

// Count only internal quiet stretches. Leading and trailing silence are ignored.
export function quietGaps(samples: number[]): number | undefined {
  const threshold = Math.max(0.009, Math.max(...samples) * 0.09);
  let last = -1, count = 0;
  samples.forEach((rms, i) => {
    if (rms < threshold) return;
    if (last >= 0 && i - last > 12) count++;
    last = i;
  });
  return last < 0 ? undefined : count;
}

export function recordTake(started: () => void, finish: (take: Take | null) => void) {
  let stream: MediaStream | undefined;
  let recorder: MediaRecorder | undefined;
  let context: AudioContext | undefined;
  let meter: ReturnType<typeof setInterval> | undefined;
  let closed = false;
  let timer = setTimeout(() => close(null), 30000);
  const release = claimAudioInput(() => close(null));
  function close(take?: Take | null) {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    clearInterval(meter);
    if (recorder?.state === 'recording') recorder.stop();
    stream?.getTracks().forEach(track => track.stop());
    void context?.close().catch(() => {});
    release?.();
    if (take !== undefined) finish(take);
  }
  function stop() {
    if (closed || recorder?.state !== 'recording') return;
    clearTimeout(timer);
    timer = setTimeout(() => close(null), 3000);
    recorder.stop();
    stream?.getTracks().forEach(track => track.stop());
  }

  async function run() {
    if (!release) throw new Error('Microphone busy');
    await prepareAudioInput();
    if (closed) return;
    const acquired = await navigator.mediaDevices.getUserMedia({ audio: true });
    if (closed || document.hidden) {
      acquired.getTracks().forEach(track => track.stop());
      close(null);
      return;
    }
    stream = acquired;
    const levels: number[] = [];
    try {
      context = new AudioContext();
      const meterNode = context.createAnalyser();
      meterNode.fftSize = 2048;
      context.createMediaStreamSource(acquired).connect(meterNode);
      const data = new Float32Array(meterNode.fftSize);
      meter = setInterval(() => {
        meterNode.getFloatTimeDomainData(data);
        levels.push(Math.sqrt(data.reduce((sum, sample) => sum + sample * sample, 0) / data.length));
      }, 50);
    } catch { /* Recording is also useful on devices without a level meter. */ }
    const chunks: Blob[] = [];
    const capture = new MediaRecorder(acquired);
    recorder = capture;
    capture.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
    capture.onerror = () => close(null);
    const start = performance.now();
    capture.onstop = () => {
      if (closed) return;
      const blob = new Blob(chunks, { type: capture.mimeType });
      close(blob.size ? { blob, seconds: (performance.now() - start) / 1000, gaps: quietGaps(levels) } : null);
    };
    capture.start();
    clearTimeout(timer);
    timer = setTimeout(stop, 30000);
    started();
  }
  void run().catch(() => close(null));
  return { cancel: () => close(), stop };
}
