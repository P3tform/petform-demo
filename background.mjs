import {opaqueBounds,visitIslands} from './sprite-sheet.mjs';
// Conservative, local edge-connected background detection. Does not infer object semantics.
export function removeBackground(data,width,height,tolerance=28,target=null,gaps=false){
 const pixels=new Uint8ClampedArray(data), n=width*height;
 if(data.length!==n*4||!n)throw new Error('Invalid image pixels.');
 const distance=(i,c)=>Math.max(...c.map((v,k)=>Math.abs(data[i*4+k]-v)));
 const border=[];for(let x=0;x<width;x++){border.push(x,(height-1)*width+x)}for(let y=1;y<height-1;y++){border.push(y*width,y*width+width-1)}
 const opaque=border.filter(i=>data[i*4+3]>240);
 if(opaque.length<border.length*.5)return {pixels,removed:0,confidence:false,transparent:true,reason:'检测到透明背景，已保留现有边缘。'};
 // A manual selection is a fixed RGB target for the entire batch. Never
 // substitute the dominant border colour when another frame doesn't match.
 let color;
 if(target!==null){
  color=targetRGB(target);
 }else{
  const bins=new Map();
  for(const i of opaque){
   const key=[0,1,2].map(k=>Math.round(data[i*4+k]/24)).join(',');
   if(!bins.has(key))bins.set(key,{count:0,sum:[0,0,0]});
   const b=bins.get(key);b.count++;b.sum.forEach((_,k)=>b.sum[k]+=data[i*4+k]);
  }
  const best=[...bins.values()].sort((a,b)=>b.count-a.count)[0];
  color=best.sum.map(x=>Math.round(x/best.count));
 }
 // Flat generated mattes often vary by only one or two RGB levels. Estimate
 // their spread from the dominant border cluster, excluding subject outliers.
 const gapLimit=tolerance==='auto'?12:tolerance;
 if(tolerance==='auto'){
  const deviations=opaque.map(i=>distance(i,color)).filter(d=>d<=28).sort((a,b)=>a-b);
  const spread=deviations[Math.floor((deviations.length-1)*.95)]??0;
  tolerance=Math.min(12,Math.max(3,spread+2));
 }
 const support=opaque.filter(i=>distance(i,color)<=tolerance).length/opaque.length;
 if(support<.7)return {pixels,removed:0,confidence:false,reason:target?'边缘与所选颜色不够匹配，已跳过。':'背景较复杂，自动去背需要更简单的背景。'};
 // Use the same exterior/first-layer map as the transparent sprite pass.
 const depth=new Uint8Array(n).fill(255),queue=new Int32Array(n);let head=0,tail=0;
 const add=i=>{
  if(depth[i]!==255)return;
  if(data[i*4+3]<10||distance(i,color)<=tolerance){depth[i]=0;queue[tail++]=i}
  else depth[i]=1;
 };
 border.forEach(add);while(head<tail){const i=queue[head++],x=i%width,y=Math.floor(i/width);pixels[i*4+3]=0;if(x)add(i-1);if(x<width-1)add(i+1);if(y)add(i-width);if(y<height-1)add(i+width)}
 const extra=gaps&&target?clearGaps(data,pixels,width,height,color,gapLimit,depth,queue,adjacent(width,n)):0;
 if(tail+extra>n*.97)return {pixels:new Uint8ClampedArray(data),removed:0,confidence:false,reason:'无法可靠分离主体，已保留原图。'};
 const refined=tolerance>0?unmixEdges(data,pixels,width,height,color,depth):0;
 const reason=extra?'已去除背景，含夹缝 '+extra+' 个像素。':'已去除简单背景，请检查浅色细节和边缘。';
 return {pixels,color,tolerance,removed:tail+extra,refined,confidence:true,reason};
}

