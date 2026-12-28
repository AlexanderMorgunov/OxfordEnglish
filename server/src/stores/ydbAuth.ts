/**
 * AuthStore on YDB (Track B). Tables: accounts, devices, refresh_tokens (+ by_family index),
 * link_requests (+ by_code index), register_rate (per-IP register throttle). Refresh rotation +
 * reuse-detection run in a serializable transaction;
 * a reuse revokes the whole token family. Verifier hashing is done in the route (argon2id); this store
 * only persists the opaque hash. See docs/yc-backend-setup.md for the schema.
 */
import { randomBytes, createHash } from 'node:crypto';
import type { AuthStore, RotateResult } from '../store.js';
import type { Device } from '../contract.js';
import { query, withSerializableTx, TypedValues as T, Types, num, type Tx } from '../ydb.js';
import { isAbortedTransaction } from '../ydbRetry.js';
import { recoverRefreshRotation, sealRefreshRotation } from '../refreshRotation.js';

const newRefreshToken = (): string => randomBytes(32).toString('base64url');
const hashToken = (t: string): string => createHash('sha256').update(t).digest('base64');
const REFRESH_TTL_MS = 365 * 24 * 60 * 60 * 1000; // per-device sliding cap (design H4)
const LINK_TTL_MS = 5 * 60 * 1000; // roomy for a scan flow (camera permission + aim); auto-refreshed client-side

/** YDB Timestamp comes back as a Date (or micros); normalize to epoch ms. */
function tsMs(v: unknown): number {
  if (v instanceof Date) return v.getTime();
  if (typeof v === 'number') return Math.floor(v / 1000);
  if (v != null) return Number((v as { toString(): string }).toString());
  return 0;
}
const str = (v: unknown): string => (v == null ? '' : String(v));

const HASH_LIST = Types.list(Types.struct({ token_hash: Types.UTF8, revoked: Types.BOOL }));
const DELETE_LIST = Types.list(Types.struct({ token_hash: Types.UTF8 }));

/** One statement per page rather than per row. `revoke` is the write both callers need. */
async function revokeHashes(tx: Tx, hashes: string[]): Promise<void> {
  if (!hashes.length) return;
  await tx.exec(
    'DECLARE $rows AS List<Struct<token_hash:Utf8,revoked:Bool>>;' +
      'UPSERT INTO refresh_tokens SELECT token_hash, revoked FROM AS_TABLE($rows);',
    { $rows: T.fromNative(HASH_LIST, hashes.map((token_hash) => ({ token_hash, revoked: true }))) }
  );
}

/**
 * YQL truncates a result set at 1 000 rows and only flags it on the response, so an unpaged SELECT here
 * meant reuse-detection revoked the first 1 000 tokens of a long-lived family and silently left the rest
 * live — a security defect, not a slow query. `family_id` is constant across rotations, so a device that
 * refreshes daily accumulates a row per rotation and reaches that in under three years.
 *
 * Paging on `token_hash` also replaces one sequential UPSERT per row (~365/year for an active device,
 * all inside a single serializable transaction, which is a non-AI path to the 30 s platform timeout).
 */
const REVOKE_PAGE = 500;

async function revokeFamily(tx: Tx, familyId: string): Promise<void> {
  let after = '';
  for (;;) {
    const [rows] = await tx.exec(
      'DECLARE $fam AS Utf8; DECLARE $after AS Utf8; DECLARE $lim AS Uint64;' +
        'SELECT token_hash FROM refresh_tokens VIEW by_family WHERE family_id=$fam AND token_hash > $after' +
        ' ORDER BY family_id, token_hash LIMIT $lim;',
      { $fam: T.utf8(familyId), $after: T.utf8(after), $lim: T.uint64(REVOKE_PAGE) }
    );
    if (!rows.length) return;
    const hashes = rows.map((r) => str(r.token_hash));
    await revokeHashes(tx, hashes);
    if (rows.length < REVOKE_PAGE) return;
    after = hashes[hashes.length - 1]!;
  }
}

