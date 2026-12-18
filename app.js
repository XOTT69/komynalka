// ============================================================
// КОМУНАЛКА PWA
// ============================================================
const $ = id => document.getElementById(id);
const fmt = new Intl.NumberFormat('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const WORKER_URL = "https://komunproga.mikolenko-anton1.workers.dev";
const APP_VERSION = document.querySelector('meta[name="app-version"]')?.content || 'dev';
const APP_BUILD=document.querySelector('meta[name="app-build"]')?.content||'local';
const APP_PUBLIC_URL = 'https://mykomunalka.pp.ua/';
const optionalModules=new Map();
function loadOptionalModule(name){
  const modules={inbox:'notifications.js',family:'family-ui.js',onboarding:'onboarding-ui.js',ai:'ai-chat.js',analytics:'analytics-workspace.js',image:'year-report-image.js',summary:'monthly-summary.js',providerMail:'provider-mail-ui.js',recovery:'recovery.js'};
  if(!modules[name])return Promise.reject(new Error('UNKNOWN_MODULE'));
  if(!optionalModules.has(name))optionalModules.set(name,new Promise((resolve,reject)=>{const script=document.createElement('script');script.src=modules[name];script.onload=()=>resolve();script.onerror=()=>{script.remove();optionalModules.delete(name);reject(new Error('MODULE_LOAD_FAILED'));};document.head.append(script);}));
  return optionalModules.get(name);
}
const MAX_ADDRESSES_FREE = 3;
const MAX_ADDRESSES_TOTAL = 10;
const LOCAL_BACKUP_KEY = 'komynalka_backup';
const PRE_IMPORT_BACKUP_KEY = 'komynalka_pre_import_backup';
const CHANGE_LOG_KEY = 'komynalka_change_log';
const CUSTOM_TARIFF_TEMPLATE_KEY = 'komynalka_tariff_template';
const CUSTOM_REMINDERS_KEY = 'komynalka_custom_reminders';
const COMMUNITY_TARIFF_KEY = 'komynalka_community_tariff';
const MAIL_DESTINATION_KEY = 'komynalka_mail_destination';
const DEVICE_META_PREFIX = 'komynalka_device_meta_v1';

const firebaseConfig = { apiKey: "AIzaSyBgRHmaHjg23BIZjJdCucwnmMFDX57XP80", authDomain: "pwakomun.firebaseapp.com", projectId: "pwakomun", storageBucket: "pwakomun.firebasestorage.app", messagingSenderId: "4437974770", appId: "1:4437974770:web:bf7d2f7bac35eff5707a6b" };
const GOOGLE_REDIRECT_KEY='komynalka_google_redirect_v1';
const GOOGLE_AUTH_HOSTS=['mykomunalka.pp.ua','www.mykomunalka.pp.ua','komynalka.vercel.app'];
if(window.location.protocol==='https:'&&GOOGLE_AUTH_HOSTS.includes(window.location.hostname))firebaseConfig.authDomain=window.location.hostname;
firebase.initializeApp(firebaseConfig);
function useGoogleRedirect(){
  const ios=/iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
  return ios&&(navigator.standalone===true||window.matchMedia('(display-mode: standalone)').matches)&&GOOGLE_AUTH_HOSTS.includes(window.location.hostname);
}

function dismissSplash(){const screen=$('splashScreen');if(!screen)return;screen.style.opacity='0';screen.style.pointerEvents='none';setTimeout(()=>screen.remove(),160);}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',dismissSplash,{once:true});else dismissSplash();

// =================== STATE ===================
let googleUser = null;
let activeStore = null, activeDrain = null, authUid = null;
let activeSettings = {};
const initialDeviceLogin = localStorage.getItem('k_login');
let syncProtocol = 0;
let draftContext = null;
let draftDirty = false;
let sessionLogin = localStorage.getItem('k_login');
let sessionPass  = localStorage.getItem('k_passHash');
let sessionToken = localStorage.getItem('k_session');
let accountHasPassword = false;
let displayName  = localStorage.getItem('k_display_name') || '';
let currentFilter = 'all';
let historyVisibleLimit=48,historyViewKey='';
let syncState = 'synced';
const defaultTariffs = { water: 30.38, hotWater: 100.00, electroBase: 4.32, electroWinter: 2.64, winterLimit: 2000, nightCoef: 0.5, gas: 7.96 };
const defaultPrefs   = { showWater: true, showHotWater: false, showElectro: true, showGas: true, electroTwoZone: false, electroWinter: true, selectedTariffPreset: '', remindersEnabled: false, remWaterStart: 1, remWaterEnd: 5, remElectroStart: 28, remElectroEnd: 3, remGasStart: 1, remGasEnd: 5, familyRole: 'owner' };
const TARIFF_PRESETS = [
  { id: 'kyiv-typical', name: 'Київ / типовий постачальник', tariffs: { water: 30.38, hotWater: 100.00, electroBase: 4.32, electroWinter: 2.64, winterLimit: 2000, nightCoef: 0.5, gas: 7.96 } },
  { id: 'lviv-typical', name: 'Львів / типовий постачальник', tariffs: { water: 32.64, hotWater: 100.00, electroBase: 4.32, electroWinter: 2.64, winterLimit: 2000, nightCoef: 0.5, gas: 7.96 } },
  { id: 'odesa-typical', name: 'Одеса / типовий постачальник', tariffs: { water: 35.16, hotWater: 100.00, electroBase: 4.32, electroWinter: 2.64, winterLimit: 2000, nightCoef: 0.5, gas: 7.96 } },
  { id: 'dnipro-typical', name: 'Дніпро / типовий постачальник', tariffs: { water: 31.36, hotWater: 100.00, electroBase: 4.32, electroWinter: 2.64, winterLimit: 2000, nightCoef: 0.5, gas: 7.96 } },
  { id: 'kharkiv-typical', name: 'Харків / типовий постачальник', tariffs: { water: 33.72, hotWater: 100.00, electroBase: 4.32, electroWinter: 2.64, winterLimit: 2000, nightCoef: 0.5, gas: 7.96 } },
];
const defaultCustomServices = [{ id: "s1", name: "Квартплата", defaultSum: "" }, { id: "s2", name: "Сміття", defaultSum: "" }];
let addresses = [], currentAddressId = 'default', isGuest = false, tariffs = {}, prefs = {}, records = [], customServices = [];
const nightElectricityEnabled=()=>Boolean(prefs.showElectro)&&prefs.electroTwoZone===true;
function hasRecordedNightZone(record){
  return Boolean(record?._meterEvents?.nPrev||record?._enteredPrevious?.nPrev===true||
    record?._enteredCurrent?.nCur===true||Number(record?.nPrev)>0||Number(record?.nCur)>0);
}
function addressTwoZone(address){
  const saved=address.prefs?.electroTwoZone;
  if(saved==null)return (address.records||[]).some(record=>record.calculationMode?.twoZone===true||hasRecordedNightZone(record));
  return saved===true||saved==='true'||saved===1||saved==='1';
}
const activeCustomServices=()=>KomunalkaServices.active(customServices);
let currentCalc = { waterCost: 0, hotWaterCost: 0, electroCost: 0, gasCost: 0, customCost: 0, total: 0 };
const urlParamsObj  = new URLSearchParams(window.location.search);
function captureFamilyInvite(){
  const code=location.hash.match(/^#family=([a-f0-9]{64}\.[a-f0-9]{64})$/)?.[1];
  if(code){
    try{sessionStorage.setItem('familyInvite',code);}catch{return code;}
    history.replaceState(null,'',location.pathname+location.search);
    return code;
  }
  try{return sessionStorage.getItem('familyInvite');}catch{return null;}
}
let familyInvite=captureFamilyInvite();
const urlShareToken = urlParamsObj.get('share');

// =================== DEVICE FINGERPRINT ===================
function getDeviceFingerprint() {
  let fp = localStorage.getItem('k_device_fp');
  if (!fp) {
    const raw = navigator.userAgent + navigator.language + screen.width + 'x' + screen.height + new Date().getTimezoneOffset();
    let hash = 0;
    for (let i = 0; i < raw.length; i++) { const chr = raw.charCodeAt(i); hash = ((hash << 5) - hash) + chr; hash |= 0; }
    fp = Math.abs(hash).toString(36) + Date.now().toString(36);
    localStorage.setItem('k_device_fp', fp);
  }
  return fp;
}
const DEVICE_FP = getDeviceFingerprint();

// =================== UTILS ===================
let toastTimeout;
function showToast(msg, icon = '✅') {
  const t = $('toast'); if (!t) return;
  $('toastMsg').innerText = msg;
  $('toastIcon').innerText = icon;
  t.style.pointerEvents = 'none';
  t.classList.remove('-translate-y-24', 'opacity-0');
  try { haptic(icon === '✅' ? 'success' : icon === '❌' || icon === '⚠️' ? 'error' : 'notification'); } catch(e) {}
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => t.classList.add('-translate-y-24', 'opacity-0'), 2500);
}

function showActionToast(msg, actionText, onAction, icon = '✅') {
  const t = $('toast'); if (!t) return showToast(msg, icon);
  const msgEl = $('toastMsg'), iconEl = $('toastIcon');
  if (!msgEl || !iconEl) return showToast(msg, icon);
  iconEl.innerText = icon;
  msgEl.innerHTML = `${escapeHtml(msg)} <button type="button" id="toastActionBtn" class="ml-2 underline underline-offset-2 font-black">${escapeHtml(actionText)}</button>`;
  t.style.pointerEvents = 'auto';
  t.classList.remove('-translate-y-24', 'opacity-0');
  try { haptic('notification'); } catch(e) {}
  $('toastActionBtn')?.addEventListener('click', () => {
    clearTimeout(toastTimeout);
    t.classList.add('-translate-y-24', 'opacity-0');
    t.style.pointerEvents = 'none';
    onAction();
  });
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => { t.classList.add('-translate-y-24', 'opacity-0'); t.style.pointerEvents = 'none'; }, 6000);
}

function vibe(pattern = 10) { try { if (navigator.vibrate) navigator.vibrate(Array.isArray(pattern) ? pattern : [pattern]); } catch(e) {} }
const hapticPatterns = { light:[5], medium:[10], heavy:[20], success:[10,50,10], error:[50,30,50], notification:[15,100,15], tabSwitch:[3] };
function haptic(type) { vibe(hapticPatterns[type] || hapticPatterns.light); }

async function getHash(t) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t));
  return Array.from(new Uint8Array(b)).map(x => x.toString(16).padStart(2,'0')).join('');
}

function setSyncState(state) {
  syncState=state;
  const labels={synced:'Збережено у хмарі',syncing:'Синхронізація…',pending:'Збережено на пристрої',offline:'Офлайн · дані на пристрої',error:'Не вдалося синхронізувати',conflict:'Потрібно узгодити зміни'};
  const dot=$('syncDotHeader');if(dot)dot.className=`sync-dot ${state}`;
  if($('syncStatusText'))$('syncStatusText').textContent=labels[state]||state;
  if(state==='synced'&&sessionLogin)writeDeviceMeta({lastSyncedAt:Date.now()});
  renderDataHealth();
}
function deviceMetaKey(){return `${DEVICE_META_PREFIX}:${encodeURIComponent(sessionLogin||initialDeviceLogin||'device')}`;}
function readDeviceMeta(){try{return JSON.parse(localStorage.getItem(deviceMetaKey())||'{}');}catch{return {};}}
function writeDeviceMeta(patch){try{localStorage.setItem(deviceMetaKey(),JSON.stringify({...readDeviceMeta(),...patch}));}catch{}renderDataHealth();}
function formatDeviceTime(value){if(!value)return null;const date=new Date(value);if(Number.isNaN(date.getTime()))return null;return new Intl.DateTimeFormat('uk-UA',{dateStyle:'medium',timeStyle:'short'}).format(date);}
function renderDataHealth(){
  if($('dataBuildVersion'))$('dataBuildVersion').textContent=`${APP_VERSION} / ${APP_BUILD}`;
  const summary=$('dataHealthSummary');if(!summary)return;
  const labels={synced:'Зміни синхронізовано з хмарою',syncing:'Надсилаємо зміни у хмару…',pending:'Нові зміни збережено на цьому пристрої',offline:'Офлайн: працюємо з локальною копією',error:'Синхронізація потребує уваги',conflict:'Потрібно обрати правильну версію даних'};
  const state=activeStore?.read?.(),meta=readDeviceMeta();
  summary.textContent=labels[syncState]||'Стан даних невідомий';
  if($('dataLastSync'))$('dataLastSync').textContent=formatDeviceTime(meta.lastSyncedAt)||'Ще не синхронізовано';
  if($('dataLastExport'))$('dataLastExport').textContent=formatDeviceTime(meta.lastExportAt)||'Ще не створено';
  if($('dataPendingState'))$('dataPendingState').textContent=state?.conflict?'Є конфлікт':state?.pending?'Очікують синхронізації':'Немає';
  if($('dataAppVersion'))$('dataAppVersion').textContent=APP_VERSION;
  if($('appVersion'))$('appVersion').textContent=APP_VERSION;
}
function accountSnapshot(){return {addresses,currentAddressId,accountSettings:activeSettings};}
function saveToLocal() {
  if(isGuest||!activeStore)return false;
  try {activeStore.stage(accountSnapshot());return true;}
  catch(e){setSyncState('error');showToast('Не вдалося зберегти на пристрої. Зробіть JSON-копію перед закриттям.','❌');return false;}
}
function loadFromLocal(key=LOCAL_BACKUP_KEY) {
  try {
    if(activeStore)return key===LOCAL_BACKUP_KEY?activeStore.read()?.local:activeStore.backup(key);
    return null;
  }catch(e){return null;}
}
function backupCurrentState(key=LOCAL_BACKUP_KEY) {
  try {if(!activeStore||isGuest)return false;syncCurrentAddress();activeStore.saveBackup(key,accountSnapshot());return true;}
  catch(e){showToast('Копію не створено. Дані не замінено.','❌');return false;}
}
function applySnapshot(snapshot){addresses=KomunalkaData.copy(snapshot.addresses);currentAddressId=snapshot.currentAddressId||addresses[0]?.id||'default';activeSettings=KomunalkaData.copy(snapshot.accountSettings||{});loadCurrentAddress();}
function restoreFromLocalBackup(key=LOCAL_BACKUP_KEY) {
  try {const backup=loadFromLocal(key);const normalized=normalizeImportData(backup);if(!normalized)return false;applySnapshot(normalized);syncToCloud();return true;}
  catch(e){showToast('Копія потребує перевірки. Оригінал збережено.','⚠️');return false;}
}
const accountStorage={
  getItem(key){return activeStore?(activeSettings[key]??null):null;},
  setItem(key,value){if(!activeStore||isGuest)return;activeSettings[key]=String(value);debouncedSync();},
  removeItem(key){if(!activeStore||isGuest)return;delete activeSettings[key];debouncedSync();}
};

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str == null ? '' : String(str);
  return div.innerHTML;
}

function escapeAttr(str) {
  return escapeHtml(str).replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function createTariffSnapshot() {
  return records.find(r=>r.month===$('monthInput')?.value)?.tariffSnapshot || { ...tariffs, savedAt: new Date().toISOString() };
}

function clampMoney(value, max = Infinity) {
  const num = parseFloat(value);
  if (!Number.isFinite(num)) return 0;
  return Math.min(Math.max(num, 0), Number.isFinite(max) ? Math.max(max, 0) : num);
}

function getPaymentStatus(rec) {
  const status = rec?.paymentStatus;
  if (status === 'paid' || status === 'partial' || status === 'charged') return status;
  return rec?.paid ? 'paid' : 'charged';
}

function getPaidAmount(rec) {
  const total = Math.max(0, normalizeNumber(rec?.total));
  const status = getPaymentStatus(rec);
  if (status === 'paid') return total;
  if (status === 'partial') return clampMoney(rec?.paidAmount, total);
  return 0;
}

function getOutstandingAmount(rec) {
  return Math.max(0, Math.max(0, normalizeNumber(rec?.total)) - getPaidAmount(rec));
}

function isRecordPaid(rec) {
  return getOutstandingAmount(rec) <= 0;
}

function getPaymentLabel(rec) {
  const status = getPaymentStatus(rec);
  if (status === 'paid') return 'Оплачено';
  if (status === 'partial') return 'Частково';
  return 'Нараховано';
}

function formatPaymentDate(value){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(String(value||'')))return '';
  const date=new Date(value+'T12:00:00');return Number.isFinite(date.getTime())?date.toLocaleDateString('uk-UA',{day:'numeric',month:'long',year:'numeric'}):'';
}

function kyivDateKey(date=new Date()){
  const parts=KomunalkaReminders.calendar(date);return `${KomunalkaReminders.monthKey(parts.year,parts.month)}-${String(parts.day).padStart(2,'0')}`;
}

function setRecordPayment(rec, status, amount, details={}) {
  const total = Math.max(0, normalizeNumber(rec?.total));
  rec.paymentStatus = status === 'paid' || status === 'partial' ? status : 'charged';
  rec.paidAmount = rec.paymentStatus === 'paid' ? total : rec.paymentStatus === 'partial' ? clampMoney(amount, total) : 0;
  rec.paid = rec.paymentStatus === 'paid';
  if (rec.paymentStatus === 'partial' && rec.paidAmount <= 0) rec.paymentStatus = 'charged';
  if(rec.paymentStatus==='charged'){delete rec.paymentDate;delete rec.paymentReference;return;}
  if(Object.prototype.hasOwnProperty.call(details,'paymentDate')){const date=String(details.paymentDate||'');if(/^\d{4}-\d{2}-\d{2}$/.test(date))rec.paymentDate=date;else delete rec.paymentDate;}
  if(Object.prototype.hasOwnProperty.call(details,'paymentReference')){const reference=String(details.paymentReference||'').trim().slice(0,120);if(reference)rec.paymentReference=reference;else delete rec.paymentReference;}
}

function getFamilyRole() {
  if (isGuest) return 'view';
  return prefs.familyRole || defaultPrefs.familyRole;
}

function canEditData() {
  const role = getFamilyRole();
  return role === 'owner' || role === 'edit';
}

function requireEdit(message = 'Режим перегляду: редагування недоступне') {
  if (canEditData()) return true;
  showToast(message, '🔒');
  return false;
}

function updateFamilyRoleHint() {
  const hint = $('familyRoleHint');
  if (!hint) return;
  const role = getFamilyRole();
  hint.textContent = role === 'owner' ? 'Усі дії доступні в цьому акаунті. Цей перемикач не надає доступ іншим людям.' : role === 'edit' ? 'Редагування дозволяє додавати записи, але без ролі власника.' : 'Перегляд блокує додавання, оплату, редагування й видалення.';
}

function applyAccessMode() {
  const locked = !canEditData();
  const form = $('utilityForm');
  if (form) {
    form.querySelectorAll('input, select, textarea, button').forEach(el => {
      el.disabled = locked || Boolean(el.closest('#electroNightRow[hidden]'));
      el.classList.toggle('opacity-60', locked);
    });
    form.classList.toggle('pointer-events-none', locked);
  }
  if ($('btnClearFields')) {
    $('btnClearFields').disabled = locked;
    $('btnClearFields').classList.toggle('opacity-60', locked);
  }
  updateFamilyRoleHint();
}

function getChangeLog() {
  try {
    const log = JSON.parse(accountStorage.getItem(CHANGE_LOG_KEY) || '[]');
    return Array.isArray(log) ? log : [];
  } catch(e) {
    return [];
  }
}

function addChangeLog(type, details = {}) {
  const entry = { id: Date.now() + Math.random(), ts: new Date().toISOString(), type, details };
  try {
    const log = [entry, ...getChangeLog()].slice(0, 80);
    accountStorage.setItem(CHANGE_LOG_KEY, JSON.stringify(log));
  } catch(e) {}
}

// =================== DISPLAY NAME ===================
function updateDisplayName() {
  const nameEl    = $('userDisplayName');
  const accountEl = $('accountLoginDisplay');
  const inputEl   = $('displayNameInput');
  const greetEl   = $('userGreeting');
  $('profileInitials').textContent=(displayName||sessionLogin||'•').trim().split(/\s+/).slice(0,2).map(word=>Array.from(word)[0]).join('').toLocaleUpperCase('uk-UA');
  if (nameEl)    nameEl.textContent    = displayName || sessionLogin || '—';
  if (accountEl) accountEl.textContent = sessionLogin || '—';
  if (inputEl)   inputEl.value         = displayName;
  if (greetEl) {
    const hour = new Date().getHours();
    const greeting = hour < 6 ? 'Доброї ночі' : hour < 12 ? 'Доброго ранку' : hour >= 18 ? 'Доброго вечора' : 'Привіт';
    greetEl.textContent = displayName ? `${greeting}, ${displayName.split(' ')[0]}!` : `${greeting}!`;
  }
}

async function saveDisplayName() {
  const input = $('displayNameInput');
  if (!input) return;
  const newName = input.value.trim().slice(0, 50);
  try {
    const res  = await secureFetch('POST', {}, { action: 'update_name', displayName: newName });
    const data = await res.json();
    if (data.success) {
      displayName = newName;
      localStorage.setItem('k_display_name', displayName);
      updateDisplayName();
      showToast("Ім'я збережено! ✓");
    } else {
      showToast('Помилка збереження', '❌');
    }
  } catch(e) {
    showToast('Помилка мережі', '❌');
  }
}

// =================== SECURE FETCH ===================
async function secureFetch(method, params = {}, body = null, extra = {}) {
  let url = WORKER_URL;
  const headers = { 'Content-Type': 'application/json', 'X-Device-FP': DEVICE_FP };
  const uid = authUid;
  if (uid) {
    const user=googleUser||firebase.auth().currentUser;
    if(!user||user.uid!==uid)throw new Error('Увійдіть через Google ще раз');
    headers['Authorization'] = `Bearer ${await user.getIdToken()}`;
  } else if (sessionLogin && sessionToken) {
    headers['Authorization'] = `Bearer ${sessionToken}`;
  } else if (sessionLogin && sessionPass) {
    headers['Authorization'] = `Bearer login:${btoa(unescape(encodeURIComponent(sessionLogin)))}:${sessionPass}`;
  }
  const urlP = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => { if (v != null) urlP.set(k, v); });
  const qs = urlP.toString();
  if (qs) url += '?' + qs;
  const options = { method, headers, cache: 'no-store',...(extra.signal?{signal:extra.signal}:{}) };
  if (body && method === 'POST') options.body = JSON.stringify(body);
  const res = await fetch(url, options);
  if (res.status === 429) {
    showToast('Забагато запитів. Зачекайте хвилину.', '⏳');
  }
  return res;
}

let adminAccessCheck = 0;
async function refreshAdminEntry() {
  const link = $('adminPanelLink');
  if (!link) return;
  const check = ++adminAccessCheck;
  const owner = sessionLogin, uid = authUid;
  link.classList.add('hidden');
  if (isGuest || !owner || (!uid && !sessionToken && !sessionPass)) return;
  try {
    const response = await secureFetch('GET', { 'admin-access': 1 });
    if (!response.ok) return;
    const result = await response.json();
    if (check === adminAccessCheck && owner === sessionLogin && uid === authUid && result.success && result.allowed === true) link.classList.remove('hidden');
  } catch { /* Keep the private entry hidden while offline or unauthenticated. */ }
}

// =================== BROADCAST ===================
async function checkBroadcast() {
  try {
    const res = await secureFetch('POST', {}, { action: 'get_broadcast' });
    if (!res.ok) return;
    const data = await res.json();
    if (data.success && data.message) {
      const lastSeen = localStorage.getItem('k_broadcast_seen') || '';
      if (data.date !== lastSeen) showBroadcastBanner(data.message, data.date);
    }
  } catch(e) {}
}

function showBroadcastBanner(message, date) {
  const existing = $('broadcastBanner');
  if (existing) existing.remove();
  const banner = document.createElement('div');
  banner.id = 'broadcastBanner';
  banner.className = 'fixed top-0 left-0 right-0 z-[800] bg-gradient-to-r from-indigo-600 to-purple-600 text-white px-5 py-4 flex items-center gap-3 shadow-xl';
  const icon=document.createElement('span');icon.className='text-lg';icon.textContent='📢';
  const copy=document.createElement('p');copy.className='flex-1 text-sm font-bold';copy.textContent=String(message||'');
  const close=document.createElement('button');close.type='button';close.className='px-3 py-1.5 bg-white/20 rounded-lg text-xs font-bold active:scale-95';close.setAttribute('aria-label','Закрити оголошення');close.textContent='✕';close.addEventListener('click',()=>dismissBroadcast(date));
  banner.append(icon,copy,close);
  document.body.appendChild(banner);
}
function dismissBroadcast(date) { localStorage.setItem('k_broadcast_seen', date); $('broadcastBanner')?.remove(); }
window.dismissBroadcast = dismissBroadcast;

// =================== SYNC ===================
let syncDebounceTimer;
function bindAccount(owner,remote,revision,protocol){
  const nextStore=KomunalkaData.create(localStorage,owner);
  const state=nextStore.initialize(remote,revision);
  activeStore=nextStore;
  for(const id of ['enablePushBtn','disablePushBtn','testPushBtn','testPushRouteBtn','telegramConnect','telegramDisconnect','testTelegramBtn','testTelegramRouteBtn'])if($(id))$(id).disabled=false;
  for(const id of ['pushTestStatus','telegramTestStatus','pushRouteTestStatus','telegramRouteTestStatus'])if($(id)){$(id).textContent='';$(id).classList.add('hidden');}
  if($('reminderTestOptions')){$('reminderTestOptions').open=false;$('reminderTestOptions').hidden=true;$('reminderTestMonth').value='';}
  if($('telegramBotAccess'))$('telegramBotAccess').checked=false;
  pushConnectionState='unknown';telegramConnectionState='unknown';
  if($('telegramOpenLink')){$('telegramOpenLink').removeAttribute('href');$('telegramOpenLink').classList.add('hidden');}
  syncProtocol=protocol||0;
  const boundStore=activeStore;
  activeDrain=KomunalkaSyncQueue.createDrain(boundStore,async entry=>{
    if(activeStore!==boundStore)throw new Error('ACCOUNT_CHANGED');
    if(syncProtocol!==2)throw new Error('SERVER_UPDATE_REQUIRED');
    KomunalkaModel.checkSize(entry.local);
    KomunalkaModel.validateSnapshot(entry.local,entry.base);
    const res=await secureFetch('POST',{}, {...entry.local,baseRevision:entry.revision,clientMutationId:entry.pending.id});
    const result=await res.json();
    if(activeStore!==boundStore)throw new Error('ACCOUNT_CHANGED');
    if(res.status===409){const response=await secureFetch('GET');const cloud=await response.json();if(activeStore!==boundStore)throw new Error('ACCOUNT_CHANGED');if(!response.ok||!cloud.success)throw new Error('SYNC_READ_FAILED');return{conflict:true,remote:normalizeImportData(cloud.data),revision:cloud.data.revision};}
    if(!res.ok||!result.success||result.protected)throw new Error(result.error||'SAVE_NOT_CONFIRMED');
    return result;
  },state=>{if(activeStore===boundStore)setSyncState(state);});
  return state;
}
async function flushSync(){
  if(isGuest||!activeDrain||!activeStore)return {success:false,reason:'ACCOUNT_REQUIRED'};
  if(!navigator.onLine){setSyncState('offline');return {success:false,reason:'OFFLINE'};}
  const store=activeStore;
  try{
    const state=await activeDrain();if(store!==activeStore)return {success:false,reason:'ACCOUNT_CHANGED'};
    if(state?.conflict){showSyncConflict();return {success:false,reason:'CONFLICT'};}
    if(state&&!state.pending){
      if(!KomunalkaData.equal(accountSnapshot(),state.local)){if(!saveDraft())return {success:false,reason:'DRAFT_WRITE_FAILED'};applySnapshot(state.local);}
      setSyncState('synced');return {success:true};
    }
    return {success:false,reason:'PENDING'};
  }catch(e){
    if(store!==activeStore)return {success:false,reason:'ACCOUNT_CHANGED'};
    const permanent=['PAYLOAD_TOO_LARGE','DUPLICATE_MONTH','INVALID_READING','INVALID_AMOUNT','INVALID_SERVICE','DUPLICATE_ID','NO_AUTH','NOT_FOUND','WRONG_PASSWORD'].includes(e.message);
    setSyncState(permanent?'error':navigator.onLine?'pending':'offline');
    if(e.message==='SERVER_UPDATE_REQUIRED'){if($('syncStatusText'))$('syncStatusText').textContent='На пристрої · сервер очікує оновлення';}
    else if(permanent){const message=['NO_AUTH','NOT_FOUND','WRONG_PASSWORD'].includes(e.message)?'Сесію завершено. Збережіть JSON-копію та увійдіть знову.':KomunalkaModel.message(e.message);if($('syncStatusText'))$('syncStatusText').textContent=message;showToast(message,'⚠️');}
    else if(navigator.onLine)showToast('Зміни на пристрої. Синхронізацію можна повторити.','⚠️');
    return {success:false,reason:e.message};
  }
}
function syncToCloud(){
  if(isGuest||!activeStore)return Promise.resolve(false);
  syncCurrentAddress();
  if(!saveToLocal())return Promise.resolve(false);
  setSyncState('pending');
  return flushSync();
}
function debouncedSync(){syncCurrentAddress();if(!saveToLocal())return;setSyncState('pending');clearTimeout(syncDebounceTimer);syncDebounceTimer=setTimeout(flushSync,700);}
function showSyncConflict(){
  const state=activeStore?.read();if(!state?.conflict)return;
  setSyncState('conflict');
  const panel=$('syncRecovery');if(!panel)return;
  panel.classList.remove('hidden');
  const local=state.local.addresses.reduce((n,a)=>n+a.records.length,0),remote=state.conflict.remote.addresses.reduce((n,a)=>n+a.records.length,0);
  $('syncRecoveryText').textContent=`На пристрої: ${local} записів. У хмарі: ${remote}. Є зміни в обох версіях. Спочатку завантажте обидві копії для порівняння. Поточна версія збережена на пристрої.`;
}
$('syncCompareExport')?.addEventListener('click',()=>{const state=activeStore?.read();if(state?.conflict)downloadBlob(JSON.stringify({local:state.local,cloud:state.conflict.remote},null,2),'komunalka_versions.json','application/json');});
for(const [id,choice] of [['syncUseLocal','local'],['syncUseCloud','remote']])$(id)?.addEventListener('click',()=>{
  if(!confirm(choice==='local'?'Застосувати версію з цього пристрою? Хмарна версія залишиться в локальній резервній копії.':'Відкрити хмарну версію? Поточна версія залишиться в локальній резервній копії.'))return;
  try{const state=activeStore.resolve(choice);applySnapshot(state.local);$('syncRecovery')?.classList.add('hidden');flushSync();}catch(e){showToast('Не вдалося створити копію. Версії залишились без змін.','❌');}
});
window.addEventListener('online',async()=>{const store=activeStore,owner=sessionLogin;try{if(!store)return;const res=await secureFetch('GET');const data=await res.json();if(store!==activeStore||owner!==sessionLogin)return;if(!res.ok||!data.success)throw new Error('READ_FAILED');if(!saveDraft())return;syncProtocol=data.data.syncProtocol||0;const state=store.initialize(normalizeImportData(data.data),data.data.revision);if(state.conflict)showSyncConflict();else{applySnapshot(state.local);await flushSync();}}catch(e){if(store===activeStore&&owner===sessionLogin)setSyncState('pending');}});
window.addEventListener('offline',()=>setSyncState('offline'));
window.addEventListener('storage',e=>{if(activeStore&&e.key===activeStore.key){const state=activeStore.read();if(state){saveDraft();applySnapshot(state.local);if(state.conflict)showSyncConflict();else setSyncState(state.pending?'pending':'synced');}}});

// =================== THEME ===================
let currentMode = localStorage.getItem('themeMode') || 'auto';
let currentLiquidGlass = parseInt(localStorage.getItem('liquidGlassLevel') || '0', 10);
function setThemeMode(mode) {
  currentMode = mode; localStorage.setItem('themeMode', mode); applyThemeMode();
  ['light','auto','dark'].forEach(m => {
    const b = $('mode-' + m); if (!b) return;
    b.classList.remove('bg-white','dark:bg-[#2c2c2e]','text-slate-900','dark:text-white','shadow-sm');
    if (m === mode) b.classList.add('bg-white','dark:bg-[#2c2c2e]','text-slate-900','dark:text-white','shadow-sm');
  });
}
function applyThemeMode() {
  const isDark = currentMode === 'dark' || (currentMode === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', isDark);
  $('metaThemeColor')?.setAttribute("content", isDark ? "#19261f" : "#f4f1ea");
  applyLiquidGlassLevel(currentLiquidGlass);
}
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (currentMode === 'auto') applyThemeMode(); });
setThemeMode(currentMode);

function applyLiquidGlassLevel(value) {
  const level = Math.max(0, Math.min(100, Number.isFinite(Number(value)) ? Number(value) : 68));
  currentLiquidGlass = level;
  const strength = level / 100;
  document.documentElement.style.setProperty('--nav-glass-blur',`${Math.round(strength*24)}px`);
  document.documentElement.style.setProperty('--nav-glass-alpha',String(1-strength*.22));
  const root = document.documentElement;
  const isDark = root.classList.contains('dark');
  const cardAlpha = isDark ? 0.78 - strength * 0.28 : 0.88 - strength * 0.30;
  const barAlpha = isDark ? 0.82 - strength * 0.25 : 0.92 - strength * 0.28;
  const controlAlpha = isDark ? 0.66 - strength * 0.22 : 0.78 - strength * 0.20;
  const blur = 18 + Math.round(strength * 22);
  root.style.setProperty('--liquid-level', strength.toFixed(2));
  root.style.setProperty('--liquid-card-alpha', cardAlpha.toFixed(2));
  root.style.setProperty('--liquid-bar-alpha', barAlpha.toFixed(2));
  root.style.setProperty('--liquid-control-alpha', controlAlpha.toFixed(2));
  root.style.setProperty('--liquid-blur', `${blur}px`);
  const range = $('liquidGlassRange');
  const label = $('liquidGlassValue');
  if (range) range.value = String(level);
  if (label) label.textContent = `${level}%`;
}

// =================== WELCOME ===================
function showWelcome() {
  if(isGuest||addresses.some(address=>address.records?.length))return;
  if(!readDeviceMeta().onboarding?.completed)void openOnboarding();
}
function dismissWelcome() { localStorage.setItem('welcome_done', '1'); $('welcomeTooltip')?.classList.add('hidden'); }
$('dismissWelcomeBtn')?.addEventListener('click',dismissWelcome);
$('welcomeTooltip')?.addEventListener('click',e=>{if(e.target===e.currentTarget)dismissWelcome();});

// =================== AUTH ===================
let authMode='login',authAttempt=0;
function setAuthMode(mode){
  authMode=mode==='register'?'register':'login';const registering=authMode==='register';
  $('authModeLogin')?.classList.toggle('active',!registering);$('authModeRegister')?.classList.toggle('active',registering);
  $('authModeLogin')?.setAttribute('aria-selected',String(!registering));$('authModeRegister')?.setAttribute('aria-selected',String(registering));
  $('authConfirmWrap')?.classList.toggle('hidden',!registering);if($('authPassConfirm'))$('authPassConfirm').required=registering;
  if($('authPass'))$('authPass').autocomplete=registering?'new-password':'current-password';
  if(!registering)$('passStrength')?.classList.add('hidden');
  if($('authBtnText'))$('authBtnText').textContent=registering?'Створити акаунт':'Увійти';
  if($('authModeHint')){
    $('authModeHint').classList.toggle('hidden',!registering);
    $('authModeHint').textContent=registering?'Новий акаунт матиме окрему історію.':'';
  }
  $('authError')?.classList.add('hidden');
}
$('authModeLogin')?.addEventListener('click',()=>setAuthMode('login'));
$('authModeRegister')?.addEventListener('click',()=>setAuthMode('register'));
$('authForm')?.addEventListener('submit',async e=>{e.preventDefault();const login=$('authLogin').value.trim(),password=$('authPass').value;if(authMode==='register')await performRegistration(login,password,$('authPassConfirm')?.value||'');else await performLogin(login,password,false);});
$('preAuthFeedbackOpen')?.addEventListener('click',()=>{const dialog=$('preAuthFeedbackDialog'),status=$('preAuthFeedbackStatus');status.textContent='';status.className='hidden';if(typeof dialog.showModal==='function')dialog.showModal();else dialog.setAttribute('open','');$('preAuthFeedbackMessage')?.focus();});
$('preAuthFeedbackCancel')?.addEventListener('click',()=>{const dialog=$('preAuthFeedbackDialog');if(typeof dialog.close==='function')dialog.close();else dialog.removeAttribute('open');});
$('preAuthFeedbackForm')?.addEventListener('submit',async event=>{
  event.preventDefault();const status=$('preAuthFeedbackStatus'),button=$('preAuthFeedbackSubmit'),message=$('preAuthFeedbackMessage')?.value.trim()||'',contact=$('preAuthFeedbackContact')?.value.trim()||'';
  const report=(text,ok=false)=>{status.textContent=text;status.className=ok?'success':'error';};
  if(message.length<10){report('Опишіть проблему трохи детальніше — щонайменше 10 символів.');return;}
  button.disabled=true;button.textContent='Надсилання…';
  try{
    const response=await fetch(WORKER_URL,{method:'POST',headers:{'Content-Type':'application/json','X-Device-FP':DEVICE_FP},cache:'no-store',body:JSON.stringify({action:'feedback_public_submit',category:$('preAuthFeedbackCategory')?.value||'other',message,contact,website:$('preAuthFeedbackWebsite')?.value||'',appVersion:APP_VERSION})}),result=await response.json();
    if(!response.ok||!result.success)throw new Error(result.error||'FEEDBACK_FAILED');
    $('preAuthFeedbackMessage').value='';$('preAuthFeedbackContact').value='';report('Дякуємо! Повідомлення надійшло адміністратору.',true);$('preAuthFeedbackCancel').textContent='Закрити';
  }catch(error){report(error.message==='FEEDBACK_RATE_LIMITED'?'Ліміт — 3 повідомлення на добу. Спробуйте пізніше.':navigator.onLine?'Не вдалося надіслати. Спробуйте ще раз.':'Немає інтернету. Підключіться й повторіть.');}
  finally{button.disabled=false;button.textContent='Надіслати';}
});
$('togglePassBtn')?.addEventListener('click', () => {
  const p = $('authPass');
  p.type = p.type === 'password' ? 'text' : 'password';
  $('passEyeIcon').className = p.type === 'password' ? 'fa-solid fa-eye' : 'fa-solid fa-eye-slash';
});

