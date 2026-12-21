import {applyCutoutMask,batchFrameCutout,selectWandRegion} from './background.mjs';
import {PET_SIZE,MATTE_COLORS,foregroundTones,frameColorShift,matchFrameColors} from './style-baseline.mjs';
import {opaqueBounds,safeFrameOffset,measurePose,settledReturnTransform,manualAnimationTransform,drawAlignedPose} from './sprite-sheet.mjs';
import {frameDuration} from './core.mjs';
import {openMotionDialog,closeMotionDialog} from './contextual-workspace.mjs';

// Offsets move the pivot itself. Detect cropping across the full alpha footprint,
// using the outside edges of the last row and column, even for soft outlines.
export function frameTransform(bounds,pivot,percent,dx,dy,size=320){
 if(![percent,dx,dy].every(Number.isInteger)||percent<10||percent>300)throw new Error('Invalid frame transform.');
 const scale=percent/100;
 const x=dx+pivot.x*(1-scale),y=dy+pivot.y*(1-scale);
 const epsilon=1e-7;
 const fits=x+bounds.left*scale>=-epsilon&&y+bounds.top*scale>=-epsilon
  &&x+(bounds.right+1)*scale<=size+epsilon&&y+(bounds.bottom+1)*scale<=size+epsilon;
 return {scale,x,y,fits};
}



