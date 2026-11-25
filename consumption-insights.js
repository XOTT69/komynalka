(function(global){
  'use strict';
  const definitions={
    water:{label:'Вода',unit:'м³',fields:[['wPrev','wCur']]},
    hotWater:{label:'Гаряча вода',unit:'м³',fields:[['hwPrev','hwCur']]},
    electro:{label:'Світло',unit:'кВт·год',fields:[['dPrev','dCur'],['nPrev','nCur']]},
    gas:{label:'Газ',unit:'м³',fields:[['gPrev','gCur']]},
  };
  const number=value=>{if(value==null||typeof value==='boolean'||(typeof value==='string'&&value.trim()===''))return null;const n=Number(value);return Number.isFinite(n)?n:null;};
  function usage(record,id){
    const definition=definitions[id];if(!definition||!record||record._filled?.[id]===false)return null;
    let total=0,found=false;
    for(const [previous,current] of definition.fields){if(record._enteredPrevious?.[previous]===false||record._enteredCurrent?.[current]===false)continue;const a=number(record[previous]),b=number(record[current]);if(a===null||b===null)continue;if(b<a)return null;const value=typeof global.KomunalkaMeters!=='undefined'?global.KomunalkaMeters.usage(a,b,record._meterEvents?.[previous]):b-a;if(value===null)return null;total+=value;found=true;}
    return found?total:null;
  }
  function compare(records,month,current){
    if(!/^\d{4}-\d{2}$/.test(String(month||'')))return[];
    const prior=(Array.isArray(records)?records:[]).filter(record=>/^\d{4}-\d{2}$/.test(String(record?.month||''))&&record.month<month).sort((a,b)=>b.month.localeCompare(a.month));
    return Object.entries(definitions).flatMap(([id,definition])=>{
      const value=number(current?.[id]);if(value===null||value<0)return[];
      const history=prior.map(record=>usage(record,id)).filter(value=>value!==null).slice(0,3);if(history.length<2)return[];
      const average=history.reduce((sum,item)=>sum+item,0)/history.length;if(average<=0)return[];
      const percent=Math.round((value-average)/average*100),tone=percent>=35?'high':percent<=-25?'low':'normal';
      const detail=tone==='high'?`На ${percent}% більше за середнє останніх ${history.length} місяців.`:tone==='low'?`На ${Math.abs(percent)}% менше за середнє останніх ${history.length} місяців.`:`Близько до середнього за останні ${history.length} місяці.`;
      return[{id,label:definition.label,unit:definition.unit,value,average,percent,tone,detail}];
    });
  }
  const billingServices=[
    ['water','waterCost',['water']],['hotWater','hotWaterCost',['hotWater']],
    ['electro','electroCost',['electroBase','electroWinter','winterLimit','nightCoef']],
    ['gas','gasCost',['gas']],
  ];
  const cents=value=>{const valueNumber=number(value);return valueNumber!==null&&valueNumber>=0?Math.round(valueNumber*100):null;};
  function recordedUsage(record,id){
    const definition=definitions[id];
    const fields=definition.fields.filter(([previous,current],index)=>{
      if(!index)return true;
      return record.calculationMode?.twoZone??(record._enteredCurrent?.[current]===true||Number(record[current])>0||Number(record[previous])>0);
    });
    if(fields.some(([previous,current])=>number(record[current])===null||number(record[previous])===null
      ||record._enteredCurrent?.[current]===false||record._enteredPrevious?.[previous]===false
      ||(Number(record[previous])===0&&record._enteredPrevious?.[previous]!==true)))return null;
    if(fields.length!==definition.fields.length){
      return usage({...record,nPrev:undefined,nCur:undefined},id);
    }
    return usage(record,id);
  }
  function billComparison(previous,current){
    const before=cents(previous?.total),after=cents(current?.total);
    if(before===null||after===null)return null;
    const rows=[];
    for(const [id,key,rates] of billingServices){
      const from=cents(previous[key])??(previous._filled?.[id]===false?0:null);
      const to=cents(current[key])??(current._filled?.[id]===false?0:null);
      if(!(from>0||to>0||previous._filled?.[id]||current._filled?.[id]))continue;
      const usageFrom=recordedUsage(previous,id),usageTo=recordedUsage(current,id);
      const tariffChanged=rates.some(rate=>{
        if(rate==='nightCoef'&&![previous,current].some(record=>record.calculationMode?.twoZone===true))return false;
        if(['electroWinter','winterLimit'].includes(rate)&&![previous,current].some(record=>(record.calculationMode?.winter??record.isWinter)===true))return false;
        const a=number(previous.tariffSnapshot?.[rate]),b=number(current.tariffSnapshot?.[rate]);
        return a!==null&&b!==null&&a!==b;
      });
      const modeChanged=id==='electro'&&['twoZone','winter'].some(mode=>{
        const a=previous.calculationMode?.[mode],b=current.calculationMode?.[mode];
        return typeof a==='boolean'&&typeof b==='boolean'&&a!==b;
      });
      rows.push({label:definitions[id].label,unit:definitions[id].unit,from,to,
        delta:from===null||to===null?null:to-from,usageFrom,usageTo,tariffChanged,modeChanged});
    }
    const customFrom=cents(previous.customCost),customTo=cents(current.customCost);
    if(customFrom>0||customTo>0){
      const earlier=previous.customData||{},later=current.customData||{};
      const items=[...new Set([...Object.keys(earlier),...Object.keys(later)])].map(id=>{
        const a=earlier[id],b=later[id];
        return {name:String(b?.name||a?.name||'Послуга').slice(0,100),
          from:a?cents(a.val):0,to:b?cents(b.val):0};
      });
      const complete=customFrom!==null&&customTo!==null&&items.every(item=>item.from!==null&&item.to!==null)
        && items.reduce((sum,item)=>sum+item.from,0)===customFrom
        && items.reduce((sum,item)=>sum+item.to,0)===customTo;
      rows.push({label:'Додаткові послуги',from:customFrom,to:customTo,
        delta:customFrom===null||customTo===null?null:customTo-customFrom,
        items:complete?items.filter(item=>item.from!==item.to):[]});
    }
    rows.sort((a,b)=>Math.abs(b.delta??0)-Math.abs(a.delta??0));
    const delta=after-before;
    return {before,after,delta,rows,residual:delta-rows.reduce((sum,row)=>sum+(row.delta??0),0)};
  }
  function comparisonForMonth(records,month){
    const current=records.filter(record=>record.month===month);
    if(current.length!==1)return null;
    const previousMonth=records.reduce((nearest,record)=>
      /^\d{4}-(0[1-9]|1[0-2])$/.test(record.month)&&record.month<month&&record.month>nearest?record.month:nearest,'');
    const previous=records.filter(record=>record.month===previousMonth);
    if(previous.length!==1)return null;
    const comparison=billComparison(previous[0],current[0]);
    return comparison?{comparison,current:current[0],previous:previous[0]}:null;
  }
  global.KomunalkaInsights=Object.freeze({usage,compare,billComparison,comparisonForMonth});
})(globalThis);
