import { spawn } from 'node:child_process';
import { managedVoiceProxyReady } from './voiceProxy.js';

const VOICE = 'cjVigY5qzO86Huf0OWal';
const ENDPOINT = `https://api.elevenlabs.io/v1/text-to-speech/${VOICE}?output_format=mp3_22050_32`;
// Twelve C1 turns plus the repeated current audio must fit the 2.5 MB API Gateway response.
export const MAX_CALL_AUDIO_BYTES = 100_000;

export function callVoiceConfigured(): boolean {
  return Boolean(process.env.ELEVENLABS_API_KEY) && managedVoiceProxyReady();
}

async function elevenRequest(url: string, signal: AbortSignal, body?: string, maxBytes = MAX_CALL_AUDIO_BYTES): Promise<Buffer> {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) throw Error('Call voice unavailable');
  const proxy = process.env.ELEVENLABS_PROXY_URL;
  if (proxy) {
    // Pass credentials through stdin, not process arguments.
    return new Promise<Buffer>((resolve, reject) => {
      const quote = (value: string) => JSON.stringify(value);
      const child = spawn(process.platform === 'win32' ? 'curl.exe' : 'curl', [
        '--silent', '--fail', '--max-time', '14', '--config', '-', '--url', url,
      ], { signal, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
      const chunks: Buffer[] = [];
      let size = 0;
      child.stdout.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > maxBytes) { child.kill(); reject(Error('Voice response too large')); }
        else chunks.push(chunk);
      });
      child.stdin.on('error', () => {});
      child.on('error', () => reject(Error('Voice transport unavailable')));
      child.on('close', code => code === 0 ? resolve(Buffer.concat(chunks)) : reject(Error('Voice request failed')));
      const config = 'proxy = ' + quote(proxy) + '\nheader = ' + quote('xi-api-key: ' + key) + '\n';
      child.stdin.end(config + (body == null ? '' : 'header = "Content-Type: application/json"\ndata = ' + quote(body) + '\n'));
    });
  }
  const response = await fetch(url, {
    method: body == null ? 'GET' : 'POST',
    headers: { 'xi-api-key': key, ...(body == null ? {} : { 'content-type': 'application/json' }) },
    body, signal,
  });
  if (!response.ok || (body != null && !response.headers.get('content-type')?.includes('audio/'))) throw Error('Voice request failed');
  const data = Buffer.from(await response.arrayBuffer());
  if (data.length > maxBytes) throw Error('Voice response too large');
  return data;
}

export type VoiceSubscription = { resetAt: number; remainingCredits: number };

export async function readVoiceSubscription(signal?: AbortSignal): Promise<VoiceSubscription> {
  const timeout = AbortSignal.timeout(8_000);
  const raw = await elevenRequest('https://api.elevenlabs.io/v1/user/subscription', signal ? AbortSignal.any([signal, timeout]) : timeout, undefined, 64_000);
  const value = JSON.parse(raw.toString('utf8')) as { character_count?: number; character_limit?: number; next_character_count_reset_unix?: number };
  const count = value.character_count;
  const limit = value.character_limit;
  const resetAt = (value.next_character_count_reset_unix ?? 0) * 1000;
  if (count == null || limit == null || !Number.isSafeInteger(count) || !Number.isSafeInteger(limit) || count < 0 || limit <= 0 || !Number.isSafeInteger(resetAt) || resetAt <= Date.now()) {
    throw Error('Voice subscription unavailable');
  }
  return { resetAt, remainingCredits: Math.max(0, limit - count) };
}

export async function speakCall(text: string, signal: AbortSignal): Promise<string> {
  const body = JSON.stringify({ text, model_id: 'eleven_flash_v2_5', voice_settings: { stability: 0.55, similarity_boost: 0.75, speed: 0.9 } });
  const data = await elevenRequest(ENDPOINT, signal, body);
  if (data.length < 100 || data.length > MAX_CALL_AUDIO_BYTES) throw Error('Invalid voice audio');
  return 'data:audio/mpeg;base64,' + data.toString('base64');
}
