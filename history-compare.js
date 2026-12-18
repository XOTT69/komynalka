// Compare charges in cents, independently of payment dates and amounts.
const valid=r=>/^\d{4}-(0[1-9]|1[0-2])$/.test(r.month)&&r.total!=null&&String(r.total).trim()!==''&&Number.isFinite(+r.total)&&+r.total>=0;
const money=n=>(n/100).toLocaleString('uk-UA',{style:'currency',currency:'UAH'});
const delta=n=>(n>0?'+':'')+money(n);
const period=key=>new Date(key+'-01T12:00:00Z').toLocaleString('uk-UA',{month:'long',year:'numeric',timeZone:'UTC'});

export function choices(rows,current){
  const counts=new Map();
  for(const r of rows)counts.set(r.month,(counts.get(r.month)||0)+1);
  if(counts.get(current.month)!==1||!valid(current))return [];
  const candidates=rows.filter(r=>r.month!==current.month&&counts.get(r.month)===1&&valid(r));
  const earlier=candidates.filter(r=>r.month<current.month).sort((a,b)=>b.month.localeCompare(a.month));
  const later=candidates.filter(r=>r.month>current.month).sort((a,b)=>a.month.localeCompare(b.month));
  return earlier.concat(later);
}

export function open(card,current,rows){
  if(!card.isConnected||!rows.includes(current)||card.querySelector('.details-panel').classList.contains('hidden'))return;
  const box=card.querySelector('.record-compare');
  const trigger=box.querySelector('[data-compare]');
  if(!trigger)return;
  const options=choices(rows,current);
  if(!options.length){
    trigger.textContent='Для порівняння потрібні два місяці з одним рахунком за кожен';
    trigger.disabled=true;
    return;
  }
  const doc=box.ownerDocument;
  const label=doc.createElement('label'),picker=doc.createElement('select');
  label.append('Порівняти з місяцем',picker);
  for(const r of options){
    const option=doc.createElement('option');
    option.value=r.month;option.textContent=period(r.month);
    picker.append(option);
  }
  const result=doc.createElement('div');
  result.setAttribute('aria-live','polite');
  const close=doc.createElement('button');
  close.type='button';close.textContent='Згорнути порівняння';
  close.onclick=()=>{box.replaceChildren(trigger);trigger.focus({preventScroll:true});};
  function draw(){
    const base=options[picker.selectedIndex];
    const bill=KomunalkaInsights.billComparison(base,current);
    result.replaceChildren();
    if(!bill){result.textContent='Бракує даних про суми.';return;}
    function line(name,value,tone=''){
      const row=doc.createElement('div'),key=doc.createElement('span'),amount=doc.createElement('strong');
      key.textContent=name;amount.textContent=value;
      row.className='compare-line';row.dataset.tone=tone;
      row.append(key,amount);result.append(row);
    }
    line(period(base.month),money(bill.before));
    line(period(current.month),money(bill.after));
    const pct=bill.before?Math.round(100*bill.delta/bill.before):0;
    line('Зміна нарахувань',bill.delta?delta(bill.delta)+(pct?' ('+(pct>0?'+':'')+pct+'%)':''):'Без змін',
      bill.delta>0?'more':bill.delta<0?'less':'same');
    for(const r of bill.rows){
      if(r.delta===0)continue;
      line(r.label+(r.tariffChanged?' · зміна тарифу':'')+(r.modeChanged?' · зміна режиму':''),r.delta===null?'Немає даних':delta(r.delta));
    }
    if(bill.residual)line('Без розбивки за послугами',delta(bill.residual));
  }
  picker.onchange=draw;
  box.replaceChildren(label,result,close);
  draw();picker.focus({preventScroll:true});
}

