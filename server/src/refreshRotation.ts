import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from 'node:crypto';

export const REFRESH_RECOVERY_MS = 24 * 60 * 60_000;

type Receipt = { rotationHash: string; expiresAt: number; iv: string; tag: string; ciphertext: string };
export type RefreshRecovery = { status: 'ok'; token: string } | { status: 'pending' | 'invalid' | 'reused' };

const rotationHash = (id: string) => createHash('sha256').update(id).digest('base64url');
const receiptKey = (token: string, id: string) => createHmac('sha256', token).update(`dayenglish:refresh-receipt:v1:${id}`).digest();
const associatedData = (hash: string, expiresAt: number) => Buffer.from(JSON.stringify([hash, expiresAt]));

/** Only the presented predecessor and its operation ID can decrypt the random successor. */
export function sealRefreshRotation(token: string, id: string, successor: string, now = Date.now()): string {
  const hash = rotationHash(id);
  const expiresAt = now + REFRESH_RECOVERY_MS;
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', receiptKey(token, id), iv);
  cipher.setAAD(associatedData(hash, expiresAt));
  const ciphertext = Buffer.concat([cipher.update(successor, 'utf8'), cipher.final()]);
  return JSON.stringify({ rotationHash: hash, expiresAt, iv: iv.toString('base64url'), tag: cipher.getAuthTag().toString('base64url'), ciphertext: ciphertext.toString('base64url') } satisfies Receipt);
}

export function recoverRefreshRotation(token: string, id: string | undefined, receipt: string, now = Date.now()): RefreshRecovery {
  // An older client cannot prove ownership of this operation or obtain the new credential.
  if (!id) return { status: 'pending' };
  try {
    const data = JSON.parse(receipt) as Receipt;
    if (typeof data.rotationHash !== 'string' || !Number.isSafeInteger(data.expiresAt)) return { status: 'invalid' };
    if (data.rotationHash !== rotationHash(id)) return { status: 'reused' };
    if (data.expiresAt <= now) return { status: 'invalid' };
    const decipher = createDecipheriv('aes-256-gcm', receiptKey(token, id), Buffer.from(data.iv, 'base64url'));
    decipher.setAAD(associatedData(data.rotationHash, data.expiresAt));
    decipher.setAuthTag(Buffer.from(data.tag, 'base64url'));
    const successor = Buffer.concat([decipher.update(Buffer.from(data.ciphertext, 'base64url')), decipher.final()]).toString('utf8');
    return { status: 'ok', token: successor };
  } catch {
    return { status: 'invalid' };
  }
}