export async function openFrameTransform({index,image,reference,smooth,lastTarget,isCurrent,apply}){
 const size=320,dialog=document.createElement('dialog');
 dialog.className='pf-dialog-layout frame-transform';
 dialog.setAttribute('aria-labelledby','transform-title');
 dialog.innerHTML=`<header class="dialog-head">
  <h2 id="transform-title">缩放与锚点 · 第 ${index+1} 帧</h2>
  <button class="dialog-close" aria-label="关闭">×</button>
 </header>
 <div class="dialog-scroll">
  <p>点击原图上的固定点，再点击当前帧的同一位置。试试脚掌着地的地方。
   <button class="text-button" id="transform-reuse" hidden>沿用上次目标点</button>
  </p>
  <div class="transform-pair">
   <div><b>① 原图 · 目标点</b><div class="transform-board">
    <canvas id="transform-original" width="320" height="320" aria-label="在原图标记目标点"></canvas><i hidden></i>
   </div></div>
   <div><b>② 当前帧 · 预览</b><div class="transform-board">
    <canvas id="transform-current" width="320" height="320" tabindex="0" aria-label="标记同一点，或拖动和使用方向键微调位置"></canvas><i hidden></i>
   </div></div>
  </div>
  <div class="transform-controls">
   <label>缩放<input id="transform-range" type="range" min="10" max="300" value="100"></label>
   <label><input id="transform-scale" aria-label="缩放百分比" type="number" min="10" max="300" value="100" required>%</label>
   <label>X<input id="transform-x" type="number" min="-320" max="320" value="0" required>px</label>
   <label>Y<input id="transform-y" type="number" min="-320" max="320" value="0" required>px</label>
  </div>
  <div class="transform-feedback"><span role="status">正在载入…</span><label><input type="checkbox" id="transform-onion"> 原图叠影</label></div>
 </div>
 <footer class="dialog-actions">
  <button class="button button-outline" id="transform-reset">重置</button>
  <button class="button button-outline" id="transform-cancel">取消</button>
  <button class="button button-olive" id="transform-apply" disabled>应用到此帧</button>
 </footer>`;
 const find=selector=>dialog.querySelector(selector);
 const original=find('#transform-original'),current=find('#transform-current');
 const range=find('#transform-range'),percent=find('#transform-scale'),dx=find('#transform-x'),dy=find('#transform-y');
 const onion=find('#transform-onion'),status=find('[role=status]'),save=find('#transform-apply');
 const cancel=()=>closeMotionDialog(dialog);
 find('.dialog-close').onclick=find('#transform-cancel').onclick=cancel;
 dialog.onclose=()=>dialog.remove();
 document.body.append(dialog);openMotionDialog(dialog);
 const source=new Image(),ghost=new Image();source.src=image;ghost.src=reference;
 const output=document.createElement('canvas');output.width=output.height=size;
 const ctx=output.getContext('2d'),view=current.getContext('2d');
 let bounds;
 try{
  await Promise.all([source.decode(),ghost.decode()]);
  if(!dialog.open)return;
  if(source.naturalWidth!==size||source.naturalHeight!==size)throw new Error('需要 320 × 320 的动画帧。');
  original.getContext('2d').drawImage(ghost,0,0,size,size);
  ctx.drawImage(source,0,0);
  bounds=opaqueBounds(ctx.getImageData(0,0,size,size).data,size,size,0);
  if(!bounds)throw new Error('此帧没有可调整的图像。');
 }catch(error){status.textContent=error.message;return}
 const base={x:(bounds.left+bounds.right+1)/2,y:bounds.bottom+1};
 let pivot=base,target=null,marking=false,drag=null;
 const point=(canvas,event)=>{
  const rect=canvas.getBoundingClientRect();
  const coord=v=>Math.max(0,Math.min(size-1,Math.round(v*size)));
  return {x:coord((event.clientX-rect.left)/rect.width),y:coord((event.clientY-rect.top)/rect.height)};
 };
 function mark(canvas,p){
  const marker=canvas.nextElementSibling;
  marker.hidden=!p||p.x<0||p.y<0||p.x>size||p.y>size;
  if(marker.hidden)return;
  marker.style.left=p.x/size*100+'%';marker.style.top=p.y/size*100+'%';
 }
 function preview(){
  save.disabled=true;save.textContent='应用到此帧';
  mark(original,target);
  current.classList.toggle('mark-point',marking);
  status.classList.remove('transform-error');
  if(marking){
   mark(current,null);view.clearRect(0,0,size,size);view.drawImage(source,0,0);
   status.textContent='在未调整的当前帧上点击同一点。';return;
  }
  if(![dx,dy,percent].every(field=>field.validity.valid)){
   status.textContent='缩放范围为 10–300%，偏移范围为 ±320 px，请输入整数。';return;
  }
  const x=+dx.value,y=+dy.value;
  const t=frameTransform(bounds,pivot,+percent.value,x,y);
  // Always resample the starting PNG once. Guides stay on the preview only.
  ctx.clearRect(0,0,size,size);ctx.imageSmoothingEnabled=smooth;
  ctx.drawImage(source,t.x,t.y,size*t.scale,size*t.scale);
  view.clearRect(0,0,size,size);
  if(onion.checked){view.globalAlpha=.25;view.drawImage(ghost,0,0,size,size);view.globalAlpha=1}
  view.drawImage(output,0,0);mark(current,{x:pivot.x+x,y:pivot.y+y});
  // Cropping is intentional when confirmed here. Never count the onion skin
  // or guide marks as artwork when checking for a completely blank result.
  if(!t.fits||t.scale<1){
   if(!opaqueBounds(ctx.getImageData(0,0,size,size).data,size,size,0)){
    status.classList.add('transform-error');
    status.textContent='画布内没有可见图像，请移回画布或放大。';return;
   }
  }
  if(!t.fits){
   status.classList.add('transform-error');
   status.textContent='画布外的部分会被裁掉，可用 Ctrl+Z 撤销。';
   save.textContent='裁切并应用';
  }else{
   status.textContent=(target?'以标记点缩放':'以底部中心缩放')+' · 拖动或用方向键微调';
  }
  save.disabled=t.scale===1&&!x&&!y;
 }
 function reset(){
  pivot=base;target=null;marking=false;drag=null;
  dx.value=dy.value=0;range.value=percent.value=100;preview();
 }
 find('#transform-reset').onclick=reset;
 range.oninput=()=>{percent.value=range.value;preview()};
 percent.oninput=()=>{if(percent.validity.valid)range.value=percent.value;preview()};
 dx.oninput=dy.oninput=onion.onchange=preview;
 function startPair(p){target=p;marking=true;preview()}
 original.onpointerdown=e=>{if(e.button===0&&e.isPrimary)startPair(point(original,e))};
 if(lastTarget){
  const reuse=find('#transform-reuse');
  reuse.hidden=false;reuse.onclick=()=>startPair(lastTarget);
 }
 current.onpointerdown=e=>{
  if(e.button!==0||!e.isPrimary)return;
  current.focus({preventScroll:true});
  if(marking){
   pivot=point(current,e);dx.value=target.x-pivot.x;dy.value=target.y-pivot.y;
   marking=false;preview();return;
  }
  drag={id:e.pointerId,x:e.clientX,y:e.clientY,dx:+dx.value,dy:+dy.value,unit:size/current.getBoundingClientRect().width};
  current.setPointerCapture(e.pointerId);
 };
 current.onpointermove=e=>{
  if(!drag||drag.id!==e.pointerId)return;
  dx.value=drag.dx+Math.round((e.clientX-drag.x)*drag.unit);
  dy.value=drag.dy+Math.round((e.clientY-drag.y)*drag.unit);preview();
 };
 current.onlostpointercapture=()=>{drag=null};
 current.onpointercancel=()=>{if(drag){dx.value=drag.dx;dy.value=drag.dy;drag=null;preview()}};
 current.onkeydown=e=>{
  const dir={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
  if(!dir||marking)return;
  e.preventDefault();const step=e.shiftKey?8:1;
  dx.value=+dx.value+dir[0]*step;dy.value=+dy.value+dir[1]*step;preview();
 };
 save.onclick=async()=>{
  preview();if(save.disabled||dialog.inert||!isCurrent())return;
  const png=output.toDataURL('image/png');
  await closeMotionDialog(dialog);
  if(isCurrent()&&png!==image)apply(png,target);
 };
 preview();
}

function frameContext(canvas,options){
 canvas.width=canvas.height=PET_SIZE;
 return canvas.getContext('2d',options);
}
async function decodeFrame(work,src){
 const image=new Image();image.src=src;await image.decode();
 work.clearRect(0,0,PET_SIZE,PET_SIZE);work.drawImage(image,0,0,PET_SIZE,PET_SIZE);
 return work.getImageData(0,0,PET_SIZE,PET_SIZE);
}

// Work from the saved pixels on every preview. Never feed a prior resample
// back into the calculation, or apply a transform to an endpoint or a pin.
export async function openStabilization({reference,action,frames,index,smooth,isCurrent,apply}){
 const dialog=document.createElement('dialog');
 dialog.className='pf-dialog-layout frame-colors batch-cutout stabilize-dialog';
 dialog.setAttribute('aria-labelledby','stabilize-title');
 dialog.innerHTML=`<header class="dialog-head">
   <h2 id="stabilize-title">稳定动画 · Stabilize animation</h2>
   <button class="dialog-close" aria-label="关闭">×</button>
  </header>
  <div class="dialog-scroll">
   <p>整段动画共用同一组缩放和位移，保留跳跃和走动。锁定帧与固定关键帧不变。</p>
   <label class="stabilize-anchor">对齐依据
    <select id="stabilize-anchor" class="input" disabled><option value="auto">自动识别 · 回到原图</option></select>
   </label>
   <div class="transform-pair color-comparison">
    <div><b>调整前</b><div class="transform-board"><canvas id="stabilize-before"></canvas></div></div>
    <div><b>调整后</b><div class="transform-board"><canvas id="stabilize-after"></canvas></div></div>
   </div>
   <div class="color-controls">
    <button class="button button-outline" id="stabilize-play" disabled>播放对比</button>
    <input type="range" min="1" step="1" id="stabilize-scrub" aria-label="预览帧" disabled>
    <output id="stabilize-counter"></output>
   </div>
   <p role="status">正在读取动画帧…</p>
   <small>手动对齐时，请选择与原图姿势相近的静止帧。应用后需重新确认，可用 Ctrl+Z 撤销。</small>
  </div>
  <footer class="dialog-actions">
   <button class="button button-outline" id="stabilize-cancel">取消</button>
   <button class="button button-olive" id="stabilize-apply" disabled>应用到动画</button>
  </footer>`;
 const find=s=>dialog.querySelector(s);
 const before=frameContext(find('#stabilize-before')),after=frameContext(find('#stabilize-after'));
 const pick=find('#stabilize-anchor'),scrub=find('#stabilize-scrub'),play=find('#stabilize-play');
 const status=find('[role=status]'),save=find('#stabilize-apply'),count=action.frames.length;
 let timer=null,current=index,transform=null;
 const items=[];
 function pause(){clearTimeout(timer);timer=null;play.textContent='播放对比'}
 function cancel(){pause();closeMotionDialog(dialog)}
 find('.dialog-close').onclick=find('#stabilize-cancel').onclick=cancel;
 dialog.onclose=()=>{pause();dialog.remove()};
 document.body.append(dialog);openMotionDialog(dialog);
 const read=async src=>{
  const source=document.createElement('canvas'),ctx=frameContext(source,{willReadFrequently:true});
  const {data}=await decodeFrame(ctx,src);
  return {source,...measurePose(data,PET_SIZE,PET_SIZE),
   footprint:opaqueBounds(data,PET_SIZE,PET_SIZE,0)};
 };
 function paint(ctx,i,changed){
  ctx.clearRect(0,0,PET_SIZE,PET_SIZE);
  ctx.imageSmoothingEnabled=smooth;
  if(changed&&transform&&frames.has(i))drawAlignedPose(ctx,items[i].source,transform);
  else ctx.drawImage(items[i].source,0,0);
 }
 function show(i){
  current=i;scrub.value=i+1;
  find('#stabilize-counter').textContent=(i+1)+' / '+count+(frames.has(i)?'':' · 保留');
  paint(before,i,false);paint(after,i,true);
 }
 function replay(i){
  if(i>=count||!dialog.open||dialog.inert){pause();return}
  play.textContent='暂停';show(i);
  timer=setTimeout(()=>replay(i+1),frameDuration(action,i));
 }
 try{
  const {bounds:original}=await read(reference);
  for(const src of action.frames){
   if(!dialog.open||dialog.inert||!isCurrent())return;
   items.push(await read(src));
  }
  if(!dialog.open||dialog.inert||!isCurrent())return;
  const editable=items.map((item,i)=>frames.has(i)?item:null);
  const footprints=editable.filter(Boolean).map(item=>item.footprint);
  if(!original||editable.some(item=>item&&!item.bounds))throw new Error('empty frame');
  for(const i of frames.keys())pick.add(new Option('手动 · 以第 '+(i+1)+' 帧对齐原图',i));
  const middle=editable.slice(Number(action.lockStart!==false),count-1);
  const auto=action.lockEnd!==false&&!action.lastPose&&action.frames.at(-1)===reference
   ?settledReturnTransform(original,middle,{width:PET_SIZE,height:PET_SIZE},{customStart:!!action.firstPose,saved:true})
   :null;
  function update(){
   pause();
   const automatic=pick.value==='auto',chosen=automatic?count-2:Number(pick.value);
   const anchor=items[chosen];
   transform=automatic?auto:manualAnimationTransform(original,anchor.body??anchor.bounds,footprints);
   save.disabled=!transform;
   status.textContent=transform
    ?'以第 '+(chosen+1)+' 帧为基准，统一缩放至 '+(transform.scale*100).toFixed(1)+'%，对齐底部中心。共调整 '+frames.size+' 帧。'+(transform.tiles?'外围特效将压缩以保留在画布内。':'')
    :automatic?'未发现可自动修正的大小变化。你可以手动选择静止帧。':'已对齐或调整后会超出画布。请选择其他静止帧。';
   show(automatic&&!auto?index:chosen);
  }
  pick.onchange=update;
  scrub.max=count;scrub.oninput=()=>{pause();show(Number(scrub.value)-1)};
  play.onclick=()=>timer===null?replay(0):pause();
  play.disabled=scrub.disabled=pick.disabled=false;update();
  save.onclick=async()=>{
   if(!transform||dialog.inert||!dialog.open||!isCurrent())return;
   pause();
   const output=frameContext(document.createElement('canvas')),replacements=new Map();
   for(const i of frames.keys()){
    paint(output,i,true);
    replacements.set(i,output.canvas.toDataURL('image/png'));
   }
   await closeMotionDialog(dialog);
   if(isCurrent())apply(replacements,current);
  };
 }catch{status.textContent='无法读取原图或动画帧，未修改动画。'}
}

// Both batch dialogs use a single selected key, sampled from the original
// image before any changes, with independent tolerance on each frame.
function mountCutoutPicker(dialog,before,onChange){
 const bar=document.createElement('div');
 bar.className='cutout-key';
 bar.setAttribute('role','group');
 bar.setAttribute('aria-label','去除背景色');
 bar.innerHTML='<b>去除背景色</b><div class="key-presets"></div>'+
  '<label class="key-custom"><input type="color" aria-label="自定义背景色" value="#ffffff">自定义</label>'+
  '<span class="key-value"></span><label class="key-gaps" title="选择背景色后，沿接近该颜色的窄缝向内清理。请检查浅色细节。"><input type="checkbox" disabled> 清理夹缝</label>'+
  '<span class="key-hint" role="note">点击左图取色</span>';
 dialog.querySelector('.color-controls').after(bar);
 const dark=document.createElement('label');
 dark.className='key-preview';
 dark.innerHTML='<input type="checkbox"> 深色底预览';
 dark.querySelector('input').onchange=e=>dialog.classList.toggle('dark-cutout',e.target.checked);
 dialog.querySelector('.color-controls').append(dark);
 const gaps=bar.querySelector('.key-gaps input');
 gaps.onchange=()=>onChange();
 const custom=bar.querySelector('input[type=color]'),label=bar.querySelector('.key-value'),hint=bar.querySelector('.key-hint');
 const presets=bar.querySelector('.key-presets'),buttons=new Map();
 let target=null;
 function select(hex){
  const changed=target!==hex;
  target=hex;gaps.disabled=!target;
  if(hex)custom.value=hex;
  for(const [key,b] of buttons)b.setAttribute('aria-pressed',String(key===target));
  label.textContent=hex||'逐帧识别';
  hint.textContent='点击左图取色';
  if(changed)onChange();
 }
 for(const {hex,label} of [...Object.values(MATTE_COLORS),{hex:'#FFFFFF',label:'白色'},{hex:'#000000',label:'黑色'}]){
  const b=document.createElement('button');
  b.type='button';b.title=hex?label+' '+hex:'自动识别每帧背景色';
  b.setAttribute('aria-label',b.title);
  if(hex)b.style.backgroundColor=hex;
  else b.textContent='自动';
  b.onclick=()=>select(hex);buttons.set(hex,b);presets.append(b);
 }
 custom.onchange=()=>select(custom.value.toUpperCase());
 before.classList.add('key-sample');
 before.title='点击背景，取色并预览整批效果';
 const sample=document.createElement('canvas');
 sample.width=sample.height=1;
 const ctx=sample.getContext('2d',{willReadFrequently:true});
 before.onclick=e=>{
  if(before instanceof HTMLImageElement&&(!before.complete||!before.naturalWidth))return;
  const rect=before.getBoundingClientRect();
  const coord=(p,size)=>Math.max(0,Math.min(PET_SIZE-1,Math.floor(p*PET_SIZE/size)));
  const x=coord(e.clientX-rect.left,rect.width),y=coord(e.clientY-rect.top,rect.height);
  ctx.clearRect(0,0,1,1);
  ctx.drawImage(before,x,y,1,1,0,0,1,1);
  const [r,g,b,a]=ctx.getImageData(0,0,1,1).data;
  if(!a){hint.textContent='这里已透明，请点选残留颜色';return}
  select('#'+[r,g,b].map(n=>n.toString(16).padStart(2,'0')).join('').toUpperCase());
 };
 select(null);
 return {get value(){return target},get gaps(){return !!target&&gaps.checked},set disabled(value){
  gaps.disabled=value||!target;
  for(const b of buttons.values())b.disabled=value;
  custom.disabled=value;before.classList.toggle('key-busy',value);
 }};
}

// A direct edit never runs a second color-key pass. It starts with exactly
// the visible frame and stages a private PNG only after explicit approval.
export async function openFrameWand({image,index,locked,isCurrent,apply}){
 const work=frameContext(document.createElement('canvas'));
 const source=(await decodeFrame(work,image)).data;
 if(!isCurrent())return;
 openCutoutDetail({i:index,direct:true,locked},source,null,null,(_,pixels)=>{
  if(!isCurrent())return;
  work.putImageData(new ImageData(pixels,PET_SIZE,PET_SIZE),0,0);
  apply(work.canvas.toDataURL('image/png'));
 });
}

function openCutoutDetail(item,source,value,key,apply){
 const base=item.direct?{pixels:source,removed:0,confidence:false}:batchFrameCutout(source,PET_SIZE,PET_SIZE,value,key.value,key.gaps);
 const dialog=document.createElement('dialog');
 dialog.className='pf-dialog-layout cutout-detail-editor';
 dialog.setAttribute('aria-labelledby','detail-title');
 dialog.innerHTML=`<header class="dialog-head"><h2 id="detail-title">局部修整</h2><button class="dialog-close" aria-label="关闭">×</button></header>
 <div class="dialog-scroll">
  <div class="detail-tools">
   <button type="button" data-wand>魔棒</button><button type="button" data-erase>擦除</button><button type="button" data-keep>恢复</button>
   <label data-brush>笔刷 <input type="range" min="1" max="21" step="2" value="3"><output>3 px</output></label>
   <label data-threshold>容差 <input type="range" min="0" max="100" value="32" aria-label="魔棒容差"><output>32</output></label>
   <button type="button" data-undo>撤销</button><button type="button" data-reset>重置</button>
  </div>
  <div class="detail-tools wand-actions">
   <button type="button" data-clear-selection>清除选区</button><button type="button" data-deselect>取消选择</button>
   <span data-count aria-live="polite"></span>
   <button type="button" data-checker aria-pressed="false">棋盘底</button>
  </div>
  <div class="detail-board"><canvas aria-label="当前帧放大预览"></canvas><i hidden></i></div>
  <p role="status"></p>
 </div>
 <footer class="dialog-actions"><button class="button button-outline" data-cancel>取消</button><button class="button button-olive" data-use>使用此修整</button></footer>`;
 const find=s=>dialog.querySelector(s),canvas=find('canvas'),ctx=frameContext(canvas);
 const size=find('[data-brush] input'),threshold=find('[data-threshold] input');
 const undo=find('[data-undo]'),reset=find('[data-reset]'),use=find('[data-use]');
 const clear=find('[data-clear-selection]'),deselect=find('[data-deselect]'),checker=find('[data-checker]');
 const pointer=find('i'),history=[];
 canvas.tabIndex=0;
 let mask=new Map(item.mask),tool,drag=null,selection=new Set(),seed=null,result;
 const title=item.title??'第 '+(item.i+1)+' 帧';
 find('h2').textContent=(item.direct?'魔棒去背':'局部修整')+' · '+title+(item.locked?' · 锁定帧副本':'');
 if(item.direct)use.textContent='应用到此帧';
 function render(){
  result=applyCutoutMask(source,base,mask);
  const shown=result.empty?new Uint8ClampedArray(source.length):result.pixels.slice();
  // Overlay a preview on a disposable copy. Never sample the highlight,
  // change source alpha, or bake the display background into a frame.
  for(const i of selection){
   const j=4*i;
   const edge=!selection.has(i-1)||!selection.has(i+1)||!selection.has(i-PET_SIZE)||!selection.has(i+PET_SIZE)||i%PET_SIZE===0||i%PET_SIZE===PET_SIZE-1;
   shown[j]=edge?255:Math.round((shown[j]+255)/2);
   shown[j+1]=edge?29:Math.round(shown[j+1]/2);
   shown[j+2]=edge?115:Math.round((shown[j+2]+155)/2);
   shown[j+3]=255;
  }
  ctx.putImageData(new ImageData(shown,PET_SIZE,PET_SIZE),0,0);
  const active=selection.size>0;
  undo.disabled=!history.length&&!active;reset.disabled=!mask.size&&!active;
  use.disabled=!!result.empty||active||!!(item.direct&&!result.confidence);
  clear.disabled=deselect.disabled=!active;
  find('[data-count]').textContent=active?selection.size+' 像素':'点击选取相邻同色区域';
  const hint=active?'调节容差预览。Shift 加选，Alt 减选，Delete 清除，Esc 取消。':tool==='wand'?'点击残留色块，先预览再清除。':'恢复笔可找回原始像素。Ctrl+Z 撤销一笔。';
  // Clearing disables its own button. Keep undo and Escape scoped here
  // rather than losing keyboard focus to the page behind the dialog.
  if(dialog.open&&!dialog.inert&&!dialog.contains(document.activeElement))canvas.focus({preventScroll:true});
  find('[role=status]').textContent=result.empty?result.reason:hint+(item.locked?' 只改本动作，保留锁定，不改共享原图。':' 仅修改此帧。');
 }
 function snapshot(){
  history.push(new Map(mask));
  if(history.length>20)history.shift();
 }
 function forget(){selection.clear();seed=null}
 function mode(value){
  forget();tool=value;pointer.hidden=true;
  for(const id of ['wand','erase','keep'])find('[data-'+id+']').setAttribute('aria-pressed',String(tool===id));
  find('[data-brush]').hidden=tool==='wand';
  find('[data-threshold]').hidden=find('.wand-actions').hidden=tool!=='wand';
  render();
 }
 for(const id of ['wand','erase','keep'])find('[data-'+id+']').onclick=()=>{if(tool!==id)mode(id)};
 size.oninput=()=>{find('[data-brush] output').textContent=size.value+' px'};
 function select(){
  if(!seed||result.empty)return;
  selection=new Set(seed.previous);
  for(const i of selectWandRegion(result.pixels,PET_SIZE,PET_SIZE,seed.x,seed.y,Number(threshold.value))){
   if(seed.subtract)selection.delete(i);else selection.add(i);
  }
  render();
 }
 threshold.oninput=()=>{find('[data-threshold] output').textContent=threshold.value;select()};
 checker.onclick=()=>checker.setAttribute('aria-pressed',String(find('.detail-board').classList.toggle('checker')));
 deselect.onclick=()=>{forget();render()};
 clear.onclick=()=>{
  if(!selection.size)return;
  snapshot();for(const i of selection)mask.set(i,false);forget();render();canvas.focus({preventScroll:true});
 };
 undo.onclick=()=>{if(!selection.size&&history.length)mask=history.pop();forget();render()};
 reset.onclick=()=>{if(mask.size)snapshot();mask.clear();forget();render()};
 dialog.onkeydown=e=>{
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'&&!e.shiftKey){
   e.preventDefault();if(!drag)undo.click();
  }else if(selection.size&&e.key==='Escape'){
   e.preventDefault();deselect.click();
  }else if(selection.size&&e.key==='Delete'){
   e.preventDefault();clear.click();
  }
 };
 function point(e){
  const rect=canvas.getBoundingClientRect();
  const x=Math.floor((e.clientX-rect.left)*PET_SIZE/rect.width),y=Math.floor((e.clientY-rect.top)*PET_SIZE/rect.height);
  pointer.hidden=tool==='wand'||x<0||y<0||x>=PET_SIZE||y>=PET_SIZE;
  pointer.style.left=(x+.5)*100/PET_SIZE+'%';pointer.style.top=(y+.5)*100/PET_SIZE+'%';
  pointer.style.width=Number(size.value)*100/PET_SIZE+'%';
  return {x,y};
 }
 function stroke(e){
  const next=point(e);
  if(!drag||e.pointerId!==drag.id)return;
  const dx=next.x-drag.x,dy=next.y-drag.y,steps=Math.max(1,Math.abs(dx),Math.abs(dy));
  const radius=(Number(size.value)-1)/2;
  for(let n=1;n<=steps;n++){
   const x=Math.round(drag.x+dx*n/steps),y=Math.round(drag.y+dy*n/steps);
   for(let v=-radius;v<=radius;v++)for(let u=-radius;u<=radius;u++){
    if(u*u+v*v>radius*radius||x+u<0||x+u>=PET_SIZE||y+v<0||y+v>=PET_SIZE)continue;
    const i=(y+v)*PET_SIZE+x+u;
    if(source[4*i+3])mask.set(i,tool==='keep');
   }
  }
  Object.assign(drag,next);render();
 }
 canvas.onpointerdown=e=>{
  if(e.button!==0||drag)return;
  if(tool==='wand'){
   canvas.focus({preventScroll:true});
   seed={...point(e),subtract:e.altKey,previous:e.shiftKey||e.altKey?selection:null};
   select();return;
  }
  snapshot();drag={id:e.pointerId,...point(e)};canvas.setPointerCapture(e.pointerId);stroke(e);
 };
 canvas.onpointermove=stroke;
 canvas.onpointerleave=()=>{pointer.hidden=true};
 canvas.onpointerup=e=>{if(drag?.id===e.pointerId){stroke(e);drag=null}};
 canvas.onlostpointercapture=canvas.onpointercancel=e=>{if(drag?.id===e.pointerId)drag=null};
 const close=()=>closeMotionDialog(dialog);
 find('.dialog-close').onclick=find('[data-cancel]').onclick=close;
 dialog.onclose=()=>dialog.remove();
 use.onclick=async()=>{if(use.disabled||dialog.inert)return;const pixels=result.pixels;await close();apply(mask,pixels)};
 document.body.append(dialog);mode(item.direct?'wand':'erase');openMotionDialog(dialog);
}

