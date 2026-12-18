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
  account:'пароль ім’я google тема темна світла режим прозорість сесії пристрої відновлення безпека логін',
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
