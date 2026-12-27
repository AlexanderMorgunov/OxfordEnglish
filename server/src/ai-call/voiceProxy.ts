import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const proxyAddress = '127.0.0.1';
const proxyPort = 10809;
let proxyProcess: ChildProcess | undefined;
let ready = false;

export function managedVoiceProxyReady(): boolean {
  return !process.env.ELEVENLABS_XRAY_SECRET_ID || ready;
}

async function loadConfig(secretId: string, versionId: string): Promise<string> {
  const metadata = await fetch('http://169.254.169.254/computeMetadata/v1/instance/service-accounts/default/token', {
    headers: { 'Metadata-Flavor': 'Google' }, signal: AbortSignal.timeout(3000),
  });
  if (!metadata.ok) throw Error('Voice proxy service identity unavailable');
  const { access_token: token } = await metadata.json() as { access_token?: string };
  if (!token) throw Error('Voice proxy service identity unavailable');
  const url = new URL('https://payload.lockbox.api.cloud.yandex.net/lockbox/v1/secrets/' + encodeURIComponent(secretId) + '/payload');
  url.searchParams.set('versionId', versionId);
  const response = await fetch(url, { headers: { authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(3000) });
  if (!response.ok) throw Error('Voice proxy configuration unavailable');
  const payload = await response.json() as { entries?: { key: string; textValue?: string }[] };
  const config = payload.entries?.find(entry => entry.key === 'XRAY_CONFIG')?.textValue;
  if (!config) throw Error('Voice proxy configuration unavailable');
  return config;
}

function listenerReady(): Promise<boolean> {
  return new Promise(resolve => {
    const socket = connect({ host: proxyAddress, port: proxyPort });
    const finish = (result: boolean) => { socket.destroy(); resolve(result); };
    socket.setTimeout(200).once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
    socket.once('connect', () => finish(true));
  });
}

export async function startManagedVoiceProxy(): Promise<void> {
  const id = process.env.ELEVENLABS_XRAY_SECRET_ID;
  if (!id) return;
  const version = process.env.ELEVENLABS_XRAY_SECRET_VERSION;
  if (!version || process.env.ELEVENLABS_PROXY_URL !== 'http://127.0.0.1:10809') throw Error('Invalid managed voice proxy settings');
  const config = await loadConfig(id, version);
  const directory = await mkdtemp(join(tmpdir(), 'dayenglish-voice-'));
  try {
    const path = join(directory, 'config.json');
    await writeFile(path, config, { mode: 0o600 });
    const child = spawn('/usr/local/bin/xray', ['run', '-config', path], { stdio: 'ignore' });
    proxyProcess = child;
    child.on('error', () => { ready = false; });
    child.on('exit', () => { ready = false; });
    for (let attempt = 0; attempt < 20; attempt++) {
      if (child.exitCode !== null || child.signalCode !== null) break;
      if (await listenerReady()) {
        ready = true;
        return;
      }
      await delay(100);
    }
    child.kill();
    throw Error('Voice proxy listener unavailable');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

process.once('exit', () => { proxyProcess?.kill(); });