function mountDetailButton(dialog,open){
 const button=document.createElement('button');
 button.className='text-button cutout-touchup';
 button.textContent='局部修整';
 button.setAttribute('aria-haspopup','dialog');button.disabled=true;
 button.onclick=open;
 dialog.querySelector('.transform-feedback').append(button);
 return button;
}

function mountTolerance(dialog,id,refresh){
 const control=document.createElement('div');
 control.className='cutout-tolerance';
 control.innerHTML='<label for="'+id+'">容差</label>'+
  '<input type="range" id="'+id+'" min="0" max="80" step="1" value="28">'+
  '<output for="'+id+'"></output>'+
  '<button type="button" title="恢复逐帧自动容差" aria-pressed="true">自动</button>';
 dialog.querySelector('.color-controls').append(control);
 const slider=control.querySelector('input'),output=control.querySelector('output'),auto=control.querySelector('button');
 let automatic=true;
 function display(detected){
  if(automatic)slider.value=detected??28;
  const label=automatic?(detected??'—'):slider.value;
  output.textContent=label;
  slider.setAttribute('aria-valuetext',automatic?(detected==null?'自动':'自动 '+detected):slider.value==='0'?'0 · 精确':slider.value);
  auto.setAttribute('aria-pressed',String(automatic));
 }
 slider.oninput=()=>{automatic=false;display();refresh(true)};
 auto.onclick=()=>{if(!automatic){automatic=true;display();refresh(false)}};
 display();
 return {get value(){return automatic?'auto':Number(slider.value)},display};
}

