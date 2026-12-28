# DayEnglish API

Separate **Hono/Node** service for username/password and legacy-key accounts, cross-device sync,
book-file storage, trial/Pro entitlements, Robokassa checkout, managed AI,
TOTP/backup-code recovery, and the owner's admin surface. Production architecture:
Yandex Serverless Containers + API Gateway, YDB, Object Storage, and Lockbox.

English for Telephoning is closed by default. The existing `/admin` feature
settings control `telephoning_course` independently of the games catalogue.
Prepare the private release with `npx tsx scripts/prepare-telephoning-release.ts`
from the repository root. Keep the authored pack, extended scenario catalogue
in `server/third-party/telephoning/`, and release artifacts outside public Git.
The preparation script and API image build check that a supplied private catalog
contains repeatable English hints for every scenario goal.
Upload the prepared bundle and media beneath `english-for-telephoning/` in a
dedicated private Object Storage bucket. Set `TELEPHONING_S3_BUCKET` and
`TELEPHONING_ENABLED=true` on the API only after the bucket and full private
catalogue are ready. Configure the bucket CORS for the intended application
origins and keep anonymous access disabled. The public web build excludes the
pack. The private preview requires connectivity and uses short-lived signed
downloads (two minutes for the bundle, 45 minutes for lesson media).

The adaptive telephoning call is additionally gated by the same rollout.
Apply the additive `ai_call_data` migration before enabling it in a real API.
Set `AI_CALL_ENABLED=true`,
`DEEPSEEK_API_KEY`, `ELEVENLABS_API_KEY`, and optionally `ELEVENLABS_PROXY_URL`
on the API, with `VITE_AI_CALL_ENABLED=true` in the client. The API verifies the
account's trial/Pro entitlement and charges its AI quota. Session state, operation
leases, audio, translations and review are shared via YDB and expire after 45 minutes.
The first successful turn reserves twelve AI units for review plus six for the
reply; later replies cost six, translations one, and newly synthesized voice one
unit per five characters rounded up. Replay of stored audio is free. The review
remains available if the subscription expires during the call, with at most three
review attempts per session; a permanently failed review refunds its reservation
in the original quota period.

Set both AI_CALL_VOICE_MONTHLY_CHARS (all accounts combined) and
AI_CALL_VOICE_ACCOUNT_MONTHLY_CHARS (per account) to positive provisioned
character limits. Real ElevenLabs usage is scoped to the authenticated subscription
reset timestamp and remaining credits, refreshed once per minute in the shared
store. The provider cap is debited before synthesis. Configure
AI_CALL_VOICE_MAX_CREDITS_PER_CHAR (conservative default 1) from a measured
model/voice/key rate; AI_CALL_VOICE_RESERVE_CREDITS reserves credits for external
authoring (default 6000). Missing or unavailable voice budget permits text-only
calls. Fixture-only in-memory limits use the calendar month. Account deletion
purges private calls and per-account counters; shared provider exposure remains.

Managed DeepSeek requests, including retries, reserve a conservative uncached
input/output envelope before upstream work. Known usage settles the reservation;
unknown outcomes retain it. The durable shared guard uses UTC application months
and integer USD microdollars. Pilot defaults are
AI_DEEPSEEK_GLOBAL_MONTHLY_MICROS=5000000 and
AI_DEEPSEEK_ACCOUNT_MONTHLY_MICROS=1000000. The Flash envelope uses
AI_DEEPSEEK_INPUT_MICROS_PER_MILLION=500000 and
AI_DEEPSEEK_OUTPUT_MICROS_PER_MILLION=2000000; these are ceiling rates. Other
model IDs need explicit ceilings. All limits are server-only configuration.
The provider guard requires the ai_call_data table even when telephoning is off.

