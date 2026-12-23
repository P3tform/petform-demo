import test from 'node:test';
import assert from 'node:assert/strict';
const flush=()=>new Promise(r=>setTimeout(r,0));
test('local lab starts, imports a package, invokes authored motion/expression, then drops and resets through the host',async()=>{
 const els=new Map();
 function el(id){
  if(els.has(id))return els.get(id);
  const obj={id,value:'',disabled:false,hidden:false,textContent:'',listeners:{},children:[],
   addEventListener(k,fn){this.listeners[k]=fn},append(x){this.children.push(x);if(this.children.length===1)this.value=x.value},
   replaceChildren(){this.children=[];this.value=''},getBoundingClientRect(){return{left:0,top:0,width:720,height:500}},
   containsPoint(){return true},setPointerCapture(){},hasPointerCapture(){return false},releasePointerCapture(){}};
  els.set(id,obj);return obj
 }
 globalThis.document={getElementById:el,createElement:tag=>el(tag+Math.random()),head:{append(){throw new Error('Unexpected script load')}}};
 globalThis.location={hostname:'127.0.0.1',reload(){}};globalThis.window={addEventListener(){}};
 globalThis.devicePixelRatio=1;globalThis.Live2DCubismCore={};
 const point=()=>({x:0,y:0,set(x,y=x){this.x=x;this.y=y}});
 let root,tick,called=[];
 const model={width:200,height:300,anchor:point(),scale:point(),focus(){},getBounds(){return{x:250,y:175,width:220,height:280}},motion:async(...a)=>{called.push(['motion',...a]);return true},expression:async(...a)=>{called.push(['expression',...a]);return true},destroy(){}};
 globalThis.PIXI={Ticker:class{},live2d:{config:{},Live2DModel:{registerTicker(){},async from(files){assert.ok(files.every(f=>f instanceof File));return model}}},Application:class{constructor(){this.stage={addChild(){}};this.ticker={add(fn){tick=fn}}}},Container:class{constructor(){root=this;this.position=point();this.scale=point();this.x=360;this.y=455}addChild(v){v.parent=this}removeChild(){}}};
 // Import uses the actual application module; WebGL/native Core are mocked at the boundary.
 await import('../lab.mjs?integration');
 await el('start-runtime').listeners.click();assert.equal(el('runtime-badge').textContent,'CUBISM READY');
 const file=(name,data)=>{let f=new File([data],name);Object.defineProperty(f,'webkitRelativePath',{value:'pet/'+name});return f;};
 const files=[file('pet.model3.json',JSON.stringify({Version:3,FileReferences:{Moc:'pet.moc3',Textures:['pet.png'],Motions:{Landing:[{File:'land.motion3.json'}]},Expressions:[{Name:'Smile',File:'smile.exp3.json'}]}})),file('pet.moc3','MOC3file'),file('pet.png','texture'),file('land.motion3.json','{}'),file('smile.exp3.json','{}')];
 el('model-folder').listeners.change({target:{files}});await flush();await flush();assert.equal(el('empty').hidden,true);assert.equal(el('drop').disabled,false);assert.equal(el('landing-select').value,'0');
 el('motion-select').value='0';el('play-motion').listeners.click();await flush();assert.deepEqual(called[0],['motion','Landing',0,3]);
 el('expression-select').value='0';el('play-expression').listeners.click();await flush();assert.deepEqual(called[1],['expression',0]);
 // Drop from the slider and let real physics advance into impact/landing.
 el('drop-height').value='40';el('drop').listeners.click();assert.equal(root.y,415);tick();assert.ok(root.y<455);
 await new Promise(r=>setTimeout(r,330));tick();await flush();assert.equal(root.y,455);assert.equal(called.filter(x=>x[0]==='motion').length,2);
 tick();await flush();assert.equal(called.filter(x=>x[0]==='motion').length,2);
 el('reset').listeners.click();assert.equal(root.scale.x,1);assert.match(el('state').textContent,/idle/);
});
