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
  function clearInvite(){
    familyInvite=null;
    try{sessionStorage.removeItem('familyInvite');}catch{}
    if(location.hash.startsWith('#family='))history.replaceState(null,'',location.pathname+location.search);
  }
  async function open(){
    close();
    const gen=generation,owner=sessionLogin;
    const active=()=>generation===gen&&sessionLogin===owner&&!isGuest;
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
          try{await navigator.clipboard.writeText(url);showToast('Запрошення скопійовано','✅');}
          catch{await showCopyDialog('Запрошення на 48 годин',url);}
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
          const action={accept:'Прийнято запрошення',leave:'Учасник вийшов',revoke:'Доступ відкликано',role:'Нова роль · '+roles[e.role],paid:'Позначено оплаченою суму '+money(e.total)+' за '+e.month,reading:meters[e.meter]+' · '+e.reading+' за '+e.month}[e.type];
          const row=el(log,'div',null,'family-event');
          el(row,'strong',[title(e.addressId),e.name].filter(Boolean).join(' · '));
          el(row,'p',action+' · '+date(e.at));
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