export class YdbAuthStore implements AuthStore {
  private recoveryReady = false;

  async refreshRecoveryReady(): Promise<boolean> {
    if (this.recoveryReady) return true;
    try {
      await query('SELECT rotation_receipt FROM refresh_tokens LIMIT 0;');
      this.recoveryReady = true;
      return true;
    } catch {
      return false;
    }
  }

  async getAccount(accountId: string): Promise<{ verifierHash: string } | null> {
    const [rows] = await query('DECLARE $id AS Utf8; SELECT verifier_hash FROM accounts WHERE account_id=$id;', { $id: T.utf8(accountId) });
    return rows[0] ? { verifierHash: str(rows[0].verifier_hash) } : null;
  }

  /** Account IDs are projected separately for authenticated owner-only administration. */
  async countAccounts(): Promise<number> {
    const [rows] = await query('SELECT COUNT(*) AS n FROM accounts;');
    return rows[0] ? num(rows[0].n) : 0;
  }
  async listAdminAccounts(after: string, limit: number) {
    const [rows] = await query(
      'DECLARE $a AS Utf8; DECLARE $n AS Uint64; SELECT account_id, created_at FROM accounts WHERE account_id > $a ORDER BY account_id LIMIT $n;',
      { $a: T.utf8(after), $n: T.uint64(limit) }
    );
    const ids = rows.map(row => str(row.account_id));
    if (!ids.length) return [];
    const [devices] = await query(
      'DECLARE $ids AS List<Utf8>; SELECT account_id, MAX(last_seen_at) AS last_seen FROM devices WHERE account_id IN $ids GROUP BY account_id;',
      { $ids: T.fromNative(Types.list(Types.UTF8), ids) }
    );
    const seen = new Map(devices.map(row => [str(row.account_id), row.last_seen == null ? null : tsMs(row.last_seen)]));
    return rows.map(row => ({
      accountId: str(row.account_id), createdAt: row.created_at == null ? null : tsMs(row.created_at),
      lastAuthAt: seen.get(str(row.account_id)) ?? null,
    }));
  }
  async getAdminAccount(accountId: string) {
    const [rows] = await query(
      'DECLARE $a AS Utf8; SELECT created_at FROM accounts WHERE account_id=$a;',
      { $a: T.utf8(accountId) }
    );
    if (!rows[0]) return null;
    const [devices] = await query(
      'DECLARE $a AS Utf8; SELECT MAX(last_seen_at) AS last_seen FROM devices WHERE account_id=$a;',
      { $a: T.utf8(accountId) }
    );
    return { accountId, createdAt: rows[0].created_at == null ? null : tsMs(rows[0].created_at), lastAuthAt: devices[0]?.last_seen == null ? null : tsMs(devices[0].last_seen) };
  }

  async createAccount(accountId: string, verifierHash: string): Promise<boolean> {
    try {
      // INSERT fails on an existing key; UPSERT would have quietly replaced the verifier of whichever
      // registration got there first.
      await query(
        'DECLARE $id AS Utf8; DECLARE $vh AS Utf8; DECLARE $ts AS Timestamp; INSERT INTO accounts (account_id, verifier_hash, created_at) VALUES ($id, $vh, $ts);',
        { $id: T.utf8(accountId), $vh: T.utf8(verifierHash), $ts: T.timestamp(new Date()) }
      );
      return true;
    } catch (error) {
      if (isAbortedTransaction(error)) throw error;
      return false;
    }
  }

  async setVerifier(accountId: string, verifierHash: string): Promise<void> {
    await query(
      'DECLARE $id AS Utf8; DECLARE $vh AS Utf8; UPDATE accounts SET verifier_hash=$vh WHERE account_id=$id;',
      { $id: T.utf8(accountId), $vh: T.utf8(verifierHash) }
    );
  }

