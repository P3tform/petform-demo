import {validateModelFiles} from './model-files.mjs';
import {clamp,sampleDrop} from './physics.mjs';
const $=id=>document.getElementById(id),status=$('message'),state=$('state'),canvas=$('live2d-canvas');
const WIDTH=720,HEIGHT=500,FLOOR=455;
const setMessage=t=>{status.textContent=String(t)};
const errorText=e=>e instanceof Error?e.message:String(e);
const local=['localhost','127.0.0.1','[::1]','::1'].includes(location.hostname);
let app=null,root=null,model=null,packageInfo=null,loadToken=0,drop=null,drag=null,loading=false,focused=false,modelWidth=0,maxLift=0;
const asButtons=['drop','reset','drop-height','landing-select'];
function enabled(value){for(const id of asButtons)$(id).disabled=!value;for(const id of ['motion-select','play-motion'])$(id).disabled=!value||!packageInfo?.motions.length;for(const id of ['expression-select','play-expression'])$(id).disabled=!value||!packageInfo?.expressions.length;}
function loadScript(path){return new Promise((resolve,reject)=>{const s=document.createElement('script');s.src=path;s.onload=()=>resolve();s.onerror=()=>{s.remove();reject(new Error('Missing local '+path+' · See setup steps in live2d/README.md.'));};document.head.append(s);});}
async function startRuntime(){
  if(app)return;
  if(!local){setMessage('Development only: check out experiment/live2d and serve on localhost. No licensed runtime is published on Pages.');return;}
  $('start-runtime').disabled=true;setMessage('Loading local runtime…');
  try{
    if(!globalThis.PIXI)await loadScript('./vendor/pixi.min.js');
    if(!globalThis.Live2DCubismCore)await loadScript('./vendor/live2dcubismcore.min.js');
    if(!globalThis.PIXI?.live2d?.Live2DModel)await loadScript('./vendor/cubism4.min.js');
    if(!globalThis.PIXI?.live2d?.Live2DModel||!globalThis.Live2DCubismCore)throw new Error('Cubism runtime did not initialize.');
    if(PIXI.live2d.config)PIXI.live2d.config.sound=false;
    PIXI.live2d.Live2DModel.registerTicker(PIXI.Ticker);
    app=new PIXI.Application({view:canvas,width:WIDTH,height:HEIGHT,backgroundAlpha:0,antialias:true,autoDensity:true,resolution:Math.min(devicePixelRatio||1,2)});
    root=new PIXI.Container();root.position.set(WIDTH/2,FLOOR);app.stage.addChild(root);app.ticker.add(tick);
    $('model-folder').disabled=false;$('runtime-badge').textContent='CUBISM READY';state.textContent='Ready · select model';setMessage('Runtime ready. Choose a trusted Cubism model folder. Files remain local.');
  }catch(e){setMessage(errorText(e));$('start-runtime').disabled=false;}
}
function addOptions(id,values,defaultLabel){const el=$(id);el.replaceChildren();if(defaultLabel){const o=document.createElement('option');o.value='';o.textContent=defaultLabel;el.append(o)}values.forEach((entry,index)=>{let o=document.createElement('option');o.value=String(index);o.textContent=entry.label||entry.name;el.append(o)});}
function positionModel(){root.position.set(WIDTH/2,FLOOR);root.scale.set(1);drop=null;drag=null;}
function disposeModel(next){if(!next)return;next.parent?.removeChild(next);next.destroy({children:true,texture:true,baseTexture:true});}
async function importModel(files){
 if(!app||!files.length)return;
 const token=++loadToken;loading=true;$('model-folder').disabled=true;enabled(false);setMessage('Checking model…');
 let next=null;
 const fileMap=PIXI.live2d.FileLoader?.filesMap,oldUrls=new Set(Object.keys(fileMap||{}));
 try{
  const info=await validateModelFiles(files);
  setMessage('Opening local model…');
  next=await PIXI.live2d.Live2DModel.from(info.files,{autoInteract:false,autoUpdate:true});
  if(token!==loadToken){disposeModel(next);return;}
  next.anchor.set(.5,1);
  const w=next.width,h=next.height;if(!(w>0&&h>0&&Number.isFinite(w)&&Number.isFinite(h)))throw new Error('Invalid model bounds.');
  const factor=Math.min(280/h,WIDTH*.68/w);
  next.scale.set(factor);
  if(model)disposeModel(model);
  model=next;next=null;packageInfo=info;root.addChild(model);modelWidth=w*factor;maxLift=Math.max(20,Math.min(220,Math.floor((FLOOR-h*factor-12)/10)*10));$('drop-height').max=String(maxLift);$('drop-height').value=String(Math.min(maxLift,120));positionModel();
  addOptions('motion-select',info.motions,info.motions.length?'':'No authored motions');
  addOptions('expression-select',info.expressions,info.expressions.length?'':'No expressions');
  addOptions('landing-select',info.motions,'None · host squash only');
  const landing=info.motions.findIndex(m=>/land|impact|fall|drop/i.test(m.group));if(landing>=0)$('landing-select').value=String(landing);
  $('empty').hidden=true;state.textContent=info.name+' · idle';setMessage('Loaded '+info.name+' · '+info.motions.length+' motions, '+info.expressions.length+' expressions. No files uploaded.');
 }catch(e){if(next)disposeModel(next);if(fileMap)for(const url of Object.keys(fileMap)){if(!oldUrls.has(url)){URL.revokeObjectURL(url);for(const asset of Object.values(fileMap[url]||{}))URL.revokeObjectURL(asset);delete fileMap[url];}}setMessage(errorText(e));}
 finally{if(token===loadToken){loading=false;$('model-folder').disabled=false;enabled(!!model);$('model-folder').value='';}}
}
async function motion(index,announce=true){if(!model||!packageInfo||index==='')return;const entry=packageInfo.motions[Number(index)];if(!entry)return;try{const played=await model.motion(entry.group,entry.index,3);if(announce)setMessage(played?'Playing '+entry.label:'Motion unavailable: '+entry.label);}catch(e){if(announce)setMessage(errorText(e));}}
async function expression(index){if(!model||!packageInfo||index==='')return;const entry=packageInfo.expressions[Number(index)];if(!entry)return;try{const ok=await model.expression(entry.index);setMessage(ok?'Expression: '+entry.name:'Expression unavailable.');}catch(e){setMessage(errorText(e));}}
function beginDrop(height){if(!model||loading)return;height=clamp(height,0,maxLift);drag=null;drop={height,start:performance.now(),landed:false};root.y=FLOOR-height;root.scale.set(1);}
function tick(){if(!model||!drop)return;const sample=sampleDrop(drop.height,(performance.now()-drop.start)/1000);root.y=FLOOR-sample.height;root.scale.set(1+sample.squash*.4,1-sample.squash);
 if(!drop.landed&&sample.phase!=='airborne'){drop.landed=true;void motion($('landing-select').value,false);}
 state.textContent=packageInfo.name+' · '+sample.phase;
 if(sample.phase==='idle'){drop=null;root.scale.set(1);root.y=FLOOR;}
}
function point(e){const b=canvas.getBoundingClientRect();return {x:(e.clientX-b.left)*WIDTH/b.width,y:(e.clientY-b.top)*HEIGHT/b.height};}
canvas.addEventListener('pointerdown',e=>{
 if(!model||loading||e.button!==0)return;const p=point(e),bounds=model.getBounds();
 if(p.x<bounds.x||p.x>bounds.x+bounds.width||p.y<bounds.y||p.y>bounds.y+bounds.height)return;
 drop=null;root.scale.set(1);drag={id:e.pointerId,x:p.x,y:p.y,rx:root.x,ry:root.y,moved:false};canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove',e=>{
 if(!model)return;const p=point(e);
 if(drag?.id===e.pointerId){const dx=p.x-drag.x,dy=p.y-drag.y;if(!drag.moved&&Math.hypot(dx,dy)<6)return;drag.moved=true;root.x=clamp(drag.rx+dx,modelWidth/2,WIDTH-modelWidth/2);root.y=clamp(drag.ry+dy,FLOOR-maxLift,FLOOR);state.textContent=packageInfo.name+' · dragging';}
 else if(!drop){model.focus(p.x,p.y);focused=true;}
});
function release(e){if(drag?.id!==e.pointerId)return;const moved=drag.moved;drag=null;if(canvas.hasPointerCapture(e.pointerId))canvas.releasePointerCapture(e.pointerId);if(moved&&root.y<FLOOR-.5)beginDrop(FLOOR-root.y);else if(moved)state.textContent=packageInfo.name+' · idle';else{const tap=packageInfo.motions.findIndex(m=>/tap|touch/i.test(m.group));if(tap>=0)void motion(String(tap));}}
canvas.addEventListener('pointerup',release);canvas.addEventListener('pointercancel',release);canvas.addEventListener('lostpointercapture',release);
canvas.addEventListener('pointerleave',()=>{if(model&&!drag&&!drop&&focused){model.focus(root.x,root.y-model.height*.5);focused=false;}});
$('start-runtime').addEventListener('click',startRuntime);$('model-folder').addEventListener('change',e=>void importModel(e.target.files));
$('play-motion').addEventListener('click',()=>void motion($('motion-select').value));$('play-expression').addEventListener('click',()=>void expression($('expression-select').value));
$('drop').addEventListener('click',()=>beginDrop(Number($('drop-height').value)));$('reset').addEventListener('click',()=>{if(model){positionModel();state.textContent=packageInfo.name+' · idle';}});
if(!local){$('start-runtime').disabled=true;setMessage('Local development only. Check out experiment/live2d and follow live2d/README.md.');}
window.addEventListener('pagehide',()=>{loadToken++;if(app){disposeModel(model);app.destroy(false,{children:true});app=null;}},{once:true});

window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