function showGoogleAuthError(error){
  const code=error?.code||'';
  const messages={
    'auth/popup-blocked':'Браузер заблокував вікно Google. Дозвольте спливні вікна або відкрийте застосунок у Safari чи Chrome.',
    'auth/popup-closed-by-user':'Вхід через Google не завершено: вікно закрилося. Спробуйте ще раз або відкрийте застосунок у Safari чи Chrome.',
    'auth/operation-not-supported-in-this-environment':'Цей браузер не підтримує вхід через Google. Відкрийте застосунок у Safari чи Chrome.',
    'auth/unauthorized-domain':'Домен застосунку не дозволений для Google-входу. Зверніться до розробника.',
    'auth/network-request-failed':'Не вдалося зв’язатися з Google. Перевірте інтернет і спробуйте ще раз.',
    'auth/account-exists-with-different-credential':'Для цієї адреси вже є інший спосіб входу. Увійдіть попереднім способом.'
  };
  const errorElement=$('authError');
  if(errorElement){errorElement.textContent=messages[code]||`Не вдалося увійти через Google${code?` (${code})`:''}. Спробуйте ще раз або відкрийте застосунок у Safari чи Chrome.`;errorElement.classList.remove('hidden');}
  $('googleAuthHelp')?.classList.toggle('hidden',['auth/unauthorized-domain','auth/account-exists-with-different-credential'].includes(code));
}
$('googleAuthBtn')?.addEventListener('click', async () => {
  const button=$('googleAuthBtn');if(button.disabled)return;
  $('authError')?.classList.add('hidden');$('googleAuthHelp')?.classList.add('hidden');button.disabled=true;button.setAttribute('aria-busy','true');
  try {
    const result=await startGoogleAuth('login');
    if(!result)return;
    if(!result?.user)throw new Error('Google не повернув обліковий запис');
    googleUser=result.user;
    await performLogin(null,null,false,googleUser.uid);
  } catch(error) { showGoogleAuthError(error); }
  finally{button.disabled=false;button.removeAttribute('aria-busy');}
});
$('googleAuthCopyUrl')?.addEventListener('click',()=>copyProviderText(window.location.origin+window.location.pathname));
async function startGoogleAuth(intent){
  const auth=firebase.auth(),provider=new firebase.auth.GoogleAuthProvider();
  if(!useGoogleRedirect())return auth.signInWithPopup(provider);
  if(!navigator.onLine)throw {code:'auth/network-request-failed'};
  if(!saveDraft()||(activeStore&&(syncCurrentAddress(),!saveToLocal())))throw new Error('Не вдалося зберегти чернетку перед входом.');
  // Store intent only, never a password or Google token. Firebase verifies the result.
  sessionStorage.setItem(GOOGLE_REDIRECT_KEY,JSON.stringify({intent,owner:intent==='link'?sessionLogin:null,at:Date.now()}));
  if($('googleAuthStatus')){$('googleAuthStatus').textContent='Переходимо до Google… Після входу повернемося до застосунку.';$('googleAuthStatus').classList.remove('hidden');}
  try{await auth.signInWithRedirect(provider);return null;}
  catch(error){sessionStorage.removeItem(GOOGLE_REDIRECT_KEY);$('googleAuthStatus')?.classList.add('hidden');throw error;}
}
function openGoogleLinkDialog(){
  const modal=$('linkAccountModal');if($('laLogin'))$('laLogin').value=sessionLogin;if($('laPass'))$('laPass').value='';$('laError')?.classList.add('hidden');modal?.classList.remove('hidden');setTimeout(()=>$('laPass')?.focus(),100);
}
async function recoverGoogleRedirect(){
  const auth=firebase.auth();if(!navigator.onLine||typeof auth.getRedirectResult!=='function')return false;
  const attempt=authAttempt;
  let pending=null;
  try{pending=JSON.parse(sessionStorage.getItem(GOOGLE_REDIRECT_KEY)||'null');}catch{}
  try{
    const result=await auth.getRedirectResult();
    if(attempt!==authAttempt)return true;
    sessionStorage.removeItem(GOOGLE_REDIRECT_KEY);
    if(!result?.user){if(pending){$('authError').textContent='Вхід Google не завершено. Натисніть «Вхід через Google» ще раз.';$('authError').classList.remove('hidden');}return false;}
    googleUser=result.user;
    if(pending?.intent==='link'){
      if(Date.now()-pending.at>15*60*1000||pending.owner!==initialDeviceLogin||pending.owner!==sessionLogin)throw new Error('Спроба прив’язки завершилась. Увійдіть у свій акаунт і повторіть.');
      await performLogin(sessionLogin,sessionPass,true,null,true);
      if(!activeStore||sessionLogin!==pending.owner)throw new Error('Спочатку увійдіть у свій акаунт для прив’язки Google.');
      openGoogleLinkDialog();
    }else await performLogin(null,null,false,googleUser.uid);
    return true;
  }catch(error){try{sessionStorage.removeItem(GOOGLE_REDIRECT_KEY);}catch{}if(pending)showGoogleAuthError(error);return false;}
}


function authMessage(code){return({INVALID_CREDENTIALS:'Неправильний логін або пароль.',TOO_MANY_ATTEMPTS:'Забагато спроб. Зачекайте 15 хвилин.',INVALID_LOGIN:'Логін має містити 2–80 літер, цифр або символів . _ @ + -',PASSWORD_TOO_SHORT:'Пароль має містити щонайменше 8 символів.',PASSWORD_TOO_LONG:'Пароль надто довгий.',PASSWORD_TOO_WEAK:'Пароль надто простий. Оберіть складніший.',ACCOUNT_EXISTS:'Такий акаунт уже існує. Перейдіть до входу.'})[code]||'Не вдалося виконати вхід. Спробуйте ще раз.';}
async function activateAccount(result,owner,uid,attempt=null){
  if(!saveDraft())throw new Error('Спочатку збережіть або експортуйте поточну чернетку');
  if(localStorage.getItem('k_push_owner')&&localStorage.getItem('k_push_owner')!==owner&&!await detachPush())throw new Error('Не вдалося від’єднати сповіщення попереднього акаунта');
  if(attempt!==null&&attempt!==authAttempt)return;
  onboardingUI?.close();window.KomunalkaMonthlySummary?.close();
  ownFeedbackRequest++;$('ownFeedbackList')?.replaceChildren();if($('ownFeedbackSection'))$('ownFeedbackSection').open=false;
  sessionLogin=owner;let remote=normalizeImportData(result.data||{addresses:[],currentAddressId:'default'});if(!remote)throw new Error('Дані потребують перевірки. Оригінал у хмарі збережено.');
  let adoptedSettings=null;if(!localStorage.getItem(`komynalka_account_v1:${encodeURIComponent(owner)}`)&&!Object.keys(remote.accountSettings||{}).length&&initialDeviceLogin===owner){adoptedSettings={};for(const key of ['k_budget',CUSTOM_REMINDERS_KEY,CUSTOM_TARIFF_TEMPLATE_KEY,COMMUNITY_TARIFF_KEY,CHANGE_LOG_KEY,'achievements_unlocked','lastSubmittedMonth','lastPushShown']){const val=localStorage.getItem(key);if(val!==null)adoptedSettings[key]=val;}}
  let state=bindAccount(owner,remote,result.data?.revision??0,result.data?.syncProtocol||result.syncProtocol);if(adoptedSettings&&Object.keys(adoptedSettings).length)state=activeStore.stage({...state.local,accountSettings:{...adoptedSettings,...state.local.accountSettings}});
  localStorage.setItem('k_login',owner);if(uid){localStorage.setItem('k_uid',uid);localStorage.removeItem('k_passHash');sessionPass=null;}else localStorage.removeItem('k_uid');
  accountHasPassword=Boolean(result.data?.hasPassword);writeDeviceMeta({hasPassword:accountHasPassword});displayName=result.data?.displayName||'';localStorage.setItem('k_display_name',displayName);applySnapshot(state.local);
  if(!addresses.length){addresses=[{id:'default',name:'Мій дім',tariffs:{...defaultTariffs},prefs:{...defaultPrefs},records:[],customServices:KomunalkaData.copy(defaultCustomServices)}];currentAddressId='default';loadCurrentAddress();await syncToCloud();}
  else if(state.conflict)showSyncConflict();else{setSyncState(state.pending?'pending':'synced');if(state.pending)await flushSync();}
  showLegacyRecovery();if(!records.length)showWelcome();checkBroadcast();void refreshAdminEntry();
}
async function performRegistration(rawLogin,rawPass,confirmation){
  const errEl=$('authError');errEl?.classList.add('hidden');if(rawPass!==confirmation){errEl.textContent='Паролі не збігаються.';errEl.classList.remove('hidden');return;}
  if($('authBtnText'))$('authBtnText').textContent='Створення…';$('authSpinner')?.classList.remove('hidden');const attempt=++authAttempt,previous={login:sessionLogin,pass:sessionPass,token:sessionToken,uid:authUid};
  try{sessionLogin=String(rawLogin||'').trim().toLowerCase();sessionPass=null;sessionToken=null;authUid=null;const response=await fetch(WORKER_URL,{method:'POST',headers:{'Content-Type':'application/json','X-Device-FP':DEVICE_FP},cache:'no-store',body:JSON.stringify({action:'auth_register',login:sessionLogin,password:rawPass})}),result=await response.json();if(attempt!==authAttempt)return;if(!response.ok||!result.success)throw new Error(authMessage(result.error));sessionToken=result.sessionToken;await activateAccount(result,sessionLogin,null,attempt);if(attempt!==authAttempt)return;localStorage.setItem('k_session',sessionToken);localStorage.removeItem('k_passHash');}
  catch(error){if(attempt!==authAttempt)return;sessionLogin=previous.login;sessionPass=previous.pass;sessionToken=previous.token;authUid=previous.uid;errEl.textContent=error.message;errEl.classList.remove('hidden');}
  finally{if(attempt===authAttempt){if($('authBtnText'))$('authBtnText').textContent=authMode==='register'?'Створити акаунт':'Увійти';$('authSpinner')?.classList.add('hidden');}}
}
function restoreCachedAccount(owner,uid=null){
  if(!owner||owner!==initialDeviceLogin||owner!==localStorage.getItem('k_login'))return false;
  try{const cache=KomunalkaData.create(localStorage,owner),state=cache.read();if(!state)return false;sessionLogin=owner;authUid=uid;accountHasPassword=readDeviceMeta().hasPassword??Boolean(!uid&&(sessionToken||sessionPass));bindAccount(owner,state.base,state.revision,2);applySnapshot(activeStore.read().local);setSyncState('offline');return true;}
  catch{showToast('Локальну копію не вдалося відкрити. Оригінал збережено.','⚠️');return false;}
}
async function performLogin(rawLogin,rawPass,isAlreadyHashed,uid=null,allowCached=false){
  const errEl=$('authError');errEl?.classList.add('hidden');
  if($('authBtnText'))$('authBtnText').textContent='Завантаження…';
  $('authSpinner')?.classList.remove('hidden');
  const attempt=++authAttempt,previousLogin=sessionLogin,previousPass=sessionPass,previousToken=sessionToken,previousUid=authUid;
  let res=null,connectionFailed=false;
  const request=async operation=>{try{return await operation();}catch(error){connectionFailed=!error?.code?.startsWith('auth/')||error.code==='auth/network-request-failed';throw new Error('Не вдалося зв’язатися із сервером. Перевірте мережу й повторіть.');}};
  const readResponse=async response=>{if(response.status>=500)throw new Error('Сервер тимчасово недоступний. Спробуйте пізніше.');try{return await response.json();}catch{if(response.ok)connectionFailed=true;throw new Error('Сервер повернув некоректну відповідь. Спробуйте пізніше.');}};
  try{
    authUid=uid;
    let result;
    if(!uid&&!isAlreadyHashed){
      sessionLogin=String(rawLogin||'').trim().toLowerCase();sessionPass=null;sessionToken=null;
      res=await request(()=>fetch(WORKER_URL,{method:'POST',headers:{'Content-Type':'application/json','X-Device-FP':DEVICE_FP},cache:'no-store',body:JSON.stringify({action:'auth_login',login:sessionLogin,password:rawPass})}));
      result=await readResponse(res);if(attempt!==authAttempt)return;
      if(!res.ok||!result.success)throw new Error(authMessage(result.error));sessionToken=result.sessionToken;
    }else{
      if(!uid&&rawLogin)sessionLogin=String(rawLogin).trim().toLowerCase();
      res=await request(()=>secureFetch('GET',{t:Date.now()}));if(attempt!==authAttempt)return;
      if(res.status===403||res.status===401){
        if(allowCached){localStorage.removeItem('k_login');localStorage.removeItem('k_passHash');}
        if(sessionToken){localStorage.removeItem('k_session');sessionToken=null;}
        throw new Error('Сесія завершилась. Увійдіть ще раз.');
      }
      if(res.status===429)throw new Error('Забагато спроб. Зачекайте 15 хвилин.');
      result=await readResponse(res);if(attempt!==authAttempt)return;
      if(res.status!==404&&(!res.ok||!result.success))throw new Error('Не вдалося завантажити дані. Спробуйте ще раз.');
      if(!uid&&sessionPass&&!sessionToken&&res.ok){
        const upgraded=await request(()=>secureFetch('POST',{}, {action:'auth_upgrade_session'})),upgrade=await readResponse(upgraded);if(attempt!==authAttempt)return;
        if(upgrade.success){sessionToken=upgrade.sessionToken;localStorage.setItem('k_session',sessionToken);localStorage.removeItem('k_passHash');sessionPass=null;}
      }
    }
    if(res.status===404&&uid&&initialDeviceLogin&&!initialDeviceLogin.startsWith('uid_')){sessionLogin=previousLogin;sessionPass=previousPass;$('linkModal')?.classList.remove('hidden');return;}
    const owner=result.data?.linkedLogin||(uid?`uid_${uid}`:sessionLogin);
    if(res.status===404&&!uid)throw new Error('Акаунт не знайдено. Перевірте логін або створіть новий.');await activateAccount(result,owner,uid,attempt);if(attempt!==authAttempt)return;if(sessionToken&&!uid){localStorage.setItem('k_session',sessionToken);localStorage.removeItem('k_passHash');}
  }catch(e){if(attempt!==authAttempt)return;sessionLogin=previousLogin;sessionPass=previousPass;sessionToken=previousToken;authUid=previousUid;if(allowCached&&(connectionFailed||res?.status>=500)&&restoreCachedAccount(previousLogin,uid)){showToast('Сервер недоступний. Працюємо з копією на пристрої.','📱');return;}if(errEl){errEl.textContent=e.message;errEl.classList.remove('hidden');}}
  finally{if(attempt===authAttempt){if($('authBtnText'))$('authBtnText').textContent=authMode==='register'?'Створити акаунт':'Увійти';$('authSpinner')?.classList.add('hidden');}}
}
function showLegacyRecovery(){
  const raw=localStorage.getItem(LOCAL_BACKUP_KEY);
  if(raw&&$('legacyRecovery'))$('legacyRecovery').classList.remove('hidden');
}
$('legacyExportBtn')?.addEventListener('click',()=>{const raw=localStorage.getItem(LOCAL_BACKUP_KEY);if(raw)downloadBlob(raw,'komunalka_legacy_backup.json','application/json');});
$('linkYesBtn')?.addEventListener('click', () => {
  $('linkModal')?.classList.add('hidden');
  const laModal = $('linkAccountModal');
  if (laModal) {
    const laLogin = $('laLogin'), laPass = $('laPass'), laErr = $('laError');
    if (laLogin) laLogin.value = '';
    if (laPass)  laPass.value  = '';
    if (laErr)   laErr.classList.add('hidden');
    laModal.classList.remove('hidden');
    setTimeout(() => laLogin?.focus(), 100);
  }
});
$('laCancelBtn')?.addEventListener('click', () => $('linkAccountModal')?.classList.add('hidden'));
$('laSubmitBtn')?.addEventListener('click', async () => {
  const lgn = $('laLogin')?.value.trim();
  const pss = $('laPass')?.value;
  const laErr = $('laError');
  const laBtn = $('laBtnText');
  const laSpinner = $('laSpinner');
  if (!lgn || !pss) { if (laErr) { laErr.textContent = 'Введіть логін та пароль'; laErr.classList.remove('hidden'); } return; }
  if (laBtn) laBtn.textContent = 'Прив\'язую...';
  if (laSpinner) laSpinner.classList.remove('hidden');
  if (laErr) laErr.classList.add('hidden');
  try {
    await linkAccount(lgn, pss);
  } catch(e) {
    if (laErr) { laErr.textContent = 'Помилка: ' + e.message; laErr.classList.remove('hidden'); }
  }
  if (laBtn) laBtn.textContent = 'Прив\'язати';
  if (laSpinner) laSpinner.classList.add('hidden');
});
$('laPass')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') $('laSubmitBtn')?.click(); });
$('linkNoBtn')?.addEventListener('click', async () => {
  $('linkModal')?.classList.add('hidden');
  sessionLogin = `uid_${googleUser.uid}`;
  localStorage.setItem('k_uid',   googleUser.uid);
  localStorage.setItem('k_login', sessionLogin);
  authUid=googleUser.uid;bindAccount(sessionLogin,{addresses:[],currentAddressId:'default'},0,2);
  addresses=[{id:'default',name:'Мій дім',tariffs:{...defaultTariffs},prefs:{...defaultPrefs},records:[],customServices:KomunalkaData.copy(defaultCustomServices)}];
  currentAddressId='default';loadCurrentAddress();await syncToCloud();
  showToast("Акаунт створено!");
});

async function linkAccount(lgn, pss) {
  const res  = await fetch(WORKER_URL, { method:'POST', headers:{'Content-Type':'application/json','Authorization':`Bearer ${await (googleUser||firebase.auth().currentUser).getIdToken()}`}, body: JSON.stringify({ action:"link_google", login: lgn, password:pss, uid: googleUser.uid }) });
  const data = await res.json();
  if (data.success) { $('linkModal')?.classList.add('hidden'); $('linkAccountModal')?.classList.add('hidden'); showToast("Підв'язано!"); performLogin(null, null, false, googleUser.uid); }
  else showToast("Неправильний логін або пароль", "❌");
}

$('btnLinkGoogle')?.addEventListener('click', async () => {
  if (!sessionLogin) return showToast("Спочатку увійдіть", "⚠️");
  const button=$('btnLinkGoogle');button.disabled=true;
  try {
    const result = await startGoogleAuth('link');if(!result)return;
    googleUser=result.user;openGoogleLinkDialog();
  } catch(e) { showToast(e.code==='auth/popup-closed-by-user'?'Вхід скасовано':'Не вдалося відкрити Google. Спробуйте ще раз.', '⚠️'); }
  finally{button.disabled=false;}
});

function updateGoogleButton() {
  if (localStorage.getItem('k_uid') && $('btnLinkGoogle')) {
    $('btnLinkGoogle').innerHTML = '<i class="fa-solid fa-check"></i><span>Google підключено</span>';
    $('btnLinkGoogle').className = 'min-h-9 px-3 bg-green-50 dark:bg-green-500/10 rounded-xl flex items-center justify-center gap-2 text-green-600 text-xs font-bold pointer-events-none';
  }
}

$('authPass')?.addEventListener('input', function() {
  const val = this.value, container = $('passStrength');
  if (!container) return;
  if(authMode!=='register'){container.classList.add('hidden');return;}
  if (val.length === 0) { container.classList.add('hidden'); return; }
  container.classList.remove('hidden');
  let score = 0;
  if (val.length >= 4) score++;
  if (val.length >= 8 && /[A-Z]/.test(val) && /[0-9]/.test(val)) score++;
  if (val.length >= 10 && /[^A-Za-z0-9]/.test(val)) score++;
  const colors = ['bg-red-500','bg-yellow-500','bg-green-500'];
  const texts  = ['Слабкий','Нормальний','Сильний'];
  const color  = colors[score-1] || 'bg-slate-300';
  for (let i = 1; i <= 3; i++) {
    const bar = $(`passStr${i}`);
    if (bar) { bar.style.width = i <= score ? '100%' : '0%'; bar.className = `h-full w-0 rounded-full transition-all duration-300 ${i <= score ? color : ''}`; }
  }
  const text = $('passStrText');
  if (text) { text.textContent = texts[score-1] || ''; text.style.color = score===1?'#ef4444':score===2?'#eab308':'#22c55e'; }
});

setTimeout(() => { if ($('authScreen') && !$('authScreen').classList.contains('hidden')) $('authLogin')?.focus(); }, 800);

// =================== ADDRESS ===================
function loadCurrentAddress(skipDraftSave=false) {
  if(!skipDraftSave&&!saveDraft())return false;
  if (!addresses || addresses.length === 0) {
    const backup = loadFromLocal();
    if (backup) { addresses = backup.addresses || []; currentAddressId = backup.currentAddressId || 'default'; }
  }
  if (!addresses.length) return false;
  currentAddressId = KomunalkaAddresses.current(addresses, currentAddressId);
  const addr = addresses.find(a => String(a.id) === String(currentAddressId)) || addresses[0];
  currentAddressId = addr.id;
  tariffs        = { ...defaultTariffs,  ...(addr.tariffs  || {}) };
  prefs          = { ...defaultPrefs,    ...(addr.prefs    || {}), electroTwoZone:addressTwoZone(addr) };
  records        = addr.records        || [];
  customServices = addr.customServices || [...defaultCustomServices];
  $('profileHomeName').textContent=addr.name;
  if ($('currentAddressDisplay')) $('currentAddressDisplay').textContent = addr.name + (isGuest ? ' (Гість)' : '');
  initAppUI();renderProviders();
  return true;
}

function selectAddress(id) {
  onboardingUI?.close();window.KomunalkaMonthlySummary?.close();
  if(!saveDraft()){showToast('Спочатку збережіть чернетку на пристрої','⚠️');return false;}
  syncCurrentAddress();
  const nextId=KomunalkaAddresses.current(addresses,id);
  if(nextId===null)return false;
  currentAddressId=nextId;
  return loadCurrentAddress(true);
}

function syncCurrentAddress() {
  const idx = addresses.findIndex(a => String(a.id) === String(currentAddressId));
  if (idx >= 0) { addresses[idx].tariffs = tariffs; addresses[idx].prefs = prefs; addresses[idx].records = records; addresses[idx].customServices = customServices; }
}

let addressEdit=null,addressTimer;
function resetAddressEditor(){
  addressEdit=null;
  $('addressEditor').hidden=true;
  $('addressName').value='';
  $('addressError').textContent='';
  $('addressName').removeAttribute('aria-invalid');
}
function openAddressModal(){
  clearTimeout(addressTimer);
  resetAddressEditor();
  $('addressModal').classList.remove('hidden');
  addressTimer=setTimeout(()=>$('addressModalContent').classList.remove('translate-y-full'),10);
  renderAddressModal();
}
function closeAddressModal(){
  clearTimeout(addressTimer);
  resetAddressEditor();
  $('addressModalContent').classList.add('translate-y-full');
  addressTimer=setTimeout(()=>$('addressModal').classList.add('hidden'),400);
}
$('addressHeaderTrigger').onclick=openAddressModal;
$('profileHomes').onclick=openAddressModal;
$('closeAddressModalBtn').onclick=closeAddressModal;
$('addressModal').onclick=e=>{if(e.target===e.currentTarget)closeAddressModal();};

function editAddressName(address=null){
  if(!requireEdit())return;
  resetAddressEditor();
  addressEdit={store:activeStore,current:currentAddressId,id:address?.id,original:address?.name};
  $('addressLabel').textContent=address?'Нова назва житла':'Як назвати житло?';
  $('addressSubmit').textContent=address?'Зберегти':'Додати адресу';
  $('addressName').value=address?.name||'';
  $('addressEditor').hidden=false;
  $('addressModalContent').scrollTop=0;
  $('addressName').focus();
  $('addressName').select();
}
$('addAddressBtn').onclick=()=>editAddressName();
$('addressCancel').onclick=()=>{
  const id=addressEdit?.id;
  resetAddressEditor();
  const button=[...$('addressListModal').querySelectorAll('.addr-edit')].find(b=>b.dataset.id===String(id));
  (button||$('addAddressBtn')).focus();
};
$('addressEditor').onkeydown=e=>{
  if(e.key==='Escape'){e.preventDefault();e.stopPropagation();$('addressCancel').click();}
};
$('addressEditor').onsubmit=e=>{
  e.preventDefault();
  const edit=addressEdit;
  if(!edit||!requireEdit()||edit.store!==activeStore||edit.current!==currentAddressId){closeAddressModal();return;}
  const name=$('addressName').value.trim(),active=KomunalkaAddresses.active(addresses);
  const fail=message=>{$('addressError').textContent=message;$('addressName').setAttribute('aria-invalid','true');$('addressName').focus();};
  if(!name||name.length>120)return fail('Введіть назву до 120 символів.');
  const adding=edit.id===undefined;
  const target=active.find(a=>a.id===edit.id);
  if(!adding&&(!target||target.name!==edit.original))return fail('Адресу вже змінено. Відкрийте список ще раз.');
  if(active.some(a=>a!==target&&a.name.trim().localeCompare(name,'uk',{sensitivity:'accent'})===0))return fail('Така назва вже є. Виберіть іншу.');
  if(adding&&(active.length>=MAX_ADDRESSES_FREE||addresses.length>=MAX_ADDRESSES_TOTAL))return fail('Досягнуто ліміту адрес. Перевірте активні адреси й архів.');
  if(!saveDraft())return fail('Не вдалося зберегти чернетку показників.');
  const previous=addresses;
  addresses=addresses.map(a=>({...a}));
  syncCurrentAddress();
  if(adding){
    currentAddressId='addr_'+Date.now();
    addresses.push({id:currentAddressId,name,tariffs:{...defaultTariffs},prefs:{...defaultPrefs},records:[],customServices:[{id:'s1',name:'Квартплата',defaultSum:''}]});
  }else addresses[previous.indexOf(target)].name=name;
  if(!saveToLocal()){
    addresses=previous;currentAddressId=edit.current;
    return fail('Не вдалося зберегти назву на пристрої. Спробуйте ще раз.');
  }
  resetAddressEditor();
  if(adding){
    loadCurrentAddress(true);closeAddressModal();checkNewAchievements();
  }else{
    if(target.id===currentAddressId)$('profileHomeName').textContent=$('currentAddressDisplay').textContent=name;
    renderAddressModal();
  }
  setSyncState('pending');void flushSync();
  showToast(adding?'Адресу додано':'Назву збережено');
};

function renderAddressModal() {
  const list = $('addressListModal'); if (!list) return;
  const active = KomunalkaAddresses.active(addresses), archived = KomunalkaAddresses.archived(addresses);
  const summary = $('addressModalSummary');
  if (summary) summary.textContent = `${active.length} ${active.length===1?'активна':'активні'}${archived.length?` · ${archived.length} в архіві`:''}`;
  $('addAddressBtn').disabled=active.length>=MAX_ADDRESSES_FREE||addresses.length>=MAX_ADDRESSES_TOTAL||!canEditData();
  const activeCards = active.map(a => `<div class="address-card ${String(a.id)===String(currentAddressId)?'is-current':''}" data-addr-id="${escapeAttr(a.id)}" role="button" tabindex="0" aria-label="Відкрити адресу ${escapeAttr(a.name)}"><span class="address-card-icon"><i class="fa-solid fa-location-dot" aria-hidden="true"></i></span><span class="address-card-copy"><strong>${escapeHtml(a.name)}</strong><small>${String(a.id)===String(currentAddressId)?'Відкрита зараз':'Торкніться, щоб відкрити'}</small></span><span class="address-card-actions"><button type="button" class="addr-edit" data-id="${escapeAttr(a.id)}" aria-label="Перейменувати ${escapeAttr(a.name)}"><i class="fa-solid fa-pen" aria-hidden="true"></i></button><button type="button" class="addr-archive" data-id="${escapeAttr(a.id)}" aria-label="Архівувати ${escapeAttr(a.name)}" ${active.length<=1?'disabled':''}><i class="fa-solid fa-box-archive" aria-hidden="true"></i></button></span></div>`).join('');
  const archivedCards = archived.map(a => `<div class="address-card is-archived" data-archived-id="${escapeAttr(a.id)}"><span class="address-card-icon"><i class="fa-solid fa-box-archive" aria-hidden="true"></i></span><span class="address-card-copy"><strong>${escapeHtml(a.name)}</strong><small>Історію та налаштування збережено</small></span><span class="address-card-actions"><button type="button" class="addr-restore" data-id="${escapeAttr(a.id)}" aria-label="Відновити ${escapeAttr(a.name)}"><i class="fa-solid fa-arrow-rotate-left" aria-hidden="true"></i></button><button type="button" class="addr-del" data-id="${escapeAttr(a.id)}" aria-label="Видалити ${escapeAttr(a.name)} назавжди"><i class="fa-solid fa-trash" aria-hidden="true"></i></button></span></div>`).join('');
  list.innerHTML = `<section class="address-section"><div class="address-section-title"><span>Активні</span><small>${active.length} з ${MAX_ADDRESSES_FREE}</small></div><div class="address-card-list">${activeCards}</div></section>${archived.length?`<section class="address-section address-archive-section"><div class="address-section-title"><span>Архів</span><small>Нагадування призупинено</small></div><div class="address-card-list">${archivedCards}</div></section>`:''}`;
  list.querySelectorAll('[data-addr-id]').forEach(el => {
    const open = (e) => {
      if (e.target.closest('.addr-edit') || e.target.closest('.addr-archive')) return;
      if(selectAddress(el.dataset.addrId)){syncToCloud();closeAddressModal();}
    };
    el.addEventListener('click', open);
    el.addEventListener('keydown', e => { if(e.target===el&&(e.key==='Enter'||e.key===' ')){e.preventDefault();open(e);} });
  });
  list.querySelectorAll('.addr-edit').forEach(btn=>{
    btn.onclick=e=>{e.stopPropagation();const address=active.find(a=>String(a.id)===btn.dataset.id);if(address)editAddressName(address);};
  });
  list.querySelectorAll('.addr-archive').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation(); if(!requireEdit('У режимі перегляду не можна архівувати адреси')||btn.disabled)return;
      if(!saveDraft()){showToast('Адресу не архівовано: чернетка ще не збережена','⚠️');return;}
      syncCurrentAddress(); const previous=KomunalkaData.copy(addresses),previousId=currentAddressId;
      try{addresses=KomunalkaAddresses.archive(addresses,btn.dataset.id);currentAddressId=KomunalkaAddresses.current(addresses,currentAddressId);if(String(previousId)!==String(currentAddressId))loadCurrentAddress(true);if(!saveToLocal())throw new Error('LOCAL_SAVE_FAILED');syncToCloud();renderAddressModal();showToast('Адресу переміщено в архів','📦');}
      catch(error){addresses=previous;currentAddressId=previousId;loadCurrentAddress(true);if(error.message==='LAST_ACTIVE_ADDRESS')showToast('Залиште хоча б одну активну адресу','⚠️');}
    });
  });
  list.querySelectorAll('.addr-restore').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation(); if(!requireEdit('У режимі перегляду не можна відновлювати адреси'))return;
      if(KomunalkaAddresses.active(addresses).length>=MAX_ADDRESSES_FREE){showToast(`Максимум ${MAX_ADDRESSES_FREE} активні адреси`,'⚠️');return;}
      const previous=KomunalkaData.copy(addresses);
      try{addresses=KomunalkaAddresses.restore(addresses,btn.dataset.id);if(!saveToLocal())throw new Error('LOCAL_SAVE_FAILED');syncToCloud();renderAddressModal();showToast('Адресу відновлено');}
      catch{addresses=previous;showToast('Не вдалося відновити адресу','❌');}
    });
  });
  list.querySelectorAll('.addr-del').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation(); if(!requireEdit('У режимі перегляду не можна видаляти об’єкти'))return;
      const item=addresses.find(a=>String(a.id)===btn.dataset.id);if(!item)return;
      const typed=prompt(`Щоб видалити адресу назавжди, введіть її назву:\n${item.name}`);
      if(typed?.trim()!==item.name){if(typed!==null)showToast('Назва не збігається. Дані не видалено.','⚠️');return;}
      const previous=KomunalkaData.copy(addresses),index=addresses.findIndex(a=>String(a.id)===btn.dataset.id);
      try{addresses=KomunalkaAddresses.removeArchived(addresses,btn.dataset.id);if(!saveToLocal())throw new Error('LOCAL_SAVE_FAILED');syncToCloud();renderAddressModal();showActionToast('Адресу видалено','Відновити',()=>{addresses.splice(Math.min(index,addresses.length),0,item);saveToLocal();syncToCloud();renderAddressModal();showToast('Адресу повернено');},'🗑️');}
      catch{addresses=previous;showToast('Не вдалося видалити адресу','❌');}
    });
  });
}

// =================== ACHIEVEMENTS ===================
const ACHIEVEMENTS = [
  { id:'first_record',  emoji:'🎉', title:'Перший запис',    desc:'Зберегли перший розрахунок', check:(r)=>r.length>=1 },
  { id:'streak_3',      emoji:'🔥', title:'3 місяці поспіль',desc:'3 місяці без перерви',        check:(r)=>getStreak(r)>=3 },
  { id:'streak_6',      emoji:'💪', title:'Полугідник',      desc:'6 місяців поспіль',           check:(r)=>getStreak(r)>=6 },
  { id:'streak_12',     emoji:'👑', title:'Рік без перерви', desc:'Цілий рік!',                  check:(r)=>getStreak(r)>=12 },
  { id:'all_paid',      emoji:'✅', title:'Чистий рахунок',  desc:'Все оплачено',                check:(r)=>r.length>0&&r.every(rec=>isRecordPaid(rec)) },
  { id:'records_10',    emoji:'📊', title:'Аналітик',        desc:'10+ записів',                 check:(r)=>r.length>=10 },
  { id:'saver',         emoji:'💰', title:'Економ',          desc:'Знизили витрати 3 міс',       check:(r)=>checkSaverAchievement(r) },
  { id:'multi_address', emoji:'🏘️', title:'Мультивласник',  desc:'2+ адреси',                   check:()=>KomunalkaAddresses.active(addresses).length>=2 },
  { id:'budget_master', emoji:'🎯', title:'Бюджетник',       desc:'Не перевищили бюджет 3 міс', check:(r)=>checkBudgetAchievement(r) },
  { id:'night_owl',     emoji:'🦉', title:'Нічна сова',      desc:'70%+ нічне споживання',      check:(r)=>checkNightOwl(r) },
];
const ACHIEVEMENT_HINTS = { 'first_record':'Збережіть перший розрахунок','streak_3':'Вносьте показники 3 місяці без пропуску','streak_6':'6 місяців без пропуску','streak_12':'Рік без пропуску','all_paid':'Позначте всі записи як оплачені','records_10':'Накопичте 10+ записів','saver':'Знижуйте суму 3 місяці поспіль','multi_address':'Додайте другу адресу','budget_master':'Не перевищуйте бюджет 3 міс поспіль','night_owl':'Споживайте 70%+ електрики вночі' };

function getStreak(recs) { if(!recs.length) return 0; const sorted=[...recs].sort((a,b)=>new Date(b.month)-new Date(a.month)); let streak=1; for(let i=0;i<sorted.length-1;i++){const[y1,m1]=sorted[i].month.split('-').map(Number);const[y2,m2]=sorted[i+1].month.split('-').map(Number);if((y1*12+m1)-(y2*12+m2)===1)streak++;else break;} return streak; }
function checkSaverAchievement(recs) { if(recs.length<4) return false; const s=[...recs].sort((a,b)=>new Date(b.month)-new Date(a.month)); return s[0].total<s[1].total&&s[1].total<s[2].total; }
function addressPlan(){return KomunalkaBudget.read(activeSettings,currentAddressId);}
function checkBudgetAchievement(recs) {
  const plan=addressPlan(),recent=[...recs].sort((a,b)=>b.month.localeCompare(a.month)).slice(0,3);
  return recent.length===3&&new Set(recent.map(r=>r.month)).size===3&&recent.every(r=>{
    const limit=KomunalkaBudget.limit(plan,r.month);
    return limit>0&&r.total<=limit;
  });
}
function checkNightOwl(recs) { if(!recs.length) return false; const last=[...recs].sort((a,b)=>new Date(b.month)-new Date(a.month))[0]; const n=recordUsage(last,'nPrev','nCur'),d=recordUsage(last,'dPrev','dCur'),t=n+d; return t>0&&(n/t)>=0.7; }
function getUnlockedAchievements() { return ACHIEVEMENTS.filter(a=>a.check(records)); }

function checkNewAchievements() { const unlocked=JSON.parse(accountStorage.getItem('achievements_unlocked')||'[]'); const current=getUnlockedAchievements(); const newOnes=current.filter(a=>!unlocked.includes(a.id)); if(newOnes.length>0){accountStorage.setItem('achievements_unlocked',JSON.stringify(current.map(a=>a.id)));showAchievementUnlock(newOnes[0]);} }
function showAchievementUnlock(ach) { const t=$('achievementToast'); if(!t) return; $('achievementEmoji').textContent=ach.emoji; $('achievementTitle').textContent=ach.title; $('achievementDesc').textContent=ach.desc; t.classList.remove('hidden'); setTimeout(()=>{t.style.transform='translate(-50%,-50%) scale(1)';t.style.opacity='1';},10); haptic('success'); setTimeout(()=>{t.style.transform='translate(-50%,-50%) scale(0)';t.style.opacity='0';setTimeout(()=>t.classList.add('hidden'),400);},3000); }
function renderAchievements() { const container=$('achievementsList'); if(!container) return; const unlocked=getUnlockedAchievements().map(a=>a.id); container.innerHTML=ACHIEVEMENTS.map(a=>`<div class="achievement ${unlocked.includes(a.id)?'':'locked'} flex flex-col items-center gap-1 w-14 text-center cursor-pointer" data-ach-id="${a.id}"><span class="text-2xl">${a.emoji}</span><span class="text-[8px] font-bold text-slate-500 leading-tight">${escapeHtml(a.title)}</span></div>`).join(''); container.querySelectorAll('[data-ach-id]').forEach(el=>{el.addEventListener('click',()=>showAchievementDetail(el.dataset.achId));}); }
function showAchievementDetail(achId) { const ach=ACHIEVEMENTS.find(a=>a.id===achId); if(!ach) return; const isUnlocked=ach.check(records); $('achDetailEmoji').textContent=ach.emoji; $('achDetailTitle').textContent=ach.title; $('achDetailDesc').textContent=ach.desc; $('achDetailHow').textContent=ACHIEVEMENT_HINTS[achId]||'—'; const s=$('achDetailStatus'); if(isUnlocked){s.textContent='✓ Отримано';s.className='text-xs font-bold px-3 py-1.5 rounded-lg bg-green-50 dark:bg-green-500/10 text-green-600';}else{s.textContent='🔒 Заблоковано';s.className='text-xs font-bold px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-white/5 text-slate-400';} $('achievementDetailModal').classList.remove('hidden'); haptic('light'); }

// Keep scroll clearance equal to the real navigation height, including enlarged text.
function updateNavigationInset(){const nav=$('bottomNav');if(!nav)return;const space=window.innerWidth>=1000?36:Math.ceil(nav.getBoundingClientRect().height||86)+16;document.documentElement.style.setProperty('--nav-bottom-space',space+'px');}
if(typeof ResizeObserver==='function')new ResizeObserver(updateNavigationInset).observe($('bottomNav'));
window.addEventListener('resize',updateNavigationInset);updateNavigationInset();

// =================== TABS ===================
const tabIds = ['tabDashboard','tabHistory','tabCalc','tabAnalytics','tabSettings'];
const btnIds = ['btnTabDashboard','btnTabHistory','btnTabCalc','btnTabAnalytics','btnTabSettings'];

