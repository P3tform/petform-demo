// Browsing/playback/saving stay available. Mutations share one visible busy policy.
const selector=[
 '#new-pet','#import-project','#provider-settings','#check-ai','#download-desktop',
 '#open-character-history','#replace-image','#refine-character','#upload-image','#generate-character','#approve-reference','[data-restore]',
 '#new-action','#idle-group','#combine-actions','#duplicate-action','#restore-action','[data-delete-action]',
 '#build-motion','#generate-ai','#recover-ai','#import-frames','#preview-celebration',
 '#compare','.sidebar-bottom a','#undo-animation','#approve-action','[data-replace-frame]','[data-endpoint]',
 '[data-trigger]','[data-play-mode]',
 '.key-pose-control button','.keyframe-track button','main input','main textarea','main select:not(#speed)',
 '#frame-left','#frame-right','#frame-repeat','#frame-remove','#frame-repair','#frame-original','#frame-reuse'
].join(',');
export function createGenerationWorkspace(document){
 let active=false,cancel=null;
 const previous=new Map();
 const get=id=>document.querySelector('#'+id);
 function restore(){
  for(const [node,state] of previous){
   if(!node.isConnected)continue;
   if('disabled' in node)node.disabled=state.disabled;
   if(state.ariaDisabled===null)node.removeAttribute('aria-disabled');else node.setAttribute('aria-disabled',state.ariaDisabled);
   if(state.title===null)node.removeAttribute('title');else node.setAttribute('title',state.title);
   if(state.description===null)node.removeAttribute('aria-describedby');else node.setAttribute('aria-describedby',state.description);
   node.removeAttribute('data-generation-blocked');
  }
  previous.clear();
 }
 function sync(){
  restore();
  if(!active)return;
  for(const node of document.querySelectorAll(selector)){
   previous.set(node,{disabled:node.disabled,ariaDisabled:node.getAttribute('aria-disabled'),title:node.getAttribute('title'),description:node.getAttribute('aria-describedby')});
   if('disabled' in node)node.disabled=true;node.setAttribute('aria-disabled','true');node.setAttribute('data-generation-blocked','');
   node.setAttribute('title','正在生成；取消或完成后即可编辑。');
   node.setAttribute('aria-describedby',[node.getAttribute('aria-describedby'),'generation-workspace-message'].filter(Boolean).join(' '));
  }
 }
 document.addEventListener('click',event=>{if(active&&event.target.closest?.('[data-generation-blocked]')){event.preventDefault();event.stopImmediatePropagation()}},true);
 // Native disabled controls prevent ordinary activation; these cover rename shortcuts.
 const guardRename=event=>{
  if(active&&event.target.closest?.('[data-action]')&&(event.type==='dblclick'||event.key==='F2')){
   event.preventDefault();event.stopImmediatePropagation();
  }
 };
 document.addEventListener('dblclick',guardRename,true);document.addEventListener('keydown',guardRename,true);
 return {
  restore,sync,
  start(onCancel){
   active=true;cancel=onCancel;
   const message=get('generation-workspace-message');if(message)message.textContent='正在生成：可以浏览、播放和保存。编辑与新任务将在完成或取消后恢复。';
   const notice=get('generation-workspace-notice');if(notice)notice.hidden=false;
   const stop=get('cancel-generation-inline');if(stop){stop.disabled=false;stop.onclick=()=>{stop.disabled=true;cancel?.()}}
   const progress=get('show-generation-inline');if(progress){progress.disabled=false;progress.onclick=()=>get('generation-status')?.click()}
   sync();
  },
  settling(){
   if(!active)return;
   const message=get('generation-workspace-message');if(message)message.textContent='正在结束本次操作，即将恢复编辑。';
   cancel=null;for(const id of ['cancel-generation-inline','show-generation-inline']){const node=get(id);if(node){node.disabled=true;node.onclick=null}}
  },
  finish(){
   const wasActive=active;active=false;cancel=null;restore();
   const notice=get('generation-workspace-notice');if(notice)notice.hidden=true;
   for(const id of ['cancel-generation-inline','show-generation-inline']){const node=get(id);if(node)node.onclick=null}
   return wasActive;
  }
 };
}
