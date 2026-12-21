// Keep each full grid cell. Cropping square cells can clip feet or ears when
// OpenClaw returns a square sheet, even though the six poses are all present.
export const POSE_COUNTS=[4,6,8,12];
export function poseGrid(count=6){
 if(!POSE_COUNTS.includes(count))throw new Error('Choose 4, 6, 8 or 12 generated poses.');
 const columns=count===4?2:count===6?3:4;
 return {count,columns,rows:count/columns};
}
export function gridCells(width,height,count=6){
 const {columns,rows}=poseGrid(count);
 if(!Number.isInteger(width)||!Number.isInteger(height)||width<columns*64||height<rows*64)throw new Error('Generated sheet is too small.');
 const ratio=width/height;
 if(Math.min(Math.abs(ratio-columns/rows),Math.abs(ratio-1))>.03)throw new Error('The generated sheet has unexpected proportions. It was saved locally for inspection.');
 return Array.from({length:count},(_,i)=>{const col=i%columns,row=Math.floor(i/columns),x=Math.floor(col*width/columns),y=Math.floor(row*height/rows);return {x,y,width:Math.floor((col+1)*width/columns)-x,height:Math.floor((row+1)*height/rows)-y}});
}
export function sixGridCells(width,height){return gridCells(width,height,6)}
export function opaqueBounds(data,width,height,alphaThreshold=128){
 if(data.length!==width*height*4)throw new Error('Invalid frame pixels.');
 let left=width,top=height,right=-1,bottom=-1;
 for(let y=0;y<height;y++)for(let x=0;x<width;x++)if(data[(y*width+x)*4+3]>alphaThreshold){left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y)}
 if(right<left)return null;
 return {left,top,right,bottom,width:right-left+1,height:bottom-top+1};
}
// Visit connected pixels without changing the source. Diagonal contact matters
// for whiskers and single-pixel outlines. The queue is reused between islands.
export function visitIslands(data,width,height,alphaThreshold,visit){
 const n=width*height;
 if(data.length!==n*4)throw new Error('Invalid frame pixels.');
 const pending=new Uint8Array(n),queue=new Uint32Array(n);
 for(let i=0;i<n;i++)pending[i]=Number(data[4*i+3]>alphaThreshold);
 for(let start=0;start<n;start++){
  if(!pending[start])continue;
  let count=1;
  queue[0]=start;pending[start]=0;
  for(let head=0;head<count;head++){
   const i=queue[head],x=i%width,y=Math.floor(i/width);
   const x0=Math.max(0,x-1),x1=Math.min(width-1,x+1);
   for(let row=Math.max(0,y-1);row<=Math.min(height-1,y+1);row++){
    for(let j=row*width+x0;j<=row*width+x1;j++){
     if(pending[j]){pending[j]=0;queue[count++]=j}
    }
   }
  }
  visit(queue,count);
 }
}

// Only the sizing measurement can ignore distant tiny islands. Keep the full
// alpha bounds for actual clipping checks, and never redraw a pin or reference.
export function alignmentBounds(data,width,height){
 return measurePose(data,width,height).bounds;
}

