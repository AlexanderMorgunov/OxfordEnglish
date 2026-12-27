import { useEffect, useState } from 'react';
import { useUiLang } from '@/features/i18n/uiLang';

const count = 120;
const clock = (value: number) =>
  Math.floor(value / 60) +
  ':' +
  String(Math.floor(value % 60)).padStart(2, '0');

async function peaks(url: string, signal: AbortSignal) {
  const response = await fetch(url, { signal });
  if (!response.ok) return;
  const bytes = await response.arrayBuffer();
  if (signal.aborted || bytes.byteLength > 4_000_000) return;
  const context = new OfflineAudioContext(1, 1, 8000);
  const audio = await context.decodeAudioData(bytes);
  if (signal.aborted) return;
  const data = audio.getChannelData(0);
  const step = data.length / count;
  const rms = Array.from({ length: count }, (_, i) => {
    let sum = 0;
    for (let j = Math.floor(i * step); j < Math.floor((i + 1) * step); j++)
      sum += data[j]! ** 2;
    return Math.sqrt(sum / step);
  });
  const max = Math.max(...rms, 0.001);
  return rms.map((value) => Math.round(10 + 88 * Math.sqrt(value / max)));
}

type Props = {
  src: string;
  time: number;
  duration: number;
  a: number;
  b: number | null;
  seek: (time: number) => void;
};

export function Waveform({ src, time, duration, a, b, seek }: Props) {
  const ru = useUiLang((s) => s.lang) === 'ru';
  const [bars, setBars] = useState<number[]>();
  useEffect(() => {
    if (
      !duration ||
      duration > 90 ||
      typeof OfflineAudioContext === 'undefined'
    )
      return;
    const controller = new AbortController();
    // A regular seek bar stays available if decoding separate waveform data fails.
    void peaks(src, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setBars(data);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [src, duration]);
  const label = clock(time) + ' / ' + clock(duration);
  return (
    <div className="listen-track">
      <div className={bars ? 'listen-wave has-bars' : 'listen-wave'}>
        {bars?.map((height, index) => {
          const t = (duration * index) / bars.length;
          return (
            <i
              key={index}
              style={{ height: height + '%' }}
              className={
                t < time
                  ? 'past'
                  : b !== null && t >= a && t < b
                    ? 'looped'
                    : ''
              }
            />
          );
        })}
        <input
          type="range"
          min="0"
          max={duration || 1}
          step="any"
          value={Math.min(time, duration)}
          disabled={!duration}
          aria-label={ru ? 'Позиция в диалоге' : 'Audio position'}
          aria-valuetext={label}
          onChange={(event) => seek(event.currentTarget.valueAsNumber)}
        />
      </div>
      <span className="font-mono text-xs text-muted">{label}</span>
    </div>
  );
}