const normalize=value=>String(value).toLowerCase().replace(/\s+/g,'').replace(/,/g,'.');
export function paymentIndex(rows,paid){
  return rows.filter(valid).map(r=>{
    const amount=Math.round(paid(r)*100),total=Math.round(Number(r.total)*100);
    const reference=String(r.paymentReference||'').trim();
    const iso=/^\d{4}-\d\d-\d\d$/.test(r.paymentDate)?r.paymentDate:'';
    const date=iso.split('-').reverse().join('.');
    const month=period(r.month);
    const terms=[reference,iso,date,r.month,month,money(amount)].map(normalize);
    return {period:r.month,amount,total,reference,date,month,terms,sort:iso||r.month+'-00'};
  }).filter(r=>r.amount>0).sort((a,b)=>b.sort.localeCompare(a.sort));
}
export function paymentMatches(index,mode,query){
  const term=normalize(query);
  return index.filter(r=>(mode==='all'||(mode==='ref'?!!r.reference:mode==='part'?r.amount<r.total:r.amount>=r.total))
    &&r.terms.some(t=>t.includes(term)));
}
export function paymentReport(index,mode,query,from,to){
  const invalid=Boolean(from&&to&&from>to);
  const rows=paymentMatches(index,mode,query).filter(r=>(!from||r.period>=from)&&(!to||r.period<=to));
  const paid=rows.reduce((s,r)=>s+r.amount,0),total=rows.reduce((s,r)=>s+r.total,0);
  return {rows,invalid,paid,total,due:total-paid};
}
export function paymentCSV({rows,total,paid,due}){
  const decimal=n=>(n/100).toFixed(2).replace('.',',');
  const lines=[['Місяць рахунку','Дата оплати','Нараховано (грн)','Сплачено (грн)','Залишок (грн)','Квитанція або операція']];
  for(const r of rows){
    const ref=/^\s*[=+@-]/.test(r.reference)?"'"+r.reference:r.reference;
    lines.push([r.period,r.date,decimal(r.total),decimal(r.amount),decimal(r.total-r.amount),ref]);
  }
  lines.push(['Разом','',decimal(total),decimal(paid),decimal(due),'']);
  return '\uFEFF'+lines.map(line=>line.map(value=>'"'+value.replace(/"/g,'""')+'"').join(';')).join('\r\n')+'\r\n';
}
export function payments(){
  const dialog=$('paymentsView'),input=$('paymentQuery'),list=$('paymentRows'),more=$('morePayments');
  if(dialog.open||!$('tabHistory').classList.contains('tab-active'))return;
  const index=paymentIndex(records,getPaidAmount);
  let mode='all',limit=24;
  const modes=$('paymentModes');
  const from=$('paymentFrom'),to=$('paymentTo'),report=$('paymentReport'),csv=$('paymentCSV'),clear=$('paymentClear');
  const months=[...new Set(index.map(r=>r.period))].sort();
  for(const selector of [from,to]){
    selector.replaceChildren(new Option('Усі',''),...months.map(m=>new Option(m.split('-').reverse().join('.'),m)));
  }
  const selected=()=>paymentReport(index,mode,input.value,from.value,to.value);
  from.onchange=to.onchange=()=>{limit=24;draw();};
  clear.onclick=()=>{from.value=to.value='';limit=24;draw();};
  csv.onclick=()=>{
    const data=selected();
    if(data.rows.length)downloadBlob(paymentCSV(data),'komunalka-payments.csv','text/csv;charset=utf-8;');
  };
  function draw(){
    const {rows,paid,total,due,invalid}=selected();
    for(const button of modes.children)button.setAttribute('aria-pressed',String(button.dataset.mode===mode));
    const message=invalid?'Початковий місяць має бути не пізніше кінцевого.':
      index.length?'Збігів немає. Змініть запит, період або фільтр.':'Для цієї адреси ще немає збережених оплат.';
    $('paymentCount').textContent=rows.length?'Записів: '+rows.length+' · Сплачено '+money(paid):message;
    report.querySelector('summary').textContent=from.value||to.value?'Звіт · '+(from.value||months[0])+' – '+(to.value||months.at(-1)):'Звіт за період';
    csv.disabled=!rows.length;
    const totals=$('paymentTotals');
    totals.replaceChildren();
    if(rows.length){
      for(const [label,value] of [['Нараховано',total],['Сплачено',paid],['Залишок',due]]){
        const term=document.createElement('dt'),sum=document.createElement('dd');
        term.textContent=label;sum.textContent=money(value);totals.append(term,sum);
      }
    }
    list.replaceChildren();
    for(const r of rows.slice(0,limit)){
      const card=document.createElement('details'),summary=document.createElement('summary');
      const line=(parent,tag,text)=>{
        const el=document.createElement(tag);el.textContent=text;parent.append(el);
      };
      card.append(summary);
      line(summary,'strong',r.month);
      line(summary,'b',money(r.amount));
      line(summary,'small',(r.amount<r.total?'Частково':'Сплачено')+' · '+(r.date||'Дата не вказана'));
      line(card,'p','Нараховано '+money(r.total)+' · Залишок '+money(r.total-r.amount));
      line(card,'p',r.reference?'Квитанція або операція · '+r.reference:'Номер квитанції не вказано');
      list.append(card);
    }
    more.hidden=rows.length<=limit;
  }
  modes.onclick=e=>{if(e.target.dataset.mode){mode=e.target.dataset.mode;limit=24;draw();}};
  input.oninput=()=>{limit=24;draw();};
  more.onclick=()=>{const start=limit;limit+=24;draw();list.children[start]?.querySelector('summary').focus();};
  const observer=new MutationObserver(()=>dialog.close());
  observer.observe($('tabHistory'),{attributes:true,attributeFilter:['class']});
  observer.observe($('recordsList'),{childList:true});
  dialog.onclose=()=>{
    observer.disconnect();input.value='';list.replaceChildren();$('paymentCount').textContent='';
    report.open=false;report.querySelector('summary').textContent='Звіт за період';
    from.replaceChildren();to.replaceChildren();$('paymentTotals').replaceChildren();
    csv.onclick=clear.onclick=from.onchange=to.onchange=null;
    input.oninput=modes.onclick=more.onclick=dialog.onclose=null;
  };
  draw();dialog.showModal();dialog.scrollTop=0;
}
