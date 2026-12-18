'use strict';

const AI_MAX_HISTORY    = 200;
const AI_API_HISTORY    = 10;
const AI_HISTORY_KEY    = 'k_ai_history_v2';
const AI_CONTEXT_MONTHS = 6;
const AI_MAX_TOKENS     = 1000;

class KomunalkaAI {
  constructor() {
    this.isOpen    = false;
    this.isLoading = false;
    this.abort     = null;
    this.generation = 0;
    this.historyOwner = this._scope();
    this.history   = this._loadHistory();
  }

  _address(){return typeof currentAddressId==='undefined'?'':String(currentAddressId);}
  _scope(){return JSON.stringify([this._owner(),this._address()]);}
  _inScope(message){return message.addressId===this._address()||(!this._address()&&message.addressId==null);}
  _brief(span){
    const end=getMonthKey();
    const [year,m]=end.split('-').map(Number);
    const keys=Array.from({length:span},(_,i)=>new Date(Date.UTC(year,m-span+i,1)).toISOString().slice(0,7));
    const rows=[],skipped=[];
    for(const key of keys){
      const matches=records.filter(r=>r.month===key);
      if(matches.length===1&&KomunalkaModel.nonnegative(matches[0].total))rows.push(matches[0]);
      else if(matches.length)skipped.push(key);
    }
    const cash=n=>(n/100).toLocaleString('uk-UA',{minimumFractionDigits:2,maximumFractionDigits:2})+' ₴';
    const signed=n=>(n>0?'+':'')+cash(n);
    const latest=rows.at(-1),previous=rows.at(-2);
    const lines=[keys[0]+' — '+end+' · місяців з даними '+rows.length+' із '+span];
    if(skipped.length)lines.push('Пропущено дублікати або некоректні суми за '+skipped.join(', '));
    if(!latest)return {ready:false,text:lines.concat('Немає однозначних рахунків за цей період.').join('\n')};
    const total=rows.reduce((s,r)=>s+Math.round(Number(r.total)*100),0);
    const due=rows.reduce((s,r)=>s+Math.round(getOutstandingAmount(r)*100),0);
    lines.push('Нараховано '+cash(total)+' · сплачено '+cash(total-due)+' · залишок '+cash(due),
      'У середньому за місяць із даними '+cash(Math.round(total/rows.length)),
      'Останній рахунок · '+latest.month+' · '+cash(Math.round(latest.total*100)));
    if(previous){
      const bill=KomunalkaInsights.billComparison(previous,latest);
      if(bill){
        lines.push('Зміна проти '+previous.month+' · '+signed(bill.delta));
        for(const r of bill.rows.filter(r=>r.delta).slice(0,3)){
          lines.push(r.label+' · '+signed(r.delta)+(r.tariffChanged?' · тариф змінився':'')+(r.modeChanged?' · змінився режим обліку':''));
        }
        if(bill.residual)lines.push('Без деталізації · '+signed(bill.residual));
      }
    }
    const plan=addressPlan();
    const limit=Math.round(KomunalkaBudget.limit(plan,latest.month)*100);
    if(limit){
      const gap=limit-Math.round(latest.total*100);
      lines.push('Ліміт '+cash(limit)+(gap<0?' · перевищення ':' · запас ')+cash(Math.abs(gap)));
    }
    const services=KomunalkaInsights.serviceReview(rows,latest,10);
    for(const r of services.filter(r=>r.tone!=='normal')){
      lines.push(r.label+' · '+r.value+' '+r.unit+' · '+(r.change>0?'+':'')+r.change+'% проти медіани за '+r.count+' попередні виміри');
    }
    const best=services.filter(r=>r.saving>0).sort((a,b)=>b.saving-a.saving)[0];
    if(best)lines.push('Найбільша розрахункова економія за зниження споживання на 10% · '+best.label+' · '+cash(best.saving)+' за тарифом '+latest.month);
    const outlook=KomunalkaBudget.outlook(plan,rows,end);
    if(outlook)lines.push('Оцінка на '+outlook.month+' · '+cash(outlook.expected)+' · ліміт '+cash(outlook.budget));
    return {ready:true,text:lines.join('\n')};
  }
  _installBrief(){
    const tools=document.querySelector('.ai-tools');
    if(!tools)return;
    const trigger=document.createElement('button');
    trigger.type='button';trigger.id='aiBrief';trigger.textContent='Розбір витрат';
    trigger.setAttribute('aria-haspopup','dialog');tools.prepend(trigger);
    const dialog=document.createElement('dialog');
    dialog.id='aiBriefDialog';dialog.setAttribute('aria-labelledby','briefTitle');
    dialog.innerHTML=`
      <div class="brief-head"><h2 id="briefTitle">Розбір витрат</h2><button type="button" id="briefClose" aria-label="Закрити">×</button></div>
      <p id="briefHome"></p>
      <div id="briefSpan" role="group" aria-label="Період аналізу">
        <button type="button" data-span="3">3 міс.</button><button type="button" data-span="6">6 міс.</button><button type="button" data-span="12">12 міс.</button>
      </div>
      <div id="briefFigures" aria-live="polite"></div>
      <label>Запит до AI<select id="briefTopic">
        <option>Поясни зміну рахунку за послугами</option>
        <option>Запропонуй три способи економії за моїми даними</option>
        <option>Оціни ризик перевищення бюджету</option>
      </select></label>
      <p>Підсумок обчислено на пристрої. Кнопка нижче надішле зовнішньому AI лише вибраний запит і цей підсумок без назви адреси, нотаток та історії чату.</p>
      <button type="button" class="bill-action" id="briefSend">Надіслати підсумок AI</button>
      <p id="briefStatus" role="status"></p>`;
    document.body.append(dialog);
    const el=id=>dialog.querySelector('#brief'+id);
    let scope,span,shown;
    const update=n=>{
      span=n;shown=this._brief(span);
      el('Figures').textContent=shown.text;
      for(const b of el('Span').children)b.setAttribute('aria-pressed',String(Number(b.dataset.span)===span));
      el('Send').disabled=!shown.ready||this.isLoading;
      el('Status').textContent='';
    };
    this.openBrief=()=>{
      if(isGuest||this.isLoading)return;
      this._refreshOwner();scope=this._scope();
      el('Home').textContent=currentAddressSnapshot().name;
      update(6);dialog.showModal();dialog.scrollTop=0;
    };
    trigger.onclick=this.openBrief;
    el('Close').onclick=()=>dialog.close();
    dialog.onclose=()=>{shown=null;el('Figures').textContent=el('Home').textContent='';};
    el('Span').onclick=e=>{if(e.target.dataset.span&&scope===this._scope())update(Number(e.target.dataset.span));};
    el('Send').onclick=()=>{
      if(!shown?.ready||this.isLoading||isGuest)return;
      if(scope!==this._scope()){dialog.close();return;}
      if(shown.text!==this._brief(span).text){
        update(span);el('Status').textContent='Дані змінилися. Перевірте оновлений підсумок перед надсиланням.';return;
      }
      const summary=shown.text,question=el('Topic').value;
      dialog.close();
      void this.sendMessage(question+' · '+span+' міс.',{billContext:'BRIEF\n'+summary});
    };
  }
  _owner() { return String((typeof sessionLogin !== 'undefined' && sessionLogin) || localStorage.getItem('k_login') || 'guest'); }
  _historyKey() { return `${AI_HISTORY_KEY}:${encodeURIComponent(this._owner())}`; }
  _consentKey() { return `k_ai_consent_v1:${encodeURIComponent(this._owner())}`; }
  _refreshOwner() { const owner=this._scope();if(owner!==this.historyOwner){this.cancel();const input=document.getElementById('aiInput');if(input)input.value='';this.historyOwner=owner;this.history=this._loadHistory();this._syncContextControl();} }
  _contextKey(){return `k_ai_context_v1:${encodeURIComponent(this._owner())}`;}
  _usesContext(){return localStorage.getItem(this._contextKey())==='yes';}
  _syncContextControl(){const control=document.getElementById('aiUseContext');if(control)control.checked=this._usesContext();}
  cancel(){this.generation++;this.abort?.abort();this.abort=null;this._setLoading(false);}

