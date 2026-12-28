import assert from 'node:assert/strict';
import { createApp } from './app.js';
import { InMemoryAuthStore } from './store.js';
import { InMemoryAccessStore } from './accessStore.js';
import { InMemoryEntitlementStore, applyPayment } from './entitlements.js';
import { InMemoryFeatureSettingsStore, GAME_FEATURE, TELEPHONING_FEATURE, featureAllowed } from './featureSettings.js';
import { InMemoryBillingCatalogStore } from './billingCatalog.js';
import { activityHistory, activityKey, activitySummary, recordActivity, type ActivityRecord } from './adminActivity.js';
import { keyedHash, useEphemeralIndexKey } from './indexHash.js';
import { signAccess } from './tokens.js';
import { InMemoryCallDataStore } from './ai-call/store.js';
import { readVoiceUsage, voiceWindow, useVoiceBudget, type VoiceBudget } from './ai-call/voiceBudget.js';

const token = 'local-admin-integration-fixture-123';
process.env.ADMIN_TOKEN = token;
const a = 'fixture-admin-user-a', b = 'fixture-admin-user-b';
const auth = new InMemoryAuthStore();
const ent = new InMemoryEntitlementStore();
const features = new InMemoryFeatureSettingsStore();
const access = new InMemoryAccessStore([auth, features]);
const billing = new InMemoryBillingCatalogStore({ revision: 0, campaign: null });
for (const id of [a,b]) await auth.createAccount(id,'secret-verifier-should-not-appear');
await access.put('account:'+a,{generation:0,login:'tester_a',passwordHash:'private-hash'},{accountId:a});
useEphemeralIndexKey();
await access.put('login:'+keyedHash('access-login','tester_a'),a,{accountId:a});
await auth.touchDevice(a,'device-fixture','Web fixture');
await ent.put(applyPayment(null,a,Date.now(),30));
await features.replace(GAME_FEATURE,{expectedRevision:0,mode:'testing',testAccountIds:[a]});
await features.replace(TELEPHONING_FEATURE,{expectedRevision:0,mode:'testing',testAccountIds:[b]});
const app=createApp(auth,undefined,undefined,ent,undefined,undefined,undefined,undefined,access,billing,undefined,features);
const user=(await signAccess(a,'device-fixture')).token;
const send=(path:string,authToken?:string,body?:unknown,method=body===undefined?'GET':'POST')=>app.request('/v1/'+path,{
  method,headers:{'x-forwarded-for':path.startsWith('admin/billing')?'127.0.0.2':'127.0.0.1',...(authToken?{authorization:'Bearer '+authToken}:{}),...(body!==undefined?{'content-type':'application/json'}:{})},
  body:body===undefined?undefined:JSON.stringify(body),
});
assert.equal((await send('admin/accounts')).status,401);
assert.equal((await send('admin/accounts',user)).status,401);
const first=await send('admin/accounts?limit=1',token);
assert.equal(first.status,200);
assert.match(first.headers.get('cache-control')??'',/no-store/);
const page=await first.json() as {accounts: {accountId:string;login:string;activity:unknown}[];nextCursor:string};
assert.equal(page.accounts.length,1);
assert.equal(page.accounts[0].login,'tester_a');
assert.equal(page.accounts[0].activity,null);
assert(!JSON.stringify(page).includes('secret-verifier'));
assert(!JSON.stringify(page).includes('private-hash'));
const second=await (await send('admin/accounts?limit=1&after='+page.nextCursor,token)).json() as {accounts:{accountId:string}[];nextCursor:null};
assert.equal(second.accounts[0].accountId,b);
assert.equal(second.nextCursor,null);
assert.equal((await send('admin/accounts?limit=201',token)).status,400);
assert.deepEqual(await (await send('admin/accounts/lookup?query=TESTER_A',token)).json(),{accountId:a,login:'tester_a'});

