import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM,VirtualConsole} from 'jsdom';
import {readFile} from 'node:fs/promises';
import {createHash,webcrypto} from 'node:crypto';
import worker from '../worker.js';
import {environment,legacyAccount} from './helpers.mjs';
const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
const sources=await Promise.all(['data-model.js','sync-queue.js','data-store.js','addresses.js','service-archive.js','reminders.js','monthly-tasks.js','meter-readings.js','providers.js','consumption-insights.js','pwa-updates.js','push-client.js','onboarding-ui.js','export-tools.js','record-card.js','app.js','provider-mail-ui.js','account-tools.js','meter-replacement-ui.js'].map(p=>readFile(new URL('../'+p,import.meta.url),'utf8')));
const password='test-password',hash=createHash('sha256').update(password).digest('hex');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
test('reminder link selects only an owned active address and is consumed once',async()=>{
 const legacy=legacyAccount(hash);legacy.addresses.push({...structuredClone(legacy.addresses[0]),id:'office',name:'Офіс'});
 const {env}=environment({anna:legacy}),p=await page(env,{},false,'/index.html?address=office#calc');
 try{await p.w.performLogin('anna',password,false);assert.equal(p.w.document.getElementById('currentAddressDisplay').textContent,'Офіс');assert.equal(p.w.location.search,'');assert.equal(p.w.document.querySelector('.tab-active').id,'tabCalc');p.w.selectAddress('default');assert.notEqual(p.w.document.getElementById('currentAddressDisplay').textContent,'Офіс');assert.deepEqual(p.errors,[]);}finally{p.close();}
 const other=await page(env,{},false,'/index.html?address=not-my-address#calc');try{await other.w.performLogin('anna',password,false);assert.notEqual(other.w.document.getElementById('currentAddressDisplay').textContent,'Офіс');assert.equal(other.w.location.search,'');assert.deepEqual(other.errors,[]);}finally{other.close();}
});
test('targeted reminders choose a saved letter or the exact service field and keep account history',async()=>{
 const legacy=legacyAccount(hash),[home]=legacy.addresses;
 home.records[0]._filled={water:true};
 home.records[0].wPrev=267;
 home.records[0].wCur=280;
 legacy.accountSettings={...legacy.accountSettings,providerCards:{'address:home':{'service:water':{email:'water@example.org'}}}};
 const office={...structuredClone(home),id:'office',name:'Офіс',prefs:{...home.prefs,showGas:true},records:[]};
 legacy.addresses.push(office);
 const {env}=environment({anna:legacy});
 const p=await page(env,{},false,'/index.html?address=home&reminder=water&month=2026-08#calc');
 try{
  await p.w.performLogin('anna',password,false);
  const d=p.w.document;
  assert.ok(d.getElementById('providerEmailDialog').hasAttribute('open'));
  assert.match(d.getElementById('providerEmailBodyText').value,/280.*267.*13/);
  assert.equal(p.w.location.search+p.w.location.hash,'');
  d.getElementById('providerEmailClose').click();
  p.w.history.replaceState(null,'','/index.html?address=office&reminder=gas&month=2026-07#calc');
  p.w.launchTabFromLocation();
  assert.equal(d.getElementById('currentAddressDisplay').textContent,'Офіс');
  assert.equal(d.getElementById('monthInput').value,'2026-07');
  assert.equal(d.activeElement.id,'gCur');
  assert.equal(p.w.location.search+p.w.location.hash,'');
  const stored=JSON.parse(p.storage()['komynalka_account_v1:anna']).local;
  assert.deepEqual(stored.addresses.map(address=>address.records),[home.records,[]]);
  assert.deepEqual(p.errors,[]);
 }finally{p.close();}
});
async function page(env,stored={},offline=false,suffix="",fetchFault=null,googleSetup=null,extraSource=""){
  const errors=[],navigations=[];const console=new VirtualConsole();console.on('jsdomError',e=>{if(e.message.includes('navigation'))navigations.push(e.message);else errors.push(e.message);});
  const dom=new JSDOM(html,{url:'https://komynalka.vercel.app'+suffix,runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:console});const w=dom.window;
  w.TextEncoder=TextEncoder;w.TextDecoder=TextDecoder;Object.defineProperty(w,'crypto',{value:webcrypto});Object.defineProperty(w.navigator,'onLine',{value:!offline,configurable:true});
  w.matchMedia=()=>({matches:false,addEventListener(){}});w.IntersectionObserver=class{observe(){}disconnect(){}};
  w.confirm=()=>true;w.prompt=()=>null;w.HTMLElement.prototype.scrollTo=()=>{};
  w.HTMLCanvasElement.prototype.getContext=()=>new Proxy({measureText:text=>({width:String(text).length*8}),createLinearGradient:()=>({addColorStop(){}}),createRadialGradient:()=>({addColorStop(){}})}, {get(target,key){return key in target?target[key]:(()=>{});},set(target,key,value){target[key]=value;return true;}});
  Object.defineProperty(w.HTMLElement.prototype,'offsetParent',{get(){return this.closest('.hidden')||this.style.display==='none'?null:w.document.body;}});
  w.requestAnimationFrame=cb=>w.setTimeout(()=>cb(w.performance.now()+500),0);
  w.initAI=()=>{};
  const auth={currentUser:null,onAuthStateChanged(cb){w.setTimeout(()=>cb(null),0);return()=>{};},signOut:async()=>{}};
  w.firebase={initializeApp(){},auth:()=>auth};w.firebase.auth.GoogleAuthProvider=class{};
  const originalFetch=(url,options)=>worker.fetch(new Request(url,options),env);
  w.fetch=async(url,options={})=>{if(offline||fetchFault==='reject')throw new TypeError('fetch failed');if(typeof fetchFault==='function')return fetchFault(url,options,originalFetch);if(typeof fetchFault==='number')return new Response('Test server unavailable',{status:fetchFault});if(fetchFault==='invalid-json')return new Response('invalid server response');return originalFetch(url,options);};
  for(const [key,value] of Object.entries(stored))w.localStorage.setItem(key,value);
  if(googleSetup)googleSetup(w,auth);
  w.eval(sources.join('\n')+'\n'+extraSource+'\nwindow.__disposeTestPage=()=>{activeStore=null;activeDrain=null;authAttempt++;};window.__interruptUpdateCheck=(mode)=>{pendingServiceWorker={state:"installed"};updateManager={check:async()=>Boolean(mode),current:()=>mode==="missing"?null:{state:"installed",postMessage(){throw new Error("test transport error");}}};showUpdateBanner();};');
  await delay(30);
  return {w,errors,navigations,close:()=>{
    // Browser navigation discards callbacks from the old document. JSDOM.close()
    // keeps native fetch promises alive, so detach their account before teardown.
    w.__disposeTestPage();dom.window.close();
  },storage:()=>Object.fromEntries(Array.from({length:w.localStorage.length},(_,i)=>{const key=w.localStorage.key(i);return[key,w.localStorage.getItem(key)];}))};
}
test('actual app login preserves history, account totals and additional legacy fields',async()=>{const legacy=legacyAccount(hash),{env}=environment({anna:legacy});const p=await page(env);try{await p.w.performLogin('anna',password,false);await delay(30);assert.equal(p.w.document.getElementById('appScreen').classList.contains('hidden'),false,p.w.document.getElementById('authError').textContent);const data=JSON.parse(p.w.localStorage.getItem('komynalka_account_v1:anna'));assert.equal(data.local.addresses[0].records[0].total,151.9);assert.equal(data.local.addresses[0].records[0].paidAmount,50);assert.equal(data.local.addresses[0].records[0].customField,'preserve');assert.deepEqual(p.errors,[]);}finally{p.close();}});
test('control gained during initial SW registration reloads only for a subsequent controller',async()=>{
  const {env}=environment({anna:legacyAccount(hash)}),p=await page(env);
  try{
    await p.w.performLogin('anna',password,false);
    const sw=new p.w.EventTarget(),registration=new p.w.EventTarget(),firstController={};
    registration.waiting=null;registration.update=async()=>{};
    sw.controller=null;sw.register=async()=>{sw.controller=firstController;return registration;};
    Object.defineProperty(p.w.navigator,'serviceWorker',{configurable:true,value:sw});
    await p.w.registerServiceWorker();
    sw.dispatchEvent(new p.w.Event('controllerchange'));assert.equal(p.navigations.length,0,'Initial activation must not reload');
    sw.controller={};sw.dispatchEvent(new p.w.Event('controllerchange'));assert.equal(p.navigations.length,1,'Subsequent activation must reload');
    assert.deepEqual(p.errors,[]);
  }finally{p.close();}
});
test('an interrupted update check leaves the update button usable',async()=>{
  const {env}=environment({anna:legacyAccount(hash)}),p=await page(env);
  try{
    p.w.__interruptUpdateCheck();
    const button=p.w.document.getElementById('applyUpdateBtn');button.click();await delay(10);
    assert.equal(button.disabled,false);assert.equal(p.navigations.length,0);assert.deepEqual(p.errors,[]);
  }finally{p.close();}
});
test('a disappearing update candidate or failed message transport cannot lock the update button',async()=>{
 for(const mode of ['missing','transport']){const {env}=environment({anna:legacyAccount(hash)}),p=await page(env);try{p.w.__interruptUpdateCheck(mode);const button=p.w.document.getElementById('applyUpdateBtn');button.click();await delay(10);assert.equal(button.disabled,false,mode);assert.equal(p.navigations.length,0);assert.deepEqual(p.errors,[]);}finally{p.close();}}
});
test('an unknown previous reading cannot charge from zero; explicit zero is accepted',async()=>{
  const legacy=legacyAccount(hash),{env}=environment({anna:legacy}),p=await page(env);
  try{
    await p.w.performLogin('anna',password,false);const d=p.w.document,month=d.getElementById('monthInput');
    month.value='2026-12';month.dispatchEvent(new p.w.Event('change',{bubbles:true}));
    const previous=d.getElementById('wPrev'),current=d.getElementById('wCur');assert.equal(previous.value,'');
    current.value='2';current.dispatchEvent(new p.w.Event('input',{bubbles:true}));p.w.calculatePreview();
    assert.equal(d.getElementById('submitFormBtn').disabled,true);assert.equal(d.getElementById('entryReviewTotal').textContent,'—');assert.match(d.getElementById('entryReviewStatus').textContent,/попередній/);assert.equal(d.getElementById('waterCostDisplay').textContent,'—');assert.equal(d.getElementById('blockWaterState').textContent,'Перевірте показники');
    d.getElementById('jumpToReview').click();assert.equal(d.activeElement.id,'wPrev');
    d.getElementById('utilityForm').dispatchEvent(new p.w.Event('submit',{bubbles:true,cancelable:true}));
    assert.deepEqual(JSON.parse(p.storage()['komynalka_account_v1:anna']).local.addresses[0].records,legacy.addresses[0].records);
    previous.value='0';previous.dispatchEvent(new p.w.Event('input',{bubbles:true}));p.w.calculatePreview();assert.equal(d.getElementById('submitFormBtn').disabled,false);
    d.getElementById('utilityForm').dispatchEvent(new p.w.Event('submit',{bubbles:true,cancelable:true}));
    const saved=JSON.parse(p.storage()['komynalka_account_v1:anna']).local.addresses[0].records.find(r=>r.month==='2026-12');assert.equal(saved.total,198);assert.equal(saved._enteredPrevious.wPrev,true);await p.w.flushSync();assert.deepEqual(p.errors,[]);
  }finally{p.close();}
});
test('zero tariffs survive template, save and offline reopening; negative tariffs cannot replace them',async()=>{
  const legacy=legacyAccount(hash);legacy.addresses[0].tariffs.nightCoef=.4;legacy.addresses[0].tariffs.winterLimit=1800;legacy.addresses[0].tariffs.customField='preserve';
  const {env}=environment({anna:legacy}),p=await page(env);let stored;
  try{
    await p.w.performLogin('anna',password,false);const d=p.w.document;p.w.openSettingsPanel('home');
    for(const id of ['tWater','tHotWater','tElectroBase','tElectroWinter','tGas'])d.getElementById(id).value='0';
    d.getElementById('saveTariffTemplateBtn').click();d.getElementById('tWater').value='123';d.getElementById('loadTariffTemplateBtn').click();assert.equal(d.getElementById('tWater').value,'0');
    d.getElementById('saveSettingsBtn').click();await p.w.syncToCloud();
    const data=JSON.parse(p.storage()['komynalka_account_v1:anna']).local;assert.equal(data.addresses[0].tariffs.water,0);assert.equal(data.addresses[0].tariffs.gas,0);assert.equal(data.addresses[0].tariffs.nightCoef,.4);assert.equal(data.addresses[0].tariffs.winterLimit,1800);assert.equal(data.addresses[0].tariffs.customField,'preserve');assert.deepEqual(data.addresses[0].records,legacy.addresses[0].records);
    d.getElementById('tWater').value='-3';d.getElementById('saveSettingsBtn').click();assert.equal(d.getElementById('tWater').getAttribute('aria-invalid'),'true');
    assert.equal(JSON.parse(p.storage()['komynalka_account_v1:anna']).local.addresses[0].tariffs.water,0);stored=p.storage();assert.deepEqual(p.errors,[]);
  }finally{p.close();}
  const reopened=await page(env,stored,true);try{reopened.w.openSettingsPanel('home');assert.equal(reopened.w.document.getElementById('tWater').value,'0');assert.deepEqual(reopened.errors,[]);}finally{reopened.close();}
});
test('late Telegram links, delivery states and Push inspection never move into another account',async()=>{
  const {env}=environment({anna:legacyAccount(hash),bob:legacyAccount(hash)}),p=await page(env);
  try{
    const w=p.w,d=w.document;await w.performLogin('anna',password,false);
    w.Notification={permission:'granted',requestPermission:async()=> 'granted'};w.PushManager=class{};
    Object.defineProperty(w.navigator,'serviceWorker',{configurable:true,value:{getRegistration:async()=>({active:{},pushManager:{getSubscription:async()=>null}})}});
    const original=w.fetch,opened=[];let releaseState,releaseLink,releaseConfig;w.open=url=>opened.push(url);
    w.fetch=(url,options={})=>{
      const action=options.body?JSON.parse(options.body).action:'';
      if(action==='telegram_status'&&!releaseState)return new Promise(resolve=>releaseState=resolve);
      if(action==='telegram_begin'&&!releaseLink)return new Promise(resolve=>releaseLink=resolve);
      if(String(url).includes('push-config=1')&&!releaseConfig)return new Promise(resolve=>releaseConfig=resolve);
      return original(url,options);
    };
    const state=w.refreshTelegramState(),push=w.initPush();d.getElementById('telegramConnect').click();
    await w.performLogin('bob',password,false);await w.initPush();d.getElementById('telegramStatus').textContent='Стан нового акаунта';
    const response=value=>new Response(JSON.stringify(value),{headers:{'Content-Type':'application/json'}});
    releaseState(response({success:true,available:true,connected:true,lastReminderDay:'2026-10-01'}));
    releaseLink(response({success:true,url:'https://t.me/TestBot?start='+'a'.repeat(32)}));releaseConfig(response({success:true,enabled:true,publicKey:'fake'}));
    await Promise.all([state,push]);await delay(0);
    assert.equal(d.getElementById('telegramStatus').textContent,'Стан нового акаунта');assert.equal(d.getElementById('telegramOpenLink').getAttribute('href'),null);assert.equal(d.getElementById('telegramConnect').disabled,false);assert.deepEqual(opened,[]);assert.match(d.getElementById('pushStatus').textContent,/не налаштований/);assert.deepEqual(p.errors,[]);
  }finally{p.close();}
});
test('cached accounts and drafts reopen when the network indicator is online but the API fails',async()=>{
  const {env}=environment({anna:legacyAccount(hash)}),online=await page(env);let stored;
  try{await online.w.performLogin('anna',password,false);const d=online.w.document;d.getElementById('monthInput').value='2026-09';d.getElementById('monthInput').dispatchEvent(new online.w.Event('change',{bubbles:true}));d.getElementById('wCur').value='131';d.getElementById('wCur').dispatchEvent(new online.w.Event('input',{bubbles:true}));stored=online.storage();}finally{online.close();}
  for(const fault of [503,'reject','invalid-json']){
    const reopened=await page(env,stored,false,'',fault);
    try{const d=reopened.w.document;assert.equal(d.getElementById('appScreen').classList.contains('hidden'),false,String(fault));assert.equal(d.getElementById('authScreen').classList.contains('hidden'),true);assert.match(d.getElementById('syncStatusText').textContent,/Офлайн/);assert.equal(d.getElementById('accountPasswordStatus').textContent,'Змінити пароль');d.getElementById('monthInput').value='2026-09';d.getElementById('monthInput').dispatchEvent(new reopened.w.Event('change',{bubbles:true}));assert.equal(d.getElementById('wCur').value,'131');assert.deepEqual(JSON.parse(reopened.storage()['komynalka_account_v1:anna']).local,JSON.parse(stored['komynalka_account_v1:anna']).local);assert.deepEqual(reopened.errors,[]);}finally{reopened.close();}
  }
  for(const status of [401,403,404,429]){
    const rejected=await page(env,stored,false,'',status);
    try{assert.equal(rejected.w.document.getElementById('appScreen').classList.contains('hidden'),true,String(status));assert.equal(rejected.w.document.getElementById('authScreen').classList.contains('hidden'),false);assert.equal(rejected.w.localStorage.getItem('komynalka_account_v1:anna'),stored['komynalka_account_v1:anna']);if(status===401||status===403){assert.equal(rejected.w.localStorage.getItem('k_session'),null);assert.equal(rejected.w.localStorage.getItem('k_login'),null);}assert.deepEqual(rejected.errors,[]);}finally{rejected.close();}
  }
});
test('a delayed auto-login failure cannot restore the previous account after a newer login',async()=>{
  const {env}=environment({anna:legacyAccount(hash),bob:legacyAccount(hash)}),original=await page(env);let stored;
  try{await original.w.performLogin('anna',password,false);stored=original.storage();}finally{original.close();}
  let release;const p=await page(env,stored,false,'',(url,options,fetchOriginal)=>{
    if(options.method==='GET'&&String(url).includes('?t=')&&!release)return new Promise(resolve=>release=()=>resolve(new Response('temporary failure',{status:503})));
    return fetchOriginal(url,options);
  });
  try{await p.w.performLogin('bob',password,false);const token=p.w.localStorage.getItem('k_session');release();await delay(0);assert.equal(p.w.localStorage.getItem('k_login'),'bob');assert.equal(p.w.localStorage.getItem('k_session'),token);assert.equal(p.w.document.getElementById('accountLoginDisplay').textContent,'bob');assert.equal(p.w.localStorage.getItem('komynalka_account_v1:anna'),stored['komynalka_account_v1:anna']);assert.deepEqual(p.errors,[]);}finally{p.close();}
});
test('registration creates an isolated account and the account password control replaces every old session',async()=>{
 const {env,values}=environment(),p=await page(env);try{
  await p.w.performRegistration('fresh-user','StrongPass9','StrongPass9');await delay(100);
  const d=p.w.document;assert.equal(d.getElementById('appScreen').classList.contains('hidden'),false);assert.match(p.w.localStorage.getItem('k_session'),/^s1\./);assert.equal(p.w.localStorage.getItem('k_passHash'),null);
  const before=JSON.parse(values.get('fresh-user'));assert.equal(before.addresses.length,1);assert.equal(before.pass,undefined);assert.equal(before.credential.algorithm,'scrypt-v1');
  d.getElementById('changePassBtn').click();d.getElementById('cpOldPass').value='StrongPass9';d.getElementById('cpNewPass').value='NewStrongPass8';d.getElementById('cpConfirmPass').value='NewStrongPass8';d.getElementById('cpSubmitBtn').click();
  const deadline=Date.now()+3000;
  while(!d.getElementById('changePassModal').classList.contains('hidden')&&Date.now()<deadline)await delay(20);
  assert.equal(d.getElementById('changePassModal').classList.contains('hidden'),true);assert.match(p.w.localStorage.getItem('k_session'),/^s1\./);const after=JSON.parse(values.get('fresh-user'));assert.deepEqual(after.addresses,before.addresses);assert.notEqual(after.credential.hash,before.credential.hash);assert.deepEqual(p.errors,[]);
 }finally{p.close();}
});
test('the account shows the admin shortcut only after server approval for xott69',async()=>{
 const {env}=environment({xott69:legacyAccount(hash),anna:legacyAccount(hash)});env.ADMIN_OWNER_LOGIN='xott69';
 const owner=await page(env),other=await page(env);
 try{
  await owner.w.performLogin('xott69',password,false);await delay(30);
  const ownerLink=owner.w.document.getElementById('adminPanelLink');
  assert.equal(ownerLink.closest('#settings-account')!==null,true);
  assert.equal(ownerLink.classList.contains('hidden'),false);
  assert.equal(ownerLink.getAttribute('href'),'./admin.html');
  await other.w.performLogin('anna',password,false);await delay(30);
  assert.equal(other.w.document.getElementById('adminPanelLink').classList.contains('hidden'),true);
  assert.deepEqual(owner.errors,[]);assert.deepEqual(other.errors,[]);
 }finally{owner.close();other.close();}
});
test('Google popup failures show actionable inline recovery without changing stored accounts',async()=>{
 const {env}=environment({anna:legacyAccount(hash)}),p=await page(env);
 try{
  const d=p.w.document,button=d.getElementById('googleAuthBtn'),auth=p.w.firebase.auth();
  auth.signInWithPopup=async()=>{throw {code:'auth/popup-blocked'};};button.click();await delay(10);
  assert.match(d.getElementById('authError').textContent,/заблокував вікно Google/);assert.equal(d.getElementById('googleAuthHelp').classList.contains('hidden'),false);assert.equal(button.disabled,false);
  auth.signInWithPopup=async()=>{throw {code:'auth/popup-closed-by-user'};};button.click();await delay(10);assert.match(d.getElementById('authError').textContent,/не завершено/);
  assert.equal(p.w.localStorage.getItem('komynalka_account_v1:anna'),null);assert.deepEqual(p.errors,[]);
 }finally{p.close();}
});
test('editing only the historical note does not apply the new tariff or alter partial payment',async()=>{const {env}=environment({anna:legacyAccount(hash)});const p=await page(env);try{await p.w.performLogin('anna',password,false);p.w.editRecordById(42);await delay(200);const note=p.w.document.getElementById('recordNote');note.value='Лише нова нотатка';note.dispatchEvent(new p.w.Event('input',{bubbles:true}));p.w.calculatePreview();p.w.document.getElementById('utilityForm').dispatchEvent(new p.w.Event('submit',{bubbles:true,cancelable:true}));await delay(120);const saved=JSON.parse(p.w.localStorage.getItem('komynalka_account_v1:anna')).local.addresses[0].records[0];assert.equal(saved.note,'Лише нова нотатка');assert.equal(saved.total,151.9);assert.equal(saved.waterCost,151.9);assert.equal(saved.paidAmount,50);assert.equal(saved.tariffSnapshot.water,30.38);assert.equal(saved.customField,'preserve');assert.deepEqual(p.errors,[]);}finally{p.close();}});
test('payment proof is stored with its month, visible in history and excluded from sharing',async()=>{
 const {env}=environment({anna:legacyAccount(hash)}),p=await page(env);try{await p.w.performLogin('anna',password,false);p.w.editRecordById(42);await delay(40);const d=p.w.document,status=d.getElementById('paymentStatusInput');status.value='paid';status.dispatchEvent(new p.w.Event('change',{bubbles:true}));d.getElementById('paymentDateInput').value='2026-09-29';d.getElementById('paymentReferenceInput').value='Операція 45821';d.getElementById('paymentReferenceInput').dispatchEvent(new p.w.Event('input',{bubbles:true}));d.getElementById('utilityForm').dispatchEvent(new p.w.Event('submit',{bubbles:true,cancelable:true}));await delay(100);const saved=JSON.parse(p.w.localStorage.getItem('komynalka_account_v1:anna')).local.addresses[0].records[0];assert.equal(saved.paymentDate,'2026-09-29');assert.equal(saved.paymentReference,'Операція 45821');assert.match(p.w.createRecordCard(saved).textContent,/Операція 45821/);let shared='';Object.defineProperty(p.w.navigator,'clipboard',{value:{writeText:async text=>{shared=text;}},configurable:true});await p.w.shareRecordById(saved.id);assert.doesNotMatch(shared,/45821/);assert.deepEqual(p.errors,[]);}finally{p.close();}
});
test('draft including zero, note and payment proof survives closing and offline reopening',async()=>{const {env}=environment({anna:legacyAccount(hash)});const p=await page(env);let stored;try{await p.w.performLogin('anna',password,false);const month=p.w.document.getElementById('monthInput');month.value='2026-09';month.dispatchEvent(new p.w.Event('change',{bubbles:true}));for(const [id,value] of [['wPrev','0'],['wCur','0'],['recordNote','Незавершене введення'],['paymentStatusInput','partial'],['paidAmountInput','12'],['paymentDateInput','2026-09-29'],['paymentReferenceInput','Квитанція 45821']]){const field=p.w.document.getElementById(id);field.value=value;field.dispatchEvent(new p.w.Event('input',{bubbles:true}));}stored=p.storage();assert.deepEqual(p.errors,[]);}finally{p.close();}const reopened=await page(env,stored,true);try{const month=reopened.w.document.getElementById('monthInput');month.value='2026-09';month.dispatchEvent(new reopened.w.Event('change',{bubbles:true}));assert.equal(reopened.w.document.getElementById('wCur').value,'0');assert.equal(reopened.w.document.getElementById('recordNote').value,'Незавершене введення');assert.equal(reopened.w.document.getElementById('paymentStatusInput').value,'partial');assert.equal(reopened.w.document.getElementById('paidAmountInput').value,'12');assert.equal(reopened.w.document.getElementById('paymentDateInput').value,'2026-09-29');assert.equal(reopened.w.document.getElementById('paymentReferenceInput').value,'Квитанція 45821');assert.equal(reopened.w.document.getElementById('appScreen').classList.contains('hidden'),false);assert.deepEqual(reopened.errors,[]);}finally{reopened.close();}});
test('account B never adopts a global legacy backup from A, and failed login creates no account',async()=>{const legacy=legacyAccount(hash),raw=JSON.stringify({addresses:legacy.addresses,currentAddressId:'home'});const {env,values}=environment({bob:{...legacy,addresses:[{...legacy.addresses[0],records:[]}]}});const p=await page(env,{komynalka_backup:raw});try{await p.w.performLogin('bob',password,false);const data=JSON.parse(p.w.localStorage.getItem('komynalka_account_v1:bob'));assert.equal(data.local.addresses[0].records.length,0);assert.equal(p.w.localStorage.getItem('komynalka_backup'),raw);p.w.fetch=async()=>new Response(JSON.stringify({success:false}),{status:500});await p.w.performLogin('newaccount',password,false);assert.equal(values.has('newaccount'),false);assert.equal(p.w.localStorage.getItem('komynalka_account_v1:newaccount'),null);}finally{p.close();}});
test('all original feature controls are retained and IDs are unique',async()=>{const {controlIds}=JSON.parse(await readFile(new URL('./fixtures/original-control-ids.json',import.meta.url),'utf8'));const now=new JSDOM(html);try{const ids=[...now.window.document.querySelectorAll('[id]')].map(el=>el.id);assert.equal(new Set(ids).size,ids.length,'Duplicate DOM IDs');assert.ok(controlIds.length>100,'Original feature baseline must not be empty');for(const id of controlIds)assert.ok(now.window.document.getElementById(id),`Existing feature control removed: ${id}`);}finally{now.window.close();}});

