(()=>{
 const el=id=>document.getElementById(id);
 const share=el('shareSite');
 if(share)share.onclick=async()=>{
   const url='https://mykomunalka.pp.ua/landing.html',status=el('shareStatus');
   status.textContent='';
   try{
     if(navigator.share){await navigator.share({title:'Комуналка',url});return;}
     await navigator.clipboard.writeText(url);status.textContent='Посилання скопійовано';
   }catch(err){if(err.name!=='AbortError')status.textContent='Скопіюйте посилання: '+url;}
 };
 const form=el('cost');
 if(!form)return;
 const fields=form.elements,buttons=el('services'),output=el('result');
 let service,unit;
 function reset(){
   const twice=service==='power'&&fields.zones.value==='2';
   el('night').hidden=!twice;
   output.textContent='Заповніть показники й тариф.';
 }
 function choose(){
   const id=location.hash.slice(1);
   service=['water','gas'].includes(id)?id:'power';
   unit=service==='power'?'кВт·год':'м³';
   el('unit').textContent=({power:'Електроенергія',water:'Вода',gas:'Газ'})[service]+' · '+unit;
   for(const b of buttons.children)b.setAttribute('aria-pressed',String(b.dataset.id===service));
   el('twoZone').hidden=service!=='power';form.reset();reset();
 }
 buttons.onclick=e=>{if(e.target.dataset.id)location.hash=e.target.dataset.id;};
 window.addEventListener('hashchange',choose);choose();form.oninput=reset;
 function read(name){
   const value=fields[name].value.trim().replace(',','.');
   if(!/^\d{1,9}(\.\d{1,6})?$/.test(value))throw Error('Введіть невід’ємні числа до 9 цифр і до 6 знаків після коми.');
   const [whole,part='']=value.split('.');
   return BigInt(whole+part.padEnd(6,'0'));
 }
 function zone(a,b,t){
   const diff=read(b)-read(a),price=read(t);
   if(diff<0n)throw Error('Поточний показник менший за попередній. Перевірте числа.');
   return {diff,cents:(diff*price+5000000000n)/10000000000n};
 }
 form.onsubmit=e=>{
   e.preventDefault();
   try{
     const day=zone('before','after','rate'),night=el('night').hidden?{diff:0n,cents:0n}:zone('previousNight','currentNight','rateNight');
     const cents=day.cents+night.cents;
     output.textContent=(Number(day.diff+night.diff)/1e6).toLocaleString('uk-UA',{maximumFractionDigits:6})+' '+unit+' · '+(cents/100n).toLocaleString('uk-UA')+','+String(cents%100n).padStart(2,'0')+' ₴';
   }catch(error){output.textContent=error.message;}
 };
})();