const at=Date.now()-3000;
const sample={at,kind:'active',platform:'web'};
assert.equal((await send('activity',undefined,{samples:[sample]})).status,401);
assert.equal((await send('activity',user,{samples:[{...sample,accountId:b}]})).status,400);
assert.equal((await send('activity',user,{samples:[sample,sample,{...sample,platform:'android'},{at,kind:'book_open',platform:'web'}]})).status,200);
assert.equal((await send('activity',user,{samples:[sample]})).status,200);
const detail=await (await send('admin/accounts/'+a,token)).json() as {activity:{periods:{days:number;seconds:number}[]};sessions:{seconds:number;events:unknown[]}[];devices:unknown[];entitlement:{paidUntil:number}};
assert.equal(detail.activity.periods.find(p=>p.days===30)?.seconds,30);
assert.equal(detail.sessions[0].seconds,30);
assert.equal(detail.sessions[0].events.length,1);
assert.equal(detail.devices.length,1);
assert.equal(await access.get(activityKey(b)),undefined);
const grant={accountId:a,days:7,expectedPaidUntil:detail.entitlement.paidUntil};
assert.equal((await send('admin/grant',token,grant)).status,200);
assert.equal((await send('admin/grant',token,grant)).status,409);
const beforeBonus=await ent.get(a);
assert.equal((await send('admin/ai-bonus',token,{accountId:a})).status,200);
assert.equal((await send('admin/ai-bonus',token,{accountId:a})).status,200);
const bonusPage=await (await send('admin/accounts?limit=1',token)).json() as {accounts:{entitlement:{ai:{used:number;limit:number;revision:number}}}[]};
assert.equal(bonusPage.accounts[0].entitlement.ai.limit,12000);
assert.equal(bonusPage.accounts[0].entitlement.ai.used,beforeBonus?.aiUsed);
assert.equal(bonusPage.accounts[0].entitlement.ai.revision,(beforeBonus?.aiRevision??0)+1);

assert.equal(featureAllowed(await features.getEffective(GAME_FEATURE),b),false);
assert.equal(featureAllowed(await features.getEffective(TELEPHONING_FEATURE),a),false);
const roster=await (await send('admin/testers',token)).json() as {configured:boolean;revision:number;accountIds:string[]};
assert.equal(roster.configured,false);
assert.deepEqual(roster.accountIds,[a,b]);
const migration={expectedRevision:roster.revision,accountIds:[a,b]};
assert.equal((await send('admin/testers',token,migration)).status,200);
assert.equal((await send('admin/testers',token,migration)).status,409);
assert.equal(featureAllowed(await features.getEffective(GAME_FEATURE),b),true);
assert.equal(featureAllowed(await features.getEffective(TELEPHONING_FEATURE),a),true);
const current=await features.getTesterRoster();
assert.equal((await send('admin/testers',token,{expectedRevision:current.revision,accountIds:[b]})).status,200);
assert.equal(featureAllowed(await features.getEffective(GAME_FEATURE),a),false);
assert.equal(featureAllowed(await features.getEffective(TELEPHONING_FEATURE),a),false);
const remove = access.remove.bind(access);
access.remove = async key => {
  if (key === activityKey(a)) throw new Error('Injected activity deletion failure');
  await remove(key);
};
app.onError((_error, c) => c.json({ error: 'injected' }, 500));
assert.equal((await send('account',user,undefined,'DELETE')).status,500);
assert(await auth.getAccount(a));
assert(await access.get(activityKey(a)));
access.remove = remove;
assert.equal((await send('account',user,undefined,'DELETE')).status,200);
assert.equal(await access.get(activityKey(a)),undefined);
assert.equal((await send('activity',user,{samples:[sample]})).status,401);
const userB=(await signAccess(b,'fixture-device-b')).token;
assert.equal((await send('account',userB,undefined,'DELETE')).status,200);
assert.deepEqual((await features.getTesterRoster()).accountIds,[]);