// Keep the whole effect for fitting, but also measure a connected subject
// when it accounts for at least 90% of the visible pixels.
export function measurePose(data,width,height){
 const full=opaqueBounds(data,width,height);
 if(!full)return {bounds:null,body:null};
 const limit=Math.max(1,Math.min(64,Math.floor(width*height/4096)));
 let left=width,top=height,right=-1,bottom=-1,largest=0,total=0,body=null;
 function include(x,y){
  left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x);bottom=Math.max(bottom,y);
 }
 visitIslands(data,width,height,128,(island,count)=>{
  total+=count;
  if(count<=limit)return;
  let x0=width,y0=height,x1=-1,y1=-1;
  for(let k=0;k<count;k++){
   const i=island[k],x=i%width,y=Math.floor(i/width);
   x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y);
  }
  include(x0,y0);include(x1,y1);
  if(count>largest){
   largest=count;
   body={left:x0,top:y0,right:x1,bottom:y1,width:x1-x0+1,height:y1-y0+1};
  }
 });
 // Sparse pixel art may consist entirely of small pieces.
 if(largest<limit*32)return {bounds:full,body:null};
 const gap=Math.max(3,Math.ceil(Math.min(width,height)*.03));
 const x0=Math.max(0,left-gap),x1=Math.min(width-1,right+gap);
 const y0=Math.max(0,top-gap),y1=Math.min(height-1,bottom+gap);
 for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
  if(data[(y*width+x)*4+3]>128)include(x,y);
 }
 const bounds={left,top,right,bottom,width:right-left+1,height:bottom-top+1};
 return {bounds,body:largest>=total*.9?body:null};
}
// One transform for the entire animation keeps intentional hops and bobs.
export function alignmentTransform(original,firstPose){
 if(!original||!firstPose||!original.width||!firstPose.width)throw new Error('Character bounds could not be measured.');
 const widthScale=original.width/firstPose.width,heightScale=original.height/firstPose.height;
 const scale=Math.min(Math.sqrt(widthScale*heightScale),Math.min(widthScale,heightScale)*1.06);
 return {scale,x:(original.left+original.right+1)/2-((firstPose.left+firstPose.right+1)/2)*scale,y:original.bottom+1-(firstPose.bottom+1)*scale};
}

// Fit the union of all poses, preserving one shared scale and translation.
export function fitAnimationTransform(original,poses,size=320,margin=8){
 if(!poses.length||poses.some(p=>!p))throw new Error('All pose bounds are required.');
 const base=alignmentTransform(original,poses[0]);
 const left=Math.min(...poses.map(p=>p.left)),top=Math.min(...poses.map(p=>p.top));
 const right=Math.max(...poses.map(p=>p.right+1)),bottom=Math.max(...poses.map(p=>p.bottom+1));
 const scale=Math.min(base.scale,(size-2*margin)/(right-left),(size-2*margin)/(bottom-top));
 // Keep the original baseline/center when possible, then shift the group into view.
 const x=(original.left+original.right+1)/2-(poses[0].left+poses[0].right+1)/2*scale;
 const y=original.bottom+1-(poses[0].bottom+1)*scale;
 return {scale,x:Math.max(margin-left*scale,Math.min(size-margin-right*scale,x)),y:Math.max(margin-top*scale,Math.min(size-margin-bottom*scale,y))};
}

// Fitting cannot recover pixels clipped by the provider's grid or remove a
// neighboring pose that spills across a cell boundary. Reject, never erase.
export function requirePoseCellMargin(bounds,width,height,index=0,edges={left:true,top:true,right:true,bottom:true}){
 if(!bounds)throw new Error('A generated pose is empty. No frames were applied.');
 if((edges.left&&bounds.left<=0)||(edges.top&&bounds.top<=0)||(edges.right&&bounds.right>=width-1)||(edges.bottom&&bounds.bottom>=height-1))
  throw new Error('Generated pose '+(index+1)+' touches a sheet-cell edge; it may be clipped or contain part of a neighboring pose. No frames were applied. The raw sheet is saved locally. Regenerate with smaller movement and more space inside each cell.');
 return bounds;
}

// The outside of a sheet can preserve a deliberate portrait crop. Only shared
// dividers are a hard separation constraint; outer-edge clipping needs review.
export function requirePoseCellSeparation(bounds,cell,sheetWidth,sheetHeight,index=0){
 return requirePoseCellMargin(bounds,cell.width,cell.height,index,{left:cell.x>0,top:cell.y>0,right:cell.x+cell.width<sheetWidth,bottom:cell.y+cell.height<sheetHeight});
}