  async touchDevice(accountId: string, deviceId: string, deviceName?: string): Promise<void> {
    const [rows] = await query(
      'DECLARE $a AS Utf8; DECLARE $d AS Utf8; SELECT created_at, device_name FROM devices WHERE account_id=$a AND device_id=$d;',
      { $a: T.utf8(accountId), $d: T.utf8(deviceId) }
    );
    const now = new Date();
    const created = rows[0]?.created_at != null ? new Date(tsMs(rows[0].created_at)) : now;
    const name = deviceName ?? (rows[0]?.device_name != null ? str(rows[0].device_name) : undefined);
    await query(
      'DECLARE $a AS Utf8; DECLARE $d AS Utf8; DECLARE $n AS Utf8?; DECLARE $c AS Timestamp; DECLARE $l AS Timestamp;' +
        'UPSERT INTO devices (account_id, device_id, device_name, created_at, last_seen_at) VALUES ($a, $d, $n, $c, $l);',
      { $a: T.utf8(accountId), $d: T.utf8(deviceId), $n: name == null ? T.optionalNull(Types.UTF8) : T.optional(T.utf8(name)), $c: T.timestamp(created), $l: T.timestamp(now) }
    );
  }

  async listDevices(accountId: string): Promise<Device[]> {
    const [rows] = await query('DECLARE $a AS Utf8; SELECT device_id, device_name, created_at, last_seen_at FROM devices WHERE account_id=$a;', { $a: T.utf8(accountId) });
    return rows.map((r) => ({
      deviceId: str(r.device_id),
      deviceName: r.device_name == null ? undefined : str(r.device_name),
      createdAt: tsMs(r.created_at),
      lastSeenAt: tsMs(r.last_seen_at),
    }));
  }

  async issueRefresh(accountId: string, deviceId: string): Promise<string> {
    const token = newRefreshToken();
    const familyId = randomBytes(8).toString('hex');
    await query(
      'DECLARE $h AS Utf8; DECLARE $a AS Utf8; DECLARE $d AS Utf8; DECLARE $f AS Utf8; DECLARE $e AS Timestamp;' +
        'UPSERT INTO refresh_tokens (token_hash, account_id, device_id, family_id, used, revoked, expires_at) VALUES ($h, $a, $d, $f, false, false, $e);',
      { $h: T.utf8(hashToken(token)), $a: T.utf8(accountId), $d: T.utf8(deviceId), $f: T.utf8(familyId), $e: T.timestamp(new Date(Date.now() + REFRESH_TTL_MS)) }
    );
    return token;
  }

