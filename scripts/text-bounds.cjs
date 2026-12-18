// Use real glyph ranges, including clipped text, without counting hidden tabs or
// intentional horizontal scroll in the month chart as a layout failure.
module.exports=async function textBounds(page,screen,problems){
 const found=await page.evaluate(async()=>{
  await document.fonts.ready;
  const issues=new Set();
  const viewport=document.documentElement.clientWidth;
  const root=document.querySelector('dialog[open]')||document.body;
  const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
  const range=document.createRange();
  const describe=e=>e.id?'#'+e.id:e.localName+'.'+String(e.className).split(' ').slice(0,2).join('.');
  while(walker.nextNode()){
   const node=walker.currentNode,parent=node.parentElement;
   if(!node.data.trim()||!parent||parent.closest('script,style,option,textarea,.sr-only,.analytics-chart-scroll,[hidden],.hidden'))continue;
   if(!parent.checkVisibility({visibilityProperty:true,opacityProperty:true}))continue;
   range.selectNodeContents(node);
   const rects=Array.from(range.getClientRects()).filter(r=>r.width>1&&r.height>1);
   if(!rects.length)continue;
   let left=0,right=viewport,top=-Infinity,bottom=Infinity,box=parent;
   for(let p=parent;p&&p!==document.body;p=p.parentElement){
    const style=getComputedStyle(p);
    if(style.display==='contents'||style.display==='inline')continue;
    const r=p.getBoundingClientRect();
    if(p.matches('button,summary,.premium-card,section,article,dialog,.analytics-forecast,.settings-link,.swipe-card,header,.meter-readings,.plan-row,nav,.compare-line,.record-tags span')||['clip','hidden'].includes(style.overflowX)){
     if(r.left>left||r.right<right)box=p;
     left=Math.max(left,r.left);right=Math.min(right,r.right);
    }
    if(p.matches('button,summary,.record-tags span')||(['hidden','clip'].includes(style.overflowY)&&!p.matches('#appScreen,#swipeContainer,body'))){
     top=Math.max(top,r.top);bottom=Math.min(bottom,r.bottom);
    }
   }
   const excess=Math.ceil(Math.max(...rects.map(r=>Math.max(left-r.left,r.right-right,top-r.top,r.bottom-bottom))));
   if(excess>3)issues.add(describe(parent)+' in '+describe(box)+' +'+excess+'px '+node.data.trim().slice(0,33));
  }
  return Array.from(issues);
 });
 if(found.length){
   const report=screen+' '+page.viewportSize().width+' '+found.join(' | ');
   console.log('TEXT_BOUNDS '+report);problems.push(report);
 }
};
