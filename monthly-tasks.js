/* Derived monthly status. Reading it never changes account history. */
(function(global){
  const R=global.KomunalkaReminders;
  const definitions=[['water','Вода','showWater',['wCur'],'waterCost'],['hotWater','Гаряча вода','showHotWater',['hwCur'],'hotWaterCost'],['electro','Світло','showElectro',['dCur','nCur'],'electroCost'],['gas','Газ','showGas',['gCur'],'gasCost']];
  function readings(address,month){
    const rec=(address.records||[]).find(r=>r.month===month),p=address.prefs||{};
    const services=definitions.filter(([, ,pref])=>p[pref]===true||(p[pref]===undefined&&pref!=='showHotWater')).map(([id,label,,fields,cost])=>({id,label,done:Boolean(rec&&(id==='electro'&&rec._enteredCurrent?rec._filled?.electro===true&&rec._enteredCurrent.dCur===true&&((rec.calculationMode?.twoZone??p.electroTwoZone)!==true||rec._enteredCurrent.nCur===true):typeof rec._filled?.[id]==='boolean'?rec._filled[id]:Number(rec[cost])>0||fields.some(field=>Number(rec[field])>0)))}));
    for(const service of address.customServices||[])if(!service.archivedAt)services.push({id:String(service.id),label:service.name||'Інша послуга',done:Boolean(rec?.customData&&Object.prototype.hasOwnProperty.call(rec.customData,service.id))});
    return {month,record:rec,services,done:services.filter(s=>s.done).length,total:services.length};
  }
  const dateAt=(year,month,day)=>{const d=new Date(Date.UTC(year,month-1,1,12));d.setUTCDate(Math.min(day,new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate()));return d;};
  function reminders(address,settings,now=new Date()){
    if(address.prefs?.remindersEnabled!==true)return [];
    const d=R.calendar(now);
    return R.schedule(address,settings).filter(r=>r.active&&r.enabled!==false).map(rem=>{
      const wrap=rem.startDay>rem.endDay,previous=wrap&&d.day<=Math.min(rem.endDay,new Date(Date.UTC(d.year,d.month,0)).getUTCDate());
      const start=dateAt(d.year,d.month-(previous?1:0),rem.startDay),end=dateAt(d.year,d.month+(wrap&&!previous?1:0),rem.endDay),cycle=R.monthKey(start.getUTCFullYear(),start.getUTCMonth()+1);
      const today=dateAt(d.year,d.month,d.day);
      return {...rem,start:start.toISOString(),end:end.toISOString(),cycle,done:address.prefs.reminderCompletions?.[rem.id]===cycle,available:today>=start,overdue:today>end};
    });
  }
  function nextAction(input,items,outstanding,emailIds=[]){
    if(input.total===0)return {kind:'setup'};
    const pending=items.filter(item=>!item.done).sort((a,b)=>a.end.localeCompare(b.end));
    const active=pending.find(item=>item.available);
    for(const item of pending){
      if(!item.available)continue;
      const emailId=emailIds.find(id=>(id===item.id||(item.id==='water'&&id==='hotWater'))&&
        ((item.cycle&&input.month&&item.cycle!==input.month)||input.services.some(service=>service.id===id&&service.done)));
      if(emailId)return {kind:'email',reminder:item,serviceId:emailId};
    }
    const missing=input.services.find(service=>!service.done);
    if(missing)return {kind:'readings',serviceId:missing.id};
    if(active)return {kind:'transfer',reminder:active,serviceId:null};
    if(outstanding>0)return {kind:'payment'};
    if(pending.length)return {kind:'transfer',reminder:pending[0],serviceId:null};
    return {kind:'review'};
  }
  global.KomunalkaMonth=Object.freeze({readings,reminders,nextAction});
})(globalThis);

/* Default limits are per address. A year stores only exceptions and its goal. */
(function(global){
  const key=id=>'address:'+String(id);
  const amount=n=>Number.isFinite(Number(n))&&Number(n)>0?Math.round(Number(n)*100)/100:0;
  function read(settings,id){
    const plan=settings?.budgets?.[key(id)];
    return {base:amount(plan?.base??settings?.k_budget),years:plan?.years||{}};
  }
  function limit(plan,month){
    return amount(plan.years[month.slice(0,4)]?.months?.[month])||plan.base;
  }
  function write(settings,id,base,year,goal,months){
    const old=read(settings,id);
    const years=year?{...old.years,[year]:{goal,months}}:old.years;
    return {...settings,budgets:{...settings.budgets,[key(id)]:{base,years}}};
  }
  function summary(plan,year,records,today){
    const months=Array.from({length:12},(_,i)=>{
      const month=year+'-'+String(i+1).padStart(2,'0');
      const entries=records.filter(r=>r.month===month);
      const total=entries[0]?.total;
      const valid=entries.length===1&&global.KomunalkaModel.nonnegative(total);
      const actual=valid&&month<=today?Math.round(Number(total)*100):null;
      const budget=Math.round(limit(plan,month)*100);
      return {month,budget,actual,duplicate:entries.length>1,delta:budget&&actual!==null?budget-actual:null};
    });
    const tracked=months.filter(m=>m.delta!==null);
    const sum=(rows,k)=>rows.reduce((s,r)=>s+r[k],0);
    return {months,planned:sum(months,'budget'),covered:months.filter(m=>m.budget).length,
      goal:Math.round(amount(plan.years[year]?.goal)*100),count:tracked.length,
      spent:sum(tracked,'actual'),saved:sum(tracked,'delta')};
  }
  function outlook(plan,records,today){
    const [y,m]=today.split('-').map(Number);
    const month=m===12?(y+1)+'-01':y+'-'+String(m+1).padStart(2,'0');
    const budget=Math.round(limit(plan,month)*100);
    const prediction=budget&&global.KomunalkaModel.forecast(records,month);
    if(!prediction)return null;
    const expected=Math.round(prediction.predicted*100);
    return {month,budget,expected,excess:expected-budget};
  }
  global.KomunalkaBudget=Object.freeze({read,write,limit,summary,outlook});
})(globalThis);
