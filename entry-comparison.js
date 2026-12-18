// A missing month, a partial two-zone entry or an ambiguous bill is not zero.
const services={blockWater:'water',blockHotWater:'hotWater',blockElectro:'electro',blockGas:'gas'};
const quantity=n=>n.toLocaleString('uk-UA',{maximumFractionDigits:6});
const round=n=>Number(n.toFixed(6));

export function previousUsage(history,month,service){
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))return {};
  const [year,m]=month.split('-').map(Number);
  const period=String(year-(m===1?1:0))+'-'+String(m===1?12:m-1).padStart(2,'0');
  const prior=history.filter(r=>r.month===period);
  if(prior.length!==1)return {period,duplicate:prior.length>1};
  const value=KomunalkaInsights.recordedUsage(prior[0],service);
  return {period,value:Number.isFinite(value)?round(value):null};
}

export function describe(prior,current,unit){
  if(!Number.isFinite(prior.value))return {note:prior.duplicate?'Кілька записів за попередній місяць. Перевірте історію.':'За попередній місяць немає повних показників.'};
  const label='Минулого місяця · '+quantity(prior.value)+' '+unit;
  if(current==null)return {note:label};
  const delta=round(current-prior.value);
  const sign=delta>0?'+':'';
  const percent=prior.value>0?Math.round(delta/prior.value*100):0;
  const change=delta===0?'Без змін':sign+quantity(delta)+' '+unit+(percent?' ('+sign+percent+'%)':'');
  return {note:label,change,tone:delta>0?'more':delta<0?'less':'same'};
}

function message(group,id,month){
  const unit=id==='electro'?'кВт·год':'м³';
  const missing=group.fields.some(key=>$(key).value!==''&&$(key.replace('Cur','Prev')).value==='');
  if(group.invalid||missing)return {tone:'error',note:missing?'Введіть попередній показник. Якщо це нуль, вкажіть 0.':'Перевірте числа. Якщо встановили новий лічильник, виберіть «Заміна лічильника».'};
  const prior=previousUsage(records,month,id);
  if(!group.complete){
    if(group.fields.length===2&&group.fields.some(key=>$(key).value!==''))return {note:'Для порівняння потрібні і денні, і нічні показники.'};
    return describe(prior,null,unit);
  }
  const events=formMeterEvents();
  let total=0;
  for(const key of group.fields){
    const prev=key.replace('Cur','Prev');
    const value=KomunalkaMeters.usage($(prev).value,$(key).value,events[prev]);
    if(value===null)return {note:'Звірте показники та дані заміни лічильника.',tone:'error'};
    total+=value;
  }
  if(id==='electro'&&group.fields.length===1){
    const bill=records.find(r=>r.month===month);
    if(bill&&recordUsage(bill,'nPrev','nCur')>0)return {note:'Запис містить нічне споживання. Для порівняння ввімкніть дві зони.'};
  }
  return describe(prior,round(total),unit);
}

export function render(){
  if(!$('tabCalc').classList.contains('tab-active'))return;
  const month=$('monthInput').value;
  for(const group of activeMeterGroups()){
    const id=services[group.id];
    if(!id)continue;
    const rate=$(group.id+'Rate');
    let panel=$(group.id+'Comparison');
    if(!panel){
      panel=document.createElement('div');
      panel.id=group.id+'Comparison';
      panel.className='meter-comparison';
      panel.setAttribute('aria-live','polite');
      panel.setAttribute('aria-atomic','true');
      rate.before(panel);
    }
    const {note,change,tone}=message(group,id,month);
    if(panel.dataset.month===month&&panel.textContent===note+(change||'')&&panel.dataset.tone===(tone||''))continue;
    panel.dataset.month=month;
    panel.dataset.tone=tone||'';
    const label=document.createElement('span');
    label.textContent=note;
    panel.replaceChildren(label);
    if(change){
      const tag=document.createElement('strong');
      tag.textContent=change;
      panel.append(tag);
    }
  }
}
