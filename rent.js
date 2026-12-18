(function(global){
  'use strict';
  const money=n=>(n/100).toLocaleString('uk-UA',{minimumFractionDigits:2,maximumFractionDigits:2})+' ₴';
  const validMonth=m=>/^20\d{2}-(0[1-9]|1[0-2])$/.test(m);
  const cents=value=>{
    const s=String(value??'').trim().replace(',','.');
    return /^\d{1,9}(\.\d{1,2})?$/.test(s)?Math.round(Number(s)*100):null;
  };
  function utilities(records,month){
    const rows=records.filter(r=>r.month===month);
    if(rows.length!==1)return null;
    const total=rows[0].total;
    return total!=null&&String(total).trim()!==''&&Number.isFinite(+total)&&+total>=0&&+total<1e9?Math.round(total*100):null;
  }
  const key=id=>'address:'+id;
  const read=(settings,id)=>settings.rentals?.[key(id)]||{};
  const valid=r=>r&&typeof r.tenant==='string'&&[r.rent,r.utilities,r.received].every(n=>Number.isSafeInteger(n)&&n>=0&&n<1e11);
  function write(settings,id,month,row){
    if(!validMonth(month)||!valid(row))throw Error('INVALID_RENT');
    const old=read(settings,id);
    return {...settings,rentals:{...settings.rentals,[key(id)]:{...old,[month]:row}}};
  }
  const balance=r=>r.rent+r.utilities-r.received;
  const label=n=>n>0?'До сплати':n<0?'Переплата':'Оплачено';
  function invoice(home,month,row){
    return ['Рахунок за '+month,home,row.tenant?'Орендар · '+row.tenant:'','',
      'Оренда · '+money(row.rent),'Комунальні послуги · '+money(row.utilities),
      'Разом · '+money(row.rent+row.utilities),'Отримано · '+money(row.received),
      label(balance(row))+' · '+money(Math.abs(balance(row)))].filter((s,i)=>i!==2||s).join('\n');
  }
  const api=global.KomunalkaRent={cents,utilities,read,write,balance,invoice};
  if(!global.document)return;
  const dialog=document.createElement('dialog');
  dialog.id='rentDialog';dialog.setAttribute('aria-labelledby','rentTitle');
  dialog.innerHTML=`
   <div class="rent-head"><div><h2 id="rentTitle">Орендодавець</h2><p id="rentHome"></p></div><button type="button" id="rentClose" aria-label="Закрити">×</button></div>
   <label>Місяць рахунку<input id="rentMonth" type="month" min="2000-01" max="2099-12" required></label>
   <div class="rent-total" aria-live="polite"><span id="rentState"></span><strong id="rentBalance"></strong><small id="rentSum"></small></div>
   <form id="rentForm" autocomplete="off">
    <label>Орендар · за бажанням<input id="rentTenant" maxlength="70" placeholder="Ім’я або позначення"></label>
    <div class="rent-fields">
      <label>Оренда, ₴<input id="rentFee" inputmode="decimal" required placeholder="0,00"></label>
      <label>Комунальні, ₴<input id="rentUtilities" inputmode="decimal" required placeholder="0,00"></label>
    </div>
    <p id="rentSource"></p><button type="button" id="rentImport">Взяти суму з розрахунку</button>
    <label>Усього отримано за цей місяць, ₴<input id="rentReceived" required inputmode="decimal"></label>
    <p>Для часткової оплати вкажіть загальну суму всіх внесків орендаря за цей місяць. Оплати постачальникам обліковуються окремо.</p>
    <div class="rent-actions"><button id="rentSave" type="submit">Зберегти рахунок</button><button id="rentReset" type="button">Скасувати зміни</button></div>
   </form>
   <p id="rentStatus" role="status"></p>
   <button type="button" id="rentVoid" hidden>Скасувати рахунок</button>
   <section id="rentPreview" hidden><h3>Рахунок для орендаря</h3>
    <textarea readonly id="rentText" aria-label="Текст рахунку" rows="9"></textarea>
    <div class="rent-actions"><button id="rentCopy" type="button">Скопіювати</button><button id="rentDownload" type="button">Завантажити .txt</button></div>
   </section>
   <section><h3>Історія за адресою</h3><p id="rentDebt"></p><div id="rentHistory"></div></section>`;
  document.body.append(dialog);
  const el=id=>dialog.querySelector('#rent'+id);
  const scope=()=>JSON.stringify([sessionLogin,String(currentAddressId)]);
  const allowed=()=>!isGuest&&getFamilyRole()==='owner'&&activeStore;
  let owner,month,saved,source,dirty=false;
  const status=text=>el('Status').textContent=text;
  const display=n=>n==null?'':(n/100).toFixed(2).replace('.',',');
  const current=()=>read(activeSettings,currentAddressId);
  const row=()=>({tenant:el('Tenant').value.trim(),rent:cents(el('Fee').value),utilities:cents(el('Utilities').value),received:cents(el('Received').value)});
  function clear(){
    owner=null;dirty=false;saved=null;el('Form').reset();el('Text').value='';el('History').replaceChildren();
    for(const name of ['Home','Debt','Source','State','Balance','Sum','Status'])el(name).textContent='';
    el('Preview').hidden=true;
  }
  function active(){
    if(!dialog.open||owner!==scope()||!allowed()){dialog.close();clear();return false;}
    return true;
  }
  function update(){
    const r=row(),ok=valid(r),left=ok?balance(r):0;
    el('State').textContent=ok?label(left):'Заповніть суми';
    el('Balance').textContent=ok?money(Math.abs(left)):'—';
    el('Sum').textContent=ok?'Разом '+money(r.rent+r.utilities)+' · отримано '+money(r.received):'Вкажіть 0, якщо нарахування немає.';
    el('Reset').hidden=!dirty;el('Month').disabled=dirty;
    el('Void').hidden=dirty||!valid(saved);
    el('Void').textContent=saved?.voided?'Відновити рахунок':'Скасувати рахунок';
    el('Form').hidden=Boolean(saved?.voided)&&!dirty;
    if(saved?.voided&&!dirty){el('State').textContent='Рахунок скасовано';el('Balance').textContent='—';el('Sum').textContent='Не враховується в заборгованості';}
    el('Preview').hidden=dirty||!valid(saved)||Boolean(saved.voided);
    el('Text').value=el('Preview').hidden?'':invoice(currentAddressSnapshot().name,month,saved);
    el('Import').hidden=source===null||source===r.utilities;
    el('Source').textContent=source===null?'Немає однозначного розрахунку. Введіть суму вручну.':
      'Нараховано за адресою · '+money(source)+(source!==r.utilities?' · сума в рахунку відрізняється.':'');
  }
  function history(){
    const list=el('History');list.replaceChildren();
    let debt=0,credit=0;
    for(const [m,r] of Object.entries(current()).sort(([a],[b])=>b.localeCompare(a))){
      if(!validMonth(m)||!valid(r))continue;
      const b=balance(r);if(!r.voided){debt+=Math.max(0,b);credit+=Math.max(0,-b);}
      const button=document.createElement('button');button.type='button';
      const name=document.createElement('span'),amount=document.createElement('strong');
      name.textContent=m+(r.tenant?' · '+r.tenant:'');
      amount.textContent=r.voided?'Скасовано':label(b)+' · '+money(Math.abs(b));
      button.append(name,amount);button.setAttribute('aria-pressed',String(month===m));
      button.onclick=()=>{
        if(!active())return;
        if(dirty){status('Збережіть або скасуйте зміни перед переходом.');el('Status').scrollIntoView?.();return;}
        load(m);dialog.scrollTop=0;
      };
      list.append(button);
    }
    el('Debt').textContent=list.childElementCount?'До сплати за всі місяці · '+money(debt)+' · переплати окремо '+money(credit):'Збережених рахунків ще немає.';
  }
  function load(m){
    month=m;dirty=false;el('Month').value=m;status('');
    saved=KomunalkaData.copy(current()[m]);
    source=utilities(records,m);
    const prior=Object.keys(current()).filter(k=>validMonth(k)&&k<m&&valid(current()[k])&&!current()[k].voided).sort().at(-1);
    const template=saved||current()[prior];
    el('Home').textContent=currentAddressSnapshot().name;
    el('Tenant').value=template?.tenant||'';
    el('Fee').value=display(template?.rent);
    el('Utilities').value=display(saved?.utilities??source);
    el('Received').value=display(saved?.received??0);
    if(!saved&&prior)status('Оренду й орендаря підставлено за '+prior+'. Перевірте перед збереженням.');
    update();history();
  }
  el('Month').onchange=()=>{
    if(!active())return;
    const m=el('Month').value;
    if(!validMonth(m)||dirty){el('Month').value=month;return;}
    load(m);
  };
  el('Form').oninput=()=>{if(active()){dirty=true;status('Є незбережені зміни.');update();}};
  el('Reset').onclick=()=>{if(active())load(month);};
  el('Import').onclick=()=>{
    if(!active())return;
    source=utilities(records,month);
    if(source!==null){el('Utilities').value=display(source);dirty=true;}
    update();
  };
  function fresh(){
    if(!active())return false;
    if(!KomunalkaData.equal(saved,current()[month])){
      dirty=true;update();status('Рахунок змінився. Скасуйте зміни, щоб відкрити нову версію.');return false;
    }
    return true;
  }
  function persist(r,message){
    const old=activeSettings;
    activeSettings=write(old,currentAddressId,month,r);syncCurrentAddress();
    if(!saveToLocal()){activeSettings=old;return status('Не вдалося зберегти. Введені суми залишилися у формі.');}
    setSyncState('pending');void flushSync();load(month);status(message);
  }
  el('Void').onclick=()=>{
    if(!fresh()||dirty||!valid(saved))return;
    if(!saved.voided&&!confirm('Виключити рахунок за '+month+' з підсумків? Його можна відновити в історії.'))return;
    persist({...saved,voided:!saved.voided},saved.voided?'Рахунок відновлено.':'Рахунок скасовано.');
  };
  el('Form').onsubmit=e=>{
    e.preventDefault();if(!fresh())return;
    const r=row();
    if(!valid(r))return status('Введіть невід’ємні суми до 9 цифр і до двох знаків після коми.');
    const latest=utilities(records,month);
    if(latest!==source){
      source=latest;dirty=true;update();return status('Розрахунок комунальних змінився. Перевірте суму й збережіть ще раз.');
    }
    persist(r,'Збережено на пристрої. Рахунок готовий.');
  };
  el('Copy').onclick=async()=>{
    if(!fresh()||dirty||!saved)return;
    try{await navigator.clipboard.writeText(el('Text').value);status('Рахунок скопійовано.');}
    catch{el('Text').select();status('Скопіюйте виділений текст.');}
  };
  el('Download').onclick=()=>{
    if(!fresh()||dirty||!saved)return;
    const link=document.createElement('a');
    link.href=URL.createObjectURL(new Blob([el('Text').value],{type:'text/plain;charset=utf-8'}));
    link.download='rent-'+month+'.txt';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000);
  };
  function exit(){
    if(!dirty||confirm('Закрити без збереження змін у рахунку?')){dialog.close();clear();}
  }
  el('Close').onclick=exit;
  dialog.oncancel=e=>{e.preventDefault();exit();};
  api.open=()=>{
    if(!allowed())return showToast('Облік оренди доступний власнику адреси.');
    owner=scope();load(getMonthKey());dialog.showModal();dialog.scrollTop=0;
  };
})(globalThis);
