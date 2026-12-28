export const adminClient = String.raw`
'use strict';
const $ = id => document.getElementById(id);
const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const TOKEN_KEY = 'dayenglish-admin-token';
const DAY = 86400000;
const number = new Intl.NumberFormat('ru-RU');
const num = value => number.format(value);
const rub = value => num(value / 100) + ' ₽';
const date = (ms, time = false) => ms == null ? '—' : new Intl.DateTimeFormat('ru-RU', {
  timeZone:'Europe/Moscow', day:'numeric', month:'short', year:'numeric',
  ...(time ? {hour:'2-digit',minute:'2-digit'} : {})
}).format(ms);
const mins = seconds => seconds == null ? 'Нет данных' : seconds<60 ? seconds+' сек' : seconds<3600 ? Math.floor(seconds/60)+' мин' : Math.floor(seconds/3600)+' ч '+Math.floor(seconds%3600/60)+' мин';
const labels = {overview:'Обзор',users:'Пользователи',analytics:'Аналитика',billing:'Подписки и акции',features:'Функции'};
const featureLabels = {games_catalog:'Каталог игр',telephoning_course:'English for Telephoning'};
const modes = {off:'Выключена',testing:'Тестирование',public:'Открыта всем'};
const plans = [['pro_month','30 дней'],['pro_quarter','90 дней'],['pro_year','365 дней']];
const eventLabels = {day_complete:'Урок завершён',practice_answered:'Практика',book_open:'Чтение',review_session_completed:'Повторение слов',text_translate_free_success:'Перевод',text_translate_ai_success:'Перевод с ИИ'};
let token='';
try { token=sessionStorage.getItem(TOKEN_KEY)||''; } catch {}
let generation = 0;
const emptyData = () => ({users:null, usersCursor:'', billing:null, features:null, roster:null, profile:null, error:'', busy:false, serverTime:null});
let data = emptyData(), billingTimer, billingDeadline=0;
const state = {query:'',plan:'all',quota:'all',active:'all',sort:'last',desc:true,page:1,period:30,tab:'summary',feature:'games_catalog',note:'',priceDraft:null,campaignDraft:null,rosterDraft:null,featureDraft:null,featureDraftKey:null,returnUser:null};
const route = () => location.hash.slice(1).split('/')[0] || 'users';
const selectedId = () => { try { return route()==='users' ? decodeURIComponent(location.hash.slice(1).split('/')[1]||'') : ''; } catch { return ''; } };
const view = () => labels[route()] ? route() : 'users';
const display = u => u.login || 'Без логина';
const now = () => data.serverTime ?? Date.now();
const periodData = (u,period) => u.activity?.periods.find(p=>p.days===period);
const periodDays = (u,period) => {
  const start=Math.floor((now()-period*DAY)/DAY)*DAY,first=periodData(u,period)?.firstDay;
  return (u.activity?.days??[]).filter(d=>d.date>=start).map(d=>first?.date===d.date?first:d);
};
const last = u => u.activity?.lastSeen ?? null;
const used = u => u.entitlement.ai.used;
const limit = u => u.entitlement.ai.limit;
const pct = u => limit(u) ? used(u)/limit(u)*100 : 0;
const shortDate=(ms,time=false)=>ms==null?'—':new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',day:'numeric',month:'short',...(time?{hour:'2-digit',minute:'2-digit'}:{year:'2-digit'})}).format(ms);
const dateEnd = u => u.entitlement.plan==='pro' ? u.entitlement.paidUntil : u.entitlement.plan==='trial' ? u.entitlement.trialEndsAt : Math.max(u.entitlement.paidUntil??0,u.entitlement.trialEndsAt??0)||null;
const planLabel = u => u.entitlement.plan==='pro' ? 'Pro' : u.entitlement.plan==='trial' ? 'Триал' : dateEnd(u) ? 'Free · истёк' : 'Free';
const badge = u => '<span class="badge '+(u.entitlement.plan==='free'&&dateEnd(u)?'expired':u.entitlement.plan)+'">'+planLabel(u)+'</span>';
const quota = u => limit(u) ? '<div class="quota"><span>'+num(used(u))+' / '+num(limit(u))+'</span><div class="track" role="meter" aria-label="Использовано квоты ИИ" aria-valuemin="0" aria-valuemax="'+limit(u)+'" aria-valuenow="'+Math.min(used(u),limit(u))+'"><span class="'+(pct(u)>=90?'hot':pct(u)>=75?'warn':'')+'" style="width:'+Math.min(100,pct(u))+'%"></span></div></div>' : '<span class="muted">—</span>';
const head = (title,sub,actions='') => '<div class="pagehead"><div><h1>'+title+'</h1><p>'+sub+'</p></div>'+actions+'</div>';
const metric = (title,value,note='',filter='') => '<'+(filter?'button':'div')+' class="card '+(filter?'metric-link':'')+'" '+(filter?'data-filter="'+filter+'"':'')+'><div class="metric-title">'+title+'</div><div class="metric-value">'+value+'</div><div class="metric-note">'+note+'</div></'+(filter?'button':'div')+'>';
const select = (id,label,options,value) => '<label class="field">'+label+'<select id="'+id+'" aria-label="'+label+'">'+options.map(([k,l])=>'<option value="'+esc(k)+'" '+(k===value?'selected':'')+'>'+esc(l)+'</option>').join('')+'</select></label>';
const periodSelect = () => select('period','Период',[['7','Последние 7 дней'],['30','Последние 30 дней'],['90','Последние 90 дней']],String(state.period));
const details = entries => '<dl class="details">'+entries.map(([k,v])=>'<div><dt>'+k+'</dt><dd>'+v+'</dd></div>').join('')+'</dl>';
const note = () => state.note ? '<div class="confirmation" role="status">'+esc(state.note)+'</div>' : '';
const say = message => {$('announcer').textContent=message;};
function errorText(error) {
  const code = error?.code;
  return ({billing_price_changed:'Цена изменилась. Обновите данные.',campaign_price_conflict:'Цена акции должна быть ниже обычной во все моменты её действия.',scheduled_price_in_past:'Время изменения уже наступило. Загрузите актуальные цены.',active_pro_required:'Бонус доступен только при активном Pro.',catalog_conflict:'Цены изменились или вступило в силу расписание. Обновите данные перед повтором.',feature_conflict:'Режим изменился в другой вкладке. Обновите данные.',tester_conflict:'Список изменился в другой вкладке. Обновите данные.',grant_conflict:'Срок Pro уже изменился. Проверьте актуальный срок перед повтором.',no_such_account:'Аккаунт не найден.',bad_request:'Проверьте введённые значения.',unauthorized:'Токен не принят.',unavailable:'Сервис недоступен.'})[code] || (error?.status===429?'Лимит запросов. Повторите немного позже.':error?.status?'Сервер вернул ошибку '+error.status+'.':'Не удалось получить ответ. Проверьте соединение.');
}
function resetAuth() {
  generation++;
  token='';
  try { sessionStorage.removeItem(TOKEN_KEY); } catch {}
  clearTimeout(billingTimer);billingDeadline=0;
  data=emptyData();
  Object.assign(state,{note:'',priceDraft:null,campaignDraft:null,rosterDraft:null,featureDraft:null,featureDraftKey:null,query:'',plan:'all',active:'all',quota:'all',page:1,returnUser:null});
}
async function api(path, body) {
  const captured=generation;
  const response = await fetch('/v1/admin/'+path,{
    method:body===undefined?'GET':'POST',
    headers:{authorization:'Bearer '+token,'content-type':'application/json'},
    body:body===undefined?undefined:JSON.stringify(body),
    cache:'no-store',signal:AbortSignal.timeout(25000)
  });
  if(captured!==generation) throw new Error('stale');
  if(response.status===401){resetAuth();data.error='Токен не принят. Введите действующий токен.';render();throw Object.assign(new Error('unauthorized'),{status:401});}
  const value=await response.json().catch(()=>null);
  if(captured!==generation)throw new Error('stale');
  if(!response.ok)throw Object.assign(new Error('request failed'),{status:response.status,code:typeof value?.error==='string'?value.error:value?.error?.code});
  return value;
}
async function loadUsers(force=false) {
  const cursor=force?'':data.usersCursor;
  if(cursor===null)return;
  const page=await api('accounts?limit=200'+(cursor?'&after='+encodeURIComponent(cursor)+'&asOf='+data.serverTime:''));
  if(page.nextCursor===cursor)throw new Error('Invalid cursor');
  data.users=cursor?[...data.users,...page.accounts]:page.accounts;
  data.usersCursor=page.nextCursor;
  data.serverTime=page.serverTime;
}
function setBilling(result) {
  data.billing=result;
  clearTimeout(billingTimer);
  billingDeadline=result.catalog.validUntil===null?Infinity:Date.now()+Math.max(0,result.catalog.validUntil-result.catalog.serverTime);
  const refresh=()=>{
    if(view()!=='billing'||!token)return;
    if(data.busy){billingTimer=setTimeout(refresh,500);return;}
    void loadPage(true);
  };
  if(Number.isFinite(billingDeadline))billingTimer=setTimeout(refresh,Math.min(2147483647,Math.max(0,billingDeadline-Date.now())+50));
}
async function loadPage(force=false) {
  if(!token||data.busy)return;
  const captured=generation, requested=view(), who=selectedId();
  const ready=requested==='billing'?data.billing&&Date.now()<billingDeadline:requested==='features'?data.features&&data.roster:who?data.profile?.accountId===who&&data.profile.historyPeriod===state.period:data.users;
  if(!force&&ready)return;
  data.busy=true;data.error='';render();
  try {
    if(requested==='billing')setBilling(await api('billing'));
    else if(requested==='features'){
      const [f,r]=await Promise.all([api('features'),api('testers')]);
      data.features=f.features;data.roster=r;
    }
    else if(who)data.profile=await api('accounts/'+encodeURIComponent(who)+'?period='+state.period);
    else await loadUsers(force);
    if(captured!==generation)return;
    data.error='';
  } catch(error) { if(captured===generation&&requested===view()&&who===selectedId())data.error=errorText(error); }
  finally {
    if(captured===generation){
      data.busy=false;render();
      if(requested!==view()||who!==selectedId()||who&&data.profile?.historyPeriod!==state.period&&!data.error)void loadPage();
    }
  }
}
async function loadMoreUsers(all=false) {
  if(data.busy||data.usersCursor===null)return;
  data.busy=true;data.error='';render();
  const captured=generation,requested=view();
  try {
    do {
      await loadUsers();
      if(captured!==generation||view()!==requested||selectedId())break;
      const focused=$('query')===document.activeElement,selection=focused?[$('query').selectionStart,$('query').selectionEnd]:null;
      render();
      if(focused){$('query')?.focus();$('query')?.setSelectionRange(...selection);}
    } while(all&&data.usersCursor!==null);
  }catch(error){if(captured===generation&&view()===requested&&!selectedId())data.error=errorText(error);}
  finally {if(captured===generation){data.busy=false;render();void loadPage();}}
}
async function loadMoreHistory() {
  const u=data.profile,captured=generation;
  if(data.busy||!u?.nextCursor)return;
  data.busy=true;data.error='';render();
  try {
    const page=await api('accounts/'+encodeURIComponent(u.accountId)+'/history?period='+u.historyPeriod+'&before='+u.nextCursor+'&asOf='+u.serverTime);
    if(captured===generation&&data.profile===u)data.profile={...u,sessions:[...u.sessions,...page.sessions],nextCursor:page.nextCursor};
  }catch(error){if(captured===generation&&selectedId()===u.accountId&&state.period===u.historyPeriod)data.error=errorText(error);}
  finally {if(captured===generation){data.busy=false;render();void loadPage();}}
}
async function mutate(button, work, onSuccess) {
  if(data.busy||button.disabled)return;
  const captured=generation,requested=view(),who=selectedId();button.disabled=true;data.busy=true;data.error='';state.note='';render();
  try {
    const result=await work();
    if(captured!==generation)return;
    onSuccess(result);state.note=state.note||'Изменения сохранены.';say(state.note);
  } catch(error) {
    if(captured===generation&&view()===requested&&selectedId()===who){data.error=errorText(error)+(error?.status?'':' Результат операции неизвестен. Обновите данные перед повтором.');}
  } finally {
    if(captured===generation){data.busy=false;render();if(!data.error||view()!==requested||selectedId()!==who)void loadPage();}
  }
}
function modal(title,body,action,confirm) {
  const dialog=$('dialog'),focused=document.activeElement;
  $('dialog-body').innerHTML='<h2 id="dialog-title">'+title+'</h2>'+body+'<p class="err" id="dialog-error" role="alert"></p><div class="form-actions"><button class="primary" id="dialog-ok">'+action+'</button><button id="dialog-cancel">Отмена</button></div>';
  dialog.showModal();$('dialog-cancel').focus();
  $('dialog-cancel').onclick=()=>dialog.close();
  $('dialog-ok').onclick=()=>{if(confirm($('dialog-ok'))!==false)dialog.close();};
  dialog.addEventListener('close',()=>{if(focused?.isConnected)focused.focus();else $('main').focus();},{once:true});
}
function nav() {
  $('nav').innerHTML=token?Object.entries(labels).map(([key,label])=>'<a class="navlink" href="#'+key+'" '+(view()===key?'aria-current="page"':'')+'>'+label+'</a>').join(''):'';
  $('crumb').textContent='Управление'+(token?' / '+labels[view()]:'');
  $('lock').hidden=!token;$('refresh').hidden=!token;
  $('refresh').disabled=data.busy;
  const updated=view()==='billing'?data.billing?.catalog.serverTime:selectedId()?data.profile?.serverTime:view()==='features'?null:data.serverTime;
  $('updated').textContent=token&&updated?'Данные на '+date(updated,true):'';
  $('connection').textContent=token?location.origin:'Доступ владельца';
}
function filtered() {
  const q=state.query.trim().toLowerCase();
  const list=(data.users||[]).filter(u=>
    (!q||(u.login||'').toLowerCase().includes(q)||u.accountId.toLowerCase().includes(q))&&
    (state.plan==='all'||(state.plan==='expired'?u.entitlement.plan==='free'&&dateEnd(u):u.entitlement.plan===state.plan))&&
    (state.quota==='all'||(limit(u)>0&&pct(u)>=80))&&
    (state.active==='all'||(state.active==='unknown'?!u.activity:state.active==='week'?periodData(u,7)?.active:u.activity&&!periodData(u,30)?.active)));
  const value=u=>state.sort==='name'?display(u).toLowerCase():state.sort==='quota'?limit(u)?pct(u):null:state.sort==='minutes'?periodData(u,30)?.seconds:state.sort==='created'?u.createdAt:state.sort==='auth'?u.lastAuthAt:state.sort==='expiry'?dateEnd(u):last(u);
  return list.sort((a,b)=>{const x=value(a),y=value(b);if(x==null)return y==null?0:1;if(y==null)return-1;return(typeof x==='string'?x.localeCompare(y):x-y)*(state.desc?-1:1);});
}
function tableRows() {
  const list=filtered(),pages=Math.max(1,Math.ceil(list.length/10));
  state.page=Math.min(state.page,pages);
  const rows=list.slice((state.page-1)*10,state.page*10);
  $('resultcount').textContent=list.length+' из '+data.users.length+' аккаунтов';
  $('rows').innerHTML=rows.length?rows.map(u=>'<tr><td><div class="identity"><span class="avatar t1" aria-hidden="true">'+esc(display(u).slice(0,2).toUpperCase())+'</span><div><button class="name-button" data-user="'+esc(u.accountId)+'">'+esc(display(u))+'</button><span class="idline mono">'+esc(u.accountId)+'</span>'+(u.tester?'<small class="good">Тестировщик</small>':'')+'</div></div></td><td>'+badge(u)+'</td><td>'+shortDate(dateEnd(u))+'</td><td>'+quota(u)+'</td><td>'+(last(u)?shortDate(last(u),true):'Нет данных')+'</td><td>'+shortDate(u.lastAuthAt,true)+'</td><td>'+mins(periodData(u,30)?.seconds)+'</td><td>'+shortDate(u.createdAt)+'</td><td><button class="subtle" aria-label="Открыть '+esc(display(u))+'" data-user="'+esc(u.accountId)+'">→</button></td></tr>').join(''):'<tr><td colspan="9"><div class="empty"><h3>Пользователи не найдены</h3><p class="muted">Смените запрос или фильтры.</p><button data-clear>Сбросить фильтры</button></div></td></tr>';
  $('pagination').innerHTML='<span>'+(list.length?((state.page-1)*10+1)+'–'+Math.min(state.page*10,list.length)+' из '+list.length:'0 результатов')+'</span><div class="cluster"><button id="prev" '+(state.page===1?'disabled':'')+' aria-label="Предыдущая страница">←</button><span>Страница '+state.page+' / '+pages+'</span><button id="next" '+(state.page===pages?'disabled':'')+' aria-label="Следующая страница">→</button></div>';
  for(const th of document.querySelectorAll('th[data-sort]')){const key=th.dataset.sort;th.setAttribute('aria-sort',state.sort===key?(state.desc?'descending':'ascending'):'none');th.querySelector('span').textContent=state.sort===key?(state.desc?' ↓':' ↑'):' ↕';}
}
function usersPage() {
  const users=data.users;
  return head('Пользователи','Аккаунты, подписки, расход ИИ и активность','<button class="subtle" id="export">↓ Скачать CSV'+(data.usersCursor!==null?' (загруженные)':'')+'</button>')+
  '<div class="grid stats">'+metric(data.usersCursor===null?'Всего аккаунтов':'Загружено аккаунтов',num(users.length),'Существующие аккаунты','all')+metric('Активный Pro',users.filter(u=>u.entitlement.plan==='pro').length,'Включая ручные выдачи','pro')+metric('Активный триал',users.filter(u=>u.entitlement.plan==='trial').length,'14 дней доступа','trial')+metric('Квота ≥ 80%',users.filter(u=>limit(u)&&pct(u)>=80).length,'Текущий бюджет ИИ','quota')+'</div>'+usersProgress()+
  '<section class="panel table-panel"><div class="table-head"><div class="panelhead"><h2>Все аккаунты</h2><span id="resultcount" role="status" class="muted"></span></div><div class="filters"><label class="field search">Поиск<input id="query" placeholder="Логин или ID аккаунта" value="'+esc(state.query)+'"></label>'+select('plan','Подписка',[['all','Все планы'],['pro','Pro'],['trial','Триал'],['free','Free'],['expired','Истёкшая']],state.plan)+select('active','Активность',[['all','Любая'],['week','За 7 дней'],['inactive','Нет за 30 дней'],['unknown','Нет данных']],state.active)+select('quota','Квота ИИ',[['all','Любой расход'],['high','≥ 80%']],state.quota)+'<button data-clear>Сбросить</button></div></div><p class="scrollhint muted">Прокрутите таблицу вправо →</p><div class="tablewrap" tabindex="0" role="region" aria-label="Таблица аккаунтов"><table><thead><tr>'+[['name','Пользователь'],['','План'],['expiry','Доступ до'],['quota','ИИ · единицы'],['last','Активность'],['auth','Авторизация'],['minutes','Время · 30 дн.'],['created','Регистрация'],['','']].map(([k,l])=>k?'<th scope="col" data-sort="'+k+'"><button data-order="'+k+'">'+l+'<span aria-hidden="true"></span></button></th>':'<th scope="col">'+l+'</th>').join('')+'</tr></thead><tbody id="rows"></tbody></table></div><div class="tablefoot" id="pagination"></div></section><p class="muted section-gap">Время учитывается при включённой статистике, в активном видимом приложении онлайн. Нет данных означает отсутствие телеметрии. Авторизация — последнее обновление сессии зарегистрированного устройства.</p>';
}
function usersProgress(){return data.usersCursor!==null?'<div class="notice" role="status">Загружено '+num(data.users.length)+' аккаунтов. Поиск, фильтры, показатели и CSV пока охватывают загруженные данные. <button id="load-users" '+(data.busy?'disabled':'')+'>Загрузить ещё</button> <button id="load-all-users" '+(data.busy?'disabled':'')+'>Загрузить все</button></div>':'';}
function overview(analytics=false) {
  const users=data.users,p=state.period, measured=users.filter(u=>u.activity);
  const active=days=>measured.filter(u=>periodData(u,days)?.active).length;
  const seconds=measured.reduce((s,u)=>s+(periodData(u,p)?.seconds||0),0);
  const sessionCount=measured.reduce((s,u)=>s+(periodData(u,p)?.sessions||0),0);
  const start=now()-p*DAY;
  const calendarStart=Math.floor(start/DAY)*DAY;
  const days=Array.from({length:p+1},(_,i)=>calendarStart+i*DAY);
  const activityByDay=days.map(day=>measured.filter(u=>periodDays(u,p).some(d=>d.date===day&&d.active)).length);
  const timeByDay=days.map(day=>measured.reduce((sum,u)=>sum+(periodDays(u,p).find(d=>d.date===day)?.seconds??0),0));
  const utcDate=ms=>new Intl.DateTimeFormat('ru-RU',{timeZone:'UTC',day:'numeric',month:'short',year:'numeric'}).format(ms);
  const chart=(values,unit,alt=false)=>{
    if(!measured.length)return '<div class="empty"><h3>Нет телеметрии</h3><p class="muted">Учтённые события появятся после использования приложения.</p></div>';
    const step=Math.max(1,Math.ceil(values.length/31));
    // For multi-day bins show daily peak, rather than double-counting unique accounts.
    const bins=values.filter((_,i)=>i%step===0).map((_,i)=>Math.max(...values.slice(i*step,(i+1)*step)));
    const maximum=Math.max(...bins,1);
    return '<div class="chart-scale muted">Макс. '+num(Math.max(...bins))+' '+unit+'</div><div class="chart" role="img" aria-label="'+esc(bins.join(', ')+' '+unit)+'">'+bins.map((n,i)=>'<div class="chart-col" title="'+utcDate(days[i*step])+': '+num(n)+' '+unit+'"><div class="bar '+(alt?'alt':'')+'" style="height:'+n/maximum*100+'%"></div></div>').join('')+'</div><div class="axis"><span>'+utcDate(days[0])+'</span><span>'+utcDate(days[days.length-1])+'</span></div>'+'<p class="muted">Даты UTC · скользящие '+p+' × 24 часа; крайние дни могут быть неполными.'+(step>1?' Пик за каждые '+step+' дня.':'')+'</p>';
  };
  const eventTotals=Object.entries(eventLabels).map(([key,label])=>[label,measured.reduce((n,u)=>n+periodDays(u,p).reduce((s,d)=>s+(d.events[key]??0),0),0)]).sort((a,b)=>b[1]-a[1]);
  return head(analytics?'Аналитика':'Обзор','Учёт активности по аккаунтам с доступной телеметрией',periodSelect())+usersProgress()+'<div class="grid stats">'+metric('Активные аккаунты',measured.length?active(p):'—','За '+p+' дней')+metric('Новые аккаунты',users.filter(u=>u.createdAt>=start).length,'За выбранный период')+metric('Активное время',measured.length?mins(seconds):'—','Сумма учтённого времени')+metric('Среднее за сессию',measured.length&&sessionCount?mins(Math.round(seconds/sessionCount)):'—',sessionCount+' учтённых сессий')+'</div><div class="grid layout2"><section class="panel"><h2>Динамика активности</h2>'+chart(activityByDay,'акк.')+'</section><section class="panel"><div class="panelhead"><h2>Планы сейчас</h2><button data-go="users">Все аккаунты →</button></div><div class="list">'+['pro','trial','free'].map(k=>'<div class="listrow"><button class="quiet" data-filter="'+k+'">'+({pro:'Pro',trial:'Триал',free:'Free'}[k])+'</button><strong>'+users.filter(u=>u.entitlement.plan===k).length+'</strong></div>').join('')+'</div></section><section class="panel"><h2>Время в продукте</h2>'+chart(timeByDay.map(value=>Math.floor(value/60)),'мин',true)+'</section><section class="panel"><h2>Учебные действия</h2><p class="muted">Интервалы с событиями по дням UTC (30 сек.)</p><div class="list section-gap">'+eventTotals.map(([name,n])=>'<div class="listrow"><span>'+name+'</span><strong>'+(measured.length?n:'—')+'</strong></div>').join('')+'</div></section></div><div class="grid stats section-gap">'+metric('DAU',measured.length?active(1):'—','Уникальные за 24 часа')+metric('WAU',measured.length?active(7):'—','За 7 дней')+metric('MAU',measured.length?active(30):'—','За 30 дней')+metric('Покрытие',measured.length+' / '+users.length,'Аккаунты с телеметрией')+'</div>'+(analytics?'<div class="grid layout2"><section class="panel"><h2>Активность по платформам</h2><div class="list section-gap">'+[['Web','webSeconds'],['Android','androidSeconds']].map(([name,key])=>'<div class="listrow"><span>'+name+'</span><strong>'+(measured.length?mins(measured.reduce((n,u)=>n+periodDays(u,p).reduce((s,d)=>s+d[key],0),0)):'Нет данных')+'</strong></div>').join('')+'</div><p class="muted">Активные интервалы UTC; одновременные платформы могут пересекаться.</p></section><section class="panel"><h2>Путь к Pro</h2><div class="list section-gap"><div class="listrow"><span>Начинали триал</span><strong>'+users.filter(u=>u.entitlement.trialEndsAt!=null).length+'</strong></div><div class="listrow"><span>Из них когда-либо был Pro</span><strong>'+users.filter(u=>u.entitlement.trialEndsAt!=null&&u.entitlement.paidUntil!=null).length+'</strong></div><div class="listrow"><span>Всего когда-либо Pro</span><strong>'+users.filter(u=>u.entitlement.paidUntil!=null).length+'</strong></div></div><p class="muted">Включает ручные выдачи Pro.</p></section></div>':'');
}
function profile(u) {
  const isKnown=Boolean(u.activity),p=state.period,period=periodData(u,p),sessions=u.historyPeriod===p?u.sessions:[];
  const bonus=u.supportBonus,bonusGranted=bonus&&u.entitlement.plan==='pro'&&u.entitlement.ai.limit>bonus.baseLimit;
  const authSeen=u.devices.reduce((last,d)=>Math.max(last,d.lastSeenAt||0),0)||null;
  const identity='<section class="panel"><h2>Аккаунт</h2>'+details([['ID','<span class="mono">'+esc(u.accountId)+'</span> <button class="quiet" data-copy="'+esc(u.accountId)+'">Копировать</button>'],['Логин',esc(display(u))],['Тестировщик',u.tester==null?'Общий список не настроен':u.tester?'Да':'Нет'],['Регистрация',date(u.createdAt)],['Последняя авторизация',date(authSeen,true)],['Последняя активность',date(last(u),true)],['Устройства',u.devices.length]])+'</section>';
  const ent='<section class="panel"><div class="panelhead"><h2>Подписка и ИИ</h2>'+badge(u)+'</div>'+details([['Доступ до',date(dateEnd(u),true)],['Pro до',date(u.entitlement.paidUntil,true)],['Триал до',date(u.entitlement.trialEndsAt,true)],['Сброс квоты',date(u.entitlement.ai.resetsAt,true)]])+'<div class="section-gap"><p class="muted">ИИ · использовано единиц</p>'+quota(u)+'</div>'+(u.voice?'<div class="section-gap"><p class="muted">Озвучка звонков · символы за '+(u.voice.providerCycle?'цикл провайдера':'месяц UTC')+'</p><strong>'+num(u.voice.used)+' / '+num(u.voice.limit)+'</strong><p class="muted">Сброс '+date(u.voice.resetsAt,true)+'</p></div>':'<p class="muted section-gap">Квота озвучки недоступна</p>')+'<div class="form-actions section-gap"><button class="primary" id="grant">Выдать / продлить Pro</button>'+(bonus&&u.entitlement.plan==='pro'?'<button id="bonus-btn" '+(bonusGranted?'disabled':'')+'>'+(bonusGranted?'Бонус выдан':'Выдать +'+num(bonus.credits)+' единиц')+'</button>':'')+'</div></section>';
  const history=!isKnown?'<div class="empty"><h3>Нет телеметрии</h3><p class="muted">Время и история занятий неизвестны.</p></div>':sessions.length?'<div class="timeline">'+sessions.slice(0,state.tab==='summary'?3:sessions.length).map(s=>'<article class="session"><div class="listrow"><strong>'+date(s.startedAt,true)+'</strong><span class="muted">'+mins(s.seconds)+'</span></div>'+s.events.map(e=>'<div class="event"><time>'+date(e.at,true)+'</time><span>'+esc(eventLabels[e.kind]||e.kind)+'</span></div>').join('')+(s.eventCount>s.events.length?'<p class="muted">Показано '+s.events.length+' из '+s.eventCount+' действий.</p>':'')+'</article>').join('')+'</div>':'<div class="empty"><h3>За период нет событий</h3><p class="muted">Попробуйте более длинный период.</p></div>';
  return '<button class="subtle" data-go="users">← Все пользователи</button><div class="section-gap">'+head(esc(display(u)),esc(u.accountId),'<div class="cluster">'+badge(u)+periodSelect()+'</div>')+'</div>'+note()+'<div class="grid stats">'+metric('Активное время',mins(period?.seconds),'За '+p+' дней')+metric('Сессии',isKnown?period?.sessions??0:'—','За выбранный период')+metric('Учебные дни',isKnown?period?.activityDays??0:'—','Дни с событиями')+metric('Действия',isKnown?period?.events??0:'—','Интервалы с действиями')+'</div><div class="tabs" role="group" aria-label="Данные аккаунта">'+[['summary','Обзор'],['activity','Активность'],['devices','Устройства']].map(([k,l])=>'<button data-tab="'+k+'" aria-pressed="'+(state.tab===k)+'">'+l+'</button>').join('')+'</div>'+
    (state.tab==='summary'?'<div class="grid layout2">'+identity+ent+'</div><section class="panel section-gap"><div class="panelhead"><h2>Недавняя активность</h2><button data-tab="activity">Вся история →</button></div>'+history+'</section>':state.tab==='activity'?'<section class="panel"><h2>История сессий</h2>'+history+(u.nextCursor?'<div class="section-gap"><button id="load-history" '+(data.busy?'disabled':'')+'>Загрузить ещё сессии</button> <span class="muted">Показано '+sessions.length+' из '+(period?.sessions??0)+'</span></div>':'')+'</section>':'<section class="panel"><h2>Устройства</h2><div class="list section-gap">'+(u.devices.length?u.devices.map(d=>'<div class="listrow"><div><strong>'+esc(d.deviceName||'Устройство')+'</strong><div class="muted mono">'+esc(d.deviceId)+'</div></div><span>'+date(d.lastSeenAt,true)+'</span></div>').join(''):'<span class="muted">Нет зарегистрированных устройств.</span>')+'</div><p class="muted section-gap">Последняя авторизация, включая обновление сессии.</p></section>');
}

const moscowInput=ms=>ms==null?'':new Date(ms+3*3600000).toISOString().slice(0,16);
const moscowTime=value=>Date.parse(value+':00+03:00');
const pricesFrom=form=>Object.fromEntries(plans.map(([key])=>[key,Math.round(Number(form.elements.namedItem(key).value)*100)]));
function currentPriceDraft() {
  const settings=data.billing.settings;
  return {revision:settings.revision,effectivePriceAt:data.billing.effectivePriceAt,when:'scheduled',start:'',...Object.fromEntries(plans.map(([k])=>[k,settings.regularPrices[k]/100]))};
}
function currentCampaignDraft() {
  const settings=data.billing.settings,c=settings.campaign;
  return {revision:settings.revision,effectivePriceAt:data.billing.effectivePriceAt,id:c?.id??'',title:c?.title??'',start:moscowInput(c?.startsAt),end:moscowInput(c?.endsAt),...Object.fromEntries(plans.map(([k])=>[k,c?c.prices[k]/100:'']))};
}
function comparison(from,to) {
  return '<div class="price-compare">'+plans.map(([k,l])=>'<div class="listrow"><span>Pro · '+l+'</span><strong>'+rub(from[k])+' → '+rub(to[k])+'</strong></div>').join('')+'</div>';
}
const priceInputs=draft=>plans.map(([k,l])=>'<label class="field">Pro · '+l+', ₽<input name="'+k+'" required type="number" min="0.01" max="1000000" step=".01" value="'+esc(draft[k])+'"></label>').join('');
function billing() {
  const {settings,catalog}=data.billing,pending=settings.scheduledPrices,active=catalog.campaign;
  const draft=state.priceDraft??currentPriceDraft(),sale=state.campaignDraft??currentCampaignDraft();
  const stale=d=>d.revision!==settings.revision||d.effectivePriceAt!==data.billing.effectivePriceAt;
  const stalePrice=stale(draft),staleSale=stale(sale);
  const history=(settings.priceHistory??[]).slice(0,4);
  const effective=at=>settings.campaign&&settings.campaign.startsAt<=at&&at<settings.campaign.endsAt?settings.campaign.prices:pending&&pending.startsAt<=at?pending.prices:settings.regularPrices;
  return head('Подписки и акции','Обычные цены, будущие изменения и скидочные кампании')+note()+
    '<div class="grid stats price-stats">'+plans.map(([k,label])=>{const p=catalog.plans.find(item=>item.code===k);return '<article class="card"><div class="metric-title">Pro · '+label+'</div><div class="metric-value">'+rub(settings.regularPrices[k])+'</div><div class="metric-note">'+(active?'Сейчас покупка '+rub(p.priceKopecks)+' по акции':'Текущая цена покупки')+'</div>'+(pending?'<div class="price-next">С '+date(pending.startsAt,true)+' · '+rub(pending.prices[k])+'</div>':'')+'</article>';}).join('')+'</div>'+
    '<div class="grid layout2"><section class="panel"><div class="panelhead"><div><h2>Изменить обычные цены</h2><p class="muted">Новые покупки и продления Pro</p></div></div>'+
    (stalePrice?'<div class="notice" role="alert">Цены изменились на сервере. Сбросьте черновик перед повтором.</div>':'')+
    '<form id="price-form" class="formgrid">'+priceInputs(draft)+'<fieldset class="wide"><legend>Когда вступит в силу</legend><div class="radios"><label><input type="radio" name="when" value="now" '+(draft.when==='now'?'checked':'')+'> Сразу после подтверждения</label><label><input type="radio" name="when" value="scheduled" '+(draft.when==='scheduled'?'checked':'')+'> В назначенное время</label></div><label class="field section-gap" id="price-date-field" '+(draft.when==='now'?'hidden':'')+'>Дата и время (МСК)<input type="datetime-local" name="start" value="'+esc(draft.start)+'" '+(draft.when==='scheduled'?'required':'disabled')+'></label></fieldset><p class="muted wide">Созданные заказы сохранят сумму, оплаченные периоды Pro — срок. Пока действует акция, покупатель увидит скидочную цену.</p><div class="form-actions wide"><button class="primary" type="submit" '+(stalePrice?'disabled':'')+'>Проверить изменение</button><button type="button" id="reset-prices">Сбросить черновик</button></div><p id="price-error" role="alert" class="err wide"></p></form></section>'+
    '<section class="panel"><h2>Расписание цен</h2><div class="section-gap">'+(pending?'<div class="confirmation"><strong>Новые цены запланированы</strong><p class="muted">'+date(pending.startsAt,true)+'</p>'+comparison(settings.regularPrices,pending.prices)+'<p class="muted">Цена покупки в момент смены: '+plans.map(([k])=>rub(effective(pending.startsAt)[k])).join(' / ')+'</p><div class="form-actions"><button id="edit-prices">Изменить расписание</button><button id="cancel-prices">Отменить изменение</button></div></div>':'<p class="muted">Нет запланированных изменений.</p>')+'</div>'+(history.length?'<h3 class="section-gap">Последние изменения</h3><div class="list section-gap">'+history.map(item=>'<div class="listrow"><div><strong>'+({regular:'Цены изменены',scheduled:'Изменение запланировано',cancelled:'Расписание отменено'}[item.kind])+'</strong><div class="muted">'+(item.prices?plans.map(([k])=>rub(item.prices[k])).join(' / '):'')+'</div></div><span class="muted">'+date(item.at,true)+'</span></div>').join('')+'</div>':'')+'</section></div>'+
    '<section class="panel section-gap"><div class="panelhead"><div><h2>Скидочная кампания</h2><p class="muted">'+(settings.campaign?esc(settings.campaign.title)+' · '+(active?'Активна':settings.campaign.startsAt>catalog.serverTime?'Запланирована':'Завершена'):'Акция выключена')+'</p></div><span class="muted">Ревизия '+settings.revision+' · МСК</span></div>'+
    (staleSale?'<div class="notice" role="alert">Каталог изменился. Сбросьте черновик перед повтором.</div>':'')+
    '<form id="campaign-form" class="formgrid">'+[['id','ID кампании','text','maxlength="60"'],['title','Название','text','maxlength="80"'],['start','Начало (МСК)','datetime-local',''],['end','Окончание (не включительно)','datetime-local','']].map(([k,l,t,a])=>'<label class="field">'+l+'<input required name="'+k+'" type="'+t+'" '+a+' value="'+esc(sale[k])+'"></label>').join('')+priceInputs(sale)+'<p class="muted wide">Скидка должна быть ниже обычной цены в каждый момент действия акции.</p><div class="form-actions wide"><button class="primary" type="submit" '+(staleSale?'disabled':'')+'>Сохранить расписание</button><button type="button" id="disable-sale" '+(!settings.campaign?'disabled':'')+'>Отключить акцию</button><button type="button" id="reset-sale">Сбросить черновик</button></div><p id="sale-error" role="alert" class="err wide"></p></form></section>';
}
function updateBilling(button,body,what) {
  void mutate(button,()=>api('billing',body),result=>{
    setBilling(result);
    if(what==='price')state.priceDraft=null;
    else state.campaignDraft=null;
    state.note=what==='price'?'Цены сохранены.':'Расписание акции сохранено.';
  });
}
function savePrices(form) {
  const {settings,effectivePriceAt}=data.billing, values=pricesFrom(form), when=form.elements.namedItem('when').value;
  if(state.priceDraft&&(state.priceDraft.revision!==settings.revision||state.priceDraft.effectivePriceAt!==effectivePriceAt))return;
  const start=when==='scheduled'?moscowTime(form.elements.namedItem('start').value):Date.now();
  if(!Number.isFinite(start)||(when==='scheduled'&&start<=Date.now())){$('price-error').textContent='Выберите время в будущем.';return;}
  const before=settings.regularPrices;
  const sale=settings.campaign&&settings.campaign.startsAt<=start&&start<settings.campaign.endsAt?settings.campaign.prices:null;
  const pricing=when==='scheduled'?{scheduledPrices:{startsAt:start,prices:values}}:{regularPrices:values};
  modal(when==='scheduled'?'Запланировать новые цены?':'Применить новые цены?',comparison(before,values)+'<p><strong>'+date(start,true)+' МСК</strong></p><p>Цена покупки: '+plans.map(([k])=>rub((sale??values)[k])).join(' / ')+(sale?' (акция).':'.')+'</p><p class="muted">Изменение касается новых заказов.'+(when==='scheduled'&&settings.scheduledPrices?' Прежнее расписание будет заменено.':'')+'</p>',when==='scheduled'?'Запланировать':'Применить',button=>{
    updateBilling(button,{revision:settings.revision,campaign:settings.campaign,expectedEffectivePriceAt:effectivePriceAt,...pricing},'price');
  });
}
function saveSale(form) {
  const {settings,effectivePriceAt}=data.billing, fields=Object.fromEntries(new FormData(form));
  if(state.campaignDraft&&(state.campaignDraft.revision!==settings.revision||state.campaignDraft.effectivePriceAt!==effectivePriceAt))return;
  const campaign={id:fields.id.trim(),title:fields.title.trim(),startsAt:moscowTime(fields.start),endsAt:moscowTime(fields.end),prices:pricesFrom(form)};
  if(!/^[a-z0-9-]{1,60}$/.test(campaign.id)||!campaign.title||!(campaign.endsAt>campaign.startsAt)){$('sale-error').textContent='Проверьте ID, название и период акции.';return;}
  modal('Сохранить расписание акции?','<p>'+esc(campaign.title)+'</p><p>'+date(campaign.startsAt,true)+' — '+date(campaign.endsAt,true)+'</p><p>'+plans.map(([k])=>rub(campaign.prices[k])).join(' / ')+'</p>','Сохранить',button=>updateBilling(button,{revision:settings.revision,expectedEffectivePriceAt:effectivePriceAt,campaign},'sale'));
}
function features() {
  const roster=data.roster, feature=data.features.find(item=>item.key===state.feature);
  const draft=state.featureDraft??{...feature.settings}, rosterDraft=state.rosterDraft??{revision:roster.revision,ids:[...roster.accountIds]};
  const staleRoster=rosterDraft.revision!==roster.revision,staleFeature=draft.revision!==feature.settings.revision;
  const testing=data.features.filter(item=>item.settings.mode==='testing');
  return head('Функции и тестирование','Общий список участников тестирования и режимы запуска функций')+note()+
  (!roster.configured?'<div class="notice"><strong>Общий список ещё не активирован.</strong> Предложен объединённый список прежних тестировщиков. После сохранения его участники получат доступ ко всем тестовым функциям. Проверьте состав.</div>':'')+
  '<section class="panel"><div class="panelhead"><div><h2>Тестировщики</h2><p class="muted">Доступ ко всем функциям в режиме «Тестирование».</p></div><span class="badge pro">'+roster.accountIds.length+(roster.configured?' в сохранённом списке':' в прежних списках')+'</span></div>'+
  (staleRoster?'<div class="notice" role="alert">Список изменился. Сбросьте черновик перед повтором.</div>':'')+
  '<div class="grid layout2"><div><div class="cluster"><label class="field search">ID или логин тестировщика<input id="tester" placeholder="Логин или полный ID"></label><button id="add-tester">Добавить</button></div><p class="err" id="tester-error" role="alert"></p><div class="list section-gap">'+
  (rosterDraft.ids.length?rosterDraft.ids.map(id=>{const u=rosterDraft.members?.find(u=>u.accountId===id)||roster.members.find(u=>u.accountId===id)||(data.users||[]).find(u=>u.accountId===id);return '<div class="listrow"><div><strong>'+esc(u?display(u):'Аккаунт недоступен')+'</strong><span class="idline mono">'+esc(id)+'</span></div><button data-remove-tester="'+esc(id)+'" aria-label="Удалить '+esc(u?display(u):id)+'">Удалить</button></div>';}).join(''):'<p class="muted">Список пуст.</p>')+'</div><div class="form-actions"><button class="primary" id="save-testers" '+(staleRoster||roster.configured&&JSON.stringify(rosterDraft.ids)===JSON.stringify(roster.accountIds)?'disabled':'')+'>'+(roster.configured?'Сохранить список':'Активировать общий список')+'</button><button id="reset-testers">Сбросить список</button></div></div><section class="panel"><h3>Тестовые функции</h3><div class="list section-gap">'+(testing.length?testing.map(item=>'<div class="listrow"><span>'+featureLabels[item.key]+'</span><span class="badge trial">'+(item.ready?'Тестирование':'Не готова')+'</span></div>').join(''):'<p class="muted">Нет функций в режиме тестирования.</p>')+'</div><p class="muted section-gap">Общий список действует и для будущих функций в режиме тестирования.</p></section></div></section>'+
  '<div class="grid layout2 section-gap"><section class="panel"><div class="panelhead"><h2>Режимы функций</h2><span class="muted">Ревизия '+feature.settings.revision+'</span></div>'+select('feature','Функция',Object.entries(featureLabels),state.feature)+'<div class="section-gap"><strong>Сохранено: '+modes[feature.settings.mode]+'</strong>'+(!feature.ready?'<p class="err">Функция не настроена на сервере.</p>':'')+'</div>'+
  (staleFeature?'<p class="err">Режим изменился. Сбросьте черновик.</p>':'')+
  '<fieldset class="section-gap"><legend>Режим после сохранения</legend><div class="radios">'+[['off','Выключена'],['testing','Все тестировщики'],['public','Открыта всем, включая гостей']].map(([k,l])=>'<label><input type="radio" name="mode" value="'+k+'" '+(draft.mode===k?'checked':'')+'>'+l+'</label>').join('')+'</div></fieldset><label class="cluster section-gap"><input type="checkbox" id="android" '+(draft.androidEnabled?'checked':'')+'> Также открыть на Android</label><div class="form-actions"><button class="primary" id="save-feature" '+(staleFeature||draft.mode==='testing'&&!roster.configured||draft.mode===feature.settings.mode&&draft.androidEnabled===feature.settings.androidEnabled?'disabled':'')+'>Сохранить изменения</button><button id="reset-feature">Сбросить черновик</button></div></section><section class="panel"><h2>Предпросмотр доступа</h2><p class="section-gap" id="audience">'+(!feature.ready&&draft.mode!=='off'?'После готовности сервера: ':'')+(draft.mode==='off'?'Доступ закрыт для всех.':draft.mode==='public'?'Доступ всем, включая гостей.':roster.configured?'Доступ '+roster.accountIds.length+' тестировщикам из общего списка.':'Сначала активируйте общий список.')+(draft.mode==='off'?'':draft.androidEnabled?' Сайт и Android.':' Только сайт.')+'</p><p class="muted">Режим применяется после сохранения.</p></section></div>';
}
function render() {
  nav();
  if($('dialog')?.open&&$('dialog-ok'))$('dialog-ok').disabled=data.busy;
  const error=data.error?'<div class="notice" role="alert">'+esc(data.error)+(token?' <button id="retry">Обновить данные</button>':'')+'</div>':'';
  if(!token){
    $('main').innerHTML='<section class="panel login"><h1>Вход в админку</h1><p class="muted section-gap">Введите токен администратора этого API.</p>'+error+'<form id="login-form"><label class="field">Токен администратора<input id="tok" type="password" required autocomplete="off"></label><button class="primary" type="submit">Войти</button></form></section>';return;
  }
  const page=view(),who=selectedId();
  const ready=page==='billing'?data.billing:page==='features'?data.features&&data.roster:who?data.profile?.accountId===who&&data.profile.historyPeriod===state.period:data.users;
  if(!ready){$('main').innerHTML=head(labels[page],'')+error+(data.busy?'<div class="panel loading" role="status">Загрузка…</div>':'<button id="retry">Повторить</button>');return;}
  $('main').innerHTML=error+(page==='users'?(who?profile(data.profile):usersPage()):page==='billing'?billing():page==='features'?features():overview(page==='analytics'));
  if($('rows'))tableRows();
  if(data.busy) $('main').querySelectorAll('button.primary, #grant, #bonus-btn, #disable-sale, #cancel-prices').forEach(button=>button.disabled=true);
}
function go(page,filter) {
  if(filter){Object.assign(state,{query:'',plan:filter==='quota'?'all':filter,active:'all',quota:filter==='quota'?'high':'all',page:1});}
  if(location.hash==='#'+page){render();void loadPage();}else location.hash=page;
}
function exportCsv() {
  const csvCell=value=>{let text=String(value??'');if(/^(?:\s*[=+@-]|[\t\r\n])/.test(text))text="'"+text;return '"'+text.replaceAll('"','""')+'"';};
  const rows=[['Логин','ID','План','Доступ до','ИИ использовано','ИИ лимит','Последняя активность','Последняя авторизация','Активные секунды 30 дней','Регистрация'],...filtered().map(u=>[u.login,u.accountId,u.entitlement.plan,dateEnd(u)?date(dateEnd(u),true):'',limit(u)?used(u):'',limit(u)||'',last(u)?date(last(u),true):'',u.lastAuthAt?date(u.lastAuthAt,true):'',periodData(u,30)?.seconds,date(u.createdAt)])];
  const blob=new Blob(['\ufeff'+rows.map(row=>row.map(csvCell).join(';')).join('\n')],{type:'text/csv;charset=utf-8'});
  const link=document.createElement('a');link.href=URL.createObjectURL(blob);link.download=data.usersCursor!==null?'dayenglish-users-partial.csv':'dayenglish-users.csv';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);
}
function clearFilters(){Object.assign(state,{query:'',plan:'all',quota:'all',active:'all',page:1});render();$('query')?.focus();}
function grantBonus(){
  const u=data.profile;
  if(!u?.supportBonus)return;
  modal('Выдать бонус ИИ?','<p><strong>'+esc(display(u))+'</strong></p><p>Лимит текущего периода увеличится на '+num(u.supportBonus.credits)+' единиц. Один бонус на период Pro.</p>','Выдать бонус',button=>void mutate(button,()=>api('ai-bonus',{accountId:u.accountId}),result=>{
    data.profile={...u,entitlement:result.entitlement};
    if(data.users)data.users=data.users.map(item=>item.accountId===u.accountId?{...item,entitlement:result.entitlement}:item);
    state.note='Бонус ИИ выдан.';
  }));
}
function grant(){
  const u=data.profile,base=Math.max(Date.now(),u.entitlement.paidUntil??0);
  modal('Выдать / продлить Pro','<p><strong>'+esc(display(u))+'</strong><br><span class="mono">'+esc(u.accountId)+'</span></p><label class="field">Количество дней<input id="days" type="number" min="1" max="400" required value="30"></label><div class="confirmation">Pro будет действовать до <strong id="newdate">'+date(base+30*DAY,true)+'</strong></div><p class="muted">Дни добавляются к текущему сроку. Выдача необратима.</p>','Подтвердить выдачу',button=>{
    const days=Number($('days').value);
    if(!$('days').reportValidity()||!Number.isSafeInteger(days))return false;
    void mutate(button,()=>api('grant',{accountId:u.accountId,days,expectedPaidUntil:u.entitlement.paidUntil??null}),result=>{
      data.profile={...u,entitlement:result.entitlement};
      if(data.users)data.users=data.users.map(item=>item.accountId===u.accountId?{...item,entitlement:result.entitlement}:item);
      state.note='Pro выдан до '+date(result.entitlement.paidUntil,true)+'.';
    });
  });
  $('days').oninput=()=>{$('newdate').textContent=$('days').validity.valid?date(base+Number($('days').value)*DAY,true):'—';};
}
document.addEventListener('click',event=>{
  const b=event.target.closest('button');if(!b||b.disabled)return;
  const d=b.dataset;
  if(d.go){state.note='';go(d.go);return;}
  if(d.filter){go('users',d.filter);return;}
  if(d.user){state.tab='summary';state.note='';data.profile=null;state.returnUser=d.user;go('users/'+encodeURIComponent(d.user));return;}
  if(d.order){state.desc=state.sort===d.order?!state.desc:d.order!=='name';state.sort=d.order;state.page=1;tableRows();return;}
  if('clear' in d){clearFilters();return;}
  if(d.tab){state.tab=d.tab;render();document.querySelector('[data-tab="'+d.tab+'"]')?.focus();return;}
  if(d.copy){void navigator.clipboard?.writeText(d.copy).then(()=>say('ID скопирован')).catch(()=>say('Не удалось скопировать ID'));return;}
  if(d.removeTester){
    state.rosterDraft??={revision:data.roster.revision,ids:[...data.roster.accountIds]};
    state.rosterDraft.ids=state.rosterDraft.ids.filter(id=>id!==d.removeTester);render();$('tester')?.focus();return;
  }
  switch(b.id){
    case 'retry':if(!selectedId()&&['users','analytics','overview'].includes(view())&&data.users&&data.usersCursor!==null)void loadMoreUsers();else void loadPage(true);break;
    case 'refresh':void loadPage(true);break;
    case 'load-users':void loadMoreUsers();break;
    case 'load-all-users':void loadMoreUsers(true);break;
    case 'load-history':void loadMoreHistory();break;
    case 'lock':resetAuth();$('dialog').close();render();break;
    case 'prev':state.page--;tableRows();($('prev').disabled?$('next'):$('prev')).focus();break;
    case 'next':state.page++;tableRows();($('next').disabled?$('prev'):$('next')).focus();break;
    case 'export':exportCsv();break;
    case 'grant':grant();break;
    case 'bonus-btn':grantBonus();break;
    case 'reset-prices':state.priceDraft=null;render();break;
    case 'edit-prices':{
      const settings=data.billing.settings;
      state.priceDraft={revision:settings.revision,effectivePriceAt:data.billing.effectivePriceAt,when:'scheduled',start:moscowInput(settings.scheduledPrices.startsAt),...Object.fromEntries(plans.map(([k])=>[k,settings.scheduledPrices.prices[k]/100]))};render();break;
    }
    case 'cancel-prices':{
      const {settings,effectivePriceAt}=data.billing;
      modal('Отменить запланированные цены?','<p>Текущие обычные цены продолжат действовать.</p>','Отменить расписание',button=>updateBilling(button,{revision:settings.revision,campaign:settings.campaign,expectedEffectivePriceAt:effectivePriceAt,scheduledPrices:null},'price'));break;
    }
    case 'disable-sale':{
      const {settings,effectivePriceAt}=data.billing;
      modal('Отключить акцию?','<p>Для новых заказов будут действовать актуальные обычные цены.</p>','Отключить',button=>updateBilling(button,{revision:settings.revision,expectedEffectivePriceAt:effectivePriceAt,campaign:null},'sale'));break;
    }
    case 'reset-sale':state.campaignDraft=null;render();break;
    case 'add-tester':{
      const query=$('tester').value.trim(),captured=generation;
      if(!query)return;
      b.disabled=true;
      void api('accounts/lookup?query='+encodeURIComponent(query)).then(u=>{
        if(captured!==generation||view()!=='features')return;
        state.rosterDraft??={revision:data.roster.revision,ids:[...data.roster.accountIds]};
        if(state.rosterDraft.ids.includes(u.accountId)){$('tester-error').textContent='Аккаунт уже в списке.';return;}
        state.rosterDraft.ids.push(u.accountId);(state.rosterDraft.members??=[]).push(u);render();$('tester').focus();
      }).catch(error=>{if(captured===generation&&$('tester-error'))$('tester-error').textContent=errorText(error);}).finally(()=>{b.disabled=false;});break;
    }
    case 'reset-testers':state.rosterDraft=null;render();break;
    case 'save-testers':{
      const roster=data.roster,draft=state.rosterDraft??{revision:roster.revision,ids:[...roster.accountIds]};
      modal(roster.configured?'Обновить общий список?':'Активировать общий список?','<p>Участников: '+roster.accountIds.length+' → '+draft.ids.length+'. Изменение затронет все текущие и будущие функции в режиме тестирования.</p>','Сохранить список',button=>void mutate(button,()=>api('testers',{expectedRevision:draft.revision,accountIds:draft.ids}),result=>{
        data.roster=result;state.rosterDraft=null;if(data.users)data.users=data.users.map(u=>({...u,tester:result.accountIds.includes(u.accountId)}));state.note='Общий список сохранён.';
      }));break;
    }
    case 'reset-feature':state.featureDraft=null;render();break;
    case 'save-feature':{
      const draft=state.featureDraft??data.features.find(item=>item.key===state.feature).settings,key=state.feature;
      modal('Применить режим функции?','<p>'+esc(featureLabels[key])+': '+esc($('audience').textContent)+'</p>','Сохранить',button=>void mutate(button,()=>api('features/'+key,{
        expectedRevision:draft.revision,mode:draft.mode,androidEnabled:draft.androidEnabled,testAccountIds:data.roster.configured?[]:draft.testAccountIds,
      }),result=>{data.features=data.features.map(item=>item.key===key?result:item);state.featureDraft=null;state.note='Настройки функции сохранены.';}));break;
    }
  }
});
document.addEventListener('input',event=>{
  const t=event.target;
  if(t.id==='query'){state.query=t.value;state.page=1;tableRows();return;}
  const price=t.closest('#price-form'),campaign=t.closest('#campaign-form');
  if(price)state.priceDraft={...(state.priceDraft??currentPriceDraft()),...Object.fromEntries(new FormData(price))};
  if(campaign)state.campaignDraft={...(state.campaignDraft??currentCampaignDraft()),...Object.fromEntries(new FormData(campaign))};
});
document.addEventListener('change',event=>{
  const t=event.target;
  if(['plan','active','quota'].includes(t.id)){state[t.id]=t.value;state.page=1;tableRows();return;}
  if(t.id==='period'){state.period=Number(t.value);render();if(selectedId())void loadPage();$('period')?.focus();return;}
  if(t.name==='when'&&t.closest('#price-form')){
    const field=$('price-date-field'),input=field.querySelector('input'),scheduled=t.value==='scheduled';field.hidden=!scheduled;input.disabled=!scheduled;input.required=scheduled;
    state.priceDraft={...(state.priceDraft??currentPriceDraft()),when:t.value,start:input.value};return;
  }
  if(t.id==='feature'){
    if(state.featureDraft&&!confirm('Переключить функцию и сбросить черновик?')){t.value=state.feature;return;}
    state.feature=t.value;state.featureDraft=null;render();$('feature')?.focus();return;
  }
  if(t.name==='mode'||t.id==='android'){
    state.featureDraft??={...data.features.find(item=>item.key===state.feature).settings};
    if(t.name==='mode')state.featureDraft.mode=t.value;else state.featureDraft.androidEnabled=t.checked;
    render();(t.id==='android'?$('android'):document.querySelector('input[name=mode]:checked'))?.focus();
  }
});
document.addEventListener('submit',event=>{
  const form=event.target;
  if(form.matches('#login-form')){
    event.preventDefault();const next=$('tok').value.trim();if(!next)return;resetAuth();token=next;try { sessionStorage.setItem(TOKEN_KEY,token); } catch {} void loadPage(true);return;
  }
  if(form.matches('#price-form')){event.preventDefault();savePrices(form);}
  if(form.matches('#campaign-form')){event.preventDefault();saveSale(form);}
});
window.addEventListener('hashchange',()=>{
  state.note='';data.error='';
  render();void loadPage(view()==='billing');
  if(view()==='users'&&!selectedId()&&state.returnUser){
    const id=state.returnUser;state.returnUser=null;
    const row=[...document.querySelectorAll('.name-button')].find(button=>button.dataset.user===id);
    if(row){row.focus();return;}
  }
  $('main').focus();
});
document.querySelector('.skip').addEventListener('click',event=>{event.preventDefault();$('main').focus();});
if(!location.hash)history.replaceState(null,'','#users');
render();
const refreshBilling=()=>{if(token&&view()==='billing'&&document.visibilityState==='visible'&&Date.now()>=billingDeadline)void loadPage(true);};
window.addEventListener('focus',refreshBilling);
document.addEventListener('visibilitychange',refreshBilling);
if(token)void loadPage();
`;
