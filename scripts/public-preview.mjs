import {readFile,writeFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import sharp from 'sharp';
import path from 'node:path';
const {window}=new JSDOM(await readFile('dist/index.html','utf8'));
const d=window.document;
const fill=(id,text)=>{d.getElementById(id).textContent=text;};
fill('dashBalance','728,00 ₴');fill('dashCurrentMonth','1 228,00 ₴');fill('dashPaid','500,00 ₴');
d.querySelector('#paymentProgress').hidden=false;
d.querySelector('#paidRatio').value=41;fill('paidPercent','Сплачено 41%');
d.querySelector('#dashPaymentBtn').remove();
const water=d.querySelector('#blockWater .meter-readings');
for(const [id,n] of [['wPrev',267],['wCur',280]]){
 const input=water.querySelector('#'+id);
 input.setAttribute('value',n);input.readOnly=true;
}
water.querySelectorAll('button,i,#wDiffBadge').forEach(n=>n.remove());
const html=await readFile('landing.html','utf8');
await writeFile('dist/landing.html',html.replace('<!-- live-balance -->',d.querySelector('.balance-panel').outerHTML)
 .replace('<!-- live-water -->','<h3>Вода</h3>'+water.outerHTML+'<p>13 м³ × 50,00 ₴ = <b>650,00 ₴</b></p>'));
window.close();
// Render the social card with the bundled Cyrillic font, without external requests.
const text=async (label,size,color,left,top)=>{
 const input=await sharp({text:{text:'<span foreground="'+color+'">'+label+'</span>',font:'Roboto '+size,fontfile:path.resolve('vendor/fonts/Roboto-Regular.ttf'),rgba:true}}).png().toBuffer();
 return {input,left,top};
};
const bg=Buffer.from('<svg width="1200" height="630" xmlns="http://www.w3.org/2000/svg"><rect width="1200" height="630" fill="#142f88"/><circle cx="1110" cy="50" r="300" fill="#2b52ce"/><rect x="724" y="156" width="410" height="318" rx="52" fill="#f4f8ff"/><rect x="770" y="345" width="316" height="14" rx="7" fill="#ccd8ee"/><rect x="770" y="345" width="130" height="14" rx="7" fill="#078274"/></svg>');
await sharp(bg).composite([
 {input:await sharp('icon-192.png').resize(74).png().toBuffer(),left:70,top:68},
 await text('Комуналка',42,'white',164,83),await text('Скільки ще',86,'white',68,222),
 await text('сплатити?',86,'#91f2db',68,326),await text('Показники  ·  Рахунки  ·  Нагадування',32,'white',70,520),
 await text('Залишилось сплатити',27,'#17316a',770,212),await text('728,00 ₴',64,'#17316a',770,265),
 await text('Приклад розрахунку',24,'#355177',770,390)
]).png().toFile('dist/guides/share-home.png');