// Show the frame being edited immediately. Give the slider time to settle
// before doing the rest of the batch, and discard superseded scans.
function previewOrder(items,first){
 return [first,...items.filter(item=>item!==first)];
}
const pauseForSlider=()=>new Promise(resolve=>setTimeout(resolve,140));

export async function openBatchCutout({frames,index,isCurrent,apply}){
 const dialog=document.createElement('dialog');
 dialog.className='pf-dialog-layout frame-colors batch-cutout';
 dialog.setAttribute('aria-labelledby','cutout-title');
 dialog.innerHTML=`<header class="dialog-head"><h2 id="cutout-title">批量去背 · Remove backgrounds</h2>
  <button class="dialog-close" aria-label="关闭">×</button></header>
  <div class="dialog-scroll">
   <p>自动识别纯色背景。已有透明区域时，请选择颜色清理外沿残色。锁定帧与固定关键帧不变。</p>
   <div class="transform-pair color-comparison">
    <div><b>去背前</b><div class="transform-board"><canvas id="cutout-before"></canvas></div></div>
    <div><b>去背后</b><div class="transform-board"><canvas id="cutout-after"></canvas></div></div>
   </div>
   <div class="color-controls">
    <select id="cutout-frame" aria-label="预览去背帧"></select>
   </div>
   <div class="transform-feedback"><label><input type="checkbox" id="cutout-include" disabled> 包含此帧</label>
    <span id="cutout-detail"></span></div>
   <p role="status">正在读取动画帧…</p>
  </div>
  <footer class="dialog-actions"><button class="button button-outline" id="cutout-cancel">取消</button>
   <button class="button button-olive" id="cutout-apply" disabled>批量去背</button></footer>`;
 const find=s=>dialog.querySelector(s);
 const cancel=()=>closeMotionDialog(dialog);
 find('.dialog-close').onclick=find('#cutout-cancel').onclick=cancel;
 dialog.onclose=()=>dialog.remove();
 const pick=find('#cutout-frame'),include=find('#cutout-include');
 const tolerance=mountTolerance(dialog,'cutout-tolerance',processFrames);
 const status=find('[role=status]'),save=find('#cutout-apply');
 const before=frameContext(find('#cutout-before')),after=frameContext(find('#cutout-after'));
 const key=mountCutoutPicker(dialog,before.canvas,processFrames);
 const work=frameContext(document.createElement('canvas'),{willReadFrequently:true});
 const items=[];
 const selected=()=>items[pick.selectedIndex];
 const detail=mountDetailButton(dialog,()=>{
  const item=selected();
  openCutoutDetail(item,item.pixels.data,tolerance.value,key,mask=>{
   if(!dialog.open||!isCurrent())return;
   item.mask=mask;processFrames();
  });
 });
 let generation=0;
 const affected=()=>items.filter(item=>item.result.confidence&&item.include);
 function preview(ready=true){
  const item=selected(),result=item.result;
  tolerance.display(result.tolerance);
  before.putImageData(item.pixels,0,0);
  after.putImageData(new ImageData(result.pixels,PET_SIZE,PET_SIZE),0,0);
  include.disabled=!ready||!result.confidence;include.checked=result.confidence&&item.include;
  detail.disabled=!ready;
  find('#cutout-detail').textContent=result.reason;
  if(!ready)return;
  const count=affected().length;
  const waiting=items.filter(item=>item.include&&item.result.needsColor).length;
  status.textContent='已选 '+count+' / '+items.length+' 帧 · '+(waiting?waiting+' 帧已有透明区域，请选背景色清理外沿。':'请检查浅色细节，Ctrl+Z 可撤销整批修改。');
  save.disabled=!count;
  save.textContent='应用到 '+count+' 帧';
 }
 async function processFrames(dragging=false){
  const run=++generation,value=tolerance.value;
  const stale=()=>run!==generation||!dialog.open||dialog.inert||!isCurrent();
  detail.disabled=key.disabled=pick.disabled=include.disabled=save.disabled=true;
  status.textContent='正在更新预览…';
  try{
   for(const [n,item] of previewOrder(items,selected()).entries()){
    if(stale())return;
    if(!item.pixels)item.pixels=await decodeFrame(work,frames.get(item.i));
    if(stale())return;
    const source=item.pixels.data;
    item.result=applyCutoutMask(source,batchFrameCutout(source,PET_SIZE,PET_SIZE,value,key.value,key.gaps),item.mask);
    item.option.textContent='第 '+(item.i+1)+' 帧 · '+(item.result.needsColor?'请选择颜色':!item.result.confidence?'跳过':item.include?'已选':'排除');
    if(n===0){
     preview(false);
     if(dragging&&items.length>1)await pauseForSlider();
    }
    if(n%4===3){
     status.textContent='正在识别背景 · '+(n+1)+' / '+items.length;
     await new Promise(requestAnimationFrame);
    }
   }
   if(stale())return;
   key.disabled=pick.disabled=false;preview();
  }catch{if(!stale())status.textContent='无法读取动画帧。未修改任何帧。'}
 }
 for(const [i] of frames){
  const option=new Option('第 '+(i+1)+' 帧',String(i));
  items.push({i,include:true,option});pick.add(option);
 }
 if(frames.has(index))pick.value=String(index);
 pick.onchange=()=>preview();
 include.onchange=()=>{
  selected().include=include.checked;
  pick.selectedOptions[0].textContent='第 '+(selected().i+1)+' 帧 · '+(include.checked?'已选':'排除');
  preview();
 };
 save.onclick=async()=>{
  if(save.disabled||dialog.inert||!isCurrent())return;
  const replacements=new Map();
  for(const item of affected()){
   work.putImageData(new ImageData(item.result.pixels,PET_SIZE,PET_SIZE),0,0);
   replacements.set(item.i,work.canvas.toDataURL('image/png'));
  }
  const focus=selected().i;
  await closeMotionDialog(dialog);
  if(isCurrent()&&replacements.size)apply(replacements,focus);
 };
 document.body.append(dialog);openMotionDialog(dialog);await processFrames();
}

