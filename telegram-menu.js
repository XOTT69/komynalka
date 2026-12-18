import {createOpaqueToken} from './password-auth.js';
import './reminders.js';
const R=globalThis.KomunalkaReminders;
const money=cents=>(cents/100).toLocaleString('uk-UA',{minimumFractionDigits:2,maximumFractionDigits:2})+' ₴';
const title=a=>String(a.name||'Мій дім').replace(/[\r\n]/g,' ').slice(0,55);
const meters={
 w:['wCur','Холодна вода','showWater'],h:['hwCur','Гаряча вода','showHotWater'],
 d:['dCur','Світло · день','showElectro'],n:['nCur','Світло · ніч','showElectro'],g:['gCur','Газ','showGas']
};
const available=(a,k)=>Object.hasOwn(meters,k)&&(a.prefs?.[meters[k][2]]??k!=='h')&&(k!=='n'||a.prefs?.electroTwoZone===true);
const period=m=>/^20\d\d-(0[1-9]|1[0-2])$/.test(m);
const previous=({year,month})=>R.monthKey(month===1?year-1:year,month===1?12:month-1);
const active=value=>(value.addresses||[]).filter(a=>!a.archivedAt);
function ledger(a){
 const groups=new Map();
 for(const r of a.records||[]){
   if(!period(r.month))continue;
   if(groups.has(r.month)||r.total==null||!Number.isFinite(Number(r.total))||Number(r.total)<0){groups.set(r.month,null);continue;}
   const total=Math.round(r.total*100);
   const paid=r.paymentStatus==='paid'||(!r.paymentStatus&&r.paid)?total:r.paymentStatus==='partial'?Math.max(0,Math.min(total,Math.round(Number(r.paidAmount||0)*100)||0)):0;
   groups.set(r.month,{total,paid,left:total-paid,record:r});
 }
 return new Map([...groups].sort(([a],[b])=>b.localeCompare(a)));
}
function report(a,month){
 const rows=ledger(a),r=rows.get(month),head='📊 '+title(a)+' · '+month;
 if(!r)return head+'\n'+(rows.has(month)?'Перевірте дублікати або суму в історії.':'Немає рахунку за цей місяць.');
 const parts=[head,'Нараховано · '+money(r.total),'Сплачено · '+money(r.paid),'Залишок · '+money(r.left)];
 for(const [key,label] of [['water','Вода'],['hotWater','Гаряча вода'],['electro','Світло'],['gas','Газ'],['custom','Інші послуги']]){
   const cost=r.record[key+'Cost'];if(cost>0)parts.push(label+' · '+money(Math.round(cost*100)));
 }
 return parts.join('\n');
}
export const menu='🏠 /homes — вибрати адресу\n🧾 /bills — рахунки\n💳 /debt — залишок\n📊 /report — звіт за останній запис або /report 2026-11\n🔢 /reading — передати показник\n🔔 /pay 20 — нагадати 20 числа про залишок за минулі місяці\n📅 /auto on — звіт за минулий місяць 1 числа\n/pay off і /auto off — вимкнути для адреси\n/stop — від’єднати Telegram';
export const keyboard=[['/homes','/bills','/debt'],['/reading','/report','/menu'],['/pay','/auto']];
export async function command(ctx,state,tg,body,now=new Date()){
 const reply=(text,keys=keyboard)=>Response.json({text,keys});
 if(!tg.chatId||tg.chatId!==body.chatId)return reply('Підключіть Telegram у налаштуваннях Комуналки.',null);
 if(!tg.access)return reply('Увімкнено лише нагадування. Для команд від’єднайте Telegram у застосунку й підключіть знову з доступом до рахунків.',null);
 const homes=active(state.value),date=R.calendar(now),current=R.monthKey(date.year,date.month);
 const [cmd,arg,value,month=current,...rest]=body.text.trim().split(/\s+/);
 if(!homes.length)return reply('Немає активних адрес.');
 const save=async patch=>ctx.storage.put('telegram',{...tg,...patch});
 const list=()=>reply('Оберіть адресу\n'+homes.map((a,i)=>'/home_'+(i+1)+' · '+title(a)).join('\n'));
 if(cmd==='/homes')return list();
 if(/^\/home_\d+$/.test(cmd)){
   const home=homes[Number(cmd.slice(6))-1];if(!home)return list();
   await save({selected:String(home.id),pendingReading:null});
   return reply('🏠 '+title(home)+'\n'+menu);
 }
 const a=homes.find(h=>String(h.id)===tg.selected)||(!tg.selected&&homes.length===1?homes[0]:null);
 if(!a)return list();
 const id=String(a.id),head='🏠 '+title(a)+'\n',rows=ledger(a);
 const valid=[...rows].filter(([,r])=>r),warning=valid.length<rows.size?'\nПропущено дублікати або некоректні суми. Перевірте історію.':'';
 if(cmd==='/report'){
   const key=arg||rows.keys().next().value;
   return reply(!key?head+'Ще немає рахунків.':period(key)?report(a,key):'Вкажіть місяць у форматі /report 2026-11');
 }
 if(cmd==='/bills'||cmd==='/debt'){
   const items=cmd==='/debt'?valid.filter(([,r])=>r.left>0):valid;
   const total=items.reduce((sum,[,r])=>sum+r.left,0);
   return reply(head+'Залишок за всіма записами · '+money(total)+'\n'+items.slice(0,12).map(([key,r])=>key+' · '+money(r.total)+' · залишок '+money(r.left)).join('\n')+(items.length>12?'\nПоказано останні 12.':'')+warning);
 }
 const key='address:'+id,settings=tg.schedules?.[key]||{};
 if(cmd==='/pay'||cmd==='/auto'){
   const pay=cmd==='/pay';
   if(value||!(pay?/^(off|[1-9]|[12]\d|3[01])$/:/^(on|off)$/).test(arg||''))return reply(head+(pay?'День нагадування · '+(settings.day||'вимкнено')+'\n/pay 20 або /pay off. Якщо місяць коротший, нагадаємо в останній день.':'Звіт 1 числа · '+(settings.auto?'увімкнено':'вимкнено')+'\n/auto on або /auto off'));
   const next={...settings,...(pay?{day:arg==='off'?0:Number(arg)}:{auto:arg==='on'})};
   await save({schedules:{...tg.schedules,[key]:next}});
   await ctx.storage.setAlarm(+now+5000);
   return reply(head+(pay?'День нагадування · '+(next.day||'вимкнено'):'Звіт 1 числа · '+(next.auto?'увімкнено':'вимкнено'))+'\nЧас за Києвом · '+R.notificationTime(state.value.accountSettings||{}));
 }
 if(cmd==='/cancel'){await save({pendingReading:null});return reply('Скасовано.');}
 if(cmd==='/reading'||cmd.startsWith('/confirm_')){
   if(!['owner','edit'].includes(a.prefs?.familyRole||'owner'))return reply('Для цієї адреси доступний лише перегляд.');
   if(cmd==='/reading'){
     if(!available(a,arg)||!/^\d{1,10}([.,]\d{1,6})?$/.test(value||'')||!period(month)||month>current||rest.length){
       const codes=Object.keys(meters).filter(k=>available(a,k));
       return reply(head+(codes.length?'Введіть поточний показник, наприклад /reading '+codes[0]+' 123,5 '+current+'\n'+codes.map(k=>k+' — '+meters[k][1]).join('\n')+'\nБез місяця використаємо '+current+'. Показник отримає власник у застосунку.':'Увімкніть лічильники в застосунку.'));
     }
     const code=crypto.randomUUID().slice(0,8),reading=Number(value.replace(',','.'));
     await save({pendingReading:{code,id,month,reading,meter:arg,until:+now+600000}});
     return reply(head+meters[arg][1]+' · '+reading+' · '+month+'\nПередати до Комуналки для перевірки? Постачальнику нічого не надсилається.',[['/confirm_'+code,'/cancel']]);
   }
   const p=tg.pendingReading;
   if(!p||p.id!==id||p.until<=+now||cmd!=='/confirm_'+p.code||!available(a,p.meter))return reply('Підтвердження недійсне. Почніть із /reading.');
   const family=await ctx.storage.get('family')||{grants:[],joined:[],events:[],actor:createOpaqueToken()};
   const entry={type:'reading',at:+now,name:'Telegram',addressId:a.id,month:p.month,meter:meters[p.meter][0],reading:p.reading};
   family.events=[entry,...family.events].slice(0,60);
   await ctx.storage.put({family,telegram:{...tg,pendingReading:null}});
   return reply(head+'Показник передано. Відкрийте «Сімейний доступ» у Комуналці, щоб перевірити його й перенести в чернетку.');
 }
 return reply(head+menu);
}

