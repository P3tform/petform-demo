// A shared visual contract for imported originals and generated poses.
export const PET_SIZE=320;
export const PET_MARGIN=24;
export const DEFAULT_STYLE='pixel-classic';
export const MATTE_COLORS=Object.freeze({
 auto:{label:'自动 · Auto',hex:null},green:{label:'绿色 · Green',hex:'#00FF00'},
 blue:{label:'蓝色 · Blue',hex:'#0000FF'},magenta:{label:'品红 · Magenta',hex:'#FF00FF'},
 peach:{label:'浅桃色 · Pale peach',hex:'#F0E6D2'}
});
// Transparency requests are generation-only, never a key color for editing.
export const GENERATION_BACKGROUNDS=Object.freeze({
 ...MATTE_COLORS,transparent:{label:'透明（试验） · Transparent',hex:null}
});
export function matteColorId(id='auto'){
 if(typeof id!=='string'||!Object.hasOwn(GENERATION_BACKGROUNDS,id))throw new Error('Unknown generation background color.');
 return id;
}
export const MATCH_UPLOAD='match-upload';
export const STYLE_NAMES=Object.freeze({'pixel-classic':'Pixel Classic','sticker-chibi':'Sticker Chibi',[MATCH_UPLOAD]:'Match uploaded image'});
export function petStyleId(id=DEFAULT_STYLE){
 if(typeof id!=='string'||!Object.hasOwn(STYLE_NAMES,id))throw new Error('Unknown pet style.');
 return id;
}
export const smoothPet=id=>petStyleId(id)!==DEFAULT_STYLE;
const composition='One complete supplied subject silhouette (preserve cropped portraits as cropped portraits) fitting a 320 by 320 pixel-pet canvas, with at least 24 pixels of breathing room, feet or lowest point near the same baseline, a readable silhouette, ';
const identity=' and no scenery, text, cast shadow, gradients, or extra characters. Preserve the source character’s defining silhouette, face, colors, attached clothing and accessories; simplify tiny texture only when needed for readable animation.';

export const PET_STYLE=composition+'a small deliberate palette, crisp hard pixel edges,'+identity;
export function petStylePrompt(id){
 if(id===MATCH_UPLOAD)return 'Use image 1 as the reference for both character identity and rendering style. Preserve its medium, proportions, palette, material, surface texture, edge treatment and lighting on the character. Keep the supplied silhouette and visible crop inside the 320 by 320 canvas with at least 24 pixels of breathing room. Omit scenery, text and ground shadows.';
 return smoothPet(id)?composition+'a Sticker Chibi illustration with smooth antialiased edges, bold consistent outlines and flat color fills,'+identity:PET_STYLE;
}

export function fitPetBounds(bounds,width,height,sizePercent=100){
 if(!bounds||!Number.isFinite(bounds.width)||!Number.isFinite(bounds.height)||bounds.width<=0||bounds.height<=0||width<=0||height<=0)throw new Error('Character bounds are unavailable.');
 if(!Number.isFinite(sizePercent)||sizePercent<50||sizePercent>114)throw new Error('Pet size must be between 50% and 114%.');
 const scale=Math.min((PET_SIZE-2*PET_MARGIN)/bounds.width,(PET_SIZE-2*PET_MARGIN)/bounds.height)*sizePercent/100;
 const heightOnCanvas=bounds.height*scale;
 const baseline=Math.min(PET_SIZE-4,Math.max(PET_SIZE-PET_MARGIN,Math.ceil(heightOnCanvas)+4));
 return {scale,x:Math.round((PET_SIZE-bounds.width*scale)/2-bounds.left*scale),y:Math.round(baseline-(bounds.bottom+1)*scale)};
}