const c='fixture-admin-user-c';
await auth.createAccount(c,'h');
const userC=(await signAccess(c,'fixture-device-c')).token;
assert.equal((await send('activity',userC,{samples:[sample]})).status,200);
const exists=features.exists.bind(features),purge=access.purge.bind(access);
features.exists=async()=>false;
access.purge=async()=>{throw new Error('Injected post-auth purge failure');};
assert.equal((await send('account',userC,undefined,'DELETE')).status,500);
assert.equal(await auth.getAccount(c),null);
assert.equal(await access.get(activityKey(c)),undefined);
features.exists=exists;
access.purge=purge;

const start=Date.now()+60_000;
assert.equal((await send('admin/billing',token,{revision:0,campaign:null,expectedEffectivePriceAt:null,scheduledPrices:{startsAt:start,prices:{pro_month:29900,pro_quarter:49900,pro_year:149900}}})).status,200);
assert.equal((await send('admin/billing',token,{revision:0,campaign:null})).status,409);
const price=await (await send('billing/plans')).json() as {validUntil:number;plans:{priceKopecks:number}[]};
assert.equal(price.plans[0].priceKopecks,19900);
assert.equal(price.validUntil,start);
assert.equal((await send('admin/billing',token,{revision:1,campaign:{id:'future-demo',title:'Future',startsAt:start+1000,endsAt:start+100000,prices:{pro_month:24900,pro_quarter:44900,pro_year:139900}}})).status,200);
assert.equal((await send('admin/billing',token,{revision:2,campaign:(await billing.get()).campaign,expectedEffectivePriceAt:null,scheduledPrices:null})).status,400);

// A scheduled price can take effect while a confirmation modal is open without changing its revision.
const effectiveAt=Date.now()-60_000;
const raised={pro_month:29900,pro_quarter:49900,pro_year:149900};
const matured=new InMemoryBillingCatalogStore({revision:4,campaign:null,scheduledPrices:{startsAt:effectiveAt,prices:raised}});
const maturedApp=createApp(auth,undefined,undefined,ent,undefined,undefined,undefined,undefined,access,matured,undefined,features);
const billingRequest=(body?:unknown)=>maturedApp.request('/v1/admin/billing',{
  method:body===undefined?'GET':'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},
  body:body===undefined?undefined:JSON.stringify(body),
});
const nextSchedule={startsAt:Date.now()+3_600_000,prices:{...raised,pro_month:34900}};
for(const pricing of [{scheduledPrices:null},{regularPrices:{...raised,pro_month:19900}},{scheduledPrices:nextSchedule}]){
  assert.equal((await billingRequest({revision:4,campaign:null,expectedEffectivePriceAt:null,...pricing})).status,409);
}
const currentPrice=await (await billingRequest()).json() as {effectivePriceAt:number;settings:{regularPrices:typeof raised}};
assert.equal(currentPrice.effectivePriceAt,effectiveAt);
assert.equal(currentPrice.settings.regularPrices.pro_month,29900);
assert.equal((await billingRequest({revision:4,campaign:null,expectedEffectivePriceAt:effectiveAt,scheduledPrices:nextSchedule})).status,200);
assert.equal((await matured.get()).regularPrices?.pro_month,29900);

// Every page uses the same rolling cutoff, including when the first UTC day is partial.
const snapshot=Math.floor(Date.now()/86400000)*86400000+15*3600000;
const cutoff=snapshot-7*86400000;
const historyId='fixture-history';
await auth.createAccount(historyId,'h');
for(const when of [cutoff-30_000,cutoff,cutoff+30_000]){
  await recordActivity(access,historyId,[{at:when,kind:'active',platform:'android'},{at:when,kind:'book_open',platform:'web'}],when);
}
const record=await access.get<ActivityRecord>(activityKey(historyId));
// The synthetic record precedes the wall-clock TTL by less than the retention window.
const summary=activitySummary(record,snapshot);
const seven=summary?.periods.find(p=>p.days===7);
assert.equal(seven?.seconds,60);
assert.equal(seven?.events,2);
assert.equal(seven?.firstDay?.androidSeconds,60);
assert.equal(seven?.firstDay?.events.book_open,2);
assert.equal(seven?.firstDay?.date,Math.floor(cutoff/86400000)*86400000);