  _loadHistory() {
    try {
      let raw=localStorage.getItem(this._historyKey());
      // Migrate the pre-account global history at most once. Leaving the legacy
      // key intact preserves recovery, while the marker prevents copying one
      // person's chat into every account later used on the same device.
      const migrationMarker='k_ai_history_migrated_v2';
      if(raw===null&&this._owner()!=='guest'&&!localStorage.getItem(migrationMarker)){
        raw=localStorage.getItem('k_ai_history');
        if(raw!==null){localStorage.setItem(this._historyKey(),raw);localStorage.setItem(migrationMarker,this._owner());}
      }
      const arr = JSON.parse(raw || '[]');
      return Array.isArray(arr) ? arr.filter(m=>m&&['user','assistant'].includes(m.role)&&typeof m.content==='string').slice(-AI_MAX_HISTORY).map(m=>({...m,content:m.content.slice(0,12000),ts:Number(m.ts)||Date.now()})) : [];
    } catch { return []; }
  }

  _saveHistory() {
    this.history = this.history.slice(-AI_MAX_HISTORY);
    try { localStorage.setItem(this._historyKey(), JSON.stringify(this.history)); } catch { this._chatToast('Не вдалося зберегти історію на пристрої'); }
  }

  clearHistory() {
    this._refreshOwner();this.cancel();
    if(localStorage.getItem('k_ai_history_migrated_v2')===this._owner())localStorage.removeItem('k_ai_history');
    this.history = [];
    localStorage.removeItem(this._historyKey());
    this._render();
    this._chatToast('Історію очищено ✓');
  }