function switchTab(tabId) {
  if(!saveDraft())return;
  const targetTab=$(tabId);if(!targetTab)return;
  tabIds.forEach(id=>{const tab=$(id);if(tab){tab.classList.toggle('tab-hidden',id!==tabId);tab.classList.toggle('tab-active',id===tabId);tab.classList.remove('tab-exit');}});
  if(tabId!=='tabSettings')window.KomunalkaFamily?.close();
  if(tabId!=='tabCalc')$('editingBanner')?.remove();
  if(tabId==='tabDashboard')renderDashboard();
  if(tabId==='tabCalc'){fillPreviousReadings();calculatePreview();updateSmartBadges();}
  if(tabId==='tabHistory')renderRecords();
  if(tabId==='tabAnalytics'){renderAnalytics();renderSubsidyCalc();renderAddressCompare();renderCombinedReport();}
  if(tabId==='tabSettings'){openSettingsPanel();renderSettingsCustomServices();updateDisplayName();renderChangeLog();renderCustomReminders();renderCommunityTariffs();renderDataHealth();loadCloudCommunityTariffs();initPush();}
  btnIds.forEach((id,i)=>{const btn=$(id);if(!btn)return;const selected=tabIds[i]===tabId;btn.setAttribute('aria-current',selected?'page':'false');btn.classList.toggle('text-brand',selected);btn.classList.toggle('text-slate-400',!selected);btn.classList.toggle('dark:text-slate-500',!selected);});
  $('swipeContainer')?.scrollTo({top:0,behavior:'instant'});haptic('tabSwitch');
}

function launchTabFromLocation(){
  if(isGuest||!activeStore)return;
  if(location.hash.startsWith('#family='))familyInvite=captureFamilyInvite();
  if(familyInvite){switchTab('tabSettings');openSettingsPanel('family');return;}
  const launchUrl=new URL(window.location.href),requestedAddress=launchUrl.searchParams.get('address');
  const reminder=launchUrl.searchParams.get('reminder'),period=launchUrl.searchParams.get('month');
  const direct=requestedAddress!==null&&launchUrl.hash==='#calc'&&reminder&&/^\d{4}-(0[1-9]|1[0-2])$/.test(period||'');
  if(requestedAddress!==null){
    if(!saveDraft())return;
    // Consume only after login, and only once. A later refresh must respect the
    // address chosen in the app, not silently restore an old reminder link.
    for(const key of ['address','reminder','month'])launchUrl.searchParams.delete(key);
    if(direct)launchUrl.hash='';
    window.history.replaceState(null,'',launchUrl);
    const address=addresses.find(item=>String(item.id)===requestedAddress&&!item.archivedAt);
    if(!address){showToast('Адреса з нагадування недоступна в цьому акаунті','⚠️');return;}
    if(String(currentAddressId)!==String(address.id)){
      if(!selectAddress(address.id))return;
      // A pending sync can reapply the cached address while the letter module loads.
      if(direct&&!saveToLocal())return;
    }
  }
  if(direct){openReminderTask(reminder,period);return;}
  if(window.location.hash==='#calc'&&!isGuest){
    const due=requestedAddress===null?[]:KomunalkaMonth.reminders(currentAddressSnapshot(),activeSettings)
      .filter(item=>item.available&&!item.done&&providerReadingFields[item.id]);
    if(due.length===1){openMonthlyEntry(providerReadingFields[due[0].id],due[0].cycle);return;}
    switchTab('tabCalc');return;
  }
  if(window.location.hash==='#payment'&&!isGuest){openMonthlyEntry('paymentStatusInput');return;}
  if(window.location.hash==='#providers'&&!isGuest){switchTab('tabSettings');openSettingsPanel('providers');return;}
  if(window.location.hash==='#reminders'&&!isGuest){switchTab('tabSettings');openSettingsPanel('reminders');}
}

$('dashPaymentBtn')?.addEventListener('click',()=>openMonthlyEntry('paymentStatusInput'));
btnIds.forEach((id,i)=>$(id)?.addEventListener('click',()=>switchTab(tabIds[i])));
$('dashAddBtn')?.addEventListener('click',runDashboardAction);
$('overviewAnalyticsLink')?.addEventListener('click',()=>switchTab('tabAnalytics'));
$('dashBillChange')?.addEventListener('click',async()=>{
  const pair=KomunalkaInsights.comparisonForMonth(records,getMonthKey());
  if(!pair)return;
  const owner=sessionLogin,address=currentAddressId;
  switchTab('tabAnalytics');
  try{
    await loadOptionalModule('analytics');
    if(owner!==sessionLogin||address!==currentAddressId||!$('tabAnalytics').classList.contains('tab-active'))return;
    window.KomunalkaAnalytics.openComparison(pair.current.id,pair.previous.id);
  }catch{showToast('Не вдалося відкрити порівняння','⚠️');}
});
$('dashDebtCard')?.addEventListener('click',()=>{
  if($('searchRecords'))$('searchRecords').value='';
  if($('sortSelect'))$('sortSelect').value='date-desc';
  $('filterPanel')?.classList.remove('hidden');
  $('filterToggleBtn').setAttribute('aria-expanded','true');
  document.querySelector('#filterButtons [data-filter="unpaid"]')?.click();
  switchTab('tabHistory');
});
$('dashAnalyticsBtn')?.addEventListener('click',()=>switchTab('tabAnalytics'));
$('moreAnalyticsBtn')?.addEventListener('click',()=>switchTab('tabAnalytics'));
$('dashHistoryBtn')?.addEventListener('click', ()=>switchTab('tabHistory'));
$('emptyAddReadingBtn')?.addEventListener('click',()=>switchTab('tabCalc'));
window.addEventListener('hashchange',launchTabFromLocation);

let touchStartX=0, touchStartY=0, touchNavigationAllowed=false;
$('swipeContainer')?.addEventListener('touchstart',e=>{touchNavigationAllowed=!e.target.closest('input,select,textarea,button,a,summary,canvas,.swipe-card,.settings-panel');touchStartX=e.changedTouches[0].screenX;touchStartY=e.changedTouches[0].screenY;},{passive:true});
$('swipeContainer')?.addEventListener('touchend',e=>{
  if(isGuest||!touchNavigationAllowed||e.defaultPrevented) return;
  const distX=touchStartX-e.changedTouches[0].screenX, distY=Math.abs(touchStartY-e.changedTouches[0].screenY);
  if(distY>Math.abs(distX)) return;
  const curIdx=tabIds.findIndex(id=>$(id)?.classList.contains('tab-active'));
  if(distX>80&&curIdx<tabIds.length-1) switchTab(tabIds[curIdx+1]);
  else if(distX<-80&&curIdx>0) switchTab(tabIds[curIdx-1]);
},{passive:true});

$('quickActionsBtn')?.addEventListener('click',()=>$('quickActionsModal')?.classList.remove('hidden'));
$('quickActionsModal')?.addEventListener('click',e=>{if(e.target===e.currentTarget)e.currentTarget.classList.add('hidden');});
$('achievementDetailModal')?.addEventListener('click',e=>{if(e.target===e.currentTarget)e.currentTarget.classList.add('hidden');});
$('yearReportModal')?.addEventListener('click',e=>{if(e.target===e.currentTarget)e.currentTarget.classList.add('hidden');});
$('qaExport')?.addEventListener('click',()=>{exportCSV();$('quickActionsModal')?.classList.add('hidden');});
$('qaPdf')?.addEventListener('click',()=>{generatePDF();$('quickActionsModal')?.classList.add('hidden');});
$('qaShare')?.addEventListener('click',()=>{shareAllRecords();$('quickActionsModal')?.classList.add('hidden');});
$('qaSync')?.addEventListener('click',()=>{syncToCloud();$('quickActionsModal')?.classList.add('hidden');});
$('qaImage')?.addEventListener('click',async()=>{const owner=sessionLogin;try{await loadOptionalModule('image');if(owner===sessionLogin&&typeof shareAsImage==='function')await shareAsImage();}catch{showToast('Не вдалося відкрити звіт. Спробуйте ще раз.','⚠️');}$('quickActionsModal')?.classList.add('hidden');});

// =================== CANVAS CHART ENGINE ===================
class ChartEngine {
  constructor(canvasId, options={}) {
    this.canvas=$(canvasId); if(!this.canvas) return;
    this.ctx=this.canvas.getContext('2d');
    const isDarkMode = document.documentElement.classList.contains('dark');
    this.options={padding:40,barRadius:8,animDuration:600,unit:null,colors:{grid:isDarkMode?'rgba(255,255,255,0.06)':'rgba(0,0,0,0.05)',text:isDarkMode?'#636366':'#8e8e93'},...options};
    this.data=[]; this.animProgress=0; this.tooltip=null; this.width=0; this.height=0; this.interactionBound=false;
    this.setupCanvas(); this.setupInteraction();
  }
  setupCanvas() {
    if(!this.canvas) return;
    const dpr=window.devicePixelRatio||1, rect=this.canvas.getBoundingClientRect();
    if(rect.width===0||rect.height===0) return;
    this.canvas.width=rect.width*dpr; this.canvas.height=rect.height*dpr;
    this.ctx.setTransform(dpr,0,0,dpr,0,0);
    this.width=rect.width; this.height=rect.height;
  }
  setupInteraction() {
    if(!this.canvas||this.interactionBound) return;
    this.interactionBound=true;
    this.canvas.addEventListener('touchstart',e=>this.handleTouch(e),{passive:true});
    this.canvas.addEventListener('mousemove',e=>this.handleHover(e));
    this.canvas.addEventListener('mouseleave',()=>{this.tooltip=null;this.render();});
  }
  handleTouch(e){const rect=this.canvas.getBoundingClientRect();this.findBar(e.touches[0].clientX-rect.left);haptic('light');}
  handleHover(e){const rect=this.canvas.getBoundingClientRect();this.findBar(e.clientX-rect.left);}
  findBar(x) {
    if(!this.data.length) return;
    const barWidth=(this.width-this.options.padding*2)/this.data.length;
    const index=Math.floor((x-this.options.padding)/barWidth);
    this.tooltip=(index>=0&&index<this.data.length)?{index,x:this.options.padding+index*barWidth+barWidth/2}:null;
    this.render();
  }
  setData(data) { this.data=data; if(!this.width||!this.height){this.setupCanvas();if(!this.width||!this.height) return;} this.animate(); }
  animate() { if(this.animationFrame)cancelAnimationFrame(this.animationFrame);if(window.matchMedia('(prefers-reduced-motion: reduce)').matches){this.animProgress=1;this.render();return;}this.animProgress=0; const start=performance.now(); const tick=now=>{this.animProgress=Math.min((now-start)/this.options.animDuration,1);this.animProgress=1-Math.pow(1-this.animProgress,3);this.render();if(this.animProgress<1)this.animationFrame=requestAnimationFrame(tick);}; this.animationFrame=requestAnimationFrame(tick); }
  render() {
    if(!this.ctx||!this.width) return;
    const{ctx,width,height,data,options}=this; const{padding,barRadius,colors}=options;
    ctx.clearRect(0,0,width,height);
    if(!data.length){ctx.fillStyle=colors.text;ctx.font='12px -apple-system';ctx.textAlign='center';ctx.fillText('Немає даних',width/2,height/2);return;}
    const chartWidth=width-padding*2,chartHeight=height-padding*1.8,max=Math.max(...data.map(d=>d.value),1),barWidth=chartWidth/data.length,barPad=barWidth*0.25;
    ctx.strokeStyle=colors.grid;ctx.lineWidth=0.5;
    for(let i=0;i<=3;i++){const y=padding/2+(chartHeight/3)*i;ctx.beginPath();ctx.moveTo(padding,y);ctx.lineTo(width-padding,y);ctx.stroke();}
    data.forEach((d,i)=>{
      const barH=Math.max(2,(d.value/max)*chartHeight*this.animProgress);
      const x=padding+i*barWidth+barPad,y=padding/2+chartHeight-barH,w=barWidth-barPad*2,r=Math.min(barRadius,w/2,barH/2);
      ctx.shadowColor=d.color+'40';ctx.shadowBlur=8;ctx.shadowOffsetY=4;
      ctx.beginPath();ctx.moveTo(x,y+barH);ctx.lineTo(x,y+r);ctx.quadraticCurveTo(x,y,x+r,y);ctx.lineTo(x+w-r,y);ctx.quadraticCurveTo(x+w,y,x+w,y+r);ctx.lineTo(x+w,y+barH);ctx.closePath();
      const grad=ctx.createLinearGradient(x,y,x,y+barH);grad.addColorStop(0,d.color);grad.addColorStop(1,d.color+'80');ctx.fillStyle=grad;ctx.fill();
      ctx.shadowColor='transparent';ctx.shadowBlur=0;ctx.shadowOffsetY=0;
      ctx.fillStyle=colors.text;ctx.font='bold 9px -apple-system';ctx.textAlign='center';ctx.fillText(d.label,x+w/2,height-6);
    });
    if(this.tooltip&&this.tooltip.index<data.length){
      const d=data[this.tooltip.index];
      const tooltipText=this.options.unit?`${d.value} ${this.options.unit}`:`${fmt.format(d.value)} ₴`;
      ctx.font='bold 11px -apple-system';
      const tw=ctx.measureText(tooltipText).width+16,tx=Math.min(Math.max(this.tooltip.x-tw/2,4),width-tw-4);
      ctx.fillStyle='rgba(0,0,0,0.85)';ctx.beginPath();if(ctx.roundRect)ctx.roundRect(tx,4,tw,22,6);else ctx.rect(tx,4,tw,22);ctx.fill();
      ctx.fillStyle='white';ctx.textAlign='center';ctx.fillText(tooltipText,tx+tw/2,19);
    }
  }
}

class DonutChart {
  constructor(canvasId) { this.canvas=$(canvasId); if(!this.canvas) return; this.ctx=this.canvas.getContext('2d'); this.data=[]; this.animProgress=0; this.width=0; this.height=0; this.setupCanvas(); }
  setupCanvas() { if(!this.canvas) return; const dpr=window.devicePixelRatio||1,rect=this.canvas.getBoundingClientRect(); if(rect.width===0||rect.height===0) return; this.canvas.width=rect.width*dpr;this.canvas.height=rect.height*dpr; this.ctx.setTransform(dpr,0,0,dpr,0,0); this.width=rect.width;this.height=rect.height; }
  setData(data) { this.data=data.filter(d=>d.value>0); if(!this.width||!this.height){this.setupCanvas();if(!this.width||!this.height) return;} this.animate(); }
  animate() { if(this.animationFrame)cancelAnimationFrame(this.animationFrame);if(window.matchMedia('(prefers-reduced-motion: reduce)').matches){this.animProgress=1;this.render();return;}this.animProgress=0; const start=performance.now(); const tick=now=>{this.animProgress=Math.min((now-start)/800,1);this.animProgress=1-Math.pow(1-this.animProgress,3);this.render();if(this.animProgress<1)this.animationFrame=requestAnimationFrame(tick);}; this.animationFrame=requestAnimationFrame(tick); }
  render() {
    if(!this.ctx||!this.width) return;
    const{ctx,width,height,data}=this; ctx.clearRect(0,0,width,height); if(!data.length) return;
    const cx=width/2,cy=height/2,radius=Math.min(width,height)/2-8,innerRadius=radius*0.6,total=data.reduce((s,d)=>s+d.value,0);
    let startAngle=-Math.PI/2;
    data.forEach(d=>{ const sliceAngle=(d.value/total)*Math.PI*2*this.animProgress,endAngle=startAngle+sliceAngle; ctx.beginPath();ctx.arc(cx,cy,radius,startAngle,endAngle);ctx.arc(cx,cy,innerRadius,endAngle,startAngle,true);ctx.closePath(); ctx.fillStyle=d.color;ctx.shadowColor=d.color+'30';ctx.shadowBlur=4;ctx.fill();ctx.shadowColor='transparent';ctx.shadowBlur=0; startAngle=endAngle; });
    const totalText=fmt.format(total),fontSize=totalText.length>9?10:totalText.length>7?12:14;
    ctx.fillStyle=document.documentElement.classList.contains('dark')?'#fff':'#1c1c1e';
    ctx.font=`bold ${fontSize}px -apple-system`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(totalText,cx,cy-4);
    ctx.fillStyle='#8e8e93';ctx.font='9px -apple-system';ctx.fillText('₴',cx,cy+10);
  }
}

class SmartForecast {
  constructor(records) {
    this.records = records || [];
    this.sorted = [...this.records].sort((a,b) => a.month.localeCompare(b.month));
  }

  predict(month) { return KomunalkaModel.forecast(this.sorted,month); }

  detectAnomalies() {
    if (this.sorted.length < 4) return [];
    const values = this.sorted.map(r => r.total);
    const mean = values.reduce((a,b) => a+b, 0) / values.length;
    const std = Math.sqrt(values.reduce((s, v) => s + (v - mean)**2, 0) / values.length) || 1;
    return this.sorted
      .map((r, i) => ({ ...r, zScore: Math.abs((r.total - mean) / std) }))
      .filter(r => r.zScore > 2)
      .map(r => ({ month: r.month, total: r.total, reason: r.zScore > 3 ? 'Критична' : 'Помірна' }));
  }

  compareYearOverYear(month) {
    const [y, m] = month.split('-').map(Number);
    const lastYear = `${y-1}-${String(m).padStart(2,'0')}`;
    const current = this.sorted.find(r => r.month === month);
    const previous = this.sorted.find(r => r.month === lastYear);
    if (!current || !previous || previous.total === 0) return null;
    return {
      current: current.total,
      previous: previous.total,
      change: Math.round(((current.total - previous.total) / previous.total) * 100),
    };
  }

  getMovingAverage(months = 12) {
    const recent = this.sorted.slice(-months);
    if (!recent.length) return 0;
    return Math.round(recent.reduce((s, r) => s + r.total, 0) / recent.length);
  }
}

let dashChart, historyChart, serviceChart, donutChart, analyticsChart;

function currentAddressSnapshot(){return {id:currentAddressId,tariffs,name:addresses.find(address=>String(address.id)===String(currentAddressId))?.name||'Мій дім',prefs,records,customServices};}
let lastSavedProviderPeriod=null;
const providerReadingFields={water:'wCur',hotWater:'hwCur',electro:'dCur',gas:'gCur'};
function openMonthlyEntry(field,month=getMonthKey()){
  if(!saveDraft())return;
  $('monthInput').value=month;switchTab('tabCalc');
  const target=$(field||'monthInput');const detail=target?.closest('.meter-details');if(detail)detail.open=true;target?.scrollIntoView?.({block:'center',behavior:'smooth'});target?.focus({preventScroll:true});
}
function openReminderTask(id,month){
  const address=currentAddressSnapshot();
  const scheduled=KomunalkaReminders.schedule(address,activeSettings).find(item=>String(item.id)===id);
  const services=scheduled?.active&&scheduled.enabled!==false
    ?KomunalkaProviders.services(address).filter(service=>service.meter&&(service.id===id||(id==='water'&&service.id==='hotWater')))
    :[];
  if(KomunalkaProviders.periodRecords(address,month).length>1){openProviderHistory(month);return;}
  const ready=providerMailServices(address,month).find(service=>services.some(target=>target.id===service.id));
  if(ready){openProviderEmail(ready.id,month);return;}
  openMonthlyEntry(providerReadingFields[services[0]?.id],month);
}
function renderMonthlyTasks(){
  if(window.KomunalkaInbox)window.KomunalkaInbox.refresh();
  else if(!isGuest&&sessionLogin)loadOptionalModule('inbox').then(()=>window.KomunalkaInbox.refresh()).catch(()=>{});
  const target=$('monthlyTasksList');if(!target)return;
  const month=getMonthKey(),address=currentAddressSnapshot(),input=KomunalkaMonth.readings(address,month),reminders=KomunalkaMonth.reminders(address,activeSettings),rec=input.record;
  const contacts=KomunalkaProviders.services(address).filter(service=>service.meter);
  const periodByService=service=>reminders.find(reminder=>reminder.id===(service.id==='hotWater'?'water':service.id))?.cycle||month;
  const transferItem=(service,period)=>{
    const card=KomunalkaProviders.get(activeSettings,address.id,service.id);
    const values=KomunalkaProviders.meterValues(address,service.id,period);
    return {service,period,card,values,state:KomunalkaProviders.deliveryState(activeSettings,address.id,service.id,period,values)};
  };
  const showMailAction=item=>item.card.email||item.service.id==='water'||!item.values;
  const readyToTransfer=contacts.map(service=>transferItem(service,periodByService(service))).filter(showMailAction);
  const emailServices=readyToTransfer.filter(item=>item.card.email&&item.values&&item.state!=='sent').map(item=>item.service);
  const lastSaved=lastSavedProviderPeriod;
  const extra=lastSaved?.owner===sessionLogin&&lastSaved.address===address.id
    ?contacts.filter(service=>periodByService(service)!==lastSaved.month).map(service=>transferItem(service,lastSaved.month)).filter(item=>item.values&&showMailAction(item))
    :[];
  renderMonthlyMailActions([...extra,...readyToTransfer].sort((a,b)=>
    Number(Boolean(b.card.email&&b.values&&b.state!=='sent'))-Number(Boolean(a.card.email&&a.values&&a.state!=='sent'))));
  const entryDone=input.total>0&&input.done===input.total,payDone=Boolean(rec&&getOutstandingAmount(rec)===0),transfersDone=reminders.length>0&&reminders.every(r=>r.done);
  const missing=input.services.filter(s=>!s.done).map(s=>s.label);
  const readingText=input.total?`${input.done} з ${input.total} послуг внесено${missing.length?' · Залишилось: '+missing.join(', '):''}`:'Виберіть послуги в налаштуваннях';
  const paymentText=!rec?'Спочатку внесіть показники':rec.total===0?'За цей місяць немає нарахувань':payDone?'Оплату позначено в застосунку':`Залишилось ${fmt.format(getOutstandingAmount(rec))} ₴${getPaidAmount(rec)>0?' · частково сплачено':''}`;
  const period=rem=>{const f=date=>new Date(date).toLocaleDateString('uk-UA',{day:'numeric',month:'short',timeZone:'UTC'});return `${f(rem.start)} — ${f(rem.end)}`;};
  const transferStage=rem=>{
    if(rem.done)return 'Передано · підтверджено вами';
    const related=KomunalkaMonth.readings(address,rem.cycle).services.filter(service=>service.id===rem.id||(rem.id==='water'&&service.id==='hotWater'));
    if(emailServices.some(service=>service.id===rem.id||(rem.id==='water'&&service.id==='hotWater')))return 'Показники збережено · лист готовий';
    if(related.some(service=>!service.done))return 'Спочатку збережіть показники';
    return related.length?'Показники збережено · очікує передачі':'Очікує виконання';
  };
  const row=(id,icon,title,subtitle,done,button)=>`<div class="month-task ${done?'task-done':''}" data-month-task="${id}"><span class="task-icon" aria-hidden="true"><i class="fa-solid ${done?'fa-check':icon}"></i></span><div class="task-copy"><h4>${title}</h4><p>${escapeHtml(subtitle)}</p></div>${button}</div>`;
  const action=(id,label,disabled=false)=>`<button type="button" class="task-action" data-month-action="${id}" ${disabled?'disabled':''}>${label}</button>`;
  target.innerHTML=row('readings','fa-pen-to-square','Показники',readingText,entryDone,action(input.total?'readings':'settings',input.total?(entryDone?'Переглянути':'Внести'):'Обрати'))+
    `<details class="monthly-transfers"><summary>${row('transfer','fa-paper-plane','Графік передачі',reminders.length?`${reminders.filter(r=>r.done).length} з ${reminders.length} позначено виконаними`:'Налаштуйте дні передачі показників',transfersDone,'<i class="fa-solid fa-chevron-down" aria-hidden="true"></i>')}</summary><div class="transfer-list">${reminders.length?reminders.map((r,i)=>`<div class="transfer-item"><div><strong>${escapeHtml(r.label)}</strong><p>${escapeHtml(period(r))}${r.done?' · Виконано':r.overdue?' · Період минув':''}</p><p class="transfer-stage ${r.done?'is-done':''}">${escapeHtml(transferStage(r))}</p></div><button type="button" class="task-action" data-transfer-index="${i}" ${!canEditData()||(!r.available&&!r.done)?'disabled':''}>${r.done?'Скасувати':r.available?'Передано':'Ще не час'}</button></div>`).join(''):action('reminders','Налаштувати нагадування')}${emailServices.map(service=>`<button type="button" class="task-action transfer-email-action" data-email-service="${escapeAttr(service.id)}"><i class="fa-solid fa-envelope" aria-hidden="true"></i> Лист: ${escapeHtml(service.label)}</button>`).join('')}${action('providers','Постачальники та кабінети')}<p class="task-note">Лист відкривається як чернетка. Позначайте «Передано» лише після фактичного надсилання.</p></div></details>`+
    row('payment','fa-wallet','Оплата',paymentText,payDone,payDone?action('payment','Деталі'):'');
  const mailThisMonth=readyToTransfer.filter(item=>item.card.email&&item.period===month);
  const hasTransfer=reminders.length>0||mailThisMonth.length>0;
  const transferComplete=hasTransfer&&reminders.every(reminder=>reminder.done)&&mailThisMonth.every(item=>item.state==='sent');
  const completed=Number(entryDone)+Number(transferComplete)+Number(payDone),steps=2+Number(hasTransfer);
  $('monthlyTasksCount').textContent=`${completed} / ${steps}`;
  $('monthlyTasksProgressText').textContent=`Виконано ${completed} з ${steps} справ за місяць`;
  target.querySelectorAll('[data-month-action]').forEach(button=>button.addEventListener('click',()=>{if(['settings','reminders','providers'].includes(button.dataset.monthAction)){switchTab('tabSettings');if(button.dataset.monthAction==='providers')$('providerMonth').value=getMonthKey();openSettingsPanel(button.dataset.monthAction==='settings'?'home':button.dataset.monthAction);return;}openMonthlyEntry(button.dataset.monthAction==='payment'?'paymentStatusInput':({water:'wCur',hotWater:'hwCur',electro:'dCur',gas:'gCur'}[input.services.find(s=>!s.done)?.id]||'monthInput'));}));
  target.querySelectorAll('[data-transfer-index]').forEach(button=>button.addEventListener('click',()=>{
    if(!requireEdit())return;const reminder=reminders[Number(button.dataset.transferIndex)];if(!reminder||(!reminder.available&&!reminder.done))return;
    prefs.reminderCompletions={...prefs.reminderCompletions};if(reminder.done)delete prefs.reminderCompletions[reminder.id];else prefs.reminderCompletions[reminder.id]=reminder.cycle;
    debouncedSync();checkReminders();renderMonthlyTasks();$('monthlyTasksList').querySelector('details').open=true;showToast(reminder.done?'Позначку скасовано':'Виконання збережено','✓');
  }));
  target.querySelectorAll('[data-email-service]').forEach(button=>button.addEventListener('click',()=>{
    const item=readyToTransfer.find(entry=>entry.service.id===button.dataset.emailService);
    if(item)openProviderEmail(item.service.id,item.period);
  }));
  $('dashMonthStatus').textContent=rec?(entryDone?'Показники за місяць внесено':'Місяць заповнено частково'):'За цей місяць ще немає запису';
  $('dashMonthStatus').classList.toggle('hidden',entryDone);
  const next=KomunalkaMonth.nextAction(input,reminders,rec?getOutstandingAmount(rec):0,emailServices.map(service=>service.id));
  $('dashAddBtn').dataset.action=next.kind;$('dashAddBtn').dataset.service=next.serviceId||'';
  $('dashAddBtn').dataset.month=next.reminder?.cycle||month;
  const label=$('dashAddBtn').querySelector('span');if(label)label.textContent=({setup:'Обрати послуги',readings:rec?'Продовжити показники':'Внести показники',email:'Підготувати лист',transfer:'Передати показники',payment:'Позначити оплату',review:'Переглянути показники'})[next.kind];
  const icon=$('dashAddBtn').querySelector('i');if(icon)icon.className=`fa-solid ${({setup:'fa-gear',readings:'fa-pen-to-square',email:'fa-envelope',transfer:'fa-paper-plane',payment:'fa-wallet',review:'fa-check'})[next.kind]}`;
  const end=next.reminder?new Date(next.reminder.end).toLocaleDateString('uk-UA',{day:'numeric',month:'long',timeZone:'UTC'}):'';
  $('dashNextActionMeta').textContent=next.reminder?`${next.reminder.overdue?'Період минув':'Наступна дія'} · ${next.reminder.label} · до ${end}`:next.kind==='readings'?'Наступна дія · '+(input.services.find(service=>!service.done)?.label||'показники'):next.kind==='payment'?'Наступна дія · оплата':next.kind==='setup'?'Почніть із потрібних послуг':'Справи за місяць виконано';
  $('dashboardNextAction').hidden=next.kind==='email'&&readyToTransfer.some(item=>item.card.email&&item.period===(next.reminder?.cycle||month));
  $('dashPaymentBtn').hidden=!rec||payDone||!canEditData()||next.kind==='payment';

}
function providerPeriodLabel(month){
  return new Intl.DateTimeFormat('uk-UA',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(month+'-01T12:00:00Z'));
}
function renderMonthlyMailActions(items){
  const panel=$('monthlyMailActions');if(!panel)return;
  panel.hidden=isGuest||items.length===0;
  panel.replaceChildren();
  if(panel.hidden)return;
  for(const {service,period,values,state,card} of items){
    const row=document.createElement('div');row.className='provider-month-row';
    if(values&&card.email&&state!=='sent')row.classList.add('is-ready');
    const label=document.createElement('div');label.className='provider-month-label';
    const iconBox=document.createElement('span');iconBox.className='task-icon';
    const icon=document.createElement('i');icon.className='fa-solid fa-'+service.icon;icon.setAttribute('aria-hidden','true');iconBox.append(icon);
    const title=document.createElement('strong');title.textContent=service.label;
    const subtitle=document.createElement('small');
    const current=values?.length===1?values[0].current.replace('.',',')+' '+values[0].unit:'';
    const status=state==='changed'?'Показники змінено':state==='sent'?'Передано':values?(card.email?'Лист готовий':'Показник збережено'):'Потрібен запис';
    subtitle.textContent=[providerPeriodLabel(period),current,status].filter(Boolean).join(' · ');
    label.append(title,subtitle);
    const action=document.createElement('button');action.type='button';action.className='task-action';
    const ambiguous=KomunalkaProviders.periodRecords(currentAddressSnapshot(),period).length>1;
    action.textContent=values?(!card.email?'Додати email':state==='sent'?'Переглянути':'Передати'):(ambiguous?'Вибрати запис':'Внести');
    action.addEventListener('click',()=>values?openProviderEmail(service.id,period):ambiguous?openProviderHistory(period):openMonthlyEntry(providerReadingFields[service.id],period));
    row.append(iconBox,label,action);panel.append(row);
  }
}
function openProviderHistory(month){
  if(!saveDraft())return;
  $('searchRecords').value=month;
  switchTab('tabHistory');
  document.querySelector('#filterButtons [data-filter="all"]')?.click();
  const card=[...document.querySelectorAll('[data-provider-record-month]')].find(item=>item.dataset.providerRecordMonth===month);
  card?.scrollIntoView?.({block:'center'});
  card?.querySelector('[data-toggle-details]')?.focus({preventScroll:true});
  showToast('Відкрийте потрібний запис і виберіть послугу','ℹ️');
}
function renderEntryReview(valid=validateReadingsUI()){
  if(!$('entryReviewTotal'))return;
  const month=$('monthInput')?.value,historic=records.find(r=>r.month===month),t=historic?.tariffSnapshot?{...tariffs,...historic.tariffSnapshot}:tariffs;
  const base=[['Вода','waterCost',prefs.showWater],['Гаряча вода','hotWaterCost',prefs.showHotWater],['Світло','electroCost',prefs.showElectro],['Газ','gasCost',prefs.showGas],['Інші послуги','customCost',activeCustomServices().length>0]].filter(([,key,enabled])=>enabled||Number(currentCalc[key])>0);
  const paid=getPaymentInputData().paidAmount;
  $('entryReviewMonth').textContent=/^\d{4}-\d{2}$/.test(month)?new Date(month+'-01T12:00:00').toLocaleDateString('uk-UA',{month:'long',year:'numeric'}):'';
  const missingPrevious=readingInputIds.filter(id=>id.endsWith('Prev')).some(id=>$(id)?.getAttribute('aria-invalid')==='true'&&$(id).value==='');
  $('entryReviewStatus').textContent=!valid?(missingPrevious?'Вкажіть попередній показник. Якщо лічильник починав із нуля, введіть 0.':'Перевірте показники та суми послуг. Від’ємні значення недоступні.'):historic?'Ви оновлюєте наявний запис. Історичні суми зберігаються для незмінених показників.':'Можна зберегти частину послуг, а решту додати пізніше.';
  $('entryReviewStatus').classList.toggle('review-error',!valid);
  $('entryReviewLines').innerHTML=valid?base.map(([label,key])=>`<div class="review-line"><span>${label}</span><strong>${fmt.format(currentCalc[key]||0)} ₴</strong></div>`).join(''):'';
  const insightTarget=$('entryInsights');
  if(insightTarget){
    const entered=id=>$(id)?.value.trim()!=='';
    const current={
      water:prefs.showWater&&entered('wCur')?formUsage('wPrev','wCur'):null,
      hotWater:prefs.showHotWater&&entered('hwCur')?formUsage('hwPrev','hwCur'):null,
      electro:prefs.showElectro&&(entered('dCur')||(entryElectricityMode().twoZone&&entered('nCur')))?formUsage('dPrev','dCur')+(entryElectricityMode().twoZone?formUsage('nPrev','nCur'):0):null,
      gas:prefs.showGas&&entered('gCur')?formUsage('gPrev','gCur'):null,
    };
    const insights=valid?KomunalkaInsights.compare(records,month,current).filter(item=>item.tone!=='normal'):[];
    insightTarget.innerHTML=insights.map(item=>`<div class="entry-insight is-${item.tone}"><i class="fa-solid ${item.tone==='high'?'fa-arrow-trend-up':'fa-arrow-trend-down'}" aria-hidden="true"></i><div><strong>${escapeHtml(item.label)}: ${fmt.format(item.value)} ${escapeHtml(item.unit)}</strong><p>${escapeHtml(item.detail)} Середнє — ${fmt.format(item.average)} ${escapeHtml(item.unit)}.</p></div></div>`).join('');
    insightTarget.classList.toggle('hidden',insights.length===0);
  }
  for(const [id,value] of [['entryReviewTotal',currentCalc.total],['entryReviewPaid',paid],['entryReviewBalance',Math.max(0,currentCalc.total-paid)]])$(id).textContent=valid?fmt.format(value)+' ₴':'—';
  const rate=(id,text)=>{if($(id))$(id).textContent=historic&&!historic.tariffSnapshot?'Тариф старого запису не збережено. Незмінені показники зберігають історичну суму.':text;};
  rate('blockWaterRate',`Тариф: ${fmt.format(t.water)} ₴ / м³`);rate('blockHotWaterRate',`Тариф: ${fmt.format(t.hotWater)} ₴ / м³`);rate('blockGasRate',`Тариф: ${fmt.format(t.gas)} ₴ / м³`);
  rate('blockElectroRate',entryElectricityMode().winter&&$('isWinterInput')?.checked?`До ${t.winterLimit} кВт·год: ${fmt.format(t.electroWinter)} ₴; понад ліміт: ${fmt.format(t.electroBase)} ₴.${entryElectricityMode().twoZone?' Нічний коефіцієнт: '+t.nightCoef+'.':''}`:`День: ${fmt.format(t.electroBase)} ₴ / кВт·год${entryElectricityMode().twoZone?' · Ніч: '+fmt.format(t.electroBase*t.nightCoef)+' ₴ / кВт·год':''}`);
}

// =================== DASHBOARD ===================
function receiptLines(rec) {
  if (!rec) return '<p class="receipt-empty">За цей місяць показники ще не внесені.</p>';
  const tariff = rec.tariffSnapshot || {};
  const meter = (prev, cur, rate, cost) => {
    const used = Number(cur) - Number(prev), price = Number(rate);
    return used > 0 && price > 0 && Math.abs(used * price - Number(cost)) < 0.01 ? `${fmt.format(used)} м³ × ${fmt.format(price)}` : '';
  };
  const replaced = ['dPrev', 'dCur', 'nPrev', 'nCur'].some(key => rec._meterEvents?.[key]);
  const day = Number(rec.dCur) - Number(rec.dPrev), night = Number(rec.nCur) - Number(rec.nPrev);
  const zones = !replaced && hasRecordedNightZone(rec) && day >= 0 && night >= 0 ? `День ${fmt.format(day)} · Ніч ${fmt.format(night)} кВт·год` : '';
  const custom = Object.values(rec.customData || {}).filter(item => Number(item?.val) > 0);
  const customTotal = custom.reduce((sum, item) => sum + Number(item.val), 0);
  const lines = [
    ['Вода', meter(rec.wPrev, rec.wCur, tariff.water, rec.waterCost), rec.waterCost],
    ['Гаряча вода', '', rec.hotWaterCost],
    ['Електрика', zones, rec.electroCost],
    ['Газ', meter(rec.gPrev, rec.gCur, tariff.gas, rec.gasCost), rec.gasCost],
    ...(Math.abs(customTotal - Number(rec.customCost || 0)) < 0.01 ? custom.map(item => [item.name || 'Інша послуга', '', item.val]) : [['Інші послуги', '', rec.customCost]])
  ].filter(([, , cost]) => Number(cost) > 0);
  return lines.map(([name, detail, cost]) => `<div class="receipt-line"><div><span>${escapeHtml(String(name))}</span>${detail ? `<small>${detail}</small>` : ''}</div><b>${fmt.format(Number(cost))} ₴</b></div>`).join('') || '<p class="receipt-empty">Нарахувань немає.</p>';
}
function renderPaymentProgress(record) {
  const total = Math.max(0, normalizeNumber(record?.total));
  const visible = total > 0;
  const paid = getPaidAmount(record);
  // Only a settled account should ever display 100%.
  const percent = visible && isRecordPaid(record) ? 100
    : visible ? Math.min(99, Math.floor(100 * paid / total)) : 0;
  $('paymentProgress').hidden = !visible;
  $('paidRatio').value = percent;
  $('paidPercent').textContent = !visible ? '' : percent === 100 ? 'Сплачено повністю'
    : paid > 0 && percent === 0 ? 'Сплачено <1%' : 'Сплачено ' + percent + '%';
  $('balanceTitle').textContent = record ? 'Залишилось сплатити' : 'Нарахувань ще немає';
  $('receiptDetails').hidden = !record;
  if (!record) $('receiptDetails').open = false;
}

