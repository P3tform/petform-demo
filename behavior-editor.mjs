import {openMotionDialog,closeMotionDialog} from './contextual-workspace.mjs';
import {petBehavior,cleanBanks,MOMENTS,SIDES} from './pet-behavior.mjs';
import {bindPetGestures} from './pet-gestures.mjs';

const labels={left:'左',right:'右',top:'上',bottom:'下'};
function shell(title,type,markup){
 const dialog=document.createElement('dialog');
 dialog.className='pf-dialog-layout behavior-editor '+type;
 dialog.setAttribute('aria-labelledby','behavior-title');
 dialog.innerHTML=`<header class="dialog-head"><h2 id="behavior-title">${title}</h2><button class="dialog-close" aria-label="关闭">×</button></header>
  <div class="dialog-scroll">${markup}</div>
  <footer class="dialog-actions"><span role="status"></span><button class="button button-outline" data-cancel>取消</button><button class="button button-olive" data-save>保存设置</button></footer>`;
 const find=s=>dialog.querySelector(s);
 const close=()=>closeMotionDialog(dialog);
 find('.dialog-close').onclick=find('[data-cancel]').onclick=close;
 dialog.onclose=()=>dialog.remove();
 return {dialog,find,close,save:find('[data-save]'),status:find('[role=status]')};
}

export function openEdgeEditor(project,apply){
 const edge=petBehavior(project.behavior).edge;
 const {dialog,find,close,save,status}=shell('屏幕边缘 · Screen edges','edge-editor',`
  <div class="edge-sample"><span>拖到边缘试一试</span><button aria-label="拖动宠物测试贴边"><img draggable="false" alt=""></button></div>
  <div class="edge-fields">
   <label>松开时<select id="edge-mode"><option value="off">自由移动</option><option value="snap">贴边 · 保持可见</option><option value="peek">藏在边缘 · 探头</option></select></label>
   <fieldset><legend>生效边缘</legend>${SIDES.map(side=>`<label><input data-side="${side}" type="checkbox">${labels[side]}</label>`).join('')}</fieldset>
   <label>露出比例<input id="edge-visible" type="range" min="35" max="85"><output></output></label>
   <label><input id="edge-hover" type="checkbox"> 鼠标靠近时探头</label>
  </div>
  <p>点击贴边的宠物，或把它拖回来。开启专注也会让它返回。</p>`);
 const mode=find('#edge-mode'),visible=find('#edge-visible'),hover=find('#edge-hover');
 const stage=find('.edge-sample'),pet=find('.edge-sample button');
 find('img').src=project.reference.image;
 mode.value=edge.mode;visible.value=edge.visible;hover.checked=edge.hover;
 const boxes=[...dialog.querySelectorAll('[data-side]')];
 for(const b of boxes)b.checked=edge.sides.includes(b.dataset.side);
 let gestures;
 const bounds=()=>({minX:-pet.offsetLeft,minY:-pet.offsetTop,maxX:stage.clientWidth-pet.offsetLeft-pet.offsetWidth,maxY:stage.clientHeight-pet.offsetTop-pet.offsetHeight});
 function update(){
  edge.mode=mode.value;edge.visible=+visible.value;edge.hover=hover.checked;edge.sides=boxes.filter(b=>b.checked).map(b=>b.dataset.side);
  find('output').textContent=edge.visible+'%';
  find('fieldset').disabled=edge.mode==='off';
  visible.disabled=hover.disabled=edge.mode!=='peek';
  save.disabled=edge.mode!=='off'&&!edge.sides.length;
  status.textContent=save.disabled?'请选择至少一条边。':'';
  gestures?.();delete pet.dataset.edge;pet.style.transform='';
  gestures=bindPetGestures(pet,{start(){},finish(){},click(){},edge,dragBounds:bounds,edgeBounds:bounds});
 }
 dialog.oninput=update;
 dialog.addEventListener('close',()=>gestures?.());
 save.onclick=async()=>{await close();apply({edge})};
 document.body.append(dialog);openMotionDialog(dialog);update();
}

export function openDialogueEditor(project,apply){
 const draft=petBehavior(project.behavior).dialogue;
 const {dialog,find,close,save,status}=shell('宠物台词 · Dialogue','dialogue-editor',`
  <label class="voice-description">性格、语气与习惯<textarea id="voice-description" rows="3" maxlength="600" placeholder="一只慢吞吞的小水獭，喜欢给贝壳取名字。说话轻声细语，偶尔开个小玩笑。"></textarea></label>
  <div class="voice-row"><label><input id="dialogue-enabled" type="checkbox"> 显示台词</label>
   <label>待机闲聊<select id="dialogue-interval"><option value="0">关闭</option><option value="30">30 秒</option><option value="60">1 分钟</option><option value="180">3 分钟</option><option value="300">5 分钟</option></select></label></div>
  <p class="fine-print">每行一句，每组最多 10 句，每句最多 48 个字。保存后可在试玩中查看。</p>
  <div class="dialogue-banks"></div>`);
 const desc=find('#voice-description');
 const enabled=find('#dialogue-enabled'),interval=find('#dialogue-interval');
 enabled.checked=draft.enabled;interval.value=String(draft.interval);desc.value=draft.description;
 const fields={};
 for(const [key,label] of Object.entries(MOMENTS)){
  const row=document.createElement('label'),input=document.createElement('textarea');
  input.rows=3;input.dataset.bank=key;input.value=draft.banks[key].join('\n');input.placeholder='每行一句';
  fields[key]=input;row.append(label,input);find('.dialogue-banks').append(row);
 }
 const read=()=>Object.fromEntries(Object.entries(fields).map(([k,input])=>[k,input.value.split(/\r?\n/)]));
 save.onclick=async()=>{
  try{
   const dialogue={description:desc.value.trim(),enabled:enabled.checked,interval:+interval.value,banks:cleanBanks(read())};
   await close();apply({dialogue});
  }catch(e){status.textContent=e.message}
 };
 document.body.append(dialog);openMotionDialog(dialog);
}
