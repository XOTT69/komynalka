// build.mjs replaces these with the complete, content-addressed release manifest.
const CACHE_NAME = 'komunalka-dev';
const PRECACHE_URLS = ['./index.html','./app.js','./sync-queue.js','./data-store.js','./data-model.js','./export-tools.js','./record-card.js','./styles/tokens.css','./styles/app.css','./icon-192.png','./icon-512.png'];
self.addEventListener('install',event=>{
  event.waitUntil(caches.open(CACHE_NAME).then(cache=>cache.addAll(PRECACHE_URLS.map(url=>new Request(url,{cache:'reload'})))));
});
self.addEventListener('activate',event=>{
  event.waitUntil(caches.keys().then(names=>Promise.all(names.filter(name=>name.startsWith('komunalka-')&&name!==CACHE_NAME).map(name=>caches.delete(name)))).then(()=>self.clients.claim()));
});
self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET')return;
  const url=new URL(event.request.url);
  if(url.origin!==self.location.origin)return;
  const path=url.pathname;
  // OAuth helpers contain live state and must never use the offline app shell.
  if(path.startsWith('/__/auth/')||path==='/__/firebase/init.json')return;
  const isApp=event.request.mode === 'navigate' && (path.endsWith('/')||path.endsWith('/index.html'));
  if(isApp){event.respondWith(caches.open(CACHE_NAME).then(cache=>cache.match('./index.html')).then(cached=>cached||fetch(event.request)));return;}
  event.respondWith(caches.open(CACHE_NAME).then(cache=>cache.match(event.request,{ignoreSearch:true})).then(cached=>cached||fetch(event.request)));
});
self.addEventListener('message',event=>{if(event.data?.type==='GET_VERSION')event.ports?.[0]?.postMessage({version:CACHE_NAME});if(event.data?.type==='SKIP_WAITING')self.skipWaiting();});
function reminderTarget(data={},action=''){
  const {addressId,reminder}=data;
  const hasAddress=typeof addressId==='string'&&addressId.length>0&&addressId.length<=200;
  let query=hasAddress?'?address='+encodeURIComponent(addressId):'';
  const direct=hasAddress&&typeof reminder?.id==='string'&&reminder.id.length>0&&reminder.id.length<=120&&/^\d{4}-(0[1-9]|1[0-2])$/.test(reminder.cycle);
  if(direct&&action!=='reminders')query+='&reminder='+encodeURIComponent(reminder.id)+'&month='+reminder.cycle;
  const readings=action==='readings'||(direct&&action!=='reminders');
  return './index.html'+query+(readings?'#calc':'#reminders');
}
self.addEventListener('push',event=>{
  let data={title:'Комуналка',body:'Перевірте нагадування у застосунку.'};
  try{if(event.data)data={...data,...event.data.json()};}catch{}
  const target={addressId:data.addressId,reminder:data.reminder};
  event.waitUntil(self.registration.showNotification(String(data.title).slice(0,100),{body:String(data.body).slice(0,500),icon:'icon-192.png',badge:'badge-96.png',tag:String(data.tag||'komunalka-reminder'),renotify:false,data:{...target,url:reminderTarget(target)},actions:[{action:'readings',title:'Відкрити показники або лист'},{action:'reminders',title:'Нагадування'}]}));
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const target=reminderTarget(event.notification.data||{},event.action);
  event.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(async windows=>{
    const current=windows.find(client=>{
      const url=new URL(client.url);
      return url.origin===self.location.origin&&['/','/index.html'].includes(url.pathname)&&!url.searchParams.has('share');
    });
    if(current?.navigate){
      try{const navigated=await current.navigate(target);if(navigated)return (navigated.focus?navigated:current).focus();}catch{}
    }
    return self.clients.openWindow(target);
  }));
});