// A local preview only. Keep the source pixels until the user approves one
// frame or the whole batch, so slider changes never accumulate rounding errors.
export async function openFrameColors({reference,frames,index,isCurrent,apply}){
 const dialog=document.createElement('dialog');
 dialog.className='pf-dialog-layout frame-colors';
 dialog.setAttribute('aria-labelledby','colors-title');
 dialog.innerHTML=`<header class="dialog-head"><h2 id="colors-title">匹配原色 · Color Match</h2>
  <button class="dialog-close" aria-label="关闭">×</button></header>
  <div class="dialog-scroll">
   <p>以确认的原图为准，逐帧调整整体色偏与明暗。锁定帧和固定关键帧保持不变。</p>
   <div class="color-comparison">
    <div><b>原图</b><div class="transform-board"><canvas id="color-ref"></canvas></div></div>
    <div><b>调整前</b><div class="transform-board"><canvas id="color-before"></canvas></div></div>
    <div><b>调整后</b><div class="transform-board"><canvas id="color-after"></canvas></div></div>
   </div>
   <div class="color-controls">
    <select id="color-frame" aria-label="预览帧"></select>
    <label>强度 <input type="range" id="color-strength" min="0" max="100" value="80"><output for="color-strength">80%</output></label>
   </div>
   <div class="transform-feedback">
    <label><input type="checkbox" id="color-all"> 调整全部可编辑帧</label>
    <span role="status">正在对比原图…</span>
   </div>
  </div>
  <footer class="dialog-actions"><button class="button button-outline" id="color-cancel">取消</button>
   <button class="button button-olive" id="color-apply" disabled>应用到此帧</button></footer>`;
 const find=s=>dialog.querySelector(s);
 const cancel=()=>closeMotionDialog(dialog);
 find('.dialog-close').onclick=find('#color-cancel').onclick=cancel;
 dialog.onclose=()=>dialog.remove();
 const pick=find('#color-frame'),slider=find('#color-strength'),all=find('#color-all');
 const status=find('[role=status]'),save=find('#color-apply');
 const ref=frameContext(find('#color-ref')),before=frameContext(find('#color-before')),after=frameContext(find('#color-after'));
 const buffer=document.createElement('canvas'),work=frameContext(buffer,{willReadFrequently:true});
 const entries=[];
 pick.disabled=slider.disabled=all.disabled=true;
 document.body.append(dialog);openMotionDialog(dialog);
 try{
  const source=await decodeFrame(work,reference);
  ref.putImageData(source,0,0);
  const tones=foregroundTones(source.data);
  for(const [i,src] of frames){
   if(!dialog.open||dialog.inert)return;
   const pixels=await decodeFrame(work,src);
   const shift=frameColorShift(tones,foregroundTones(pixels.data));
   entries.push({i,pixels,shift});
   pick.add(new Option('第 '+(i+1)+' 帧',String(i)));
  }
 }catch{status.textContent='无法读取动画帧，请检查图片。';return}
 if(!dialog.open||!entries.length)return;
 pick.disabled=slider.disabled=false;
 all.disabled=entries.length<2;
 if(frames.has(index))pick.value=String(index);
 const selected=()=>entries.find(item=>item.i===+pick.value);
 const corrected=item=>new ImageData(matchFrameColors(item.pixels.data,item.shift,+slider.value),PET_SIZE,PET_SIZE);
 const affected=()=> (all.checked?entries:[selected()]).filter(item=>item.shift.some(d=>Math.abs(d)*+slider.value/100>=.5));
 function preview(){
  const item=selected();
  before.putImageData(item.pixels,0,0);after.putImageData(corrected(item),0,0);
  find('output').textContent=slider.value+'%';
  const count=affected().length;
  save.disabled=!count;
  save.textContent=all.checked?'应用到 '+count+' 帧':'应用到此帧';
  status.textContent=!+slider.value?'提高强度以预览调整。':!count?'未检测到明显的一致色偏。':
   all.checked?'跳过无需调整的帧。':'仅调整当前预览帧，可用 Ctrl+Z 撤销。';
 }
 pick.onchange=slider.oninput=all.onchange=preview;preview();
 save.onclick=async()=>{
  if(save.disabled||dialog.inert||!isCurrent())return;
  const replacements=new Map();
  for(const item of affected()){
   const result=corrected(item);
   if(!result.data.some((v,j)=>v!==item.pixels.data[j]))continue;
   work.putImageData(result,0,0);replacements.set(item.i,buffer.toDataURL('image/png'));
  }
  if(!replacements.size){status.textContent='当前强度下颜色没有变化。';return}
  const focus=+pick.value;
  await closeMotionDialog(dialog);
  if(isCurrent())apply(replacements,focus);
 };
}