// Check decoded pixels, not the PNG extension or presence of an alpha channel.
// Validate each sprite cell independently before any local background removal.
export function hasTransparentSubject(data,width,height){
 const n=width*height;
 if(!n||data.length!==4*n)return false;
 let visible=0,clear=0,clearBorder=0;
 for(let i=0;i<n;i++){
  const a=data[4*i+3];
  if(a>128)visible++;
  if(a>8)continue;
  clear++;
  if(i<width||i>=n-width||i%width===0||i%width===width-1)clearBorder++;
 }
 return visible>=Math.max(1,n*.001)&&clear>=n*.05&&clearBorder>=(width+height-2)*2*.8;
}

// Generated images may already have alpha; those need no second cutout pass.
export function prepareGeneratedPixels(data,width,height,needsLocalCutout){
 if(!needsLocalCutout)return new Uint8ClampedArray(data);
 const result=removeBackground(data,width,height,'auto');
 if(result.transparent===true)return result.pixels;
 if(result.confidence){
  // Do not broaden the flood fill: that can erase pale fur. Remove only tiny
  // disconnected islands whose every pixel is close to the measured matte.
  const {pixels,color,tolerance}=result;
  const limit=Math.max(1,Math.min(32,Math.floor(width*height/4096)));
  visitIslands(pixels,width,height,0,(island,count)=>{
   if(count>limit)return;
   for(let i=0;i<count;i++){
    const offset=4*island[i];
    for(let c=0;c<3;c++)if(Math.abs(pixels[offset+c]-color[c])>tolerance+6)return;
   }
   for(let i=0;i<count;i++)pixels[4*island[i]+3]=0;
  });
  return pixels;
 }
 throw new Error('无法安全去除生成图片的背景：'+result.reason);
}

function targetRGB(hex){
 if(!/^#[0-9a-f]{6}$/i.test(hex))throw new Error('Invalid background color.');
 return [1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));
}

// An antialiased whisker can be a mixture of ink and a vivid key color.
// Estimate its coverage from an adjacent solid ink sample rather than eroding
// the outline or carrying bright green/blue/magenta into the next background.
function unmixEdges(data,pixels,width,height,color,depth){
 const [r,g,b]=color,max=Math.max(r,g,b),min=Math.min(r,g,b);
 if(max-min<120)return 0; // a neutral matte is too ambiguous near pale fur
 const high=[0,1,2].filter(k=>color[k]>=max-30),low=[0,1,2].filter(k=>color[k]<=min+30);
 function spill(j){
  let hi=255,lo=0;
  for(const k of high)hi=Math.min(hi,data[j+k]);
  for(const k of low)lo=Math.max(lo,data[j+k]);
  return hi-lo;
 }
 const outside=i=>depth[i]===0||(!pixels[4*i+3]&&data[4*i+3]);
 const rim=i=>i%width&&outside(i-1)||i%width<width-1&&outside(i+1)||
  i>=width&&outside(i-width)||i<width*(height-1)&&outside(i+width);
 const same=(p,q)=>data[q+3]===255&&Math.abs(data[p]-data[q])<=8&&
  Math.abs(data[p+1]-data[q+1])<=8&&Math.abs(data[p+2]-data[q+2])<=8&&!rim(q/4);
 let refined=0;
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const i=y*width+x,j=4*i;
  if(pixels[j+3]!==255)continue;
  if(!rim(i))continue;
  if(spill(j)<24)continue;
  // A flat color continuing inwards is artwork, even when an adjacent
  // outline happens to be exactly the right hue for a plausible blend.
  if(x&&x+1<width&&(outside(i-1)&&same(j,j+4)||outside(i+1)&&same(j,j-4)))continue;
  if(y&&y+1<height&&(outside(i-width)&&same(j,j+4*width)||outside(i+width)&&same(j,j-4*width)))continue;
  const dr=data[j]-r,dg=data[j+1]-g,db=data[j+2]-b;
  let best=-1,error=5,coverage=0;
  // Fit observed = matte + coverage * (ink - matte). Always sample
  // the original, so correcting one pixel cannot cascade into others.
  for(let v=Math.max(0,y-1);v<=Math.min(height-1,y+1);v++){
   for(let u=Math.max(0,x-1);u<=Math.min(width-1,x+1);u++){
    const p=4*(v*width+u);
    if(data[p+3]!==255||!pixels[p+3]||spill(p)>20)continue;
    const fr=data[p]-r,fg=data[p+1]-g,fb=data[p+2]-b;
    const length=fr*fr+fg*fg+fb*fb;
    if(length<120*120)continue;
    const t=(fr*dr+fg*dg+fb*db)/length;
    if(t<.03||t>.95)continue;
    const diff=Math.max(Math.abs(dr-t*fr),Math.abs(dg-t*fg),Math.abs(db-t*fb));
    if(diff<error){best=p;error=diff;coverage=t}
   }
  }
  if(best===-1)continue;
  pixels[j]=data[best];pixels[j+1]=data[best+1];pixels[j+2]=data[best+2];
  pixels[j+3]=Math.round(255*coverage);refined++;
 }
 return refined;
}

