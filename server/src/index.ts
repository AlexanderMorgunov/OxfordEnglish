import { serve } from '@hono/node-server';
import { createApp } from './app.js';
import { startManagedVoiceProxy } from './ai-call/voiceProxy.js';
import { speakCall } from './ai-call/voice.js';

const port = Number(process.env.PORT ?? 8080);
// HOST is optional (local dev / testing). Unset → the node-server default bind.
const hostname = process.env.HOST || undefined;
try {
  await startManagedVoiceProxy();
} catch {
  console.warn('[voice] managed proxy unavailable');
}
const app = createApp();
if (process.env.TELEPHONING_VOICE_SELF_TEST === 'true') {
  // Used only by the private cloud preflight container.
  let result: Promise<{ ok: boolean; elapsedMs: number; audioBytes?: number }> | undefined;
  app.get('/health/voice', async c => {
    result ??= (async () => {
      const start = Date.now();
      try {
        const audio = await speakCall('Hello! This is the DayEnglish voice check.', AbortSignal.timeout(15_000));
        return { ok: true, elapsedMs: Date.now() - start, audioBytes: Buffer.from(audio.split(',')[1]!, 'base64').length };
      } catch {
        return { ok: false, elapsedMs: Date.now() - start };
      }
    })();
    const status = await result;
    return c.json(status, status.ok ? 200 : 503);
  });
}
serve({ fetch: app.fetch, port, hostname });
// `process.uptime()` here = Node boot + module load + app construction, i.e. everything we control.
// Subtracting it from the platform's cold-start latency says how much is image pull + VM boot, which is
// the only way to know whether shrinking the image (see build.mjs) would buy anything.
// eslint-disable-next-line no-console
console.log(`dayenglish-api listening on ${hostname ?? '::'}:${port} — startup ${Math.round(process.uptime() * 1000)}ms`);