// Process one frame at a time. Only compressed previews survive a pass, so
// a long project does not keep two decoded canvases per frame in memory.
export function openProjectBatch({mode,reference,groups,isCurrent,apply}){
 const color=mode==='colors',dialog=document.createElement('dialog');
 dialog.className='pf-dialog-layout frame-colors project-batch';
 dialog.setAttribute('aria-labelledby','project-batch-title');
 dialog.innerHTML=`<header class="dialog-head">
  <h2 id="project-batch-title">${color?'匹配原色':'批量去背'} · 已确认动画</h2>
  <button class="dialog-close" aria-label="关闭">×</button></header>
 <div class="dialog-scroll">
  <div class="batch-scope"><b>选择动画</b><button class="text-button" id="batch-toggle">全不选</button></div>
  <div class="batch-choices"></div>
  <div class="color-comparison ${color?'':'two-frames'}">
   ${color?'<div><b>原图</b><div class="transform-board"><img id="batch-reference" alt="已确认原图"></div></div>':''}
   <div><b>处理前</b><div class="transform-board"><img id="batch-before" alt="处理前"></div></div>
   <div><b>处理后</b><div class="transform-board"><img id="batch-after" alt="处理后"></div></div>
  </div>
  <div class="color-controls">
   <select id="batch-frame" aria-label="预览动画与帧"></select>
   ${color?'<label>强度 <input type="range" id="batch-strength" min="0" max="100" value="80"><output for="batch-strength">80%</output></label>':
    ''}
  </div>
  <div class="transform-feedback">
   <label><input type="checkbox" id="batch-include" disabled> 包含此帧</label>
   <span id="batch-detail"></span>
  </div>
  <p class="fine-print">跳过草稿、锁定帧和固定关键帧。确认后可直接导出，在试玩页按 Ctrl+Z 撤销整批修改。</p>
 </div>
 <footer class="dialog-actions">
  <span role="status">正在准备预览…</span>
  <button class="button button-outline" id="batch-cancel">取消</button>
  <button class="button button-olive" id="batch-apply" disabled>确认并应用</button>
 </footer>`;
 const find=s=>dialog.querySelector(s),pick=find('#batch-frame'),save=find('#batch-apply');
 const include=find('#batch-include'),toggle=find('#batch-toggle'),status=find('[role=status]');
 const strength=find('#batch-strength');
 const tolerance=color?null:mountTolerance(dialog,'batch-tolerance',dragging=>refresh(0,dragging));
 const key=color?null:mountCutoutPicker(dialog,find('#batch-before'),()=>refresh());
 if(color)find('#batch-reference').src=reference;
 const items=[],checks=[];
 for(const group of groups){
  const label=document.createElement('label'),check=document.createElement('input');
  check.type='checkbox';check.value=group.id;check.checked=true;checks.push(check);
  label.append(check,document.createTextNode(group.name));find('.batch-choices').append(label);
  for(const [i,src] of group.frames){
   const title=group.name+' · 第 '+(i+1)+' 帧';
   const option=new Option(title,group.id+':'+i);
   pick.add(option);items.push({group,check,i,src,option,title,include:true});
  }
 }
 const work=frameContext(document.createElement('canvas'),{willReadFrequently:true});
 const current=()=>items[pick.selectedIndex];
 let generation=0,timer,ready=false,tones,previewSource;
 const detail=color?null:mountDetailButton(dialog,async()=>{
  const item=current(),run=generation;
  try{
   const source=await decodeFrame(frameContext(document.createElement('canvas')),item.src);
   if(run!==generation||!ready||!dialog.open||item!==current()||!isCurrent())return;
   openCutoutDetail(item,source.data,tolerance.value,key,mask=>{
    if(!dialog.open||!isCurrent())return;
    item.mask=mask;refresh();
   });
  }catch{status.textContent='无法读取当前帧，未修改任何动画。'}
 });
 const cancel=()=>{generation++;clearTimeout(timer);closeMotionDialog(dialog)};
 find('#batch-cancel').onclick=find('.dialog-close').onclick=cancel;
 dialog.onclose=()=>{generation++;clearTimeout(timer);dialog.remove()};
 function updates(){
  const result=new Map();
  for(const {group,check,i,include,png} of items){
   if(!check.checked||!include||!png)continue;
   if(!result.has(group.id))result.set(group.id,new Map());
   result.get(group.id).set(i,png);
  }
  return result;
 }
 function show(){
  const item=current();
  if(find('#batch-before').src!==item.src)find('#batch-before').src=item.src;
  tolerance?.display(item.detected);
  find('#batch-after').src=item.png??item.src;
  if(detail)detail.disabled=!ready||!item.check.checked;
  include.checked=!!item.png&&item.include&&item.check.checked;
  include.disabled=!ready||!item.png||!item.check.checked;
  find('#batch-detail').textContent=!item.check.checked?'已排除此动画':item.reason;
  toggle.textContent=checks.every(c=>c.checked)?'全不选':'全选';
  if(!ready)return;
  const result=updates(),count=[...result.values()].reduce((n,map)=>n+map.size,0);
  save.disabled=!count;
  const waiting=items.filter(item=>item.check.checked&&item.include&&item.needsColor).length;
  if(waiting){status.textContent=(count?'将更新 '+count+' 帧 · ':'')+waiting+' 帧已有透明区域，请选背景色清理外沿。';return}
  status.textContent=count?'将更新 '+result.size+' 个动画 · '+count+' 帧':
   checks.some(c=>c.checked)?'没有需要处理的已选帧':'请至少选择一个动画';
 }
 async function scan(run,dragging){
  const cache=new Map(),value=color?Number(strength.value):tolerance.value;
  const order=color?items:previewOrder(items,current());
  const stale=()=>run!==generation||!dialog.open||dialog.inert||!isCurrent();
  try{
   if(color&&!tones)tones=foregroundTones((await decodeFrame(work,reference)).data);
   for(const [n,item] of order.entries()){
    if(stale())return;
    // Brush strokes belong to a timeline slot, never a shared source image.
    const cacheKey=item.mask?.size?item:item.src;
    if(!cache.has(cacheKey)){
     const pixels=previewSource?.src===item.src?previewSource.pixels:await decodeFrame(work,item.src);
     if(stale())return;
     if(!color&&n===0)previewSource={src:item.src,pixels};
     let changed,reason,needsColor,detected;
     if(color){
      const shift=frameColorShift(tones,foregroundTones(pixels.data));
      const corrected=matchFrameColors(pixels.data,shift,value);
      if(corrected.some((v,j)=>v!==pixels.data[j]))changed=corrected;
      reason=changed?'已按原图调整色偏':'颜色未变化，已跳过';
     }else{
      const result=applyCutoutMask(pixels.data,batchFrameCutout(pixels.data,PET_SIZE,PET_SIZE,value,key.value,key.gaps),item.mask);
      if(result.confidence)changed=result.pixels;
      reason=result.reason;needsColor=result.needsColor;detected=result.tolerance;
     }
     if(changed)work.putImageData(new ImageData(changed,PET_SIZE,PET_SIZE),0,0);
     cache.set(cacheKey,{png:changed?work.canvas.toDataURL('image/png'):null,reason,needsColor,detected});
    }
    Object.assign(item,cache.get(cacheKey));
    item.option.textContent=item.title+(item.needsColor?' · 请选择颜色':item.png?'':' · 跳过');
    if(item===current())show();
    if(dragging&&n===0&&items.length>1)await pauseForSlider();
    if(n%5===4){
     status.textContent='正在预览 '+(n+1)+' / '+items.length+' 帧';
     await new Promise(requestAnimationFrame);
    }
   }
   if(stale())return;
   ready=true;show();
  }catch{
   if(!stale())status.textContent='无法生成预览，未修改任何动画。';
  }
 }
 function refresh(delay=0,dragging=false){
  const run=++generation;
  clearTimeout(timer);ready=false;save.disabled=true;
  if(color)find('output').textContent=strength.value+'%';
  status.textContent='正在准备预览…';
  include.disabled=true;
  if(detail)detail.disabled=true;
  if(!dragging){
   for(const item of items){item.png=null;item.detected=undefined;item.reason='正在处理…';item.option.textContent=item.title}
   show();
  }
  timer=setTimeout(()=>scan(run,dragging),delay);
 }
 pick.onchange=show;
 include.onchange=()=>{current().include=include.checked;show()};
 for(const check of checks)check.onchange=()=>{
  if(check.checked||current().check===check){
   const next=items.find(item=>check.checked?item.check===check:item.check.checked);
   if(next)pick.value=next.option.value;
  }
  show();
 };
 toggle.onclick=()=>{
  const select=!checks.every(c=>c.checked);
  for(const check of checks)check.checked=select;
  show();
 };
 if(color)strength.oninput=()=>refresh(130);
 save.onclick=async()=>{
  if(!ready||save.disabled||dialog.inert||!isCurrent())return;
  const result=updates();if(!result.size)return;
  save.disabled=true;
  await closeMotionDialog(dialog);
  if(isCurrent())apply(result);
 };
 document.body.append(dialog);openMotionDialog(dialog);refresh();
}