Before deployment, add nullable ai_bonus and ai_revision with the entitlement
migration, route all traffic to the updated API, and then deploy the web bundle.
Avoid mixed old/new quota writers: old revisions lack bonus/revision accounting.
On rollback pause bonus grants and managed AI traffic until a compatible
single API revision is serving, or use a rollback build containing the additive
entitlement accounting.
For an independently running managed HTTP proxy, set the pinned Lockbox
references ELEVENLABS_XRAY_SECRET_ID and ELEVENLABS_XRAY_SECRET_VERSION,
with ELEVENLABS_PROXY_URL=http://127.0.0.1:10809. Grant the API service account
access to the secret payload containing XRAY_CONFIG. The API starts the bundled
proxy before constructing the app. Configure network credentials in Lockbox only.
Use TELEPHONING_VOICE_SELF_TEST=true exclusively on a private IAM-invoked
preflight container to confirm actual speech generation before opening the rollout.
For local UI testing, `AI_CALL_LOCAL_PILOT=true` in the root `.env.local` connects
Vite to the existing loopback pilot on port 4202. This switch is development-only.
The in-memory loopback backend needs `TELEPHONING_LOCAL_PREVIEW=true` for that
pilot; this override cannot grant access in production.
For a full local API test, turn it off and point `VITE_API_BASE` to the loopback Hono
server with test-only accounts and the private rollout settings. No YDB credentials are needed.

Project conventions and invariants: [../AGENTS.md](../AGENTS.md) and
[AGENTS.md](AGENTS.md). Detailed design/deployment plans are local and ignored:
`../docs/backend-v1-design.md`, `../docs/deploy-container.md`,
`../docs/yc-backend-setup.md`, `../docs/billing-robokassa.md`.

## Run and verify locally

```powershell
npm ci
npm run dev                 # tsx watch; PORT defaults to 8080
npm run typecheck
npm run typecheck:smoke
npx --no-install tsx src/smoke.ts
```

Without `YDB_DATABASE`, the app uses in-memory stores and local ephemeral keys.
Do not set production storage credentials for ordinary local checks. The root
frontend needs `VITE_API_BASE` set to the local API address to show account UI;
configure `CORS_ORIGINS` for that frontend origin.

Top-level `src/*.smoke.ts` use injected stores and Hono's in-process `app.request()`;
CI installs this package, typechecks production **and smoke** code, then runs those
smokes plus `src/smoke.ts`. Root Vitest does not cover them. Store smokes under
`src/stores/` require configured infrastructure and may mutate data; run them only
for an explicitly scoped integration test. `npm run migrate` also mutates storage.

## Independent game API (disabled by default)

`GAMES_ENABLED=true` mounts `/v1/games`. `GAMES_CATALOG_JSON` is the approved
game/resource registry. Run the additive `game_saves` and `feature_settings`
migrations before deploying this API revision. The frontend build does not run
server migrations.

The catalogue defaults to off, including when the module is mounted. Open
`/admin`, enter the existing admin token, and set the mode in **Функции · Каталог игр**.
Use **Тестирование** and add the account IDs allowed to preview it. **Открыта всем**
includes guests. Switching back to **Выключена** closes the rollout while keeping
checkpoints. Leave **Также открыть в приложении Android** unchecked to release
on the website first. Check it to include the Android app in the same audience.
Android is off by default even for a public web rollout. A nonempty registry and
mounted module are required for access.
Clients obtain the effective decision from `/v1/features` and recheck while in
the foreground. Keep `/v1/features` and `/v1/games/*` out of shared caches.

The rollout controls access through DayEnglish. Public files on the game CDN
are still public. Trial/Pro requirements for private assets and cloud writes
apply to testers too. Owners can read existing cloud saves after expiry or
when the rollout is off. Account deletion clears saves and tester membership.
In-process rollout coverage: `npx tsx src/featureSettings.smoke.ts`.

Private chapter downloads additionally require `GAMES_S3_BUCKET`, existing S3
credentials and origin-specific bucket CORS. See the [SDK integration guide](../packages/game-sdk/README.md)
for the registry schema, signed URL constraints and deployment prerequisites.
An Android rollout can expose the catalogue, but native play also requires the
`GameRuntime` plugin and an approved Lumi release URL. In-process coverage is
in `src/games.smoke.ts`.

Registry `presentation` is optional and returned by the public catalogue. It
contains bounded editorial text, topics, chapter descriptions, controls,
`saving` (`session` or `checkpoints`) and `availability` (`available` or
`maintenance`). `artwork: "lumi"` selects reviewed bundled artwork; arbitrary
remote image URLs are not accepted. Never put credentials or private asset keys
in presentation fields. The client and server schemas are checked for parity.
`examples/lumi-catalog.json` in the root is an undeployed template. Replace its
invalid entry origin with a reviewed isolated release URL and verify access
boundaries against the actual game before registering it. Route IDs must also
be listed in `public/game-routes.json` for static web deep links.

## Layout and boundaries

