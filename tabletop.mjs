// A simulated Windows-style desktop, with no connection to the host desktop. Guests are snapshots, never live editor projects.
import {actionLabel,frameDuration,idleMotion,nextFrame,resolveDefaultIdle,validateProject} from './core.mjs';
import {smoothPet} from './style-baseline.mjs';
import {demoFrames,demoPNG} from './pixel-art.mjs';

// Keep in sync with the full editor's .pet-touch and desktop-runtime/Program.cs
// (Stretch.Uniform at 192 device-independent pixels, not a cropped silhouette).
export const DESKTOP_SIZE=192, MAX_PETS=6;
const TASKBAR_HEIGHT=42;
const sessions=new WeakMap(),clamp=(v,lo,hi)=>Math.min(Math.max(v,lo),hi);
const whole={left:0,top:0,right:1,bottom:1};
const height=b=>b.bottom-b.top;

// Measure the original once, never a moving frame: jumps and jitter must survive.
export function silhouette(data,side){
 let l=side,t=side,r=-1,b=-1;
 for(let y=0;y<side;y++)for(let x=0;x<side;x++){
  if(data[4*(y*side+x)+3]<32)continue;
  l=Math.min(l,x);t=Math.min(t,y);r=Math.max(r,x);b=Math.max(b,y);
 }
 return r<0?whole:{left:l/side,top:t/side,right:(r+1)/side,bottom:(b+1)/side};
}
async function referenceBounds(src){
 const image=new Image();image.src=src;await image.decode();
 const side=Math.max(image.naturalWidth,image.naturalHeight);
 const canvas=document.createElement('canvas');canvas.width=canvas.height=side;
 const ctx=canvas.getContext('2d');
 ctx.drawImage(image,Math.floor((side-image.naturalWidth)/2),Math.floor((side-image.naturalHeight)/2));
 return silhouette(ctx.getImageData(0,0,side,side).data,side);
}

export function tableGuest(project,current=false,example=false){
 if(project.reference.empty)throw new Error('此项目还没有角色。');
 const actions=new Map(),preferred=resolveDefaultIdle(project);
 for(const [id,a] of Object.entries(project.actions)){
  if(!a.frames.length)continue;
  const motion=id===preferred?idleMotion(project,id):a;
  actions.set(id,{...motion,frames:[...motion.frames],holds:[...(motion.holds??[])],
   label:actionLabel(project,id)+(a.approved?'':' · 草稿')});
 }
 if(example&&!actions.size){
  for(const id of ['idle','happy','eating','sleeping']){
   const frames=demoFrames(id);
   actions.set(id,{frames,duration:id==='sleeping'?2200:1400,playback:id==='idle'?'loop':'once',
    label:actionLabel(project,id)+' · 示例'});
  }
 }
 const idle=preferred??(actions.has(project.defaultIdle)?project.defaultIdle:null)??
  (actions.has('idle')?'idle':[...actions.keys()].find(id=>actions.get(id).trigger==='idle'));
 const action=idle??actions.keys().next().value??'';
 return {name:project.name||'Untitled',image:project.reference.image,smooth:smoothPet(project.styleId),
  current,actions,action,frame:0,elapsed:0,playing:!!action,finished:false,bounds:whole,scale:100,position:null};
}
export async function readGuest(file,decode){
 if(!/\.json$/i.test(file.name))throw new Error('请选择 Petform JSON。');
 if(file.size>28*1024*1024)throw new Error('文件超过 28 MB。');
 const project=validateProject(JSON.parse(await file.text()));
 await decode(project);
 return tableGuest(project);
}
export function advanceGuest(pet,delta){
 const a=pet.actions.get(pet.action);
 if(!a||!pet.playing)return;
 pet.elapsed+=delta;
 while(pet.elapsed>=frameDuration(a,pet.frame)){
  pet.elapsed-=frameDuration(a,pet.frame);
  const next=nextFrame(a,pet.frame);
  if(next===null){pet.finished=true;pet.playing=false;pet.elapsed=0;break}
  pet.frame=next;
 }
}
function restart(pet){
 pet.playing=!!pet.action;pet.finished=false;pet.frame=0;pet.elapsed=0;
}