export function mountCanvasAlignment({host,image,reference,onion=false,locked,isCurrent,apply,onError,onUndo}){
 const size=320,pad=64,extent=size+pad*2;
 let disposed=false,ready=false,drag=null,shift={x:0,y:0},bounds=null;
 const surface=document.createElement('canvas');surface.width=surface.height=extent;surface.className='alignment-canvas';surface.tabIndex=0;surface.setAttribute('aria-label','拖动当前帧对齐；方向键移动一像素，Shift 加方向键移动八像素，Esc 取消本次移动；Ctrl+Z 撤销位置修改');
 const status=document.createElement('p');status.className='alignment-hint';status.setAttribute('role','status');status.textContent='正在准备画布……';
 host.replaceChildren(surface,status);const ctx=surface.getContext('2d');
 const source=new Image(),ghost=new Image();source.src=image;ghost.src=reference;
 const work=document.createElement('canvas');work.width=work.height=extent;const wx=work.getContext('2d');
 function paint(){
  if(!ready||disposed)return;wx.clearRect(0,0,extent,extent);wx.imageSmoothingEnabled=false;wx.drawImage(source,pad+shift.x,pad+shift.y);
  ctx.clearRect(0,0,extent,extent);ctx.imageSmoothingEnabled=false;
  if(onion){ctx.save();ctx.globalAlpha=.16;ctx.drawImage(ghost,pad,pad);ctx.restore()}ctx.drawImage(work,0,0);
  ctx.strokeStyle='rgba(101,115,68,.45)';ctx.lineWidth=2;ctx.setLineDash([2,8]);ctx.strokeRect(pad-1,pad-1,size+2,size+2);ctx.setLineDash([]);
  surface.dataset.offsetX=shift.x;surface.dataset.offsetY=shift.y;
 }
 function move(x,y){shift=safeFrameOffset(bounds,x,y);paint();status.textContent=shift.limited?'已到边缘，可在「缩放与锚点」中裁切。':'拖动对齐；方向键微调，Esc 取消本次移动。';}
 function commit(){
  if(!ready||disposed||locked||!isCurrent()||(!shift.x&&!shift.y))return;
  const out=document.createElement('canvas');out.width=out.height=size;const ox=out.getContext('2d');ox.imageSmoothingEnabled=false;ox.drawImage(work,pad,pad,size,size,0,0,size,size);
  apply(out.toDataURL('image/png'));
 }
 const cancel=()=>{surface.classList.remove('dragging');if(drag&&surface.hasPointerCapture(drag.id))surface.releasePointerCapture(drag.id);drag=null;shift={x:0,y:0};paint();status.textContent=locked?'已锁定。魔棒去背可直接使用，移动需解锁。':'拖动调整位置；方向键微调；Ctrl+Z 撤销位置修改。';};
 surface.onpointerdown=e=>{if(!ready||locked||!isCurrent()||e.button!==0)return;e.preventDefault();surface.focus({preventScroll:true});const r=surface.getBoundingClientRect();drag={id:e.pointerId,x:e.clientX,y:e.clientY,start:{...shift},scale:extent/r.width};surface.setPointerCapture(e.pointerId);surface.classList.add('dragging')};
 surface.onpointermove=e=>{if(!drag||drag.id!==e.pointerId)return;move(drag.start.x+(e.clientX-drag.x)*drag.scale,drag.start.y+(e.clientY-drag.y)*drag.scale)};
 surface.onpointerup=e=>{if(!drag||drag.id!==e.pointerId)return;surface.releasePointerCapture(e.pointerId);drag=null;surface.classList.remove('dragging');commit()};
 surface.onpointercancel=()=>{surface.classList.remove('dragging');cancel()};
 surface.onkeydown=e=>{if(isFrameUndoShortcut(e)){if(!ready||!isCurrent())return;if(drag||shift.x||shift.y){e.preventDefault();e.stopPropagation();cancel();return}if(onUndo?.()){e.preventDefault();e.stopPropagation()}return}if(e.key==='Escape'){e.preventDefault();cancel();return}const direction={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];if(!direction||!ready||locked||!isCurrent())return;e.preventDefault();const step=e.shiftKey?8:1;move(shift.x+direction[0]*step,shift.y+direction[1]*step)};
 surface.onkeyup=e=>{if(e.key.startsWith('Arrow')){e.preventDefault();commit()}};
 surface.onblur=()=>{if(!drag)commit()};
 Promise.all([source.decode(),ghost.decode()]).then(()=>{
  if(disposed||!isCurrent())return;if(source.naturalWidth!==size||source.naturalHeight!==size)throw new Error('此实验需要 320 × 320 的动画帧。');
  wx.drawImage(source,0,0);bounds=opaqueBounds(wx.getImageData(0,0,size,size).data,size,size,0);
  if(!bounds)throw new Error('此帧没有可移动的图像。');ready=true;surface.dataset.ready='true';surface.setAttribute('aria-disabled',String(locked));cancel();
 }).catch(error=>{if(!disposed){status.textContent=error.message;onError?.(error)}});
 return ()=>{disposed=true;surface.onblur=null;surface.onpointerdown=surface.onpointermove=surface.onpointerup=surface.onpointercancel=surface.onkeydown=surface.onkeyup=null};
}