function renderDashboard() {
  const hour=new Date().getHours();
  let greeting='Доброго дня!'; if(hour<6) greeting='Доброї ночі!'; else if(hour<12) greeting='Доброго ранку!'; else if(hour>=18) greeting='Доброго вечора!';
  if($('dashGreeting')) $('dashGreeting').textContent = displayName ? `${greeting.replace('!',',')} ${displayName.split(' ')[0]}!` : greeting;
  if(records.length===0){$('dashEmptyState')?.classList.remove('hidden');}else{$('dashEmptyState')?.classList.add('hidden');}
  const curMonth=getMonthKey();
  if($('dashMonthLabel')) $('dashMonthLabel').textContent=new Date(curMonth+'-01').toLocaleString('uk-UA',{month:'long',year:'numeric'});
  const streak=getStreak(records); if($('streakValue')) $('streakValue').textContent=streak; renderStreakDots(streak);
  const curRec=records.find(r=>r.month===curMonth);
  renderPaymentProgress(curRec);
  renderDashboardBillChange(curMonth);
  if($('dashCurrentMonth'))$('dashCurrentMonth').textContent=curRec?fmt.format(curRec.total)+' ₴':'—';
  if($('dashBalance'))$('dashBalance').textContent=curRec?fmt.format(getOutstandingAmount(curRec))+' ₴':'—';
  if($('dashPaid'))$('dashPaid').textContent=curRec?fmt.format(getPaidAmount(curRec))+' ₴':'—';
  if($('dashReceipt'))$('dashReceipt').innerHTML=receiptLines(curRec);
  if($('dashServices')){
    const services=[['Електрика',curRec?.electroCost],['Вода',curRec?.waterCost],['Гаряча вода',curRec?.hotWaterCost],['Газ',curRec?.gasCost],['Інші послуги',curRec?.customCost]].filter(([,cost])=>cost>0);
    $('dashServices').innerHTML=services.length?services.map(([name,cost])=>`<div class="service-line"><span>${name}</span><span>${fmt.format(cost)} ₴</span></div>`).join(''):'<p class="py-4 text-slate-500">За цей місяць показники ще не внесені.</p>';
  }
  if($('dashRecordsCount')) $('dashRecordsCount').textContent=records.length;
  if(records.length>0){const avg=records.reduce((s,r)=>s+r.total,0)/records.length;if($('dashAvg'))$('dashAvg').textContent=fmt.format(avg)+' ₴';}else{if($('dashAvg'))$('dashAvg').textContent='0 ₴';}
  const unpaid=records.filter(r=>getOutstandingAmount(r)>0),otherUnpaid=unpaid.filter(r=>r.month!==curMonth),debtTotal=otherUnpaid.reduce((s,r)=>s+getOutstandingAmount(r),0);
  if(unpaid.length>0){$('dashDebtCard')?.classList.remove('hidden');animateNumber($('dashDebt'),debtTotal);if($('dashDebtMonths'))$('dashDebtMonths').textContent=`${otherUnpaid.length} міс. з неоплаченим залишком`;$('debtBadge')?.classList.remove('hidden');if($('debtBadge'))$('debtBadge').textContent=unpaid.length;}
  else{$('dashDebtCard')?.classList.add('hidden');$('debtBadge')?.classList.add('hidden');}
  $('dashDebtCard')?.classList.toggle('hidden',otherUnpaid.length===0);
  renderMonthlyTasks();
  renderDashCanvasChart(); renderBudgetProgress(curRec); renderDonutChart(curRec); renderSmartInsight(curRec,curMonth); renderMonthMiniWidget(curRec,curMonth); renderAchievements(); renderTips();
  const unlocked=getUnlockedAchievements().length; if($('achCounter'))$('achCounter').textContent=`${unlocked}/${ACHIEVEMENTS.length}`;
  checkReminders();
}

function renderDashboardBillChange(month){
  const button=$('dashBillChange');
  if(!button)return;
  const pair=KomunalkaInsights.comparisonForMonth(records,month);
  button.hidden=!pair;
  if(!pair)return;
  const {comparison,previous}=pair;
  const baseline=new Date(previous.month+'-01T12:00:00').toLocaleDateString('uk-UA',{month:'long',year:'numeric'});
  const change=comparison.delta===0?'Сума без змін':`На ${fmt.format(Math.abs(comparison.delta)/100)} ₴ ${comparison.delta>0?'більше':'менше'}`;
  $('dashBillChangeTitle').textContent=change+(comparison.delta===0?', як і за ':', ніж за ')+baseline;
  const driver=comparison.rows.find(row=>row.delta);
  $('dashBillChangeDetail').textContent=driver?'Найбільша зміна · '+driver.label:'Переглянути розбивку';
}

function getNextDeadlineLabel(){
  if(!prefs.remindersEnabled)return 'Нагадування вимкнені';
  const due=currentReminderItems();if(due.length)return 'Зараз: '+due.map(r=>`${r.emoji||'🔔'} ${r.label}`).join(', ');
  const today=new Date();for(let days=1;days<=62;days++){const date=new Date(+today+days*86400000);const next=KomunalkaReminders.due({id:currentAddressId,prefs},activeSettings,date);if(next.length)return `${next[0].emoji||'🔔'} ${next[0].label}: `+date.toLocaleDateString('uk-UA',{timeZone:'Europe/Kyiv',day:'numeric',month:'short'});}
  return 'Активних нагадувань немає';
}

function renderMonthMiniWidget(curRec, curMonth) {
  if (!$('monthMiniWidget')) return;
  const debt = records.reduce((sum, rec) => sum + getOutstandingAmount(rec), 0);
  if ($('miniDebt')) $('miniDebt').textContent = fmt.format(debt) + ' ₴';
  if ($('miniDeadline')) $('miniDeadline').textContent = getNextDeadlineLabel();
  let forecast = curRec?.total || 0;
  if (!forecast) {
    const prediction = new SmartForecast(records).predict(curMonth);
    forecast = prediction?.predicted || (records.length ? records.slice(-3).reduce((sum, rec)=>sum + rec.total, 0) / Math.min(3, records.length) : 0);
  }
  if ($('miniForecast')) $('miniForecast').textContent = fmt.format(forecast) + ' ₴';
}

function renderBudgetProgress(curRec) {
  const budgetEl=$('budgetProgressCard'); if(!budgetEl) return;
  const plan=addressPlan(),month=getMonthKey(),budget=KomunalkaBudget.limit(plan,month);
  budgetEl.classList.toggle('hidden',isGuest||!budget);
  if(isGuest||!budget)return;
  const duplicate=records.filter(r=>r.month===month).length>1;
  const valid=!duplicate&&KomunalkaModel.nonnegative(curRec?.total);
  const spent=valid?Number(curRec.total):0,percent=spent/budget*100,isOver=spent>budget;
  $('budgetSpent').textContent=valid?fmt.format(spent):'—';
  $('budgetLimit').textContent=fmt.format(budget);
  $('budgetRemaining').textContent=!valid?(duplicate?'Перевірте дублікати':'Ще немає нарахувань'):
    (isOver?'Перевищено на ':'Залишилося ')+fmt.format(Math.abs(budget-spent))+' ₴';
  $('budgetRemaining').className='text-[10px] font-bold '+(isOver?'text-red-500':'text-slate-500');
  const bar=$('budgetBar');
  bar.style.width=Math.min(100,percent)+'%';
  bar.className='h-full rounded-full transition-all duration-700 '+(isOver?'bg-red-500':'bg-brand');
  $('budgetPercent').textContent=valid?Math.round(percent)+'%':'—';
  let notice=$('budgetOutlook');
  if(!notice){
    notice=document.createElement('button');notice.id='budgetOutlook';notice.type='button';
    notice.onclick=()=>{switchTab('tabAnalytics');loadOptionalModule('analytics').then(()=>window.KomunalkaAnalytics.openPlan()).catch(()=>{});};
    budgetEl.append(notice);
  }
  const forecast=KomunalkaBudget.outlook(plan,records,month);
  notice.textContent=forecast?.excess>0?'Наступного місяця можливе перевищення на '+fmt.format(forecast.excess/100)+' ₴ · Переглянути план':'Переглянути фінансовий план →';
}

function renderDonutChart(curRec) {
  if(!$('donutCanvas')) return;
  if(!donutChart) donutChart=new DonutChart('donutCanvas');
  if(!curRec||curRec.total===0){if(donutChart.ctx&&donutChart.width)donutChart.ctx.clearRect(0,0,donutChart.width,donutChart.height);const legend=$('donutLegend');if(legend)legend.innerHTML='<span class="text-[9px] text-slate-400">Немає даних</span>';return;}
  const data=[];
  if(curRec.waterCost>0)    data.push({value:curRec.waterCost,   color:'#3b82f6',label:'Вода'});
  if(curRec.hotWaterCost>0) data.push({value:curRec.hotWaterCost,color:'#ef4444',label:'Гар.'});
  if(curRec.electroCost>0)  data.push({value:curRec.electroCost, color:'#eab308',label:'Світло'});
  if(curRec.gasCost>0)      data.push({value:curRec.gasCost,     color:'#f97316',label:'Газ'});
  if(curRec.customCost>0)   data.push({value:curRec.customCost,  color:'#a855f7',label:'Інше'});
  donutChart.setData(data);
  const legend=$('donutLegend');
  if(legend) legend.innerHTML=data.map(d=>`<div class="flex items-center gap-1.5"><div class="w-2.5 h-2.5 rounded-full" style="background:${d.color}"></div><span class="text-[9px] font-bold text-slate-500">${d.label}</span></div>`).join('');
}

function renderDashCanvasChart() {
  if(!$('dashChartCanvas')) return;
  if(!dashChart) dashChart=new ChartEngine('dashChartCanvas',{padding:24,barRadius:6});
  const sorted=[...records].sort((a,b)=>new Date(b.month)-new Date(a.month)).slice(0,8).reverse();
  dashChart.setData(sorted.map(r=>({value:r.total,label:new Date(r.month+'-01').toLocaleString('uk-UA',{month:'short'}).slice(0,3),color:isRecordPaid(r)?'#007aff':getPaymentStatus(r)==='partial'?'#ffcc00':'#ff9500'})));
}

function renderSmartInsight(curRec,curMonth) {
  const insightEl=$('dashInsight'),textEl=$('dashInsightText'); if(!insightEl||!textEl) return;
  if(records.length<2){insightEl.classList.add('hidden');return;}
  const sorted=[...records].sort((a,b)=>new Date(b.month)-new Date(a.month));
  const[sy,sm]=curMonth.split('-').map(Number);
  const prevDate=new Date(sy,sm-2),prevMonth=`${prevDate.getFullYear()}-${String(prevDate.getMonth()+1).padStart(2,'0')}`;
  const prevRec=sorted.find(r=>r.month===prevMonth);
  let insight='';
  if(curRec&&prevRec&&prevRec.total>0){const diff=Math.round(((curRec.total-prevRec.total)/prevRec.total)*100);if(diff<-10)insight=`Зекономили ${Math.abs(diff)}% vs ${new Date(prevMonth+'-01').toLocaleString('uk-UA',{month:'long'})} 🎉`;else if(diff>15)insight=`Витрати +${diff}% порівняно з минулим місяцем`;else if(diff>=-10&&diff<=5)insight=`Витрати стабільні — чудово! 👍`;}
  if(!insight&&records.length>=3){const avg=sorted.slice(0,3).reduce((s,r)=>s+r.total,0)/3;insight=`Середні за 3 міс: ${fmt.format(avg)} ₴`;}
  if(!insight){const str=getStreak(records);if(str>=3)insight=`Серія ${str} міс. — так тримати! 🔥`;}
  if(insight){insightEl.classList.remove('hidden');textEl.textContent=insight;}else{insightEl.classList.add('hidden');}
}

function renderStreakDots(streak) { const container=$('streakDots'); if(!container) return; let html=''; for(let i=0;i<6;i++) html+=`<div class="streak-dot ${i<streak?'active':'inactive'} ${i===0?'today':''}"></div>`; container.innerHTML=html; }

function animateNumber(el,target) {
  if(!el) return;
  const current=parseFloat(el.textContent.replace(/[^\d.,]/g,'').replace(',','.'))||0;
  if(Math.abs(current-target)<0.01){el.textContent=fmt.format(target)+' ₴';return;}
  const duration=400,start=performance.now(),from=current;
  function tick(now){const elapsed=now-start,progress=Math.min(elapsed/duration,1),eased=1-Math.pow(1-progress,3);el.textContent=fmt.format(from+(target-from)*eased)+' ₴';if(progress<1)requestAnimationFrame(tick);}
  requestAnimationFrame(tick);
}

// =================== CALCULATION ===================
const readingInputIds=['wPrev','wCur','hwPrev','hwCur','dPrev','dCur','nPrev','nCur','gPrev','gCur'];
function getV(id){return Math.max(0,parseFloat($(id)?.value)||0);}

let calcDebounceTimer;
function debouncedCalculate(){clearTimeout(calcDebounceTimer);calcDebounceTimer=setTimeout(()=>{calculatePreview();updateSmartBadges();},150);}

function entryElectricityMode(){
  const record=records.find(item=>item.month===$('monthInput')?.value);
  return {twoZone:nightElectricityEnabled(),winter:record?.calculationMode?.winter??prefs.electroWinter};
}
function applyEntryElectricityMode(){
  const mode=entryElectricityMode();
  if($('electroNightRow'))$('electroNightRow').hidden=!mode.twoZone;
  for(const [id,label] of [['dPrev','попередні показники'],['dCur','поточні показники']]){
    if($(id))$(id).setAttribute('aria-label',`Світло${mode.twoZone?' · день':''}: ${label}`);
  }
  for(const id of ['lblDay1','lblDay2'])if($(id))$(id).textContent=mode.twoZone?'(День)':'';
  if($('winterCheckboxWrapper'))$('winterCheckboxWrapper').style.display=mode.winter?'flex':'none';
  for(const id of ['nPrev','nCur'])if($(id))$(id).disabled=!mode.twoZone||!canEditData();
}
function formMeterEvents(){try{const value=JSON.parse($('meterEventsInput')?.value||'{}');return value&&typeof value==='object'&&!Array.isArray(value)?value:{};}catch{return {};}}
function recordUsage(record,previous,current){return KomunalkaMeters.usage(record[previous],record[current],record._meterEvents?.[previous])??0;}
function formUsage(previous,current){return KomunalkaMeters.usage($(previous)?.value??'',$(current)?.value??'',formMeterEvents()[previous])??0;}
function customFormData(historic){
  const entries=new Map(Object.entries(historic?.customData||{}));
  for(const service of activeCustomServices()){
    const input=$(`custom_${service.id}`),raw=input?.value.trim()||'';
    if(raw!=='')entries.set(String(service.id),{...(entries.get(String(service.id))||{}),name:service.name,val:Number(raw)});
    else if(!historic&&service.defaultSum!==''&&service.defaultSum!=null)entries.set(String(service.id),{name:service.name,val:Number(service.defaultSum)});
  }
  return Object.fromEntries(entries);
}
function calculatePreview() {
  const historic=records.find(r=>r.month===$('monthInput')?.value);
  const calculationTariffs=historic?.tariffSnapshot?{...tariffs,...historic.tariffSnapshot}:tariffs;
  if(prefs.showWater)    currentCalc.waterCost   =formUsage('wPrev','wCur')*calculationTariffs.water;    else currentCalc.waterCost=0;
  if(prefs.showHotWater) currentCalc.hotWaterCost=formUsage('hwPrev','hwCur')*calculationTariffs.hotWater; else currentCalc.hotWaterCost=0;
  if(prefs.showElectro){
    const dV=formUsage('dPrev','dCur');
    const nV=nightElectricityEnabled()?formUsage('nPrev','nCur'):(historic?recordUsage(historic,'nPrev','nCur'):0);
    currentCalc.electroCost=KomunalkaModel.electricity(dV,nV,calculationTariffs,entryElectricityMode().winter&&$('isWinterInput')?.checked);
  } else currentCalc.electroCost=0;
  if(prefs.showGas) currentCalc.gasCost=formUsage('gPrev','gCur')*calculationTariffs.gas; else currentCalc.gasCost=0;
  const customValues=customFormData(historic);
  currentCalc.customCost=Object.values(customValues).reduce((sum,item)=>sum+Number(item.val||0),0);
  if(historic){
    for(const [key,enabled] of [['waterCost',prefs.showWater],['hotWaterCost',prefs.showHotWater],['electroCost',prefs.showElectro],['gasCost',prefs.showGas]])if(!enabled)currentCalc[key]=Number(historic[key]||0);
    const events=formMeterEvents();
    const unchanged=ids=>ids.every(id=>Number(historic[id]??0)===getV(id)&&(!id.endsWith('Prev')||KomunalkaData.equal(historic._meterEvents?.[id],events[id])));
    for(const [key,ids] of [['waterCost',['wPrev','wCur']],['hotWaterCost',['hwPrev','hwCur']],['gasCost',['gPrev','gCur']]])if(unchanged(ids)&&historic[key]!=null)currentCalc[key]=Number(historic[key]);
    const season=historic.isWinter??([10,11,12,1,2,3,4].includes(Number(historic.month.slice(5))));
    const electroFields=nightElectricityEnabled()?['dPrev','dCur','nPrev','nCur']:['dPrev','dCur'];
    if(unchanged(electroFields)&&season===Boolean($('isWinterInput')?.checked)&&historic.electroCost!=null)currentCalc.electroCost=Number(historic.electroCost);
    if(KomunalkaData.equal(Object.fromEntries(Object.entries(customValues).map(([id,item])=>[id,Number(item.val)])),Object.fromEntries(Object.entries(historic.customData||{}).map(([id,item])=>[id,Number(item.val)])))&&historic.customCost!=null)currentCalc.customCost=Number(historic.customCost);
  }
  currentCalc.total=currentCalc.waterCost+currentCalc.hotWaterCost+currentCalc.electroCost+currentCalc.gasCost+currentCalc.customCost;
  if(historic&&['waterCost','hotWaterCost','electroCost','gasCost','customCost'].every(key=>currentCalc[key]===Number(historic[key]??0)))currentCalc.total=historic.total;
  currentCalc.total=Math.round(currentCalc.total*100)/100;
  if(!validateReadingsUI()){for(const id of ['waterCostDisplay','hotWaterCostDisplay','electroCostDisplay','gasCostDisplay','customCostDisplay'])if($(id))$(id).textContent='—';$('monthComparison')?.classList.add('hidden');renderEntryReview(false);renderEntryProgress();return;}
  if($('heroTotal')) $('heroTotal').innerHTML=`${fmt.format(currentCalc.total)} <span class="text-2xl font-bold text-slate-500">₴</span>`;
  if($('waterCostDisplay'))    $('waterCostDisplay').innerText   =fmt.format(currentCalc.waterCost)+' ₴';
  if($('hotWaterCostDisplay')) $('hotWaterCostDisplay').innerText=fmt.format(currentCalc.hotWaterCost)+' ₴';
  if($('electroCostDisplay'))  $('electroCostDisplay').innerText =fmt.format(currentCalc.electroCost)+' ₴';
  if($('gasCostDisplay'))      $('gasCostDisplay').innerText     =fmt.format(currentCalc.gasCost)+' ₴';
  if($('customCostDisplay'))   $('customCostDisplay').innerText  =fmt.format(currentCalc.customCost)+' ₴';
  updateMonthComparison(); updateSmartForecast(); updatePartialIndicator();renderEntryReview();renderEntryProgress();
}

function validateReadingsUI() {
  const pairs=[['wPrev','wCur',prefs.showWater],['hwPrev','hwCur',prefs.showHotWater],['dPrev','dCur',prefs.showElectro],['nPrev','nCur',prefs.showElectro&&entryElectricityMode().twoZone],['gPrev','gCur',prefs.showGas]];
  let hasInvalid=false;
  pairs.forEach(([prevId,curId,enabled])=>{
    const prevEl=$(prevId),curEl=$(curId);
    if(!prevEl||!curEl)return;if(!enabled){prevEl.classList.remove('input-invalid');curEl.classList.remove('input-invalid');prevEl.setAttribute('aria-invalid','false');curEl.setAttribute('aria-invalid','false');return;}
    const replacement=formMeterEvents()[prevId];
    const prevInvalid=prevEl.validity.badInput||(prevEl.value!==''&&(!Number.isFinite(Number(prevEl.value))||Number(prevEl.value)<0))||(curEl.value!==''&&prevEl.value==='')||(replacement&&(prevEl.value===''||Number(prevEl.value)!==Number(replacement.newInitial)));
    const curInvalid=curEl.validity.badInput||(curEl.value!==''&&(!Number.isFinite(Number(curEl.value))||Number(curEl.value)<0||(prevEl.value!==''&&Number(curEl.value)<Number(prevEl.value))))||(replacement&&(curEl.value===''||(!prevInvalid&&KomunalkaMeters.usage(getV(prevId),getV(curId),replacement)===null)));
    const invalid=prevInvalid||curInvalid;
    prevEl.classList.toggle('input-invalid',Boolean(prevInvalid));curEl.classList.toggle('input-invalid',Boolean(curInvalid));prevEl.setAttribute('aria-invalid',String(Boolean(prevInvalid)));curEl.setAttribute('aria-invalid',String(Boolean(curInvalid)));
    if(invalid) hasInvalid=true;
  });
  for(const input of document.querySelectorAll('.custom-srv-input')){
    const invalid=input.validity.badInput||(input.value!==''&&!KomunalkaModel.nonnegative(input.value));
    input.classList.toggle('input-invalid',invalid);input.setAttribute('aria-invalid',String(invalid));
    if(invalid)hasInvalid=true;
  }
  for(const id of ['submitFormBtn','entryWorkspaceSave']){
    const button=$(id);
    if(button){button.disabled=hasInvalid||!canEditData();button.classList.toggle('opacity-60',hasInvalid);}
  }
  if(hasInvalid&&$('heroTotal')) $('heroTotal').innerHTML=`<span class="text-lg text-red-600">Перевірте показники</span>`;
  return !hasInvalid;
}

function updatePartialIndicator(){const w=$('partialWater'),e=$('partialElectro'),g=$('partialGas');if(w)w.className=`partial-dot ${(getV('wCur')>0||getV('hwCur')>0)?'filled':'empty'}`;if(e)e.className=`partial-dot ${getV('dCur')>0?'filled':'empty'}`;if(g)g.className=`partial-dot ${getV('gCur')>0?'filled':'empty'}`;}

function updateSmartBadges(){
  const update=(prevId,curId,badgeId,unit,color,activeBg)=>{const badge=$(badgeId);if(!badge)return;const d=formUsage(prevId,curId);badge.innerText=d>0?`+${d} ${unit}`:`0 ${unit}`;badge.className=d>0?`absolute left-1/2 top-[60%] -translate-x-1/2 -translate-y-1/2 z-10 ${activeBg} ${color} shadow-md px-2.5 py-1.5 rounded-xl text-[11px] font-bold`:'absolute left-1/2 top-[60%] -translate-x-1/2 -translate-y-1/2 z-10 bg-white dark:bg-apple-dark shadow-md border border-slate-100 dark:border-white/10 px-2.5 py-1.5 rounded-xl text-[11px] font-bold text-slate-400';};
  if(prefs.showWater)    update('wPrev','wCur','wDiffBadge','м³','text-blue-600','bg-blue-100 dark:bg-blue-500/20');
  if(prefs.showHotWater) update('hwPrev','hwCur','hwDiffBadge','м³','text-red-600','bg-red-100 dark:bg-red-500/20');
  if(prefs.showElectro)  {update('dPrev','dCur','dDiffBadge','кВт·год','text-yellow-600','bg-yellow-100 dark:bg-yellow-500/20');if(entryElectricityMode().twoZone)update('nPrev','nCur','nDiffBadge','кВт·год','text-indigo-500','bg-indigo-100 dark:bg-indigo-500/20');}
  if(prefs.showGas)      update('gPrev','gCur','gDiffBadge','м³','text-orange-500','bg-orange-100 dark:bg-orange-500/20');
}

function updateMonthComparison(){const comp=$('monthComparison');if(!comp)return;if(records.length===0||currentCalc.total===0){comp.classList.add('hidden');return;}const selectedMonth=$('monthInput')?.value;if(!selectedMonth){comp.classList.add('hidden');return;}const[sy,sm]=selectedMonth.split('-').map(Number);const prevDate=new Date(sy,sm-2),prevMonth=`${prevDate.getFullYear()}-${String(prevDate.getMonth()+1).padStart(2,'0')}`;const prevRec=records.find(r=>r.month===prevMonth);if(!prevRec||prevRec.total===0){comp.classList.add('hidden');return;}const diff=((currentCalc.total-prevRec.total)/prevRec.total)*100;comp.classList.remove('hidden');if($('comparisonIcon'))$('comparisonIcon').className=diff<0?'fa-solid fa-arrow-trend-down':'fa-solid fa-arrow-trend-up';if($('comparisonText'))$('comparisonText').textContent=`${diff>0?'+':''}${Math.round(diff)}% vs ${new Date(prevMonth+'-01').toLocaleString('uk-UA',{month:'short'})}`;comp.style.color=diff<0?'#34c759':diff>5?'#ff3b30':'#8e8e93';}

function updateSmartForecast(){const el=$('smartForecast');if(!el) return;if(!records||records.length===0){el.innerText='—';return;}const selectedMonth=$('monthInput')?.value;if(!selectedMonth){el.innerText='—';return;}const[,sm]=selectedMonth.split('-').map(Number);const sameMonth=records.filter(r=>r.month<selectedMonth).filter(r=>{const[,rm]=r.month.split('-').map(Number);return rm===sm;});if(sameMonth.length>0){el.innerText=`~ ${fmt.format(sameMonth.reduce((s,r)=>s+r.total,0)/sameMonth.length)} ₴`;return;}const sorted=records.filter(r=>r.month<selectedMonth).sort((a,b)=>new Date(b.month)-new Date(a.month));if(!sorted.length){el.innerText='—';return;}el.innerText=`~ ${fmt.format(sorted.slice(0,3).reduce((s,r)=>s+r.total,0)/Math.min(3,sorted.length))} ₴`;}

function getSaveAnomalyWarning(total, month) {
  const previous = records.filter(r => r.month !== month && r.total > 0);
  if (previous.length < 3 || total <= 0) return '';
  const recent = [...previous].sort((a,b)=>new Date(b.month)-new Date(a.month)).slice(0,6);
  const avg = recent.reduce((s,r)=>s+r.total,0) / recent.length;
  if (avg > 0 && total > avg * 1.7) return `Сума ${fmt.format(total)} ₴ значно вища за середні ${fmt.format(avg)} ₴. Все одно зберегти?`;
  if (avg > 0 && total < avg * 0.35) return `Сума ${fmt.format(total)} ₴ значно нижча за середні ${fmt.format(avg)} ₴. Все одно зберегти?`;
  return '';
}

function getPaymentInputData(total = currentCalc.total) {
  const status = $('paymentStatusInput')?.value || 'charged';
  const paidAmount = status === 'paid' ? total : status === 'partial' ? clampMoney($('paidAmountInput')?.value, total) : 0;
  const active=status==='paid'||status==='partial';
  return { paymentStatus: active?status:'charged', paidAmount, paid: status === 'paid', paymentDate:active&&/^\d{4}-\d{2}-\d{2}$/.test($('paymentDateInput')?.value||'')?$('paymentDateInput').value:'', paymentReference:active?String($('paymentReferenceInput')?.value||'').trim().slice(0,120):'' };
}

function setPaymentInputsFromRecord(rec = null) {
  const status = rec ? getPaymentStatus(rec) : 'charged';
  if ($('paymentStatusInput')) $('paymentStatusInput').value = status;
  if ($('paidAmountInput')) {
    $('paidAmountInput').value = status === 'partial' ? getPaidAmount(rec).toFixed(2) : '';
    $('paidAmountInput').style.display = status === 'partial' ? 'block' : 'none';
  }
  if($('paymentDateInput'))$('paymentDateInput').value=/^\d{4}-\d{2}-\d{2}$/.test(rec?.paymentDate||'')?rec.paymentDate:'';
  if($('paymentReferenceInput'))$('paymentReferenceInput').value=rec?.paymentReference||'';
  $('paymentDetails')?.classList.toggle('hidden',status==='charged');
}

readingInputIds.forEach(id=>{
  $(id)?.addEventListener('input',()=>{
    if(id.endsWith('Prev'))$(id)?.closest('.meter-card')?.querySelector('[data-reading-source]')?.setAttribute('hidden','');
    debouncedCalculate();
  });
});
$('paymentStatusInput')?.addEventListener('change',()=>{const active=$('paymentStatusInput').value!=='charged';if($('paidAmountInput')){$('paidAmountInput').style.display=$('paymentStatusInput').value==='partial'?'block':'none';if($('paymentStatusInput').value!=='partial')$('paidAmountInput').value='';}$('paymentDetails')?.classList.toggle('hidden',!active);if(active&&$('paymentDateInput')&&!$('paymentDateInput').value)$('paymentDateInput').value=kyivDateKey();if(!active){if($('paymentDateInput'))$('paymentDateInput').value='';if($('paymentReferenceInput'))$('paymentReferenceInput').value='';}renderEntryReview();});
$('paidAmountInput')?.addEventListener('input',()=>renderEntryReview());
$('paymentDateInput')?.addEventListener('input',()=>renderEntryReview());
$('paymentReferenceInput')?.addEventListener('input',()=>renderEntryReview());
$('isWinterInput')?.addEventListener('change',calculatePreview);
$('monthInput')?.addEventListener('change',()=>{if(!saveDraft())return;fillPreviousReadings();calculatePreview();updateSmartBadges();});
if($('monthInput')) $('monthInput').value=getMonthKey();

// =================== DRAFT ===================
const DRAFT_KEY='komunalka_draft';
function saveDraft(){
  if(!activeStore||isGuest||!draftContext||!draftDirty)return true;
  try{
    const draft={month:draftContext.month,isWinter:$('isWinterInput')?.checked,paymentStatus:$('paymentStatusInput')?.value,paidAmount:$('paidAmountInput')?.value,paymentDate:$('paymentDateInput')?.value||'',paymentReference:$('paymentReferenceInput')?.value||'',note:$('recordNote')?.value||'',meterEvents:formMeterEvents()};
    readingInputIds.forEach(id=>{if($(id))draft[id]=$(id).value;});
    activeCustomServices().forEach(srv=>{if($(`custom_${srv.id}`))draft[`custom_${srv.id}`]=$(`custom_${srv.id}`).value;});
    activeStore.saveDraft(draftContext.address,draftContext.month,draft);draftDirty=false;
    if($('draftStatus'))$('draftStatus').textContent='Чернетку збережено на пристрої';return true;
  }catch(e){if($('draftStatus'))$('draftStatus').textContent='Не вдалося зберегти чернетку. Не закривайте сторінку.';return false;}
}
function loadDraft(){
  draftContext={address:currentAddressId,month:$('monthInput')?.value};draftDirty=false;
  if(!activeStore||!draftContext.month||isGuest)return;
  try{
    let draft=activeStore.draft(currentAddressId,draftContext.month);
    const marker=`${activeStore.key}:legacy-draft-checked`;
    if(!localStorage.getItem(marker)&&initialDeviceLogin===activeStore.owner){
      const raw=localStorage.getItem(DRAFT_KEY);const legacy=raw?JSON.parse(raw):null;
      const previous=localStorage.getItem(LOCAL_BACKUP_KEY);const backup=previous?JSON.parse(previous):null;
      if(legacy?.month&&String(backup?.currentAddressId)===String(currentAddressId)){
        if(!activeStore.draft(currentAddressId,legacy.month))activeStore.saveDraft(currentAddressId,legacy.month,legacy);
        if(legacy.month===draftContext.month&&!draft)draft=legacy;
      }
      localStorage.setItem(marker,'1');
    }
    if(!draft){if($('draftStatus'))$('draftStatus').textContent='Попередні показники підтягуються з історії';return;}
    readingInputIds.forEach(id=>{if($(id)&&draft[id]!==undefined)$(id).value=draft[id];});
    activeCustomServices().forEach(srv=>{const id=`custom_${srv.id}`;if($(id)&&draft[id]!==undefined)$(id).value=draft[id];});
    if($('recordNote')&&!draft.nightOnly)$('recordNote').value=draft.note??'';
    if($('isWinterInput')&&draft.isWinter!==undefined)$('isWinterInput').checked=draft.isWinter;
    if($('meterEventsInput')&&draft.meterEvents)$('meterEventsInput').value=JSON.stringify(draft.meterEvents);
    if($('meterEventsInput')&&draft.nightOnly){
      const events=formMeterEvents();
      if(draft.nightMeterEvent)events.nPrev=draft.nightMeterEvent;else delete events.nPrev;
      $('meterEventsInput').value=JSON.stringify(events);
    }
    if(draft.paymentStatus&&$('paymentStatusInput'))$('paymentStatusInput').value=draft.paymentStatus;
    if(draft.paidAmount!==undefined&&$('paidAmountInput'))$('paidAmountInput').value=draft.paidAmount;
    if(draft.paymentDate!==undefined&&$('paymentDateInput'))$('paymentDateInput').value=draft.paymentDate;
    if(draft.paymentReference!==undefined&&$('paymentReferenceInput'))$('paymentReferenceInput').value=draft.paymentReference;
    if($('paidAmountInput'))$('paidAmountInput').style.display=$('paymentStatusInput')?.value==='partial'?'block':'none';
    $('paymentDetails')?.classList.toggle('hidden',$('paymentStatusInput')?.value==='charged');
    if($('draftStatus'))$('draftStatus').textContent='Відновлено вашу чернетку';
  }catch(e){if($('draftStatus'))$('draftStatus').textContent='Чернетка потребує перевірки. Оригінал збережено.';}
}
function clearDraft(remaining=null){
  if(activeStore&&draftContext){
    const {address,month}=draftContext;
    if(remaining)activeStore.saveDraft(address,month,{month,...remaining});else activeStore.clearDraft(address,month);
  }
  draftDirty=false;
}
function previousRecordFor(month){
  const [year,monthNumber]=month.split('-').map(Number);
  const date=new Date(year,monthNumber-2,1);
  const previousMonth=`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}`;
  return records.find(record=>record.month===previousMonth);
}
function inactiveNightDraft(month,record){
  if(nightElectricityEnabled())return null;
  const nightMeterEvent=formMeterEvents().nPrev||null;
  const savedEvent=record?._meterEvents?.nPrev||null;
  const nPrev=$('nPrev').value,nCur=$('nCur').value;
  const sameEvent=KomunalkaData.equal(nightMeterEvent,savedEvent);
  if(!nPrev&&!nCur&&sameEvent)return null;
  const previousRecord=previousRecordFor(month);
  const savedPrevious=savedEvent?.newInitial??(hasRecordedNightZone(record)?record.nPrev:hasRecordedNightZone(previousRecord)?previousRecord.nCur:null);
  const savedCurrent=hasRecordedNightZone(record)?record.nCur:null;
  if(nPrev===String(savedPrevious??'')&&nCur===String(savedCurrent??'')&&sameEvent)return null;
  return {nightOnly:true,nPrev,nCur,nightMeterEvent};
}
function debouncedDraft(){draftDirty=true;saveDraft();}
document.addEventListener('input',e=>{if(e.target.closest('#utilityForm'))debouncedDraft();});
document.addEventListener('change',e=>{if(e.target.closest('#utilityForm')||e.target.id==='isWinterInput')debouncedDraft();});
window.addEventListener('pagehide',()=>{saveDraft();if(activeStore){syncCurrentAddress();saveToLocal();}});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')saveDraft();});