// Keep a single mapping across a reveal. A large effect can extend beyond the
// returning character; only squeeze the margins, never the body rectangle.
// Coordinates are pixel edges, shared by adjoining strips to avoid seams.
function revealBands(extent,lo,start,end,hi,scale,offset,size){
 const project=n=>Math.round(n*scale+offset);
 const a=project(start),b=project(end);
 const L=Math.max(2,project(lo)),R=Math.min(size-2,project(hi));
 if(a<2||a>=b||b>size-2||a-L<(start-lo)*scale/2||R-b<(hi-end)*scale/2)return null;
 return [[0,lo,1,L-1],[lo,start-lo,L,a-L],[start,end-start,a,b-a],
  [end,hi-end,b,R-b],[hi,extent-hi,R,size-1-R]].filter(([,length])=>length>0);
}

// Normally the first pose anchors the whole action. A custom opening effect
// that resolves to a locked original has the trustworthy anchor at the end.
export function stableAnimationTransform(original,poses,revealCell=null,size=320,settled=null){
 const first=poses[0],last=settled?.last??poses.at(-1),previous=settled?.previous??poses.at(-2);
 if(!first)throw new Error('The first pose is required for alignment.');
 const normal=alignmentTransform(original,first);
 if(!revealCell||poses.length<3)return normal;
 // A wide cloud can shrink less vertically than horizontally. Require the
 // same overall contraction, both dimensions undersized, and a settled edge
 // on at least one side so a departing trail cannot masquerade as a pan.
 const error=p=>Math.abs(p.width*original.height/(p.height*original.width)-1);
 const growthX=first.width/last.width,growthY=first.height/last.height;
 const sideDelta=Math.min(Math.abs(previous.left-last.left),Math.abs(previous.right-last.right));
 if(Math.min(growthX,growthY)<1.08||growthX*growthY<1.2**2||
    last.width*normal.scale>original.width*.9||last.height*normal.scale>original.height*.9||
    sideDelta>last.width*.08||
    Math.abs(previous.height-last.height)>last.height*.08||Math.abs(previous.bottom-last.bottom)>last.height*.08||
    error(last)>.1||error(last)>=error(first))return normal;
 const t=alignmentTransform(original,last);
 const left=Math.min(...poses.map(p=>p.left)),top=Math.min(...poses.map(p=>p.top));
 const right=Math.max(...poses.map(p=>p.right+1)),bottom=Math.max(...poses.map(p=>p.bottom+1));
 if(left*t.scale+t.x>=1&&top*t.scale+t.y>=1&&right*t.scale+t.x<=size-1&&bottom*t.scale+t.y<=size-1)return t;
 const xs=revealBands(revealCell.width,left,last.left,last.right+1,right,t.scale,t.x,size);
 const ys=revealBands(revealCell.height,top,last.top,last.bottom+1,bottom,t.scale,t.y,size);
 // If the margins would collapse, fit the complete sequence as one rigid group.
 if(!xs||!ys)return fitAnimationTransform(original,[last,...poses],size,2);
 return {...t,tiles:xs.flatMap(([sx,w,x,dw])=>ys.map(([sy,h,y,dh])=>[sx,sy,w,h,x,y,dw,dh]))};
}
// Keep the true pose indices. Pins have no sheet-space bounds, and a pin
// in any of the three measuring slots invalidates the automatic comparison.
export function settledReturnTransform(original,measurements,cell,{customStart=false,saved=false}={}){
 const first=measurements[0],prev=measurements.at(-2),end=measurements.at(-1);
 if(!cell||measurements.length<3||!first||!prev?.body||!end?.body)return null;
 const a=prev.body,b=end.body;
 // Saved PNGs are already in reference coordinates. Never recalibrate a
 // corrected action just because its opening effect is still large.
 if(saved&&(b.width>original.width*.9||b.height>original.height*.9))return null;
 const hasEffect=p=>p.body&&(p.bounds.width>p.body.width*1.08||p.bounds.height>p.body.height*1.08);
 if(!customStart&&![first,prev,end].some(hasEffect))return null;
 // A persistent detached prop is part of the design, not a fading effect.
 if(first.bounds.width*first.bounds.height<=end.bounds.width*end.bounds.height*1.08)return null;

 const similarSize=p=>Math.abs(p.width-b.width)<=b.width*.08&&Math.abs(p.height-b.height)<=b.height*.08;
 const samePosition=p=>Math.abs(p.left+p.right-b.left-b.right)<=b.width*.16&&Math.abs(p.bottom-b.bottom)<=b.height*.08;
 const steady=similarSize(a)&&samePosition(a);
 // A connected one-sided trail can widen the previous silhouette. Retain
 // the existing settled-edge test only for custom starts with a clear end.
 const trailing=customStart&&a.width>b.width*1.08&&b.width===end.bounds.width&&b.height===end.bounds.height&&
  Math.abs(a.height-b.height)<=b.height*.08&&Math.abs(a.bottom-b.bottom)<=b.height*.08;
 if(!steady&&!trailing)return null;
 const poses=measurements.filter(Boolean).map(p=>p.bounds);
 const normal=alignmentTransform(original,first.bounds);
 const t=stableAnimationTransform(original,poses,cell,320,steady?{previous:a,last:b}:null);
 if(t.scale<=normal.scale||(saved&&t.scale<=1.01))return null;
 if(t.tiles){
  // A recognizable body that moves outside the resting rectangle must
  // never be squeezed into an effect margin during a jump or a pan.
  if(measurements.some(p=>p?.body&&similarSize(p.body)&&!samePosition(p.body)))return null;
 }else{
  // A tight rigid fit may have displaced the anchor to make room.
  const center=(b.left+b.right+1)*t.scale/2+t.x,base=(b.bottom+1)*t.scale+t.y;
  if(Math.abs(base-original.bottom-1)>2||Math.abs(center-(original.left+original.right+1)/2)>2)return null;
  if(saved&&measurements.some(p=>p?.footprint&&!fitsTransform(p.footprint,t,320)))return null;
 }
 return t;
}