export function assessPetStyle(pixels,width,height,{backgroundSeparated=false,styleId}={}){
 if(pixels.length!==width*height*4||width<1||height<1)throw new Error('Invalid character pixels.');
 let left=width,top=height,right=-1,bottom=-1,visible=0;
 const colors=new Set(),stride=Math.max(1,Math.floor(width*height/16000));
 for(let i=0;i<width*height;i++){
  const at=i*4;if(pixels[at+3]<=128)continue;
  const x=i%width,y=Math.floor(i/width);left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);visible++;
  if(i%stride===0)colors.add((pixels[at]>>5)<<6|(pixels[at+1]>>5)<<3|(pixels[at+2]>>5));
 }
 if(!visible)return {bounds:null,issues:['No visible character remains. Adjust background removal or choose another image.'],ready:false};
 const bounds={left,top,right,bottom,width:right-left+1,height:bottom-top+1};
 const issues=[];
 if(!backgroundSeparated)issues.push(smoothPet(styleId)?'画面仍包含背景，请先去背。':'画面仍包含背景，请先去背或转为像素角色。');
 if(visible>width*height*.85)issues.push('主体几乎铺满画布，请检查是否还包含场景或纯色背景。');
 if(left===0||top===0||right===width-1||bottom===height-1)issues.push('主体接触画布边缘，请检查耳朵、脚、尾巴和配件是否被裁切。');
 if(Math.max(bounds.width/bounds.height,bounds.height/bounds.width)>2.5)issues.push('角色比例较长或较高，请检查缩小后的细节是否清晰。');
 if(colors.size>90&&!smoothPet(styleId))issues.push('画面颜色变化较多，简化为像素风后更容易保持动画一致。');
 return {bounds,issues,ready:true};
}

export function importPreviewSize(width,height){
 if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||width>8192||height>8192||width*height>32000000)throw new Error('Choose an image under 32 megapixels and 8192 pixels per side.');
 const scale=Math.min(1,1024/Math.max(width,height));return {width:Math.max(1,Math.round(width*scale)),height:Math.max(1,Math.round(height*scale))};
}

// Compare the middle 70% of the foreground color distribution. Pixel positions
// change with the pose, and a few dark eyes or a new prop shouldn't set the tint.
export function foregroundTones(rgba){
 const bins=Array.from({length:3},()=>new Uint32Array(256));
 let count=0;
 for(let i=0;i<rgba.length;i+=4){
  if(rgba[i+3]<240)continue;
  count++;
  for(let c=0;c<3;c++)bins[c][rgba[i+c]]++;
 }
 if(!count)return null;
 return bins.map(histogram=>{
  const tones=[];let level=0,total=histogram[0];
  for(let n=3;n<=17;n++){
   while(total<count*n/20)total+=histogram[++level];
   tones.push(level);
  }
  return tones;
 });
}

// Estimate a modest, uniform channel shift. Skip ambiguous matches instead
// of stretching the contrast or mapping every pixel to a palette swatch.
export function frameColorShift(reference,frame){
 if(!reference||!frame)return [0,0,0];
 const shifts=reference.map((tones,c)=>tones.map((v,i)=>v-frame[c][i]).sort((a,b)=>a-b));
 const middle=shifts.map(values=>values[7]);
 if(shifts.some((values,c)=>values.filter(v=>Math.abs(v-middle[c])<=12).length<8))return [0,0,0];
 const factor=Math.min(1,40/Math.max(1,...middle.map(Math.abs)));
 return middle.map(v=>Math.round(v*factor)||0);
}

export function matchFrameColors(rgba,shift,strength){
 const out=new Uint8ClampedArray(rgba);
 // Roll off at black and white to preserve dark outlines and bright highlights.
 const tables=shift.map(delta=>Uint8ClampedArray.from({length:256},(_,v)=>
  v+delta*strength/100*Math.min(1,v/48,(255-v)/48)));
 for(let i=0;i<out.length;i+=4){
  if(!out[i+3])continue;
  for(let c=0;c<3;c++)out[i+c]=tables[c][out[i+c]];
 }
 return out;
}