export function isFrameUndoShortcut(event){
 if(event.defaultPrevented||event.isComposing||event.altKey||event.shiftKey||!(event.ctrlKey||event.metaKey)||event.key?.toLowerCase()!=='z')return false;
 const target=event.target;
 return !target?.isContentEditable&&!target?.closest?.('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"]');
}

// Preview a reorder without mutating frames or moving the hit-test geometry.
export function frameDropIndex(slots, from, x, isLocked, mode='insert') {
 const hit=slots.findIndex(({left,width})=>x>=left&&x<left+width);
 if(!Number.isFinite(x)||!slots[from]||isLocked(from)||(hit!==-1&&isLocked(hit)))return null;
 // Fixed keyframes swap as soon as the pointer enters the target slot.
 if(mode==='swap'){
  if(hit!==-1)return hit;
  const nearest=slots.reduce((best,slot,i)=>Math.abs(x-slot.left-slot.width/2)<Math.abs(x-slots[best].left-slots[best].width/2)?i:best,0);
  return isLocked(nearest)?null:nearest;
 }
 const to=slots.reduce((count,{left,width},i)=>count+Number(i!==from&&x>=left+width/2),0);
 return isLocked(to)?null:to;
}

// Each destination maps back to the tile that will occupy it on drop.
function frameOrder(length,from,to,mode){
 const order=Array.from({length},(_,i)=>i);
 if(mode==='swap')[order[from],order[to]]=[order[to],order[from]];
 else order.splice(to,0,order.splice(from,1)[0]);
 return order;
}

export function frameSlideOffsets(slots,from,to,mode='insert'){
 const offsets=slots.map(()=>0);
 frameOrder(slots.length,from,to,mode).forEach((source,destination)=>{
  if(source!==from)offsets[source]=slots[destination].left-slots[source].left;
 });
 return offsets;
}

export function bindFrameReorder({rail,canDrag,isLocked,commit,animate,mode='insert'}) {
 if(!rail)return;
 const swap=mode==='swap',selector=swap?'.slot-tile':'[data-frame]';
 const tiles=[...rail.querySelectorAll(selector)];
 const cells=tiles.map(tile=>tile.closest('.frame-cell')??tile);
 if(cells.length<2)return;
 // Slot numbers and controls stay fixed while their thumbnails exchange places.
 const moving=swap?tiles:cells;
 const marker=rail.ownerDocument.createElement('div');
 marker.className='frame-drop-slot';
 marker.setAttribute('aria-hidden','true');
 marker.hidden=true;
 rail.append(marker);

 let from=null,to=null,pointerX=null;
 const slots=()=>cells.map(cell=>({left:cell.offsetLeft,width:cell.offsetWidth}));
 const clearPreview=()=>{
  to=pointerX=null;
  marker.hidden=true;
  moving.forEach(node=>{
   node.classList.remove('frame-reorder-target');
   node.style.removeProperty('--frame-slide');
  });
 };
 const reset=()=>{
  clearPreview();
  if(from!==null)moving[from].classList.remove('frame-reorder-source');
  from=null;
  rail.classList.remove('frame-reordering');
 };
 function preview(x) {
  pointerX=x;
  const rect=rail.getBoundingClientRect();
  const geometry=slots();
  const target=frameDropIndex(geometry,from,x-rect.left,isLocked,mode);
  if(target===to)return target;
  to=target;
  marker.hidden=target===null;
  if(target!==null){
   const slot=geometry[target];
   marker.style.left=slot.left+'px';
   marker.style.width=slot.width+'px';
   marker.style.top=cells[target].offsetTop+(tiles[target].offsetParent===cells[target]?tiles[target].offsetTop:0)+'px';
   marker.style.height=tiles[target].offsetHeight+'px';
  }
  frameSlideOffsets(geometry,from,target??from,mode).forEach((dx,i)=>{
   if(swap)moving[i].classList.toggle('frame-reorder-target',!!dx);
   if(dx)moving[i].style.setProperty('--frame-slide',dx+'px');
   else moving[i].style.removeProperty('--frame-slide');
  });
  return target;
 }

 tiles.forEach((tile,index)=>{
  tile.addEventListener('dragstart',event=>{
   if(!canDrag(index)||isLocked(index)||!event.dataTransfer){event.preventDefault();return}
   from=index;
   event.dataTransfer.effectAllowed='move';
   event.dataTransfer.setData('text/plain',String(index));
   // Wait for the browser to capture the native drag ghost before hiding its source.
   requestAnimationFrame(()=>{
    if(from!==index)return;
    rail.classList.add('frame-reordering');
    moving[index].classList.add('frame-reorder-source');
   });
  });
  tile.addEventListener('dragend',reset);
 });
 function track(event){
  if(from===null)return;
  event.preventDefault();
  const target=canDrag(from)?preview(event.clientX):null;
  if(event.dataTransfer)event.dataTransfer.dropEffect=target===null?'none':'move';
 }
 rail.addEventListener('dragenter',track);
 rail.addEventListener('dragover',track);
 const scroller=rail.closest('.timeline-scroll');
 scroller?.addEventListener('scroll',()=>{
  if(from!==null&&pointerX!==null&&canDrag(from))preview(pointerX);
 },{passive:true});
 rail.addEventListener('dragleave',event=>{
  if(from===null)return;
  const rect=rail.getBoundingClientRect(),viewport=scroller?.getBoundingClientRect()??rect;
  if(event.clientX>=Math.max(rect.left,viewport.left)&&event.clientX<Math.min(rect.right,viewport.right)&&event.clientY>=rect.top&&event.clientY<rect.bottom)return;
  clearPreview();
 });
 rail.addEventListener('drop',event=>{
  if(from===null)return;
  event.preventDefault();
  const source=from,target=canDrag(from)?preview(event.clientX):null;
  if(target===null||target===source){reset();return}
  // Rendering replaces the timeline. Finish any in-flight slides from their
  // visible positions, even when the mouse was released before the first paint.
  const before=moving.map(node=>node.getBoundingClientRect().left);
  reset();
  const next=commit(source,target);
  if(!animate||!next||next===rail)return;
  const updated=[...next.querySelectorAll(selector)];
  if(updated.length!==tiles.length)return;
  frameOrder(tiles.length,source,target,mode).forEach((old,i)=>{
   if(i===target){
    void animate(updated[i],[{translate:'0 -5px',scale:'1.035'},{translate:'0 0',scale:'1'}],160);
   }else if(i!==old){
    const node=swap?updated[i]:updated[i].closest('.frame-cell');
    const dx=before[old]-node.getBoundingClientRect().left;
    if(Math.abs(dx)>1)void animate(node,[{translate:dx+'px 0'},{translate:'0 0'}],145);
   }
  });
 });
}