test('rapid navigation leaves one active page and every analytics entry renders extended tools',async()=>{
  const {env}=environment({anna:legacyAccount(hash)});const p=await page(env);
  try{await p.w.performLogin('anna',password,false);for(const id of ['btnTabHistory','btnTabCalc','moreAnalyticsBtn'])p.w.document.getElementById(id).click();await delay(200);assert.equal(p.w.document.querySelectorAll('.tab-active').length,1);assert.equal(p.w.document.querySelector('.tab-active').id,'tabAnalytics');assert.match(p.w.document.getElementById('tabAnalytics').textContent,/Субсид|субсид/);p.w.document.getElementById('overviewDetails').open=true;p.w.document.getElementById('historyDetails').open=true;await delay(40);assert.deepEqual(p.errors,[]);}finally{p.close();}
});
test('historical disabled services remain visible and imported IDs are safe in keyboard-accessible cards',async()=>{
  const legacy=legacyAccount(hash);legacy.addresses[0].prefs.showWater=false;const {env}=environment({anna:legacy});const p=await page(env);
  try{await p.w.performLogin('anna',password,false);const rec={...legacy.addresses[0].records[0],id:'x" onclick="alert(1)'};const card=p.w.createRecordCard(rec);assert.match(card.textContent,/Вода/);assert.equal(card.querySelector('[onclick]'),null);const toggle=card.querySelector('[data-toggle-details]');assert.equal(toggle.getAttribute('role'),'button');toggle.dispatchEvent(new p.w.KeyboardEvent('keydown',{key:'Enter',bubbles:true}));assert.equal(toggle.getAttribute('aria-expanded'),'true');assert.deepEqual(p.errors,[]);}finally{p.close();}
});
test('PWA reading shortcut opens entry and the data center reports sync and backup health',async()=>{
  const legacy=legacyAccount(hash),{env}=environment({anna:legacy}),p=await page(env,{},false,'/#calc');
  try{await p.w.performLogin('anna',password,false);await delay(30);const d=p.w.document;assert.equal(d.querySelector('.tab-active').id,'tabCalc');p.w.switchTab('tabSettings',4);p.w.openSettingsPanel('data');assert.match(d.getElementById('dataHealthSummary').textContent,/синхронізовано/i);assert.notEqual(d.getElementById('dataLastSync').textContent,'Ще не синхронізовано');let backup='';p.w.downloadBlob=value=>{backup=value;};d.getElementById('exportJsonBtn').click();assert.match(backup,/"addresses"/);assert.notEqual(d.getElementById('dataLastExport').textContent,'Ще не створено');assert.deepEqual(JSON.parse(p.storage()['komynalka_account_v1:anna']).local.addresses[0].records,legacy.addresses[0].records);assert.deepEqual(p.errors,[]);}finally{p.close();}
});
test('PWA reminder and payment shortcuts open their exact workflow; snooze preserves history',async()=>{
  const legacy=legacyAccount(hash);legacy.addresses[0].prefs={...legacy.addresses[0].prefs,remindersEnabled:true,remWaterStart:1,remWaterEnd:31,showWater:true,showElectro:false,showGas:false};
  const before=structuredClone(legacy.addresses[0].records),{env}=environment({anna:legacy}),reminders=await page(env,{},false,'/#reminders');
  try{await reminders.w.performLogin('anna',password,false);await delay(30);const d=reminders.w.document;assert.equal(d.querySelector('.tab-active').id,'tabSettings');assert.equal(d.getElementById('settings-reminders').classList.contains('hidden'),false);d.getElementById('reminderSnoozeBtn').click();await delay(10);const saved=JSON.parse(reminders.storage()['komynalka_account_v1:anna']).local;assert.match(saved.accountSettings.reminderSnoozes['address:home'],/^\d{4}-\d{2}-\d{2}$/);assert.deepEqual(saved.addresses[0].records,before);assert.deepEqual(reminders.errors,[]);}finally{reminders.close();}
  const payment=await page(env,{},false,'/#payment');
  try{await payment.w.performLogin('anna',password,false);await delay(30);assert.equal(payment.w.document.querySelector('.tab-active').id,'tabCalc');assert.equal(payment.w.document.getElementById('monthInput').value,new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Kyiv'}).slice(0,7));assert.deepEqual(payment.errors,[]);}finally{payment.close();}
});
test('CSV and real PDF libraries retain cents, historical services and partial payments',async()=>{
  const legacy=legacyAccount(hash);legacy.addresses[0].prefs.showWater=false;const {env}=environment({anna:legacy});const p=await page(env);
  try{await p.w.performLogin('anna',password,false);let csv='';p.w.downloadBlob=text=>{csv=text;};p.w.exportCSV();assert.match(csv,/Вода/);assert.match(csv,/151\.90,50\.00,101\.90/);assert.equal(p.w.csvCell('=1+1'),"'=1+1");
    for(const file of ['jspdf.umd.min.js','jspdf.plugin.autotable.min.js'])p.w.eval(await readFile(new URL('../vendor/jspdf/'+file,import.meta.url),'utf8'));
    const font=await readFile(new URL('../vendor/fonts/Roboto-Regular.ttf',import.meta.url));p.w.fetch=async()=>new Response(font);
    const Original=p.w.jspdf.jsPDF;let document,filename;p.w.jspdf.jsPDF=function(options){document=new Original(options);document.save=name=>{filename=name;};return document;};
    await p.w.generatePDF();assert.match(filename,/\.pdf$/);assert.ok(document.output('arraybuffer').byteLength>10000);assert.equal(document.lastAutoTable.body[0].raw[1],'151.90');assert.ok(document.lastAutoTable.body[0].raw.includes('101.90'));assert.deepEqual(p.errors,[]);
  }finally{p.close();}
});
test('legacy device preferences are scoped once and actually reach cloud storage',async()=>{
  const {env,values}=environment({anna:legacyAccount(hash)});const p=await page(env,{k_login:'anna',k_budget:'2300'});
  try{await p.w.performLogin('anna',password,false);await delay(30);const state=JSON.parse(p.w.localStorage.getItem('komynalka_account_v1:anna'));assert.equal(state.local.accountSettings.k_budget,'2300');assert.equal(JSON.parse(values.get('anna')).accountSettings.k_budget,'2300');assert.equal(p.w.localStorage.getItem('k_budget'),'2300');assert.deepEqual(p.errors,[]);}finally{p.close();}
});

test('editing a note after disabling an old service preserves its charge and partial payment',async()=>{
  const legacy=legacyAccount(hash);legacy.addresses[0].prefs.showWater=false;const {env}=environment({anna:legacy});const p=await page(env);
  try{await p.w.performLogin('anna',password,false);p.w.editRecordById(42);const note=p.w.document.getElementById('recordNote');note.value='Не змінювати оплату';note.dispatchEvent(new p.w.Event('input',{bubbles:true}));p.w.calculatePreview();p.w.document.getElementById('utilityForm').dispatchEvent(new p.w.Event('submit',{bubbles:true,cancelable:true}));await delay(80);const saved=JSON.parse(p.w.localStorage.getItem('komynalka_account_v1:anna')).local.addresses[0].records[0];assert.equal(saved.note,'Не змінювати оплату');assert.equal(saved.total,151.9);assert.equal(saved.paidAmount,50);assert.equal(saved.wCur,129);assert.deepEqual(p.errors,[]);}finally{p.close();}
});

test('explicit zero readings save correctly and a fast submit recalculates the latest input',async()=>{
  const {env}=environment({anna:legacyAccount(hash)});const p=await page(env);
  try{await p.w.performLogin('anna',password,false);const d=p.w.document,month=d.getElementById('monthInput');month.value='2026-10';month.dispatchEvent(new p.w.Event('change',{bubbles:true}));for(const [id,value] of [['wPrev','0'],['wCur','0']]){d.getElementById(id).value=value;d.getElementById(id).dispatchEvent(new p.w.Event('input',{bubbles:true}));}d.getElementById('utilityForm').dispatchEvent(new p.w.Event('submit',{bubbles:true,cancelable:true}));await delay(50);let data=JSON.parse(p.w.localStorage.getItem('komynalka_account_v1:anna')).local;assert.equal(data.addresses[0].records.find(r=>r.month==='2026-10').total,0);month.value='2026-11';month.dispatchEvent(new p.w.Event('change',{bubbles:true}));d.getElementById('wCur').value='2';d.getElementById('wCur').dispatchEvent(new p.w.Event('input',{bubbles:true}));d.getElementById('utilityForm').dispatchEvent(new p.w.Event('submit',{bubbles:true,cancelable:true}));await delay(50);data=JSON.parse(p.w.localStorage.getItem('komynalka_account_v1:anna')).local;assert.equal(data.addresses[0].records.find(r=>r.month==='2026-11').total,198);assert.deepEqual(p.errors,[]);}finally{p.close();}
});

test('a shared address loads its history while the guest form stays read-only',async()=>{
  const token='f'.repeat(40),legacy=legacyAccount(hash);const {env,values}=environment({anna:legacy,[`share:${token}`]:{login:'anna',addressId:'home'}});const p=await page(env,{},false,'/?share='+token);
  try{await delay(50);const d=p.w.document;assert.equal(d.getElementById('appScreen').classList.contains('hidden'),false);p.w.switchTab('tabHistory',2);assert.match(d.getElementById('recordsList').textContent,/151/);p.w.switchTab('tabCalc',1);p.w.calculatePreview();assert.equal(d.getElementById('submitFormBtn').disabled,true);d.getElementById('utilityForm').dispatchEvent(new p.w.Event('submit',{bubbles:true,cancelable:true}));assert.deepEqual(JSON.parse(values.get('anna')),legacy);assert.equal(p.w.localStorage.getItem('komynalka_account_v1:anna'),null);assert.deepEqual(p.errors,[]);}finally{p.close();}
});

test('reminder date edits and deletion persist without resurrecting defaults or changing history',async()=>{
  const legacy=legacyAccount(hash),{env}=environment({anna:legacy});const p=await page(env);let stored;
  try{
    await p.w.performLogin('anna',password,false);p.w.renderCustomReminders();
    const card=()=>p.w.document.querySelector('[data-rem-id="water"]');
    const start=card().querySelector('[data-rem-field="startDay"]');start.value='28';start.dispatchEvent(new p.w.Event('change',{bubbles:true}));
    const end=card().querySelector('[data-rem-field="endDay"]');end.value='3';end.dispatchEvent(new p.w.Event('change',{bubbles:true}));
    p.w.renderCustomReminders();assert.equal(card().querySelector('[data-rem-field="startDay"]').value,'28');assert.equal(card().querySelector('[data-rem-field="endDay"]').value,'3');
    card().querySelector('.rem-del').click();assert.equal(card(),null);
    p.w.document.getElementById('addCustomReminderBtn').click();assert.equal(card(),null);
    const custom=p.w.document.querySelector('[data-rem-id^="rem_"]');assert.ok(custom);custom.querySelector('.rem-del').click();assert.equal(p.w.document.querySelector('[data-rem-id^="rem_"]'),null);
    await p.w.syncToCloud();stored=p.storage();
    const snapshot=JSON.parse(stored['komynalka_account_v1:anna']);assert.deepEqual(snapshot.local.addresses[0].records,legacy.addresses[0].records);assert.deepEqual(p.errors,[]);
  }finally{p.close();}
  const reopened=await page(env,stored,true);
  try{reopened.w.renderCustomReminders();assert.equal(reopened.w.document.querySelector('[data-rem-id="water"]'),null);assert.equal(reopened.w.document.querySelector('[data-rem-id^="rem_"]'),null);}finally{reopened.close();}
});

test('monthly tasks separate saved readings, provider completion and partial payment',async()=>{
 const legacy=legacyAccount(hash);const month=new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Kyiv'}).slice(0,7);
 const rec=legacy.addresses[0].records[0];rec.month=month;rec._filled={water:true,electro:false};legacy.addresses[0].prefs={...legacy.addresses[0].prefs,remindersEnabled:true,remWaterStart:1,remWaterEnd:31,showWater:true,showGas:false,showElectro:true};
 const {env}=environment({anna:legacy}),p=await page(env);
 try{await p.w.performLogin('anna',password,false);p.w.renderMonthlyTasks();const d=p.w.document;
 assert.match(d.querySelector('[data-month-task="readings"]').textContent,/1 з 2/);assert.match(d.querySelector('[data-month-task="payment"]').textContent,/101[,.]90/);
 const done=d.querySelector('[data-transfer-index="0"]');done.click();assert.match(d.querySelector('[data-month-task="transfer"]').textContent,/1 з/);
 assert.deepEqual(JSON.parse(p.storage()['komynalka_account_v1:anna']).local.addresses[0].records,legacy.addresses[0].records);
 d.getElementById('dashPaymentBtn').click();assert.equal(d.getElementById('monthInput').value,month);assert.equal(d.getElementById('dCur').value,'');assert.match(d.getElementById('entryReviewBalance').textContent,/101[,.]90/);assert.deepEqual(p.errors,[]);
 }finally{p.close();}
});

test('settings groups retain unsaved fields and every route returns to its menu',async()=>{
 const {env}=environment({anna:legacyAccount(hash)}),p=await page(env);
 try{await p.w.performLogin('anna',password,false);const d=p.w.document;p.w.switchTab('tabSettings',4);
 for(const button of d.querySelectorAll('[data-settings-open]')){button.click();const panel=d.getElementById('settings-'+button.dataset.settingsOpen);assert.equal(panel.classList.contains('hidden'),false);assert.equal(d.getElementById('settingsMenu').classList.contains('hidden'),true);panel.querySelector('[data-settings-back]').click();assert.equal(d.getElementById('settingsMenu').classList.contains('hidden'),false);}
 p.w.openSettingsPanel('home');d.getElementById('tWater').value='42.75';d.querySelector('#settings-home [data-settings-back]').click();p.w.openSettingsPanel('home');assert.equal(d.getElementById('tWater').value,'42.75');await delay(30);assert.deepEqual(p.errors,[]);
 }finally{p.close();}
});
test('selected provider stays visible per address and electricity modes expose clear states',async()=>{
 const legacy=legacyAccount(hash);legacy.accountSettings={komynalka_community_tariff:JSON.stringify([{id:'custom_chabany',name:'Чабани',tariffs:{water:56.7,hotWater:0,electroBase:4.32,electroWinter:2.64,gas:7.96},city:'Чабани',region:'Київська',serviceType:'all'}])};
 legacy.addresses[0].prefs.electroTwoZone=true;
 const {env}=environment({anna:legacy}),p=await page(env);
 try{
  await p.w.performLogin('anna',password,false);const d=p.w.document;p.w.openSettingsPanel('home');
  const select=d.getElementById('tariffPresetSelect');select.value='comm_custom_chabany';select.dispatchEvent(new p.w.Event('change',{bubbles:true}));
  assert.equal(select.value,'comm_custom_chabany');assert.equal(select.selectedOptions[0].textContent,'Чабани');assert.equal(d.getElementById('tWater').value,'56.7');
  const twoZone=d.getElementById('prefElectroTwoZone'),winter=d.getElementById('prefElectroWinter');
  assert.equal(d.getElementById('prefElectroTwoZoneStatus').textContent,'Увімкнено');assert.equal(twoZone.closest('label').getAttribute('aria-label'),'Двозонний: увімкнено');
  twoZone.checked=false;twoZone.dispatchEvent(new p.w.Event('change',{bubbles:true}));assert.equal(d.getElementById('prefElectroTwoZoneStatus').textContent,'Вимкнено');assert.equal(twoZone.closest('label').getAttribute('aria-label'),'Двозонний: вимкнено');
  winter.checked=false;winter.dispatchEvent(new p.w.Event('change',{bubbles:true}));assert.equal(d.getElementById('prefElectroWinterStatus').textContent,'Вимкнено');
  d.getElementById('saveSettingsBtn').click();await delay(40);const saved=JSON.parse(p.storage()['komynalka_account_v1:anna']).local;assert.equal(saved.addresses[0].prefs.selectedTariffPreset,'comm_custom_chabany');
  p.w.renderTariffPresets();assert.equal(select.selectedOptions[0].textContent,'Чабани');assert.deepEqual(saved.addresses[0].records,legacy.addresses[0].records);assert.deepEqual(p.errors,[]);
 }finally{p.close();}
});
test('horizontal swipes expose record actions without deleting or changing partial payment',async()=>{
 const legacy=legacyAccount(hash),{env}=environment({anna:legacy}),p=await page(env);
 try{await p.w.performLogin('anna',password,false);p.w.switchTab('tabHistory',2);const d=p.w.document,card=d.querySelector('.swipe-card');
 const touch=(type,x,y)=>{const e=new p.w.Event(type,{bubbles:true,cancelable:true});e.touches=[{clientX:x,clientY:y,screenX:x,screenY:y}];e.changedTouches=e.touches;card.dispatchEvent(e);};
 for(const end of [10,290]){touch('touchstart',150,100);touch('touchmove',end,103);touch('touchend',end,103);assert.equal(card.querySelector('.details-panel').classList.contains('hidden'),false);assert.ok(d.getElementById('tabHistory').classList.contains('tab-active'));}
 await p.w.syncToCloud();let data=JSON.parse(p.storage()['komynalka_account_v1:anna']).local;assert.deepEqual(data.addresses[0].records,legacy.addresses[0].records);
 card.querySelector('.rec-del').click();assert.ok(d.getElementById('recordActionDialog').hasAttribute('open'));d.getElementById('recordActionCancel').click();assert.equal(d.querySelectorAll('.swipe-card').length,1);
 card.querySelector('.rec-del').click();d.getElementById('recordActionConfirm').click();assert.equal(d.querySelectorAll('.swipe-card').length,0);await delay(60);assert.deepEqual(p.errors,[]);
 }finally{p.close();}
});

test('collapsed readings still validate and keyboard navigation preserves the draft without submitting',async()=>{
 const legacy=legacyAccount(hash),{env}=environment({anna:legacy}),p=await page(env);
 try{await p.w.performLogin('anna',password,false);p.w.editRecordById(42);const d=p.w.document,before=JSON.stringify(legacy.addresses[0].records);d.getElementById('collapseCompleted').click();assert.equal(d.getElementById('blockWaterDetails').open,false);
 d.getElementById('wCur').value='1';p.w.calculatePreview();assert.equal(d.getElementById('submitFormBtn').disabled,true);assert.equal(d.getElementById('entryReviewTotal').textContent,'—');d.getElementById('jumpToReview').click();assert.equal(d.getElementById('blockWaterDetails').open,true);assert.equal(d.activeElement.id,'wCur');
 d.getElementById('wCur').value='130';d.getElementById('wCur').dispatchEvent(new p.w.Event('input',{bubbles:true}));d.getElementById('wCur').dispatchEvent(new p.w.KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));await delay(20);assert.equal(JSON.stringify(JSON.parse(p.storage()['komynalka_account_v1:anna']).local.addresses[0].records),before);assert.deepEqual(p.errors,[]);
 }finally{p.close();}
});
test('provider edits persist offline, preserve history and stay out of guest shares',async()=>{
 const legacy=legacyAccount(hash),token='e'.repeat(40),{env,values}=environment({anna:legacy,[`share:${token}`]:{login:'anna',addressId:'home'}}),p=await page(env);let stored;
 try{await p.w.performLogin('anna',password,false);p.w.openSettingsPanel('providers');p.w.openProviderEditor('water');const d=p.w.document;
 d.getElementById('providerName').value='Мій водоканал';d.getElementById('providerAccount').value='001239';d.getElementById('providerWebsite').value='javascript:alert(1)';d.getElementById('providerForm').dispatchEvent(new p.w.Event('submit',{bubbles:true,cancelable:true}));assert.match(d.getElementById('providerError').textContent,/https/);assert.equal(JSON.parse(p.storage()['komynalka_account_v1:anna']).local.accountSettings?.providerCards,undefined);
 Object.defineProperty(p.w.navigator,'onLine',{value:false,configurable:true});d.getElementById('providerWebsite').value='https://example.org/account';d.getElementById('providerEmail').value='water@example.org';d.getElementById('providerForm').dispatchEvent(new p.w.Event('submit',{bubbles:true,cancelable:true}));stored=p.storage();const local=JSON.parse(stored['komynalka_account_v1:anna']);assert.equal(local.local.accountSettings.providerCards['address:home']['service:water'].account,'001239');assert.equal(local.local.accountSettings.providerCards['address:home']['service:water'].email,'water@example.org');assert.deepEqual(local.local.addresses[0].records,legacy.addresses[0].records);assert.equal(local.local.addresses[0].name,legacy.addresses[0].name);assert.ok(local.pending);assert.deepEqual(p.errors,[]);
 }finally{p.close();}
 const reopened=await page(env,stored,true);
 try{reopened.w.openSettingsPanel('providers');assert.match(reopened.w.document.getElementById('providersList').textContent,/001239/);assert.deepEqual(reopened.errors,[]);}finally{reopened.close();}
 const online=await page(env,stored);
 try{await online.w.performLogin('anna',password,false);await online.w.syncToCloud();const saved=JSON.parse(values.get('anna'));assert.equal(saved.accountSettings.providerCards['address:home']['service:water'].account,'001239');assert.deepEqual(saved.addresses[0].records,legacy.addresses[0].records);const share=await worker.fetch(new Request('https://worker.test/?share='+token),env);const body=await share.text();assert.equal(body.includes('001239'),false);assert.equal(body.includes('providerCards'),false);assert.deepEqual(online.errors,[]);}finally{online.close();}
});

test('provider email opens a filled draft with separate copy actions and does not mark transfer complete',async()=>{
 const legacy=legacyAccount(hash);legacy.addresses[0].name='Чабани Покровська 306 кв 7';legacy.addresses[0].records[0].wPrev=267;legacy.addresses[0].records[0].wCur=280;
 const {env}=environment({anna:legacy}),p=await page(env);
 try{
  await p.w.performLogin('anna',password,false);p.w.openSettingsPanel('providers');p.w.openProviderEditor('water');const d=p.w.document;
  d.getElementById('providerAccount').value='6037';d.getElementById('providerEmail').value='water@example.org';d.getElementById('providerEmailSubject').value='О/р {account}. {address}';d.getElementById('providerEmailBody').value='Показники ліч. Поточні {current}. Попередні {previous}. Різниця {difference}';d.getElementById('providerForm').dispatchEvent(new p.w.Event('submit',{bubbles:true,cancelable:true}));
  d.getElementById('providerMonth').value='2026-08';p.w.renderProviders();const action=d.querySelector('[data-provider-email="water"]');assert.match(action.textContent,/Підготувати лист/);action.click();
  assert.ok(d.getElementById('providerEmailDialog').hasAttribute('open'));assert.equal(d.getElementById('providerEmailTo').value,'water@example.org');assert.equal(d.getElementById('providerEmailSubjectText').value,'О/р 6037. Чабани Покровська 306 кв 7');assert.equal(d.getElementById('providerEmailBodyText').value,'Показники ліч. Поточні 280. Попередні 267. Різниця 13');
  const copied=[];Object.defineProperty(p.w.navigator,'clipboard',{value:{writeText:async text=>copied.push(text)},configurable:true});for(const field of ['to','subject','body']){d.querySelector(`[data-provider-email-copy="${field}"]`).click();await delay(0);}assert.deepEqual(copied,['water@example.org','О/р 6037. Чабани Покровська 306 кв 7','Показники ліч. Поточні 280. Попередні 267. Різниця 13']);assert.match(d.getElementById('providerCopyStatus').textContent,/Скопійовано/);
  const mail=new URL(d.getElementById('providerOpenMail').href);assert.equal(mail.searchParams.get('body'),copied[2]);
  const destination=d.getElementById('providerMailDestination');destination.value='gmail';destination.dispatchEvent(new p.w.Event('change',{bubbles:true}));const gmail=new URL(d.getElementById('providerOpenMail').href);assert.equal(gmail.origin,'https://mail.google.com');assert.equal(gmail.searchParams.get('body'),copied[2]);
  destination.value='copy';destination.dispatchEvent(new p.w.Event('change',{bubbles:true}));assert.equal(d.getElementById('providerOpenMail').classList.contains('hidden'),true);d.getElementById('providerCopyFullMail').click();await delay(0);assert.match(copied.at(-1),/Кому: water@example.org/);assert.equal(p.w.localStorage.getItem('komynalka_mail_destination'),'copy');
  assert.deepEqual(JSON.parse(p.storage()['komynalka_account_v1:anna']).local.addresses[0].records,legacy.addresses[0].records);assert.deepEqual(p.errors,[]);
 }finally{p.close();}
});
test('current-month water email is one action away from the dashboard transfer list',async()=>{
 const legacy=legacyAccount(hash),month=new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Kyiv'}).slice(0,7);
 legacy.addresses[0].records[0].month=month;legacy.addresses[0].records[0]._filled={water:true};
 legacy.addresses[0].prefs={...legacy.addresses[0].prefs,remindersEnabled:true,remWaterStart:1,remWaterEnd:31,showElectro:false,showGas:false};
 legacy.accountSettings={...legacy.accountSettings,providerCards:{'address:home':{'service:water':{email:'water@example.org',account:'6037'}}}};
 const {env}=environment({anna:legacy}),p=await page(env);
 try{
  await p.w.performLogin('anna',password,false);p.w.renderMonthlyTasks();const d=p.w.document,action=d.querySelector('[data-email-service="water"]');assert.ok(action);assert.match(action.textContent,/Лист: Вода/);
  assert.match(d.querySelector('[data-transfer-index="0"]').closest('.transfer-item').textContent,/лист готовий/);
  assert.equal(d.getElementById('dashAddBtn').dataset.action,'email');assert.match(d.getElementById('dashNextActionMeta').textContent,/Вода.*до/);
  d.getElementById('dashAddBtn').click();assert.ok(d.getElementById('providerEmailDialog').hasAttribute('open'));assert.equal(d.getElementById('providerEmailTo').value,'water@example.org');
  d.getElementById('providerEmailDialog').removeAttribute('open');action.click();assert.ok(d.getElementById('providerEmailDialog').hasAttribute('open'));
  d.getElementById('providerMarkSent').click();await delay(10);const saved=JSON.parse(p.storage()['komynalka_account_v1:anna']).local;
  assert.ok(saved.accountSettings.providerDeliveries['address:home']['service:water'][month].sentAt);assert.equal(saved.addresses[0].prefs.reminderCompletions.water,month);assert.match(d.getElementById('providerDeliveryStatus').textContent,/Надіслано/);
  assert.deepEqual(JSON.parse(p.storage()['komynalka_account_v1:anna']).local.addresses[0].records,legacy.addresses[0].records);assert.deepEqual(p.errors,[]);
 }finally{p.close();}
});
test('reminder overview names the next Kyiv day and never claims a disconnected channel will deliver',async()=>{
 const legacy=legacyAccount(hash);legacy.addresses[0].prefs={...legacy.addresses[0].prefs,remindersEnabled:true,remWaterStart:20,remWaterEnd:25,showElectro:false,showGas:false};
 const {env}=environment({anna:legacy}),p=await page(env);
 try{await p.w.performLogin('anna',password,false);p.w.openSettingsPanel('reminders');await delay(30);const d=p.w.document;
 assert.match(d.getElementById('reminderNextDate').textContent,/09:00/);assert.match(d.getElementById('reminderNextServices').textContent,/Вода/);
 assert.match(d.getElementById('reminderChannelsText').textContent,/Підключіть Push або Telegram/);
 assert.equal(d.getElementById('testTelegramBtn').classList.contains('hidden'),true);
 const time=d.getElementById('reminderTime');time.value='18:35';time.dispatchEvent(new p.w.Event('input',{bubbles:true}));time.dispatchEvent(new p.w.Event('change',{bubbles:true}));assert.match(d.getElementById('reminderNextDate').textContent,/18:35/);assert.equal(JSON.parse(p.storage()['komynalka_account_v1:anna']).local.accountSettings.reminderTime,'18:35');
 assert.deepEqual(JSON.parse(p.storage()['komynalka_account_v1:anna']).local.addresses[0].records,legacy.addresses[0].records);assert.deepEqual(p.errors,[]);
 }finally{p.close();}
});
test('address archive preserves data, pauses daily use and restores the complete address',async()=>{
 const legacy=legacyAccount(hash),second={id:'office',name:'Офіс',tariffs:{water:47.2,futureTariff:123},prefs:{remindersEnabled:true,showWater:true},records:[{id:77,month:'2026-09',total:901,customProof:'keep'}],customServices:[{id:'rent',name:'Оренда',defaultSum:'800'}],futureField:{keep:true}};
 legacy.addresses.push(second);const {env}=environment({anna:legacy}),p=await page(env);
 try{
  await p.w.performLogin('anna',password,false);p.w.openAddressModal();const d=p.w.document;
  d.querySelector('.addr-archive[data-id="office"]').click();await delay(20);
  let saved=JSON.parse(p.storage()['komynalka_account_v1:anna']).local,archived=saved.addresses.find(a=>a.id==='office');
  assert.ok(archived.archivedAt);assert.deepEqual(archived.records,second.records);assert.deepEqual(archived.futureField,{keep:true});assert.match(d.getElementById('addressModalSummary').textContent,/1.*архіві/);assert.equal(d.querySelector('[data-addr-id="office"]'),null);
  d.querySelector('.addr-restore[data-id="office"]').click();await delay(20);
  saved=JSON.parse(p.storage()['komynalka_account_v1:anna']).local;const restored=saved.addresses.find(a=>a.id==='office');assert.equal('archivedAt' in restored,false);assert.deepEqual(restored.records,second.records);assert.deepEqual(restored.futureField,{keep:true});
  d.querySelector('.addr-archive[data-id="home"]').click();await delay(20);saved=JSON.parse(p.storage()['komynalka_account_v1:anna']).local;assert.equal(saved.currentAddressId,'office');assert.ok(saved.addresses.find(a=>a.id==='home').archivedAt);assert.equal(d.getElementById('currentAddressDisplay').textContent,'Офіс');
  p.w.prompt=()=> 'не та назва';d.querySelector('.addr-del[data-id="home"]').click();assert.ok(JSON.parse(p.storage()['komynalka_account_v1:anna']).local.addresses.some(a=>a.id==='home'));
  p.w.prompt=()=> 'Мій дім';d.querySelector('.addr-del[data-id="home"]').click();assert.equal(JSON.parse(p.storage()['komynalka_account_v1:anna']).local.addresses.some(a=>a.id==='home'),false);d.getElementById('toastActionBtn').click();assert.ok(JSON.parse(p.storage()['komynalka_account_v1:anna']).local.addresses.find(a=>a.id==='home').archivedAt);await delay(100);assert.deepEqual(p.errors,[]);
 }finally{p.close();}
});

test('custom service archive hides daily controls, preserves history and restores the full configuration',async()=>{
 const legacy=legacyAccount(hash),service={id:'rent',name:'Оренда',defaultSum:'800',futureField:{keep:true}};legacy.addresses[0].customServices=[service];legacy.addresses[0].records[0]={...legacy.addresses[0].records[0],customData:{rent:{name:'Оренда',val:800}},customCost:800,total:951.9};
 const {env}=environment({anna:legacy}),p=await page(env);try{await p.w.performLogin('anna',password,false);p.w.openSettingsPanel('home');p.w.renderSettingsCustomServices();const d=p.w.document;
 d.querySelector('.cs-archive[data-id="rent"]').click();await delay(30);let saved=JSON.parse(p.storage()['komynalka_account_v1:anna']).local.addresses[0];assert.ok(saved.customServices[0].archivedAt);assert.deepEqual(saved.customServices[0].futureField,{keep:true});assert.equal(saved.records[0].customData.rent.val,800);assert.equal(d.getElementById('custom_rent'),null);assert.equal(p.w.KomunalkaProviders.services(saved).some(item=>item.id==='custom:rent'),false);assert.equal(p.w.KomunalkaMonth.readings(saved,'2026-08').services.some(item=>item.id==='rent'),false);
 d.querySelector('.cs-restore[data-id="rent"]').click();await delay(30);saved=JSON.parse(p.storage()['komynalka_account_v1:anna']).local.addresses[0];assert.equal(saved.customServices[0].archivedAt,undefined);assert.deepEqual(saved.customServices[0].futureField,{keep:true});assert.ok(d.getElementById('custom_rent'));assert.equal(saved.records[0].customData.rent.val,800);assert.deepEqual(p.errors,[]);
 }finally{p.close();}
});

test('feedback is sent from inside the app without exposing account records',async()=>{
 const legacy=legacyAccount(hash),{env,values}=environment({anna:legacy}),p=await page(env);try{await p.w.performLogin('anna',password,false);const d=p.w.document;p.w.openSettingsPanel('help');d.getElementById('feedbackType').value='idea';d.getElementById('feedbackMessage').value='Додайте зручний сімейний доступ';d.getElementById('feedbackContact').value='anna@example.com';d.getElementById('feedbackForm').dispatchEvent(new p.w.Event('submit',{bubbles:true,cancelable:true}));await delay(30);assert.match(d.getElementById('feedbackStatus').textContent,/Дякуємо/);const key=[...values.keys()].find(name=>name.startsWith('feedback:'));const feedback=JSON.parse(values.get(key));assert.equal(feedback.login,'anna');assert.equal(feedback.type,'idea');assert.equal('addresses' in feedback,false);assert.deepEqual(JSON.parse(values.get('anna')).addresses,legacy.addresses);assert.deepEqual(p.errors,[]);}finally{p.close();}
});
test('a visitor can report a login problem before authentication',async()=>{
 const {env,values}=environment(),p=await page(env);try{const d=p.w.document,dialog=d.getElementById('preAuthFeedbackDialog');assert.equal(dialog.closest('#appScreen'),null);d.getElementById('preAuthFeedbackOpen').click();assert.ok(dialog.hasAttribute('open'));assert.equal(dialog.closest('.hidden'),null);d.getElementById('preAuthFeedbackCategory').value='registration';d.getElementById('preAuthFeedbackMessage').value='Не вдається створити новий профіль';d.getElementById('preAuthFeedbackContact').value='guest@example.com';d.getElementById('preAuthFeedbackForm').dispatchEvent(new p.w.Event('submit',{bubbles:true,cancelable:true}));for(let i=0;i<100&&!/Дякуємо/.test(d.getElementById('preAuthFeedbackStatus').textContent);i++)await delay(20);assert.match(d.getElementById('preAuthFeedbackStatus').textContent,/Дякуємо/);const key=[...values.keys()].find(name=>name.startsWith('feedback:')),feedback=JSON.parse(values.get(key));assert.equal(feedback.source,'pre_auth');assert.equal(feedback.category,'registration');assert.equal(values.has('guest@example.com'),false);assert.deepEqual(p.errors,[]);}finally{p.close();}
});

test('a failed local provider save keeps the editor and prior data; retry succeeds',async()=>{
 const {env}=environment({anna:legacyAccount(hash)}),p=await page(env);
 try{await p.w.performLogin('anna',password,false);p.w.openSettingsPanel('providers');p.w.openProviderEditor('water');const d=p.w.document;d.getElementById('providerAccount').value='0007';const set=p.w.Storage.prototype.setItem;
 p.w.Storage.prototype.setItem=function(key,value){if(key==='komynalka_account_v1:anna')throw new Error('quota');return set.call(this,key,value);};d.getElementById('providerForm').dispatchEvent(new p.w.Event('submit',{bubbles:true,cancelable:true}));assert.ok(d.getElementById('providerDialog').hasAttribute('open'));assert.equal(d.getElementById('providerAccount').value,'0007');assert.equal(JSON.parse(p.storage()['komynalka_account_v1:anna']).local.accountSettings?.providerCards,undefined);
 p.w.Storage.prototype.setItem=set;d.getElementById('providerForm').dispatchEvent(new p.w.Event('submit',{bubbles:true,cancelable:true}));await p.w.syncToCloud();assert.equal(JSON.parse(p.storage()['komynalka_account_v1:anna']).local.accountSettings.providerCards['address:home']['service:water'].account,'0007');assert.deepEqual(p.errors,[]);
 }finally{p.close();}
});
test('an open provider editor cannot overwrite a newer card received by sync',async()=>{
 const {env}=environment({anna:legacyAccount(hash)}),p=await page(env);
 try{await p.w.performLogin('anna',password,false);p.w.openSettingsPanel('providers');p.w.openProviderEditor('water');const d=p.w.document;d.getElementById('providerAccount').value='old draft';const next=JSON.parse(p.storage()['komynalka_account_v1:anna']).local;next.accountSettings=p.w.KomunalkaProviders.update(next.accountSettings||{},'home','water',{account:'new from sync'});p.w.applySnapshot(next);
 d.getElementById('providerForm').dispatchEvent(new p.w.Event('submit',{bubbles:true,cancelable:true}));assert.match(d.getElementById('providerError').textContent,/іншому пристрої/);assert.equal(d.getElementById('providerAccount').value,'old draft');assert.equal(p.w.KomunalkaProviders.get(p.w.accountSnapshot().accountSettings,'home','water').account,'new from sync');assert.deepEqual(p.errors,[]);
 }finally{p.close();}
});

test('account export roundtrips and preview merge preserves current fields while adding new history',async()=>{
 const {env}=environment({anna:legacyAccount(hash)}),p=await page(env);
 try{await p.w.performLogin('anna',password,false);const response=await p.w.secureFetch('POST',{}, {action:'account_export'}),exported=await response.json();assert.deepEqual(JSON.parse(JSON.stringify(p.w.normalizeImportData(exported.export))).addresses,legacyAccount(hash).addresses);
 const imported=exported.export;imported.data.addresses[0].name='Imported name';imported.data.addresses[0].records.push({id:99,month:'2026-10',total:12.34,waterCost:12.34,unknown:'preserve'});
 const input=p.w.document.getElementById('importFileInput');Object.defineProperty(input,'files',{value:[{size:1024,text:async()=>JSON.stringify(imported)}],configurable:true});input.dispatchEvent(new p.w.Event('change',{bubbles:true}));await delay(10);assert.equal(p.w.document.getElementById('importPreviewDialog').hasAttribute('open'),true);p.w.document.getElementById('importPreviewConfirm').click();await delay(60);
 const data=JSON.parse(p.storage()['komynalka_account_v1:anna']).local;assert.equal(data.addresses[0].name,'Мій дім');assert.equal(data.addresses[0].records.length,2);assert.equal(data.addresses[0].records[0].total,151.9);assert.equal(data.addresses[0].records.find(r=>r.id===99).unknown,'preserve');assert.equal(JSON.parse(p.storage()['komynalka_account_v1:anna:backup:komynalka_pre_import_backup']).value.addresses[0].records.length,1);assert.deepEqual(p.errors,[]);
 }finally{p.close();}
});

test('meter replacement survives drafts and uses both meters in costs, history, CSV and email',async()=>{
  const original=legacyAccount(hash),{env}=environment({anna:original}),p=await page(env);let stored;
  try{
    await p.w.performLogin('anna',password,false);const d=p.w.document,month=d.getElementById('monthInput');month.value='2026-09';month.dispatchEvent(new p.w.Event('change',{bubbles:true}));
    d.getElementById('meterReplacementBtn').click();d.getElementById('replacementOldPrevious').value='129';d.getElementById('replacementOldFinal').value='134';d.getElementById('replacementNewInitial').value='10';d.getElementById('replacementDate').value='2026-09-15';
    d.getElementById('meterReplacementForm').dispatchEvent(new p.w.Event('submit',{bubbles:true,cancelable:true}));d.getElementById('wCur').value='13';d.getElementById('wCur').dispatchEvent(new p.w.Event('input',{bubbles:true}));p.w.calculatePreview();
    assert.equal(d.getElementById('wPrev').value,'10');stored=p.storage();assert.deepEqual(p.errors,[]);
  }finally{p.close();}
  const reopened=await page(env,stored,true);try{
    const w=reopened.w,d=w.document,month=d.getElementById('monthInput');month.value='2026-09';month.dispatchEvent(new w.Event('change',{bubbles:true}));assert.equal(d.getElementById('wCur').value,'13');assert.equal(JSON.parse(d.getElementById('meterEventsInput').value).wPrev.oldFinal,134);
    d.getElementById('utilityForm').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await delay(80);
    const state=JSON.parse(w.localStorage.getItem('komynalka_account_v1:anna')).local,address=state.addresses[0],rec=address.records.find(r=>r.month==='2026-09');assert.equal(rec.waterCost,792);assert.equal(rec.total,792);assert.deepEqual(address.records.find(r=>r.month==='2026-08'),original.addresses[0].records[0]);assert.match(w.createRecordCard(rec).textContent,/\+8 м³/);
    const meters=w.KomunalkaProviders.meterValues(address,'water','2026-09');assert.equal(meters[0].difference,'8');const draft=w.KomunalkaProviders.emailDraft(address,{id:'water',label:'Вода'},{email:'test@example.invalid',account:'123'},'2026-09');assert.match(draft.body,/різниця 8/);assert.match(draft.body,/старий 129 → 134/);assert.equal(draft.needsReview,true);let csv='';w.downloadBlob=text=>{csv=text;};w.exportCSV();assert.match(csv,/2026-09,8,792.00/);w.editRecordById(rec.id);await delay(60);assert.equal(d.getElementById('wPrev').value,'10');assert.equal(d.getElementById('wCur').value,'13');assert.deepEqual(reopened.errors,[]);
  }finally{reopened.close();}
});

function iosStandalone(w){Object.defineProperty(w.navigator,'userAgent',{value:'Mozilla/5.0 (iPhone; CPU iPhone OS 27_0 like Mac OS X)',configurable:true});Object.defineProperty(w.navigator,'standalone',{value:true,configurable:true});}
const redirectKey='komynalka_google_redirect_v1';
test('iPhone PWA uses redirect without a popup and preserves account data before navigation',async()=>{
 const {env}=environment({anna:legacyAccount(hash)});let redirects=0,popups=0;
 const p=await page(env,{komynalka_backup:'preserve-this'},false,'',null,(w,auth)=>{iosStandalone(w);auth.signInWithRedirect=async()=>{redirects++;};auth.signInWithPopup=async()=>{popups++;throw Error('PWA popup must not be used');};});
 try{p.w.document.getElementById('googleAuthBtn').click();await delay(20);assert.equal(redirects,1);assert.equal(popups,0);const intent=JSON.parse(p.w.sessionStorage.getItem(redirectKey));assert.equal(intent.intent,'login');assert.deepEqual(Object.keys(intent).sort(),['at','intent','owner']);assert.equal(p.w.localStorage.getItem('komynalka_backup'),'preserve-this');assert.match(p.w.document.getElementById('googleAuthStatus').textContent,/Переходимо до Google/);assert.deepEqual(p.errors,[]);}finally{p.close();}
});
test('iPad standalone with desktop user agent uses redirect while Safari tabs retain popup',async()=>{
 const {env}=environment(),p=await page(env);
 try{assert.equal(p.w.useGoogleRedirect(),false);Object.defineProperty(p.w.navigator,'platform',{value:'MacIntel',configurable:true});Object.defineProperty(p.w.navigator,'maxTouchPoints',{value:5,configurable:true});Object.defineProperty(p.w.navigator,'standalone',{value:true,configurable:true});assert.equal(p.w.useGoogleRedirect(),true);Object.defineProperty(p.w.navigator,'standalone',{value:false,configurable:true});assert.equal(p.w.useGoogleRedirect(),false);assert.deepEqual(p.errors,[]);}finally{p.close();}
});
test('verified redirect result opens the existing mapped account and retains readings and unknown fields',async()=>{
 const legacy=legacyAccount(hash),{env}=environment({anna:legacy});let verifiedRequests=0;
 const p=await page(env,{},false,'',(url,options,original)=>{if(options.headers?.Authorization==='Bearer verified-google-fixture'&&options.method==='GET'){verifiedRequests++;return Response.json({success:true,syncProtocol:2,data:{...legacy,linkedLogin:'anna',syncProtocol:2,revision:0}});}return original(url,options);},(w,auth)=>{w.sessionStorage.setItem(redirectKey,JSON.stringify({intent:'login',owner:null,at:Date.now()}));auth.getRedirectResult=async()=>({user:{uid:'google-owner',getIdToken:async()=> 'verified-google-fixture'}});});
 try{await delay(60);assert.ok(verifiedRequests);assert.equal(p.w.localStorage.getItem('k_login'),'anna');assert.equal(p.w.localStorage.getItem('k_uid'),'google-owner');assert.equal(p.w.sessionStorage.getItem(redirectKey),null);assert.deepEqual(JSON.parse(p.w.localStorage.getItem('komynalka_account_v1:anna')).local.addresses[0].records,legacy.addresses[0].records);assert.equal(p.w.document.getElementById('authScreen').classList.contains('hidden'),true);assert.deepEqual(p.errors,[]);}finally{p.close();}
});
test('cancelled or failed redirect gives visible recovery and never creates or deletes an account',async()=>{
 for(const failure of [null,{code:'auth/network-request-failed'}]){
  const {env,values}=environment({anna:legacyAccount(hash)});const before=values.get('anna');
  const p=await page(env,{komynalka_backup:'keep'},false,'',null,(w,auth)=>{w.sessionStorage.setItem(redirectKey,JSON.stringify({intent:'login',at:Date.now()}));auth.getRedirectResult=async()=>{if(failure)throw failure;return null;};});
  try{assert.equal(p.w.document.getElementById('authError').classList.contains('hidden'),false);assert.equal(p.w.document.getElementById('googleAuthBtn').disabled,false);assert.equal(p.w.localStorage.getItem('komynalka_backup'),'keep');assert.equal(p.w.sessionStorage.getItem(redirectKey),null);assert.equal(values.get('anna'),before);assert.equal(values.has('uid_undefined'),false);assert.deepEqual(p.errors,[]);}finally{p.close();}
 }
});
test('redirect initiation errors release the Google button and clear pending intent',async()=>{
 const {env}=environment(),p=await page(env,{},false,'',null,(w,auth)=>{iosStandalone(w);auth.signInWithRedirect=async()=>{throw {code:'auth/network-request-failed'};};});
 try{p.w.document.getElementById('googleAuthBtn').click();await delay(20);assert.equal(p.w.document.getElementById('googleAuthBtn').disabled,false);assert.equal(p.w.sessionStorage.getItem(redirectKey),null);assert.match(p.w.document.getElementById('authError').textContent,/Перевірте інтернет/);assert.deepEqual(p.errors,[]);}finally{p.close();}
});
test('Google redirect linking still requires the existing account password and never links automatically',async()=>{
 const {env,values}=environment({anna:legacyAccount(hash)});const initial=await page(env);let stored;
 try{await initial.w.performLogin('anna',password,false);stored=initial.storage();}finally{initial.close();}
 const before=values.get('anna');
 const p=await page(env,stored,false,'',null,(w,auth)=>{w.sessionStorage.setItem(redirectKey,JSON.stringify({intent:'link',owner:'anna',at:Date.now()}));auth.getRedirectResult=async()=>({user:{uid:'new-google-owner',getIdToken:async()=> 'fixture'}});});
 try{await delay(60);assert.equal(p.w.document.getElementById('linkAccountModal').classList.contains('hidden'),false);assert.equal(p.w.document.getElementById('laLogin').value,'anna');assert.equal(p.w.document.getElementById('laPass').value,'');assert.equal(values.has('google_new-google-owner'),false);assert.equal(values.get('anna'),before);assert.equal(p.w.localStorage.getItem('k_uid'),null);assert.deepEqual(p.errors,[]);}finally{p.close();}
});
test('a late redirect result cannot replace an account signed in by a newer action',async()=>{
 const {env}=environment({bob:legacyAccount(hash)});let release;
 const p=await page(env,{},false,'',null,(w,auth)=>{auth.getRedirectResult=()=>new Promise(resolve=>release=()=>resolve({user:{uid:'old-google',getIdToken:async()=> 'fixture'}}));});
 try{await p.w.performLogin('bob',password,false);release();await delay(30);assert.equal(p.w.localStorage.getItem('k_login'),'bob');assert.equal(p.w.localStorage.getItem('k_uid'),null);assert.deepEqual(p.errors,[]);}finally{p.close();}
});

test('first setup resumes per account and only changes an empty address after final confirmation',async()=>{
  const account=legacyAccount(hash);account.addresses[0].records=[];account.addresses[0].tariffs.customField='keep';const {env}=environment({anna:account}),p=await page(env);let stored;
  try{
    await p.w.performLogin('anna',password,false);const d=p.w.document,form=d.getElementById('onboardingForm');assert.ok(d.getElementById('onboardingDialog').hasAttribute('open'));
    const name=form.elements.namedItem('name');name.value='Моя квартира';name.dispatchEvent(new p.w.Event('input',{bubbles:true}));
    for(const key of ['showElectro','showGas','showHotWater']){const control=form.elements.namedItem(key);control.checked=false;control.dispatchEvent(new p.w.Event('input',{bubbles:true}));}
    d.getElementById('onboardingNext').click();assert.equal(d.getElementById('onboardingStep').textContent,'Крок 2 із 3');assert.match(d.getElementById('setupRecap').textContent,/Моя квартира.*Вода/);assert.equal(form.elements.namedItem('water').value,'99');
    form.elements.namedItem('water').value='56.7';form.elements.namedItem('water').dispatchEvent(new p.w.Event('input',{bubbles:true}));d.getElementById('onboardingLater').click();
    assert.equal(JSON.parse(p.storage()['komynalka_account_v1:anna']).local.addresses[0].name,'Мій дім');stored=p.storage();assert.deepEqual(p.errors,[]);
  }finally{p.close();}
  const reopened=await page(env,stored);try{await delay(80);const d=reopened.w.document,form=d.getElementById('onboardingForm');assert.equal(d.getElementById('onboardingStep').textContent,'Крок 2 із 3');assert.match(d.getElementById('setupRecap').textContent,/Моя квартира.*Вода/);assert.equal(form.elements.namedItem('water').value,'56.7');d.getElementById('onboardingNext').click();assert.equal(d.getElementById('onboardingStep').textContent,'Крок 3 із 3');form.elements.namedItem('wPrev').value='267';form.elements.namedItem('waterEmail').value='water@example.invalid';form.elements.namedItem('waterAccount').value='000042';form.elements.namedItem('wPrev').dispatchEvent(new reopened.w.Event('input',{bubbles:true}));d.getElementById('onboardingNext').click();await delay(80);const data=JSON.parse(reopened.storage()['komynalka_account_v1:anna']).local;assert.equal(data.addresses[0].name,'Моя квартира');assert.equal(data.addresses[0].tariffs.water,56.7);assert.equal(data.addresses[0].tariffs.customField,'keep');assert.equal(data.addresses[0].records.length,0);assert.equal(data.accountSettings.providerCards['address:home']['service:water'].account,'000042');assert.equal(d.getElementById('wPrev').value,'267');assert.equal(d.getElementById('onboardingDialog').hasAttribute('open'),false);assert.equal(d.getElementById('tabCalc').classList.contains('tab-active'),true);assert.deepEqual(reopened.errors,[]);}finally{reopened.close();}
});

test('setup cannot overwrite another account or a changed address',async()=>{
  const empty=legacyAccount(hash);empty.addresses[0].records=[];const {env}=environment({anna:empty,boris:legacyAccount(hash)}),p=await page(env);try{await p.w.performLogin('anna',password,false);const d=p.w.document;assert.ok(d.getElementById('onboardingDialog').hasAttribute('open'));await p.w.performLogin('boris',password,false);assert.equal(d.getElementById('onboardingDialog').hasAttribute('open'),false);d.getElementById('onboardingNext').click();const data=JSON.parse(p.storage()['komynalka_account_v1:boris']).local;assert.equal(data.addresses[0].records.length,1);assert.equal(data.addresses[0].records[0].total,151.9);assert.deepEqual(p.errors,[]);}finally{p.close();}
});

test('large history renders in pages and batch payment changes only visible records',async()=>{
  const account=legacyAccount(hash),base=account.addresses[0].records[0];account.addresses[0].records=Array.from({length:1000},(_,i)=>({...base,id:'large-'+i,month:`${1900+Math.floor(i/12)}-${String(i%12+1).padStart(2,'0')}`}));const {env}=environment({anna:account}),p=await page(env);try{await p.w.performLogin('anna',password,false);p.w.switchTab('tabHistory',2);const d=p.w.document;assert.match(d.getElementById('historyLoadMore').parentNode.textContent,/Показано 48 із 1000/);assert.equal(d.querySelector('.batch-pay-btn').disabled,true);d.querySelectorAll('.history-batch input').forEach(input=>input.click());d.querySelector('.batch-pay-btn').click();await delay(30);let data=JSON.parse(p.storage()['komynalka_account_v1:anna']).local.addresses[0].records;assert.equal(data.filter(record=>record.paymentStatus==='paid').length,48);assert.equal(data.filter(record=>record.paymentStatus==='partial').length,952);d.getElementById('historyLoadMore').click();assert.match(d.getElementById('historyLoadMore').parentNode.textContent,/Показано 96 із 1000/);d.getElementById('searchRecords').value='1900-01';p.w.renderRecords();assert.equal(d.getElementById('historyLoadMore'),null);data=JSON.parse(p.storage()['komynalka_account_v1:anna']).local.addresses[0].records;assert.equal(data.length,1000);assert.deepEqual(p.errors,[]);}finally{p.close();}
});

test('historical HTML readings are displayed as inert text in actual history cards, including guests',async()=>{
 const legacy=legacyAccount(hash),payload='<img src="missing" onerror="window.__executed=true">';legacy.addresses[0].records[0].wCur=payload;
 const {env}=environment({anna:legacy}),p=await page(env);
 try{await p.w.performLogin('anna',password,false);const card=p.w.createRecordCard(legacy.addresses[0].records[0]);assert.equal(card.querySelector('img'),null);assert.ok(card.textContent.includes(payload));assert.equal(p.w.__executed,undefined);assert.deepEqual(p.errors,[]);}finally{p.close();}
});

test('explicit zero custom charge replaces its prior value, preserving unrelated record and service metadata',async()=>{
 const legacy=legacyAccount(hash),a=legacy.addresses[0];a.customServices=[{id:'fixed',name:'Обслуговування',defaultSum:480}];Object.assign(a.records[0],{customCost:480,total:631.9,customData:{fixed:{name:'Обслуговування',val:480,legacy:{keep:true}}}});
 const {env}=environment({anna:legacy}),p=await page(env);try{
  await p.w.performLogin('anna',password,false);p.w.editRecordById(42);await delay(80);const d=p.w.document,input=d.getElementById('custom_fixed');input.value='0';input.dispatchEvent(new p.w.Event('input',{bubbles:true}));p.w.calculatePreview();assert.match(d.getElementById('entryReviewTotal').textContent,/151,90/);
  d.getElementById('utilityForm').dispatchEvent(new p.w.Event('submit',{bubbles:true,cancelable:true}));await p.w.syncToCloud();const r=JSON.parse(p.storage()['komynalka_account_v1:anna']).local.addresses[0].records[0];assert.equal(r.customCost,0);assert.equal(r.customData.fixed.val,0);assert.equal(r.customData.fixed.legacy.keep,true);assert.equal(r.total,151.9);assert.equal(r.customField,'preserve');assert.equal(r.paidAmount,50);assert.deepEqual(p.errors,[]);
 }finally{p.close();}
});

test('custom input and durable draft survive service changes; negative amounts cannot submit',async()=>{
 const legacy=legacyAccount(hash);legacy.addresses[0].customServices=[{id:'fixed',name:'Послуга',defaultSum:''}];const {env}=environment({anna:legacy}),p=await page(env);try{
  await p.w.performLogin('anna',password,false);const d=p.w.document;d.getElementById('monthInput').value='2027-02';d.getElementById('monthInput').dispatchEvent(new p.w.Event('change',{bubbles:true}));d.getElementById('custom_fixed').value='123';d.getElementById('custom_fixed').dispatchEvent(new p.w.Event('input',{bubbles:true}));
  d.getElementById('prefHotWater').checked=true;d.getElementById('prefHotWater').dispatchEvent(new p.w.Event('change',{bubbles:true}));assert.equal(d.getElementById('custom_fixed').value,'123');d.getElementById('recordNote').value='Note';d.getElementById('recordNote').dispatchEvent(new p.w.Event('input',{bubbles:true}));assert.equal(JSON.parse(p.storage()['komynalka_account_v1:anna:draft:home:2027-02']).custom_fixed,'123');
  d.getElementById('custom_fixed').value='-100';p.w.calculatePreview();assert.equal(d.getElementById('submitFormBtn').disabled,true);assert.equal(d.getElementById('entryReviewTotal').textContent,'—');assert.deepEqual(p.errors,[]);
 }finally{p.close();}
});

test('unfilled prior month stays unknown, and an absent night zone stays partial after reload',async()=>{
 const legacy=legacyAccount(hash),a=legacy.addresses[0];a.prefs={showWater:true,showElectro:true,showGas:false,electroTwoZone:true};a.records[0]._filled={water:false,electro:true};a.records[0].wCur=0;a.records[0].wPrev=0;
 const {env}=environment({anna:legacy}),p=await page(env);try{
  await p.w.performLogin('anna',password,false);const d=p.w.document;d.getElementById('monthInput').value='2026-09';d.getElementById('monthInput').dispatchEvent(new p.w.Event('change',{bubbles:true}));assert.equal(d.getElementById('wPrev').value,'');d.getElementById('dPrev').value='0';d.getElementById('dCur').value='10';d.getElementById('nPrev').value='';d.getElementById('nCur').value='';
  d.getElementById('utilityForm').dispatchEvent(new p.w.Event('submit',{bubbles:true,cancelable:true}));await p.w.syncToCloud();const saved=JSON.parse(p.storage()['komynalka_account_v1:anna']).local.addresses[0],r=saved.records.find(r=>r.month==='2026-09');assert.equal(r._enteredCurrent.nCur,false);assert.equal(p.w.KomunalkaMonth.readings(saved,'2026-09').services.find(s=>s.id==='electro').done,false);
  p.w.editRecordById(r.id);await delay(80);assert.equal(d.getElementById('nCur').value,'');assert.deepEqual(p.errors,[]);
 }finally{p.close();}
});

test('complete account export includes latest local changes and drafts even when cloud saving fails',async()=>{
 const {env}=environment({anna:legacyAccount(hash)}),p=await page(env);try{
  await p.w.performLogin('anna',password,false);p.w.__download=null;p.w.downloadBlob=content=>{p.w.__download=JSON.parse(content)};
  const fetch=p.w.fetch;p.w.fetch=async(url,options)=>{const body=JSON.parse(options?.body||'{}');if(Array.isArray(body.addresses))return new Response('{"success":false}',{status:503});return fetch(url,options);};
  p.w.openAddressModal();p.w.document.querySelector('.addr-edit').click();p.w.document.getElementById('addressName').value='Локальна нова назва';p.w.document.getElementById('addressSubmit').click();
  await p.w.exportCompleteAccount();assert.equal(p.w.__download.data.addresses[0].name,'Локальна нова назва');assert.equal(p.w.__download.data.addresses[0].records[0].customField,'preserve');assert.equal(p.w.__download.recovery.pending,true);assert.ok(Array.isArray(p.w.__download.localDrafts));assert.deepEqual(p.errors,[]);
 }finally{p.close();}
});

test('a delayed reconnect for the previous owner cannot replace the active account',async()=>{
 const anna=legacyAccount(hash),bob=legacyAccount(hash);bob.addresses[0].name='Другий акаунт';bob.addresses[0].records[0].note='Only Bob';
 const {env}=environment({anna,bob});let pause=false,release,started;const pending=new Promise(resolve=>started=resolve),gate=new Promise(resolve=>release=resolve);
 const p=await page(env,{},false,'',async(url,options,original)=>{if(pause&&options.method==='GET'){pause=false;const response=await original(url,options);started();await gate;return response;}return original(url,options);});
 try{await p.w.performLogin('anna',password,false);pause=true;p.w.dispatchEvent(new p.w.Event('online'));await pending;await p.w.performLogin('bob',password,false);release();await delay(50);assert.equal(p.w.localStorage.getItem('k_login'),'bob');const local=JSON.parse(p.storage()['komynalka_account_v1:bob']).local;assert.equal(local.addresses[0].name,'Другий акаунт');assert.deepEqual(local.addresses[0].records,bob.addresses[0].records);assert.deepEqual(p.errors,[]);}finally{release();p.close();}
});


test('a first bill can consist only of a configured fixed amount, including explicit zero',async()=>{
 for(const amount of [480,0]){
  const legacy=legacyAccount(hash);legacy.addresses[0].records=[];legacy.addresses[0].prefs={showWater:false,showElectro:false,showGas:false};legacy.addresses[0].customServices=[{id:'fixed',name:'Послуга',defaultSum:String(amount)}];
  const {env}=environment({anna:legacy}),p=await page(env);try{await p.w.performLogin('anna',password,false);const d=p.w.document;d.getElementById('monthInput').value='2027-05';d.getElementById('monthInput').dispatchEvent(new p.w.Event('change',{bubbles:true}));d.getElementById('utilityForm').dispatchEvent(new p.w.Event('submit',{bubbles:true,cancelable:true}));await p.w.syncToCloud();const records=JSON.parse(p.storage()['komynalka_account_v1:anna']).local.addresses[0].records;assert.equal(records.length,1);assert.equal(records[0].total,amount);assert.equal(records[0].customData.fixed.val,amount);assert.deepEqual(p.errors,[]);}finally{p.close();}
 }
});

test('single-zone is the default, explicit off wins, and a legacy two-zone record survives editing',async()=>{
  const legacy=legacyAccount(hash),baseAddress=legacy.addresses[0];
  Object.assign(baseAddress.prefs,{showElectro:true,electroTwoZone:false});
  const historic=baseAddress.records[0];
  Object.assign(historic,{dPrev:110,dCur:120,nPrev:0,nCur:9,electroCost:30,total:181.9,calculationMode:{twoZone:true,winter:true},
    _enteredCurrent:{dCur:true,nCur:true},_enteredPrevious:{wPrev:true,dPrev:true,nPrev:true},_meterEvents:{nPrev:{date:historic.month+'-08',oldPrevious:44,oldFinal:47,newInitial:0}}});
  const unknown={...structuredClone(baseAddress),id:'one-zone',records:[]};
  const implied={...structuredClone(baseAddress),id:'legacy-zones'};
  delete unknown.prefs.electroTwoZone;delete implied.prefs.electroTwoZone;
  legacy.addresses.push(unknown,implied);
  const {env}=environment({anna:legacy}),p=await page(env);
  try{
    await p.w.performLogin('anna',password,false);const d=p.w.document,get=id=>d.getElementById(id);
    p.w.editRecordById(historic.id);
    assert.equal(get('electroNightRow').hidden,true);assert.equal(get('nCur').disabled,true);
    get('recordNote').value='Edited with the night fields closed';
    get('recordNote').dispatchEvent(new p.w.Event('input',{bubbles:true}));
    get('utilityForm').dispatchEvent(new p.w.Event('submit',{bubbles:true,cancelable:true}));
    await p.w.flushSync();
    const current=JSON.parse(p.storage()['komynalka_account_v1:anna']).local.addresses[0].records[0];
    assert.equal(current.note,'Edited with the night fields closed');
    for(const key of ['nPrev','nCur','electroCost','total','paidAmount','tariffSnapshot'])assert.deepEqual(current[key],historic[key]);
    assert.deepEqual(current._meterEvents.nPrev,historic._meterEvents.nPrev);
    assert.equal(current._enteredPrevious.nPrev,true);
    assert.equal(current._enteredCurrent.nCur,true);
    assert.deepEqual(current.calculationMode,historic.calculationMode);
    p.w.selectAddress('one-zone');assert.equal(get('prefElectroTwoZone').checked,false);assert.equal(get('nPrev').disabled,true);
    p.w.selectAddress('legacy-zones');p.w.editRecordById(historic.id);assert.equal(get('prefElectroTwoZone').checked,true);
    assert.equal(get('electroNightRow').hidden,false);assert.equal(get('nCur').disabled,false);assert.equal(get('nCur').value,'9');
    assert.deepEqual(p.errors,[]);
  }finally{p.close();}
});

test('overview distinguishes missing, zero, partial and settled charges without rounding up',async()=>{
  const {env}=environment({anna:legacyAccount(hash)});
  const p=await page(env);
  try {
    await p.w.performLogin('anna',password,false);
    const el=id=>p.w.document.getElementById(id);
    for(const [record,percent,label] of [
      [{total:100,paymentStatus:'partial',paidAmount:38},38,'Сплачено 38%'],
      [{total:100,paymentStatus:'partial',paidAmount:99.99},99,'Сплачено 99%'],
      [{total:100,paymentStatus:'partial',paidAmount:0.01},0,'Сплачено <1%'],
      [{total:100,paymentStatus:'paid'},100,'Сплачено повністю'],
      [{total:100,paymentStatus:'charged'},0,'Сплачено 0%'],
      [{total:0},0,''],[undefined,0,'']
    ]){
      p.w.renderPaymentProgress(record);
      assert.equal(el('paymentProgress').hidden,!record?.total);
      assert.equal(el('paidRatio').value,percent);
      assert.equal(el('paidPercent').textContent,label);
      assert.equal(el('receiptDetails').hidden,!record);
    }
    for(const tab of ['History','Calc','Analytics','Settings','Dashboard']){
      el('btnTab'+tab).click();
      assert.ok(el('tab'+tab).classList.contains('tab-active'));
      assert.equal(p.w.document.querySelector('#bottomNav [aria-current="page"]').id,'btnTab'+tab);
      assert.equal(p.w.document.querySelectorAll('#bottomNav [aria-current="page"]').length,1);
    }
  } finally {p.close();}
});

test('entry shortcut focuses mistakes before blank readings and reopens a folded meter',async()=>{
  const {env}=environment({anna:legacyAccount(hash)}),p=await page(env);
  try {
    await p.w.performLogin('anna',password,false);
    p.w.editRecordById(42);
    const d=p.w.document,el=id=>d.getElementById(id);
    for(const value of ['1','']){
      el('wCur').value=value;
      p.w.calculatePreview();
      el('blockWaterDetails').open=false;
      el('entryJump').click();
      assert.equal(el('blockWaterDetails').open,true);
      assert.equal(d.activeElement.id,'wCur');
      assert.equal(el('wCur').value,value);
    }
  } finally {p.close();}
});

test('history totals cover all matches, respect search and reset without modifying records',async()=>{
  const account=legacyAccount(hash),home=account.addresses[0],base=home.records[0];
  home.records=Array.from({length:50},(_,i)=>({...base,id:'sum-'+i,month:'2020-01',note:i?'інше':'ремонт'}));
  const {env}=environment({anna:account}),p=await page(env);
  try{
    await p.w.performLogin('anna',password,false);
    const d=p.w.document,el=id=>d.getElementById(id);
    const amount=id=>Number(el(id).textContent.replace(/[^0-9,]/g,'').replace(',','.'));
    el('btnTabHistory').click();
    el('searchRecords').focus();
    assert.deepEqual(Array.from(el('historyYears').options,o=>o.value),['2020']);
    assert.equal(d.querySelector('.record-tags [data-payment]').dataset.payment,'partial');
    assert.equal(amount('resultTotal'),7595);
    assert.equal(amount('resultPaid'),2500);
    assert.equal(amount('resultDue'),5095);
    el('searchRecords').value='ремонт';
    p.w.renderRecords();
    assert.equal(amount('resultDue'),101.9);
    d.querySelector('[data-filter="paid"]').click();
    assert.equal(amount('resultTotal'),0);
    el('resetHistory').click();
    assert.equal(amount('resultDue'),5095);
    assert.equal(el('resetHistory').hidden,true);
  } finally {p.close();}
});

test('analytics uses calendar ranges, excludes ambiguous bills and preserves payment totals',async()=>{
  const account=legacyAccount(hash),home=account.addresses[0],base=home.records[0];
  home.records=['2026-02','2026-01','2025-11','2025-09','2025-09','2025-04','2025-02']
    .map((month,i)=>({...base,month,id:'range-'+i,wPrev:10,wCur:i===0?10:12.5,_enteredCurrent:{wCur:i!==1},total:100,paidAmount:25,paymentStatus:'partial',waterCost:100,electroCost:0,gasCost:0,hotWaterCost:0,customCost:0}));
  const {env}=environment({anna:account});
  const extra=await readFile(new URL('../analytics-workspace.js',import.meta.url),'utf8');
  const p=await page(env,{},false,'',null,null,extra+'\noptionalModules.set("analytics",Promise.resolve());');
  try{
    await p.w.performLogin('anna',password,false);
    const d=p.w.document,el=id=>d.getElementById(id);
    const amount=id=>Number(el(id).textContent.replace(/[^0-9,]/g,'').replace(',','.'));
    el('btnTabAnalytics').click();
    assert.equal(amount('trendTotal'),300);
    assert.match(el('trendCoverage').textContent,/кількома записами: 1/);
    for(const [months,n] of [[3,2],[6,3],[12,4]]){
      d.querySelector('[data-months="'+months+'"]').click();
      assert.equal(el('analyticsPlotButtons').children.length,n);
      assert.equal(amount('trendPaid'),25*n);
      assert.equal(amount('trendDue'),75*n);
      assert.equal(el('trendServices').querySelector('progress').value,10000*n);
    }
    el('usageMetrics').querySelector('[data-metric="water"]').click();
    const labels=[...el('analyticsPlotButtons').children].map(b=>b.getAttribute('aria-label'));
    assert.match(labels.at(-1),/0 м³/);
    assert.match(labels.at(-2),/немає показників/);
    assert.match(labels.at(-3),/2,5 м³/);
    assert.equal(amount('trendTotal'),400);
    for(const [metric,value] of [['paid','25'],['due','75'],['total','100']]){
      d.querySelector('[data-metric="'+metric+'"]').click();
      assert.ok(el('analyticsMonthTotal').textContent.includes(value+',00'));
    }
    assert.equal(el('serviceRing').querySelector('b').textContent,'100%');
    el('analyticsPlotButtons').firstElementChild.click();
    assert.equal(el('billSelectedPeriod').value,'range-5');
    el('btnTabDashboard').click();
    const before=JSON.stringify(p.w.currentAddressSnapshot());
    el('dashSavings').click();
    await Promise.resolve();
    assert.equal(d.activeElement.id,'usageTitle');
    assert.equal(el('billSelectedPeriod').value,'range-0');
    assert.equal(JSON.stringify(p.w.currentAddressSnapshot()),before);
    assert.deepEqual(p.errors,[]);
  }finally{p.close();}
});

test('profile address editor rejects blanks and duplicate names, supports cancel, rename and adding a home',async()=>{
  const {env}=environment({anna:legacyAccount(hash)}),p=await page(env);
  try{
    await p.w.performLogin('anna',password,false);
    const d=p.w.document,el=id=>d.getElementById(id);
    const snapshot=()=>JSON.parse(p.storage()['komynalka_account_v1:anna']).local;
    const initial=snapshot().addresses[0];
    el('btnTabSettings').click();
    el('profileHomes').click();
    assert.equal(el('profileHomeName').textContent,initial.name);
    el('addAddressBtn').click();
    for(const name of ['   ',initial.name.toUpperCase()]){
      el('addressName').value=name;
      el('addressSubmit').click();
      assert.ok(el('addressError').textContent);
      assert.equal(snapshot().addresses.length,1);
    }
    el('addressCancel').click();
    assert.equal(el('addressEditor').hidden,true);
    d.querySelector('.addr-edit').click();
    el('addressName').value='  Дім <тест>  ';
    el('addressSubmit').click();
    assert.equal(el('profileHomeName').textContent,'Дім <тест>');
    assert.equal(el('addressListModal').querySelector('тест'),null);
    el('addAddressBtn').click();
    el('addressName').value='Дача';
    el('addressSubmit').click();
    const state=snapshot();
    assert.equal(state.addresses.length,2);
    assert.deepEqual(state.addresses[0].records,initial.records);
    assert.equal(state.currentAddressId,state.addresses[1].id);
    assert.equal(el('profileHomeName').textContent,'Дача');
    assert.deepEqual(p.errors,[]);
  }finally{p.close();}
});

test('failed device write rolls back a renamed or new address without closing the form',async()=>{
  const {env}=environment({anna:legacyAccount(hash)}),p=await page(env);
  try{
    await p.w.performLogin('anna',password,false);
    const d=p.w.document,el=id=>d.getElementById(id),before=JSON.stringify(p.w.accountSnapshot());
    p.w.openAddressModal();
    const save=p.w.saveToLocal;
    p.w.saveToLocal=()=>false;
    for(const button of [d.querySelector('.addr-edit'),el('addAddressBtn')]){
      button.click();
      el('addressName').value='Дача';
      el('addressSubmit').click();
      assert.match(el('addressError').textContent,/пристрої/);
      assert.equal(JSON.stringify(p.w.accountSnapshot()),before);
      assert.equal(el('addressEditor').hidden,false);
      el('addressCancel').click();
    }
    p.w.saveToLocal=save;
  }finally{p.close();}
});

test('family link survives login, requires acceptance and opens a separate shared view',async()=>{
 const {env}=environment({anna:legacyAccount(hash),ivan:legacyAccount(hash)});
 const res=await worker.fetch(new Request('https://fixture.invalid',{method:'POST',headers:{Authorization:'Bearer login:'+btoa('anna')+':'+hash},body:JSON.stringify({action:'family',op:'invite',addressId:'home',role:'tenant'})}),env);
 const {code}=await res.json();
 const extra=await readFile(new URL('../family-ui.js',import.meta.url),'utf8');
 const p=await page(env,{},false,'/index.html#family='+code,null,null,';'+extra+'\noptionalModules.set("family",Promise.resolve());');
 try{
   const w=p.w,root=w.document.getElementById('familyContent');
   assert.equal(w.location.hash,'');
   await w.performLogin('ivan',password,false);await delay(80);
   assert.equal(root.querySelector('input')?.value,code);
   assert.equal(root.querySelector('details').open,true);
   assert.equal(root.textContent.includes('Доступні мені'),false);
   root.querySelectorAll('input')[1].value='Іван';
   await root.querySelector('details button').onclick();
   assert.equal(w.sessionStorage.getItem('familyInvite'),null);
   await [...root.querySelectorAll('button')].find(b=>b.textContent.includes('Мій дім')).onclick();
   assert.match(root.textContent,/Орендар/);
   assert.match(root.textContent,/101,90/);
   assert.doesNotMatch(root.textContent,/Позначити оплаченим|Оригінальна нотатка/);
   assert.deepEqual(p.errors,[]);
 }finally{p.close();}
});

async function familyReviewPage(){
 const account=legacyAccount(hash);
 account.addresses.push({...structuredClone(account.addresses[0]),id:'flat',name:'Друга адреса'});
 const {env,stores}=environment({anna:account,ivan:legacyAccount(hash)});
 async function api(login,op,params){
   const response=await worker.fetch(new Request('https://fixture.invalid',{method:'POST',headers:{Authorization:'Bearer login:'+btoa(login)+':'+hash},body:JSON.stringify({action:'family',op,...params})}),env);
   assert.equal(response.status,200);return response.json();
 }
 const {code,grant}=await api('anna','invite',{addressId:'flat',role:'tenant'});
 await api('ivan','accept',{code,name:'Іван'});
 const send=(reading,month='2026-09',meter='wCur')=>api('ivan','reading',{id:grant.id,month,meter,reading});
 const extra=await readFile(new URL('../family-ui.js',import.meta.url),'utf8');
 const p=await page(env,{},false,'',null,null,';'+extra+'\noptionalModules.set("family",Promise.resolve());');
 await p.w.performLogin('anna',password,false);
 const doc=p.w.document;
 const open=async()=>{p.w.switchTab('tabSettings');doc.querySelector('[data-settings-open="family"]').click();await delay(65);};
 const store=p.w.KomunalkaData.create(p.w.localStorage,'anna');
 return {p,send,open,store,doc,stores};
}
test('family review groups corrections, switches address and keeps payment and history untouched',async()=>{
 const {p,send,open,store,doc,stores}=await familyReviewPage();
 try{
   await send(130);await send(132.5);await send(42,'2026-09','nCur');
   await open();
   assert.equal(doc.querySelectorAll('.family-review').length,1);
   assert.equal(doc.querySelectorAll('.family-choice').length,2);
   assert.equal(doc.querySelector('.family-choice input[value=nCur]').disabled,true);
   assert.equal(doc.querySelector('.family-choice input[value=wCur]').checked,true);
   await doc.querySelector('.family-review button').onclick();
   assert.equal(doc.querySelector('.tab-active').id,'tabCalc');
   assert.equal(doc.getElementById('currentAddressDisplay').textContent,'Друга адреса');
   assert.equal(doc.getElementById('monthInput').value,'2026-09');
   assert.equal(doc.getElementById('wPrev').value,'129');
   assert.equal(doc.getElementById('wCur').value,'132.5');
   assert.equal(store.draft('flat','2026-09').wCur,'132.5');
   assert.equal(store.draft('home','2026-09'),null);
   assert.equal(stores.get('anna').get('account').value.addresses[1].records.length,1);
   await open();assert.equal(doc.querySelector('.family-choice input[value=wCur]'),null);
   await doc.querySelector('.family-event button').onclick();
   assert.equal(doc.querySelector('.tab-active').id,'tabCalc');
   assert.equal(doc.getElementById('wCur').value,'132.5');
   assert.deepEqual(p.errors,[]);
 }finally{p.close();}
});
test('family review protects existing drafts and detects new submissions before copying',async()=>{
 const {p,send,open,store,doc}=await familyReviewPage();
 try{
   store.saveDraft('flat','2026-08',{month:'2026-08',wCur:'136',note:'Моя нотатка'});
   await send(137,'2026-08');await open();
   const check=()=>doc.querySelector('.family-choice input');
   const apply=()=>doc.querySelector('.family-review button');
   assert.equal(check().checked,false);assert.equal(apply().disabled,true);
   check().click();await send(139,'2026-08');await apply().onclick();
   assert.equal(store.draft('flat','2026-08').wCur,'136');
   assert.match(doc.querySelector('.family-review').textContent,/139/);
   check().click();await apply().onclick();
   const draft=store.draft('flat','2026-08');
   assert.equal(draft.wCur,'139');assert.equal(draft.note,'Моя нотатка');
   assert.equal(draft.paymentStatus,'partial');assert.equal(draft.paidAmount,'50.00');
   assert.deepEqual(p.errors,[]);
 }finally{p.close();}
});
test('family review will not transfer a lower reading over an existing meter',async()=>{
 const {p,send,open,store,doc}=await familyReviewPage();
 try{
   await send(120);await open();await doc.querySelector('.family-review button').onclick();
   assert.equal(store.draft('flat','2026-09'),null);
   assert.equal(doc.getElementById('wCur').value,'');
   assert.equal(doc.getElementById('wPrev').value,'129');
   assert.deepEqual(p.errors,[]);
 }finally{p.close();}
});

test('financial plan persists per address, protects inherited settings and validates annual goals',async()=>{
 const legacy=legacyAccount(hash);
 legacy.accountSettings={k_budget:'2300'};
 legacy.addresses.push({...structuredClone(legacy.addresses[0]),id:'office',name:'Офіс'});
 const {env}=environment({anna:legacy});
 const extra=await readFile(new URL('../analytics-workspace.js',import.meta.url),'utf8');
 const p=await page(env,{},false,'',null,null,extra);
 try{
   await p.w.performLogin('anna',password,false);
   const el=id=>p.w.document.getElementById(id);
   el('btnTabAnalytics').click();
   assert.equal(el('planBase').value,'2300');
   const year=el('planYear').value;
   el('planBase').value='1800';el('planGoal').value='50000';el('planM11').value='3400';
   const save=()=>el('planForm').querySelector('button').click();
   save();assert.match(el('planStatus').textContent,/перевищує/);
   el('planGoal').value='600';save();
   assert.equal(el('budgetInput').value,'1800');
   await p.w.syncToCloud();
   const settings=JSON.parse(p.storage()['komynalka_account_v1:anna']).local.accountSettings;
   assert.equal(settings.k_budget,'2300');
   const saved=settings.budgets['address:home'];
   assert.equal(saved.years[year].months[year+'-12'],3400);
   assert.equal(saved.years[year].goal,600);
   p.w.selectAddress('office');el('btnTabAnalytics').click();
   assert.equal(el('planBase').value,'2300');
   assert.equal(el('planM11').value,'');
   assert.equal(el('planGoal').value,'');
   assert.deepEqual(p.errors,[]);
 }finally{p.close();}
});

test('financial plan retains input on quota failure and never overwrites newer settings',async()=>{
 const legacy=legacyAccount(hash);
 legacy.accountSettings={k_budget:'2300'};
 const {env}=environment({anna:legacy});
 const extra=await readFile(new URL('../analytics-workspace.js',import.meta.url),'utf8');
 const p=await page(env,{},false,'',null,null,extra);
 try{
   await p.w.performLogin('anna',password,false);
   const el=id=>p.w.document.getElementById(id);
   el('btnTabAnalytics').click();
   const save=()=>el('planForm').querySelector('button').click();
   el('planBase').value='1400';
   el('planBase').dispatchEvent(new p.w.Event('input',{bubbles:true}));
   const set=p.w.Storage.prototype.setItem;
   p.w.Storage.prototype.setItem=function(key,value){
     if(key==='komynalka_account_v1:anna')throw Error('quota');
     return set.call(this,key,value);
   };
   try{save();}finally{p.w.Storage.prototype.setItem=set;}
   assert.match(el('planStatus').textContent,/Не вдалося/);
   assert.equal(el('planBase').value,'1400');
   assert.equal(p.w.addressPlan().base,2300);
   el('budgetInput').value='2500';
   el('saveSettingsBtn').click();
   assert.equal(p.w.addressPlan().base,2500);
   save();
   assert.match(el('planStatus').textContent,/змінився/);
   assert.equal(p.w.addressPlan().base,2500);
   el('cancelPlan').click();
   assert.equal(el('planBase').value,'2500');
   assert.deepEqual(p.errors,[]);
 }finally{p.close();}
});

test('rent invoices use a separate snapshot, survive reload and never mark utilities paid',async()=>{
 const legacy=legacyAccount(hash),address=legacy.addresses[0];
 address.records=[{...address.records[0],month:'2026-01',total:700,paid:false,paymentStatus:'charged'}];
 legacy.addresses.push({...structuredClone(address),id:'office',name:'Офіс'});
 const {env}=environment({anna:legacy});
 const extra=await readFile(new URL('../rent.js',import.meta.url),'utf8');
 const p=await page(env,{},false,'',null,null,extra);
 try{
   await p.w.performLogin('anna',password,false);
   const el=id=>p.w.document.getElementById('rent'+id);
   const open=()=>{p.w.KomunalkaRent.open();el('Month').value='2026-01';el('Month').dispatchEvent(new p.w.Event('change'));};
   p.w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
   p.w.HTMLDialogElement.prototype.close=function(){this.open=false;};
   const original=JSON.stringify(p.w.currentAddressSnapshot().records);
   open();assert.equal(el('Utilities').value,'700,00');
   el('Tenant').value='Олена';el('Fee').value='10000';el('Received').value='5000';el('Save').click();
   assert.match(el('Text').value,/Олена/);assert.match(el('Text').value,/5\s?700,00/);
   await p.w.syncToCloud();
   assert.equal(JSON.stringify(p.w.currentAddressSnapshot().records),original);
   const saved=JSON.parse(p.storage()['komynalka_account_v1:anna']).local.accountSettings;
   assert.equal(saved.rentals['address:home']['2026-01'].received,500000);
   p.w.confirm=()=>true;
   el('Void').click();assert.equal(el('Preview').hidden,true);assert.match(el('Debt').textContent,/місяці · 0,00/);
   el('Void').click();assert.equal(el('Preview').hidden,false);assert.match(el('Debt').textContent,/5\s?700,00/);
   await p.w.syncToCloud();
   el('Close').click();p.w.selectAddress('office');open();assert.equal(el('Tenant').value,'');assert.equal(el('History').children.length,0);
   el('Close').click();p.w.selectAddress('home');p.w.currentAddressSnapshot().records[0].total=990;open();
   assert.equal(el('Utilities').value,'700,00');assert.equal(el('Import').hidden,false);
   el('Import').click();assert.equal(el('Utilities').value,'990,00');el('Reset').click();assert.equal(el('Utilities').value,'700,00');
   assert.deepEqual(p.errors,[]);
 }finally{p.close();}
});

test('energy plans persist per address without changing bills',async()=>{
 const legacy=legacyAccount(hash);
 legacy.addresses.push({...structuredClone(legacy.addresses[0]),id:'office',name:'Офіс'});
 const {env}=environment({anna:legacy});
 const extra=await readFile(new URL('../energy.js',import.meta.url),'utf8');
 const p=await page(env,{},false,'',null,null,extra);
 try{
   await p.w.performLogin('anna',password,false);
   p.w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
   p.w.HTMLDialogElement.prototype.close=function(){this.open=false;};
   const before=JSON.stringify(p.w.currentAddressSnapshot());
   const el=id=>p.w.document.getElementById('energy'+id);
   const field=k=>el('Dialog').querySelector('[name="'+k+'"]');
   const open=p.w.KomunalkaEnergy.open;
   open();el('Add').click();field('name').value='Світло';field('watts').value='26';
   field('hours').value='4,5';el('Save').click();assert.match(el('Status').textContent,/збережено/);
   await p.w.syncToCloud();
   assert.equal(JSON.stringify(p.w.currentAddressSnapshot()),before);
   assert.equal(JSON.parse(p.storage()['komynalka_account_v1:anna']).local.accountSettings.energy['address:home'].devices[0].hours,4.5);
   el('Close').click();p.w.selectAddress('office');open();assert.equal(field('name'),null);
   el('Close').click();p.w.selectAddress('home');open();assert.equal(field('name').value,'Світло');
   const cost=el('Cost').textContent;
   el('AddStation').click();
   assert.equal(el('Cost').textContent,cost);
   assert.match(el('Comparison').firstChild.textContent,/Вистачить/);
   el('Save').click();assert.match(el('Status').textContent,/Перевірте/);
   const second=el('Stations').lastChild;
   second.querySelector('[name=stationName]').value='Мала';
   second.querySelector('[name=wh]').value='268,8';
   second.querySelector('[name=limit]').value='500';
   el('Save').click();assert.match(el('Status').textContent,/збережено/);
   await p.w.syncToCloud();el('Close').click();open();
   assert.equal(el('Stations').children.length,2);
   assert.match(el('Comparison').lastChild.textContent,/Мала.*Бракує/);
   el('Stations').firstChild.querySelector('button').click();
   el('Save').click();await p.w.syncToCloud();el('Close').click();open();
   assert.equal(field('wh').value,'268.8');assert.equal(el('Stations').children.length,1);
   assert.equal(JSON.stringify(p.w.currentAddressSnapshot()),before);
   assert.deepEqual(p.errors,[]);
 }finally{p.close();}
});

test('a replaced session cannot finish listing devices, opening family data or exporting drafts',async()=>{
 const {env}=environment({anna:legacyAccount(hash)});
 const family=await readFile(new URL('../family-ui.js',import.meta.url),'utf8');
 const p=await page(env,{},false,'',null,null,';'+family+'\nwindow.rotateTestSession=()=>{sessionToken="replacement";};');
 try{
   const w=p.w,el=id=>w.document.getElementById(id);
   await w.performLogin('anna',password,false);
   const release=[];
   w.downloadBlob=()=>{w.downloadAttempted=true;};
   const original=w.secureFetch;
   w.secureFetch=async(method,params,body)=>{
     if(params?.['family-config'])return {json:async()=>({familyVersion:1})};
     if(!['family','session_list','account_export'].includes(body?.action))return original(method,params,body);
     return new Promise(resolve=>release.push(()=>resolve({ok:true,json:async()=>({
       success:true,sessions:[{id:'previous',deviceName:'PreviousDevice'}],
       grants:[],memberships:[],events:[],export:{data:{}}
     })})));
   };
   const jobs=[w.KomunalkaAccountTools.loadSessions(),w.KomunalkaFamily.open(),w.exportCompleteAccount()];
   await delay(15);
   assert.equal(release.length,3);
   w.rotateTestSession();
   for(const finish of release)finish();
   await Promise.all(jobs);
   assert.doesNotMatch(el('accountSessionsList').textContent,/PreviousDevice/);
   assert.equal(el('revokeOtherSessionsBtn').disabled,true);
   assert.equal(el('familyContent').querySelector('input'),null);
   assert.ok(!w.downloadAttempted);
 }finally{p.close();}
});

test('device controls require a confirmed response and disable bulk actions after refresh failure',async()=>{
 const {env}=environment({anna:legacyAccount(hash)}),p=await page(env);
 try{
   const w=p.w,el=id=>w.document.getElementById(id);
   await w.performLogin('anna',password,false);
   const calls=[],notices=[];
   w.showToast=text=>notices.push(text);
   w.showAppConfirm=async()=>true;
   let success=false,failList=false;
   w.secureFetch=async(_,params,body)=>{
     if(body.action==='session_list'){
       if(failList)throw Error('offline');
       return {ok:true,json:async()=>({success:true,sessions:[{id:'other',deviceName:'Tablet',createdAt:1,expiresAt:2}]})};
     }
     calls.push(body.action);
     return {ok:true,json:async()=>({success})};
   };
   await w.KomunalkaAccountTools.loadSessions();
   const button=el('accountSessionsList').querySelector('button');
   button.click();await delay(10);
   assert.equal(button.disabled,false);
   assert.match(notices.at(-1),/Не вдалося/);
   success=true;
   el('revokeOtherSessionsBtn').click();await delay(10);
   assert.deepEqual(calls,['session_revoke','session_revoke_others']);
   assert.match(notices.at(-1),/Інші сесії завершено/);
   failList=true;await w.KomunalkaAccountTools.loadSessions();
   assert.ok(el('revokeOtherSessionsBtn').disabled);
   assert.equal(el('accountSessionsList').querySelector('button'),null);
 }finally{p.close();}
});
