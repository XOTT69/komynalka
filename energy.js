(function(global){
  'use strict';
  const defaults={days:30,wh:2048,limit:2400,charge:100,reserve:10,eff:85,idle:0,target:10};
  const valid=(v,max,min=0)=>Number.isFinite(v)&&v>=min&&v<=max;
  function estimate(p,t,two){
    if(!Number.isInteger(p.days)||!valid(p.days,31,1)||!valid(p.wh,1e6,1)||!valid(p.limit,1e6,1)||
      !valid(p.charge,100)||!valid(p.reserve,p.charge)||!valid(p.eff,100,1)||!valid(p.idle,1e5)||!valid(p.target,744,0.01))return null;
    let day=0,night=0,load=0;
    const rows=[];
    for(const d of p.devices){
      if(!valid(d.watts,1e5,0.01)||!valid(d.hours,24)||!valid(d.night,Math.min(8,d.hours))||d.hours-d.night>16)return null;
      const k=d.watts*p.days/1000;
      day+=k*(d.hours-d.night);night+=k*d.night;
      rows.push({kwh:k*d.hours,weight:k*(d.hours-(two?d.night*(1-t.nightCoef):0))});
      if(d.backup)load+=d.watts;
    }
    const cost=(a,b)=>global.KomunalkaModel.electricity(a,b,t,p.winter);
    const base=cost(day+night,0),zoned=cost(day,night),total=two?zoned:base;
    const weight=rows.reduce((sum,r)=>sum+r.weight,0);
    for(const r of rows)r.cost=weight?total*r.weight/weight:0;
    const available=p.wh*(p.charge-p.reserve)/100;
    const draw=load*100/p.eff+p.idle;
    return {rows,total,kwh:day+night,saving:base-zoned,load,over:load>p.limit,
      runtime:load&&load<=p.limit?available/draw:null,balance:available-draw*p.target};
  }
  global.KomunalkaEnergy={estimate,open};
  if(!global.document)return;
  const box=document.createElement('dialog');
  box.id='energyDialog';box.setAttribute('aria-labelledby','energyTitle');
  const field=(key,label)=>`<label>${label}<input name="${key}" inputmode="decimal" autocomplete="off" maxlength="10"></label>`;
  const check=(key,label)=>`<label class="tick"><input type="checkbox" name="${key}">${label}</label>`;
  box.innerHTML=`<header><h2 id="energyTitle">Енергетика</h2><button id="energyClose" aria-label="Закрити">✕</button></header>
    <p id="energyAddress"></p>
    <section class="summary"><strong id="energyCost"></strong><p id="energySaving"></p><span id="energyRates"></span></section>
    <div class="pair">${field('days','Днів у місяці')}${check('winter','Зимова пільга')}</div>
    <h3>Ваші прилади</h3>
    <p>Вкажіть загальний час роботи за добу та нічну частину цих годин. Для 30 хв введіть 0,5. Ліміт пільги спільний для всього списку.</p>
    <div id="energyDevices"></div><button id="energyAdd">＋ Додати прилад</button>
    <h3>План відключення</h3><p>Позначте прилади, які працюватимуть одночасно й безперервно. Пускові піки не враховані.</p>
    <section class="summary" aria-live="polite"><strong id="energyRuntime"></strong><p id="energyBalance"></p></section>
    <div class="pair">${field('wh','Ємність, Вт·год')}${field('limit','Вихід, Вт')}${field('charge','Заряд, %')}${field('reserve','Залишити, %')}${field('eff','ККД, %')}${field('idle','Власні витрати, Вт')}${field('target','Тривалість, год')}</div>
    <p>Початкові параметри станції наведено для прикладу. Введіть свої значення. Розрахунок орієнтовний і не впливає на рахунки.</p>
    <p id="energyStatus" role="status"></p><button id="energySave">Зберегти план</button>`;
  document.body.append(box);
  const el=id=>box.querySelector('#energy'+id);
  const input=(root,key)=>root.querySelector('[name="'+key+'"]');
  const number=(root,key)=>{
    const s=input(root,key).value.trim();
    return /^\d+(?:[.,]\d+)?$/.test(s)?Number(s.replace(',','.')):NaN;
  };
  const fmt=n=>n.toLocaleString('uk-UA',{maximumFractionDigits:2});
  const money=n=>n.toLocaleString('uk-UA',{style:'currency',currency:'UAH'});
  const rows=()=>Array.from(el('Devices').children);
  const scope=()=>JSON.stringify([sessionLogin,currentAddressId]);
  const key=()=>'address:'+currentAddressId;
  const current=()=>activeSettings.energy?.[key()];
  const allowed=()=>!isGuest&&activeStore&&canEditData();
  let saved,owner,dirty;
  function add(d){
    const row=document.createElement('section');
    row.innerHTML=`<label>Назва<input name="name" maxlength="60" placeholder="Наприклад, роутер"></label>
      <div class="trio">${field('watts','Вати')}${field('hours','Год/добу')}${field('night','З них уночі')}</div>
      ${check('backup','Від станції')}<div class="line"><b></b><button>Прибрати</button></div>`;
    for(const k of ['name','watts','hours','night'])input(row,k).value=d[k]??'';
    input(row,'backup').checked=!!d.backup;
    row.querySelector('button').onclick=()=>{row.remove();changed();};
    el('Devices').append(row);
  }
  function update(){
    const p=Object.fromEntries(Object.keys(defaults).map(k=>[k,number(box,k)]));
    p.winter=input(box,'winter').checked;
    p.devices=rows().map(r=>({name:input(r,'name').value.trim(),watts:number(r,'watts'),hours:number(r,'hours'),night:number(r,'night'),backup:input(r,'backup').checked}));
    const two=prefs.electroTwoZone;
    el('Add').disabled=p.devices.length>=60;
    const a=estimate(p,tariffs,two);
    el('Rates').textContent='Базова ціна '+money(tariffs.electroBase)+'/кВт·год'+(p.winter?' · '+money(tariffs.electroWinter)+' до '+fmt(tariffs.winterLimit)+' кВт·год':'')+' · ніч '+fmt(tariffs.nightCoef*100)+'%';
    rows().forEach((r,i)=>r.querySelector('b').textContent=a?fmt(a.rows[i].kwh)+' кВт·год · '+money(a.rows[i].cost):'');
    el('Cost').textContent=a?money(a.total)+' · '+fmt(a.kwh)+' кВт·год':'Перевірте поля';
    el('Saving').textContent=a?(two?'Економія за нічним тарифом ':'Одна зона. Можлива економія з двома зонами ')+money(a.saving):'До 16 год удень і 8 уночі. Нічні години входять у загальний час.';
    el('Runtime').textContent=!a?'Перевірте параметри':!a.load?'Оберіть прилади':fmt(a.load)+' Вт · '+(a.over?'Перевищено потужність':fmt(a.runtime)+' год роботи');
    el('Balance').textContent=!a?'Заряд має бути не меншим за резерв. ККД від 1 до 100%.':a.over?'Зменште навантаження на '+fmt(a.load-p.limit)+' Вт':!a.load?'': 'На '+fmt(p.target)+' год '+(a.balance>=0?'вистачить. Запас ':'бракує ')+fmt(Math.abs(a.balance))+' Вт·год';
    return a?p:null;
  }
  function changed(){dirty=true;el('Status').textContent='';update();}
  function open(){
    if(box.open)return;
    saved=KomunalkaData.copy(current());owner=scope();dirty=false;
    el('Address').textContent=currentAddressSnapshot()?.name||'Поточна адреса';
    for(const k of Object.keys(defaults))input(box,k).value=saved?.[k]??defaults[k];
    input(box,'winter').checked=!!saved?.winter;
    el('Devices').replaceChildren();
    if(Array.isArray(saved?.devices))saved.devices.slice(0,60).forEach(add);
    el('Status').textContent=allowed()?'':'Доступний розрахунок без збереження';
    el('Save').hidden=!allowed();update();box.showModal();box.scrollTop=0;
  }
  box.oninput=changed;
  el('Add').onclick=()=>{
    if(rows().length>=60)return;
    add({hours:0,night:0,backup:true});changed();input(el('Devices').lastChild,'name').focus();
  };
  el('Save').onclick=()=>{
    const msg=s=>el('Status').textContent=s;
    if(owner!==scope()||!allowed()||!KomunalkaData.equal(saved,current()))return msg('Дані змінилися. Відкрийте план знову.');
    const p=update();
    if(!p||p.devices.some(d=>!d.name))return msg('Перевірте числа, назви та потужність приладів.');
    const old=activeSettings;
    activeSettings={...old,energy:{...old.energy,[key()]:p}};syncCurrentAddress();
    if(!saveToLocal()){activeSettings=old;return msg('Не вдалося зберегти план. Спробуйте ще раз.');}
    saved=KomunalkaData.copy(p);dirty=false;setSyncState('pending');void flushSync();msg('План збережено на пристрої');
  };
  el('Close').onclick=()=>{if(!dirty||!allowed()||confirm('Закрити без збереження змін?'))box.close();};
  box.oncancel=e=>{e.preventDefault();el('Close').click();};
})(globalThis);
