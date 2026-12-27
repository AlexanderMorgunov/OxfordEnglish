import { spawn } from 'node:child_process';
import { managedVoiceProxyReady } from './voiceProxy.js';

const VOICE = 'cjVigY5qzO86Huf0OWal';
const ENDPOINT = `https://api.elevenlabs.io/v1/text-to-speech/${VOICE}?output_format=mp3_22050_32`;
// Twelve C1 turns plus the repeated current audio must fit the 2.5 MB API Gateway response.
export const MAX_CALL_AUDIO_BYTES = 100_000;

export function callVoiceConfigured(): boolean {
  return Boolean(process.env.ELEVENLABS_API_KEY) && managedVoiceProxyReady();
}

export async function speakCall(text: string, signal: AbortSignal): Promise<string> {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) throw Error('Call voice unavailable');
  const body = JSON.stringify({ text, model_id: 'eleven_flash_v2_5', voice_settings: { stability: 0.55, similarity_boost: 0.75, speed: 0.9 } });
  const proxy = process.env.ELEVENLABS_PROXY_URL;
  let data: Buffer;
  if (proxy) {
    // The proxy and provider credentials are passed through stdin, not the process arguments.
    data = await new Promise<Buffer>((resolve, reject) => {
      const quote = (value: string) => JSON.stringify(value);
      const child = spawn(process.platform === 'win32' ? 'curl.exe' : 'curl', [
        '--silent', '--fail', '--max-time', '14', '--config', '-', '--url', ENDPOINT,
      ], { signal, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
      const chunks: Buffer[] = [];
      let size = 0;
      child.stdout.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > MAX_CALL_AUDIO_BYTES) { child.kill(); reject(Error('Audio too large')); }
        else chunks.push(chunk);
      });
      child.stdin.on('error', () => {});
      child.on('error', () => reject(Error('Voice transport unavailable')));
      child.on('close', code => code === 0 ? resolve(Buffer.concat(chunks)) : reject(Error('Voice synthesis failed')));
      child.stdin.end(`proxy = ${quote(proxy)}\nheader = ${quote('xi-api-key: ' + key)}\nheader = "Content-Type: application/json"\ndata = ${quote(body)}\n`);
    });
  } else {
    const response = await fetch(ENDPOINT, {
      method: 'POST', headers: { 'xi-api-key': key, 'content-type': 'application/json' }, body, signal,
    });
    if (!response.ok || !response.headers.get('content-type')?.includes('audio/')) throw Error('Voice synthesis failed');
    data = Buffer.from(await response.arrayBuffer());
  }
  if (data.length < 100 || data.length > MAX_CALL_AUDIO_BYTES) throw Error('Invalid voice audio');
  return 'data:audio/mpeg;base64,' + data.toString('base64');
}