// The board scrolls rather than shrinking wide groups. Leave space for the entire
// original frame (including transparent margins) even when the feet are aligned.
export function tableGeometry(pets,viewport,equal){
 const target=Math.min(138,...pets.map(p=>384*height(p.bounds)));
 const sizes=pets.map(p=>Math.max(1,Math.round(equal?target/height(p.bounds):DESKTOP_SIZE*p.scale/100)));
 const pad=12,gap=14,total=sizes.reduce((a,b)=>a+b,0);
 const width=Math.max(viewport,total+2*pad+gap*Math.max(0,pets.length-1));
 const above=Math.max(0,...pets.map((p,i)=>Math.round(p.bounds.bottom*sizes[i])));
 const below=Math.max(0,...pets.map((p,i)=>sizes[i]-Math.round(p.bounds.bottom*sizes[i])));
 const depth=Math.max(430,above+below+132);
 const baseline=clamp(depth-TASKBAR_HEIGHT-66,above+pad,depth-below-pad);
 const gapX=Math.min(86,(width-total-2*pad)/Math.max(1,pets.length));
 let cursor=(width-total-gapX*(pets.length-1))/2;
 const boxes=pets.map((p,i)=>{
  const size=sizes[i],floor=Math.round(p.bounds.bottom*size);
  const limitX=width-size-pad,lowY=pad,limitY=depth-size-pad;
  const x=clamp(Math.round(p.position?p.position.x*width-size/2:cursor),pad,limitX);
  const y=clamp(Math.round((p.position?p.position.y*depth:baseline)-floor),lowY,limitY);
  cursor+=size+gapX;
  return {x,y,size,floor,lowY,limitY,limitX,pad};
 });
 return {width,depth,boxes};
}
function element(tag,cls,text){
 const n=document.createElement(tag);n.className=cls;if(text!==undefined)n.textContent=text;return n;
}
const px=n=>Math.round(n)+'px';
const field=(control,name)=>{control.setAttribute('aria-label',name);control.title=name;return control};
function controls(){
 const tabs=element('div','pt-modes');
 tabs.setAttribute('role','group');tabs.setAttribute('aria-label','试玩模式 · Playground');
 tabs.innerHTML='<button type="button" id="pt-single" aria-pressed="true">单宠 · Single pet</button><button type="button" id="pt-open" aria-pressed="false">桌面 · Desktop</button>';
 const table=element('section','panel pt-table');
 table.id='pet-tabletop';table.hidden=true;table.setAttribute('aria-label','模拟桌面 · Desktop preview');
 table.innerHTML='<div class="pt-toolbar">'+
  '<button id="pt-add" type="button">＋ 添加宠物 · Add Pet</button><input id="pt-files" type="file" multiple hidden accept=".json,application/json">'+
  '<button id="pt-current" type="button" hidden>＋ 当前角色</button>'+
  '<button id="pt-play" type="button" title="从第一帧一起播放">▶ 齐播</button>'+
  '<button id="pt-pause" type="button">暂停</button>'+
  '<button id="pt-align" type="button" title="将所有宠物的原图脚底对齐">排齐 · Line up</button>'+
  '<div class="pt-scale" role="group" aria-label="对比尺寸"><button type="button" id="pt-actual" aria-pressed="true">原始尺寸 1:1</button><button type="button" id="pt-equal" aria-pressed="false">等高对比</button></div>'+
  '<div class="pt-scenes" role="group" aria-label="桌面背景">'+
  '<button type="button" id="pt-windows" aria-pressed="true">示例窗口</button>'+
  '<select id="pt-wallpaper" aria-label="桌面壁纸"><option value="blue">蓝色壁纸</option><option value="dark">深色壁纸</option><option value="light">浅色壁纸</option><option value="contrast">透明度网格</option></select></div>'+
  '</div><div class="pt-viewport"><div class="pt-board" data-wallpaper="blue" aria-label="模拟 Windows 桌面，拖动宠物改变位置，或使用方向键">'+
  '<div class="pt-scenery" aria-hidden="true"><div class="pt-wallpaper"></div><div class="pt-view-tag">模拟桌面 · PREVIEW</div>'+
    '<div class="pt-icons"><span><i class="pt-device"></i>此电脑</span><span><i class="pt-folder"></i>宠物素材</span><span><i class="pt-doc"></i>预览笔记</span></div>'+
    '<div class="pt-win-layer"><div class="pt-win pt-win--explorer">'+
     '<div class="pt-titlebar"><span><i class="pt-tab-icon"></i> 文件资源管理器</span><span>−　□　×</span></div>'+
     '<div class="pt-address"><span>←　→</span><span>此电脑 › 宠物素材</span></div>'+
     '<div class="pt-fileview"><div class="pt-quick"><span>⌂　主页</span><span>▣　桌面</span><span>▤　文档</span><span>▧　图片</span></div>'+
      '<div class="pt-filesample"><div class="pt-filelabel">名称</div><div class="pt-item"><i></i>角色参考</div><div class="pt-item"><i></i>动画样例</div><div class="pt-item"><i></i>桌面预览.txt</div></div></div>'+
    '</div><div class="pt-win pt-win--notes">'+
     '<div class="pt-titlebar"><span><i class="pt-tab-icon"></i> 记事本</span><span>−　□　×</span></div>'+
     '<div class="pt-paper"><b>预览笔记</b><p>这些是示例窗口，并非真正的应用。</p><hr><p>把宠物拖过窗口，看看轮廓和动作。</p></div></div></div>'+
    '<div class="pt-taskbar"><span></span><div class="pt-pins"><i class="pt-start"><b></b><b></b><b></b><b></b></i><span class="pt-search">⌕　搜索</span><i class="pt-folder"></i><i class="pt-app-icon">▤</i></div>'+
      '<div class="pt-tray"><span>◉ ▱</span><time>09:41</time></div></div></div>'+
  '<span class="pt-empty">将 Petform JSON 拖到预览中，或添加当前角色。</span></div></div>'+
  '<div class="pt-note"><span id="pt-size"></span><span>可拖入多个 JSON · 仅试玩，不改动作品</span></div>'+
  '<div class="pt-status" role="status" hidden></div><div class="pt-list"></div>';
 return {table,tabs};
}