// Follow a flat matte down a narrow gap. Unlike the ordinary rim pass,
// require a close hue match, even when the outer tolerance is high.
// Compare patch thickness at a fixed threshold so moving the slider cannot
// turn a previously removable gap into a newly protected broad area.
function clearGaps(data,pixels,width,height,color,limit,depth,queue,neighbors){
 const n=width*height,close=new Uint8Array(n);
 const [red,green,blue]=color;
 for(let i=0;i<n;i++){
  const j=4*i;
  if(!data[j+3]||depth[i]===0)continue;
  const r=data[j]-red,g=data[j+1]-green,b=data[j+2]-blue;
  const distance=Math.max(Math.abs(r),Math.abs(g),Math.abs(b));
  if(distance<=14&&Math.max(r,g,b)-Math.min(r,g,b)<=12)close[i]=distance+1;
 }
 // Protect the centers of broad regions and their surrounding pixels.
 // Narrow channels and thin whisker gaps have no such interior.
 const guard=new Uint8Array(n);
 let head=0,tail=0;
 for(let i=0;i<n;i++){
  if(!close[i])continue;
  const x=i%width,y=Math.floor(i/width);
  if(x<7||x+7>=width||y<7||y+7>=height)continue;
  let d=1;
  while(d<=7&&close[i-d]&&close[i+d]&&close[i-width*d]&&close[i+width*d])d++;
  if(d>7){guard[i]=1;queue[tail++]=i}
 }
 function visit(i){
  if(!close[i]||guard[i])return;
  guard[i]=1;queue[tail++]=i;
 }
 for(let step=0;step<8&&head<tail;step++){
  const end=tail;
  while(head<end)neighbors(queue[head++],visit);
 }
 let removed=0;
 head=tail=0;
 function take(i){
  if(guard[i]||!close[i]||close[i]>limit+1)return;
  guard[i]=2;queue[tail++]=i;
  if(pixels[4*i+3]){pixels[4*i+3]=0;removed++}
 }
 // A one-pixel diagonal channel between strokes is not four-connected.
 // Only bridge successive single-file pixels, never jump through a
 // diagonal outline into an isolated eye highlight or a larger patch.
 function single(i){
  return close[i]&&close[i]<=limit+1&&
   !(i%width&&close[i-1]||i%width<width-1&&close[i+1]||i>=width&&close[i-width]||i<n-width&&close[i+width]);
 }
 for(let i=0;i<n;i++){
  if(depth[i]===1){take(i);continue}
  if(!single(i)||i%width===0||i%width===width-1||i<width||i>=n-width)continue;
  for(const d of [width-1,width+1]){
   if(depth[i-d]===0&&single(i+d)||depth[i+d]===0&&single(i-d))take(i);
  }
 }
 while(head<tail){
  const i=queue[head++];
  neighbors(i,take);
  if(!single(i))continue;
  const x=i%width;
  for(const row of [i-width,i+width]){
   if(row<0||row>=n)continue;
   if(x&&single(row-1))take(row-1);
   if(x+1<width&&single(row+1))take(row+1);
  }
 }
 return removed;
}

function adjacent(width,n){
 return function neighbors(i,visit){
  if(i%width)visit(i-1);
  if(i%width<width-1)visit(i+1);
  if(i>=width)visit(i-width);
  if(i<n-width)visit(i+width);
 }
}

