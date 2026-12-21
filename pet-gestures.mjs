// All positions are offsets from the companion's original layout box.
export function edgeDrop(position,b,edge,exclude=null){
 if(!edge||edge.mode==='off')return null;
 const distances={left:position.x-b.minX,right:b.maxX-position.x,top:position.y-b.minY,bottom:b.maxY-position.y};
 return edge.sides.filter(side=>side!==exclude&&distances[side]<=12).sort((a,b)=>distances[a]-distances[b])[0]??null;
}
export function bindPetGestures(element,{start,finish,click,dragTarget=element,dragBounds=()=>({minX:-100,maxX:100,minY:-80,maxY:80}),edge,edgeBounds,onEdge=()=>{}},clock=globalThis){
 let pointer=null,holdTimer=null,suppressClick=false,offset={x:0,y:0},side=null,hovering=false;
 const enabled=edge&&edge.mode!=='off'&&edgeBounds;
 const clamp=(x,y,b=dragBounds())=>({x:Math.max(b.minX,Math.min(b.maxX,x)),y:Math.max(b.minY,Math.min(b.maxY,y))});
 function paint(position){
  let {x,y}=position;
  if(side){
   const b=edgeBounds(),visible=hovering?Math.max(edge.visible,85):edge.visible;
   const hidden=edge.mode==='peek'?(100-visible)/100:0;
   if(side==='left')x=b.minX-hidden*element.offsetWidth;
   if(side==='right')x=b.maxX+hidden*element.offsetWidth;
   if(side==='top')y=b.minY-hidden*element.offsetHeight;
   if(side==='bottom')y=b.maxY+hidden*element.offsetHeight;
  }
  dragTarget.style.transform=`translate(${x}px,${y}px)`;
 }
 function dock(next){
  side=next;hovering=false;
  if(side)dragTarget.dataset.edge=side;
  else if(enabled)delete dragTarget.dataset.edge;
  paint(offset);
  if(next)onEdge(next);
 }
 function reveal(){
  if(!side)return false;
  offset=clamp(offset.x,offset.y);dock(null);return true;
 }
 const clear=()=>{if(holdTimer!==null)clock.clearTimeout(holdTimer);holdTimer=null};
 const down=e=>{
  if(e.button!==0||pointer)return;
  suppressClick=false;pointer={id:e.pointerId,x:e.clientX,y:e.clientY,kind:null,from:side};
  element.setPointerCapture(e.pointerId);
  if(!side)holdTimer=clock.setTimeout(()=>{if(pointer){pointer.kind='hold';suppressClick=true;start('hold')}},450);
 };
 const position=e=>clamp(offset.x+e.clientX-pointer.x,offset.y+e.clientY-pointer.y,enabled?edgeBounds():dragBounds());
 const move=e=>{
  if(!pointer||e.pointerId!==pointer.id)return;
  const distance=Math.hypot(e.clientX-pointer.x,e.clientY-pointer.y);
  if(!pointer.kind&&distance<6)return;
  if(pointer.kind!=='drag'&&distance>=6){
   clear();if(pointer.kind==='hold')finish();
   if(side)dock(null);
   pointer.kind='drag';suppressClick=true;start('drag');
  }
  if(pointer.kind==='drag')paint(position(e));
 };
 const up=e=>{
  if(!pointer||e.pointerId!==pointer.id)return;
  clear();const old=pointer;
  if(old.kind==='drag'){
   offset=position(e);
   const target=enabled&&e.type==='pointerup'?edgeDrop(offset,edgeBounds(),edge,old.from):null;
   if(!target)offset=clamp(offset.x,offset.y);
   dock(target);
  }else if(old.from&&e.type==='pointerup'){reveal();suppressClick=true}
  pointer=null;
  if(old.kind)finish();
  if(e.type!=='pointerup')suppressClick=true;
  if(element.hasPointerCapture(e.pointerId))element.releasePointerCapture(e.pointerId);
 };
 const clicked=e=>{if((e.detail===0||!suppressClick)&&!reveal())click();suppressClick=false};
 const hover=e=>{
  if(!side||pointer||!edge.hover||edge.mode!=='peek'||e.pointerType==='touch')return;
  hovering=e.type==='pointerenter';paint(offset);
 };
 const handlers={pointerdown:down,pointermove:move,pointerup:up,pointercancel:up,lostpointercapture:up,click:clicked,pointerenter:hover,pointerleave:hover};
 for(const [type,fn] of Object.entries(handlers))element.addEventListener(type,fn);
 const dispose=()=>{clear();pointer=null;for(const [type,fn] of Object.entries(handlers))element.removeEventListener(type,fn)};
 dispose.constrain=()=>{offset=clamp(offset.x,offset.y,side?edgeBounds():dragBounds());paint(offset)};
 dispose.reveal=reveal;
 return dispose;
}