// =================== FORM SUBMIT ===================
$('utilityForm')?.addEventListener('submit',(e)=>{
  e.preventDefault();
  if(!requireEdit('У режимі перегляду не можна зберігати записи'))return;
  calculatePreview();
  if(!validateReadingsUI()){showToast('Перевірте показники та суми послуг','⚠️');return;}
  const entered=id=>$(id)?.value.trim()!=='';
  const month=$('monthInput').value,cData=customFormData(records.find(r=>r.month===month));
  const hasWater   =prefs.showWater   &&entered('wCur');
  const hasHotWater=prefs.showHotWater&&entered('hwCur');
  const hasElectro =prefs.showElectro &&(entered('dCur')||(entryElectricityMode().twoZone&&entered('nCur')));
  const hasGas     =prefs.showGas     &&entered('gCur');
  const hasCustom=activeCustomServices().some(service=>Object.hasOwn(cData,service.id)&&KomunalkaModel.nonnegative(cData[service.id]?.val));
  if(!records.some(r=>r.month===$('monthInput').value)&&!hasWater&&!hasHotWater&&!hasElectro&&!hasGas&&!hasCustom){showToast('Заповніть хоча б одну послугу','⚠️');return;}
  const warning=getSaveAnomalyWarning(currentCalc.total,month);
  if(warning&&!confirm(warning)){showToast('Перевірте дані','⚠️');return;}
  const existingIdx=records.findIndex(r=>r.month===month);
  const existing=records[existingIdx],nightEnabled=nightElectricityEnabled();
  const nightEntered=nightEnabled&&entered('nCur');
  const remainingDraft=inactiveNightDraft(month,existing);
  const previousMode=existing?.calculationMode;
  const calculationMode={
    ...previousMode,
    twoZone:previousMode?.twoZone===true||nightEntered||(!previousMode&&(existing?hasRecordedNightZone(existing):nightEnabled)),
    winter:entryElectricityMode().winter
  };
  const paymentData=getPaymentInputData(currentCalc.total);
  const newData={id:Date.now(),month,_enteredCurrent:Object.fromEntries(['wCur','hwCur','dCur','nCur','gCur'].map(key=>[key,key==='nCur'?nightEntered:entered(key)])),calculationMode,_meterEvents:formMeterEvents(),isWinter:Boolean($('isWinterInput')?.checked),wPrev:hasWater?getV('wPrev'):0,wCur:hasWater?getV('wCur'):0,hwPrev:hasHotWater?getV('hwPrev'):0,hwCur:hasHotWater?getV('hwCur'):0,dPrev:hasElectro?getV('dPrev'):0,dCur:hasElectro?getV('dCur'):0,nPrev:nightEnabled?getV('nPrev'):0,nCur:nightEnabled?getV('nCur'):0,gPrev:hasGas?getV('gPrev'):0,gCur:hasGas?getV('gCur'):0,customData:cData,note:$('recordNote')?.value?.trim()||'',waterCost:hasWater?currentCalc.waterCost:0,hotWaterCost:hasHotWater?currentCalc.hotWaterCost:0,electroCost:hasElectro?currentCalc.electroCost:0,gasCost:hasGas?currentCalc.gasCost:0,customCost:currentCalc.customCost,total:currentCalc.total,...paymentData,tariffSnapshot:createTariffSnapshot(),_filled:{water:hasWater,hotWater:hasHotWater,electro:hasElectro,gas:hasGas,custom:hasCustom},_enteredPrevious:{wPrev:hasWater&&entered('wPrev'),hwPrev:hasHotWater&&entered('hwPrev'),dPrev:hasElectro&&entered('dPrev'),nPrev:nightEnabled&&entered('nPrev'),gPrev:hasGas&&entered('gPrev')}};
  if(!nightEnabled)delete newData._meterEvents.nPrev;
  setRecordPayment(newData,paymentData.paymentStatus,paymentData.paidAmount,paymentData);
  if(existing){
    const merged={...existing,...newData,id:existing.id,_filled:{...existing._filled,...newData._filled},_enteredPrevious:{...existing._enteredPrevious,...newData._enteredPrevious},_enteredCurrent:{...existing._enteredCurrent,...newData._enteredCurrent}};
    if(!hasWater   &&(existing._filled?.water||existing.waterCost>0))   {merged.wPrev=existing.wPrev;merged.wCur=existing.wCur;merged.waterCost=existing.waterCost;merged._filled.water=true;}
    if(!hasHotWater&&(existing._filled?.hotWater||existing.hotWaterCost>0)){merged.hwPrev=existing.hwPrev;merged.hwCur=existing.hwCur;merged.hotWaterCost=existing.hotWaterCost;merged._filled.hotWater=true;}
    if(!hasElectro &&(existing._filled?.electro||existing.electroCost>0)) {merged.dPrev=existing.dPrev;merged.dCur=existing.dCur;merged.nPrev=existing.nPrev;merged.nCur=existing.nCur;merged.electroCost=existing.electroCost;merged._filled.electro=true;}
    if(!hasGas     &&(existing._filled?.gas||existing.gasCost>0))     {merged.gPrev=existing.gPrev;merged.gCur=existing.gCur;merged.gasCost=existing.gasCost;merged._filled.gas=true;}
    for(const [service,current] of [['water','wCur'],['hotWater','hwCur'],['electro','dCur'],['electro','nCur'],['gas','gCur']])if(!{water:hasWater,hotWater:hasHotWater,electro:hasElectro,gas:hasGas}[service])merged._enteredCurrent[current]=existing._enteredCurrent?.[current]??KomunalkaModel.entered(existing,current,service);
    for(const [service,key] of [['water','wPrev'],['hotWater','hwPrev'],['electro','dPrev'],['electro','nPrev'],['gas','gPrev']])if(!{water:hasWater,hotWater:hasHotWater,electro:hasElectro,gas:hasGas}[service])merged._enteredPrevious[key]=existing._enteredPrevious?.[key]??(existing[key]!==undefined&&existing[key]!==null);
    if(!nightEnabled){
      for(const key of ['nPrev','nCur'])if(Object.hasOwn(existing,key))merged[key]=existing[key];else delete merged[key];
      for(const [key,field] of [['_enteredPrevious','nPrev'],['_enteredCurrent','nCur'],['_meterEvents','nPrev']]){
        if(Object.hasOwn(existing[key]||{},field))merged[key][field]=existing[key][field];else delete merged[key][field];
      }
    }
    if(!hasCustom  &&(existing._filled?.custom||existing.customCost>0))  {merged.customData={...existing.customData,...cData};merged.customCost=existing.customCost;merged._filled.custom=true;}
    else if(hasCustom){merged.customData={...(existing.customData||{}),...cData};merged.customCost=currentCalc.customCost;}
    merged.total=(merged.waterCost||0)+(merged.hotWaterCost||0)+(merged.electroCost||0)+(merged.gasCost||0)+(merged.customCost||0);
    if(['waterCost','hotWaterCost','electroCost','gasCost','customCost'].every(key=>Number(merged[key]??0)===Number(existing[key]??0)))merged.total=existing.total;
    else merged.total=Math.round(merged.total*100)/100;
    setRecordPayment(merged, paymentData.paymentStatus, paymentData.paidAmount, paymentData);
    merged.note=newData.note;
    records[existingIdx]=merged;
  } else records.push(newData);
  const previousCompletions=prefs.reminderCompletions;
  for(const service of KomunalkaProviders.services(currentAddressSnapshot()).filter(item=>item.meter)){
    const reminderId=service.id==='hotWater'?'water':service.id;
    if(previousCompletions?.[reminderId]!==month)continue;
    const values=KomunalkaProviders.meterValues(currentAddressSnapshot(),service.id,month);
    if(KomunalkaProviders.deliveryState(activeSettings,currentAddressId,service.id,month,values)==='changed'){
      prefs.reminderCompletions={...prefs.reminderCompletions};
      delete prefs.reminderCompletions[reminderId];
    }
  }
  syncCurrentAddress();
  if(!saveToLocal()){
    if(existing)records[existingIdx]=existing;else records.pop();
    prefs.reminderCompletions=previousCompletions;
    syncCurrentAddress();
    return;
  }
  addChangeLog(existing?'record_updated':'record_created',{month,total:(existing?records[existingIdx]:newData).total});
  showToast(existing?'Запис оновлено на пристрої':'Запис додано на пристрої');
  clearDraft(remainingDraft);
  $('submitFormBtn')?.classList.add('save-btn-success');
  setTimeout(()=>$('submitFormBtn')?.classList.remove('save-btn-success'),600);
  // Saving a calculation does not mean the readings were sent to the provider.
  syncToCloud();
  const[y,m]=$('monthInput').value.split('-').map(Number),nD=new Date(y,m);
  $('monthInput').value=`${nD.getFullYear()}-${String(nD.getMonth()+1).padStart(2,'0')}`;
  setPaymentInputsFromRecord(null);
  fillPreviousReadings();calculatePreview();updateSmartBadges();checkNewAchievements();
  lastSavedProviderPeriod={owner:sessionLogin,address:currentAddressId,month};
  switchTab('tabDashboard');
  const address=currentAddressSnapshot();
  const savedAddress=currentAddressId,owner=sessionLogin;
  const emailServices=providerMailServices(currentAddressSnapshot(),month);
  if(emailServices.length)showActionToast('Показники збережено',emailServices.length===1?'Підготувати лист':'Вибрати лист',()=>{
    if(savedAddress!==currentAddressId||owner!==sessionLogin)return;
    if(emailServices.length===1)openProviderEmail(emailServices[0].id,month);
    else{
      switchTab('tabSettings');
      $('providerMonth').value=month;
      openSettingsPanel('providers');
    }
  },'✉️');
});

$('btnClearFields')?.addEventListener('click',()=>{if(!requireEdit('У режимі перегляду очищення недоступне'))return;if($('meterEventsInput'))$('meterEventsInput').value='{}';readingInputIds.forEach(id=>{const el=$(id);if(el){el.value='';el.classList.remove('input-invalid');}});document.querySelectorAll('.custom-srv-input').forEach(el=>el.value='');if($('recordNote'))$('recordNote').value='';setPaymentInputsFromRecord(null);calculatePreview();updateSmartBadges();clearDraft();showToast('Очищено','🧼');});

// =================== FILL PREVIOUS READINGS ===================
function fillPreviousReadings() {
  try {
    applyEntryElectricityMode();
    document.querySelectorAll('[data-reading-source]').forEach(item=>item.hidden=true);
    if($('meterEventsInput'))$('meterEventsInput').value='{}';
    readingInputIds.forEach(id=>{if($(id))$(id).value='';});
    document.querySelectorAll('.custom-srv-input').forEach(el=>el.value='');
    if($('recordNote'))$('recordNote').value='';
    setPaymentInputsFromRecord(null);
    const selectedMonth=$('monthInput')?.value;
    if(!selectedMonth||records.length===0){autoSetWinter(selectedMonth);loadDraft();return;}
    const prevRecord=previousRecordFor(selectedMonth);
    if(prevRecord){
      if(prefs.showWater   &&KomunalkaModel.entered(prevRecord,'wCur','water')&&$('wPrev')) $('wPrev').value=prevRecord.wCur;
      if(prefs.showHotWater&&KomunalkaModel.entered(prevRecord,'hwCur','hotWater')&&$('hwPrev'))$('hwPrev').value=prevRecord.hwCur;
      if(prefs.showElectro){if(KomunalkaModel.entered(prevRecord,'dCur','electro')&&$('dPrev'))$('dPrev').value=prevRecord.dCur;if(nightElectricityEnabled()&&hasRecordedNightZone(prevRecord)&&KomunalkaModel.entered(prevRecord,'nCur','electro')&&$('nPrev'))$('nPrev').value=prevRecord.nCur;}
      if(prefs.showGas&&KomunalkaModel.entered(prevRecord,'gCur','gas')&&$('gPrev'))$('gPrev').value=prevRecord.gCur;
    }
    const currentRecord=records.find(r=>r.month===selectedMonth);
    if(currentRecord){
      if($('meterEventsInput'))$('meterEventsInput').value=JSON.stringify(currentRecord._meterEvents||{});
      if(prefs.showWater&&currentRecord._filled?.water!==false)   {if(currentRecord.wPrev!=null&&$('wPrev'))$('wPrev').value=currentRecord.wPrev;if(currentRecord.wCur!=null&&$('wCur'))$('wCur').value=currentRecord.wCur;}
      if(prefs.showHotWater&&currentRecord._filled?.hotWater!==false){if(currentRecord.hwPrev!=null&&$('hwPrev'))$('hwPrev').value=currentRecord.hwPrev;if(currentRecord.hwCur!=null&&$('hwCur'))$('hwCur').value=currentRecord.hwCur;}
      if(prefs.showElectro&&currentRecord._filled?.electro!==false) {if(currentRecord.dPrev!=null&&$('dPrev'))$('dPrev').value=currentRecord.dPrev;if(currentRecord.dCur!=null&&$('dCur'))$('dCur').value=currentRecord.dCur;if(nightElectricityEnabled()&&hasRecordedNightZone(currentRecord)){if(currentRecord.nPrev!=null&&currentRecord._enteredPrevious?.nPrev!==false&&$('nPrev'))$('nPrev').value=currentRecord.nPrev;if(KomunalkaModel.entered(currentRecord,'nCur','electro')&&$('nCur'))$('nCur').value=currentRecord.nCur;}}
      if(prefs.showGas&&currentRecord._filled?.gas!==false)     {if(currentRecord.gPrev!=null&&$('gPrev'))$('gPrev').value=currentRecord.gPrev;if(currentRecord.gCur!=null&&$('gCur'))$('gCur').value=currentRecord.gCur;}
      for(const [previous,current] of [['wPrev','wCur'],['hwPrev','hwCur'],['dPrev','dCur'],['nPrev','nCur'],['gPrev','gCur']])if(currentRecord._enteredCurrent?.[current]===false){if($(current))$(current).value='';if(currentRecord._enteredPrevious?.[previous]===false&&$(previous))$(previous).value='';}
      for(const [key,event] of Object.entries(currentRecord._meterEvents||{}))if($(key)&&(key!=='nPrev'||nightElectricityEnabled()))$(key).value=event.newInitial;
      if(currentRecord.customData)Object.keys(currentRecord.customData).forEach(srvId=>{const el=$(`custom_${srvId}`);if(el)el.value=currentRecord.customData[srvId].val;});
      if($('recordNote'))$('recordNote').value=currentRecord.note||'';
      setPaymentInputsFromRecord(currentRecord);
    } else {
      activeCustomServices().forEach(srv=>{const el=$(`custom_${srv.id}`);if(el&&srv.defaultSum)el.value=srv.defaultSum;});
    }
    autoSetWinter(selectedMonth);
    loadDraft();
    if(!currentRecord&&prevRecord){
      for(const [id,key] of [['water','wCur'],['hotWater','hwCur'],['electro','dCur'],['gas','gCur']]){
        const note=document.querySelector(`[data-reading-source="${id}"]`);
        const previous=$(key.replace('Cur','Prev'));
        if(note&&previous?.value!==''&&KomunalkaModel.entered(prevRecord,key,id)&&Number(previous.value)===Number(prevRecord[key])){
          note.textContent='Попередній показник · '+providerPeriodLabel(prevRecord.month);
          note.hidden=false;
        }
      }
    }
  } catch(e){console.error('fillPreviousReadings:',e);}
}
function autoSetWinter(month){if(!month||!$('isWinterInput'))return;const rec=records.find(r=>r.month===month),mo=new Date(month+'-01').getMonth()+1;$('isWinterInput').checked=typeof rec?.isWinter==='boolean'?rec.isWinter:(mo>=10||mo<=4);}

// =================== SETTINGS ===================
function updateServiceChartOptions(){const select=$('serviceChartSelect');if(!select)return;const cur=select.value;select.innerHTML='';if(prefs.showWater)select.innerHTML+='<option value="water">💧 Вода</option>';if(prefs.showHotWater)select.innerHTML+='<option value="hotWater">🌡️ Гар. Вода</option>';if(prefs.showElectro)select.innerHTML+='<option value="electro">⚡ Світло</option>';if(prefs.showGas)select.innerHTML+='<option value="gas">🔥 Газ</option>';if(select.querySelector(`option[value="${cur}"]`))select.value=cur;}

function fillTariffInputs(nextTariffs) {
  if($('tWater'))         $('tWater').value        =nextTariffs.water;
  if($('tHotWater'))      $('tHotWater').value      =nextTariffs.hotWater;
  if($('tElectroBase'))   $('tElectroBase').value   =nextTariffs.electroBase;
  if($('tElectroWinter')) $('tElectroWinter').value =nextTariffs.electroWinter;
  if($('tGas'))           $('tGas').value           =nextTariffs.gas;
}

function setSelectedTariffPreset(presetId = '') {
  const value = String(presetId || '');
  prefs.selectedTariffPreset = value;
  const select = $('tariffPresetSelect');
  if (!select) return;
  select.value = Array.from(select.options).some(option => option.value === value) ? value : '';
}

function applyTariffPreset(presetId) {
  const preset = TARIFF_PRESETS.find(item => item.id === presetId);
  if (!preset) return;
  fillTariffInputs({ ...defaultTariffs, ...preset.tariffs });
  addChangeLog('tariff_preset_loaded', { preset: preset.name });
  renderChangeLog();
  showToast('Шаблон тарифів застосовано', '🏙️');
}

function applyPreferences() {
  if($('prefWater'))         $('prefWater').checked         =prefs.showWater;
  if($('prefHotWater'))      $('prefHotWater').checked      =prefs.showHotWater;
  if($('prefElectro'))       $('prefElectro').checked       =prefs.showElectro;
  if($('prefGas'))           $('prefGas').checked           =prefs.showGas;
  if($('prefElectroTwoZone'))$('prefElectroTwoZone').checked=prefs.electroTwoZone;
  if($('prefElectroWinter')) $('prefElectroWinter').checked =prefs.electroWinter;
  for (const [inputId, statusId] of [['prefElectroTwoZone','prefElectroTwoZoneStatus'],['prefElectroWinter','prefElectroWinterStatus']]) {
    const input=$(inputId),status=$(statusId),label=input?.closest('.electricity-mode-toggle');
    if (!input) continue;
    if (status) status.textContent=input.checked?'Увімкнено':'Вимкнено';
    label?.setAttribute('aria-label',`${label.querySelector('strong')?.textContent || ''}: ${input.checked?'увімкнено':'вимкнено'}`);
  }
  if($('prefReminders')){$('prefReminders').checked=prefs.remindersEnabled;$('remindersSettings')?.classList.toggle('hidden',!prefs.remindersEnabled);}
  if($('reminderTime'))$('reminderTime').value=KomunalkaReminders.notificationTime(activeSettings);
  if($('remWaterStart'))   $('remWaterStart').value  =prefs.remWaterStart  ||1;
  if($('remWaterEnd'))     $('remWaterEnd').value    =prefs.remWaterEnd    ||5;
  if($('remElectroStart')) $('remElectroStart').value=prefs.remElectroStart||28;
  if($('remElectroEnd'))   $('remElectroEnd').value  =prefs.remElectroEnd  ||3;
  if($('remGasStart'))     $('remGasStart').value    =prefs.remGasStart    ||1;
  if($('remGasEnd'))       $('remGasEnd').value      =prefs.remGasEnd      ||5;
  if($('familyRoleSelect'))$('familyRoleSelect').value=getFamilyRole();
  if($('blockWater'))     $('blockWater').style.display    =prefs.showWater   ?'block':'none';
  if($('blockHotWater'))  $('blockHotWater').style.display =prefs.showHotWater?'block':'none';
  if($('settingHotWaterWrap'))$('settingHotWaterWrap').style.display=prefs.showHotWater?'flex':'none';
  if($('blockElectro'))   $('blockElectro').style.display  =prefs.showElectro ?'block':'none';
  if($('blockGas'))       $('blockGas').style.display      =prefs.showGas     ?'block':'none';
  if($('blockCustomServices'))$('blockCustomServices').style.display=activeCustomServices().length>0?'block':'none';
  if($('settingElectroWinterWrap'))$('settingElectroWinterWrap').style.display=prefs.electroWinter?'flex':'none';
  applyEntryElectricityMode();
  updateServiceChartOptions();
  applyAccessMode();
}

