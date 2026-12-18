// Only menu labels and public search terms are indexed. No form values.
const aliases={
  profileHomes:'житло квартира будинок додати перейменувати архів відновити',
  home:'вода холодна гаряча газ електрика електроенергія світло нічний тариф двозонний лічильники ліміт додаткова послуга',
  providers:'рахунок email пошта лист кабінет передати показники',
  reminders:'телеграм telegram push пуш сповіщення календар строки показників',
  energyOpen:'нічний тариф батарея автономність відключення зарядна станція світло кіловати',
  rentOpen:'оренда орендар оплата борг житло',
  reports:'аналітика діаграма графік річний прогноз порівняння',
  family:'сім’я сімейний доступ запрошення код спільне житло учасники',
  account:'персоналізація оформлення колір кольори картки анімації швидкі дії огляд пароль ім’я google тема темна світла режим прозорість сесії пристрої відновлення безпека логін',
  data:'резервна копія бекап backup json імпорт експорт синхронізація історія змін',
  help:'інструкція підтримка поради штучний інтелект ai ші'
};
const normalize=s=>s.toLocaleLowerCase('uk-UA').replace(/[’ʼ`']/g,'').replace(/[^\p{L}\d]+/gu,' ').trim();
export function search(doc=document){
  const input=doc.getElementById('settingsSearch'),clear=doc.getElementById('settingsClear');
  const words=normalize(input.value).split(' ').filter(Boolean);
  const found=[];
  for(const group of doc.querySelectorAll('.settings-group')){
    const start=found.length;
    for(const item of group.querySelectorAll('.settings-link')){
      const key=item.dataset.settingsOpen||item.id;
      const text=normalize([item.querySelector('strong').textContent,item.querySelector('small').textContent,aliases[key]||''].join(' '));
      const match=words.every(word=>text.includes(word));
      item.toggleAttribute('data-no-match',!match);
      if(match&&!item.hidden&&!item.classList.contains('hidden'))found.push(item);
    }
    group.hidden=found.length===start;
  }
  clear.hidden=!input.value;
  const status=doc.getElementById('settingsMatches');
  status.textContent=!words.length?'':found.length?'Знайдено розділів · '+found.length:'Збігів немає. Спробуйте «тариф», «пароль» або «адреси».';
  clear.onclick=()=>{input.value='';search(doc);input.focus();};
  input.onkeydown=e=>{
    if(e.isComposing)return;
    if(e.key==='Escape'){e.preventDefault();clear.click();}
    if(e.key==='Enter'&&found.length===1){e.preventDefault();found[0].click();}
    if(e.key==='ArrowDown'&&found.length){e.preventDefault();found[0].focus();}
  };
}

// Keep the filter on back navigation inside Settings, clear when leaving it.
if(typeof document!=='undefined'){
  const tab=document.getElementById('tabSettings');
  if(tab)new MutationObserver(()=>{
    const field=document.getElementById('settingsSearch');
    if(!tab.classList.contains('tab-active')&&field.value){field.value='';search();}
  }).observe(tab,{attributes:true,attributeFilter:['class']});
}

// Presentation only. These preferences belong to the browser, like themeMode.
export function appearance(doc=document){
  const el=id=>doc.getElementById(id),panel=el('appearance'),root=doc.documentElement;
  if(!panel?.hidden)return;
  const key='komunalka.look.v1',nav=doc.querySelector('#tabDashboard .home-tools');
  const tools=[...nav.querySelectorAll('button')];
  const accents={blue:'Синій',sea:'Морський',iris:'Фіолетовий',rose:'Рожевий'};
  const cards={classic:'Класичні',tinted:'Тоновані',flat:'Без тіней'};
  let saved={};
  try{saved=JSON.parse(doc.defaultView.localStorage.getItem(key))||{};}catch{}
  function choices(id,labels,initial){
    const buttons=Object.entries(labels).map(([value,title])=>{
      const b=doc.createElement('button');
      b.type='button';b.dataset.option=value;b.textContent=title;
      b.onclick=()=>{select(value);apply(true);};
      el(id).append(b);return b;
    });
    function select(value){
      const active=buttons.find(b=>b.dataset.option===value)||buttons[0];
      for(const b of buttons)b.setAttribute('aria-pressed',String(b===active));
    }
    select(initial);
    return {select,value:()=>buttons.find(b=>b.getAttribute('aria-pressed')==='true').dataset.option};
  }
  const accent=choices('accentChoices',accents,saved.accent),card=choices('cardChoices',cards,saved.card);
  const checks=tools.map(tool=>{
    const label=doc.createElement('label'),box=doc.createElement('input');
    box.type='checkbox';
    box.checked=!(Array.isArray(saved.hide)&&saved.hide.includes(tool.id));
    label.append(box,tool.querySelector('span').textContent);
    el('toolChoices').append(label);
    return box;
  });
  const list=el('listTools'),quiet=el('quietUI');
  list.checked=saved.list===true;quiet.checked=saved.quiet===true;
  function apply(write,reset=false){
    const hide=tools.filter((tool,i)=>!checks[i].checked).map(t=>t.id);
    const value={accent:accent.value(),card:card.value(),list:list.checked,quiet:quiet.checked,hide};
    root.dataset.accent=value.accent;
    root.dataset.cards=value.card;
    root.classList.toggle('quiet-ui',value.quiet);
    nav.classList.toggle('tool-list',value.list);
    nav.hidden=hide.length===tools.length;
    for(const tool of tools)tool.hidden=hide.includes(tool.id);
    if(!write)return;
    try{
      const storage=doc.defaultView.localStorage;
      if(reset)storage.removeItem(key);else storage.setItem(key,JSON.stringify(value));
      el('lookStatus').textContent=reset?'Відновлено початковий вигляд.':'';
    }catch{el('lookStatus').textContent='Не вдалося зберегти вигляд. Зміни діятимуть до перезавантаження.';}
  }
  panel.onchange=()=>apply(true);
  el('resetLook').onclick=()=>{
    accent.select('blue');card.select('classic');list.checked=quiet.checked=false;
    checks.forEach(box=>box.checked=true);apply(true,true);
  };
  apply(false);panel.hidden=false;
}