function fitsTransform(b,t,size){
 return b.left*t.scale+t.x>=0&&b.top*t.scale+t.y>=0&&
  (b.right+1)*t.scale+t.x<=size&&(b.bottom+1)*t.scale+t.y<=size;
}

// The user explicitly identifies a resting pose. Keep movement relative to
// that pose, and reject a crop even if it would only remove a soft outline.
export function manualAnimationTransform(original,anchor,footprints,size=320){
 if(!anchor||!original||!footprints.length)return null;
 const t=alignmentTransform(original,anchor);
 if(Math.abs(t.scale-1)<.01&&Math.abs(t.x)<1&&Math.abs(t.y)<1)return null;
 if(footprints.some(b=>!b||!fitsTransform(b,t,size)))return null;
 return t;
}

// One mapping for every editable frame, in both the editor and sheet import.
export function drawAlignedPose(ctx,source,transform){
 if(transform.tiles)for(const rect of transform.tiles)ctx.drawImage(source,...rect);
 else ctx.drawImage(source,transform.x,transform.y,source.width*transform.scale,source.height*transform.scale);
}

export function translatedBoundsFit(bounds,dx,dy,size=320){
 return !!bounds&&Number.isInteger(dx)&&Number.isInteger(dy)&&bounds.left+dx>=0&&bounds.top+dy>=0&&bounds.right+dx<size&&bounds.bottom+dy<size;
}

// Integer-only translation; never rescale or discard any visible source pixels.
export function safeFrameOffset(bounds,dx,dy,size=320){
 if(!bounds||![dx,dy,size,bounds.left,bounds.top,bounds.right,bounds.bottom].every(Number.isFinite)||size<=0||bounds.left<0||bounds.top<0||bounds.right>=size||bounds.bottom>=size||bounds.left>bounds.right||bounds.top>bounds.bottom)throw new Error('Invalid alignment bounds.');
 const x=Math.max(-bounds.left,Math.min(size-1-bounds.right,Math.round(dx))),y=Math.max(-bounds.top,Math.min(size-1-bounds.bottom,Math.round(dy)));
 return {x:x||0,y:y||0,limited:x!==Math.round(dx)||y!==Math.round(dy)};
}
