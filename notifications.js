(function(global){
  const meters={wCur:'Холодна вода',hwCur:'Гаряча вода',dCur:'Світло · день',nCur:'Світло · ніч',gCur:'Газ'};
  const money=value=>value.toLocaleString('uk-UA',{style:'currency',currency:'UAH'});
  const date=iso=>iso.slice(0,10).split('-').reverse().join('.');
  function deadline(month,day){
    const [year,m]=month.split('-').map(Number);
    return new Date(Date.UTC(year,m,Math.min(day,new Date(Date.UTC(year,m+1,0)).getUTCDate()))).toISOString().slice(0,10);
  }
  function collect({address,settings,events,day,now,paid,balance}){
    const R=global.KomunalkaReminders,d=R.calendar(now);
    const today=R.monthKey(d.year,d.month)+'-'+String(d.day).padStart(2,'0');
    const items=[];
    if(R.snoozeUntil(settings,address.id)<=today){
      for(const r of global.KomunalkaMonth.reminders(address,settings,now)){
        if(r.done||!r.available)continue;
        const state=r.overdue?'Термін минув':today===r.end.slice(0,10)?'Останній день':'Передати показники';
        items.push({id:JSON.stringify([r.id,r.cycle,state,r.end]),title:state+' · '+r.label,detail:'До '+date(r.end)+' включно',to:'tasks'});
      }
    }
    const familyPaid=new Set();
    for(const e of events){
      if(String(e.addressId)!==String(address.id)||!['reading','paid'].includes(e.type))continue;
      const payment=e.type==='paid';
      if(payment)familyPaid.add(e.month);
      items.push({id:JSON.stringify([e.at,e.type,e.month,e.meter,e.reading,e.total]),to:'family',
        title:payment?'Позначено оплату · '+money(e.total):(meters[e.meter]||'Показник')+' · '+e.reading,
        detail:e.name+' · за '+e.month+' · '+new Date(e.at).toLocaleString('uk-UA',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Kyiv'})});
    }
    for(const row of [...address.records].sort((a,b)=>b.month.localeCompare(a.month))){
      if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(row.month))continue;
      const left=balance(row),amount=paid(row);
      if(left>=0.005){
        const due=day?deadline(row.month,day):'';
        const days=due?(Date.parse(due)-Date.parse(today))/86400000:Infinity;
        const state=days<0?'Прострочено':days===0?'Сплатити сьогодні':days<=3?'Наближається оплата':'До сплати';
        items.push({id:JSON.stringify(['bill',row.month,left,state,due]),to:'debt',title:state+' · '+money(left),detail:'За '+row.month+(due?' · до '+date(due):'')});
      }
      if(amount>0&&(left>0||!familyPaid.has(row.month))&&row.month>=R.monthKey(d.year-1,d.month)){
        items.push({id:JSON.stringify(['paid',row.month,amount,row.paymentDate]),to:'history',title:(left>0?'Часткова оплата':'Оплачено')+' · '+money(amount),detail:'За '+row.month+(row.paymentDate?' · '+date(row.paymentDate):'')});
      }
    }
    return items;
  }
  const monthLabel=month=>new Date(month+'-01T12:00Z').toLocaleDateString('uk-UA',{month:'long',year:'numeric',timeZone:'UTC'});
  function agenda({address,settings,day,now,paid,balance},offset=0){
    const R=global.KomunalkaReminders,d=R.calendar(now);
    const today=R.monthKey(d.year,d.month)+'-'+String(d.day).padStart(2,'0');
    const first=new Date(Date.UTC(d.year,d.month-1+offset,1,12));
    const last=new Date(Date.UTC(d.year,d.month+offset,0,12));
    const month=first.toISOString().slice(0,7),entries=[],cycles=new Set();
    // A window crossing midnight on the first can touch two consecutive cycles.
    for(const anchor of [first,last]){
      for(const r of global.KomunalkaMonth.reminders(address,settings,anchor)){
        const key=JSON.stringify([r.id,r.cycle]);
        if(cycles.has(key))continue;
        cycles.add(key);
        const start=r.start.slice(0,10),end=r.end.slice(0,10);
        const tone=r.done?'done':today>end?'past':today<start?'future':'active';
        const status=r.done?'Передано':today>end?'Термін минув':today<start?'Заплановано':today===end?'Останній день':'Час передати';
        entries.push({start,end,title:r.label,detail:start===end?date(start):date(start)+' – '+date(end),status,tone});
      }
    }
    for(const row of address.records){
      if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(row.month))continue;
      const end=deadline(row.month,day||1);
      if(!end.startsWith(month))continue;
      const left=balance(row),done=left<0.005,partial=paid(row)>0&&!done;
      const tone=done?'done':!day?'future':end<today?'past':end===today?'active':'future';
      const status=done?'Сплачено':tone==='past'?'Прострочено':tone==='active'?'Оплата сьогодні':partial?'Частково сплачено':'До сплати';
      const amount=done?money(paid(row)):(partial?'Залишок ':'До сплати ')+money(left);
      entries.push({start:day?end:month+'-99',title:'Рахунок за '+monthLabel(row.month),detail:(day?'До '+date(end):'Дату не задано')+' · '+amount,status,tone});
    }
    const until=R.snoozeUntil(settings,address.id);
    const note=!address.prefs?.remindersEnabled?'Нагадування про показники вимкнено.':
      until>today?'Нагадування про показники відкладено до '+date(until)+'.':'Строки передачі показників і оплати за київським часом.';
    return {month,note,entries:entries.sort((a,b)=>a.start.localeCompare(b.start))};
  }
  global.KomunalkaInbox={collect,agenda};
  if(!global.document)return;
  const get=id=>document.getElementById('inbox'+id);
  const bell=get('Bell'),dialog=get('Dialog'),day=get('Day');
  if(!bell)return;
  for(let i=1;i<=31;i++)day.add(new Option(i,i));
  let key='',seen=new Set(),events=[],items=[],onlyNew=false,last=0,pending=false,version=0;
  const scope=()=>isGuest||!sessionLogin?'':JSON.stringify(['inbox',sessionLogin,String(currentAddressId)]);
  function save(){
    try{localStorage.setItem(key,JSON.stringify({day:Number(day.value),read:[...seen].slice(-500)}));}
    catch{showToast('Не вдалося зберегти налаштування на пристрої','⚠️');}
  }
  let calendarOpen=false,offset=0;
  function drawCalendar(data){
    const {month,entries,note}=agenda(data,offset);
    get('Month').textContent=monthLabel(month);
    get('Note').textContent=note;
    const list=get('Agenda');
    list.replaceChildren();
    for(const {title,detail,status,tone} of entries){
      const row=document.createElement('li');
      row.dataset.tone=tone;
      for(const [tag,value] of [['strong',title],['span',status],['small',detail]]){
        const part=document.createElement(tag);
        part.textContent=value;row.append(part);
      }
      list.append(row);
    }
    if(!entries.length)get('Note').textContent+=' На цей місяць подій немає.';
  }
  function draw(){
    if(!key||scope()!==key)return;
    const address=currentAddressSnapshot();
    const data={address,settings:activeSettings,events,day:Number(day.value),now:new Date(),paid:getPaidAmount,balance:getOutstandingAmount};
    items=collect(data);
    const count=items.filter(item=>!seen.has(item.id)).length;
    bell.lastElementChild.textContent=count>99?'99+':count;
    bell.lastElementChild.hidden=!count;
    bell.setAttribute('aria-label','Сповіщення · нових '+count);
    if(!dialog.open)return;
    get('Home').textContent=address.name+' · нових '+count;
    get('Calendar').setAttribute('aria-pressed',String(calendarOpen));
    get('Messages').setAttribute('aria-pressed',String(!calendarOpen));
    get('Feed').hidden=calendarOpen;
    get('Schedule').hidden=!calendarOpen;
    if(calendarOpen)drawCalendar(data);
    get('Read').disabled=!count;
    get('Filter').setAttribute('aria-pressed',String(onlyNew));
    const list=get('List');
    list.replaceChildren();
    for(const item of items){
      const fresh=!seen.has(item.id);
      if(!fresh&&onlyNew)continue;
      const button=document.createElement('button'),info=document.createElement('small');
      button.type='button';button.dataset.new=String(fresh);
      button.textContent=item.title;info.textContent=item.detail;button.append(info);
      button.onclick=()=>{
        if(scope()!==key)return;
        seen.add(item.id);save();dialog.close();draw();
        if(item.to==='family'){switchTab('tabSettings');openSettingsPanel('family');}
        if(item.to==='tasks')document.getElementById('monthlyTasks').scrollIntoView({block:'center'});
        if(item.to==='debt')document.getElementById('dashDebtCard').click();
        if(item.to==='history'){
          document.getElementById('searchRecords').value='';
          document.querySelector('#filterButtons [data-filter="all"]').click();switchTab('tabHistory');
        }
      };
      list.append(button);
    }
    if(!list.childElementCount)list.textContent=onlyNew?'Нових сповіщень немає':'Сповіщень поки немає';
  }
  async function sync(){
    const token=version;
    pending=true;last=Date.now();get('Status').textContent='Оновлюємо сімейні події…';
    try{
      const signal=AbortSignal.timeout(12000);
      const config=await (await secureFetch('GET',{'family-config':1},null,{signal})).json();
      if(token!==version||scope()!==key)return;
      if(config.familyVersion!==1)throw Error();
      const response=await secureFetch('POST',{},{action:'family',op:'list'},{signal});
      const data=await response.json();
      if(token!==version||scope()!==key)return;
      if(!response.ok||!data.success||!Array.isArray(data.events))throw Error();
      events=data.events;get('Status').textContent='';draw();
    }catch{
      if(token===version)get('Status').textContent='Сімейні події не оновлено. Відкрийте сповіщення ще раз, щоб повторити.';
    }finally{if(token===version)pending=false;}
  }
  function refresh(force=false){
    const next=scope();
    if(next!==key){
      calendarOpen=false;offset=0;get('Agenda').replaceChildren();get('Note').textContent='';
      dialog.close();key=next;version++;events=[];onlyNew=false;pending=false;last=0;
      seen=new Set();day.value='0';get('List').replaceChildren();get('Home').textContent='';
      try{
        const saved=JSON.parse(localStorage.getItem(key));
        if(Array.isArray(saved?.read))seen=new Set(saved.read);
        if(saved?.day>=1&&saved.day<=31)day.value=saved.day;
      }catch{}
    }
    bell.hidden=!key;
    if(!key)return;
    draw();
    if(!pending&&(force||Date.now()-last>300000))sync();
  }
  get('Calendar').onclick=()=>{calendarOpen=true;draw();};
  get('Messages').onclick=()=>{calendarOpen=false;draw();};
  get('Prev').onclick=()=>{offset--;draw();};
  get('Next').onclick=()=>{offset++;draw();};
  get('Settings').onclick=()=>{
    if(!key||scope()!==key)return;
    dialog.close();switchTab('tabSettings');openSettingsPanel('reminders');
  };
  bell.onclick=()=>{offset=0;calendarOpen=false;refresh(true);if(key){dialog.showModal();draw();dialog.scrollTop=0;}};
  get('Close').onclick=()=>dialog.close();
  get('Filter').onclick=()=>{onlyNew=!onlyNew;draw();};
  get('Read').onclick=()=>{items.forEach(i=>seen.add(i.id));save();draw();};
  day.onchange=()=>{save();draw();};
  function resume(){if(key&&!document.hidden&&!document.getElementById('appScreen').classList.contains('hidden'))refresh();}
  document.addEventListener('visibilitychange',resume);
  setInterval(resume,60000);
  global.KomunalkaInbox.refresh=refresh;
})(globalThis);
