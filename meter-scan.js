(function(global){
  'use strict';
  // Seven segment probes in a normalized, tightly selected row of equal cells.
  const patterns=['1111110','0110000','1101101','1111001','0110011','1011011','1011111','1110000','1111111','1111011'];
  const probes=[[.5,.09],[.83,.28],[.83,.72],[.5,.91],[.17,.72],[.17,.28],[.5,.5]];
  function read({width,height,data},count,light=false){
    if(!Number.isInteger(count)||count<1||count>12||width<12*count||height<22)return null;
    const cell=width/count;
    if(cell/height<.26||cell/height>1.2)return null;
    const luminance=(x,y)=>{
      const k=(y*width+x)*4;
      return (data[k]*3+data[k+1]*6+data[k+2])/10;
    };
    const values=[];
    for(let i=0;i<count;i++){
      const averages=probes.map(([x,y],j)=>{
        const horizontal=j===0||j===3||j===6;
        const dx=horizontal ? .18 : .095,dy=horizontal ? .052 : .09;
        let sum=0,n=0;
        for(let v=Math.floor((y-dy)*height);v<Math.ceil((y+dy)*height);v++){
          for(let u=Math.floor((i+x-dx)*cell);u<Math.min(width,Math.ceil((i+x+dx)*cell));u++){
            sum+=luminance(u,v);n++;
          }
        }
        return sum/n;
      });
      const background=[.29,.71].map(y=>luminance(Math.floor((i+.5)*cell),Math.floor(y*height)));
      const bg=(background[0]+background[1])/2;
      const contrast=averages.map(a=>light?a-bg:bg-a);
      const peak=Math.max(...contrast);
      if(peak<28||Math.abs(background[0]-background[1])>peak*.45)return null;
      const bits=contrast.map(v=>v/peak);
      if(bits.some(v=>v>.29&&v<.48))return null;
      const digit=patterns.indexOf(bits.map(v=>v>=.48?'1':'0').join(''));
      if(digit<0)return null;
      values.push(digit);
    }
    return values.join('');
  }
  function format(digits,places){
    if(!/^\d{1,12}$/.test(digits)||!Number.isInteger(places)||places<0||places>=digits.length)return '';
    return places?digits.slice(0,-places)+','+digits.slice(-places):digits;
  }
  global.MeterScan={read,format};
  if(!global.document)return;
  const dialog=document.createElement('dialog');
  dialog.id='scanDialog';dialog.setAttribute('aria-labelledby','scanTitle');
  dialog.innerHTML=`
    <div class="scan-row"><h2 id="scanTitle">Показники з фото</h2><button type="button" id="scanClose" aria-label="Закрити">×</button></div>
    <p id="scanHome"></p>
    <label>Лічильник<select id="scanTarget"></select></label>
    <label class="scan-file">Зробити або вибрати фото<input id="scanFile" type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" aria-label="Вибрати фото"></label>
    <p>Фото обробляється лише на цьому пристрої. Після закриття воно не зберігається в застосунку.</p>
    <div id="scanEditor" hidden>
      <p>Обведіть пальцем один ряд цифр без одиниць виміру. Залиште однакові проміжки з обох боків.</p>
      <canvas id="scanPhoto" aria-label="Фото лічильника. Виділіть ряд цифр або використайте повзунки нижче."></canvas>
      <div class="scan-row"><button type="button" id="scanReset">Усе фото</button><button type="button" id="scanRotate">Повернути ↻</button></div>
      <details><summary>Уточнити межі</summary><div id="scanEdges"></div></details>
      <canvas id="scanCrop" aria-label="Виділені цифри"></canvas>
      <div class="scan-row"><label>Усього цифр<select id="scanCount"></select></label>
      <label>Після коми<select id="scanDecimals"></select></label></div>
      <label class="scan-check"><input id="scanLight" type="checkbox"> Світлі цифри на темному тлі</label>
      <button type="button" class="bill-action" id="scanRead">Розпізнати цифровий дисплей</button>
      <p>Для механічного лічильника введіть число вручну. Десяткову кому задайте самостійно.</p>
      <label>Поточний показник<input type="text" inputmode="decimal" id="scanValue" autocomplete="off" placeholder="Введіть число"></label>
      <p id="scanPrevious"></p>
      <label class="scan-check"><input type="checkbox" id="scanConfirm"> Звірено з фото. Замінити поточне значення у формі.</label>
    </div>
    <p id="scanStatus" role="status"></p>
    <button type="button" class="bill-action" id="scanApply" disabled>Перенести в чернетку</button>`;
  document.body.append(dialog);
  const el=name=>dialog.querySelector('#scan'+name);
  const photo=el('Photo'),crop=el('Crop'),source=document.createElement('canvas');
  const targets=[['w','Холодна вода','showWater'],['hw','Гаряча вода','showHotWater'],['d','Світло · день','showElectro'],['n','Світло · ніч','showElectro'],['g','Газ','showGas']];
  const allowed=()=>targets.filter(([key,,pref])=>prefs[pref]&&(key!=='n'||nightElectricityEnabled()));
  const scope=()=>JSON.stringify([sessionLogin,currentAddressId,$('monthInput').value]);
  let owner,version=0,box,start,snapshot,ready=false;
  const status=text=>el('Status').textContent=text;
  const resetValue=()=>{el('Value').value='';el('Confirm').checked=false;el('Apply').disabled=true;status('');};
  function clear(){
    version++;ready=false;start=null;el('Editor').hidden=true;resetValue();
    for(const c of [photo,crop,source])c.width=c.height=1;
  }
  function close(){clear();owner=null;snapshot=null;el('File').value='';el('Home').textContent=el('Previous').textContent='';}
  dialog.addEventListener('close',close);
  el('Close').onclick=()=>dialog.close();
  function target(){
    resetValue();
    const key=el('Target').value,prior=$(key+'Prev').value,current=$(key+'Cur').value;
    snapshot={key,prior,current};
    el('Previous').textContent='Попередній показник · '+(prior||'—')+'  /  Зараз у формі · '+(current||'—');
  }
  el('Target').onchange=target;
  function open(){
    if(!requireEdit())return;
    if(!allowed().length||!$('monthInput').value)return showToast('Оберіть місяць і ввімкніть лічильник.');
    close();owner=scope();
    el('Home').textContent=currentAddressSnapshot().name+' · '+$('monthInput').value;
    el('Target').replaceChildren(...allowed().map(([key,label])=>new Option(label,key)));
    el('Count').value='5';el('Decimals').value='0';el('Light').checked=false;
    target();dialog.showModal();
  }
  for(let n=1;n<=12;n++)el('Count').add(new Option(n,n));
  for(let n=0;n<=6;n++)el('Decimals').add(new Option(n,n));
  const sliders=['Ліворуч','Зверху','Праворуч','Знизу'].map((text,i)=>{
    const label=document.createElement('label'),input=document.createElement('input');
    input.type='range';input.min=0;input.max=1000;
    label.append(text,input);el('Edges').append(label);
    input.oninput=()=>{
      const value=Number(input.value)/1000;
      box[i]=i<2?Math.min(value,box[i+2]-.02):Math.max(value,box[i-2]+.02);
      draw();
    };
    return input;
  });
  function draw(){
    resetValue();
    const [l,t,r,b]=box;
    sliders.forEach((s,i)=>s.value=Math.round(box[i]*1000));
    const w=photo.width,h=photo.height;
    const ctx=photo.getContext('2d');
    ctx.drawImage(source,0,0,w,h);
    ctx.fillStyle='rgba(0,0,0,.5)';
    ctx.fillRect(0,0,w,t*h);ctx.fillRect(0,b*h,w,h);
    ctx.fillRect(0,t*h,l*w,(b-t)*h);ctx.fillRect(r*w,t*h,(1-r)*w,(b-t)*h);
    ctx.strokeStyle='#37e3bf';ctx.lineWidth=Math.max(w,h)/180;ctx.strokeRect(l*w,t*h,(r-l)*w,(b-t)*h);
    const sw=(r-l)*source.width,sh=(b-t)*source.height,scale=Math.min(1,1200/sw,640/sh);
    crop.width=Math.max(1,Math.round(sw*scale));crop.height=Math.max(1,Math.round(sh*scale));
    crop.getContext('2d').drawImage(source,l*source.width,t*source.height,sw,sh,0,0,crop.width,crop.height);
  }
  function reset(){
    box=[0,0,1,1];photo.width=source.width;photo.height=source.height;draw();
  }
  el('Reset').onclick=reset;
  el('Rotate').onclick=()=>{
    photo.width=source.height;photo.height=source.width;
    const ctx=photo.getContext('2d');ctx.translate(photo.width,0);ctx.rotate(Math.PI/2);ctx.drawImage(source,0,0);
    source.width=photo.width;source.height=photo.height;source.getContext('2d').drawImage(photo,0,0);reset();
  };
  function point(e){
    const rect=photo.getBoundingClientRect(),clamp=v=>Math.max(0,Math.min(1,v));
    return [clamp((e.clientX-rect.left)/rect.width),clamp((e.clientY-rect.top)/rect.height)];
  }
  photo.onpointerdown=e=>{if(e.isPrimary){photo.setPointerCapture(e.pointerId);start=point(e);}};
  photo.onpointermove=e=>{
    if(!start||!e.isPrimary)return;
    const [x,y]=point(e),[a,b]=start;
    if(Math.abs(a-x)<.02||Math.abs(b-y)<.02)return;
    box=[Math.min(x,a),Math.min(y,b),Math.max(x,a),Math.max(y,b)];draw();
  };
  photo.onpointerup=photo.onpointercancel=()=>{start=null;};
  el('File').onchange=async()=>{
    const file=el('File').files[0];if(!file)return;
    clear();el('File').value='';
    const token=version;
    if(file.size>15*1024*1024||!/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type))return status('Оберіть фото до 15 МБ у форматі JPEG, PNG, WebP або HEIC.');

    try{
      status('Відкриваємо фото…');
      const url=await new Promise((resolve,reject)=>{
        const reader=new FileReader();
        reader.onload=()=>resolve(reader.result);reader.onerror=reject;
        reader.readAsDataURL(file);
      });
      if(token!==version)return;
      const image=new Image();image.src=url;await image.decode();
      if(token!==version||!dialog.open||owner!==scope())return;
      const scale=Math.min(1,1800/Math.max(image.naturalWidth,image.naturalHeight));
      source.width=Math.max(1,Math.round(image.naturalWidth*scale));source.height=Math.max(1,Math.round(image.naturalHeight*scale));
      source.getContext('2d').drawImage(image,0,0,source.width,source.height);
      ready=true;el('Editor').hidden=false;reset();
    }catch{if(token===version)status('Не вдалося прочитати фото. Спробуйте JPEG або PNG.');}

  };
  for(const name of ['Count','Decimals','Light'])el(name).onchange=resetValue;
  el('Read').onclick=()=>{
    resetValue();
    const digits=read(crop.getContext('2d').getImageData(0,0,crop.width,crop.height),Number(el('Count').value),el('Light').checked);
    if(!digits)return status('Не вдалося розпізнати всі цифри. Уточніть рамку або введіть число вручну.');
    el('Value').value=format(digits,Number(el('Decimals').value));
    status(el('Value').value?'Перевірте кожну цифру та положення коми.':'Перевірте кількість знаків після коми.');
  };
  el('Value').oninput=()=>{el('Confirm').checked=false;el('Apply').disabled=true;status('');};
  el('Confirm').onchange=()=>{el('Apply').disabled=!el('Confirm').checked;};
  el('Apply').onclick=()=>{
    if(!ready||!el('Confirm').checked||!requireEdit())return;
    const {key,prior,current}=snapshot;
    const field=$(key+'Cur');
    if(scope()!==owner||!allowed().some(([id])=>id===key)||field.value!==current||$(key+'Prev').value!==prior||field.disabled)
      return status('Форма змінилася. Закрийте фото й перевірте адресу та показники.');
    const raw=el('Value').value.trim().replace(',','.');
    if(!/^\d{1,12}(\.\d{1,6})?$/.test(raw))return status('Введіть невід’ємне число, до 6 знаків після коми.');
    if(prior!==''&&Number(raw)<Number(prior))return status('Показник менший за попередній. Перевірте цифри або оформіть заміну лічильника.');
    field.value=raw;field.dispatchEvent(new Event('input',{bubbles:true}));
    dialog.close();focusEntryField(field);
  };
  global.MeterScan.open=open;
})(globalThis);