  async rotateRefresh(token: string, rotationId?: string): Promise<RotateResult> {
    const h = hashToken(token);
    return withSerializableTx(async (tx) => {
      const [rows] = await tx.exec(
        'DECLARE $h AS Utf8; SELECT account_id, device_id, family_id, used, revoked, expires_at, rotation_receipt FROM refresh_tokens WHERE token_hash=$h;',
        { $h: T.utf8(h) }
      );
      const rec = rows[0];
      if (!rec || rec.revoked === true || tsMs(rec.expires_at) < Date.now()) {
        await tx.exec('SELECT 1;', {}, true); // commit the (empty) tx
        return { status: 'invalid' as const };
      }
      if (rec.used === true) {
        if (rec.rotation_receipt != null) {
          const recovery = recoverRefreshRotation(token, rotationId, str(rec.rotation_receipt));
          if (recovery.status === 'pending' || recovery.status === 'invalid') {
            await tx.exec('SELECT 1;', {}, true);
            return { status: recovery.status };
          }
          if (recovery.status === 'ok') {
            const [successors] = await tx.exec(
              'DECLARE $h AS Utf8; SELECT account_id, device_id, family_id, used, revoked, expires_at FROM refresh_tokens WHERE token_hash=$h;',
              { $h: T.utf8(hashToken(recovery.token)) }
            );
            const retry = successors[0];
            await tx.exec('SELECT 1;', {}, true);
            if (!retry || retry.family_id !== rec.family_id || retry.account_id !== rec.account_id || retry.device_id !== rec.device_id || retry.used === true || retry.revoked === true || tsMs(retry.expires_at) < Date.now()) return { status: 'invalid' as const };
            return { status: 'ok' as const, token: recovery.token, accountId: str(rec.account_id), deviceId: str(rec.device_id) };
          }
        }
        await revokeFamily(tx, str(rec.family_id)); // theft signal → kill the family
        await tx.exec('SELECT 1;', {}, true);
        return { status: 'reused' as const };
      }
      const next = newRefreshToken();
      const receipt = rotationId ? sealRefreshRotation(token, rotationId, next) : undefined;
      await tx.exec('DECLARE $h AS Utf8; DECLARE $receipt AS Utf8?; UPSERT INTO refresh_tokens (token_hash, used, rotation_receipt) VALUES ($h, true, $receipt);', {
        $h: T.utf8(h), $receipt: receipt ? T.optional(T.utf8(receipt)) : T.optionalNull(Types.UTF8),
      });
      await tx.exec(
        'DECLARE $h AS Utf8; DECLARE $a AS Utf8; DECLARE $d AS Utf8; DECLARE $f AS Utf8; DECLARE $e AS Timestamp;' +
          'UPSERT INTO refresh_tokens (token_hash, account_id, device_id, family_id, used, revoked, expires_at) VALUES ($h, $a, $d, $f, false, false, $e);',
        { $h: T.utf8(hashToken(next)), $a: T.utf8(str(rec.account_id)), $d: T.utf8(str(rec.device_id)), $f: T.utf8(str(rec.family_id)), $e: T.timestamp(new Date(Date.now() + REFRESH_TTL_MS)) },
        true
      );
      return { status: 'ok' as const, token: next, accountId: str(rec.account_id), deviceId: str(rec.device_id) };
    });
  }

  async revokeByToken(token: string): Promise<void> {
    const [rows] = await query('DECLARE $h AS Utf8; SELECT family_id FROM refresh_tokens WHERE token_hash=$h;', { $h: T.utf8(hashToken(token)) });
    if (rows[0]) await withSerializableTx((tx) => revokeFamily(tx, str(rows[0].family_id)).then(() => tx.exec('SELECT 1;', {}, true)));
  }

  /** Reads through `by_account`: the table is keyed on `token_hash`, so without the index this was a full
   *  scan of every user's tokens — one person's revoke walking everybody else's rows. Paged for the same
   *  truncation reason as `revokeFamily`. */
  async revokeDevice(accountId: string, deviceId: string): Promise<void> {
    await withSerializableTx(async (tx) => {
      let after = '';
      for (;;) {
        const [rows] = await tx.exec(
          'DECLARE $a AS Utf8; DECLARE $d AS Utf8; DECLARE $after AS Utf8; DECLARE $lim AS Uint64;' +
            'SELECT token_hash FROM refresh_tokens VIEW by_account WHERE account_id=$a AND device_id=$d' +
            ' AND token_hash > $after ORDER BY account_id, device_id, token_hash LIMIT $lim;',
          { $a: T.utf8(accountId), $d: T.utf8(deviceId), $after: T.utf8(after), $lim: T.uint64(REVOKE_PAGE) }
        );
        if (!rows.length) break;
        const hashes = rows.map((r) => str(r.token_hash));
        await revokeHashes(tx, hashes);
        if (rows.length < REVOKE_PAGE) break;
        after = hashes[hashes.length - 1]!;
      }
      await tx.exec('DECLARE $a AS Utf8; DECLARE $d AS Utf8; DELETE FROM devices WHERE account_id=$a AND device_id=$d;', { $a: T.utf8(accountId), $d: T.utf8(deviceId) }, true);
    });
  }