function renderChangeLog() {
  const list = $('changeLogList');
  if (!list) return;
  const labels = { record_created:'Додано запис', record_updated:'Оновлено запис', record_deleted:'Видалено запис', record_restored:'Відновлено запис', record_paid_toggled:'Змінено оплату', visible_records_paid:'Оплачено видимі', json_imported:'Імпортовано JSON', import_rolled_back:'Скасовано імпорт', local_backup_restored:'Відновлено бекап', pre_import_backup_restored:'Відновлено до імпорту', tariffs_saved:'Збережено тарифи', tariff_template_saved:'Збережено шаблон тарифів', tariff_template_loaded:'Застосовано шаблон тарифів', tariff_preset_loaded:'Застосовано міський шаблон', community_tariff_saved:'Збережено постачальника', cloud_tariff_loaded:'Додано постачальника з хмари', tariffs_reset:'Повернено базові тарифи', service_archived:'Послугу перенесено в архів', service_restored:'Послугу відновлено', device_credentials_forgotten:'Пристрій забуто' };
  const log = getChangeLog().slice(0, 8);
  if (!log.length) { list.innerHTML = '<p class="text-slate-400">Поки немає змін</p>'; return; }
  list.innerHTML = log.map(item => { const d = new Date(item.ts).toLocaleString('uk-UA', { day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit' }); const month = item.details?.month ? ` · ${escapeHtml(item.details.month)}` : ''; return `<div class="flex justify-between gap-3 bg-slate-50 dark:bg-black/40 p-3 rounded-xl border border-slate-100 dark:border-white/5"><span class="font-bold text-slate-700 dark:text-slate-200">${escapeHtml(labels[item.type]||item.type)}${month}</span><span class="text-slate-400 shrink-0">${d}</span></div>`; }).join('');
}

function readTariffInputs(){
  const next={...tariffs};let invalid=false;
  for(const [key,id] of [['water','tWater'],['hotWater','tHotWater'],['electroBase','tElectroBase'],['electroWinter','tElectroWinter'],['gas','tGas']]){
    const input=$(id);if(!input)continue;
    const value=input.value.trim()===''?defaultTariffs[key]:Number(input.value);
    const bad=input.validity.badInput||!Number.isFinite(value)||value<0;
    input.classList.toggle('input-invalid',bad);input.setAttribute('aria-invalid',String(bad));
    if(bad)invalid=true;else next[key]=value;
  }
  if(invalid){showToast('Тарифи мають бути невід’ємними числами','⚠️');return null;}
  return next;
}
$('saveTariffTemplateBtn')?.addEventListener('click',()=>{
  const tpl=readTariffInputs();if(!tpl)return;
  accountStorage.setItem(CUSTOM_TARIFF_TEMPLATE_KEY,JSON.stringify(tpl));
  addChangeLog('tariff_template_saved');
  renderChangeLog();
  showToast('Шаблон тарифів збережено','💾');
});
$('loadTariffTemplateBtn')?.addEventListener('click',()=>{
  try{const tpl=JSON.parse(accountStorage.getItem(CUSTOM_TARIFF_TEMPLATE_KEY)||'null');if(!tpl)return showToast('Шаблон не знайдено','⚠️');fillTariffInputs({...defaultTariffs,...tpl});setSelectedTariffPreset('');addChangeLog('tariff_template_loaded');renderChangeLog();showToast('Шаблон застосовано','✅');}
  catch(e){showToast('Шаблон пошкоджено','❌');}
});
$('resetTariffsBtn')?.addEventListener('click',()=>{fillTariffInputs(defaultTariffs);setSelectedTariffPreset('');addChangeLog('tariffs_reset');renderChangeLog();showToast('Базові тарифи','✅');});
$('tariffPresetSelect')?.addEventListener('change',(e)=>{const presetId=e.target.value;if(!presetId)return;applyTariffPreset(presetId);setSelectedTariffPreset(presetId);});
['tWater','tHotWater','tElectroBase','tElectroWinter','tGas'].forEach(id=>$(id)?.addEventListener('input',()=>setSelectedTariffPreset('')));
$('familyRoleSelect')?.addEventListener('change',(e)=>{prefs.familyRole=e.target.value;updateFamilyRoleHint();});

['prefWater','prefHotWater','prefElectro','prefGas','prefElectroTwoZone','prefElectroWinter'].forEach(id=>{$(id)?.addEventListener('change',()=>{if(!saveDraft()){applyPreferences();return;}prefs.showWater=$('prefWater')?.checked??prefs.showWater;prefs.showHotWater=$('prefHotWater')?.checked??prefs.showHotWater;prefs.showElectro=$('prefElectro')?.checked??prefs.showElectro;prefs.showGas=$('prefGas')?.checked??prefs.showGas;prefs.electroTwoZone=$('prefElectroTwoZone')?.checked??prefs.electroTwoZone;prefs.electroWinter=$('prefElectroWinter')?.checked??prefs.electroWinter;applyPreferences();renderCalcCustomServices();calculatePreview();updateSmartBadges();});});
$('prefReminders')?.addEventListener('change',function(){
  prefs.remindersEnabled = this.checked;
  $('remindersSettings')?.classList.toggle('hidden',!this.checked);
  debouncedSync();checkReminders();initPush();
});
$('reminderTime')?.addEventListener('input',function(){
  if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(this.value))return;
  activeSettings={...activeSettings,reminderTime:this.value};renderReminderOverview();
});
$('reminderTime')?.addEventListener('change',function(){
  const value=KomunalkaReminders.notificationTime({reminderTime:this.value});this.value=value;activeSettings={...activeSettings,reminderTime:value};
  debouncedSync();renderReminderOverview();showToast(`Нагадування о ${value}`,'🕘');
});

$('saveSettingsBtn')?.addEventListener('click',()=>{
  const field=$('budgetInput');
  if(field&&(!field.validity.valid||Number(field.value)<0)){field.reportValidity();return;}
  const nextTariffs=readTariffInputs();if(!nextTariffs)return;if(customServices.some(service=>!service.archivedAt&&service.defaultSum!==''&&service.defaultSum!=null&&!KomunalkaModel.nonnegative(service.defaultSum))){showToast('Суми послуг мають бути невід’ємними числами','⚠️');return;}tariffs=nextTariffs;
  prefs={...prefs,showWater:$('prefWater')?.checked,showHotWater:$('prefHotWater')?.checked,showElectro:$('prefElectro')?.checked,showGas:$('prefGas')?.checked,electroTwoZone:$('prefElectroTwoZone')?.checked,electroWinter:$('prefElectroWinter')?.checked,remindersEnabled:$('prefReminders')?.checked,remWaterStart:parseInt($('remWaterStart')?.value)||1,remWaterEnd:parseInt($('remWaterEnd')?.value)||5,remElectroStart:parseInt($('remElectroStart')?.value)||28,remElectroEnd:parseInt($('remElectroEnd')?.value)||3,remGasStart:parseInt($('remGasStart')?.value)||1,remGasEnd:parseInt($('remGasEnd')?.value)||5,familyRole:$('familyRoleSelect')?.value||getFamilyRole()};
  customServices=customServices.filter(s=>KomunalkaServices.isArchived(s)||String(s.name||'').trim()!=="");
  const budgetVal = parseFloat($('budgetInput')?.value);
  if(canEditData()&&(budgetVal||0)!==addressPlan().base){
    activeSettings=KomunalkaBudget.write(activeSettings,currentAddressId,budgetVal||0);
    renderBudgetProgress(records.find(r=>r.month===getMonthKey()));
  }
  addChangeLog('tariffs_saved');
  syncToCloud();applyPreferences();renderCalcCustomServices();calculatePreview();updateSmartBadges();checkReminders();
  renderChangeLog();
  showToast("Збережено ✓");
});

$('saveDisplayNameBtn')?.addEventListener('click', saveDisplayName);
$('displayNameInput')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') saveDisplayName(); });

$('feedbackMessage')?.addEventListener('input',function(){if($('feedbackCounter'))$('feedbackCounter').textContent=`${this.value.length} / 1500`;});
$('feedbackForm')?.addEventListener('submit',async event=>{
  event.preventDefault();const status=$('feedbackStatus'),button=$('feedbackSubmit'),message=$('feedbackMessage')?.value.trim()||'',contact=$('feedbackContact')?.value.trim()||'';
  const report=(text,ok=false)=>{status.textContent=text;status.className=`text-xs rounded-xl p-3 ${ok?'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-200':'bg-red-50 text-red-600 dark:bg-red-500/10 dark:text-red-200'}`;};
  if(isGuest||!sessionLogin){report('Увійдіть у свій акаунт, щоб надіслати звернення.');return;}
  if(message.length<10){report('Опишіть звернення трохи детальніше — щонайменше 10 символів.');return;}
  button.disabled=true;button.classList.add('opacity-60');const feedbackOwner=sessionLogin;
  try{
    const response=await secureFetch('POST',{}, {action:'feedback_submit',type:$('feedbackType')?.value||'other',message,contact,appVersion:APP_VERSION}),result=await response.json();
    if(feedbackOwner!==sessionLogin)return;
    if(!response.ok||!result.success)throw new Error(result.error||'FEEDBACK_FAILED');
    if(result.id){let receipts=[];try{receipts=JSON.parse(accountStorage.getItem('feedback_receipts_v1')||'[]');}catch{}accountStorage.setItem('feedback_receipts_v1',JSON.stringify([...new Set([result.id,...(Array.isArray(receipts)?receipts:[])])].slice(0,20)));}
    if($('feedbackMessage').value.trim()===message)$('feedbackMessage').value='';if($('feedbackContact').value.trim()===contact)$('feedbackContact').value='';$('feedbackCounter').textContent=`${$('feedbackMessage').value.length} / 1500`;report('Дякуємо! Звернення надійшло в адмінпанель.',true);showToast('Звернення надіслано','💬');
  }catch(error){if(feedbackOwner!==sessionLogin)return;report(error.message==='FEEDBACK_RATE_LIMITED'?'Ліміт — 5 звернень на добу. Спробуйте пізніше.':navigator.onLine?'Не вдалося надіслати. Спробуйте ще раз.':'Немає інтернету. Підключіться й повторіть.');}
  finally{button.disabled=false;button.classList.remove('opacity-60');}
});

function renderSettingsCustomServices(){const list=$('customServicesSettingsList');if(!list)return;const active=activeCustomServices(),archived=KomunalkaServices.archived(customServices);list.innerHTML=`<p class="text-[10px] text-slate-400 px-1">Вимкнені послуги переходять в архів. Їхні старі записи та суми залишаються в історії.</p>${active.map(srv=>`<div class="flex gap-2 items-center bg-slate-50 dark:bg-black/50 p-2 rounded-xl border border-slate-100 dark:border-white/5"><input type="text" value="${escapeAttr(srv.name)}" data-id="${escapeAttr(srv.id)}" data-field="name" placeholder="Назва" class="cs-setting-input flex-1 min-w-0 bg-white dark:bg-[#2c2c2e] rounded-lg text-xs font-bold outline-none px-2.5 py-2.5 border border-transparent focus:border-brand"><input type="number" step="0.01" value="${escapeAttr(srv.defaultSum)}" data-id="${escapeAttr(srv.id)}" data-field="sum" placeholder="₴" class="cs-setting-input w-16 bg-white dark:bg-[#2c2c2e] rounded-lg text-xs font-bold outline-none px-2 py-2.5 text-center border border-transparent focus:border-brand"><button type="button" class="cs-archive p-2.5 text-slate-500 hover:text-amber-600 bg-white dark:bg-[#2c2c2e] rounded-lg" data-id="${escapeAttr(srv.id)}" aria-label="Перемістити ${escapeAttr(srv.name||'послугу')} в архів" title="В архів"><i class="fa-solid fa-box-archive text-xs"></i></button></div>`).join('')}${archived.length?`<details class="rounded-xl border border-slate-200 dark:border-white/10 overflow-hidden"><summary class="px-3 py-2.5 text-xs font-bold text-slate-500 cursor-pointer">Архів послуг · ${archived.length}</summary><div class="px-2 pb-2 space-y-2">${archived.map(srv=>`<div class="flex items-center gap-2 bg-white/70 dark:bg-black/20 rounded-lg p-2"><span class="flex-1 min-w-0"><strong class="block text-xs truncate text-slate-700 dark:text-slate-200">${escapeHtml(srv.name||'Без назви')}</strong><small class="text-[9px] text-slate-400">Історію збережено</small></span><button type="button" class="cs-restore text-[10px] font-bold text-brand bg-brand-light px-3 py-2 rounded-lg" data-id="${escapeAttr(srv.id)}">Відновити</button></div>`).join('')}</div></details>`:''}`;list.querySelectorAll('.cs-setting-input').forEach(input=>input.addEventListener('change',()=>{const service=customServices.find(item=>String(item.id)===input.dataset.id);if(!service)return;if(input.dataset.field==='name')service.name=input.value;else service.defaultSum=input.value;}));list.querySelectorAll('.cs-archive').forEach(btn=>btn.addEventListener('click',()=>changeCustomServiceArchive(btn.dataset.id,true)));list.querySelectorAll('.cs-restore').forEach(btn=>btn.addEventListener('click',()=>changeCustomServiceArchive(btn.dataset.id,false)));}
function changeCustomServiceArchive(id,archive){if(!requireEdit('У режимі перегляду налаштування недоступні'))return;saveDraft();customServices=archive?KomunalkaServices.archive(customServices,id):KomunalkaServices.restore(customServices,id);addChangeLog(archive?'service_archived':'service_restored');syncCurrentAddress();saveToLocal();syncToCloud();renderSettingsCustomServices();renderCalcCustomServices();applyPreferences();calculatePreview();renderChangeLog();showToast(archive?'Послугу перенесено в архів':'Послугу відновлено',archive?'📦':'↩️');}
$('addCustomServiceBtn')?.addEventListener('click',()=>{customServices.push({id:'s'+Date.now(),name:"",defaultSum:""});renderSettingsCustomServices();});

function renderCalcCustomServices(){const c=$('customServicesContainer');if(!c)return;const previous=new Map([...c.querySelectorAll('input')].map(input=>[input.id,input.value]));const active=activeCustomServices();if(active.length===0){c.innerHTML='';applyAccessMode();return;}c.innerHTML=active.map(srv=>`<div class="flex flex-col bg-slate-50 dark:bg-black/40 rounded-2xl p-3 border border-slate-100 dark:border-white/5"><span class="block text-[9px] font-bold text-slate-400 uppercase tracking-wider truncate mb-1.5 text-center">${escapeHtml(srv.name)||'Послуга'}</span><input type="number" min="0" step="0.01" id="custom_${escapeAttr(srv.id)}" class="custom-srv-input premium-input w-full bg-white dark:bg-[#2c2c2e] p-2.5 rounded-xl text-center text-lg font-black outline-none border border-slate-200 dark:border-white/10" placeholder="${escapeAttr(srv.defaultSum||'0.00')}"></div>`).join('');document.querySelectorAll('.custom-srv-input').forEach(input=>{if(previous.has(input.id))input.value=previous.get(input.id);});document.querySelectorAll('.custom-srv-input').forEach(input=>input.addEventListener('input',()=>{calculatePreview();debouncedDraft();}));applyAccessMode();}

function getMonthKey() {
  const date=KomunalkaReminders.calendar();return KomunalkaReminders.monthKey(date.year,date.month);
}
let pushConnectionState='unknown',telegramConnectionState='unknown';
function renderReminderOverview(){
  const title=$('reminderNextDate');if(!title)return;
  $('remindersDisabledNotice')?.classList.toggle('hidden',Boolean(prefs.remindersEnabled));
  const time=KomunalkaReminders.notificationTime(activeSettings),next=KomunalkaReminders.nextDelivery({id:currentAddressId,prefs},activeSettings);
  if(!prefs.remindersEnabled){title.textContent='Нагадування вимкнені';$('reminderNextServices').textContent='Увімкніть їх, щоб бачити наступний день передачі.';}
  else if(!next){title.textContent='Активних днів немає';$('reminderNextServices').textContent='Перевірте дні та послуги нижче.';}
  else{
    const today=KomunalkaReminders.calendar(),todayKey=`${KomunalkaReminders.monthKey(today.year,today.month)}-${String(today.day).padStart(2,'0')}`;
    const date=new Date(next.date+'T12:00:00Z').toLocaleDateString('uk-UA',{day:'numeric',month:'long',timeZone:'UTC'});
    title.textContent=`${next.date===todayKey?'Сьогодні, ':''}${date} · ${next.time}`;
    $('reminderNextServices').textContent=[...new Set(next.items.map(item=>item.label))].join(', ');
  }
  const channels=[pushConnectionState==='enabled'?'PWA':'',telegramConnectionState==='connected'?'Telegram':''].filter(Boolean);
  $('reminderChannelsText').textContent=channels.length?`Надійде через ${channels.join(' і ')} · ${time}, час Києва`:`Підключіть Push або Telegram · вибрано ${time}`;
  renderReminderTestOptions();
}
function currentReminderItems(){return KomunalkaReminders.due({id:currentAddressId,prefs},activeSettings);}
function checkReminders(){checkRemindersExtended();renderReminderOverview();}
$('reminderDismissBtn')?.addEventListener('click',()=>{
  if(!requireEdit())return;
  prefs.reminderCompletions={...prefs.reminderCompletions};
  currentReminderItems().forEach(rem=>{prefs.reminderCompletions[rem.id]=rem.cycle;});
  debouncedSync();checkReminders();renderMonthlyTasks();showToast('Передані показники позначено для цієї адреси','🔔');
});
$('reminderSnoozeBtn')?.addEventListener('click',()=>{
  if(!requireEdit())return;
  const local=KomunalkaReminders.calendar(),date=new Date(Date.UTC(local.year,local.month-1,local.day+1,12)),until=`${KomunalkaReminders.monthKey(date.getUTCFullYear(),date.getUTCMonth()+1)}-${String(date.getUTCDate()).padStart(2,'0')}`;
  const previous=activeSettings;
  try{activeSettings=KomunalkaReminders.snooze(activeSettings,currentAddressId,until);syncCurrentAddress();if(!saveToLocal())throw new Error('SAVE_FAILED');syncToCloud();checkReminders();renderMonthlyTasks();showToast('Нагадаємо завтра','🔔');}
  catch{activeSettings=previous;syncCurrentAddress();showToast('Не вдалося відкласти','⚠️');}
});

$('changePassBtn')?.addEventListener('click', () => {
  const modal = $('changePassModal');
  if (!modal) return;
  if ($('cpOldPass'))    $('cpOldPass').value    = '';
  if ($('cpNewPass'))    $('cpNewPass').value    = '';
  if ($('cpConfirmPass'))$('cpConfirmPass').value = '';
  if ($('cpError'))      $('cpError').classList.add('hidden');
  $('cpOldPassWrap')?.classList.toggle('hidden',!accountHasPassword);
  if($('changePassTitle'))$('changePassTitle').textContent=accountHasPassword?'Змінити пароль':'Створити пароль';
  if($('cpBtnText'))$('cpBtnText').textContent=accountHasPassword?'Змінити':'Створити';
  modal.classList.remove('hidden');
  setTimeout(() => (accountHasPassword?$('cpOldPass'):$('cpNewPass'))?.focus(), 100);
});
$('cpCancelBtn')?.addEventListener('click', () => $('changePassModal')?.classList.add('hidden'));
$('cpSubmitBtn')?.addEventListener('click', async () => {
  const oldPass = $('cpOldPass')?.value;
  const newPass = $('cpNewPass')?.value;
  const confirmPass = $('cpConfirmPass')?.value;
  const cpErr = $('cpError');
  const cpBtn = $('cpBtnText');
  const cpSpinner = $('cpSpinner');
  if (accountHasPassword&&!oldPass) { if (cpErr) { cpErr.textContent = 'Введіть поточний пароль'; cpErr.classList.remove('hidden'); } return; }
  if (!newPass || newPass.length < 8) { if (cpErr) { cpErr.textContent = 'Новий пароль — мінімум 8 символів'; cpErr.classList.remove('hidden'); } return; }
  if (newPass !== confirmPass) { if (cpErr) { cpErr.textContent = 'Паролі не збігаються'; cpErr.classList.remove('hidden'); } return; }
  if (cpErr) cpErr.classList.add('hidden');
  if (cpBtn) cpBtn.textContent = 'Змінюю...';
  if (cpSpinner) cpSpinner.classList.remove('hidden');
  try {
    const res = await secureFetch('POST', {}, { action: 'change_password', oldPass, newPass });
    const data = await res.json();
    if (data.success) {
      accountHasPassword=true;writeDeviceMeta({hasPassword:true});sessionPass=null;localStorage.removeItem('k_passHash');
      if(data.sessionToken){sessionToken=data.sessionToken;localStorage.setItem('k_session',sessionToken);}
      $('changePassModal')?.classList.add('hidden');
      showToast('Пароль збережено! ✅');
    } else {
      const message={WRONG_PASSWORD:'Неправильний поточний пароль.',PASSWORD_TOO_SHORT:'Новий пароль має містити щонайменше 8 символів.',PASSWORD_TOO_LONG:'Новий пароль надто довгий.',PASSWORD_TOO_WEAK:'Пароль надто простий. Оберіть складніший.',PASSWORD_SETUP_REQUIRES_GOOGLE:'Щоб створити пароль, увійдіть через підключений Google-акаунт.',CONFLICT:'Дані змінилися на іншому пристрої. Оновіть сторінку й повторіть.'}[data.error]||'Не вдалося змінити пароль. Спробуйте ще раз.';
      if (cpErr) { cpErr.textContent = message; cpErr.classList.remove('hidden'); }
    }
  } catch(e) {
    if (cpErr) { cpErr.textContent = 'Помилка мережі: ' + e.message; cpErr.classList.remove('hidden'); }
  }
  if (cpBtn) cpBtn.textContent = accountHasPassword?'Змінити':'Створити';
  if (cpSpinner) cpSpinner.classList.add('hidden');
});
$('cpConfirmPass')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') $('cpSubmitBtn')?.click(); });

// =================== SWIPE ===================
function initSwipe(card,recordId){
  let startX=0,startY=0,delta=0,tracking=false;
  card.addEventListener('touchstart',e=>{if(e.touches.length!==1||e.target.closest('button,input,a'))return;startX=e.touches[0].clientX;startY=e.touches[0].clientY;delta=0;tracking=true;},{passive:true});
  card.addEventListener('touchmove',e=>{if(!tracking)return;const dx=e.touches[0].clientX-startX,dy=e.touches[0].clientY-startY;if(Math.abs(dy)>Math.abs(dx)&&Math.abs(dy)>8){tracking=false;return;}delta=dx;},{passive:true});
  card.addEventListener('touchend',e=>{if(tracking&&Math.abs(delta)>80){e.preventDefault();e.stopPropagation();card.querySelector('.details-panel')?.classList.remove('hidden');card.querySelector('[data-toggle-details]')?.setAttribute('aria-expanded','true');const chevron=card.querySelector('.chevron-icon');if(chevron)chevron.style.transform='rotate(180deg)';card.classList.add('swipe-actions-visible');card.querySelector(delta<0?'.rec-del':'.rec-pay')?.scrollIntoView?.({block:'nearest',behavior:'smooth'});haptic('light');}tracking=false;delta=0;},{passive:false});
  card.addEventListener('touchcancel',()=>{tracking=false;delta=0;},{passive:true});
}

// =================== RECORDS ===================
function findRecordIndex(id){return records.findIndex(r=>String(r.id)===String(id));}
function togglePaidById(id){if(!requireEdit('У режимі перегляду не можна змінювати оплату'))return;const idx=findRecordIndex(id);if(idx<0)return;const nextStatus=isRecordPaid(records[idx])?'charged':'paid';setRecordPayment(records[idx],nextStatus,nextStatus==='paid'?records[idx].total:0,nextStatus==='paid'?{paymentDate:kyivDateKey(),paymentReference:''}:{});addChangeLog('record_paid_toggled',{month:records[idx].month,paid:records[idx].paid,status:records[idx].paymentStatus});renderRecords();renderDashboard();syncCurrentAddress();syncToCloud();checkNewAchievements();}
function deleteRecordById(id){
  if(!requireEdit('У режимі перегляду не можна видаляти записи'))return;
  const idx=findRecordIndex(id);
  if(idx<0)return;
  const deleted=records[idx];
  records=records.filter(r=>String(r.id)!==String(id));
  addChangeLog('record_deleted',{month:deleted.month,total:deleted.total});
  renderRecords();renderDashboard();syncCurrentAddress();syncToCloud();
  showActionToast('Запис видалено','Відновити',()=>{
    records.splice(Math.min(idx,records.length),0,deleted);
    addChangeLog('record_restored',{month:deleted.month,total:deleted.total});
    renderRecords();renderDashboard();syncCurrentAddress();syncToCloud();showToast('Відновлено','✅');
  },'🗑');
}

function renderRecords(){
  const list=$('recordsList');if(!list) return;
  $('historyResults').hidden=!records.length;
  if(records.length===0){list.innerHTML=`<div class="text-center py-12"><i class="fa-solid fa-clock-rotate-left text-4xl text-slate-300 dark:text-slate-600 mb-4"></i><p class="text-slate-500 font-medium">Ще немає записів</p><p class="text-xs text-slate-400 mt-1">Додайте перший запис у вкладці "Показники"</p></div>`;for(const id of ['statsAvg','statsTotalPaid','statsMin','statsMax'])$(id).innerText='0 ₴';$('statsCount').innerText='0';renderHistoryChart([]);renderServiceChart();return;}
  const totals=records.map(r=>r.total);
  if($('statsAvg'))      $('statsAvg').innerText      =fmt.format(totals.reduce((a,b)=>a+b,0)/totals.length)+' ₴';
  if($('statsTotalPaid'))$('statsTotalPaid').innerText=fmt.format(records.reduce((s,r)=>s+getPaidAmount(r),0))+' ₴';
  if($('statsMin'))      $('statsMin').innerText      =fmt.format(Math.min(...totals))+' ₴';
  if($('statsMax'))      $('statsMax').innerText      =fmt.format(Math.max(...totals))+' ₴';
  if($('statsCount'))    $('statsCount').innerText    =records.length;
  let sorted=[...records];
  const sortVal=$('sortSelect')?.value||'date-desc';
  switch(sortVal){case 'date-desc':sorted.sort((a,b)=>new Date(b.month)-new Date(a.month));break;case 'date-asc':sorted.sort((a,b)=>new Date(a.month)-new Date(b.month));break;case 'amount-desc':sorted.sort((a,b)=>b.total-a.total);break;case 'amount-asc':sorted.sort((a,b)=>a.total-b.total);break;}
  if(currentFilter==='paid')  sorted=sorted.filter(r=>isRecordPaid(r));
  if(currentFilter==='unpaid')sorted=sorted.filter(r=>getOutstandingAmount(r)>0);
  if(currentFilter==='partial')sorted=sorted.filter(r=>getPaymentStatus(r)==='partial');
  const search=$('searchRecords')?.value?.trim().toLowerCase()||'';
  if(search)sorted=sorted.filter(r=>new Date(r.month+'-01').toLocaleString('uk-UA',{month:'long',year:'numeric'}).toLowerCase().includes(search)||r.month.includes(search)||String(r.note||'').toLowerCase().includes(search));
  $('resultCount').textContent='Знайдено записів: '+sorted.length;
  $('resetHistory').hidden=!search&&currentFilter==='all';
  for(const [id,amount] of [['resultTotal',r=>r.total],['resultPaid',getPaidAmount],['resultDue',getOutstandingAmount]]){
    $(id).textContent=fmt.format(sorted.reduce((s,r)=>s+Number(amount(r)),0))+' ₴';
  }
  renderHistoryChart([...records].sort((a,b)=>new Date(a.month)-new Date(b.month)));
  renderServiceChart();
  list.innerHTML='';
    if(!sorted.length){list.innerHTML=`<div class="text-center py-8"><p class="text-slate-400 font-medium">Нічого не знайдено</p></div>`;return;}
  const viewKey=JSON.stringify([sessionLogin,currentAddressId,sortVal,currentFilter,search]);if(viewKey!==historyViewKey){historyViewKey=viewKey;historyVisibleLimit=48;}
  const visibleRecords=sorted.slice(0,historyVisibleLimit);
  const periods=new Map();for(const r of records)periods.set(r.month,(periods.get(r.month)||0)+1);const duplicates=[...periods].filter(([,count])=>count>1);if(duplicates.length){const notice=document.createElement('p');notice.className='import-notice';notice.setAttribute('role','status');notice.textContent='Усі записи збережено. Є кілька записів за місяць: '+duplicates.map(([month])=>month).join(', ')+'. Порівняйте їх перед зміною сум.';list.append(notice);}
  const batchActions=document.createElement('details');
  batchActions.className='history-batch';
  const payable=visibleRecords.filter(record=>getOutstandingAmount(record)>0);
  if(payable.length&&canEditData()){
    batchActions.innerHTML=`<summary>Масові дії</summary><fieldset><legend>Виберіть записи для позначки оплати</legend>${payable.map((record,index)=>`<label><input type="checkbox" value="${index}"><span>${escapeHtml(providerPeriodLabel(record.month))}</span><strong>${fmt.format(getOutstandingAmount(record))} ₴</strong></label>`).join('')}</fieldset><button type="button" class="batch-pay-btn" disabled>Позначити вибрані сплаченими</button>`;
    const select=()=>[...batchActions.querySelectorAll('input:checked')].map(box=>payable[Number(box.value)]);
    const button=batchActions.querySelector('.batch-pay-btn');
    batchActions.addEventListener('change',()=>{button.disabled=select().length===0;});
    button.addEventListener('click',()=>{
      const selected=select();
      if(!selected.length||!requireEdit()||!confirm(`Позначити як сплачені записи (${selected.length})?`))return;
      selected.forEach(record=>setRecordPayment(record,'paid',record.total));
      addChangeLog('visible_records_paid',{count:selected.length});
      renderRecords();renderDashboard();syncCurrentAddress();syncToCloud();checkNewAchievements();
      showToast(`Позначено сплаченими (${selected.length})`,'✅');
    });
  }
  let lastYear=null;
  visibleRecords.forEach(rec=>{
    const yr=rec.month.split('-')[0];
    if(sortVal.startsWith('date-')&&yr!==lastYear){lastYear=yr;const h=document.createElement('div');h.className="history-year-heading flex items-center gap-4";h.innerHTML=`<h2 class="text-lg font-black text-slate-300 dark:text-slate-600">${yr}</h2><div class="h-[1px] flex-1 bg-slate-200 dark:bg-white/5"></div>`;list.appendChild(h);}
    list.appendChild(createRecordCard(rec));
  });
  if(batchActions.firstChild)list.appendChild(batchActions);
  if(sorted.length>visibleRecords.length){const footer=document.createElement('div');footer.className='history-pagination';const count=document.createElement('p');count.textContent=`Показано ${visibleRecords.length} із ${sorted.length}`;const more=document.createElement('button');more.type='button';more.id='historyLoadMore';more.textContent='Показати наступні 48';more.addEventListener('click',()=>{historyVisibleLimit+=48;renderRecords();$('historyLoadMore')?.focus({preventScroll:true});});footer.append(count,more);list.append(footer);}
}

function renderHistoryChart(sortedRecords,retryCount=0){if(!$('historyChartCanvas'))return;if(!historyChart)historyChart=new ChartEngine('historyChartCanvas',{padding:30,barRadius:5});if(!historyChart.width)historyChart.setupCanvas();if(!historyChart.width){if(retryCount<5)setTimeout(()=>renderHistoryChart(sortedRecords,retryCount+1),200);return;}historyChart.setData(sortedRecords.slice(-10).map(r=>({value:r.total,label:new Date(r.month+'-01').toLocaleString('uk-UA',{month:'short'}).slice(0,3),color:isRecordPaid(r)?'#007aff':getPaymentStatus(r)==='partial'?'#ffcc00':'#ff9500'})));}

function renderServiceChart(retryCount=0){if(!$('serviceChartCanvas')||records.length===0){if($('serviceChartSummary'))$('serviceChartSummary').innerHTML='';return;}const type=$('serviceChartSelect')?.value||'water',unit=type==='electro'?'кВт·год':'м³';if(!serviceChart)serviceChart=new ChartEngine('serviceChartCanvas',{padding:24,barRadius:4,unit});else serviceChart.options.unit=unit;if(!serviceChart.width)serviceChart.setupCanvas();if(!serviceChart.width){if(retryCount<5)setTimeout(()=>renderServiceChart(retryCount+1),200);return;}const sorted=[...records].sort((a,b)=>new Date(a.month)-new Date(b.month)).slice(-8);const getValue=rec=>{switch(type){case 'water':return recordUsage(rec,'wPrev','wCur');case 'hotWater':return recordUsage(rec,'hwPrev','hwCur');case 'electro':return recordUsage(rec,'dPrev','dCur')+recordUsage(rec,'nPrev','nCur');case 'gas':return recordUsage(rec,'gPrev','gCur');default:return 0;}};const getColor=()=>{switch(type){case 'water':return'#3b82f6';case 'hotWater':return'#ef4444';case 'electro':return'#eab308';case 'gas':return'#f97316';default:return'#6b7280';}};const color=getColor(),data=sorted.map(rec=>({value:getValue(rec),label:new Date(rec.month+'-01').toLocaleString('uk-UA',{month:'short'}).slice(0,3),color}));serviceChart.setData(data);const values=data.map(d=>d.value),avg=values.length?values.reduce((a,b)=>a+b,0)/values.length:0,last=values[values.length-1]||0,prevLast=values.length>1?values[values.length-2]:last,trendPct=prevLast>0?Math.round(((last-prevLast)/prevLast)*100):0;const summary=$('serviceChartSummary');if(summary)summary.innerHTML=`<span>Сер.: <span style="color:${color}" class="font-black">${Math.round(avg)} ${unit}/міс</span></span><span>Ост.: <span class="${trendPct<0?'text-green-600':trendPct>0?'text-red-500':'text-slate-500'} font-black">${last} ${unit} (${trendPct>0?'+':''}${trendPct}%)</span></span>`;}
$('serviceChartSelect')?.addEventListener('change',renderServiceChart);

async function shareRecordById(id){const rec=records.find(r=>String(r.id)===String(id));if(!rec)return;const d=new Date(rec.month+'-01').toLocaleString('uk-UA',{month:'long',year:'numeric'});let t=`🧾 Комуналка за ${d}\n📍 ${$('currentAddressDisplay')?.innerText||''}\n──────────\n`;if(rec.waterCost>0)t+=`💧 Вода: ${fmt.format(rec.waterCost)} ₴\n`;if(rec.hotWaterCost>0)t+=`🌡️ Гар.: ${fmt.format(rec.hotWaterCost)} ₴\n`;if(rec.electroCost>0)t+=`⚡ Світло: ${fmt.format(rec.electroCost)} ₴\n`;if(rec.gasCost>0)t+=`🔥 Газ: ${fmt.format(rec.gasCost)} ₴\n`;if(rec.customCost>0)t+=`📦 Інше: ${fmt.format(rec.customCost)} ₴\n`;t+=`──────────\n💰 Всього: ${fmt.format(rec.total)} ₴\n💳 ${getPaymentLabel(rec)}${getPaymentStatus(rec)==='partial'?`: ${fmt.format(getPaidAmount(rec))} ₴ сплачено, борг ${fmt.format(getOutstandingAmount(rec))} ₴`:''}`;if(navigator.share){try{await navigator.share({text:t});return;}catch(e){}}try{await navigator.clipboard.writeText(t);showToast("Скопійовано!","📋");}catch(e){prompt(":",t);}}



// =================== FILTER & SEARCH ===================
let searchDebounceTimer;
$('filterToggleBtn').onclick=()=> $('filterToggleBtn').setAttribute('aria-expanded',!$('filterPanel').classList.toggle('hidden'));
$('resetHistory').onclick=()=>{
  $('searchRecords').value='';
  document.querySelector('#filterButtons [data-filter="all"]').click();
  $('searchRecords').focus();
};
$('filterButtons').onclick=e=>{
  const btn=e.target.closest('.filter-btn');
  if(!btn)return;
  currentFilter=btn.dataset.filter;
  for(const b of $('filterButtons').querySelectorAll('button'))b.setAttribute('aria-pressed',b===btn);
  renderRecords();
};
$('searchRecords')?.addEventListener('input',()=>{clearTimeout(searchDebounceTimer);searchDebounceTimer=setTimeout(renderRecords,200);});
$('sortSelect')?.addEventListener('change',()=>renderRecords());

$('exportCsvBtn')?.addEventListener('click',exportCSV);
$('exportPdfBtn')?.addEventListener('click',generatePDF);
$('shareAllBtn')?.addEventListener('click',shareAllRecords);
$('exportJsonBtn')?.addEventListener('click',()=>{syncCurrentAddress();downloadBlob(JSON.stringify({version:APP_VERSION,exportDate:new Date().toISOString(),addresses,currentAddressId,accountSettings:activeSettings},null,2),'komunalka_backup.json','application/json;charset=utf-8;');writeDeviceMeta({lastExportAt:Date.now()});showToast('Бекап створено','💾');});
$('exportAccountBtn')?.addEventListener('click',()=>exportCompleteAccount().catch(()=>showToast('Не вдалося створити повну копію. Дані залишаються на пристрої.','❌')));
$('dataSyncNowBtn')?.addEventListener('click',async()=>{if(!activeStore)return showToast('Спочатку увійдіть в акаунт','⚠️');await syncToCloud();renderDataHealth();});
$('importJsonBtn')?.addEventListener('click',()=>$('importFileInput')?.click());

// =================== IMPORT ===================
function isPlainObject(value){return value&&typeof value==='object'&&!Array.isArray(value);}
function normalizeNumber(value,fallback=0){const num=Number(value);return Number.isFinite(num)?num:fallback;}
function normalizeImportedRecord(rec){
  if(!isPlainObject(rec)||!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(rec.month||'')))throw new Error('INVALID_RECORD');
  if(rec._meterEvents){if(!isPlainObject(rec._meterEvents))throw new Error('INVALID_METER_EVENTS');for(const [key,event] of Object.entries(rec._meterEvents)){if(!['wPrev','hwPrev','dPrev','nPrev','gPrev'].includes(key))throw new Error('INVALID_METER_EVENTS');KomunalkaMeters.validate(event,rec.month);}}
  for(const key of ['total','waterCost','hotWaterCost','electroCost','gasCost','customCost','paidAmount'])if(rec[key]!=null&&!Number.isFinite(Number(rec[key])))throw new Error('INVALID_AMOUNT');
  return {...rec,id:rec.id??`legacy_${rec.month}`,month:String(rec.month),total:Number(rec.total??0)};
}
function normalizeImportedAddress(addr,index){
  if(!isPlainObject(addr)||!Array.isArray(addr.records||[]))throw new Error('INVALID_ADDRESS');
  const normalized={...addr,id:addr.id??`legacy_address_${index}`,name:String(addr.name||`Об'єкт ${index+1}`),tariffs:{...(addr.tariffs||{})},prefs:{...(addr.prefs||{})},records:(addr.records||[]).map(normalizeImportedRecord),customServices:KomunalkaData.copy(addr.customServices||[])};
  if(new Set(normalized.records.map(r=>String(r.id))).size!==normalized.records.length)throw new Error('DUPLICATE_RECORD_ID');
  if(!normalized.customServices.every(srv=>isPlainObject(srv)&&srv.id!=null))throw new Error('INVALID_SERVICE');
  return normalized;
}
function normalizeImportData(data){
  if(!isPlainObject(data))return null;
  if(isPlainObject(data.data)&&Array.isArray(data.data.addresses)){if(data.version!==1&&data.format!=='komunalka-account-v1')return null;data=data.data;}
  if(!Array.isArray(data.addresses)){if(Array.isArray(data.records))data={...data,addresses:[{id:'default',name:'Мій дім',records:data.records,tariffs:data.tariffs||{},prefs:data.prefs||{},customServices:data.customServices||[]}],currentAddressId:'default'};else return null;}
  const addrs=data.addresses.map(normalizeImportedAddress);
  if(new Set(addrs.map(a=>String(a.id))).size!==addrs.length)throw new Error('DUPLICATE_ADDRESS_ID');
  const cid=data.currentAddressId;
  return {addresses:addrs,currentAddressId:addrs.some(a=>a.id===cid)?cid:(addrs[0]?.id||'default'),...(data.accountSettings?{accountSettings:KomunalkaData.copy(data.accountSettings)}:{})};
}

$('restoreBackupBtn')?.addEventListener('click',()=>{if(confirm('Відновити останній локальний бекап? Поточні дані буде замінено.')){if(!backupCurrentState(PRE_IMPORT_BACKUP_KEY))return;if(restoreFromLocalBackup(LOCAL_BACKUP_KEY)){addChangeLog('local_backup_restored');showToast('Бекап відновлено','✅');}else showToast('Бекап не знайдено','⚠️');}});
$('restorePreImportBtn')?.addEventListener('click',()=>{if(confirm('Відновити стан перед останнім імпортом?')){if(restoreFromLocalBackup(PRE_IMPORT_BACKUP_KEY)){addChangeLog('pre_import_backup_restored');showToast('Відновлено','✅');}else showToast('Бекап не знайдено','⚠️');}});
$('forgetDeviceBtn')?.addEventListener('click',async()=>{if(confirm('Прибрати дані входу з цього пристрою? Локальні бекапи й налаштування залишаться.')){if(!await detachPush()){showToast('Не вдалося вимкнути сповіщення. Повторіть.','⚠️');return;}try{await secureFetch('POST',{}, {action:'auth_logout'});}catch{}if(googleUser)await firebase.auth().signOut();window.komunalkaAI?.cancel();['k_login','k_passHash','k_session','k_uid','k_display_name'].forEach(key=>localStorage.removeItem(key));addChangeLog('device_credentials_forgotten');location.reload();}});

// =================== TIPS ===================
function getConsumptionTrend(type,months=6){const sorted=[...records].sort((a,b)=>new Date(b.month)-new Date(a.month)).slice(0,months);if(sorted.length<2)return null;const values=sorted.map(r=>{switch(type){case 'water':return recordUsage(r,'wPrev','wCur');case 'electro':return recordUsage(r,'dPrev','dCur')+recordUsage(r,'nPrev','nCur');case 'gas':return recordUsage(r,'gPrev','gCur');default:return r.total;}}).reverse();const first=values.slice(0,Math.ceil(values.length/2)),second=values.slice(Math.ceil(values.length/2));const avgF=first.reduce((a,b)=>a+b,0)/first.length,avgS=second.reduce((a,b)=>a+b,0)/second.length;if(avgF===0)return 0;return Math.round(((avgS-avgF)/avgF)*100);}
function getSmartTips(){const tips=[];if(records.length>=3){const wT=getConsumptionTrend('water');if(wT&&wT>20)tips.push({emoji:'💧',text:`Споживання води зросло на ${wT}%. Звірте показники та період обліку.`});const eT=getConsumptionTrend('electro');if(eT&&eT>20)tips.push({emoji:'⚡',text:`Електрика +${eT}%. Звірте показники та звичне споживання.`});if(eT&&eT<-10)tips.push({emoji:'🎉',text:`Електрика -${Math.abs(eT)}%! Чудова економія!`});}if(records.length>0){const last=[...records].sort((a,b)=>new Date(b.month)-new Date(a.month))[0];const budget=KomunalkaBudget.limit(addressPlan(),last.month);if(budget&&last.total>budget*1.2)tips.push({emoji:'⚠️',text:`Перевищили бюджет на ${Math.round(((last.total-budget)/budget)*100)}%`});}const unpaid=records.filter(r=>getOutstandingAmount(r)>0);if(unpaid.length>=3)tips.push({emoji:'💳',text:`${unpaid.length} місяців із боргом. Оплатіть або відмітьте часткову оплату.`});if(prefs.showElectro&&prefs.electroTwoZone&&records.length>0){const last=[...records].sort((a,b)=>new Date(b.month)-new Date(a.month))[0];const n=recordUsage(last,'nPrev','nCur'),d=recordUsage(last,'dPrev','dCur'),tot=n+d;if(tot>0&&n/tot<0.3)tips.push({emoji:'🌙',text:'Спробуйте більше електрики вночі — дешевше.'});}return tips.slice(0,3);}
function renderTips(){const container=$('tipsContainer');if(!container)return;const tips=getSmartTips();if(!tips.length){container.classList.add('hidden');return;}container.classList.remove('hidden');const listEl=$('tipsList');if(listEl)listEl.innerHTML=tips.map(t=>`<div class="flex items-start gap-3 bg-slate-50 dark:bg-black/40 p-3 rounded-xl border border-slate-100 dark:border-white/5"><span class="text-lg shrink-0">${t.emoji}</span><p class="text-xs font-medium text-slate-600 dark:text-slate-300">${escapeHtml(t.text)}</p></div>`).join('');}

// =================== YEAR REPORT ===================
$('yearReportBtn')?.addEventListener('click',()=>generateYearReport());
function generateYearReport(){
  const year=new Date().getFullYear(),yr=records.filter(r=>r.month.startsWith(String(year)));
  if(!yr.length){showToast('Немає даних за рік','⚠️');return;}
  if($('yearReportYear'))$('yearReportYear').textContent=year;
  const total=yr.reduce((s,r)=>s+r.total,0),avg=total/yr.length;
  const maxR=yr.reduce((a,b)=>a.total>b.total?a:b),minR=yr.reduce((a,b)=>a.total<b.total?a:b);
  const paid=yr.filter(r=>isRecordPaid(r)).length;
  const wT=yr.reduce((s,r)=>s+(r.waterCost||0),0),hwT=yr.reduce((s,r)=>s+(r.hotWaterCost||0),0),eT=yr.reduce((s,r)=>s+(r.electroCost||0),0),gT=yr.reduce((s,r)=>s+(r.gasCost||0),0),cT=yr.reduce((s,r)=>s+(r.customCost||0),0);
  const maxM=new Date(maxR.month+'-01').toLocaleString('uk-UA',{month:'long'}),minM=new Date(minR.month+'-01').toLocaleString('uk-UA',{month:'long'});
  const streak=getStreak(records);
  const html=`<div class="text-center mb-2"><p class="text-3xl font-black text-slate-900 dark:text-white">${fmt.format(total)} ₴</p><p class="text-[10px] text-slate-400 font-bold uppercase tracking-wider mt-1">Загальні витрати</p></div><div class="grid grid-cols-2 gap-3"><div class="bg-slate-50 dark:bg-black/40 p-3 rounded-xl text-center"><p class="text-[9px] font-bold text-slate-400 uppercase">Середній</p><p class="text-lg font-black text-slate-900 dark:text-white">${fmt.format(avg)} ₴</p></div><div class="bg-slate-50 dark:bg-black/40 p-3 rounded-xl text-center"><p class="text-[9px] font-bold text-slate-400 uppercase">Місяців</p><p class="text-lg font-black text-slate-900 dark:text-white">${yr.length}</p></div></div><div class="bg-green-50 dark:bg-green-500/10 p-4 rounded-2xl"><div class="flex justify-between"><span class="text-sm font-bold text-green-700 dark:text-green-400">📉 Найдешевший</span><span class="font-black text-green-700 dark:text-green-400">${fmt.format(minR.total)} ₴</span></div><p class="text-[10px] text-green-600/70 mt-0.5">${minM}</p></div><div class="bg-red-50 dark:bg-red-500/10 p-4 rounded-2xl"><div class="flex justify-between"><span class="text-sm font-bold text-red-700 dark:text-red-400">📈 Найдорожчий</span><span class="font-black text-red-700 dark:text-red-400">${fmt.format(maxR.total)} ₴</span></div><p class="text-[10px] text-red-600/70 mt-0.5">${maxM}</p></div><div class="bg-slate-50 dark:bg-black/40 p-4 rounded-2xl"><p class="text-[9px] font-bold text-slate-400 uppercase tracking-wider mb-3">Розподіл</p><div class="space-y-2">${wT>0?`<div class="flex justify-between text-xs"><span class="font-bold text-slate-600 dark:text-slate-300">💧 Вода</span><span class="font-black">${fmt.format(wT)} ₴ (${Math.round(wT/total*100)}%)</span></div>`:''}${hwT>0?`<div class="flex justify-between text-xs"><span class="font-bold text-slate-600 dark:text-slate-300">🌡️ Гар.</span><span class="font-black">${fmt.format(hwT)} ₴ (${Math.round(hwT/total*100)}%)</span></div>`:''}${eT>0?`<div class="flex justify-between text-xs"><span class="font-bold text-slate-600 dark:text-slate-300">⚡ Світло</span><span class="font-black">${fmt.format(eT)} ₴ (${Math.round(eT/total*100)}%)</span></div>`:''}${gT>0?`<div class="flex justify-between text-xs"><span class="font-bold text-slate-600 dark:text-slate-300">🔥 Газ</span><span class="font-black">${fmt.format(gT)} ₴ (${Math.round(gT/total*100)}%)</span></div>`:''}${cT>0?`<div class="flex justify-between text-xs"><span class="font-bold text-slate-600 dark:text-slate-300">📦 Інше</span><span class="font-black">${fmt.format(cT)} ₴ (${Math.round(cT/total*100)}%)</span></div>`:''}</div></div><div class="grid grid-cols-2 gap-3"><div class="bg-brand-light p-3 rounded-xl text-center border border-brand-border"><p class="text-[9px] font-bold text-brand uppercase">Оплачено</p><p class="text-lg font-black text-brand">${paid}/${yr.length}</p></div><div class="bg-orange-50 dark:bg-orange-500/10 p-3 rounded-xl text-center border border-orange-100 dark:border-orange-500/20"><p class="text-[9px] font-bold text-orange-500 uppercase">Серія</p><p class="text-lg font-black text-orange-500">${streak} 🔥</p></div></div>`;
  if($('yearReportContent'))$('yearReportContent').innerHTML=html;
  $('yearReportModal')?.classList.remove('hidden');
  haptic('success');
}
async function shareYearReport(){const year=new Date().getFullYear(),yr=records.filter(r=>r.month.startsWith(String(year)));if(!yr.length)return;const total=yr.reduce((s,r)=>s+r.total,0),avg=total/yr.length,streak=getStreak(records);let t=`📊 Річний звіт ${year}\n📍 ${$('currentAddressDisplay')?.innerText||''}\n═══════════════\n💰 Всього: ${fmt.format(total)} ₴\n📈 Середній: ${fmt.format(avg)} ₴/міс\n📅 Записів: ${yr.length}\n🔥 Серія: ${streak} міс.\n═══════════════\nКомуналка PWA`;if(navigator.share){try{await navigator.share({text:t});return;}catch(e){}}try{await navigator.clipboard.writeText(t);showToast("Скопійовано!","📋");}catch(e){prompt(":",t);}}
$('yearReportShareBtn')?.addEventListener('click',shareYearReport);
$('yearReportCloseBtn')?.addEventListener('click',()=>$('yearReportModal')?.classList.add('hidden'));

// =================== PWA ===================
let deferredPrompt;
let pendingServiceWorker=null;
let isRefreshingAfterUpdate=false;
window.addEventListener('beforeinstallprompt',(e)=>{e.preventDefault();deferredPrompt=e;$('pwaInstallBlock')?.classList.remove('hidden');});
$('installPwaBtn')?.addEventListener('click',async()=>{if(!deferredPrompt){showInstallGuide();return;}deferredPrompt.prompt();const{outcome}=await deferredPrompt.userChoice;if(outcome==='accepted')$('pwaInstallBlock')?.classList.add('hidden');deferredPrompt=null;});

// =================== PUSH ===================
let pushClient=null,pushClientContext=null;
let pushDeliveryInfo=null;
function notificationContext(){const store=activeStore,owner=sessionLogin,token=sessionToken;return()=>Boolean(store&&store===activeStore&&owner===sessionLogin&&token===sessionToken&&!isGuest);}
function deliveryAttemptLabel(info){
  if(!info?.lastAttemptAt)return '';
  const date=new Date(info.lastAttemptAt).toLocaleString('uk-UA',{timeZone:'Europe/Kyiv',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}),ok=info.lastStatus>=200&&info.lastStatus<300;
  return ` Остання спроба ${date}: ${ok?'прийнято каналом доставки':'помилка, повторимо автоматично'}.`;
}
const reminderDayLabel=value=>/^\d{4}-\d{2}-\d{2}$/.test(String(value||''))?new Date(value+'T12:00:00Z').toLocaleDateString('uk-UA',{day:'numeric',month:'long',timeZone:'UTC'}):'';
function renderPushState(state,details=null){
  pushConnectionState=state;if(details)pushDeliveryInfo=details;
  const time=KomunalkaReminders.notificationTime(activeSettings),messages={unsupported:'На iPhone додайте застосунок на початковий екран і відкрийте звідти.',unconfigured:'Push ще не налаштований на сервері. Нагадування в застосунку працюють.',denied:'Push заблокований у налаштуваннях браузера.',available:'Увімкніть Push, щоб отримувати нагадування після закриття застосунку.',connecting:'Підключаємо цей пристрій…',enabled:`Підключено · сповіщення о ${time} за Києвом.`,error:'Підключення не підтверджено. Перевірте мережу й повторіть.'};
  const last=state==='enabled'&&reminderDayLabel(pushDeliveryInfo?.lastReminderDay)?` Останнє успішне нагадування: ${reminderDayLabel(pushDeliveryInfo.lastReminderDay)}.`:'';
  const status=$('pushStatus');if(status){status.classList.remove('hidden');status.textContent=messages[state]+last+deliveryAttemptLabel(pushDeliveryInfo);}
  const button=$('enablePushBtn');if(button){button.classList.toggle('hidden',!['available','connecting','error'].includes(state));button.disabled=state==='connecting';}
  $('disablePushBtn')?.classList.toggle('hidden',state!=='enabled');
  $('testPushBtn')?.classList.toggle('hidden',state!=='enabled');
  $('pushChannelDot')?.classList.toggle('is-connected',state==='enabled');
  $('pushChannelDot')?.classList.toggle('is-error',['denied','error'].includes(state));
  renderReminderOverview();
}
async function pushRegistration(){
  const reg=await navigator.serviceWorker.getRegistration();if(!reg?.active||!reg.pushManager)throw new Error('PUSH_NOT_READY');return reg;
}
async function initPush(){
  if(isGuest||!activeStore)return;
  if(!('Notification'in window)||!('serviceWorker'in navigator)||!('PushManager'in window)){renderPushState('unsupported');return;}
  if(!pushClient||!pushClientContext?.()){
    const current=notificationContext();pushClientContext=current;pushDeliveryInfo=null;
    const requireCurrent=()=>{if(!current())throw new Error('ACCOUNT_CHANGED');};
    pushClient=KomunalkaPush.create({
      request:async(action,data={})=>{requireCurrent();const response=action==='config'?await fetch(WORKER_URL+'?push-config=1',{cache:'no-store'}):await secureFetch('POST',{}, {action:'push_'+action,...data});const result=await response.json();requireCurrent();if(!response.ok||!result.success)throw new Error(result.error||'PUSH_REQUEST_FAILED');return result;},
      registration:async()=>{requireCurrent();const registration=await pushRegistration();requireCurrent();return registration;},permission:{current:()=>Notification.permission,ask:()=>{requireCurrent();return Notification.requestPermission();}},
      subscribeOptions:key=>({userVisibleOnly:true,applicationServerKey:Uint8Array.from(atob(key.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-key.length%4)%4)),c=>c.charCodeAt(0))}),report:(state,details)=>{if(current())renderPushState(state,details);}
    });
  }
  await pushClient.inspect();
}
$('enablePushBtn')?.addEventListener('click',async()=>{const client=pushClient,current=notificationContext(),owner=sessionLogin;if(client&&await client.enable()&&current()&&client===pushClient)localStorage.setItem('k_push_owner',owner);});
$('disablePushBtn')?.addEventListener('click',async()=>{const client=pushClient,current=notificationContext();if(client&&await client.disable()&&current()&&client===pushClient)localStorage.removeItem('k_push_owner');});
function renderReminderTestOptions(){
  const panel=$('reminderTestOptions'), select=$('reminderTestService');
  if(!panel||!select)return;
  const services=KomunalkaReminders.schedule(currentAddressSnapshot(),activeSettings)
    .filter(item=>item.active&&item.enabled&&['water','electro','gas'].includes(item.id));
  const push=pushConnectionState==='enabled',telegram=telegramConnectionState==='connected';
  panel.hidden=!services.length||(!push&&!telegram)||isGuest;
  $('testPushRouteBtn').classList.toggle('hidden',!push);
  $('testTelegramRouteBtn').classList.toggle('hidden',!telegram);
  if(select.options.length!==services.length||services.some(({id,label},index)=>select.options[index].value!==id||select.options[index].text!==label)){
    const previous=select.value;
    select.replaceChildren(...services.map(({id,label})=>new Option(label,id)));
    if(services.some(item=>item.id===previous))select.value=previous;
  }
  const month=$('reminderTestMonth');
  if(!month.value)month.value=getMonthKey();
}

async function sendNotificationTest(channel,withRoute){
  const push=channel==='push', status=$(channel+(withRoute?'Route':'')+'TestStatus');
  const buttons=(push?['testPushBtn','testPushRouteBtn']:['testTelegramBtn','testTelegramRouteBtn']).map($);
  if(buttons.some(button=>button.disabled))return;
  const current=notificationContext();
  const target=withRoute?{addressId:String(currentAddressId||'default'),id:$('reminderTestService').value,cycle:$('reminderTestMonth').value}:undefined;
  status.classList.remove('hidden');
  if(target&&(!target.id||!/^\d{4}-(0[1-9]|1[0-2])$/.test(target.cycle))){
    status.textContent='Оберіть послугу й місяць для переходу.';
    return;
  }
  buttons.forEach(button=>button.disabled=true);
  status.textContent='Надсилаємо тест…';
  try{
    let endpoint;
    if(push){
      const reg=await pushRegistration(),subscription=await reg.pushManager.getSubscription();
      if(!subscription)throw new Error('PUSH_NOT_CONNECTED');
      endpoint=subscription.endpoint;
    }
    if(!current())return;
    const response=await secureFetch('POST',{}, {action:push?'push_test':'telegram_test',endpoint,target}),result=await response.json();
    if(!current())return;
    if(!response.ok||!result.success)throw new Error(result.error);
    if(push)pushDeliveryInfo={...pushDeliveryInfo,lastTestAt:result.sentAt};
    const accepted=push?'Push-сервіс прийняв тест.':'Telegram прийняв тест.';
    status.textContent=accepted+(withRoute?(push?' Натисніть сповіщення на цьому пристрої.':' Відкрийте посилання у своєму чаті.'):(push?' Перевірте сповіщення на цьому пристрої.':' Перевірте свій чат.'));
  }catch(error){
    if(!current())return;
    const messages={
      TEST_RATE_LIMITED:'Повторний тест для цього каналу доступний через хвилину.',
      PUSH_NOT_CONNECTED:'Підключення пристрою застаріло. Увімкніть сповіщення знову.',
      TELEGRAM_NOT_CONNECTED:'Чат більше не підключений. Підключіть Telegram знову.',
      INVALID_TEST_TARGET:'Послуга або адреса ще недоступна на сервері. Перевірте синхронізацію й повторіть.'
    };
    status.textContent=messages[error.message]||'Не вдалося надіслати тест. Перевірте мережу й повторіть.';
  }finally{if(current())buttons.forEach(button=>button.disabled=false);}
}
$('testPushBtn')?.addEventListener('click',()=>sendNotificationTest('push',false));
$('testPushRouteBtn')?.addEventListener('click',()=>sendNotificationTest('push',true));
$('testTelegramBtn')?.addEventListener('click',()=>sendNotificationTest('telegram',false));
$('testTelegramRouteBtn')?.addEventListener('click',()=>sendNotificationTest('telegram',true));
async function detachPush(){
  if(!('serviceWorker'in navigator))return true;
  try{const reg=await navigator.serviceWorker.getRegistration(),sub=await reg?.pushManager?.getSubscription();if(sub){try{await secureFetch('POST',{}, {action:'push_unsubscribe',endpoint:sub.endpoint});}catch{}if(!await sub.unsubscribe())return false;}localStorage.removeItem('k_push_owner');return true;}catch{return false;}
}
let telegramCheck=0;
async function refreshTelegramState(){
  if(isGuest||!activeStore)return;
  const check=++telegramCheck,status=$('telegramStatus'),current=notificationContext();
  try{
    const response=await secureFetch('POST',{}, {action:'telegram_status'}),result=await response.json();
    if(check!==telegramCheck||!current())return;
    if(!response.ok||!result.success)throw new Error(result.error||'TELEGRAM_STATUS_FAILED');
    telegramConnectionState=result.connected?'connected':'disconnected';
    const last=reminderDayLabel(result.lastReminderDay);
    status.textContent=!result.available?'Telegram-бот ще не налаштований на сервері.':result.connected?`Підключено до приватного чату.${last?' Останнє успішне нагадування: '+last+'.':''}`:'Не підключено. Відкрийте бота й натисніть Start після створення посилання.';
    if($('telegramAccessOption'))$('telegramAccessOption').hidden=!result.available||result.connected;
    if(result.connected)status.textContent+=deliveryAttemptLabel(result)+(result.access?' Команди бота · /menu.':' Лише нагадування. Для команд від’єднайте й підключіть Telegram з доступом до рахунків.');
    $('telegramConnect').classList.toggle('hidden',!result.available||result.connected);
    $('telegramDisconnect').classList.toggle('hidden',!result.connected);
    $('testTelegramBtn').classList.toggle('hidden',!result.connected);$('telegramChannelDot')?.classList.toggle('is-connected',result.connected);$('telegramChannelDot')?.classList.remove('is-error');renderReminderOverview();
  }catch{if(check!==telegramCheck||!current())return;telegramConnectionState='unknown';status.textContent='Стан Telegram не вдалося перевірити. Перевірте мережу й відкрийте розділ ще раз.';$('testTelegramBtn').classList.add('hidden');$('telegramChannelDot')?.classList.remove('is-connected');$('telegramChannelDot')?.classList.add('is-error');renderReminderOverview();}
}
$('telegramConnect')?.addEventListener('click',async()=>{
  const button=$('telegramConnect'),status=$('telegramStatus'),current=notificationContext();button.disabled=true;status.textContent='Створюємо приватне посилання…';
  try{
    const response=await secureFetch('POST',{}, {action:'telegram_begin',botAccess:$('telegramBotAccess')?.checked===true}),result=await response.json();
    if(!current())return;
    if(!response.ok||!result.success)throw new Error(result.error||'TELEGRAM_CONNECT_FAILED');
    if(!/^https:\/\/t\.me\/[A-Za-z0-9_]+\?start=[a-f0-9]{32}$/.test(result.url))throw new Error('INVALID_TELEGRAM_LINK');
    status.textContent='Посилання готове. У боті натисніть Start, потім поверніться сюди.';
    const link=$('telegramOpenLink');link.href=result.url;link.classList.remove('hidden');
    window.open(result.url,'_blank','noopener,noreferrer');
  }catch(error){if(current())status.textContent=error.message==='TELEGRAM_WEBHOOK_CONFLICT'?'Цей бот уже використовує інший сервіс. Потрібен окремий бот для Комуналки.':'Не вдалося підключити Telegram. Перевірте мережу й повторіть.';}
  finally{if(current())button.disabled=false;}
});
$('telegramDisconnect')?.addEventListener('click',async()=>{
  const button=$('telegramDisconnect'),current=notificationContext();button.disabled=true;
  try{const response=await secureFetch('POST',{}, {action:'telegram_unlink'}),result=await response.json();if(!current())return;if(!response.ok||!result.success)throw new Error('UNLINK_FAILED');await refreshTelegramState();if(current())showToast('Telegram відключено','✓');}
  catch{if(current())$('telegramStatus').textContent='Не вдалося відключити. Перевірте мережу й повторіть.';}
  finally{if(current())button.disabled=false;}
});
window.addEventListener('focus',()=>{if(!$('settings-reminders')?.classList.contains('hidden'))void refreshTelegramState();});
setTimeout(initPush,1000);
window.addEventListener('online',initPush);

