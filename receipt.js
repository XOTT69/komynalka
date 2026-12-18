(function(global){
  'use strict';
  const months=['січ','лют','бер','квіт','трав','черв','лип','серп','верес','жовт','листоп','груд'];
  const unique=set=>set.size===1?[...set][0]:'';
  function amount(raw){
    const clean=raw.trim().replace(/[\s₴]/g,'').replace(/грн\.?$/i,'').replace(',','.');
    if(!/^\d{1,9}(?:\.\d{1,2})?$/.test(clean)||Number(clean)<=0)return '';
    return Number(clean).toFixed(2).replace('.',',');
  }
  function parse(text){
    const lines=text.slice(0,30000).replace(/[\u00a0\u202f]/g,' ').split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
    const totals=new Set(),fallback=new Set(),providers=new Set(),periods=new Set();
    for(const [i,line] of lines.entries()){
      const price=line.match(/^(?:[\d.]+\s*)?(?:(?:всього|усього|разом|сума|загалом)\s+)?(до сплати|до оплати|сплачено|сума платежу|сума переказу|усього|всього|разом|сума)\s*(?:\(?грн\.?\)?)?\s*[:=–—-]?\s*(.*)$/i);
      if(price){
        const value=amount(price[2]||lines[i+1]||'');
        if(value)(/^(до |сплачено|сума платежу|сума переказу)/i.test(price[1])?totals:fallback).add(value);
      }
      const company=line.match(/^(?:одержувач|отримувач|постачальник|надавач послуг|підприємство)(?: коштів| послуг)?\s*[:–—-]?\s*(.*)$/i);
      const name=company?(company[1]||lines[i+1]||''):/^(ТОВ|КП|ПрАТ|АТ|ПАТ)\s+[«"“]/i.test(line)?line:'';
      const provider=name.split(/\s+(?:IBAN|ЄДРПОУ|р[\/.]р|UA\d{2})/i)[0].trim();
      if(provider.length>=3&&provider.length<=120&&!/^(?:UA\d|ЄДРПОУ|IBAN|рахунок|сума|період)/i.test(provider))providers.add(provider);
      const label=line.match(/(?:період(?: оплати| нарахування| послуг)?|(?:^|\s)за(?: місяць)?)\s*[:–—-]?\s*(.*)$/i);
      if(!label)continue;
      const period=(label[1]||lines[i+1]||'').toLowerCase();
      const numeric=period.match(/^(0?[1-9]|1[0-2])[./-](20\d{2})(?![\d.\/-])/)||period.match(/^(20\d{2})[./-](0?[1-9]|1[0-2])(?![\d.\/-])/);
      const named=period.match(/^([а-яіїєґ]+)\s+(20\d{2})/);
      if(numeric){
        const [m,y]=numeric[1].length===4?[numeric[2],numeric[1]]:[numeric[1],numeric[2]];
        periods.add(y+'-'+m.padStart(2,'0'));
      }else if(named){
        const month=months.findIndex(prefix=>named[1].startsWith(prefix))+1;
        if(month)periods.add(named[2]+'-'+String(month).padStart(2,'0'));
      }
    }
    const sums=totals.size?totals:fallback;
    return {amount:unique(sums),provider:unique(providers),period:unique(periods),ambiguous:[sums,providers,periods].some(set=>set.size>1)};
  }
  global.ReceiptScan={parse,amount};
  if(!global.document)return;
  const d=document.createElement('dialog');
  d.id='receiptScanDialog';d.setAttribute('aria-labelledby','rcTitle');
  d.innerHTML=`
    <div class="rc-head"><h2 id="rcTitle">Додати квитанцію</h2><button type="button" id="rcClose" aria-label="Закрити">×</button></div>
    <p id="rcHome"></p>
    <label class="rc-photo">Вибрати фото або скриншот<input type="file" id="rcFile" accept="image/jpeg,image/png,image/webp,image/heic,image/heif"></label>
    <p>Фото обробляється на пристрої. Для завантаження модуля розпізнавання потрібен інтернет.</p>
    <label>Текст квитанції<textarea rows="4" maxlength="30000" id="rcText" placeholder="Або вставте текст із PDF чи банківського застосунку"></textarea></label>
    <button class="bill-action" type="button" id="rcParse">Знайти реквізити в тексті</button>
    <p id="rcStatus" role="status"></p>
    <form id="rcForm">
      <label>Постачальник<input id="rcProvider" maxlength="120" required></label>
      <div class="rc-fields"><label>Сума, ₴<input id="rcAmount" inputmode="decimal" required></label>
      <label>Період послуг<input type="month" id="rcPeriod" required></label></div>
      <p>У нотатку потраплять лише ці три поля. Нотатка зберігається разом із записом. Нарахування й статус оплати залишаться без змін.</p>
      <label class="rc-check"><input type="checkbox" id="rcCheck" required> Я звірив(-ла) дані з квитанцією</label>
      <button type="submit" id="rcApply" class="bill-action" disabled>Додати до нотатки</button>
    </form>`;
  document.body.append(d);
  const el=id=>d.querySelector('#rc'+id);
  const status=s=>el('Status').textContent=s;
  const scope=()=>JSON.stringify([sessionLogin,currentAddressId,$('monthInput').value]);
  let context,run=0,worker,timeout,loading;
  function reset(){
    el('Form').reset();el('Apply').disabled=true;
  }
  function stop(){
    run++;clearTimeout(timeout);worker?.terminate();worker=null;
    el('Text').readOnly=false;el('Parse').disabled=false;
    el('Form').hidden=false;
  }
  function cleanup(){
    stop();context=null;reset();el('File').value=el('Text').value=el('Home').textContent='';status('');
  }
  function extract(){
    const data=parse(el('Text').value);
    reset();
    el('Amount').value=data.amount;el('Provider').value=data.provider;el('Period').value=data.period;
    status(data.ambiguous?'Є кілька варіантів. Заповніть неоднозначні поля вручну.':
      data.amount&&data.period&&data.provider?'Перевірте розпізнані дані.':'Заповніть пропущені поля вручну.');
  }
  function library(){
    if(!loading)loading=new Promise((resolve,reject)=>{
      const script=document.createElement('script');script.src='receipt-engine/tesseract.min.js';
      script.onload=resolve;script.onerror=()=>{loading=null;reject(Error('OCR'));};document.head.append(script);
    });
    return loading;
  }
  el('File').onchange=async()=>{
    const file=el('File').files[0];if(!file)return;
    stop();reset();el('File').value=el('Text').value='';
    if(file.size>15*1024*1024||!/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type))return status('Виберіть фото до 15 МБ або вставте текст.');
    const token=run,active=()=>token===run&&d.open&&scope()===context;
    const failure=()=>{if(token===run){stop();status('Не вдалося прочитати фото. Повторіть із чіткішим знімком або вставте текст.');}};
    el('Text').readOnly=true;el('Parse').disabled=true;el('Form').hidden=true;
    status('Завантажуємо українську модель…');
    timeout=setTimeout(failure,90000);
    try{
      const image=await createImageBitmap(file);
      if(!active()){image.close();return;}
      const canvas=document.createElement('canvas'),scale=Math.min(1,2200/Math.max(image.width,image.height));
      canvas.width=Math.round(image.width*scale);canvas.height=Math.round(image.height*scale);
      const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.drawImage(image,0,0,canvas.width,canvas.height);image.close();
      await library();if(!active())return;
      const base=new URL('receipt-engine/',document.baseURI).href;
      const engine=await global.Tesseract.createWorker('ukr',1,{
        workerPath:base+'worker.min.js',workerBlobURL:false,corePath:base+'core.js',langPath:base.slice(0,-1),
        errorHandler:failure,logger:info=>{if(active()&&info.status==='recognizing text')status('Розпізнаємо текст · '+Math.round(info.progress*100)+'%');}
      });
      if(!active()){engine.terminate();return;}
      worker=engine;
      const result=await engine.recognize(canvas);
      if(!active())return;
      el('Text').value=result.data.text.slice(0,30000);stop();extract();
    }catch{failure();}
  };
  el('Parse').onclick=extract;
  el('Text').oninput=()=>{reset();status('Натисніть «Знайти реквізити в тексті».');};
  el('Form').oninput=e=>{
    if(e.target!==el('Check'))el('Check').checked=false;
    el('Apply').disabled=!el('Check').checked;
  };
  el('Form').onsubmit=e=>{
    e.preventDefault();
    if(!requireEdit()||!el('Check').checked||el('Form').hidden)return;
    if(context!==scope())return status('Адреса або місяць змінилися. Відкрийте квитанцію знову.');
    const price=amount(el('Amount').value),name=el('Provider').value.trim(),period=el('Period').value;
    if(!price||!name)return status('Перевірте назву та суму в гривнях.');
    if(period!==$('monthInput').value)return status('Період не збігається. Виберіть у формі показників місяць '+period+' і додайте квитанцію знову.');
    const note=$('recordNote'),line='Квитанція · '+name+' · '+period+' · '+price+' ₴';
    if(note.value.split('\n').includes(line))return status('Ця квитанція вже є в нотатці.');
    const next=note.value+(note.value?'\n':'')+line;
    if(note.maxLength>=0&&next.length>note.maxLength)return status('Скоротіть нотатку перед додаванням.');
    note.value=next;note.dispatchEvent(new Event('input',{bubbles:true}));
    d.close();note.focus();showToast('Додано в чернетку. Перевірте запис перед збереженням.');
  };
  el('Close').onclick=()=>d.close();d.addEventListener('close',cleanup);
  global.ReceiptScan.open=()=>{
    if(!requireEdit())return;
    if(!$('monthInput').value)return showToast('Виберіть місяць показників.');
    cleanup();context=scope();el('Home').textContent=currentAddressSnapshot().name+' · '+$('monthInput').value;d.showModal();
  };
})(globalThis);
