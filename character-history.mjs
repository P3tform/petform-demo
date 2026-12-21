import {DEFAULT_STYLE} from './style-baseline.mjs';
import {validateProject} from './core.mjs';
import {openMotionDialog,closeMotionDialog} from './contextual-workspace.mjs';

// A separate, transactional save slot for large projects. Keep the entire
// editable project (including drafts and versions) independent of the gallery.
export async function largeProjectSlot(key,serialized){
 const db=await new Promise((resolve,reject)=>{
  const request=indexedDB.open('petform.large-projects',1);
  request.onupgradeneeded=()=>request.result.createObjectStore('projects');
  request.onsuccess=()=>resolve(request.result);
  request.onerror=()=>reject(request.error);
 });
 try{
  return await new Promise((resolve,reject)=>{
   const tx=db.transaction('projects',serialized===undefined?'readonly':'readwrite');
   const store=tx.objectStore('projects');
   const request=serialized===undefined?store.get(key):store.put(serialized,key);
   tx.oncomplete=()=>resolve(request.result);
   tx.onabort=()=>reject(tx.error);
  });
 }finally{db.close()}
}

export const HISTORY_KINDS={generated:'AI 生成',style:'风格副本',cutout:'AI 去背',saved:'已保存角色',legacy:'旧版本'};

// Keep artwork outside the small localStorage project budget. No automatic eviction.
export function createCharacterHistoryStore({indexedDB=globalThis.indexedDB,crypto=globalThis.crypto}={}){
 let connection;
 function database(){
  if(!connection)connection=new Promise((resolve,reject)=>{
   if(!indexedDB){reject(new Error('浏览器不支持本地生成历史。'));return}
   const request=indexedDB.open('petform.character-history',1);
   request.onupgradeneeded=()=>{const store=request.result.createObjectStore('characters',{keyPath:'id'});store.createIndex('createdAt','createdAt')};
   request.onsuccess=()=>{const db=request.result;db.onversionchange=()=>{db.close();connection=null};resolve(db)};
   request.onerror=()=>reject(request.error);
   request.onblocked=()=>reject(new Error('请关闭其他 Petform 标签页后重试。'));
  }).catch(error=>{connection=null;throw error});
  return connection;
 }
 async function remember(value,kind='saved'){
  if(value.reference.empty)return;
  // Capture before awaiting: the editor may move on while IndexedDB is opening.
  const project=validateProject(structuredClone(value));
  const namespace=project.copyId||(project.styleId===DEFAULT_STYLE?'':project.styleId);
  const key=namespace?namespace+':'+project.reference.image:project.reference.image;
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key));
  const id=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
  const db=await database();
  return new Promise((resolve,reject)=>{
   const tx=db.transaction('characters','readwrite'),store=tx.objectStore('characters');
   const request=store.get(id);
   request.onsuccess=()=>{
    const old=request.result,now=new Date().toISOString();
    if(old&&kind==='legacy')return;
    store.put({id,kind:kind==='saved'||kind==='legacy'?old?.kind||kind:kind,createdAt:old?.createdAt||now,updatedAt:now,prompt:kind==='generated'?project.characterPrompt:old?.prompt||project.characterPrompt||project.reference.styleNotes,project});
   };
   tx.oncomplete=()=>resolve(id);tx.onabort=()=>reject(tx.error||new Error('历史保存失败。'));
  });
 }
 async function list(offset=0,limit=24){
  const db=await database();
  return new Promise((resolve,reject)=>{
   const tx=db.transaction('characters','readonly'),store=tx.objectStore('characters'),items=[];
   const count=store.count(),cursor=store.index('createdAt').openCursor(null,'prev');let skipped=0;
   cursor.onsuccess=()=>{const item=cursor.result;if(!item||items.length>=limit)return;if(skipped++>=offset)items.push(item.value);item.continue()};
   tx.oncomplete=()=>resolve({items,total:count.result});tx.onabort=()=>reject(tx.error||new Error('无法读取生成历史。'));
  });
 }
 return {remember,list};
}

const node=(tag,className,text)=>{const element=document.createElement(tag);element.className=className;if(text!==undefined)element.textContent=text;return element};
const button=(text,handler)=>{const element=node('button','button button-outline',text);element.type='button';element.onclick=handler;return element};
const preview=(image,label,styleId)=>{const figure=node('figure','history-preview');figure.dataset.petStyle=styleId||'pixel-classic';figure.append(node('figcaption','field-label',label));if(image){const img=node('img','');img.src=image;img.alt=label;figure.append(img)}else figure.append(node('p','muted','尚无角色'));return figure};