// =================== SHARE APP ===================
$('shareAppBtn')?.addEventListener('click',async()=>{const text='🏠 Комуналка — розумний облік комунальних платежів.\nВода, світло, газ — все в одному додатку. Безкоштовно!\n\nhttps://mykomunalka.pp.ua/';if(navigator.share){try{await navigator.share({text,url:APP_PUBLIC_URL});return;}catch(e){}}try{await navigator.clipboard.writeText(text);showToast('Посилання скопійовано!','📋');}catch(e){prompt('Скопіюйте:',text);}});

// =================== LOGOUT ===================
$('deleteAccountBtn')?.addEventListener('click',()=>{const dialog=$('deleteAccountDialog');if(!dialog)return;$('deleteAccountConfirm').value='';$('deleteAccountPassword').value='';$('deleteAccountLoginHint').textContent=sessionLogin;$('deleteAccountPasswordWrap')?.classList.toggle('hidden',!accountHasPassword);$('deleteAccountError')?.classList.add('hidden');if(typeof dialog.showModal==='function')dialog.showModal();else dialog.setAttribute('open','');});
$('deleteAccountCancel')?.addEventListener('click',()=>{const dialog=$('deleteAccountDialog');if(typeof dialog?.close==='function')dialog.close();else dialog?.removeAttribute('open');});
$('deleteAccountForm')?.addEventListener('submit',async event=>{event.preventDefault();const error=$('deleteAccountError'),button=$('deleteAccountConfirmBtn');error?.classList.add('hidden');if($('deleteAccountConfirm')?.value.trim().toLowerCase()!==String(sessionLogin||'').toLowerCase()){error.textContent='Введіть свій логін точно так, як показано в акаунті.';error.classList.remove('hidden');return;}button.disabled=true;button.textContent='Видалення…';const deletingOwner=sessionLogin;let serverDeleted=false;try{const response=await secureFetch('POST',{}, {action:'delete_account',confirmation:$('deleteAccountConfirm').value.trim(),password:$('deleteAccountPassword')?.value||''}),result=await response.json();if(!response.ok||!result.success)throw new Error(result.error||'DELETE_FAILED');serverDeleted=true;const owner=encodeURIComponent(deletingOwner),prefix=`komynalka_account_v1:${owner}`;for(const key of Object.keys(localStorage))if(key===prefix||key.startsWith(prefix+':')||key===`${DEVICE_META_PREFIX}:${owner}`||['k_ai_history_v2:','k_ai_consent_v1:','k_ai_context_v1:'].some(p=>key===p+owner))localStorage.removeItem(key);if(localStorage.getItem('k_ai_history_migrated_v2')===deletingOwner)localStorage.removeItem('k_ai_history');if(deletingOwner!==sessionLogin)return;window.komunalkaAI?.cancel();activeStore=null;activeDrain=null;draftContext=null;if(googleUser){try{await firebase.auth().signOut();}catch{}}['k_login','k_passHash','k_session','k_uid','k_display_name'].forEach(key=>localStorage.removeItem(key));location.href=window.location.pathname;}
  catch(err){error.textContent=serverDeleted?'Акаунт видалено на сервері. Локальне очищення не завершилося — закрийте вкладку й приберіть дані цього сайту на пристрої.':err.message==='WRONG_PASSWORD'?'Неправильний поточний пароль.':'Не вдалося видалити акаунт. Дані не змінено.';error.classList.remove('hidden');button.disabled=false;button.textContent='Видалити назавжди';}});
async function logout(){
  if(isGuest){window.location.href=window.location.pathname;return;}
  if(confirm('Вийти? Локальний бекап і налаштування залишаться на пристрої.')){
    if(!saveDraft()||!saveToLocal())return;
    if(!await detachPush()){showToast('Не вдалося вимкнути сповіщення. Повторіть вихід.','⚠️');return;}
    try{await secureFetch('POST',{}, {action:'auth_logout'});}catch{}
    window.komunalkaAI?.cancel();['k_login','k_passHash','k_session','k_uid','k_display_name'].forEach(key=>localStorage.removeItem(key));
    if(googleUser){try{await firebase.auth().signOut();}catch(e){}}
    location.reload();
  }
}
$('logoutBtn')?.addEventListener('click',logout);

// =================== SHARE ADDRESS ===================
$('shareAddressBtn')?.addEventListener('click',shareAddress);
$('createManagedShareBtn')?.addEventListener('click',shareAddress);
async function loadShares(){
  const list=$('shareLinksList');if(!list||isGuest)return;if(!navigator.onLine){list.innerHTML='<p class="text-xs text-slate-400">Активні посилання можна перевірити після підключення до інтернету.</p>';return;}
  try{const response=await secureFetch('POST',{}, {action:'share_list'}),result=await response.json();if(!response.ok||!result.success)throw new Error();const shares=result.shares||[];if(!shares.length){list.innerHTML='<p class="text-xs text-slate-400">Активних посилань немає.</p>';return;}list.innerHTML=shares.sort((a,b)=>b.createdAt-a.createdAt).map(item=>{const address=addresses.find(a=>String(a.id)===String(item.addressId));return `<div class="share-link-row"><span><strong>${escapeHtml(address?.name||'Адреса')}</strong><small>до ${new Date(item.expiresAt).toLocaleDateString('uk-UA')}</small></span><button type="button" data-share-revoke="${escapeAttr(item.id)}">Відкликати</button></div>`;}).join('');}
  catch{list.innerHTML='<p class="text-xs text-red-500">Не вдалося отримати список. Спробуйте ще раз.</p>';}
}
$('shareLinksList')?.addEventListener('click',async event=>{const button=event.target.closest('[data-share-revoke]');if(!button)return;if(!await showAppConfirm('Після відкликання це посилання більше не відкриє дані.',{title:'Відкликати доступ?',confirmLabel:'Відкликати',danger:true}))return;button.disabled=true;try{const response=await secureFetch('POST',{}, {action:'share_revoke',id:button.dataset.shareRevoke}),result=await response.json();if(!response.ok||!result.success)throw new Error();await loadShares();showToast('Доступ відкликано','✓');}catch{button.disabled=false;showToast('Не вдалося відкликати','❌');}});
async function shareAddress(){
  if(!sessionLogin&&!localStorage.getItem('k_uid')){showToast('Спочатку увійдіть','⚠️');return;}
  const btn=$('shareAddressBtn');if(btn)btn.style.opacity='0.6';
  showToast('Генерую посилання...','⏳');
  try{
    const days=Number($('shareExpiryDays')?.value)||30,res=await secureFetch('POST',{},{action:'generate_share',addressId:currentAddressId,days}),data=await res.json();
    if(btn)btn.style.opacity='1';
    if(!data.success||!data.shareToken){showToast(data.error||'Помилка','❌');return;}
    const shareUrl=`${window.location.origin}${window.location.pathname}?share=${data.shareToken}`,addrName=addresses.find(a=>String(a.id)===String(currentAddressId))?.name||'Мій дім';
    await loadShares();if(navigator.share){try{await navigator.share({title:'Комуналка',text:`Перегляд за "${addrName}" до ${new Date(data.expiresAt).toLocaleDateString('uk-UA')}`,url:shareUrl});showToast('Надіслано!','✅');return;}catch(e){if(e.name==='AbortError')return;}}
    try{await navigator.clipboard.writeText(shareUrl);showToast('Посилання скопійовано!','📋');}catch(e){await showCopyDialog('Скопіюйте гостьове посилання',shareUrl);}
  }catch(e){if(btn)btn.style.opacity='1';showToast('Помилка мережі','❌');}
}

// =================== ANALYTICS ===================
function renderAnalytics(){
  if(window.KomunalkaAnalytics){window.KomunalkaAnalytics.render();return;}
  void loadOptionalModule('analytics').then(()=>{
    if($('tabAnalytics')?.classList.contains('tab-active'))window.KomunalkaAnalytics.render();
  }).catch(()=>showToast('Не вдалося відкрити аналітику. Спробуйте ще раз.','⚠️'));
}

// =================== INIT APP UI ===================
function initAppUI(){
  $('authScreen')?.classList.add('hidden');
  $('appScreen')?.classList.remove('hidden');
  $('appScreen')?.classList.add('flex');
  applyLiquidGlassLevel(currentLiquidGlass);
  if($('tWater'))         $('tWater').value        =tariffs.water;
  if($('tHotWater'))      $('tHotWater').value      =tariffs.hotWater;
  if($('tElectroBase'))   $('tElectroBase').value   =tariffs.electroBase;
  if($('tElectroWinter')) $('tElectroWinter').value =tariffs.electroWinter;
  if($('tGas'))           $('tGas').value           =tariffs.gas;
  if($('budgetInput')){
    const input=$('budgetInput');
    input.min='0';input.step='0.01';input.max='999999999';input.disabled=!canEditData();
    input.value=addressPlan().base||'';
    input.previousElementSibling.textContent='Базовий бюджет цієї адреси · ₴/міс';
    input.setAttribute('aria-label','Базовий бюджет цієї адреси, гривень на місяць');
  }
  if($('accountLoginDisplay'))$('accountLoginDisplay').textContent=sessionLogin||'—';
  if($('accountPasswordStatus'))$('accountPasswordStatus').textContent=accountHasPassword?'Змінити пароль':'Створити пароль';
  updateGoogleButton();
  updateDisplayName();
  renderTariffPresets();
  applyPreferences();
  renderCalcCustomServices();
  setPaymentInputsFromRecord(null);
  fillPreviousReadings();
  const currentTab=window.location.hash==='#calc'&&!isGuest?'tabCalc':(document.querySelector('.tab-active')?.id||'tabDashboard');
  switchTab(currentTab);
  calculatePreview();
  updateSmartBadges();
  renderDashboard();
  launchTabFromLocation();
  renderDataHealth();
  initPush();

  const vis=readingInputIds.map(id=>$(id)).filter(el=>el&&el.offsetParent!==null);
  vis.forEach((input,idx,arr)=>{input.addEventListener('keydown',(e)=>{if(e.key==='Enter'){e.preventDefault();const next=arr[idx+1];if(next)next.focus();else $('submitFormBtn')?.focus();}});});

  // AI is initialized only when requested; its assets remain available offline.
  if(!isGuest)$('aiFabBtn')?.classList.remove('hidden');
}

// =================== GUEST / AUTO-LOGIN ===================
if(urlShareToken){
  isGuest=true;
  $('authScreen')?.classList.add('hidden');
  $('appScreen')?.classList.remove('hidden');
  $('appScreen')?.classList.add('flex');
  if($('btnTabSettings'))      $('btnTabSettings').style.display      ='none';
  if($('addressHeaderTrigger'))$('addressHeaderTrigger').style.pointerEvents='none';
  if($('addressArrowIcon'))    $('addressArrowIcon').style.display    ='none';
  if($('aiFabBtn'))            $('aiFabBtn').style.display            ='none';
  showToast('Завантажую доступ...','⏳');
  fetch(`${WORKER_URL}?share=${urlShareToken}`,{cache:"no-store"})
    .then(r=>r.json())
    .then(data=>{if(data.success){const normalized=normalizeImportData(data.data);addresses=normalized?.addresses||data.data.addresses;currentAddressId=normalized?.currentAddressId||data.data.currentAddressId;loadCurrentAddress();showToast('Гостьовий доступ відкрито','✅');}else showActionToast('Посилання недійсне','На вхід',()=>{window.location.href=window.location.pathname;},'⚠️');})
    .catch(()=>showActionToast('Не вдалося завантажити','Повторити',()=>window.location.reload(),'❌'));
} else {
  void restoreAccountSession();
}
async function restoreAccountSession(){
  if(await recoverGoogleRedirect())return;
  const uid=localStorage.getItem('k_uid');
  if(!navigator.onLine&&initialDeviceLogin){
    restoreCachedAccount(initialDeviceLogin,uid);
  }else if(uid){
    const unsubscribe=firebase.auth().onAuthStateChanged(user=>{unsubscribe();if(user&&user.uid===uid){googleUser=user;performLogin(null,null,false,uid,true);}else{if($('authError')){$('authError').textContent='Увійдіть через Google, щоб відкрити свої дані.';$('authError').classList.remove('hidden');}}});
  }else if(sessionLogin&&(sessionToken||sessionPass))performLogin(sessionLogin,sessionPass,true,null,true);
}

$('mode-light')?.addEventListener('click',()=>setThemeMode('light'));
$('mode-auto')?.addEventListener('click', ()=>setThemeMode('auto'));
$('mode-dark')?.addEventListener('click', ()=>setThemeMode('dark'));
$('liquidGlassRange')?.addEventListener('input',(e)=>applyLiquidGlassLevel(e.target.value));
$('liquidGlassRange')?.addEventListener('change',(e)=>{localStorage.setItem('liquidGlassLevel',String(currentLiquidGlass));showToast(`Скло: ${currentLiquidGlass}%`,'✨');});

// =================== RESIZE ===================
let resizeTimeout;
window.addEventListener('resize',()=>{clearTimeout(resizeTimeout);resizeTimeout=setTimeout(()=>{[dashChart,historyChart,serviceChart,donutChart].forEach(chart=>{if(chart&&chart.canvas){chart.setupCanvas();if(chart.width)chart.render();}});},250);});

// =================== LAZY CHARTS ===================
const chartObserver=new IntersectionObserver(entries=>{entries.forEach(entry=>{if(!entry.isIntersecting)return;const id=entry.target.id;if(id==='dashChartCanvas'   &&dashChart)   {dashChart.setupCanvas();   dashChart.render();}if(id==='donutCanvas'       &&donutChart)  {donutChart.setupCanvas();  donutChart.render();}if(id==='historyChartCanvas'&&historyChart){historyChart.setupCanvas();historyChart.render();}if(id==='serviceChartCanvas'&&serviceChart){serviceChart.setupCanvas();serviceChart.render();}});},{threshold:0.1});
['dashChartCanvas','donutCanvas','historyChartCanvas','serviceChartCanvas'].forEach(id=>{const el=$(id);if(el)chartObserver.observe(el);});

// =================== SW UPDATE ===================
let updateRegistration=null,updateManager=null;
async function registerServiceWorker(){
  if(!('serviceWorker' in navigator))return;
  try{
    let existingController=navigator.serviceWorker.controller;
    const registration=await navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'});updateRegistration=registration;
    // First activation may finish while register() is awaiting its result.
    existingController=navigator.serviceWorker.controller;
    updateManager=KomunalkaUpdates.create({controller:()=>navigator.serviceWorker.controller,onReady:worker=>{pendingServiceWorker=worker;showUpdateBanner();},onClear:()=>{pendingServiceWorker=null;$('updateBanner')?.remove();}});
    const check=()=>updateManager.check(registration);
    registration.addEventListener('updatefound',()=>{const next=registration.installing;if(next)next.addEventListener('statechange',()=>{if(next.state==='installed'||next.state==='redundant')check();});});
    navigator.serviceWorker.addEventListener('controllerchange',()=>{
      const nextController=navigator.serviceWorker.controller;
      const shouldReload=isRefreshingAfterUpdate||Boolean(existingController&&existingController!==nextController);
      existingController=nextController;
      updateManager.clear();if(!shouldReload)return;
      if(!saveDraft()||(activeStore&&(syncCurrentAddress(),!saveToLocal())))return;window.location.reload();
    });
    await check();initPush();
    let lastUpdateCheck=0;
    const refreshRelease=()=>{
      if(!navigator.onLine){check();return;}
      const now=Date.now();if(now-lastUpdateCheck<60000){check();return;}
      lastUpdateCheck=now;registration.update().then(check).catch(()=>check());
    };
    refreshRelease();
    setInterval(refreshRelease,1800000);
    window.addEventListener('online',refreshRelease);
    document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){refreshRelease();checkReminders();}});
  }catch(e){console.error('SW:',e);}
}
window.addEventListener('load',registerServiceWorker);
function showUpdateBanner(){
  if(!pendingServiceWorker||pendingServiceWorker.state!=='installed'||$('updateBanner'))return;
  const banner=document.createElement('div');banner.id='updateBanner';banner.className='fixed bottom-24 left-4 right-4 z-[900] bg-slate-900 dark:bg-white text-white dark:text-slate-900 px-5 py-4 rounded-2xl flex items-center justify-between shadow-2xl max-w-md mx-auto';
  banner.innerHTML='<div><p class="text-sm font-bold">Доступна нова версія</p><p class="text-xs opacity-70">Чернетки збережуться під час оновлення</p></div><button id="applyUpdateBtn" type="button" class="px-4 py-2 bg-brand text-white rounded-xl">Оновити</button>';
  document.body.appendChild(banner);
  $('applyUpdateBtn').addEventListener('click',async()=>{
    const button=$('applyUpdateBtn');button.disabled=true;
    try{
      if(!await updateManager.check(updateRegistration))return;
      if(!saveDraft()||(activeStore&&(syncCurrentAddress(),!saveToLocal())))return;
      const waiting=updateManager.current();if(!waiting||waiting.state!=='installed')return;
      waiting.postMessage({type:'SKIP_WAITING'});isRefreshingAfterUpdate=true;
    }catch{showToast('Не вдалося застосувати оновлення. Спробуйте ще раз.','⚠️');}
    finally{button.disabled=false;}
  });
}

// =================== HISTORICAL RECORD EDITING ===================
function editRecordById(id){
  if(!requireEdit('У режимі перегляду не можна редагувати записи')||!saveDraft())return;
  const rec=records.find(r=>String(r.id)===String(id));if(!rec)return;
  $('monthInput').value=rec.month;fillPreviousReadings();showEditingBanner(rec.month);switchTab('tabCalc');calculatePreview();updateSmartBadges();
}

function showEditingBanner(month) {
  const existing = $('editingBanner');
  if (existing) existing.remove();
  const mLabel = new Date(month + '-01').toLocaleString('uk-UA', {month:'long', year:'numeric'});
  const banner = document.createElement('div');
  banner.id = 'editingBanner';
  banner.className = 'mx-auto max-w-md px-5 mb-2';
  banner.innerHTML = `<div class="bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 rounded-2xl px-4 py-3 flex items-center justify-between gap-3">
    <div class="flex items-center gap-2.5">
      <span class="text-base">✏️</span>
      <div>
        <p class="text-xs font-black text-amber-700 dark:text-amber-400">Редагування: ${escapeHtml(mLabel)}</p>
        <p class="text-[10px] text-amber-600/70 dark:text-amber-500/70">Незмінені суми збережуться. Нові показники — за тарифами запису.</p>
      </div>
    </div>
    <button type="button" class="editing-banner-close w-7 h-7 rounded-lg bg-amber-100 dark:bg-amber-500/20 text-amber-600 flex items-center justify-center text-xs active:scale-90" aria-label="Закрити повідомлення про редагування">✕</button>
  </div>`;
  banner.querySelector('.editing-banner-close')?.addEventListener('click',()=>banner.remove());
  const calcTab = $('tabCalc');
  if (calcTab) calcTab.insertBefore(banner, calcTab.firstChild);
}

// =================== CUSTOM REMINDERS ===================
function getCustomReminders(){return KomunalkaReminders.schedule({prefs},activeSettings);}
function saveCustomReminders(reminders){
  for(const [id,key] of [['water','Water'],['electro','Electro'],['gas','Gas']]){const rem=reminders.find(r=>r.id===id&&!r.deleted);if(rem){prefs[`rem${key}Start`]=rem.startDay;prefs[`rem${key}End`]=rem.endDay;if($('rem'+key+'Start'))$('rem'+key+'Start').value=rem.startDay;if($('rem'+key+'End'))$('rem'+key+'End').value=rem.endDay;}}
  let saved=[];try{saved=JSON.parse(accountStorage.getItem(CUSTOM_REMINDERS_KEY)||'[]');}catch{}
  const deleted=Array.isArray(saved)?saved.filter(r=>r?.deleted&&!reminders.some(item=>item.id===r.id)):[];
  accountStorage.setItem(CUSTOM_REMINDERS_KEY,JSON.stringify([...deleted,...reminders]));checkReminders();
}

function renderCustomReminders() {
  const container = $('customRemindersList');
  if (!container) return;
  const reminders = getCustomReminders();
  container.innerHTML = reminders.map((rem, idx) => `
    <div class="reminder-card" data-rem-id="${escapeAttr(rem.id)}">
      <div class="reminder-heading">
        <input type="text" value="${escapeAttr(rem.emoji)}" aria-label="Значок нагадування" data-rem-idx="${idx}" data-rem-field="emoji" class="rem-field reminder-emoji">
        <input type="text" value="${escapeAttr(rem.label)}" aria-label="Назва нагадування" data-rem-idx="${idx}" data-rem-field="label" class="rem-field">
        <label class="reminder-toggle" title="Увімкнути нагадування">
          <input type="checkbox" ${rem.active ? 'checked' : ''} aria-label="Увімкнути нагадування ${escapeAttr(rem.label)}" data-rem-idx="${idx}" data-rem-field="active" class="rem-field">
        </label>
      </div>
      <div class="reminder-period">
        <label>З числа<input type="number" value="${rem.startDay}" min="1" max="31" inputmode="numeric" data-rem-idx="${idx}" data-rem-field="startDay" class="rem-field"></label>
        <label>По число<input type="number" value="${rem.endDay}" min="1" max="31" inputmode="numeric" data-rem-idx="${idx}" data-rem-field="endDay" class="rem-field"></label>
        <button type="button" class="rem-del" aria-label="Видалити нагадування ${escapeAttr(rem.label)}" title="Видалити нагадування" data-rem-idx="${idx}"><i class="fa-solid fa-trash" aria-hidden="true"></i></button>
      </div>
    </div>
  `).join('');

  container.querySelectorAll('.rem-field').forEach(input => {
    input.addEventListener('change', () => {
      const reminders = getCustomReminders();
      const idx = parseInt(input.dataset.remIdx);
      const field = input.dataset.remField;
      if (field === 'active') reminders[idx][field] = input.checked;
      else if (field === 'startDay' || field === 'endDay') {reminders[idx][field] = Math.max(1,Math.min(31,parseInt(input.value)||1));input.value=reminders[idx][field];}
      else reminders[idx][field] = input.value;
      saveCustomReminders(reminders);
    });
  });
  container.querySelectorAll('.rem-del').forEach(btn => {
    btn.addEventListener('click', () => {
      const reminders = getCustomReminders();
      const [removed]=reminders.splice(parseInt(btn.dataset.remIdx),1);
      if(['water','electro','gas'].includes(removed.id))reminders.push({...removed,deleted:true,active:false});
      saveCustomReminders(reminders);
      renderCustomReminders();
      showToast('Нагадування видалено', '🗑');
    });
  });
}

$('addCustomReminderBtn')?.addEventListener('click', () => {
  const reminders = getCustomReminders();
  reminders.push({ id: 'rem_' + Date.now(), emoji: '🔔', label: 'Моє нагадування', startDay: 1, endDay: 5, active: true, deletable: true });
  saveCustomReminders(reminders);
  renderCustomReminders();
  showToast('Нагадування додано', '🔔');
});

function checkRemindersExtended(){
  const due=currentReminderItems();$('reminderBanner')?.classList.toggle('hidden',!due.length);
  if($('reminderText'))$('reminderText').textContent='Передайте: '+due.map(rem=>`${rem.emoji||'🔔'} ${rem.label}`).join(', ');
}

// =================== COMMUNITY TARIFF PRESETS ===================
let cloudCommunityTariffsCache = [];
const TARIFF_SERVICE_LABELS = { all: 'Усі послуги', water: 'Вода', hotWater: 'Гаряча вода', electro: 'Світло', gas: 'Газ' };

function getCommunityTariffs() {
  try {
    const raw = accountStorage.getItem(COMMUNITY_TARIFF_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter(item => item?.id && item?.name && item?.tariffs) : [];
    }
  } catch(e) {}
  return [];
}

function getCommunityTariffMetadata() {
  return {
    city: String($('communityTariffCity')?.value || '').trim().slice(0, 40),
    region: String($('communityTariffRegion')?.value || '').trim().slice(0, 40),
    serviceType: String($('communityTariffService')?.value || 'all'),
  };
}

function getCurrentTariffFormData() {
  const num = (id, fallback) => {
    const value = parseFloat($(id)?.value);
    return Number.isFinite(value) && value >= 0 ? value : fallback;
  };
  return {
    water:         num('tWater', defaultTariffs.water),
    hotWater:      num('tHotWater', defaultTariffs.hotWater),
    electroBase:   num('tElectroBase', defaultTariffs.electroBase),
    electroWinter: num('tElectroWinter', defaultTariffs.electroWinter),
    gas:           num('tGas', defaultTariffs.gas),
  };
}

function isValidCommunityTariff(tariffData) {
  if (!tariffData || typeof tariffData !== 'object') return false;
  const values = ['water', 'hotWater', 'electroBase', 'electroWinter', 'gas'].map(key => Number(tariffData[key]) || 0);
  const [water, hotWater, electroBase, electroWinter, gas] = values;
  if (values.some(v => v < 0)) return false;
  if (water <= 0 && electroBase <= 0 && gas <= 0) return false;
  return water <= 10000 && hotWater <= 10000 && electroBase <= 1000 && electroWinter <= 1000 && gas <= 1000;
}

function setCommunityTariffStatus(message, type = 'info') {
  const el = $('communityTariffStatus');
  if (!el) return;
  if (!message) {
    el.classList.add('hidden');
    el.textContent = '';
    return;
  }
  const classes = {
    success: 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/20',
    warning: 'bg-amber-50 dark:bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-200 dark:border-amber-500/20',
    error: 'bg-red-50 dark:bg-red-500/10 text-red-500 dark:text-red-400 border border-red-200 dark:border-red-500/20',
    info: 'bg-slate-50 dark:bg-black/40 text-slate-500 dark:text-slate-300 border border-slate-200 dark:border-white/5',
  };
  el.className = `text-[9px] font-bold rounded-lg px-2.5 py-2 mb-2 ${classes[type] || classes.info}`;
  el.textContent = message;
}

function saveCommunityTariff(name, tariffData, metadata = {}) {
  const list = getCommunityTariffs();
  const cleanName = name.trim().slice(0, 60);
  const normalName = cleanName.toLowerCase();
  const existingIdx = list.findIndex(item => item.name.trim().toLowerCase() === normalName);
  const entry = {
    id: existingIdx >= 0 ? list[existingIdx].id : 'custom_' + Date.now(),
    name: cleanName,
    tariffs: tariffData,
    city: String(metadata.city || '').trim().slice(0, 40),
    region: String(metadata.region || '').trim().slice(0, 40),
    serviceType: TARIFF_SERVICE_LABELS[metadata.serviceType] ? metadata.serviceType : 'all',
    verified: !!metadata.verified,
    votes: Math.max(0, parseInt(metadata.votes || 0, 10) || 0),
    createdAt: existingIdx >= 0 ? list[existingIdx].createdAt : new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  if (existingIdx >= 0) list.splice(existingIdx, 1);
  list.unshift(entry);
  const trimmed = list.slice(0, 20);
  try { accountStorage.setItem(COMMUNITY_TARIFF_KEY, JSON.stringify(trimmed)); } catch(e) {}
  return entry.id;
}

function deleteCommunityTariff(id) {
  const list = getCommunityTariffs().filter(t => t.id !== id);
  try { accountStorage.setItem(COMMUNITY_TARIFF_KEY, JSON.stringify(list)); } catch(e) {}
}

function renderCommunityTariffs() {
  const container = $('communityTariffsList');
  if (!container) return;
  const list = getCommunityTariffs();
  if (!list.length) {
    container.innerHTML = '<p class="text-[10px] text-slate-400 text-center py-2">Немає збережених тарифів</p>';
    return;
  }
  container.innerHTML = list.map(item => `
    <div class="flex items-center gap-2 bg-slate-50 dark:bg-black/40 p-2.5 rounded-xl border border-slate-100 dark:border-white/5">
      <div class="flex-1 min-w-0">
        <p class="text-xs font-bold text-slate-700 dark:text-slate-200 truncate">${escapeHtml(item.name)}${item.verified ? ' · ✓' : ''}</p>
        <p class="text-[9px] text-slate-400 mt-0.5">${escapeHtml([item.city, item.region, TARIFF_SERVICE_LABELS[item.serviceType]].filter(Boolean).join(' · ')) || 'Без регіону'}</p>
        <p class="text-[9px] text-slate-400 mt-0.5">💧${item.tariffs.water} ⚡${item.tariffs.electroBase} 🔥${item.tariffs.gas} ₴${item.votes ? ` · ${item.votes} голосів` : ''}</p>
      </div>
      <button type="button" class="comm-load px-3 py-1.5 bg-brand-light text-brand rounded-lg text-[10px] font-bold border border-brand-border active:scale-95 transition-transform shrink-0" data-comm-id="${escapeAttr(item.id)}">Застосувати</button>
      <button type="button" class="comm-del w-7 h-7 rounded-lg bg-red-50 dark:bg-red-500/10 text-red-400 flex items-center justify-center text-xs active:scale-90 shrink-0" data-comm-id="${escapeAttr(item.id)}"><i class="fa-solid fa-trash text-[9px]"></i></button>
    </div>
  `).join('');
  container.querySelectorAll('.comm-load').forEach(btn => {
    btn.addEventListener('click', () => {
      const item = getCommunityTariffs().find(t => t.id === btn.dataset.commId);
      if (!item) return;
      fillTariffInputs({ ...defaultTariffs, ...item.tariffs });
      renderTariffPresets();
      setSelectedTariffPreset(`comm_${item.id}`);
      showToast(`Тариф "${item.name}" застосовано`, '✅');
    });
  });
  container.querySelectorAll('.comm-del').forEach(btn => {
    btn.addEventListener('click', () => {
      if (prefs.selectedTariffPreset === `comm_${btn.dataset.commId}`) setSelectedTariffPreset('');
      deleteCommunityTariff(btn.dataset.commId);
      renderCommunityTariffs();
      renderTariffPresets();
      showToast('Видалено', '🗑');
    });
  });
}

async function publishCommunityTariffToCloud(name, tariffData) {
  const metadata = getCommunityTariffMetadata();
  const res = await secureFetch('POST', {}, {
    action: 'publish_tariff',
    name: name.trim(),
    tariffs: tariffData,
    ...metadata,
    author: displayName || sessionLogin || 'Анонім'
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

$('saveCommunityTariffBtn')?.addEventListener('click', async () => {
  const nameInput = $('communityTariffName');
  const name = nameInput?.value?.trim();
  if (!name) { showToast('Введіть назву населеного пункту', '⚠️'); nameInput?.focus(); return; }
  const tariffData = getCurrentTariffFormData();
  const metadata = getCommunityTariffMetadata();
  if (!isValidCommunityTariff(tariffData)) {
    setCommunityTariffStatus('Перевірте тарифи: потрібен хоча б один реальний тариф і без надто великих значень.', 'error');
    showToast('Некоректні тарифи', '⚠️');
    return;
  }
  setCommunityTariffStatus('Зберігаю локально і публікую для інших користувачів...', 'info');
  const savedTariffId = saveCommunityTariff(name, tariffData, metadata);
  if (nameInput) nameInput.value = '';
  if ($('communityTariffCity')) $('communityTariffCity').value = '';
  if ($('communityTariffRegion')) $('communityTariffRegion').value = '';
  if ($('communityTariffService')) $('communityTariffService').value = 'all';
  renderCommunityTariffs();
  renderTariffPresets();
  setSelectedTariffPreset(`comm_${savedTariffId}`);
  addChangeLog('community_tariff_saved', { provider: name.trim() });
  renderChangeLog();
  try {
    await publishCommunityTariffToCloud(name, tariffData);
    setCommunityTariffStatus('Готово: постачальник збережений у вас і доступний іншим користувачам.', 'success');
    showToast(`Постачальника "${name}" опубліковано`, '🌐');
    loadCloudCommunityTariffs();
  } catch(e) {
    setCommunityTariffStatus('Збережено тільки на цьому пристрої. Хмарна публікація не вдалася, спробуйте ще раз пізніше.', 'warning');
    showToast('Локально збережено, хмара недоступна', '⚠️');
  }
});

// =================== CLOUD COMMUNITY TARIFFS ===================
function tariffMatchesCloudFilters(item) {
  const query = String($('cloudTariffSearch')?.value || '').trim().toLowerCase();
  const service = String($('cloudTariffServiceFilter')?.value || 'all');
  const haystack = [item.name, item.city, item.region, item.author].filter(Boolean).join(' ').toLowerCase();
  const serviceType = item.serviceType || 'all';
  return (!query || haystack.includes(query)) && (service === 'all' || serviceType === service || serviceType === 'all');
}

function renderCloudCommunityTariffs() {
  const container = $('cloudTariffsList');
  if (!container) return;
  const filtered = cloudCommunityTariffsCache.filter(tariffMatchesCloudFilters).slice(0, 30);
  if (!filtered.length) {
    container.innerHTML = '<p class="text-[10px] text-slate-400 text-center py-2">Нічого не знайдено</p>';
    return;
  }
  container.innerHTML = filtered.map(item => `
    <div class="flex items-center gap-2 bg-slate-50 dark:bg-black/40 p-2.5 rounded-xl border border-slate-100 dark:border-white/5">
      <div class="flex-1 min-w-0">
        <p class="text-xs font-bold text-slate-700 dark:text-slate-200 truncate">${item.verified ? '<span class="text-emerald-500">✓</span> ' : ''}${escapeHtml(item.name)}</p>
        <p class="text-[9px] text-slate-400 mt-0.5">${escapeHtml([item.city, item.region, TARIFF_SERVICE_LABELS[item.serviceType || 'all']].filter(Boolean).join(' · ')) || 'Без регіону'}</p>
        <p class="text-[9px] text-slate-400 mt-0.5">💧${item.tariffs?.water||'—'} ⚡${item.tariffs?.electroBase||'—'} 🔥${item.tariffs?.gas||'—'} ₴ · ${Math.max(0, item.votes || 0)} голосів · від ${escapeHtml(item.author||'?')}</p>
      </div>
      <div class="flex gap-1 shrink-0">
        <button type="button" class="cloud-tariff-vote w-8 h-8 bg-white dark:bg-[#2c2c2e] text-emerald-500 rounded-lg text-[10px] font-bold border border-emerald-200 dark:border-emerald-500/20 active:scale-95 transition-transform" data-cloud-id="${escapeAttr(item.id)}" title="Підтвердити тариф"><i class="fa-solid fa-thumbs-up"></i></button>
        <button type="button" class="cloud-tariff-load px-3 py-1.5 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 rounded-lg text-[10px] font-bold border border-emerald-200 dark:border-emerald-500/20 active:scale-95 transition-transform" data-cloud-id="${escapeAttr(item.id)}">Застосувати</button>
      </div>
    </div>
  `).join('');
  const cloudById = new Map(cloudCommunityTariffsCache.map(item => [String(item.id), item]));
  container.querySelectorAll('.cloud-tariff-load').forEach(btn => {
    btn.addEventListener('click', () => {
      const item = cloudById.get(String(btn.dataset.cloudId));
      if (!item || !isValidCommunityTariff(item.tariffs)) return showToast('Помилка тарифу', '❌');
      const tariffData = { ...defaultTariffs, ...item.tariffs };
      fillTariffInputs(tariffData);
      const savedTariffId = saveCommunityTariff(item.name, tariffData, item);
      renderCommunityTariffs();
      renderTariffPresets();
      setSelectedTariffPreset(`comm_${savedTariffId}`);
      addChangeLog('cloud_tariff_loaded', { provider: item.name });
      renderChangeLog();
      setCommunityTariffStatus(`Постачальника "${item.name}" додано у ваші шаблони.`, 'success');
      showToast(`"${item.name}" застосовано`, '🌐');
    });
  });
  container.querySelectorAll('.cloud-tariff-vote').forEach(btn => {
    btn.addEventListener('click', async () => {
      try {
        const res = await secureFetch('POST', {}, { action: 'vote_tariff', id: btn.dataset.cloudId });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) throw new Error(data.error || 'ERROR');
        const item = cloudCommunityTariffsCache.find(t => String(t.id) === String(btn.dataset.cloudId));
        if (item) item.votes = data.votes;
        renderCloudCommunityTariffs();
        showToast('Голос зараховано', '👍');
      } catch(e) {
        showToast(e.message === 'ALREADY_VOTED' ? 'Ви вже голосували' : 'Не вдалося проголосувати', '⚠️');
      }
    });
  });
}

async function loadCloudCommunityTariffs() {
  const container = $('cloudTariffsList');
  if (!container) return;
  container.innerHTML = '<p class="text-[10px] text-slate-400 text-center py-2 animate-pulse">Завантаження...</p>';
  try {
    const res = await secureFetch('POST', {}, { action: 'get_tariffs' });
    if (!res.ok) { container.innerHTML = '<p class="text-[10px] text-red-400 text-center py-2">Помилка завантаження</p>'; return; }
    const data = await res.json();
    if (!data.success || !Array.isArray(data.tariffs) || !data.tariffs.length) {
      cloudCommunityTariffsCache = [];
      container.innerHTML = '<p class="text-[10px] text-slate-400 text-center py-2">Поки немає тарифів від спільноти</p>';
      return;
    }
    cloudCommunityTariffsCache = data.tariffs;
    renderCloudCommunityTariffs();
  } catch(e) {
    container.innerHTML = '<p class="text-[10px] text-slate-400 text-center py-2">Немає зв\'язку з сервером</p>';
  }
}

$('cloudTariffSearch')?.addEventListener('input', renderCloudCommunityTariffs);
$('cloudTariffServiceFilter')?.addEventListener('change', renderCloudCommunityTariffs);

function renderTariffPresets() {
  const select = $('tariffPresetSelect');
  if (!select) return;
  const selected = String(prefs.selectedTariffPreset || select.value || '');
  const community = getCommunityTariffs();
  let html = '<option value="">Обрати місто / постачальника</option>';
  if (community.length) {
    html += `<optgroup label="📍 Мої тарифи">`;
    html += community.map(item => `<option value="comm_${escapeAttr(item.id)}">${escapeHtml(item.name)}</option>`).join('');
    html += '</optgroup>';
    html += `<optgroup label="🏙️ Базові шаблони">`;
  }
  html += TARIFF_PRESETS.map(p => `<option value="${escapeAttr(p.id)}">${escapeHtml(p.name)}</option>`).join('');
  if (community.length) html += '</optgroup>';
  select.innerHTML = html;
  setSelectedTariffPreset(selected);
}

// Зберігаємо оригінал через const (не перевизначаємо function — інакше hoisting викликає рекурсію)
const _applyTariffPresetBase = applyTariffPreset;
applyTariffPreset = function(presetId) {
  if (presetId.startsWith('comm_')) {
    const id = presetId.replace('comm_', '');
    const item = getCommunityTariffs().find(t => t.id === id);
    if (!item) return;
    fillTariffInputs({ ...defaultTariffs, ...item.tariffs });
    showToast(`"${item.name}" застосовано`, '🏙️');
    return;
  }
  _applyTariffPresetBase(presetId);
};

// =================== FIX: HIDE DISABLED SERVICES IN RECORD CARD ===================

// =================== INIT EXTENDED ===================
window.addEventListener('load', () => {
  setTimeout(() => {
    if (typeof renderCustomReminders === 'function') renderCustomReminders();
    if (typeof renderCommunityTariffs === 'function') renderCommunityTariffs();
    if (typeof renderTariffPresets === 'function') renderTariffPresets();
  }, 500);
});

$('loadCloudTariffsBtn')?.addEventListener('click', () => loadCloudCommunityTariffs());



// =================== SUBSIDY CALCULATOR ===================
const SUBSIDY_YEAR = 2026, SUBSIDY_SUBSISTENCE_MIN = 3209, SUBSIDY_BASE_RATE = 0.15;
function estimateSubsidy(income, members, bill) {
  const percent = income / Math.max(1, members) / SUBSIDY_SUBSISTENCE_MIN / 2 * SUBSIDY_BASE_RATE;
  const payment = income * percent;
  return {percent, payment, subsidy: Math.max(0, bill - payment)};
}

function renderSubsidyCalc() {
  const container = $('subsidyCalcContent');
  if (!container) return;
  const income = parseFloat($('subsidyIncome')?.value) || 0;
  const members = parseInt($('subsidyMembers')?.value) || 1;
  const byMonth = new Map();
  for (const {month,total} of records) if (month && !byMonth.has(month)) byMonth.set(month, Number(total) || 0);
  const latest = [...byMonth.keys()].sort().slice(-3);
  const avgBill = latest.length ? latest.reduce((sum, month) => sum + byMonth.get(month), 0) / latest.length : 0;
  if (income <= 0 || !latest.length) {
    container.textContent = !latest.length ? 'Додайте рахунок в історію, щоб розрахувати орієнтовну субсидію.' : 'Введіть дохід та кількість осіб.';
    return;
  }
  const {percent, payment, subsidy} = estimateSubsidy(income, members, avgBill);
  const row = (label, value) => `<div class="flex justify-between gap-3 text-sm"><span class="text-slate-500">${label}</span><span class="font-bold">${value}</span></div>`;
  const outdated = new Date().getFullYear() !== SUBSIDY_YEAR ? ` Увага: використано прожитковий мінімум ${SUBSIDY_YEAR} року.` : '';
  container.innerHTML = `
    <div class="space-y-2">
      ${row('Середній рахунок', `${fmt.format(avgBill)} ₴`)}
      ${row('Обов’язковий відсоток', `${(percent * 100).toFixed(2)}%`)}
      ${row('Обов’язковий платіж', `${fmt.format(payment)} ₴`)}
      ${row('Орієнтовна субсидія', subsidy > 0 ? `~ ${fmt.format(Math.round(subsidy))} ₴/міс` : 'не виходить')}
      <p class="text-xs text-slate-500">Спрощений розрахунок за формулою ${SUBSIDY_YEAR} року без соціальних норм споживання та інших умов призначення.${outdated} Точну суму визначає Пенсійний фонд.</p>
    </div>`;
}

document.addEventListener('input', (e) => {
  if (e.target.id === 'subsidyIncome' || e.target.id === 'subsidyMembers') {
    renderSubsidyCalc();
  }
});

// =================== MULTI-ADDRESS COMPARE ===================
function renderAddressCompare() {
  const container = $('addressCompareContent');
  if (!container) return;
  const visibleAddresses=KomunalkaAddresses.active(addresses);
  if (visibleAddresses.length < 2) {
    container.innerHTML = '<p class="text-[10px] text-slate-400 text-center py-3">Додайте 2+ адреси для порівняння</p>';
    return;
  }
  syncCurrentAddress();
  const addrData = visibleAddresses.map(addr => {
    const recs = addr.records || [];
    const total = recs.reduce((s,r) => s + r.total, 0);
    const avg = recs.length ? total / recs.length : 0;
    const last3 = [...recs].sort((a,b) => b.month.localeCompare(a.month)).slice(0,3);
    const last3avg = last3.length ? last3.reduce((s,r) => s + r.total, 0) / last3.length : 0;
    const unpaid = recs.filter(r => getOutstandingAmount(r) > 0).length;
    return { name: addr.name, count: recs.length, avg, last3avg, total, unpaid };
  });
  const maxAvg = Math.max(...addrData.map(a => a.last3avg), 1);
  container.innerHTML = addrData.map((a, i) => `
    <div class="bg-slate-50 dark:bg-black/40 p-3 rounded-xl border border-slate-100 dark:border-white/5 mb-2">
      <div class="flex justify-between items-start mb-2">
        <p class="text-xs font-black text-slate-900 dark:text-white truncate flex-1 pr-2">${escapeHtml(a.name)}</p>
        <span class="text-xs font-black text-brand shrink-0">${fmt.format(a.last3avg)} ₴</span>
      </div>
      <div class="h-2 bg-slate-200 dark:bg-white/10 rounded-full overflow-hidden mb-2">
        <div class="h-full rounded-full bg-gradient-to-r from-brand to-blue-500 transition-all" style="width:${Math.round((a.last3avg/maxAvg)*100)}%"></div>
      </div>
      <div class="flex justify-between text-[9px] font-bold text-slate-400">
        <span>📊 ${a.count} записів</span>
        <span>Сер.: ${fmt.format(a.avg)} ₴</span>
        ${a.unpaid > 0 ? `<span class="text-orange-500">⚠️ ${a.unpaid} борг</span>` : '<span class="text-green-500">✅ Без боргу</span>'}
      </div>
    </div>
  `).join('');
  const cheapest = addrData.reduce((a,b) => a.last3avg < b.last3avg ? a : b);
  const most = addrData.reduce((a,b) => a.last3avg > b.last3avg ? a : b);
  if (addrData.length >= 2) {
    container.innerHTML += `<div class="mt-2 p-3 bg-brand-light rounded-xl border border-brand-border text-[10px] font-bold text-brand">
      💡 Найменше: <span class="text-slate-700 dark:text-slate-200">${escapeHtml(cheapest.name)}</span> · Найбільше: <span class="text-slate-700 dark:text-slate-200">${escapeHtml(most.name)}</span>
    </div>`;
  }
}

// =================== COMBINED REPORT ===================
function renderCombinedReport() {
  const container = $('combinedReportContent');
  if (!container) return;
  syncCurrentAddress();
  const visibleAddresses=KomunalkaAddresses.active(addresses);
  if (visibleAddresses.length < 2) {
    container.innerHTML = '<p class="text-[10px] text-slate-400 text-center py-3">Додайте 2+ адреси для зведеного звіту</p>';
    return;
  }
  const allRecs = visibleAddresses.flatMap(a => (a.records || []).map(r => ({ ...r, addrName: a.name })));
  if (!allRecs.length) {
    container.innerHTML = '<p class="text-[10px] text-slate-400 text-center py-3">Немає записів</p>';
    return;
  }
  const grandTotal = allRecs.reduce((s,r) => s + r.total, 0);
  const grandAvg = grandTotal / allRecs.length;
  const unpaid = allRecs.filter(r => getOutstandingAmount(r) > 0);
  const debtTotal = unpaid.reduce((s,r) => s + getOutstandingAmount(r), 0);

  // По місяцях (останні 6)
  const monthMap = {};
  allRecs.forEach(r => {
    if (!monthMap[r.month]) monthMap[r.month] = 0;
    monthMap[r.month] += r.total;
  });
  const months = Object.entries(monthMap).sort((a,b) => b[0].localeCompare(a[0])).slice(0,6);

  container.innerHTML = `
    <div class="grid grid-cols-2 gap-2 mb-3">
      <div class="bg-brand-light border border-brand-border p-3 rounded-xl text-center">
        <p class="text-[8px] font-bold text-brand uppercase mb-1">Всього (всі адреси)</p>
        <p class="text-sm font-black text-brand">${fmt.format(grandTotal)} ₴</p>
      </div>
      <div class="bg-slate-50 dark:bg-black/40 border border-slate-100 dark:border-white/5 p-3 rounded-xl text-center">
        <p class="text-[8px] font-bold text-slate-400 uppercase mb-1">Середній платіж</p>
        <p class="text-sm font-black text-slate-900 dark:text-white">${fmt.format(grandAvg)} ₴</p>
      </div>
    </div>
    ${debtTotal > 0 ? `<div class="bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/20 p-3 rounded-xl mb-3">
      <p class="text-[9px] font-bold text-red-500 uppercase">⚠️ Загальний борг</p>
      <p class="text-base font-black text-red-500">${fmt.format(debtTotal)} ₴ · ${unpaid.length} записів</p>
    </div>` : ''}
    <p class="text-[9px] font-bold text-slate-400 uppercase tracking-wider mb-2">Витрати по місяцях (всі адреси)</p>
    <div class="space-y-1.5">
      ${months.map(([month, total]) => {
        const mLabel = new Date(month + '-01').toLocaleString('uk-UA', {month:'short', year:'numeric'});
        const pct = Math.round((total / Math.max(...months.map(m=>m[1]))) * 100);
        return `<div class="flex items-center gap-2">
          <span class="text-[9px] font-bold text-slate-400 w-14 shrink-0">${mLabel}</span>
          <div class="flex-1 h-2 bg-slate-200 dark:bg-white/10 rounded-full overflow-hidden">
            <div class="h-full bg-brand rounded-full" style="width:${pct}%"></div>
          </div>
          <span class="text-[9px] font-black text-slate-700 dark:text-slate-200 shrink-0">${fmt.format(total)} ₴</span>
        </div>`;
      }).join('')}
    </div>`;
}

$('addressHeaderTrigger')?.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();e.currentTarget.click();}});
$('overviewDetails')?.addEventListener('toggle',e=>{if(e.currentTarget.open){dashChart?.setupCanvas();renderDashboard();}});
$('historyDetails')?.addEventListener('toggle',e=>{if(e.currentTarget.open){historyChart?.setupCanvas();serviceChart?.setupCanvas();renderRecords();}});

