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