export function mountTabletop(project,decode){
 const grid=document.querySelector('#main .work-grid'),cards=document.querySelector('#main .bottom-cards');
 const {table,tabs}=controls(),$=s=>table.querySelector(s);
 const open=tabs.querySelector('#pt-open'),single=tabs.querySelector('#pt-single');
 const viewport=$('.pt-viewport'),board=$('.pt-board'),list=$('.pt-list'),status=$('.pt-status');
 const add=$('#pt-add'),input=$('#pt-files'),current=$('#pt-current'),play=$('#pt-play'),pause=$('#pt-pause');
 const actual=$('#pt-actual'),equal=$('#pt-equal'),align=$('#pt-align'),sizeNote=$('#pt-size');
 const state=sessions.get(project)??{pets:[],includeCurrent:true,equal:false,wallpaper:'blue',windows:true};
 sessions.set(project,state);
 const pets=state.pets,views=new Map();
 let prepared=false,disposed=false,reading=false,geometry,tick=0,last=0,layer=20;
 grid.before(tabs);grid.after(table);
 const windows=$('#pt-windows'),wallpaper=$('#pt-wallpaper'),windowsLayer=$('.pt-win-layer');
 function scenery(){
  wallpaper.value=board.dataset.wallpaper=state.wallpaper;windowsLayer.hidden=!state.windows;
  windows.setAttribute('aria-pressed',String(state.windows));
 }
 scenery();
 windows.onclick=()=>{state.windows=!state.windows;scenery()};
 wallpaper.onchange=()=>{state.wallpaper=wallpaper.value;scenery()};
 function report(message,error=false){
  status.hidden=!message;status.textContent=message;status.classList.toggle('pt-error',error);
 }
 function paint(p){
  const v=views.get(p),a=p.actions.get(p.action),src=a?.frames[p.frame]??p.image;
  if(v.src!==src){v.img.src=src;v.src=src}
  v.frame.textContent=a?(p.frame+1)+' / '+a.frames.length:'静态';
  v.toggle.disabled=!a;
  v.toggle.textContent=p.playing?'Ⅱ':p.finished?'↻':'▶';
  field(v.toggle,(p.playing?'暂停 ':p.finished?'重播 ':'播放 ')+p.name);
 }
 function sync(){
  const active=pets.some(p=>p.playing),motions=pets.filter(p=>p.action);
  pause.textContent=active?'暂停':'继续';pause.disabled=!motions.some(p=>!p.finished);
  play.disabled=!motions.length;
  play.textContent=pets.length===2?'▶ 齐播 · Play Both':pets.length>2?'▶ 齐播 · Play All':'▶ 重播 · Replay';
  if(active&&!table.hidden&&!disposed&&!tick){last=performance.now();tick=requestAnimationFrame(step)}
 }
 function step(now){
  tick=0;if(disposed||table.hidden)return;
  const delta=Math.min(250,Math.max(0,now-last));last=now;
  let ended=false;
  for(const p of pets){
   if(!p.playing)continue;
   const previous=p.frame;
   advanceGuest(p,delta);
   if(previous!==p.frame||!p.playing)paint(p);
   if(!p.playing)ended=true;
  }
  if(pets.some(p=>p.playing))tick=requestAnimationFrame(step);
  if(ended)sync();
 }
 function position(p,box){
  const v=views.get(p),{x,y,size}=box;
  Object.assign(v.figure.style,{left:px(x),top:px(y),width:px(size),height:px(size),zIndex:String(v.layer)});
 }
 function layout(){
  if(disposed||table.hidden)return;
  geometry=tableGeometry(pets,viewport.clientWidth,state.equal);
  board.style.width=px(geometry.width);board.style.height=px(geometry.depth);
  pets.forEach((p,i)=>{
   const v=views.get(p),box=geometry.boxes[i];
   v.scale.disabled=state.equal;v.scale.value=p.scale;
   v.percent.textContent=state.equal?'等高':p.scale+'%';
   v.scale.title=state.equal?'按原图可见高度比较':'调整预览尺寸 · '+box.size+' px';
   position(p,box);
  });
  const customized=pets.some(p=>p.scale!==100);
  sizeNote.textContent=(state.equal?'按角色原图等高 · 保留动作起伏':customized?'自定比例 · 100% = 192 px 画布':'桌宠原始尺寸 · 192 × 192 px')+(geometry.width>viewport.clientWidth?' · ↔ 可左右滑动':'');
  actual.setAttribute('aria-pressed',String(!state.equal&&!customized));
  equal.setAttribute('aria-pressed',String(state.equal));
 }
 function move(p,x,y){
  const box=geometry.boxes[pets.indexOf(p)];
  box.x=clamp(Math.round(x),box.pad,box.limitX);box.y=clamp(Math.round(y),box.lowY,box.limitY);
  p.position={x:(box.x+box.size/2)/geometry.width,y:(box.y+box.floor)/geometry.depth};
  position(p,box);
 }
 function focus(p){
  const target=views.get(p);
  if(target)target.figure.style.zIndex=String(target.layer=++layer);
  for(const [other,v] of views){
   v.figure.classList.toggle('pt-selected',p===other);v.row.classList.toggle('pt-selected',p===other);
  }
 }
 function bindMove(p,button){
  let drag=null;
  button.onpointerdown=e=>{
   if(!e.isPrimary||e.button!==0)return;
   const box=geometry.boxes[pets.indexOf(p)],rect=board.getBoundingClientRect();
   drag={id:e.pointerId,x:e.clientX-rect.left-box.x,y:e.clientY-rect.top-box.y};
   focus(p);button.setPointerCapture(e.pointerId);
  };
  button.onpointermove=e=>{
   if(e.pointerId!==drag?.id)return;
   const rect=board.getBoundingClientRect();
   move(p,e.clientX-rect.left-drag.x,e.clientY-rect.top-drag.y);
  };
  button.onlostpointercapture=()=>{drag=null};
  button.onfocus=()=>focus(p);
  button.onclick=()=>focus(p);
  button.onkeydown=e=>{
   const offset={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
   if(!offset)return;
   e.preventDefault();
   const box=geometry.boxes[pets.indexOf(p)],n=e.shiftKey?10:1;
   move(p,box.x+n*offset[0],box.y+n*offset[1]);
  };
 }
 function renderPet(p){
  const figure=field(element('button','pt-pet'+(p.smooth?' pt-smooth':'')),p.name+' · 拖动或按方向键移动');
  const img=element('img','');
  figure.type='button';img.alt='';img.draggable=false;figure.append(img);
  board.append(figure);bindMove(p,figure);
  const row=element('div','pt-row');
  const title=element('div','pt-title'),avatar=element('img',''),name=element('b','',p.name);
  avatar.src=p.image;avatar.alt='';name.title=p.file??p.name;
  const remove=field(element('button','pt-remove','×'),'移出桌面 · '+p.name);
  title.append(avatar,name);
  if(p.current)title.append(element('small','','当前'));
  title.append(remove);
  const line=element('div','pt-controls'),select=field(element('select',''),p.name+' · 动作');
  select.add(new Option('原图 · Still',''));
  for(const [id,a] of p.actions)select.add(new Option(a.label,id));
  select.value=p.action;select.disabled=!p.actions.size;
  const toggle=element('button','pt-toggle'),frame=element('span','pt-frame');
  line.append(toggle,select,frame);
  const sizing=element('label','pt-slider'),scale=field(element('input',''),p.name+' · 大小'),percent=element('span','');
  Object.assign(scale,{type:'range',min:50,max:175,step:5,value:p.scale});
  sizing.append(element('span','','大小'),scale,percent);
  row.append(title,line,sizing);list.append(row);
  views.set(p,{figure,img,row,frame,scale,percent,toggle,layer:++layer});paint(p);
  row.onfocusin=()=>{
   focus(p);
   const left=figure.offsetLeft,right=left+figure.offsetWidth;
   if(left<viewport.scrollLeft)viewport.scrollLeft=left;
   else if(right>viewport.scrollLeft+viewport.clientWidth)viewport.scrollLeft=right-viewport.clientWidth;
  };
  remove.onclick=()=>{
   if(p.current)state.includeCurrent=false;
   pets.splice(pets.indexOf(p),1);renderPets();report('');
   (p.current?current:add).focus({preventScroll:true});
  };
  select.onchange=()=>{p.action=select.value;restart(p);paint(p);sync()};
  toggle.onclick=()=>{if(p.finished)restart(p);else p.playing=!p.playing;paint(p);sync()};
  scale.oninput=()=>{p.scale=Number(scale.value);layout()};
 }
 function renderPets(){
  for(const v of views.values())v.figure.remove();
  views.clear();list.replaceChildren();
  pets.forEach(renderPet);
  $('.pt-empty').hidden=!!pets.length;
  current.hidden=state.includeCurrent;
  add.disabled=current.disabled=reading||pets.length>=MAX_PETS;
  align.disabled=equal.disabled=actual.disabled=!pets.length;
  layout();sync();
 }
 async function measure(p){
  try{p.bounds=await referenceBounds(p.image)}catch{return}
  if(pets.includes(p))layout();
 }
 function addCurrent(){
  const p=tableGuest(project,true,project.reference.image===demoPNG());
  const old=pets.find(item=>item.current);
  if(old){
   p.scale=old.scale;p.position=old.position;
   if(!old.action||p.actions.has(old.action)){p.action=old.action;p.playing=old.playing||old.finished}
   pets.splice(pets.indexOf(old),1);
  }
  state.includeCurrent=true;pets.unshift(p);void measure(p);
 }
 async function importFiles(files){
  if(reading||!files.length)return;
  reading=true;add.disabled=current.disabled=true;
  // Stage the whole batch before publishing. Timers and resize observers must
  // never see half-loaded guests with no matching element yet.
  const errors=[],accepted=[];
  for(const file of files){
   if(disposed)return;
   if(pets.length+accepted.length>=MAX_PETS){errors.push('预览最多放 '+MAX_PETS+' 只宠物。');break}
   report('正在读取 '+file.name+'…');
   try{
    const p=await readGuest(file,decode);
    if(disposed)return;
    p.file=file.name;p.bounds=await referenceBounds(p.image);accepted.push(p);
   }catch(error){errors.push(file.name+'：'+(error instanceof SyntaxError?'JSON 格式不正确。':error.message))}
  }
  if(disposed)return;
  reading=false;
  if(accepted.length){pets.push(...accepted);renderPets()}
  add.disabled=current.disabled=pets.length>=MAX_PETS;
  report(errors.join('  '),errors.length>0);
  if(accepted.length){focus(null);viewport.scrollLeft=viewport.scrollWidth}
 }
 add.onclick=()=>input.click();
 input.onchange=()=>{const files=[...input.files];input.value='';void importFiles(files)};
 current.onclick=()=>{addCurrent();renderPets();report('');viewport.scrollLeft=0};
 viewport.ondragover=e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();e.dataTransfer.dropEffect='copy';viewport.classList.add('pt-over')}};
 viewport.ondragleave=e=>{if(!viewport.contains(e.relatedTarget))viewport.classList.remove('pt-over')};
 viewport.ondrop=e=>{e.preventDefault();viewport.classList.remove('pt-over');void importFiles([...e.dataTransfer.files])};
 align.onclick=()=>{for(const p of pets)p.position=null;layout();viewport.scrollLeft=0;focus(null)};
 play.onclick=()=>{for(const p of pets){restart(p);paint(p)}last=performance.now();sync()};
 pause.onclick=()=>{
  const freeze=pets.some(p=>p.playing);
  for(const p of pets){if(p.action&&!p.finished)p.playing=!freeze;paint(p)}
  last=performance.now();sync();
 };
 equal.onclick=()=>{state.equal=!state.equal;layout()};
 actual.onclick=()=>{state.equal=false;for(const p of pets)p.scale=100;layout()};
 function show(on){
  open.setAttribute('aria-pressed',String(on));single.setAttribute('aria-pressed',String(!on));
  grid.hidden=on;if(cards)cards.hidden=on;table.hidden=!on;
  if(!on){cancelAnimationFrame(tick);tick=0;return}
  if(!prepared){prepared=true;if(state.includeCurrent)addCurrent();renderPets()}
  else{layout();sync()}
 }
 open.onclick=()=>show(true);single.onclick=()=>show(false);
 const resize=new ResizeObserver(layout);resize.observe(viewport);
 return ()=>{disposed=true;cancelAnimationFrame(tick);resize.disconnect()};
}