// Settings panels keep their existing controls mounted, including unsaved values.
function openSettingsPanel(name){
  const panel=name?$('settings-'+name):null;
  document.querySelectorAll('.settings-panel').forEach(el=>el.classList.toggle('hidden',el!==panel));
  $('settingsMenu')?.classList.toggle('hidden',Boolean(panel));
  $('tabSettings')?.querySelector('.page-heading')?.classList.toggle('hidden',Boolean(panel));
  $('saveSettingsBtn')?.classList.toggle('hidden',!panel||!['home','reminders','account'].includes(name));
  $('swipeContainer')?.scrollTo({top:0});
  window.KomunalkaFamily?.close();
  if(name==='family'&&!isGuest){
    $('familyContent').textContent='Завантажуємо доступи…';
    const owner=sessionLogin;
    loadOptionalModule('family').then(()=>{
      if(owner===sessionLogin&&!panel.classList.contains('hidden'))window.KomunalkaFamily.open();
    }).catch(()=>{$('familyContent').textContent='Перевірте з’єднання й відкрийте розділ ще раз.';});
  }
  if(name==='providers')renderProviders();
  if(name==='reminders'){renderReminderOverview();void initPush();void refreshTelegramState();}
  if(name==='account'){void refreshAdminEntry();void loadShares();void window.KomunalkaAccountTools?.loadSessions();}
  if(panel)panel.querySelector('h3')?.focus({preventScroll:true});
}
document.querySelectorAll('[data-settings-open]').forEach(button=>button.addEventListener('click',()=>openSettingsPanel(button.dataset.settingsOpen)));
document.querySelectorAll('[data-settings-back]').forEach(button=>button.addEventListener('click',()=>{const name=button.closest('.settings-panel').id.slice(9);openSettingsPanel();document.querySelector(`[data-settings-open="${name}"]`)?.focus({preventScroll:true});}));
function runDashboardAction(){
  const action=$('dashAddBtn')?.dataset.action;
  if(action==='setup'){switchTab('tabSettings');openSettingsPanel('home');return;}
  if(action==='email'){openProviderEmail($('dashAddBtn').dataset.service,$('dashAddBtn').dataset.month);return;}
  if(action==='transfer'){const detail=$('monthlyTasksList')?.querySelector('details');if(detail){detail.open=true;detail.scrollIntoView?.({block:'center',behavior:'smooth'});detail.querySelector('summary')?.focus();}return;}
  openMonthlyEntry(action==='payment'?'paymentStatusInput':providerReadingFields[$('dashAddBtn')?.dataset.service]);
}
let pendingRecordDeletion=null;
function closeRecordAction(){const dialog=$('recordActionDialog');if(typeof dialog?.close==='function')dialog.close();else dialog?.removeAttribute('open');pendingRecordDeletion=null;}
function requestRecordDeletion(id){
  if(!requireEdit('У режимі перегляду не можна видаляти записи'))return;
  const record=records.find(r=>String(r.id)===String(id));if(!record)return;
  pendingRecordDeletion={id,owner:sessionLogin,address:currentAddressId};
  const month=new Date(record.month+'-01T12:00:00').toLocaleDateString('uk-UA',{month:'long',year:'numeric'});
  $('recordActionDescription').textContent=`${month} · ${fmt.format(record.total)} ₴. Запис буде видалено з обліку цієї адреси. Одразу після видалення його можна відновити.`;
  const dialog=$('recordActionDialog');if(typeof dialog.showModal==='function')dialog.showModal();else dialog.setAttribute('open','');
  $('recordActionCancel').focus();
}
$('recordActionCancel')?.addEventListener('click',closeRecordAction);
$('recordActionDialog')?.addEventListener('cancel',()=>{pendingRecordDeletion=null;});
$('recordActionConfirm')?.addEventListener('click',()=>{const request=pendingRecordDeletion;closeRecordAction();if(request&&request.owner===sessionLogin&&request.address===currentAddressId)deleteRecordById(request.id);});
$('overviewDetails')?.addEventListener('toggle',()=>{if($('overviewDetails').open){renderDashCanvasChart();renderDonutChart(records.find(r=>r.month===getMonthKey()));}});

// Fast entry keeps every input mounted. Collapsing a service never changes values.
function activeMeterGroups(){
  return [['blockWater','Вода',prefs.showWater,['wCur']],['blockHotWater','Гаряча вода',prefs.showHotWater,['hwCur']],['blockElectro','Світло',prefs.showElectro,entryElectricityMode().twoZone?['dCur','nCur']:['dCur']],['blockGas','Газ',prefs.showGas,['gCur']]].filter(([, ,enabled])=>enabled).map(([id,label,,fields])=>{const invalid=fields.some(key=>[key,key.replace('Cur','Prev')].some(input=>$(input)?.getAttribute('aria-invalid')==='true'||$(input)?.validity.badInput));return{id,label,fields,invalid,complete:!invalid&&fields.every(key=>$(key)?.value!=='')};});
}
function renderEntryProgress(){
  if(!$('entryProgress'))return;const groups=activeMeterGroups(),done=groups.filter(g=>g.complete).length;
  $('entryProgress').textContent=groups.length?`Лічильники: ${done} з ${groups.length} заповнено`:'Додаткові послуги та оплата';
  $('collapseCompleted').disabled=done===0;
  const pending=groups.find(g=>g.invalid)||groups.find(g=>!g.complete);
  const jump=$('entryJump');
  jump.textContent=pending?(pending.invalid?'Перевірити':'Заповнити')+' · '+pending.label:'До підсумку';
  jump.onclick=()=>{
    if(!pending)return showEntryReview();
    const fields=pending.fields.flatMap(id=>[$(id.replace('Cur','Prev')),$(id)]);
    focusEntryField(fields.find(el=>el.getAttribute('aria-invalid')==='true')||fields.find(el=>el.value===''));
  };
  for(const g of groups){const badge=$(g.id+'State');if(badge){badge.textContent=g.invalid?'Перевірте показники':g.complete?'Заповнено':'Очікує показників';badge.classList.toggle('complete',g.complete);}const next=$(g.id).querySelector('.meter-next');if(next){const index=groups.indexOf(g);next.firstChild.textContent=index<groups.length-1?'Далі: '+groups[index+1].label+' ':'До підсумку ';}}
}
function focusEntryField(input){if(!input)return;const detail=input.closest('.meter-details');if(detail)detail.open=true;input.scrollIntoView?.({block:'center',behavior:'smooth'});input.focus({preventScroll:true});}
function showEntryReview(){calculatePreview();const invalid=$('utilityForm').querySelector('[aria-invalid="true"]');if(invalid){focusEntryField(invalid);return;}const title=$('entryReviewTitle');title.scrollIntoView?.({block:'center',behavior:'smooth'});title.focus({preventScroll:true});}
$('collapseCompleted')?.addEventListener('click',()=>{calculatePreview();activeMeterGroups().filter(g=>g.complete).forEach(g=>$(g.id+'Details').open=false);});
$('expandReadings')?.addEventListener('click',()=>{document.querySelectorAll('.meter-details').forEach(d=>d.open=true);});
$('jumpToReview')?.addEventListener('click',showEntryReview);
document.querySelectorAll('[data-meter-next]').forEach(button=>button.addEventListener('click',()=>{const groups=activeMeterGroups(),index=groups.findIndex(g=>g.id===button.dataset.meterNext),next=groups[index+1];if(next)focusEntryField($(next.fields[0]));else showEntryReview();}));
$('utilityForm')?.addEventListener('keydown',e=>{if(e.key!=='Enter'||e.isComposing||!e.target.matches('input[type="number"]'))return;e.preventDefault();const fields=[...$('utilityForm').querySelectorAll('input[type="number"]')].filter(input=>!input.disabled&&(!input.id.endsWith('Prev')||input.value===''||input===e.target)&&(input.closest('.meter-card')?activeMeterGroups().some(g=>g.id===input.closest('.meter-card').id)&&!(input.id.startsWith('n')&&!entryElectricityMode().twoZone):input.offsetParent!==null));const next=fields[fields.indexOf(e.target)+1];if(next)focusEntryField(next);else showEntryReview();});

let providerEditor=null;
function renderProviders(){
  const list=$('providersList');if(!list)return;
  $('providerAddressLabel').textContent=addresses.find(a=>String(a.id)===String(currentAddressId))?.name||'Поточна адреса';
  if(!$('providerMonth').value)$('providerMonth').value=getMonthKey();
  if(isGuest){list.innerHTML='<p class="provider-note">Картки постачальників доступні у власному акаунті.</p>';return;}
  const address=currentAddressSnapshot(),month=$('providerMonth').value,services=KomunalkaProviders.services(address),schedule=KomunalkaReminders.schedule(address,activeSettings);
  const ambiguous=KomunalkaProviders.periodRecords(address,month).length>1;
  list.innerHTML=services.map(service=>{
    const card=KomunalkaProviders.get(activeSettings,currentAddressId,service.id),has=Boolean(card.name||card.account||card.website||card.contact||card.email),readings=KomunalkaProviders.readings(address,service.id,month),delivery=KomunalkaProviders.delivery(activeSettings,currentAddressId,service.id,month);
    let url='';try{url=KomunalkaProviders.website(card.website);}catch{}
    const reminder=schedule.find(r=>r.id===(service.id==='hotWater'?'water':service.id)&&r.active&&r.enabled!==false),period=prefs.remindersEnabled&&reminder?`Передача: ${reminder.startDay}–${reminder.endDay} числа щомісяця`:'Дні передачі можна обрати в нагадуваннях';
    const values=KomunalkaProviders.meterValues(address,service.id,month);
    const changed=KomunalkaProviders.deliveryState(activeSettings,address.id,service.id,month,values)==='changed';
    const sent=delivery?new Date(delivery.sentAt).toLocaleString('uk-UA',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}):'';
    return `<article class="provider-card"><div class="provider-heading"><span class="settings-icon"><i class="fa-solid fa-${service.icon}" aria-hidden="true"></i></span><div><h4>${escapeHtml(service.label)}</h4><p>${escapeHtml(card.name||'Постачальника ще не додано')}</p></div><button type="button" class="provider-edit" data-provider-edit="${escapeAttr(service.id)}" ${!canEditData()?'disabled':''}>${has?'Змінити':'Додати'}</button></div>${card.account?`<div class="provider-account"><span>Особовий рахунок</span><strong>${escapeHtml(card.account)}</strong></div>`:''}${card.contact?`<p class="provider-contact">${escapeHtml(card.contact)}</p>`:''}${card.email?`<p class="provider-email-address"><i class="fa-solid fa-envelope" aria-hidden="true"></i> ${escapeHtml(card.email)}</p>`:''}<p class="provider-period">${changed?'Показники змінено після передачі':delivery?`<span class="provider-sent-state"><i class="fa-solid fa-circle-check" aria-hidden="true"></i> Надіслано ${escapeHtml(sent)}</span>`:escapeHtml(period)}</p><div class="provider-actions">${service.meter?`<button type="button" class="${card.email?'provider-primary':'provider-email-setup'}" data-provider-email="${escapeAttr(service.id)}" ${card.email&&readings===null?'disabled':''}><i class="fa-solid fa-envelope" aria-hidden="true"></i> ${card.email?(delivery&&!changed?'Переглянути лист':'Підготувати лист'):'Додати email для листа'}</button>`:''}${url?`<a href="${escapeAttr(url)}" target="_blank" rel="noopener noreferrer" class="${service.meter?'':'provider-primary'}">Відкрити кабінет <i class="fa-solid fa-arrow-up-right-from-square" aria-hidden="true"></i></a>`:''}${card.account?`<button type="button" data-provider-copy="account" data-provider-id="${escapeAttr(service.id)}">Скопіювати рахунок</button>`:''}${service.meter?`<button type="button" data-provider-copy="readings" data-provider-id="${escapeAttr(service.id)}" ${readings===null?'disabled':''}>Скопіювати показники</button>`:''}</div>${service.meter&&readings===null?`<p class="provider-note">${ambiguous?'За цей місяць є кілька записів.':'За вибраний місяць немає збережених показників цієї послуги.'}</p><button type="button" class="task-action provider-recovery-action" data-provider-entry="${escapeAttr(service.id)}">${ambiguous?'Вибрати запис в історії':'Внести показник'}</button>`:''}</article>`;
  }).join('')||'<p class="provider-note">Спочатку додайте послуги в розділі «Мій дім».</p>';
  list.querySelectorAll('[data-provider-entry]').forEach(button=>button.addEventListener('click',()=>ambiguous?openProviderHistory(month):openMonthlyEntry(providerReadingFields[button.dataset.providerEntry],month)));
  list.querySelectorAll('[data-provider-edit]').forEach(button=>button.addEventListener('click',()=>openProviderEditor(button.dataset.providerEdit)));
  list.querySelectorAll('[data-provider-email]').forEach(button=>button.addEventListener('click',()=>openProviderEmail(button.dataset.providerEmail,month)));
  list.querySelectorAll('[data-provider-copy]').forEach(button=>button.addEventListener('click',()=>{const id=button.dataset.providerId,text=button.dataset.providerCopy==='account'?KomunalkaProviders.get(activeSettings,currentAddressId,id).account:KomunalkaProviders.readings(currentAddressSnapshot(),id,$('providerMonth').value);if(text!==null&&text!==undefined)copyProviderText(String(text));}));
}
function closeProviderDialog(){const dialog=$('providerDialog');if(typeof dialog.close==='function')dialog.close();else dialog.removeAttribute('open');providerEditor=null;}
function openProviderEditor(id,focusEmail=false,month=$('providerMonth')?.value||getMonthKey()){
  if(!requireEdit())return;const service=KomunalkaProviders.services(currentAddressSnapshot()).find(s=>s.id===id);if(!service)return;
  const card=KomunalkaProviders.get(activeSettings,currentAddressId,id);providerEditor={id,month,owner:sessionLogin,address:currentAddressId,base:KomunalkaData.copy(card)};
  $('providerDialogTitle').textContent=service.label+' · постачальник';$('providerDialogAddress').textContent=currentAddressSnapshot().name;
  for(const field of ['Name','Account','Website','Contact'])$('provider'+field).value=card[field.toLowerCase()]||'';
  $('providerEmail').value=card.email||(/^\S+@\S+\.\S+$/.test(card.contact||'')?card.contact:'');
  $('providerEmailSubject').value=card.emailSubject||'';$('providerEmailBody').value=card.emailBody||'';
  $('providerEmailSettings').open=Boolean(card.emailSubject||card.emailBody);
  renderProviderTemplatePreview();
  $('providerError').textContent='';const dialog=$('providerDialog');if(typeof dialog.showModal==='function')dialog.showModal();else dialog.setAttribute('open','');$(focusEmail?'providerEmail':'providerName').focus();
}
$('providerForm')?.addEventListener('submit',e=>{
  e.preventDefault();if(!requireEdit()||!providerEditor)return;const editor=providerEditor;
  if(editor.owner!==sessionLogin||String(editor.address)!==String(currentAddressId)){closeProviderDialog();return;}
  if(!KomunalkaData.equal(editor.base,KomunalkaProviders.get(activeSettings,currentAddressId,editor.id))){$('providerError').textContent='Картку вже змінено на іншому пристрої. Закрийте й відкрийте її, щоб переглянути актуальні дані.';return;}
  try{
    const fields=Object.fromEntries(['Name','Account','Website','Contact'].map(field=>[field.toLowerCase(),$('provider'+field).value]));
    Object.assign(fields,{email:$('providerEmail').value,emailSubject:$('providerEmailSubject').value,emailBody:$('providerEmailBody').value});
    const previous=activeSettings;const next=KomunalkaProviders.update(activeSettings,currentAddressId,editor.id,fields);activeSettings=next;syncCurrentAddress();
    if(!saveToLocal()){activeSettings=previous;$('providerError').textContent='Не вдалося зберегти. Введені поля залишаються тут — спробуйте ще раз.';return;}
    closeProviderDialog();renderProviders();renderMonthlyTasks();syncToCloud();showToast('Картку збережено на пристрої','✓');
  }catch(error){$('providerError').textContent=error.message==='INVALID_WEBSITE'?'Вкажіть посилання на сайт: https://… або адресу сайту без пробілів.':error.message==='INVALID_EMAIL'?'Вкажіть одну повну email-адресу постачальника.':error.message==='INVALID_EMAIL_TEMPLATE'?'Перевірте тему й текст листа: забагато символів або недопустимий знак.':'Картку не вдалося зберегти. Перевірте поля; попередні дані збережено.';}
});
$('providerCancel')?.addEventListener('click',closeProviderDialog);
$('providerDialog')?.addEventListener('cancel',()=>{providerEditor=null;});
$('providerClear')?.addEventListener('click',()=>{for(const id of ['providerName','providerAccount','providerWebsite','providerContact','providerEmail','providerEmailSubject','providerEmailBody'])$(id).value='';renderProviderTemplatePreview();$('providerError').textContent='Поля очищено. Натисніть «Зберегти», щоб застосувати.';});
$('providerMonth')?.addEventListener('change',renderProviders);
$('providerReminderSettings')?.addEventListener('click',()=>openSettingsPanel('reminders'));
function providerMailServices(address,month,recordId){
  return KomunalkaProviders.services(address).filter(service=>{
    const card=KomunalkaProviders.get(activeSettings,address.id,service.id);
    try{return Boolean(KomunalkaProviders.emailDraft(address,service,card,month,recordId));}catch{return false;}
  });
}
function openProviderEmail(id,month,recordId){
  if(isGuest)return;
  const address=currentAddressId,owner=sessionLogin;
  const period=month||$('providerMonth')?.value||getMonthKey();
  if(window.KomunalkaProviderMail)return window.KomunalkaProviderMail.openEmail(id,period,recordId);
  void loadOptionalModule('providerMail').then(()=>{
    if(owner===sessionLogin&&address===currentAddressId)window.KomunalkaProviderMail.openEmail(id,period,recordId);
  }).catch(()=>showToast('Не вдалося підготувати лист. Спробуйте ще раз.','⚠️'));
}
function renderProviderTemplatePreview(){
  if(window.KomunalkaProviderMail){window.KomunalkaProviderMail.renderTemplatePreview();return;}
  const editor=providerEditor;
  void loadOptionalModule('providerMail').then(()=>{
    if(editor===providerEditor)window.KomunalkaProviderMail.renderTemplatePreview();
  }).catch(()=>{$('providerTemplatePreview').textContent='Перегляд недоступний. Спробуйте відкрити картку ще раз.';});
}
async function copyProviderText(text,button=null,label='Скопійовано'){
  try{
    await navigator.clipboard.writeText(text);
    const status=$('providerCopyStatus');
    if(status&&($('providerEmailDialog')?.open||$('providerEmailDialog')?.hasAttribute('open'))){status.textContent=label+' ✓';status.classList.remove('hidden');}
    if(button){
      const copyLabel=button.querySelector('span')||(!button.children.length?button:null);
      const original=button.dataset.originalCopyLabel||(copyLabel?.textContent||'');
      button.dataset.originalCopyLabel=original;
      if(copyLabel)copyLabel.textContent='Скопійовано ✓';
      button.dataset.copied='true';
      setTimeout(()=>{if(copyLabel)copyLabel.textContent=original;delete button.dataset.copied;},2200);
    }
    else showToast(label,'✓');
  }
  catch{const dialog=$('providerCopyDialog');$('providerCopyText').value=text;if(typeof dialog.showModal==='function')dialog.showModal();else dialog.setAttribute('open','');$('providerCopyText').focus();$('providerCopyText').select();}
}
$('providerCopyClose')?.addEventListener('click',()=>{const dialog=$('providerCopyDialog');if(typeof dialog.close==='function')dialog.close();else dialog.removeAttribute('open');});

$('utilityForm')?.addEventListener('invalid',e=>{const detail=e.target.closest('.meter-details');if(detail)detail.open=true;},true);

// =================== FIRST ACCOUNT SETUP ===================
let onboardingUI=null;
async function openOnboarding(){
  if(!requireEdit()||!activeStore)return;
  if(records.length){showToast('Облік уже налаштований. Зміни доступні у налаштуваннях адреси.','ℹ️');switchTab('tabSettings');openSettingsPanel('home');return;}
  if(!window.KomunalkaOnboarding){
    const store=activeStore,address=currentAddressId;
    try{await loadOptionalModule('onboarding');}
    catch{if(store===activeStore)showToast('Не вдалося завантажити налаштування. Спробуйте ще раз.','⚠️');return;}
    if(store!==activeStore||address!==currentAddressId||records.length||!canEditData())return;
  }
  if(!onboardingUI)onboardingUI=KomunalkaOnboarding.create({
    owner:()=>sessionLogin,address:()=>currentAddressSnapshot(),progress:()=>readDeviceMeta().onboarding,
    provider:()=>{
      const {email='',account=''}=KomunalkaProviders.get(activeSettings,currentAddressId,'water');
      return {email,account};
    },
    previous:()=>Object.fromEntries(['wPrev','hwPrev','dPrev','nPrev','gPrev'].map(id=>[id,$(id)?.value||''])),
    saveProgress:progress=>{try{const key=deviceMetaKey(),raw=JSON.stringify({...readDeviceMeta(),onboarding:progress});localStorage.setItem(key,raw);return localStorage.getItem(key)===raw;}catch{return false;}},
    apply:async(draft,context)=>{
      if(context.owner!==sessionLogin||String(context.address)!==String(currentAddressId)||!canEditData())throw new Error('Акаунт або адреса змінилися. Відкрийте налаштування ще раз.');
      if(records.length||!KomunalkaData.equal(context.base,currentAddressSnapshot()))throw new Error('Дані вже змінилися. Закрийте майстер і відкрийте його ще раз.');
      if(!saveDraft())throw new Error('Спочатку збережіть чернетку на пристрої.');
      const index=addresses.findIndex(address=>String(address.id)===String(currentAddressId)),old=KomunalkaData.copy(addresses[index]),oldTariffs=tariffs,oldPrefs=prefs,oldSettings=activeSettings,oldProvider=context.provider;
      if(draft.prefs.showWater&&draft.waterProvider?.email?.trim()){
        const saved=KomunalkaProviders.get(activeSettings,currentAddressId,'water');
        const latest={email:saved.email||'',account:saved.account||''};
        if(!KomunalkaData.equal(draft.waterProvider,context.provider)){
          if(!KomunalkaData.equal(latest,context.provider))throw new Error('Картку води вже оновлено. Відкрийте майстер ще раз.');
          activeSettings=KomunalkaProviders.update(activeSettings,currentAddressId,'water',{...saved,email:draft.waterProvider.email,account:draft.waterProvider.account});
          context.provider={email:draft.waterProvider.email.trim(),account:draft.waterProvider.account.trim()};
        }
      }
      const nextTariffs={...tariffs};for(const key of ['water','hotWater','electroBase','electroWinter','gas'])if(draft.tariffs[key]!=null)nextTariffs[key]=KomunalkaOnboarding.number(draft.tariffs[key])??tariffs[key];
      tariffs=nextTariffs;prefs={...prefs,...Object.fromEntries(['showWater','showHotWater','showElectro','showGas','electroTwoZone','electroWinter'].map(key=>[key,Boolean(draft.prefs[key])]))};addresses[index]={...addresses[index],name:draft.name.trim().slice(0,120)};syncCurrentAddress();
      if(!saveToLocal()){addresses[index]=old;tariffs=oldTariffs;prefs=oldPrefs;activeSettings=oldSettings;context.provider=oldProvider;throw new Error('Не вдалося зберегти. Початкові дані залишилися без змін.');}
      context.base=KomunalkaData.copy(currentAddressSnapshot());
      loadCurrentAddress(true);switchTab('tabCalc');
      for(const [id,value] of Object.entries(draft.previous||{}))if($(id)&&String(value).trim()){const n=KomunalkaOnboarding.number(value);if(n!==null)$(id).value=String(n);}
      draftDirty=true;calculatePreview();if(!saveDraft())throw new Error('Налаштування збережено. Не вдалося зберегти чернетку показників — залиште сторінку відкритою.');
      void flushSync();showToast('Облік налаштовано. Внесіть поточні показники.','✅');
    },navigate:()=>{switchTab('tabCalc');readingInputIds.map(id=>$(id)).find(input=>input&&input.offsetParent!==null&&!input.disabled&&input.id.endsWith('Cur'))?.focus();}
  });
  onboardingUI.open();
}
$('resumeOnboarding')?.addEventListener('click',openOnboarding);
$('helpOnboarding')?.addEventListener('click',openOnboarding);
$('aiFabBtn')?.addEventListener('click',async()=>{if(window.komunalkaAI)return;const owner=sessionLogin,button=$('aiFabBtn');button.disabled=true;button.setAttribute('aria-busy','true');try{await loadOptionalModule('ai');if(owner===sessionLogin&&!isGuest){window.initAI?.();window.komunalkaAI?.open();}}catch{showToast('Не вдалося відкрити AI. Спробуйте ще раз.','⚠️');}finally{button.disabled=false;button.removeAttribute('aria-busy');}});
function showInstallGuide(){
  const installed=navigator.standalone===true||window.matchMedia('(display-mode: standalone)').matches;
  if(installed){showToast('Застосунок уже встановлено','✅');return;}
  const ios=/iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
  showToast(ios?'У Safari: меню «Поділитися» → «На початковий екран».':'Відкрийте меню браузера → «Встановити застосунок» або «Додати на головний екран».','📱');
  const help=$('installPwaHelp');if(help)help.textContent=ios?'У Safari відкрийте меню «Поділитися», оберіть «На початковий екран» і підтвердьте додавання як вебзастосунку.':'У меню браузера оберіть «Встановити застосунок» або «Додати на головний екран». Якщо пункту немає, спробуйте Chrome чи Safari.';
}
if(!(navigator.standalone===true||window.matchMedia('(display-mode: standalone)').matches))$('pwaInstallBlock')?.classList.remove('hidden');

$('monthlySummaryOpen')?.addEventListener('click',async()=>{const owner=sessionLogin,address=currentAddressId;if(!records.length){showToast('Спочатку збережіть показники за місяць','ℹ️');return;}try{await loadOptionalModule('summary');if(owner!==sessionLogin||address!==currentAddressId)return;KomunalkaMonthlySummary.open({address:currentAddressSnapshot,month:getMonthKey(),paid:getPaidAmount,valid:()=>owner===sessionLogin&&address===currentAddressId,empty:()=>showToast('За місяць ще немає запису','ℹ️')});}catch{showToast('Не вдалося відкрити підсумок. Спробуйте ще раз.','⚠️');}});

let ownFeedbackRequest=0;
async function loadOwnFeedback(){
  const owner=sessionLogin,request=++ownFeedbackRequest,list=$('ownFeedbackList');if(!list||isGuest||!owner)return;list.textContent='Перевіряємо статуси…';
  let ids=[];try{ids=JSON.parse(accountStorage.getItem('feedback_receipts_v1')||'[]');}catch{}ids=Array.isArray(ids)?ids.filter(id=>typeof id==='string'&&/^\d{10,16}-[A-Za-z0-9_-]{6,24}$/.test(id)).slice(0,20):[];
  if(!ids.length){list.textContent='Тут з’являться звернення, надіслані з цієї версії застосунку.';return;}
  try{const response=await secureFetch('POST',{}, {action:'feedback_status',ids}),data=await response.json();if(owner!==sessionLogin||request!==ownFeedbackRequest)return;if(!response.ok||!data.success)throw new Error();list.replaceChildren();for(const item of data.feedback||[]){const row=document.createElement('article');row.className='own-feedback-row';const status=document.createElement('strong'),message=document.createElement('p'),date=document.createElement('small');status.textContent=({new:'Отримано',in_progress:'У роботі',done:'Розглянуто'})[item.status]||'Отримано';message.textContent=item.preview;date.textContent=new Date(item.createdAt).toLocaleDateString('uk-UA');row.append(status,message,date);list.append(row);}if(!list.children.length)list.textContent='Доступних звернень немає.';}
  catch{if(owner===sessionLogin&&request===ownFeedbackRequest)list.textContent='Не вдалося перевірити статус. Оновіть після відновлення зв’язку.';}
}
$('ownFeedbackRefresh')?.addEventListener('click',loadOwnFeedback);
$('ownFeedbackSection')?.addEventListener('toggle',event=>{if(event.currentTarget.open)void loadOwnFeedback();});

(() => {
  const total = $('heroTotal'), main = $('submitFormBtn'), copy = $('stickyTotal'), button = $('stickySaveBtn');
  if (!total || !main || !copy || !button) return;
  const sync = () => { copy.textContent = total.textContent.trim(); button.disabled = main.disabled; };
  new MutationObserver(sync).observe(total, {childList: true, characterData: true, subtree: true});
  new MutationObserver(sync).observe(main, {attributes: true, attributeFilter: ['disabled']});
  sync();
})();

for(const id of ['recoveryOpen','recoveryCreateOpen']){
  $(id)?.addEventListener('click',async()=>{
    try{await loadOptionalModule('recovery');KomunalkaRecovery[id]();}
    catch{showToast('Не вдалося відкрити відновлення. Перевірте зв’язок.','❌');}
  });
}