export async function openCharacterHistory({store,current,restore,download,prepare}){
 const dialog=node('dialog','pf-dialog-layout character-history-dialog');dialog.id='character-history-dialog';dialog.setAttribute('aria-labelledby','character-history-title');
 const head=node('div','dialog-head'),title=node('h2','','生成历史 · History');title.id='character-history-title';
 const close=button('×',()=>closeMotionDialog(dialog));close.className='icon-button dialog-close';close.setAttribute('aria-label','关闭生成历史');
 head.append(title,close);
 const body=node('div','dialog-scroll'),note=node('p','fine-print','此浏览器、此地址下的角色记录。包含生成、修订及已保留的旧角色；新建宠物不会清除历史。重要作品请下载备份。');
 const status=node('p','fine-print','正在读取历史……');status.setAttribute('role','status');
 const comparison=node('section','history-comparison'),grid=node('div','history-grid'),pager=node('div','history-pager');
 grid.setAttribute('aria-label','选择历史角色');
 body.append(note,status,comparison,grid,pager);dialog.append(head,body);document.body.append(dialog);
 dialog.addEventListener('close',()=>dialog.remove(),{once:true});openMotionDialog(dialog);
 let offset=0,selected=null,restoring=false;
 function select(entry){
  selected=entry;
  for(const item of grid.children)item.setAttribute('aria-pressed',String(item.dataset.historyId===entry.id));
  comparison.replaceChildren();
  const pictures=node('div','history-pictures');pictures.append(preview(current.reference.empty?null:current.reference.image,'当前画布 · Current',current.styleId),preview(entry.project.reference.image,'历史角色 · Selected',entry.project.styleId));
  const details=node('div','history-details');details.append(node('h3','',entry.project.name),node('p','fine-print',(HISTORY_KINDS[entry.kind]||'已保存角色')+' · '+new Date(entry.createdAt).toLocaleString()),node('p','history-prompt',entry.prompt||entry.project.characterPrompt||entry.project.reference.styleNotes||'未记录描述'));
  const frames=Object.values(entry.project.actions).filter(action=>action.frames.length).length;
  details.append(node('p','fine-print','此记录包含 '+frames+' 个动画。使用后将恢复该角色与对应动画；当前作品会先保存到历史。'));
  const controls=node('div','history-controls');
  const use=button('使用此版本 · Use version',async()=>{
   if(restoring)return;restoring=true;use.disabled=true;status.textContent='正在保留当前作品并恢复所选版本……';
   try{await restore(entry);await closeMotionDialog(dialog)}catch(error){status.textContent='未恢复：'+error.message}finally{restoring=false;use.disabled=false}
  });use.classList.add('button-olive');
  controls.append(use,button('下载备份 · Download',()=>download(entry.project)));
  details.append(controls);comparison.append(pictures,details);
 }
 async function load(){
  const result=await store.list(offset);
  if(!dialog.isConnected)return;
  grid.replaceChildren();pager.replaceChildren();status.textContent=result.total?'共 '+result.total+' 个角色版本':'还没有生成记录。生成或导入角色后，它们会显示在这里。';
  for(const entry of result.items){
   const card=button('',()=>{if(!restoring)select(entry)});card.className='history-card';card.dataset.historyId=entry.id;card.dataset.petStyle=entry.project.styleId||'pixel-classic';card.setAttribute('aria-label','预览 '+entry.project.name+' · '+(HISTORY_KINDS[entry.kind]||'角色'));card.setAttribute('aria-pressed','false');
   const img=node('img','');img.src=entry.project.reference.image;img.alt='';img.loading='lazy';card.append(img,node('b','',entry.project.name),node('small','',HISTORY_KINDS[entry.kind]||'角色'));grid.append(card);
  }
  if(result.items.length)select(result.items.find(entry=>entry.id===selected?.id)||result.items[0]);else comparison.replaceChildren();
  const turn=async direction=>{if(restoring)return;offset+=direction*24;try{await load()}catch(error){status.textContent='无法读取历史：'+error.message}};
  const previous=button('上一页',()=>turn(-1)),next=button('下一页',()=>turn(1));previous.disabled=offset===0;next.disabled=offset+24>=result.total;
  if(result.total>24)pager.append(previous,node('span','',Math.floor(offset/24)+1+' / '+Math.ceil(result.total/24)),next);
 }
 try{await prepare();await load()}catch(error){status.textContent='生成历史暂不可用：'+error.message+' 当前画布仍保留，可使用「导出」下载项目备份。';body.append(button('重试 · Retry',async()=>{try{await prepare();await load()}catch(error){status.textContent='生成历史暂不可用：'+error.message}}))}
}