- `src/app.ts`: builds the app, CORS/limits, routes, and injectable stores; chooses
  YDB/Object Storage adapters when configured. `src/index.ts` serves HTTP.
- `src/routes/`: auth/device linking, sync, blobs, account deletion, entitlements,
  billing, AI, TOTP/recovery, game catalogue/saves, and admin routes. Health is `/health`; API paths
  start with `/v1`, including `/v1/.well-known/jwks.json`.
- `src/contract.ts`: wire schemas mirrored in
  `../src/features/account/contract.ts`; `src/sync.ts` resolves conflicts in parity
  with `../src/features/sync/resolve.ts`.
- `src/store.ts`, `sync.ts`, `blobs.ts`, `entitlements.ts`, `ai.ts`, `totp.ts`,
  `recoveryName.ts`: cores, store contracts, and in-memory implementations.
  `src/stores/` contains production adapters.
- `src/password.ts`: argon2id verifier hashing; `src/tokens.ts`: Ed25519 access
  JWTs/JWKS. The server never needs the user's raw recovery key. Recovery keeps
  the account id while rotating credentials.
- `src/entitlements.ts`: trial/Pro state, quota units, serialized mutations,
  and payment grants. Sync writes/uploads require trial/Pro; reads are ungated.
- `src/ai.ts`, `aiPrompts.ts`, `aiProvider.ts`: named task registry, built-prompt
  cache keys, quota accounting, bounded upstream calls. The managed key stays
  server-side; BYOK remains a separate frontend path.
- `wordSenses.ts` mirrors the frontend's `features/ai/word-senses.ts`: bounded request/output schema
  and prompt for the `wordSenses` named task (four quota units, 700 output tokens). Malformed fresh
  output is refunded and never cached; cache I/O failures are best-effort for this task. The API must
  support the task before shipping managed vocabulary suggestions in production clients.
- `src/billing.ts` and `routes/billing.ts`: callback signature validation,
  idempotent payment confirmation, account-bound grant lookup/redemption. A browser
  return URL never confirms payment. Recurring billing is a separate planned feature.

## Configuration and deployment

`PORT`/optional `HOST` control serving. `CORS_ORIGINS` is a comma-separated allowlist
(default `.ru` and `www.ru`; local/Capacitor origins must be explicitly supported).
Storage, JWT, AI, billing, and recovery secrets are provided through the local
runbook/Lockbox, not tracked `.env` values. The frontend's `VITE_API_BASE` is public
build-time configuration; if absent, the entire account surface is disabled.

API deployment is **manual and separate from the web deployment**. The local
`.github/workflows/deploy-container.yml` is ignored and is not an active Actions
workflow. Container revisions pin a Lockbox version and do not inherit omitted
secret/env bindings; inspect current revision metadata before an authorized deploy.
In Git Bash, slash-leading `yc` values require `MSYS_NO_PATHCONV=1`.

Do not casually rotate `TOTP_ENC_KEY` or `INDEX_HMAC_KEY`: existing encrypted or
indexed records depend on them. Never put secret values into command output or docs.

## Username/password access rollout

`src/accessContract.ts` and `accessPolicy.ts` mirror the frontend access contracts.
`/v1/access/operation` accepts a client-generated random 256-bit operation secret.
Successful operations have encrypted five-minute receipts; `/v1/access/receipt`
reconciles a lost reply without repeating a mutation or spending another backup code.
Private receipts also require the current account session. Passwords are NFC-normalized
and hashed with Argon2id; username lookup and attempt counters use the existing HMAC
key. Common-password hash provenance and MIT attribution are in `commonPasswords.ts`
and `third-party/SecLists-LICENSE.txt`; this is a bounded common-password check,
not a comprehensive breach database.

The additive migration creates `account_access(record_key, payload, account_id?,
expires_at?)`, its synchronous `by_account` index and expiry TTL. Permanent account
and username rows have no expiry. Apply the migration only to an explicitly authorized
database, verify table/index readiness, then deploy the API with its existing JWT,
`TOTP_ENC_KEY` and `INDEX_HMAC_KEY` bindings. Do not rotate those keys for this rollout.
Capabilities stay disabled without the schema and encryption/HMAC configuration.
The public frontend should follow the backend, and Android has a separate release.