  async deleteAccount(accountId: string): Promise<void> {
    await query('DECLARE $a AS Utf8; DELETE FROM accounts WHERE account_id=$a;', { $a: T.utf8(accountId) });
    await query('DECLARE $a AS Utf8; DELETE FROM devices WHERE account_id=$a;', { $a: T.utf8(accountId) });
    // Locate through `by_account`, then delete by primary key. `DELETE ... WHERE account_id=` on a table
    // keyed by `token_hash` scanned every account's rows to erase one account's.
    for (;;) {
      const [rows] = await query(
        'DECLARE $a AS Utf8; DECLARE $lim AS Uint64; SELECT token_hash FROM refresh_tokens VIEW by_account WHERE account_id=$a LIMIT $lim;',
        { $a: T.utf8(accountId), $lim: T.uint64(REVOKE_PAGE) }
      );
      if (!rows.length) break;
      await query(
        'DECLARE $rows AS List<Struct<token_hash:Utf8>>; DELETE FROM refresh_tokens ON SELECT token_hash FROM AS_TABLE($rows);',
        { $rows: T.fromNative(DELETE_LIST, rows.map((r) => ({ token_hash: str(r.token_hash) }))) }
      );
      if (rows.length < REVOKE_PAGE) break;
    }
    // Small and TTL'd (an abandoned request expires within the hour), so a scan here stays cheap.
    await query('DECLARE $a AS Utf8; DELETE FROM link_requests WHERE account_id=$a;', { $a: T.utf8(accountId) });
  }

  async hitRegisterRate(ip: string, windowMs: number, max: number): Promise<boolean> {
    return withSerializableTx(async (tx) => {
      const [rows] = await tx.exec('DECLARE $ip AS Utf8; SELECT window_start, count FROM register_rate WHERE ip=$ip;', { $ip: T.utf8(ip) });
      const rec = rows[0];
      const now = Date.now();
      const fresh = !rec || now - tsMs(rec.window_start) >= windowMs;
      const windowStart = fresh ? now : tsMs(rec!.window_start);
      const count = fresh ? 1 : num(rec!.count) + 1;
      await tx.exec(
        'DECLARE $ip AS Utf8; DECLARE $ws AS Timestamp; DECLARE $c AS Uint64; UPSERT INTO register_rate (ip, window_start, count) VALUES ($ip, $ws, $c);',
        { $ip: T.utf8(ip), $ws: T.timestamp(new Date(windowStart)), $c: T.uint64(count) },
        true
      );
      return count <= max;
    });
  }

  async createLinkRequest(deviceName?: string): Promise<{ requestId: string; code: string; expiresAt: number }> {
    const requestId = randomBytes(16).toString('hex');
    const code = randomBytes(10).toString('base64url');
    const expiresAt = Date.now() + LINK_TTL_MS;
    await query(
      'DECLARE $r AS Utf8; DECLARE $c AS Utf8; DECLARE $n AS Utf8?; DECLARE $e AS Timestamp;' +
        "UPSERT INTO link_requests (request_id, code_hash, new_device_name, status, expires_at) VALUES ($r, $c, $n, 'pending', $e);",
      { $r: T.utf8(requestId), $c: T.utf8(hashToken(code)), $n: deviceName == null ? T.optionalNull(Types.UTF8) : T.optional(T.utf8(deviceName)), $e: T.timestamp(new Date(expiresAt)) }
    );
    return { requestId, code, expiresAt };
  }