// Only an explicit color can touch a cut-out sprite. Measure depth from
// outside air, excluding enclosed transparent holes. Protect pixels that
// continue into the body locally, independently of the tolerance slider.
function cleanFringe(data,width,height,tolerance,target,gaps){
 const skip=reason=>({pixels:data,removed:0,confidence:false,reason});
 if(!target)return {...skip('已有透明区域。选择背景色可清理外沿残色。'),needsColor:true};
 const color=targetRGB(target),limit=tolerance==='auto'?12:tolerance;
 const n=width*height,depth=new Uint8Array(n).fill(255),queue=new Int32Array(n);
 let head=0,tail=0;
 const neighbors=adjacent(width,n);
 function air(i){
  if(depth[i]===255&&!data[4*i+3]){depth[i]=0;queue[tail++]=i}
 }
 for(let x=0;x<width;x++){air(x);air(n-width+x)}
 for(let y=1;y<height-1;y++){air(y*width);air((y+1)*width-1)}
 while(head<tail)neighbors(queue[head++],air);
 if(!tail)return skip('透明区域在内部，未发现可清理的外沿。');
 const start=tail;
 // Revisit exterior pixels to seed the first visible layer.
 head=0;
 for(let layer=1;layer<=3;layer++){
  const end=tail;
  const expand=i=>{if(depth[i]===255){depth[i]=layer;queue[tail++]=i}};
  while(head<end)neighbors(queue[head++],expand);
 }
 // Walk outward from solid artwork one layer at a time. A continuous patch
 // of fur stays protected, but touching that patch sideways no longer vetoes
 // an entire rim. Raising tolerance can add matches without moving this mask.
 const protectedPixel=new Uint8Array(n);
 for(let k=tail-1;k>=start;k--){
  const i=queue[k],j=4*i;
  if(data[j+3]<96)continue;
  neighbors(i,other=>{
   if(depth[other]<=depth[i]||(!protectedPixel[other]&&depth[other]<=3))return;
   const p=4*other;
   if(data[p+3]>=96&&Math.abs(data[j]-data[p])<=18&&Math.abs(data[j+1]-data[p+1])<=18&&
      Math.abs(data[j+2]-data[p+2])<=18)protectedPixel[i]=1;
  });
 }
 const pixels=data.slice();
 let removed=0,visible=0,protectedArea=false;
 for(let j=3;j<data.length;j+=4)if(data[j])visible++;
 const take=i=>{
  const j=4*i;
  if(depth[i]===0||depth[i]>3||!pixels[j+3])return;
  if(Math.abs(data[j]-color[0])>limit||Math.abs(data[j+1]-color[1])>limit||Math.abs(data[j+2]-color[2])>limit)return;
  if(protectedPixel[i]){protectedArea=true;return}
  pixels[j+3]=0;queue[removed++]=i;
 };
 // The output queue grows no faster than the seed indices we read.
 for(let k=start;k<tail&&depth[queue[k]]===1;k++)take(queue[k]);
 for(let k=0;k<removed;k++)neighbors(queue[k],take);
 const extra=gaps?clearGaps(data,pixels,width,height,color,limit,depth,queue,neighbors):0;
 removed+=extra;
 const refined=limit>0?unmixEdges(data,pixels,width,height,color,depth):0;
 if(!removed&&!refined)return skip(protectedArea?'匹配处与主体颜色相连，已保护。':'外沿没有匹配的残色，请重新取色或调整容差。');
 if(removed>visible*.15)return skip('匹配范围过大，请降低容差或重新取色。');
 if(!removed)return {pixels,color,tolerance:limit,removed,refined,confidence:true,reason:'已清理 '+refined+' 个边缘像素的底色。'};
 return {pixels,color,tolerance:limit,removed,refined,confidence:true,reason:extra?'清除 '+removed+' 个像素，含夹缝 '+extra+' 个。':'已清理外沿 '+removed+' 个像素'+(protectedArea?'，已保留相连的主体细节。':'，请检查毛发与轮廓。')};
}