export async function scheduledMessages(ctx,env,tg,value,now,send){
 if(!tg.access||!env.TG_BOT_TOKEN)return;
 const date=R.calendar(now),current=R.monthKey(date.year,date.month),last=previous(date);
 const end=new Date(Date.UTC(date.year,date.month,0)).getUTCDate();
 for(const a of active(value)){
   const s=tg.schedules?.['address:'+a.id];if(!s)continue;
   const lines=[];
   if(s.auto&&date.day===1&&s.reportSent!==current)lines.push(report(a,last));
   const due=s.day&&date.day===Math.min(end,s.day)&&s.paymentSent!==current;
   if(due){
     const left=[...ledger(a)].reduce((n,[m,r])=>n+(m<current&&r?r.left:0),0);
     if(left>0)lines.push('🔔 '+title(a)+' · залишок за попередні місяці '+money(left)+'\nПеревірте оплати у Комуналці.');
   }
   if(!lines.length)continue;
   const status=await send(env,tg.chatId,lines.join('\n\n'));
   if(status>=200&&status<300){
     if(s.auto&&date.day===1)s.reportSent=current;
     if(due)s.paymentSent=current;
     await ctx.storage.put('telegram',tg);
   }else{await ctx.storage.setAlarm(+now+1800000);break;}
 }
}