  async approveLink(code: string, accountId: string): Promise<{ status: 'ok'; deviceName?: string } | { status: 'not_found' } | { status: 'expired' }> {
    return withSerializableTx(async (tx) => {
      const [rows] = await tx.exec(
        "DECLARE $c AS Utf8; SELECT request_id, new_device_name, status, expires_at FROM link_requests VIEW by_code WHERE code_hash=$c AND status='pending';",
        { $c: T.utf8(hashToken(code)) }
      );
      const req = rows[0];
      if (!req) {
        await tx.exec('SELECT 1;', {}, true);
        return { status: 'not_found' as const };
      }
      if (tsMs(req.expires_at) < Date.now()) {
        await tx.exec("DECLARE $r AS Utf8; UPSERT INTO link_requests (request_id, status) VALUES ($r, 'expired');", { $r: T.utf8(str(req.request_id)) }, true);
        return { status: 'expired' as const };
      }
      const deviceId = randomBytes(8).toString('hex');
      const deviceName = req.new_device_name == null ? undefined : str(req.new_device_name);
      const token = newRefreshToken();
      const familyId = randomBytes(8).toString('hex');
      const now = new Date();
      await tx.exec(
        'DECLARE $a AS Utf8; DECLARE $d AS Utf8; DECLARE $n AS Utf8?; DECLARE $c AS Timestamp;' +
          'UPSERT INTO devices (account_id, device_id, device_name, created_at, last_seen_at) VALUES ($a, $d, $n, $c, $c);',
        { $a: T.utf8(accountId), $d: T.utf8(deviceId), $n: deviceName == null ? T.optionalNull(Types.UTF8) : T.optional(T.utf8(deviceName)), $c: T.timestamp(now) }
      );
      await tx.exec(
        'DECLARE $h AS Utf8; DECLARE $a AS Utf8; DECLARE $d AS Utf8; DECLARE $f AS Utf8; DECLARE $e AS Timestamp;' +
          'UPSERT INTO refresh_tokens (token_hash, account_id, device_id, family_id, used, revoked, expires_at) VALUES ($h, $a, $d, $f, false, false, $e);',
        { $h: T.utf8(hashToken(token)), $a: T.utf8(accountId), $d: T.utf8(deviceId), $f: T.utf8(familyId), $e: T.timestamp(new Date(Date.now() + REFRESH_TTL_MS)) }
      );
      await tx.exec(
        "DECLARE $r AS Utf8; DECLARE $a AS Utf8; DECLARE $d AS Utf8; DECLARE $t AS Utf8;" +
          "UPSERT INTO link_requests (request_id, status, account_id, device_id, refresh_token) VALUES ($r, 'approved', $a, $d, $t);",
        { $r: T.utf8(str(req.request_id)), $a: T.utf8(accountId), $d: T.utf8(deviceId), $t: T.utf8(token) },
        true
      );
      return { status: 'ok' as const, deviceName };
    });
  }

  async consumeApprovedLink(
    requestId: string
  ): Promise<{ status: 'pending' } | { status: 'expired' } | { status: 'approved'; accountId: string; deviceId: string; refreshToken: string }> {
    return withSerializableTx(async (tx) => {
      const [rows] = await tx.exec(
        'DECLARE $r AS Utf8; SELECT status, account_id, device_id, refresh_token, expires_at FROM link_requests WHERE request_id=$r;',
        { $r: T.utf8(requestId) }
      );
      const req = rows[0];
      if (!req) {
        await tx.exec('SELECT 1;', {}, true);
        return { status: 'expired' as const };
      }
      if (req.status === 'approved') {
        await tx.exec('DECLARE $r AS Utf8; DELETE FROM link_requests WHERE request_id=$r;', { $r: T.utf8(requestId) }, true); // one-time
        return { status: 'approved' as const, accountId: str(req.account_id), deviceId: str(req.device_id), refreshToken: str(req.refresh_token) };
      }
      if (tsMs(req.expires_at) < Date.now()) {
        await tx.exec('DECLARE $r AS Utf8; DELETE FROM link_requests WHERE request_id=$r;', { $r: T.utf8(requestId) }, true);
        return { status: 'expired' as const };
      }
      await tx.exec('SELECT 1;', {}, true);
      return { status: 'pending' as const };
    });
  }
}