// Imported non-square PNGs have transparent letterboxing. Only sample an
// inset rectangle when it really is opaque, never a cut-out pet's silhouette.
export function batchFrameCutout(data,width,height,tolerance='auto',target=null,gaps=false){
 const skip=reason=>({pixels:data,removed:0,confidence:false,reason});
 const box=opaqueBounds(data,width,height,0);
 if(!box)return skip('空白帧，已跳过。');
 const {left,top,width:w,height:h}=box;
 // Import centers its image and fills one axis. Artwork inset on both axes
 // requires an explicit color, even for a fully opaque inset rectangle.
 const centered=w===width&&Math.abs(2*top+h-height)<=1||h===height&&Math.abs(2*left+w-width)<=1;
 if(!centered&&!target)return cleanFringe(data,width,height,tolerance,target,gaps);
 for(let y=top;y<top+h;y++)for(let x=left;x<left+w;x++){
  if(data[4*(y*width+x)+3]<240)return cleanFringe(data,width,height,tolerance,target,gaps);
 }
 const source=new Uint8ClampedArray(w*h*4);
 for(let y=0;y<h;y++){
  const offset=4*((top+y)*width+left);
  source.set(data.subarray(offset,offset+4*w),4*y*w);
 }
 const result=removeBackground(source,w,h,tolerance,target,gaps);
 if(!result.confidence)return skip(result.reason);
 const pixels=new Uint8ClampedArray(data);
 for(let y=0;y<h;y++)pixels.set(result.pixels.subarray(4*y*w,4*(y+1)*w),4*((top+y)*width+left));
 return {...result,pixels};
}

// The wand compares every candidate with the clicked color, never with the
// previous pixel. A gradient must not walk the selection into the pet.
export function selectWandRegion(data,width,height,x,y,tolerance=32){
 const n=width*height;
 if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||data.length!==4*n)throw new Error('Invalid image pixels.');
 if(!Number.isInteger(tolerance)||tolerance<0||tolerance>255)throw new Error('Invalid wand tolerance.');
 if(!Number.isInteger(x)||!Number.isInteger(y)||x<0||x>=width||y<0||y>=height)return new Int32Array();
 const seed=y*width+x,j=seed*4;
 if(!data[j+3])return new Int32Array();
 const r=data[j],g=data[j+1],b=data[j+2],seen=new Uint8Array(n),queue=new Int32Array(n);
 const neighbors=adjacent(width,n);
 let head=0,tail=0;
 function add(i){
  if(seen[i])return;
  seen[i]=1;
  const p=i*4;
  if(data[p+3]&&Math.abs(data[p]-r)<=tolerance&&Math.abs(data[p+1]-g)<=tolerance&&Math.abs(data[p+2]-b)<=tolerance)queue[tail++]=i;
 }
 add(seed);
 while(head<tail)neighbors(queue[head++],add);
 return queue.subarray(0,tail);
}

// Manual edits are scoped to a single editable slot, even when the same
// source PNG appears in other slots. Keep them separate from the color pass.
export function applyCutoutMask(source,result,mask){
 if(!mask?.size)return result;
 const pixels=result.pixels.slice();
 for(const [i,keep] of mask){
  const alpha=i*4+3;
  if(keep)pixels.set(source.subarray(alpha-3,alpha+1),alpha-3);
  else pixels[alpha]=0;
 }
 let visible=0,removed=0,refined=0;
 for(let i=3;i<pixels.length;i+=4){
  if(pixels[i]){
   visible++;
   if(pixels[i]!==source[i])refined++;
  }else if(source[i])removed++;
 }
 if(!visible||!removed&&!refined)return {pixels:source,confidence:false,removed:0,tolerance:result.tolerance,
  reason:visible?'手动保留后没有变化。':'不能擦空整帧，请恢复部分画面。',empty:!visible};
 return {pixels,confidence:true,removed,refined,tolerance:result.tolerance,reason:'含局部修整 · 已调整 '+(removed+refined)+' 个像素'};
}
