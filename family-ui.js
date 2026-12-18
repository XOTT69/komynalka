(()=>{
  const root=$('familyContent');
  const roles={viewer:'Перегляд',tenant:'Орендар',family:'Член родини'};
  const meters={wCur:'Холодна вода',hwCur:'Гаряча вода',dCur:'Світло · день',nCur:'Світло · ніч',gCur:'Газ'};
  const descriptions={
    viewer:'Бачить історію нарахувань, оплат і показників.',
    tenant:'Бачить останній місяць і може передавати показники власнику.',
    family:'Бачить історію, передає показники й може позначати рахунки оплаченими.'
  };
  const errors={
    FAMILY_ADDRESS:'Спочатку синхронізуйте адресу з хмарою.',
    FAMILY_NAME:'Вкажіть, як вас підписати.',
    FAMILY_INVALID:'Перевірте посилання або введені дані.',
    FAMILY_DENIED:'Доступ закрито або запрошення вже недійсне.',
    FAMILY_DUPLICATE:'У вас уже є доступ до цієї адреси.',
    FAMILY_LIMIT:'Досягнуто ліміту у 30 доступів. Відкличте зайві запрошення.',
    CONFLICT:'Дані змінилися. Оновіть список і перевірте оплату.',
    UPDATE:'Сервер ще не підтримує сімейний доступ. Спробуйте пізніше.'
  };
  const date=t=>new Date(t).toLocaleString('uk-UA',{dateStyle:'short',timeStyle:'short'});
  const money=n=>fmt.format(n)+' ₴';
  let generation=0;
  function close(){generation++;root.replaceChildren();}
  function el(parent,tag,text,cls){
    const node=document.createElement(tag);
    if(text!=null)node.textContent=text;
    if(cls)node.className=cls;
    parent.append(node);return node;
  }
  function card(title){
    const node=el(root,'section',null,'premium-card');
    el(node,'h4',title);return node;
  }
  function field(parent,label,options){
    const wrap=el(parent,'label',label);
    const input=el(wrap,options?'select':'input');
    if(options)for(const [key,text] of Object.entries(options))input.add(new Option(text,key));
    return input;
  }
  function message(error){return errors[error.message]||'Не вдалося виконати дію. Перевірте з’єднання та повторіть.';}
  function button(parent,label,fn,cls=''){
    const button=el(parent,'button',label,cls);button.type='button';
    const gen=generation;
    button.onclick=async()=>{
      if(gen!==generation)return;
      button.disabled=true;
      try{await fn();}catch(error){if(gen===generation)showToast(message(error),'⚠️');}
      finally{button.disabled=false;}
    };
  }
  const services={wCur:'water',hwCur:'hotWater',dCur:'electro',nCur:'electro',gCur:'gas'};
  const unit=key=>services[key]==='electro'?'кВт·год':'м³';
  const amount=(key,value)=>String(value).replace('.',',')+' '+unit(key);
  const sameAddress=(a,b)=>String(a)===String(b);
  function findHome(id){
    const home=addresses.find(a=>sameAddress(a.id,id)&&!a.archivedAt);
    if(!home)return null;
    return sameAddress(currentAddressId,id)?currentAddressSnapshot():home;
  }
  function latestReadings(events){
    const groups=new Map();
    // The server returns newest first, including corrections made in the same minute.
    for(const e of events){
      if(e.type!=='reading'||!Object.hasOwn(services,e.meter)||!Number.isFinite(e.reading)||e.reading<0||
         !/^20\d\d-(0[1-9]|1[0-2])$/.test(e.month))continue;
      const key=JSON.stringify([String(e.addressId),e.month]);
      if(!groups.has(key))groups.set(key,new Map());
      const group=groups.get(key);
      if(!group.has(e.meter))group.set(e.meter,e);
    }
    return groups;
  }
  function inspect(home,month,key){
    const service=services[key],config={...defaultPrefs,...home.prefs};
    const enabled=config[{water:'showWater',hotWater:'showHotWater',electro:'showElectro',gas:'showGas'}[service]]
      &&(key!=='nCur'||addressTwoZone(home));
    const record=home.records?.find(r=>r.month===month);
    const saved=KomunalkaModel.entered(record,key,service)&&(key!=='nCur'||hasRecordedNightZone(record))?record[key]:'';
    const draft=activeStore.draft(home.id,month);
    const value=String(draft?.[key]??saved);
    const locked=!['owner','edit'].includes(config.familyRole);
    return {enabled,locked,value,saved:String(saved),draft:draft?.[key]!==undefined};
  }
  function reviewReadings(events,api,reload){
    const groups=latestReadings(events);
    let panel;
    for(const [key,group] of groups){
      const {addressId,month}=group.values().next().value;
      const home=findHome(addressId);
      if(!home)continue;
      const rows=[];
      for(const event of group.values()){
        const state=inspect(home,month,event.meter);
        if(state.value!==''&&Number(state.value)===event.reading)continue;
        rows.push({event,state});
      }
      if(!rows.length)continue;
      if(!panel){
        panel=card('Отримані показники');
        el(panel,'p','Для кожного лічильника показано останнє значення за місяць. Перенесіть вибране в чернетку й перевірте суму перед збереженням.');
      }
      const block=el(panel,'div',null,'family-review');
      el(block,'strong',home.name+' · '+providerPeriodLabel(month));
      const choices=[];
      for(const {event,state} of rows){
        const {meter,reading,name,at}=event;
        const line=el(block,'label',null,'family-choice');
        const check=el(line,'input');check.type='checkbox';check.value=meter;
        const copy=el(line,'span');
        el(copy,'strong',meters[meter]+' · '+amount(meter,reading));
        el(copy,'small',name+' · '+date(at));
        check.disabled=state.locked||!state.enabled;
        if(check.disabled){
          el(copy,'small',state.locked?'Режим перегляду':'Лічильник вимкнено для цієї адреси');
          continue;
        }
        if(state.value!==''){
          el(copy,'small',(state.draft?'У чернетці вже є ':'Збережено ')+amount(meter,state.value)+'. Виберіть, щоб замінити в чернетці.','family-conflict');
        }else if(state.draft||state.saved!==''){
          el(copy,'small','Поле очищено в чернетці. Виберіть, щоб заповнити.');
        }else check.checked=true;
        choices.push({event,state,check});
      }
      if(!choices.length)continue;
      const selected=()=>choices.filter(item=>item.check.checked);
      button(block,'Перенести в розрахунок',async()=>{
        const picked=selected();
        if(!picked.length||!saveDraft())return;
        const fresh=latestReadings((await api('list')).events).get(key);
        if(choices.some(item=>item.check.checked!==picked.includes(item))){
          showToast('Вибір змінився. Підтвердьте його ще раз.','ℹ️');return;
        }
        const target=findHome(addressId);
        if(!target||picked.some(({event,state})=>{
          const latest=fresh?.get(event.meter);
          const next=inspect(target,month,event.meter);
          return !latest||latest.at!==event.at||latest.reading!==event.reading||latest.name!==event.name||
            next.locked||!next.enabled||next.value!==state.value||next.saved!==state.saved||next.draft!==state.draft;
        })){
          showToast('Дані змінилися. Перевірте оновлений список.','⚠️');return reload();
        }
        if(!sameAddress(currentAddressId,addressId)&&!selectAddress(target.id))return;
        if(!sameAddress(currentAddressId,addressId)||!requireEdit()||!saveDraft())return;
        $('monthInput').value=month;switchTab('tabCalc');
        if(draftContext?.month!==month||!sameAddress(draftContext.address,addressId)||!$('tabCalc').classList.contains('tab-active'))return;
        const fields=activeMeterGroups().flatMap(g=>g.fields);
        for(const {event:{meter,reading},state} of picked){
          const input=$(meter),previous=$(meter.replace('Cur','Prev'));
          if(!fields.includes(meter)||input.disabled||input.value!==state.value){
            showToast('Форма змінилася. Перевірте показники ще раз.','⚠️');return;
          }
          if(previous.value!==''&&reading<Number(previous.value)){
            focusEntryField(input);
            showToast(meters[meter]+' · показник менший за попередній. Перевірте заміну лічильника.','⚠️');return;
          }
        }
        for(const {event:{meter,reading}} of picked)$(meter).value=String(reading);
        draftDirty=true;calculatePreview();updateSmartBadges();renderEntryProgress();
        focusEntryField($(picked[0].event.meter));
        if(saveDraft())showToast('Показники в чернетці. Перевірте розрахунок перед збереженням.','✅');
        else showToast('Не вдалося записати чернетку. Не закривайте форму.','⚠️');
      },'primary');
      const action=block.lastElementChild;
      const update=()=>{action.disabled=!selected().length;};
      block.addEventListener('change',update);update();
    }
  }
  function clearInvite(){
    familyInvite=null;
    try{sessionStorage.removeItem('familyInvite');}catch{}
    if(location.hash.startsWith('#family='))history.replaceState(null,'',location.pathname+location.search);
  }
  async function open(){
    close();
    const gen=generation,owner=sessionLogin,token=sessionToken;
    const active=()=>generation===gen&&sessionLogin===owner&&sessionToken===token&&!isGuest;
    async function api(op,params={}){
      if(!active())throw Error('CLOSED');
      const res=await secureFetch('POST',{},{action:'family',op,...params});
      const data=await res.json();
      if(!active())throw Error('CLOSED');
      if(!res.ok||!data.success)throw Error(data.error);
      return data;
    }
    const reload=()=>{if(active())return open();};
    root.textContent='Завантажуємо доступи…';
    try{
      const config=await (await secureFetch('GET',{'family-config':1})).json();
      if(config.familyVersion!==1)throw Error('UPDATE');
      const data=await api('list');
      root.replaceChildren();
      const join=el(root,'details',null,'premium-card');
      el(join,'summary','Маю запрошення');
      join.open=Boolean(familyInvite);
      const link=field(join,'Посилання або код');
      link.value=familyInvite||'';link.autocomplete='off';
      const name=field(join,'Ваше ім’я для власника');name.maxLength=40;
      el(join,'p','Доступ буде прив’язано до вашого поточного акаунта.');
      button(join,'Прийняти запрошення',async()=>{
        await api('accept',{code:link.value.trim().split('#family=').pop(),name:name.value});
        clearInvite();showToast('Адресу додано','✅');await reload();
      },'primary');
      if(familyInvite)button(join,'Відхилити на цьому пристрої',()=>{clearInvite();return reload();});
      if(data.joined.length){
        const shared=card('Доступні мені');
        for(const item of data.joined){
          button(shared,item.label+'  ›',()=>view(item),'primary');
        }
      }
      try{reviewReadings(data.events,api,reload);}
      catch{el(root,'p','Не вдалося перевірити локальні чернетки. Отримані показники доступні в журналі.');}
      const manage=card('Мої адреси');
      const homes=addresses.filter(a=>!a.archivedAt);
      if(homes.length){
        const home=field(manage,'Поділитися адресою',Object.fromEntries(homes.map(a=>[a.id,a.name])));
        home.value=String(currentAddressId);
        const role=field(manage,'Права учасника',roles);
        const hint=el(manage,'p',descriptions[role.value]);
        role.onchange=()=>hint.textContent=descriptions[role.value];
        el(manage,'p','Одноразове посилання діє 48 годин. Надішліть його особисто. Доступ отримає перший, хто прийме запрошення.');
        button(manage,'Створити запрошення',async()=>{
          const result=await api('invite',{addressId:home.value,role:role.value});
          const url=location.origin+location.pathname+'#family='+result.code;
          try{await navigator.clipboard.writeText(url);if(active())showToast('Запрошення скопійовано','✅');}
          catch{if(active())await showCopyDialog('Запрошення на 48 годин',url);}
          await reload();
        },'primary');
      }else el(manage,'p','Додайте адресу, щоб запросити близьких.');
      const title=id=>addresses.find(a=>String(a.id)===String(id))?.name||'Адреса';
      for(const g of data.grants){
        const section=card((g.name||'Запрошення')+' · '+title(g.addressId));
        if(g.expires)el(section,'p',roles[g.role]+' · до '+date(g.expires));
        else{
          const role=field(section,'Права учасника',roles);role.value=g.role;
          const hint=el(section,'p',descriptions[role.value]);
          role.onchange=()=>hint.textContent=descriptions[role.value];
          button(section,'Зберегти права',async()=>{await api('role',{id:g.id,role:role.value});await reload();});
        }
        button(section,g.expires?'Скасувати запрошення':'Відкликати доступ',async()=>{
          if(await showAppConfirm('Закрити доступ до адреси «'+title(g.addressId)+'»?',{danger:true})){
            await api('revoke',{id:g.id});await reload();
          }
        },'danger');
      }
      if(data.events.length){
        const log=card('Останні дії');
        for(const e of data.events){
          const action={accept:'Прийнято запрошення',leave:'Учасник вийшов',revoke:'Доступ відкликано',role:'Нова роль · '+roles[e.role],paid:'Позначено оплаченою суму '+money(e.total)+' за '+e.month,reading:meters[e.meter]+' · '+amount(e.meter,e.reading)+' за '+e.month}[e.type];
          const row=el(log,'div',null,'family-event');
          el(row,'strong',[title(e.addressId),e.name].filter(Boolean).join(' · '));
          el(row,'p',action+' · '+date(e.at));
          if(e.type==='reading'){
            const home=findHome(e.addressId);
            if(home&&Object.hasOwn(services,e.meter)){
              let state;
              try{state=inspect(home,e.month,e.meter);}catch{continue;}
              if(state.saved!==''&&Number(state.saved)===e.reading){
                el(row,'small','Збігається зі збереженим показником');
              }else if(state.draft&&state.value!==''&&Number(state.value)===e.reading&&state.enabled&&!state.locked){
                button(row,'Відкрити чернетку',()=>{
                  const target=findHome(e.addressId);
                  if(!target||!saveDraft())return;
                  if(!sameAddress(currentAddressId,target.id)&&!selectAddress(target.id))return;
                  if(sameAddress(currentAddressId,target.id))openMonthlyEntry(e.meter,e.month);
                });
              }
            }
          }
        }
      }
      button(root,'Оновити список',reload);
    }catch(error){
      if(active()){
        root.replaceChildren();el(root,'p',message(error));button(root,'Повторити',reload);
        if(familyInvite)button(root,'Закрити запрошення',()=>{clearInvite();openSettingsPanel();});
      }
    }
    async function view(item){
      const id=item.id;
      root.replaceChildren();button(root,'‹ Усі доступи',reload);
      let data;
      try{data=await api('open',{id});}catch(error){
        if(!active())return;
        el(root,'p',message(error));
        if(error.message==='FAMILY_DENIED')button(root,'Прибрати зі списку',async()=>{await api('forget',{id});await reload();});
        return;
      }
      const head=card(data.name);el(head,'strong',roles[data.role]);el(head,'p',descriptions[data.role]);
      button(head,'Оновити дані',()=>view(item));
      if(data.role!=='viewer'){
        const send=card('Передати показник');
        const month=field(send,'Місяць');month.type='month';
        const now=new Date();month.value=now.getFullYear()+'-'+String(now.getMonth()+1).padStart(2,'0');
        const meter=field(send,'Лічильник',meters);
        const value=field(send,'Поточний показник');value.inputMode='decimal';
        el(send,'p','Власник побачить показник у журналі й зможе врахувати його в розрахунку.');
        button(send,'Передати власнику',async()=>{
          const raw=value.value.trim().replace(',','.');
          if(!/^\d+(\.\d+)?$/.test(raw))throw Error('FAMILY_INVALID');
          await api('reading',{id,meter:meter.value,month:month.value,reading:Number(raw)});
          value.value='';showToast('Показник передано','✅');
        },'primary');
      }
      if(!data.records.length)el(head,'p','Нарахувань поки немає.');
      for(const row of data.records){
        const section=card(row.month+' · '+money(row.total));
        const paid=row.paymentStatus==='paid'||row.paid;
        el(section,'strong',paid?'Оплачено':'Залишок '+money(Math.max(0,row.total-(row.paidAmount||0))));
        for(const [key,label] of Object.entries(meters))if(row[key]!=null)el(section,'p',label+' · '+row[key]);
        if(!paid&&data.role==='family'&&row.total>0)button(section,'Позначити оплаченим',async()=>{
          if(await showAppConfirm('Підтвердити повну оплату за '+row.month+' на суму '+money(row.total)+'? Це змінить запис власника. Кошти не списуються.')){
            await api('paid',{id,record:row.id,revision:data.revision});await view(item);
          }
        });
      }
      button(root,'Вийти зі спільної адреси',async()=>{
        if(await showAppConfirm('Для повернення знадобиться нове запрошення.',{danger:true})){
          await api('leave',{id});await reload();
        }
      },'danger');
      $('swipeContainer')?.scrollTo({top:0});
    }
  }
  window.KomunalkaFamily={open,close};
})();