  _buildSystemPrompt(billContext='') {
    const base='Ти — універсальний AI-помічник у застосунку «Комуналка». Відповідай на будь-які запитання: про побут, навчання, програмування, творчість, тексти та інші теми. Відповідай мовою запиту, типово українською. Починай із прямої відповіді, а за потреби додавай пояснення, приклад або послідовність дій. Добирай рівень деталей під запит. Якщо для відповіді бракує важливого факту, явно назви припущення або постав коротке уточнення. Не вигадуй факти чи джерела і не стверджуй, що перевірив інформацію в інтернеті без пошуку. Використовуй дані комуналки лише для запитів, яким ці дані потрібні.';
    if(billContext.startsWith('BRIEF\n'))return base+' Розбери лише наведені підсумки однієї квартири. Поясни основну зміну та її суму, далі конкретні дії. Не прирівнюй залишок до прострочення. Прогноз і економія є оцінками. Не домислюй причини чи відсутні місяці. Не перераховуй готові суми.\n'+billContext.slice(6);
    if(billContext)return base+' Поясни різницю між нарахованими сумами двох місяців. Суми й зміни вже розраховано. Не перераховуй їх, не вигадуй відсутні значення й не приписуй точний внесок тарифу або споживання, якщо його не визначено. Дані порівняння: '+billContext;
    if(!this._usesContext())return base+' Комунальні дані не надано. За потреби попроси користувача увімкнути їх або ввести потрібні числа.';
    const recs=typeof records!=='undefined'&&Array.isArray(records)?records:[],addrs=typeof addresses!=='undefined'?addresses:[];
    const address=addrs.find(a=>String(a.id)===String(typeof currentAddressId!=='undefined'?currentAddressId:''));
    const money=value=>new Intl.NumberFormat('uk-UA',{minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(value)||0)+' ₴';
    const balance=rec=>typeof getOutstandingAmount==='function'?getOutstandingAmount(rec):Math.max(0,Number(rec.total||0)-(rec.paymentStatus==='paid'||rec.paid?Number(rec.total||0):Number(rec.paidAmount||0)));
    const rates=value=>Object.fromEntries(['water','hotWater','electroBase','electroWinter','gas','nightCoef','winterLimit'].filter(key=>value?.[key]!=null&&Number.isFinite(Number(value[key]))).map(key=>[key,Number(value[key])]));
    const sorted=[...recs].sort((a,b)=>String(b.month).localeCompare(String(a.month))).slice(0,AI_CONTEXT_MONTHS);
    const lines=sorted.map(rec=>{
      const parts=[`нараховано ${money(rec.total)}`,`залишок ${money(balance(rec))}`];
      for(const [key,label] of [['waterCost','вода'],['hotWaterCost','гаряча вода'],['electroCost','світло'],['gasCost','газ'],['customCost','інші послуги']])if(rec[key]!=null)parts.push(`${label} ${money(rec[key])}`);
      if(typeof KomunalkaProviders!=='undefined'&&address)for(const service of ['water','hotWater','electro','gas']){const values=KomunalkaProviders.meterValues?.({...address,records:[rec]},service,rec.month);if(values)for(const value of values)parts.push(`${value.label}: ${value.current} ${value.unit}; споживання ${value.difference||'не визначено'}`);}
      if(rec.tariffSnapshot)parts.push('історичні тарифи '+JSON.stringify(rates(rec.tariffSnapshot)));
      return `• ${rec.month}: ${parts.join('; ')}`;
    });
    return base+`\nАДРЕСА: ${address?.name||'Мій дім'}\nПоточні тарифи (не застосовувати до історії): ${JSON.stringify(rates(address?.tariffs||{}))}\nМісяців із залишком: ${recs.filter(rec=>balance(rec)>0).length}.\nОстанні ${sorted.length} місяців:\n${lines.join('\n')||'Дані відсутні'}`;
  }

  async sendMessage(userText, {retry=false,billContext=''}={}) {
    if (!userText.trim() || this.isLoading) return;
    this._refreshOwner();
    const owner=this._scope(),generation=++this.generation;
    if(!billContext&&this._usesContext()&&localStorage.getItem(this._consentKey())!=='yes'){
      const accepted=typeof showAppConfirm==='function'?await showAppConfirm('Для відповіді AI застосунок надішле ваш запит, назву поточної адреси, тарифи та підсумки останніх 6 місяців зовнішньому AI-провайдеру. Пароль, email постачальника й повна резервна копія не передаються.',{title:'Дозволити AI-аналіз?',confirmLabel:'Дозволити',icon:'🤖'}):confirm('Дозволити передавання підсумків комунальних даних AI-провайдеру?');
      if(!accepted||this._scope()!==owner||generation!==this.generation)return false;localStorage.setItem(this._consentKey(),'yes');
    }
    if(this._scope()!==owner||generation!==this.generation)return false;
    this.abort?.abort();
    this.abort = new AbortController();
    const latest=this.history.at(-1);
    if(!retry||latest?.role!=='user'||latest.content!==userText)this._addMsg('user',userText,billContext);
    else this._render();
    this._setLoading(true);
    try {
      const apiMessages = [
        { role: 'system', content: this._buildSystemPrompt(billContext) },
        ...(billContext?[{role:'user',content:userText}]:this.history.filter(m=>this._inScope(m)&&!m.billContext&&!m.billReply&&!m.brief&&Boolean(m.withContext)===this._usesContext()).slice(-AI_API_HISTORY).map(m=>({role:m.role,content:m.content}))),
      ];
      const payload={action:'ai_chat',messages:apiMessages,max_tokens:AI_MAX_TOKENS,temperature:0.4};
      const res=await secureFetch('POST',{},payload,{signal:this.abort.signal});
      if(this._scope()!==owner||generation!==this.generation)return false;
      const data = await res.json().catch(()=>({}));
      if (!res.ok || !data.success) {
        if(res.status===429)throw new Error('Досягнуто ліміту запитів. Спробуйте пізніше.');
        if(res.status===401||res.status===403)throw new Error('Сеанс завершився. Увійдіть знову.');
        if(data.error==='AI_NOT_CONFIGURED')throw new Error('AI ще не налаштований адміністратором.');
        throw new Error('Не вдалося отримати відповідь. Натисніть «Повторити запит».');
      }
      const content = data.choices?.[0]?.message?.content;
      const reply = typeof content==='string'?content.trim():'';
      if (!reply) throw new Error('Відповідь порожня. Натисніть «Повторити запит».');
      if(this._scope()!==owner||generation!==this.generation)return false;
      const shortened=data.choices?.[0]?.finish_reason==='length'?'\n\nВідповідь скорочено.':'';
      this._addMsg('assistant',reply+shortened,billContext);
      return true;
    } catch (e) {
      if(e.name==='AbortError'||this._scope()!==owner||generation!==this.generation)return false;
      const message=e instanceof TypeError?'Немає з’єднання з AI. Перевірте мережу й повторіть запит.':e.message;
      this._addMsg('error', `⚠️ ${message}`);
      return false;
    } finally {
      if(generation===this.generation){this._setLoading(false);this.abort=null;}
    }
  }

  _addMsg(role, content, billContext='') {
    if (role !== 'error') {
      const message={role,content,ts:Date.now(),addressId:this._address(),withContext:this._usesContext()};
      if(billContext&&role==='user'){
        if(billContext.startsWith('BRIEF\n'))message.brief=true;
        else message.billContext=billContext;
      }
      if(billContext&&role==='assistant')message.billReply=true;
      this.history.push(message);
      this._saveHistory();
    }
    this._renderMsg(role, content, Date.now());
    this._scrollBottom();
  }

  _setLoading(v) {
    this.isLoading = v;
    const review=document.getElementById('aiBrief');if(review)review.disabled=v;
    const ind   = document.getElementById('aiTypingIndicator');
    const btn   = document.getElementById('aiSendBtn');
    const input = document.getElementById('aiInput');
    document.getElementById('aiCancelBtn')?.classList.toggle('hidden',!v);
    this._syncRetry();
    ind?.classList.toggle('hidden', !v);
    if (btn)   btn.disabled   = v;
    if (input) input.disabled = v;
    if (v) this._scrollBottom();
  }

  _syncRetry() {
    const canRetry=!this.isLoading&&this.history.some(message=>message.role==='user'&&this._inScope(message));
    document.getElementById('aiRetryBtn')?.classList.toggle('hidden',!canRetry);
  }

  _chatToast(text) {
    const el = document.getElementById('aiChatToast');
    if (!el) return;
    el.textContent = text;
    el.classList.remove('hidden');
    clearTimeout(this.toastTimer);
    this.toastTimer=setTimeout(()=>el.classList.add('hidden'),2000);
  }

  _render() {
    this._syncRetry();
    const container = document.getElementById('aiMessagesList');
    if (!container) return;
    const visible=this.history.filter(m=>m.addressId==null||this._inScope(m));
    if (!visible.length) { container.innerHTML = this._emptyHTML(); return; }
    container.innerHTML = visible.map(m => this._msgHTML(m.role, m.content, m.ts)).join('');
  }

  _renderMsg(role, content, ts) {
    const container = document.getElementById('aiMessagesList');
    if (!container) return;
    const empty = container.querySelector('.ai-empty-state');
    if (empty) container.innerHTML = '';
    const div = document.createElement('div');
    div.innerHTML = this._msgHTML(role === 'error' ? 'error' : role, content, ts);
    if (div.firstElementChild) container.appendChild(div.firstElementChild);
  }

  _msgHTML(role, content, ts) {
    const isUser  = role === 'user';
    const isError = role === 'error';
    const time    = ts ? new Date(ts).toLocaleTimeString('uk-UA', { hour:'2-digit', minute:'2-digit' }) : '';
    const esc = typeof escapeHtml === 'function' ? escapeHtml(content)
      : content.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
    const formatted = esc
      .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
      .replace(/`([^`]+)`/g, '<code class="bg-black/10 dark:bg-white/10 px-1 rounded text-[11px]">$1</code>')
      .replace(/\n/g, '<br>');
    if (isUser) {
      return `<div class="flex justify-end mb-3 ai-msg-in">
        <div class="max-w-[82%]">
          <div class="bg-brand text-white px-4 py-2.5 rounded-2xl rounded-br-md text-sm leading-relaxed">${formatted}</div>
          <p class="text-[9px] text-slate-400 text-right mt-1">${time}</p>
        </div>
      </div>`;
    }
    const cls = isError
      ? 'bg-red-50 dark:bg-red-500/10 text-red-600 border-red-200'
      : 'bg-white dark:bg-[#2c2c2e] text-slate-700 dark:text-slate-200 border-slate-100 dark:border-white/10';
    return `<div class="flex gap-2 mb-3 ai-msg-in">
      <div class="w-7 h-7 bg-gradient-to-br from-violet-500 to-indigo-600 rounded-xl flex items-center justify-center text-[13px] shrink-0 mt-0.5">🤖</div>
      <div class="max-w-[82%]">
        <div class="${cls} px-4 py-2.5 rounded-2xl rounded-bl-md text-sm leading-relaxed border">${formatted}</div>
        <p class="text-[9px] text-slate-400 mt-1">${time}</p>${!isError?`<button type="button" class="ai-copy" data-ai-copy="${Number(ts)||0}">Скопіювати</button>`:''}
      </div>
    </div>`;
  }

  _emptyHTML() {
    const s = [
      { e:'📊', t:'Проаналізуй мої витрати' },
      { e:'📖', t:'Поясни, як працює Wi‑Fi' },
      { e:'✍️', t:'Допоможи скласти короткий лист' },
      { e:'💡', t:'Як зекономити на електриці?' },
      { e:'📈', t:'Порівняй з минулим місяцем' },
      { e:'⚠️', t:'Є аномалії в моїх даних?' },
    ];
    return `<div class="ai-empty-state">
      <p>З чого почнемо?</p>
      <div class="ai-suggestions">
        ${s.map(x=>`<button type="button" class="ai-suggestion" data-text="${x.t}"><span aria-hidden="true">${x.e}</span><span>${x.t}</span></button>`).join('')}
      </div>
    </div>`;
  }

  _scrollBottom() {
    const el = document.getElementById('aiMessagesList');
    if (el) requestAnimationFrame(() => { el.scrollTop = el.scrollHeight; });
  }

  open() {
    this._refreshOwner();
    this._syncContextControl();
    this.isOpen = true;
    const panel = document.getElementById('aiChatPanel');
    const inner = document.getElementById('aiPanelInner');
    if (!panel || !inner) return;
    panel.classList.remove('hidden');
    this._fitViewport();
    requestAnimationFrame(() => requestAnimationFrame(() => { if(this.isOpen)inner.classList.remove('translate-y-full'); }));
    this._render();
    if(this.history.length)this._scrollBottom();
  }

  close() {
    this.isOpen = false;
    const inner = document.getElementById('aiPanelInner');
    if (!inner) return;
    inner.classList.add('translate-y-full');
    setTimeout(() => { if(!this.isOpen)document.getElementById('aiChatPanel')?.classList.add('hidden'); }, 400);
  }

  _fitViewport() {
    if(!this.isOpen)return;
    const panel=document.getElementById('aiChatPanel');
    const viewport=window.visualViewport;
    if(!panel||!viewport)return;
    // The keyboard can shrink the visible viewport without moving the fixed app shell.
    if(viewport.scale!==1||window.innerHeight-viewport.height<100){
      panel.style.removeProperty('--chat-viewport-height');
      panel.style.removeProperty('--chat-viewport-top');
      return;
    }
    panel.style.setProperty('--chat-viewport-height',`${viewport.height}px`);
    panel.style.setProperty('--chat-viewport-top',`${viewport.offsetTop}px`);
  }

  toggle() { this.isOpen ? this.close() : this.open(); }

  init() {
    this._installBrief();
    for(const event of ['resize','scroll'])window.visualViewport?.addEventListener(event,()=>this._fitViewport());
    document.getElementById('aiUseContext')?.addEventListener('change',event=>localStorage.setItem(this._contextKey(),event.target.checked?'yes':'no'));
    document.getElementById('aiCancelBtn')?.addEventListener('click',()=>{this.cancel();this._chatToast('Запит скасовано');});
    document.getElementById('aiRetryBtn')?.addEventListener('click',()=>{
      this._refreshOwner();
      const previous=this.history.findLast(m=>m.role==='user'&&this._inScope(m));
      if(previous?.brief)return this.openBrief?.();
      if(previous)void this.sendMessage(previous.content,{retry:true,billContext:typeof previous.billContext==='string'?previous.billContext.slice(0,2400):''});
    });
    document.getElementById('aiFabBtn')?.addEventListener('click',  () => this.toggle());
    document.getElementById('aiCloseBtn')?.addEventListener('click', () => this.close());
    document.getElementById('aiClearBtn')?.addEventListener('click', () => {
      if (confirm('Очистити всю історію чату?')) this.clearHistory();
    });
    document.getElementById('aiChatPanel')?.addEventListener('click', e => {
      if (e.target.id === 'aiChatPanel') this.close();
    });
    document.getElementById('aiSendBtn')?.addEventListener('click', () => void this._handleSend());
    document.getElementById('aiInput')?.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void this._handleSend(); }
    });
    document.getElementById('aiInput')?.addEventListener('input', e => {
      e.target.style.height = 'auto';
      e.target.style.height = Math.min(e.target.scrollHeight, 100) + 'px';
    });
    document.getElementById('aiMessagesList')?.addEventListener('click', e => {
      const copy=e.target.closest('[data-ai-copy]');if(copy){const message=this.history.find(m=>m.role==='assistant'&&m.ts===Number(copy.dataset.aiCopy));if(message){(navigator.clipboard?.writeText(message.content)||Promise.reject(new Error('CLIPBOARD_UNAVAILABLE'))).then(()=>{copy.textContent='Скопійовано ✓';this._chatToast('Скопійовано');}).catch(()=>this._chatToast('Не вдалося скопіювати. Виділіть текст відповіді.'));}return;}
      const btn = e.target.closest('.ai-suggestion');
      if (btn?.dataset.text) void this.sendMessage(btn.dataset.text);
    });
  }

  async _handleSend() {
    const input = document.getElementById('aiInput');
    if (!input) return;
    const text = input.value.trim();
    if(!text||this.isLoading)return;
    const owner=this._scope();input.value='';input.style.height='auto';
    const sent=await this.sendMessage(text);if(!sent&&this._scope()===owner&&!input.value)input.value=text;
  }
}

let komunalkaAI = null;

function initAI() {
  if (komunalkaAI) return;
  komunalkaAI = new KomunalkaAI();
  komunalkaAI.init();
  document.getElementById('aiFabBtn')?.classList.remove('hidden');
  window.komunalkaAI = komunalkaAI;
}

window.initAI      = initAI;