Existing accounts and refresh rows are not rewritten. Missing auth generation means
zero; newly issued refresh tokens and device approvals are indexed with their generation.
Access JWTs are checked against the current account generation. Recovery increments
it, revokes refresh families and disables the old key while preserving account identity.
Ordinary password changes issue a fresh session to the current device and revoke older
sessions while preserving the transition key. Old key clients can keep signing in and
syncing; upgraded accounts use the new protocol for credential/recovery management.
Do not roll the API back to code that ignores generations after new credentials are used:
it cannot enforce the new revocations. Keep the additive schema and use a forward fix.

`accountAccess.smoke.ts` covers actual routes, crypto, concurrency, lost replies,
rollback, legacy upgrade, credential revocation, expiry, backup consumption and identity
preservation. The in-memory checkpoint store and production YDB adapters share atomic
operation boundaries via ambient serializable transactions. In-process tests do not
replace a scoped YDB integration check before production rollout.

## Owner admin

The API mounts `/admin` and `/v1/admin/*` only when `ADMIN_TOKEN` meets the minimum
length in `src/routes/admin.ts`. Rate limiting precedes the token check. The latest
local operations record says it was enabled on production on September 23, 2026;
the old “never deployed” statement was obsolete. Confirm live state separately.

Scope: counts, lookup of one account's plan, and an additive Pro grant. It is served
by the API, outside the SPA bundle and precache. The grant shares transactional
entitlement mutation with payment/quota paths. Payment identity is deliberately
separated from entitlement data; adding payment history/refunds would require
revisiting access rights and the audit design. An admin grant is not an ordinary test.
## Scheduled Pro sales

The permanent catalog contains `pro_month` (30 days, 19900 kopecks), `pro_quarter`
(90 days, 49900 kopecks), and `pro_year` (365 days, 149900 kopecks). Every plan stays
available after a campaign ends. A sale overrides only its prices during the
half-open interval `[startsAt, endsAt)` according to server time. No cron job is needed.

Before deploying this API version, create the `billing_catalog` table using the
migration definition (`catalog_key` Utf8 primary key, `payload` Utf8, no TTL).
Do not query the new production table before migration. An empty table uses the
initial November campaign: 3 November through 10 November 2026 inclusive, Moscow;
15000/39900/99000 kopecks. Persisting `campaign: null` disables it durably. Database
read failures do not fall back to a guessed price.

Use `/admin` on the API host with the existing owner token. The new sale section
loads server settings; edit ID, title, dates in Moscow time, and three ruble prices,
then save. For the next campaign use a new ID. The end field is exclusive: for a
sale through November 10, enter November 11 at 00:00. Dates and prices can be
changed without a new frontend/APK release. One campaign and one future ordinary-price
version can be scheduled at a time. The existing billing JSON stores ordinary prices,
the future version and recent price history.
`GET/POST /v1/admin/billing` use owner-token authentication. Price saves include
`revision` and the `effectivePriceAt` returned by the read as
`expectedEffectivePriceAt` (null when no scheduled price has become effective).
Concurrent edits and price transitions return 409 and require a reload.
A network failure after save requires a read before retrying.

The admin account list reads up to 200 accounts per cursor page and uses a fixed
`asOf` for rolling activity aggregates. Search, filters, analytics and CSV indicate
partial coverage until all pages are loaded. The list has a separate bounded request
budget, and a failed page can be resumed. Tester lookup accepts exact ID or login.
The common tester roster takes effect only after the owner explicitly saves it;
unconfigured rosters preserve legacy per-feature access. The profile shows the
current unified AI budget, support bonus and stored voice-cycle usage when available.
Account-linked telemetry uses existing account_access TTL records, a 90-day history
window, and the user privacy switches. History sessions use cursor pagination.

`GET /v1/billing/plans` sends `Cache-Control: no-store`, server time, the next
scheduled boundary, and optional campaign/regular-price metadata. Old clients can
still consume the monthly plan. New checkout requests send the amount displayed
as `expectedAmountKopecks`: a mismatch returns `billing_price_changed` (409) before
a grant is created. This field verifies consent; it never sets the charged amount.
Existing invoices retain their stored price/days after campaign edits or expiry;
callbacks and redemption keep their existing replay protection. No recurring job
or automatic charging is introduced.

Local verification: `npx tsx src/billingCatalog.smoke.ts`, `billingApi.smoke.ts`,
`admin.smoke.ts`, both server typechecks, and the frontend purchase/catalog tests.
These use in-memory stores and fixture merchant credentials, without live payments.