const denseId='fixture-dense-history';
const denseStart=Date.now()-3*86_400_000;
await auth.createAccount(denseId,'h');
for(let i=0;i<125;i++){
  const when=denseStart+i*360_000;
  await recordActivity(access,denseId,[{at:when,kind:'active',platform:'web'}],when);
}
for(let i=0;i<110;i++){
  const when=denseStart+125*360_000+i*30_000;
  await recordActivity(access,denseId,[{at:when,kind:'practice_answered',platform:'web'}],when);
}
const dense=await access.get<ActivityRecord>(activityKey(denseId));
const historyNow=Date.now();
let history=activityHistory(dense,historyNow,7), sessions=[...history.sessions];
assert.equal(sessions[0].eventCount,110);
assert.equal(sessions[0].events.length,100);
while(history.nextCursor!==null){
  history=activityHistory(dense,historyNow,7,history.nextCursor);
  sessions.push(...history.sessions);
}
assert.equal(sessions.length,126);
assert.equal(new Set(sessions.map(s=>s.startedAt)).size,126);
assert.equal(activitySummary(dense,historyNow)?.periods.find(p=>p.days===7)?.sessions,sessions.length);
const firstHistory=await (await send('admin/accounts/'+denseId+'?period=7',token)).json() as {nextCursor:number;serverTime:number;sessions:unknown[]};
assert.equal(firstHistory.sessions.length,30);
assert.equal((await send('admin/accounts/'+denseId+'/history?period=7&asOf='+firstHistory.serverTime+'&before='+firstHistory.nextCursor,token)).status,200);

// The account list can exceed the old 15-page ceiling without consuming the mutation/read budget.
for(let i=0;i<3200;i++)await auth.createAccount('large-'+String(i).padStart(5,'0'),'h');
let after='',asOf:number|undefined,total=0;
do{
  const response=await send('admin/accounts?limit=200'+(after?'&after='+after+'&asOf='+asOf:''),token);
  assert.equal(response.status,200);
  const result=await response.json() as {accounts:unknown[];nextCursor:string|null;serverTime:number};
  asOf??=result.serverTime;
  assert.equal(result.serverTime,asOf);
  total+=result.accounts.length;
  after=result.nextCursor??'';
}while(after);
assert.equal(total,3202);
let throttled=false;
for(let i=0;i<70;i++){
  const response=await send('admin/accounts?limit=1',token);
  if(response.status===429){throttled=true;assert(response.headers.get('Retry-After'));break;}
}
assert(throttled);
assert.equal((await send('admin/features',token)).status,200);
assert.equal((await send('admin/billing',token)).status,200);
const callData=new InMemoryCallDataStore();
const voiceNow=Date.now(), resetAt=voiceNow+86_400_000;
let providerReads=0;
const voiceBudget:VoiceBudget={globalChars:1000,accountChars:500,provider:{maxCreditsPerChar:1,reserveCredits:0,subscription:async()=>{providerReads++;return {resetAt,remainingCredits:2000};}}};
const voiceCycle=await voiceWindow(callData,voiceBudget,voiceNow);
assert(voiceCycle);
assert(await useVoiceBudget(callData,voiceBudget,'voice-fixture',123,true,voiceNow,voiceCycle));
assert.deepEqual(await readVoiceUsage(callData,voiceBudget,'voice-fixture',voiceNow),{used:123,limit:500,resetsAt:resetAt,providerCycle:true});
assert.equal(providerReads,1);
assert.equal(await readVoiceUsage(callData,voiceBudget,'voice-fixture',resetAt),null);
console.log('Admin console: auth, safe cursor projection, activity dedup, deletion, replay-safe grant, common testers, CAS and future prices PASS');
