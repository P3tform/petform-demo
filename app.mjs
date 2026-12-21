import {petBehavior,pickLine} from './pet-behavior.mjs';
import {openEdgeEditor,openDialogueEditor} from './behavior-editor.mjs';
import {largeProjectSlot,createCharacterHistoryStore,openCharacterHistory} from './character-history.mjs';
import {createGenerationWorkspace} from './generation-workspace.mjs';
import {playPixelCelebration} from './generation-celebration.mjs';
import {mountTabletop} from './tabletop.mjs';
import {organizeStudio} from './studio-workspace.mjs';
import {organizeContextualWorkspace,openPosePicker,openIdleGroup,openCombine,createAnimationTabTransition,animateUI,openMotionDialog,closeMotionDialog,animateTabSelection,compactActionLabel,revealItem,createFrameWheelHandler} from './contextual-workspace.mjs';
import {openProjectBatch,openBatchCutout,openStabilization,openFrameWand,openFrameColors,openFrameTransform,mountCanvasAlignment,isFrameUndoShortcut,bindFrameReorder} from './animation-review.mjs';
import {bindPetGestures} from './pet-gestures.mjs';
import {POSE_COUNTS,poseGrid,gridCells,opaqueBounds,alignmentBounds,alignmentTransform,measurePose,settledReturnTransform,drawAlignedPose,requirePoseCellSeparation} from './sprite-sheet.mjs';
import {openPoseRevision,replaceSelectedPose} from './pose-revision.mjs';
import {openProviderSettings,provider,generate,cancelGeneration} from './provider-ui.mjs';
import {removeBackground,prepareGeneratedPixels} from './background.mjs';
import {demoPNG,demoFrames} from './pixel-art.mjs';
import {approvedBatchGroups,reviewedBatchChanges,batchEditableFrames,uiMessage,TRIGGERS,defaultTrigger,idleMotion,resolveDefaultIdle,chooseTriggeredAction,combineActions,setIdleGroup,ACTIONS,LABELS,emptyActions,restyledCopy,versionSnapshot,replaceReference,validateProject,exportableAction,actionIds,actionLabel,newAction,framesFromPoses,setEndpoint,motionGuideFrames,interiorSlots,timelineSlots,setTimelineSlots,resizeSlots,lockedFrame,editFrames,nextFrame,frameDuration,framePhase,MAX_FRAMES,MAX_ACTIONS,truncateText} from './core.mjs';
import {DEFAULT_STYLE,MATCH_UPLOAD,STYLE_NAMES,smoothPet,PET_SIZE,fitPetBounds,assessPetStyle,importPreviewSize} from './style-baseline.mjs';
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const KEY='petform.public-mochi-demo.v1';
let lastSheet=null;
const LARGE_SAVE='{"format":"petform-large-project-v1"}';
let saveAttempt=0,editRevision=0;
const characterHistory=createCharacterHistoryStore();
let historyWrites=Promise.resolve();
const generationWorkspace=createGenerationWorkspace(document);
let stopCompletionCelebration=()=>{};
let page='character', action='idle', frame=0, playing=false, compare=false, raf=0, lastTick=0, speed=1, dirty=false, toastTimer, taskBusy=false;
let previewRelease=false,playbackSession=null;
let onionVisible=false,alignmentCleanup=null,tabTransition=null;
const generationWarnings=new WeakMap();
const alignmentTargets=new WeakMap();
const actionUndo=new Map();
const playgroundUndo=new WeakMap();
let disposeTabletop=null;
const deletedActions=[];
let gestureCleanup=null,idleRotationTimer=0,lastIdleAction='idle';
let playState='idle', quiet=false, focusUntil=0, playgroundTimer=0;
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const canvas=(w=320,h=320)=>Object.assign(document.createElement('canvas'),{width:w,height:h});
function demo(){return demoPNG()}

function sampleProject(){return {format:'petform-project',schemaVersion:2,styleId:DEFAULT_STYLE,name:'Mochi',characterPrompt:'',reference:{image:demo(),approved:true,version:1,styleNotes:''},actions:Object.fromEntries(ACTIONS.map(id=>[id,{...newAction(id),frames:[demo(),...demoFrames(id).slice(1,7),demo()],approved:true,referenceVersion:1,source:"motion-study",loopEnd:7,holds:Array(8).fill(1)}])),history:[],updatedAt:null};
}
let project=sampleProject();
let loadError='';
try{const saved=localStorage.getItem(KEY);if(saved){const raw=JSON.parse(saved===LARGE_SAVE?await largeProjectSlot(KEY):saved);const restored=validateProject(raw);await decodeProjectImages(restored);project=restored;project.history=(Array.isArray(raw.history)?raw.history:[]).slice(0,3).filter(h=>{try{validateProject({...raw,...h,history:[]});return true}catch{return false}})}}catch{loadError='无法读取已保存的项目，浏览器中的原有数据未被覆盖。'}
const phaseLabel=(a,i)=>({Play:'播放 · Play',Enter:'进入 · Enter',Exit:'退出 · Exit',Loop:'循环 · Loop'}[framePhase(a,i)]);
function toast(message){$('#toast').textContent=uiMessage(message);$('#toast').classList.add('visible');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').classList.remove('visible'),4200)}
function markDirty(){editRevision++;dirty=true;$('#save-status').textContent='有未保存的修改'}
function endTask(){
 taskBusy=false;
 generationWorkspace.finish();
 // Local imports also render while busy, without opening the AI workspace.
 if(page==='animation')refreshAnimationPreview();
 syncPrimaryActions();
}
function blockedByTask(){
 if(!taskBusy)return false;
 toast('当前操作仍在进行；可查看进度，或先取消再编辑。');return true;
}
function names(){ $('#side-name').textContent=project.name;$('.project-avatar').textContent=project.name.slice(0,1).toLowerCase()||'m'}
async function save({silent=false}={}){
 const owner=project,attempt=++saveAttempt,revision=editRevision;
 try{
  owner.updatedAt=new Date().toISOString();
  const serialized=JSON.stringify(owner);
  try{localStorage.setItem(KEY,serialized)}
  catch(error){
   if(error.name!=='QuotaExceededError')throw error;
   $('#save-status').textContent='正在保存大项目…';
   // Publish the pointer only after the browser commits the full snapshot.
   await largeProjectSlot(KEY,serialized);
   if(attempt!==saveAttempt||owner!==project)return;
   localStorage.setItem(KEY,LARGE_SAVE);
  }
  if(revision!==editRevision)return;
  dirty=false;$('#save-status').textContent='已保存在此浏览器';
  if(!silent)toast('项目已保存在本地。');
 }catch{
  if(attempt!==saveAttempt||owner!==project)return;
  toast('浏览器存储已满或不可用，请导出 JSON 备份项目。');$('#save-status').textContent='保存失败，请导出 JSON';
 }
}
function rememberCharacter(value,kind='saved'){
 const snapshot=structuredClone(value);
 const write=historyWrites.then(()=>characterHistory.remember(snapshot,kind));
 historyWrites=write.catch(()=>toast('生成历史保存失败；当前画布仍保留。请导出项目备份，稍后打开生成历史重试。'));
 return write;
}
async function showCharacterHistory(){
 if(blockedByTask())return;
 const current=structuredClone(project);
 await openCharacterHistory({store:characterHistory,current,
  prepare:async()=>{
   await historyWrites;
   for(const version of [...(current.history||[])].reverse())await rememberCharacter({...current,...version,copyId:version.copyId,styleId:version.styleId??DEFAULT_STYLE,matteColor:version.matteColor??'auto'},'legacy');
   await rememberCharacter(current);
  },
  download:value=>download(new Blob([JSON.stringify({...value,exportedAt:new Date().toISOString()},null,2)],{type:'application/json'}),(value.name.replace(/[^a-z0-9\u4e00-\u9fff_-]+/gi,'-').slice(0,40)||'petform')+'.petform.json'),
  restore:async entry=>{
   if(blockedByTask())throw new Error('请先完成或取消当前操作。');
   if(!confirm('使用「'+entry.project.name+'」及此版本的动画？当前作品会先保留到生成历史。'))throw new Error('已取消，当前作品未更改。');
   const owner=project;taskBusy=true;
   try{
    const restored=validateProject(structuredClone(entry.project));await decodeProjectImages(restored);
    await rememberCharacter(owner);
    if(owner!==project)throw new Error('当前项目已改变，请重新打开历史。');
    stop();actionUndo.clear();deletedActions.length=0;pendingImport=null;
    project={...restored,history:owner.reference.empty?[]:[versionSnapshot(owner)]};
    action=Object.hasOwn(project.actions,'idle')?'idle':actionIds(project)[0];frame=0;page='character';markDirty();render();save({silent:true});toast('已恢复所选角色与对应动画，原来的作品保留在生成历史。');
   }finally{endTask()}
  }
 });
}
function stop(){tabTransition?.cancel();document.body?.removeAttribute('data-playing');gestureCleanup?.();gestureCleanup=null;clearInterval(idleRotationTimer);playing=false;playbackSession=null;cancelAnimationFrame(raf);clearTimeout(playgroundTimer)}
function go(next){if(project.reference.empty&&next!=='character'){toast('请先上传或生成角色。');return}stop();page=next;frame=0;compare=false;playState='idle';focusUntil=0;render();$('#main').focus({preventScroll:true});void animateUI($('#main'),[{opacity:0,transform:'translateY(14px)'},{opacity:1,transform:'translateY(0)'}],250)}
function intro(n,title,sub){return '<section class="intro"><div><span class="eyebrow">创作空间 · WORKSPACE / '+String(n).padStart(2,'0')+'</span><h1>'+title+'</h1><p>'+sub+'</p></div><div class="step-indicator">'+[1,2,3].map(i=>'<span class="'+(n===i?'current':'')+'"></span>').join('')+'<small>步骤 '+n+' / 3</small></div></section>'}
function referenceMini(){return '<div class="ref-mini"><img src="'+project.reference.image+'" alt="已确认原图 · Original"><div><b>'+esc(project.name)+' · Original</b><small>版本 '+project.reference.version+' · '+(project.reference.approved?'原图已确认':'等待确认')+'</small>'+(project.reference.styleNotes?'<small>保留特征：'+esc(project.reference.styleNotes)+'</small>':'')+'</div></div>'}
function cards(){return '<div class="bottom-cards"><div class="mini-card"><span class="mini-icon">◈</span><div><b>从第一帧开始 · Yours from the first frame</b><p>每个新动作都以确认过的原图为参考。</p></div></div><div class="mini-card"><span class="mini-icon">↺</span><div><b>熟悉的归途 · A familiar way back</b><p>设置动作如何开始、循环和结束。</p></div></div><div class="mini-card"><span class="mini-icon">✳</span><div><b>留一点小个性 · Room for little quirks</b><p>微调细节，留下喜欢的瞬间。</p></div></div></div>'}
function characterPage(){
const r=project.reference;
return intro(1,'创建角色 · Create your character','上传图片，或描述一个新角色。确认形象后，再制作动画。')+
'<div class="work-grid"><section class="panel"><div class="panel-head"><h2>角色原图 · Your original character</h2><span class="pill '+(r.approved?'locked':'pink')+'">'+(r.empty?'○ 尚无角色':r.approved?'✓ 原图已确认':'◌ 等待你确认')+'</span></div><div class="stage" id="drop-zone"><span class="stage-label">原图 · ORIGINAL / V'+String(r.version).padStart(2,'0')+'</span><span class="stage-corner">角色预览 · 320 × 320 PNG</span><div class="stage-inner">'+(r.empty?'<p class="empty-character">从这里创建你的新宠物。<br>上传图片，或描述角色 →</p>':'<img class="pet-image" src="'+r.image+'" alt="'+esc(project.name)+' original character">')+'</div><span class="stage-caption">小生命，从这里开始</span></div><div class="stage-foot"><p><span class="small-circle">✳</span><strong>'+esc(project.name)+'</strong> &nbsp;·&nbsp; '+(r.empty?'添加第一个角色':r.approved?'已确认的原图':'原图等待确认')+'</p><button class="text-button" id="refine-character" '+(r.empty?'disabled':'')+'>调整角色 · Refine</button><button class="text-button" id="replace-image">'+(r.empty?'上传图片 · Upload':'替换图片 · Replace')+'</button></div></section>'+
'<aside class="panel inspector"><h2>认识你的小伙伴 · Meet your little one.</h2><p class="muted">为它起个名字，确认这就是你想要的模样。</p><label class="field"><span class="field-label">角色名称 · Character name</span><input id="pet-name" class="input" maxlength="40" value="'+esc(project.name)+'" placeholder="给你的小伙伴起个名字"></label><label class="field"><span class="field-label">角色风格 · Pet style</span><select id="pet-style" class="input">'+Object.entries(STYLE_NAMES).map(([id,name])=>'<option value="'+id+'">'+name+'</option>').join('')+'</select></label><button id="restyle-pet" class="button button-outline full" hidden>生成风格副本 · Restyle a copy</button><button class="upload-area" id="upload-image"><div class="upload-icon">↥</div><strong>上传角色 · Upload</strong><span>按 Ctrl+V 粘贴 · 支持 PNG、JPEG、WebP · 最大 8 MB</span></button><div class="rule"></div><label class="field"><span class="field-label">角色描述 · Description</span><textarea id="character-prompt" class="input prompt-input" maxlength="1000" placeholder="一只圆圆的小兔子，粉色耳朵，带着好奇的微笑……">'+esc(project.characterPrompt||'')+'</textarea></label><button class="button button-dark full" id="generate-character">生成角色 · Generate</button><button class="button button-outline full" id="open-character-history">生成历史 · History</button><p id="character-ai-status" class="fine-print" role="status">生成后自动放入画布并保存到此浏览器；可随时调整角色。生成会消耗图像服务额度。</p><div class="rule"></div><div class="check-item"><span class="check-icon">↳</span><span>可将原图设为首帧或尾帧，角色参考图会始终保留。</span></div><div class="check-item"><span class="check-icon">◇</span><span>修改会创建新版本，之前的作品保留在版本历史中。</span></div><button class="button button-olive full" id="approve-reference">'+(r.approved?'制作动画 · Animate →':'确认原图 · Approve →')+'</button><p class="fine-print">导入和基础去背在浏览器内完成；AI 生成会将描述发送给已连接的图像服务。</p>'+
(project.history.length?'<div class="rule"></div><span class="field-label">历史版本 · Earlier versions</span>'+project.history.map((h,i)=>'<div class="version-row"><span>原图 v'+h.reference.version+' · '+esc(h.name)+'</span><button data-restore="'+i+'">恢复 · Restore</button></div>').join(''):'')+'</aside></div>'+cards();
}
function animationPage(){
 const a=project.actions[action],has=a.frames.length>0,n=a.frames.length,last=n-1,locked=has&&lockedFrame(a,frame);
 frame=Math.min(frame,Math.max(0,last));
 const modes=[['once','播放一次 · Once'],['loop','持续循环 · Loop'],['state','进入 → 循环 → 退出']];
 const options=Array.from({length:n},(_,i)=>'<option value="'+i+'">'+(i+1)+'</option>').join('');
 const sourceOptions=actionIds(project).flatMap(id=>project.actions[id].frames.map((_,i)=>'<option value="'+id+':'+i+'">'+esc(actionLabel(project,id))+' · '+(i+1)+'</option>')).join('');
 return intro(2,'制作动画 · Make it move','描述动作并生成草稿，播放检查后再调整细节。')+
 '<div class="action-tabs" role="group" aria-label="Animation actions">'+actionIds(project).map(id=>'<button class="action-tab '+(id===action?'active ':'')+(project.actions[id].approved?'reviewed':'')+'" data-action="'+id+'"><span class="action-dot"></span>'+esc(actionLabel(project,id))+'</button>').join('')+'<button class="action-tab" id="new-action">＋ 新动画 · New</button></div>'+
 '<div class="work-grid"><section class="panel"><div class="panel-head"><h2>'+esc(actionLabel(project,action))+' · 动画预览</h2><span class="pill '+(a.approved?'locked':'pink')+'">'+(a.approved?'✓ 已确认':has?'◌ 等待检查':'○ 尚无姿势')+'</span></div>'+
 '<div class="stage" id="animation-stage"><span class="stage-label">'+(has?'动画预览 · ANIMATION':'以原图开始创作')+'</span><span class="stage-corner" id="frame-counter">'+(has?'帧 '+(frame+1)+' / '+n:'参考图 V'+project.reference.version)+'</span><div class="stage-inner" id="animation-pet"><img id="anim-image" class="pet-image" src="'+(has?a.frames[frame]:project.reference.image)+'" alt="Animation preview"></div><span class="stage-caption" id="phase-label">'+(has?phaseLabel(a,frame)+' · '+(a.playback==='state'?'进入一次，循环至松开，再退出':'预览 · Preview'):'同一个角色，更多新动作。')+'</span></div>'+
 '<div class="stage-foot"><div class="playbar"><button class="button button-outline" id="play-animation" data-playback="play" aria-label="播放动画 · Play" '+(!has?'disabled':'')+'>播放 · Play</button><select class="speed" id="speed" aria-label="Playback speed"><option value="0.5">0.5×</option><option value="1">1×</option><option value="1.5">1.5×</option></select><button class="button button-outline" id="preview-exit" '+(!has||a.playback==='once'?'disabled':'')+'>退出动作 · Exit</button></div><button class="text-button" id="compare" '+(!has?'disabled':'')+'>对比原图 · Compare</button></div>'+
 '<div class="timeline"><div class="timeline-header"><b>逐帧动作 · Timeline</b><span>'+n+' 帧 · '+Number(a.lockStart+ a.lockEnd)+' 帧锁定</span></div><div class="frames editable-frames">'+a.frames.map((src,i)=>'<button class="frame '+(lockedFrame(a,i)?'anchor ':'')+(i===frame?'active':'')+'" data-frame="'+i+'" draggable="'+!lockedFrame(a,i)+'" aria-label="帧 '+(i+1)+', '+phaseLabel(a,i)+(lockedFrame(a,i)?', 已锁定':'')+'"><img src="'+src+'" alt=""><small>'+(lockedFrame(a,i)?'◆ ':'')+(i+1)+' · '+phaseLabel(a,i)+'</small></button>').join('')+'</div>'+
 (has?'<p class="fine-print">拖动姿势排序，或选中帧后使用箭头。已锁定的首尾帧可用魔棒单独去背。</p><div class="frame-tools"><button id="frame-left" '+(locked||frame===0?'disabled':'')+' aria-label="Move frame left">←</button><button id="frame-right" '+(locked||frame===last?'disabled':'')+' aria-label="Move frame right">→</button><button id="frame-repeat" '+(locked||n>=MAX_FRAMES?'disabled':'')+'>复制 · Duplicate</button><button id="frame-remove" '+(locked||n<=2?'disabled':'')+'>删除 · Delete</button><button id="frame-repair" '+(locked?'disabled':'')+'>修复 · Repair</button><button id="frame-original" '+(locked?'disabled':'')+'>使用原图 · Original</button><label>停留 · Hold <select id="frame-hold" aria-label="Selected frame hold">'+[0.5,1,2,3,4,8].map(v=>'<option value="'+v+'">'+v+'×</option>').join('')+'</select></label></div><div class="frame-tools"><select id="frame-source" aria-label="Pose to reuse">'+sourceOptions+'</select><button id="frame-reuse" '+(locked?'disabled':'')+'>使用姿势 · Use pose</button></div>':'<p class="muted">生成或导入姿势，开始编辑时间轴。</p>')+
 '<button class="text-button" id="undo-animation" '+(!actionUndo.get(action)?.length?'disabled':'')+'>撤销修改 · Undo</button></div></section>'+
 '<aside class="panel inspector"><h2>你的动画 · Animation</h2>'+referenceMini()+'<label class="field"><span class="field-label">动画名称 · Animation name</span><input id="action-name" class="input" maxlength="40" value="'+esc(actionLabel(project,action))+'"></label><button class="text-button" id="duplicate-action">复制动画 · Duplicate</button>'+
 (!project.reference.approved?'<div class="callout">制作动画前，请先确认角色原图。</div><button class="button button-olive full" id="back-character">确认原图 · Approve →</button>':
 '<div class="review-list"><label><input type="checkbox" id="lock-start" '+(a.lockStart?'checked':'')+'> 首帧锁定为原图</label><label><input type="checkbox" id="lock-end" '+(a.lockEnd?'checked':'')+'> 尾帧锁定为原图</label></div><label class="field"><span class="field-label">播放方式 · Playback</span><select id="playback-mode" class="input">'+modes.map(([value,label])=>'<option value="'+value+'" '+(value===a.playback?'selected':'')+'>'+label+'</option>').join('')+'</select></label>'+
 (a.playback!=='once'&&has?'<div class="loop-controls"><label>循环起点 <select id="loop-start" aria-label="Loop first frame">'+options+'</select></label><label>终点 <select id="loop-end" aria-label="Loop last frame">'+options+'</select></label></div><p class="fine-print">循环前的帧在进入时播放一次；循环后的帧在唤醒或停止时播放一次。单帧循环会保持该姿势。</p>':'')+
 (action==='sleeping'&&has?'<button class="button button-outline full" id="sleep-preset">将中间姿势设为呼吸循环</button>':'')+
 '<label class="field"><span class="field-label">基础时长 · Duration · <span id="duration-label">'+(a.duration/1000).toFixed(1)+'s</span> / 整段动作</span><input type="range" id="duration" min="600" max="6000" step="100" value="'+a.duration+'"><span class="field-hint">可单独延长每个姿势的停留时间。</span></label>'+
 '<label class="field"><span class="field-label">动作描述 · '+esc(actionLabel(project,action))+'</span><textarea id="animation-direction" class="input prompt-input" maxlength="1000" placeholder="闭上眼睛，慢慢安静下来，然后在睡梦中轻轻呼吸……">'+esc(a.direction||'')+'</textarea><span class="field-hint">描述动作及需要保留的身体特征；生成时生效，不改变现有帧。局部修改请使用标记修复。</span></label>'+
 '<label class="field"><span class="field-label">触发方式 · When to play</span><select id="animation-trigger" class="input">'+Object.entries(TRIGGERS).map(([id,label])=>'<option value="'+id+'" '+((a.trigger??defaultTrigger(action))===id?'selected':'')+'>'+label+'</option>').join('')+'</select><span class="field-hint">待机会每 8 秒随机选择已确认的动画。点击播放一次；长按 0.45 秒或拖动时循环，松开后播放结束动作。多个匹配动作随机选择，仍可手动触发。可在试玩中查看效果。</span></label>'+
 '<label class="field"><span class="field-label">AI 生成姿势 · AI-generated poses</span><select id="pose-count" class="input">'+POSE_COUNTS.map(n=>'<option value="'+n+'" '+((a.poseCount??6)===n?'selected':'')+'>'+n+' 个姿势 · '+(n+Number(a.lockStart)+Number(a.lockEnd))+' 帧总计</option>').join('')+'</select><span class="field-hint">用于下一次生成。每个锁定端点增加一帧；同一图集中姿势越多，细节可能越少。</span></label><button class="button button-olive full" id="build-motion">本地动作 · Local motion</button><button class="button button-dark full" id="generate-ai">'+((has?'重新生成':'生成')+(a.poseCount??6)+' 个姿势 · Generate')+'</button><button class="button button-outline full" id="recover-ai">恢复图集 · Recover</button><button class="text-button" id="check-ai">图像服务 · Provider</button><p id="ai-status" class="fine-print" role="status"></p><button type="button" class="text-button" id="preview-celebration" title="在当前舞台预览完成庆祝，无需 AI，也不会修改动画">预览庆祝</button><button class="button button-outline full" id="import-frames">导入姿势 · Import</button><p class="fine-print">选中未锁定帧可标记并修复细节。恢复已保存图集会在本地修正构图，无需再次生成。重新生成会替换时间轴，可撤销；导入后可重新排序，锁定帧保留在两端。</p><p class="action-source">生成姿势会发送原图和动作描述。内置样例和本地动作无需连接。</p>'+
 '<div class="rule"></div><span class="field-label">一致性检查 · Your consistency check</span><div class="review-list"><label><input type="checkbox" id="check-identity" '+(a.approved?'checked':'')+' '+(!has?'disabled':'')+'> 各帧中的角色保持一致</label><label><input type="checkbox" id="check-loop" '+(a.approved?'checked':'')+' '+(!has?'disabled':'')+'> 进入、循环和结束衔接自然</label></div><button class="button button-dark full" id="approve-action" '+(!has||!a.approved?'disabled':'')+'>'+(a.approved?'✓ 已确认 · try it →':'确认动画 · Approve')+'</button>')+'</aside></div>';
}
function playgroundPage(){
return intro(3,'试玩宠物 · Try your pet','通过点击、长按和拖动，试玩已确认的动画。')+
'<div class="work-grid"><section class="panel"><div class="panel-head"><h2>桌面试玩 · Desktop preview</h2><span class="pill">互动试玩 · SANDBOX</span></div><div class="stage playground-stage"><span class="stage-label">你好，'+esc(project.name.toUpperCase())+'</span><span class="stage-corner">本地预览</span><div class="stage-inner"><div class="speech" id="speech">你好呀。</div><button id="pet-touch" class="pet-touch" aria-label="Pet your character"><img id="play-pet" class="pet-image" src="'+project.reference.image+'" alt="'+esc(project.name)+' in the playground"></button><span id="little-food" class="little-food hidden">🍪</span></div><span class="stage-caption">试试你设置的点击、长按和拖动手势</span></div><div class="stage-foot"><p id="activity-status"><span class="small-circle">♡</span>悠闲地发一会儿呆。</p><span class="pill" id="focus-clock">慢慢来</span></div></section>'+
'<aside class="panel inspector"><h2>一起做点小事 · Little things, together.</h2><p class="muted">用几个小互动，感受角色的个性。</p>'+referenceMini()+'<div class="activity-buttons"><button id="pet-action">抚摸 · Pet</button><button id="feed-action">喂食 · Feed</button></div><div class="activity-buttons"><button id="sleep-action">睡眠 · Sleep</button><button id="focus-action">专注 · Focus</button></div><div class="activity-buttons">'+actionIds(project).filter(id=>exportableAction(project,id)).map(id=>'<button data-play-custom="'+id+'">'+esc(actionLabel(project,id))+'</button>').join('')+'</div><button class="text-button" id="release-custom">结束动作 · Finish</button><div class="rule"></div><div class="routine"><span>安静陪伴 · Quiet company</span><button id="quiet-toggle" role="switch" aria-checked="'+quiet+'" class="toggle '+(quiet?'on':'')+'" aria-label="安静陪伴 · Quiet company"></button></div><p class="fine-print">专注演示持续 30 秒，不监控窗口、不发送通知，也不修改系统。</p><button id="to-animations" class="button button-outline full">← 调整动画 · Refine</button><p class="fine-print">'+actionIds(project).filter(id=>project.actions[id].approved).length+' / '+actionIds(project).length+' 个动画已确认。 示例还包含预设动作；导出仅包含已确认的动画。</p></aside></div>'+cards();
}
// Emphasize the next step; repeating completed work is a secondary action.
function syncPrimaryActions(){
 const r=project.reference;
 const hasCharacter=!r.empty&&(r.approved||r.version>1||r.image!==demo());
 const a=project.actions[action];
 const states=[
  ['#generate-character',!hasCharacter,hasCharacter?'重新生成 · Regenerate':'生成角色 · Generate'],
  ['#generate-ai',!a.frames.length,interiorSlots(a).every(Boolean)?'使用关键帧 · Apply frames':a.frames.length?'重新生成 · Regenerate':'生成动画 · Generate'],
  ['#export-project',page==='playground'&&!r.empty&&r.approved,null],
 ];
 for(const [selector,primary,label] of states){
  const button=$(selector);if(!button)continue;
  button.classList.toggle('button-dark',primary);
  button.classList.toggle('button-outline',!primary);
  if(label)button.textContent=label;
  if(selector==='#generate-character'&&project.styleId===MATCH_UPLOAD&&r.empty)button.textContent='先上传角色 · Upload character';
 }
 enhanceDemo();
}
function render(){
 disposeTabletop?.();disposeTabletop=null;
 const strip=$('.timeline-scroll');
 const previousStrips={action:$('.animation-browser-tab.active')?.dataset.tab,tabs:$('.animation-tab-strip')?.scrollLeft,frames:strip?.scrollLeft,mode:strip?.dataset.mode};
 document.body.dataset.petStyle=project.styleId;
 $('#ai-adapt-style').hidden=project.styleId===MATCH_UPLOAD;
 $('#ai-adapt-style').textContent=(project.reference.empty?'生成角色 · ':'生成风格副本 · ')+STYLE_NAMES[project.styleId];
 generationWorkspace.restore();stopCompletionCelebration();tabTransition?.cancel();alignmentCleanup?.();alignmentCleanup=null;compare=false;if(!project.actions[action])action=actionIds(project)[0];
 names();$$('.nav-item').forEach(b=>b.classList.toggle('active',b.dataset.page===page));$('#main').innerHTML=page==='character'?characterPage():page==='animation'?animationPage():playgroundPage();
 organizeWorkspace(previousStrips);
 const matte=$('#matte-color');if(matte)matte.onchange=()=>{if(blockedByTask()){matte.value=project.matteColor??'auto';return}project.matteColor=matte.value;markDirty()};
 if(page==='character')bindCharacter();if(page==='animation')bindAnimation();if(page==='playground')bindPlayground();
 if(document.body?.dataset.interface==='studio')organizeStudio({page,project,action,frame,selectAction:selectAnimationTab,continueToPlayground:()=>{if(!taskBusy&&project.actions[action].approved)go('playground')}});
 syncPrimaryActions();
 generationWorkspace.sync();
}
// Compose task groups before binding the existing controls; no project data changes.
const disclosureState=new Map();
function organizeWorkspace(previousStrips){
 if(!$('main .inspector'))return;
 organizeContextualWorkspace({page,project,action,frame,disclosureState,previousStrips,navigate:go,replaceFrameFromFile});
}
function bindCharacter(){
 const picker=$('#pet-style'),copy=$('#restyle-pet');
 picker.value=project.styleId;
 picker.onchange=()=>{
  if(blockedByTask()){picker.value=project.styleId;return}
  if(project.reference.empty){project.styleId=picker.value;markDirty();render();return}
  copy.hidden=picker.value===project.styleId;
  copy.textContent=picker.value===MATCH_UPLOAD?'使用当前原图创建副本 · Copy with current look':'生成风格副本 · Restyle a copy';
 };
 copy.onclick=()=>restylePet(picker.value);
 $('#pet-name').addEventListener('input',e=>{project.name=truncateText(e.target.value.trim())||'Untitled';names();markDirty()});
 $('#character-prompt').addEventListener('input',e=>{project.characterPrompt=e.target.value;markDirty()});
 $('#generate-character').onclick=generateStartingCharacter;
 $('#open-character-history').onclick=showCharacterHistory;
 $('#refine-character').onclick=refineCharacter;
 $('#replace-image').onclick=$('#upload-image').onclick=()=>$('#character-file').click();
 $('#approve-reference').disabled=!!project.reference.empty;
 $('#approve-reference').onclick=()=>{if(project.reference.empty)return;if(!project.reference.approved){project.reference.approved=true;markDirty();toast('原图已确认，开始制作第一个动作吧。')}go('animation')};
 $('#drop-zone').ondragover=e=>{e.preventDefault();e.dataTransfer.dropEffect='copy'};
 $('#drop-zone').ondrop=e=>{e.preventDefault();if(e.dataTransfer.files.length)loadCharacter(e.dataTransfer.files[0])};
 $$('[data-restore]').forEach(b=>b.onclick=async()=>{if(blockedByTask())return;const owner=project;const h=project.history[Number(b.dataset.restore)];if(!h)return;let restored;try{restored=validateProject({...project,...h,behavior:h.behavior,defaultIdle:h.defaultIdle,copyId:h.copyId,styleId:h.styleId??DEFAULT_STYLE,matteColor:h.matteColor??'auto'});await decodeProjectImages(restored)}catch(e){toast('无法恢复版本：'+uiMessage(e.message));return}if(owner!==project||blockedByTask())return;const current=versionSnapshot(project);rememberCharacter(project);actionUndo.clear();deletedActions.length=0;action='idle';project={...restored,history:[current,...project.history.filter(x=>x!==h)].slice(0,3)};rememberCharacter(project);markDirty();render();toast('已恢复历史原图和对应动画。')});
}
function loadImage(src){return new Promise((resolve,reject)=>{const i=new Image();i.onload=()=>resolve(i);i.onerror=()=>reject(new Error('无法解码此 PNG 图片。'));i.src=src})}
async function decodeProjectImages(value){
 for(const src of new Set([value.reference.image,...Object.values(value.actions).flatMap(a=>[...a.frames,...timelineSlots(a).filter(Boolean)])]))await loadImage(src);
}
async function readPNG(file){
 if(!file||file.size>4*1024*1024||!(/\.png$/i.test(file.name)))throw new Error('请选择小于 4 MB 的 PNG 图片。');
 const sig=new Uint8Array(await file.slice(0,8).arrayBuffer());if(sig.join(',')!=='137,80,78,71,13,10,26,10')throw new Error('此文件不是有效的 PNG 图片。');
 const src=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>reject(new Error('无法读取文件。'));r.readAsDataURL(file)});
 const im=await loadImage(src);if(im.width>8192||im.height>8192)throw new Error('图片单边不能超过 8192 像素。');
 const c=canvas(),x=c.getContext('2d'),s=Math.min(320/im.width,320/im.height);x.imageSmoothingEnabled=smoothPet(project.styleId);x.drawImage(im,(320-im.width*s)/2,(320-im.height*s)/2,im.width*s,im.height*s);return c.toDataURL('image/png');
}
async function loadCharacter(file){return prepareCharacter(file)}
async function replaceFrameFromFile(file,index,stillOpen){
 if(taskBusy||page!=='animation')throw new Error('Open the animation and wait until the current task finishes.');
 const owner=project,id=action,previous=project.actions[id];
 if(lockedFrame(previous,index))throw new Error('Unlock the frame before replacing it.');
 const replacement=await readPNG(file);
 if(!stillOpen())return false;
 if(taskBusy||owner!==project||page!=='animation'||action!==id||project.actions[id]!==previous)throw new Error('The animation changed. Open Replace again to pick a file.');
 if(replacement===previous.frames[index])return true;
 return editAction(a=>replaceSelectedPose(a,index,replacement),{selectedFrame:index});
}
function carryFrameWarnings(previous,next,keepByIndex){
 const warnings=generationWarnings.get(previous);
 if(!warnings)return;
 if(!keepByIndex){generationWarnings.set(next,warnings);return}
 const byImage=new Map(warnings.map(w=>[w.image,w])),updated=new Map();
 previous.frames.forEach((image,i)=>{
  const warning=byImage.get(image);
  if(warning)updated.set(next.frames[i],{...warning,image:next.frames[i]});
 });
 generationWarnings.set(next,[...updated.values()]);
}
function editAction(change,{selectedFrame=frame,keepEdgeWarnings=false}={}){
 if(taskBusy){toast('请等待当前操作完成。');return}
 const previous=project.actions[action],draft={...previous,frames:[...previous.frames],holds:[...(previous.holds||previous.frames.map(()=>1))]};
 try{
  const next=change(draft)||draft;rememberAction(action,previous);project.actions[action]={...next,approved:false};
  carryFrameWarnings(previous,project.actions[action],keepEdgeWarnings);
  stop();frame=Math.min(selectedFrame,Math.max(0,next.frames.length-1));markDirty();render();return true;
 }catch(e){render();toast(e.message);return false}
}
function undoAnimation(){
 if(taskBusy||page!=='animation')return false;
 const previous=actionUndo.get(action)?.pop();if(!previous)return false;
 const scroll=$('.timeline-scroll')?.scrollLeft||0;
 stop();previous.value.trigger=project.actions[action].trigger;project.actions[action]=previous.value;frame=Math.min(previous.frame,Math.max(0,previous.value.frames.length-1));
 markDirty();render();if($('.timeline-scroll'))$('.timeline-scroll').scrollLeft=scroll;
 $('.alignment-canvas')?.focus({preventScroll:true});toast('已撤销修改 · Ctrl+Z');return true;
}
function handleAnimationUndo(event){
 if(page==='playground'&&$('#pet-tabletop')?.hidden===false)return;
 if(taskBusy||!isFrameUndoShortcut(event)||document.querySelector('dialog[open]'))return;
 if(page==='playground'?undoPlaygroundBatch():undoAnimation())event.preventDefault();
}
document.addEventListener('keydown',handleAnimationUndo);
function rememberAction(id,a){const list=actionUndo.get(id)||[];list.push({value:a,frame:id===action?frame:0});actionUndo.set(id,list.slice(-20))}
function newAnimationId(){return 'custom_'+crypto.randomUUID().replaceAll('-','').slice(0,16)}
function addAnimation(duplicate=false){
 if(taskBusy)return;if(actionIds(project).length>=MAX_ACTIONS){toast('每个项目最多支持 20 个动画。');return}
 const id=newAnimationId(),source=project.actions[action];
 project.actions[id]=duplicate?{...source,name:truncateText(actionLabel(project,action)+' 副本'),frames:[...source.frames],holds:[...source.holds],approved:false}:newAction(id,'新动画 · New');
 stop();action=id;frame=0;markDirty();render();document.querySelector('[data-action="'+id+'"]')?.ondblclick?.();
}
function removeAnimation(id){
 if(taskBusy)return;const ids=actionIds(project);if(ids.length<=1){toast('请至少保留一个动画。');return}if(!project.actions[id])return;
 deletedActions.push({id,wasDefault:project.defaultIdle===id,value:project.actions[id],index:ids.indexOf(id),undo:actionUndo.get(id)});if(deletedActions.length>20)deletedActions.shift();
 if(project.defaultIdle===id)project.defaultIdle=null;
 project.actions=Object.fromEntries(Object.entries(project.actions).filter(([key])=>key!==id));actionUndo.delete(id);stop();
 if(action===id){action=actionIds(project)[Math.min(ids.indexOf(id),ids.length-2)];frame=0}
 markDirty();render();toast('动画已删除，可在标签栏撤销。');
}
function restoreAnimation(){
 if(taskBusy||!deletedActions.length)return;if(actionIds(project).length>=MAX_ACTIONS){toast('动画数量已满，请先删除一个动画再恢复。');return}
 const item=deletedActions.pop(),entries=Object.entries(project.actions);entries.splice(Math.min(item.index,entries.length),0,[item.id,item.value]);project.actions=Object.fromEntries(entries);if(item.undo)actionUndo.set(item.id,item.undo);if(item.wasDefault&&!project.defaultIdle)project.defaultIdle=item.id;stop();action=item.id;frame=0;markDirty();render();toast('已恢复删除的动画。');
}
function installPoses(id,reference,poses,source){
 const old=project.actions[id],next=framesFromPoses(reference,poses,old);
 next.source=source;
 if(next.playback==='state'){next.loopStart=Math.floor((poses.length-1)/2)+Number(next.lockStart);next.loopEnd=Math.ceil((poses.length-1)/2)+Number(next.lockStart)}
 disclosureState.delete('plan:'+id);
 rememberAction(id,old);project.actions[id]=next;
}
function setPlaybackControl(){const b=$('#play-animation');if(!b)return;const changed=b.dataset.playback!==(playing?'pause':'play');b.dataset.playback=playing?'pause':'play';b.textContent=playing?'暂停 · Pause':'播放 · Play';b.setAttribute('aria-label',playing?'暂停动画 · Pause':'播放动画 · Play');if(changed)void animateUI(b,[{opacity:.6,transform:'scale(.9)'},{opacity:1,transform:'scale(1)'}],250)}
function selectAnimationTab(id){
 if(!project.actions[id])return;
 if(page!=='animation'){stop();action=id;go('animation');return}
 if(action===id){tabTransition?.cancel();return}
 const previousTab=document.querySelector('.animation-browser-tab.active')?.getBoundingClientRect();
 const ids=actionIds(project),direction=ids.indexOf(id)>ids.indexOf(action)?1:-1;
 stop();
 tabTransition??=createAnimationTabTransition({getPreview:()=>$('#animation-pet')});
 tabTransition.switchTo(()=>{action=id;frame=0;render();queueMicrotask(()=>animateTabSelection(previousTab));document.querySelector('[data-action="'+id+'"]')?.focus({preventScroll:true})},direction);
}
function previewCompletionCelebration(){
 if(taskBusy||page!=='animation')return;
 stopCompletionCelebration();
 stopCompletionCelebration=playPixelCelebration($('#animation-stage'));
 toast('庆祝效果预览 · 无需 AI');
}
function updatePlan(slots,index){
 if(taskBusy||page!=='animation')return;
 const scroll=$('.timeline-scroll')?.scrollLeft||0;
 if(!editAction(a=>setTimelineSlots(a,slots,project.reference.image)))return;
 const rail=$('.timeline-scroll');if(rail)rail.scrollLeft=scroll;
 const tile=$('[data-slot="'+index+'"] .slot-tile');
 tile?.focus({preventScroll:true});tile?.scrollIntoView({block:'nearest',inline:'nearest'});
}
function setKeyPose(index,image){
 const slots=timelineSlots(project.actions[action]);
 if(index<0||index>=slots.length||slots[index]===image)return;
 slots[index]=image;updatePlan(slots,index);
}
async function editFrameWand(){
 const previous=project.actions[action],reference=project.reference,index=frame;
 const target={owner:project,id:action,previous},image=previous.frames[index],locked=lockedFrame(previous,index);
 const current=()=>!taskBusy&&!playing&&isCurrentPoseTarget(target)&&frame===index&&project.reference===reference&&previous.frames[index]===image;
 if(!image||!current()||(!locked&&!batchEditableFrames(previous).has(index)))return;
 try{
  await openFrameWand({image,index,locked,isCurrent:current,apply:png=>{
   if(!current()||png===image)return;
   const changed=editAction(draft=>{
    // Store a private anchor on this action, leaving the shared reference,
    // the opposite endpoint and every other action untouched.
    if(locked)return setEndpoint(draft,index===0?'firstPose':'lastPose',png,reference.image);
    draft.frames[index]=png;draft.source='remixed';
   },{selectedFrame:index,keepEdgeWarnings:true});
   if(changed)toast('已修整第 '+(index+1)+' 帧。请重新确认动画。Ctrl+Z 可撤销。');
  }});
 }catch{toast('无法读取当前帧，未修改动画。')}
}
function editFrameBatch(openEditor){
 const previous=project.actions[action],reference=project.reference;
 const target={owner:project,id:action,previous},frames=batchEditableFrames(previous);
 const isCurrent=()=>!taskBusy&&!playing&&isCurrentPoseTarget(target)&&project.reference===reference;
 if(!frames.size||!isCurrent())return;
 openEditor({reference:reference.image,frames,index:frame,isCurrent,apply:(replacements,focus)=>{
  if(!isCurrent())return;
  const editable=batchEditableFrames(previous);
  for(const i of replacements.keys())if(!editable.has(i)||editable.get(i)!==frames.get(i))return;
  const changed=editAction(draft=>{
   for(const [i,png] of replacements)draft.frames[i]=png;
   draft.source='remixed';
  },{selectedFrame:focus,keepEdgeWarnings:true});
  if(changed)toast('已更新 '+replacements.size+' 帧，请检查播放效果后重新确认。Ctrl+Z 可撤销。');
 }});
}
function adjustFrame(index,planned=false){
 const previous=project.actions[action],target={owner:project,id:action,previous};
 const image=planned?timelineSlots(previous)[index]:previous.frames[index];
 const isCurrent=()=>!taskBusy&&!playing&&isCurrentPoseTarget(target)
  &&(planned?timelineSlots(previous)[index]===image:frame===index&&!lockedFrame(previous,index)&&previous.frames[index]===image);
 if(!image||!isCurrent())return;
 openFrameTransform({index,image,reference:project.reference.image,smooth:smoothPet(project.styleId),isCurrent,
  lastTarget:alignmentTargets.get(project.reference),
  apply:(replacement,anchor)=>{
   if(!isCurrent())return;
   if(anchor)alignmentTargets.set(project.reference,anchor);
   if(planned)setKeyPose(index,replacement);
   else editAction(a=>replaceSelectedPose(a,index,replacement));
  }});
}
function bindKeyframes(){
 const toggle=$('#edit-keyframes'),planKey='plan:'+action;
 if(toggle)toggle.onclick=()=>{if(!taskBusy){stop();disclosureState.set(planKey,!disclosureState.get(planKey));render()}};
 const input=$('#slot-file');
 if(!input)return;
 const slots=timelineSlots(project.actions[action]);
 let target=null;
 function swap(i,j){
  if(taskBusy||!slots[i]||slots[i]===slots[j]||j<0||j>=slots.length)return;
  const next=slots.slice();[next[i],next[j]]=[slots[j],slots[i]];
  updatePlan(next,j);
 }
 input.onchange=()=>{
  const file=input.files[0];input.value='';
  if(target!==null)void chooseKeyPose(target,file);
 };
 bindFrameReorder({rail:$('.keyframe-rail'),mode:'swap',animate:animateUI,
  canDrag:i=>!taskBusy&&!!slots[i],isLocked:()=>false,
  commit:(from,to)=>{swap(from,to);return $('.keyframe-rail')}});
 const clearTarget=()=>$$('.slot-target').forEach(n=>n.classList.remove('slot-target'));
 $$('[data-slot]').forEach(cell=>{
  const i=+cell.dataset.slot,tile=cell.querySelector('.slot-tile');
  tile.onclick=()=>{if(!taskBusy){target=i;input.click()}};
  cell.querySelector('[data-replace-frame]').onclick=()=>{
   if(blockedByTask())return;
   const poseTarget={owner:project,id:action,previous:project.actions[action]};
   const current=()=>cell.isConnected&&isCurrentPoseTarget(poseTarget)&&!taskBusy;
   openPosePicker(project,i,{slot:{
    action,index:i,
    place:src=>{if(current())setKeyPose(i,src)},
    upload:file=>{if(current())return chooseKeyPose(i,file)}
   }});
  };
  const clear=cell.querySelector('.slot-clear'),reuse=cell.querySelector('.slot-reuse');
  const adjust=cell.querySelector('.slot-transform');
  if(adjust)adjust.onclick=()=>adjustFrame(i,true);
  if(clear)clear.onclick=()=>setKeyPose(i,null);
  if(reuse)reuse.onclick=()=>setKeyPose(i,project.actions[action].frames[frame]);
  tile.onkeydown=e=>{
   if(e.key==='Delete'||e.key==='Backspace'){e.preventDefault();setKeyPose(i,null)}
   if(e.altKey&&['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();swap(i,i+(e.key==='ArrowLeft'?-1:1))}
  };
  // External file drops use the cutout flow, not the internal drag preview.
  cell.ondragover=e=>{
   if(!e.dataTransfer.types.includes('Files'))return;
   e.preventDefault();if(taskBusy)return;
   e.dataTransfer.dropEffect='copy';
   if(!cell.classList.contains('slot-target')){clearTarget();cell.classList.add('slot-target')}
  };
  cell.ondragleave=e=>{if(!cell.contains(e.relatedTarget))cell.classList.remove('slot-target')};
  cell.ondrop=e=>{
   if(!e.dataTransfer.types.includes('Files'))return;
   e.preventDefault();clearTarget();if(taskBusy)return;
   if(e.dataTransfer.files.length===1)void chooseKeyPose(i,e.dataTransfer.files[0]);
   else toast('Drop one image at a time.');
  };
 });
}
async function chooseKeyPose(index,file){
 if(!file||blockedByTask())return;
 const poseTarget={index,owner:project,id:action,previous:project.actions[action]};
 taskBusy=true;
 try{
  const image=await readImportImage(file);
  if(isCurrentPoseTarget(poseTarget))stageCharacterImage(image,'',{poseTarget,autoTolerance:true});
 }catch(e){toast(e.message)}finally{endTask()}
}
function isCurrentPoseTarget({owner,id,previous}){
 return page==='animation'&&project===owner&&action===id&&project.actions[id]===previous;
}
function bindAnimation(){
 $$('[data-action]').forEach(b=>b.onclick=()=>selectAnimationTab(b.dataset.action));
 $('#new-action').onclick=()=>addAnimation();$('#duplicate-action').onclick=()=>addAnimation(true);
 $$('[data-delete-action]').forEach(b=>b.onclick=()=>removeAnimation(b.dataset.deleteAction));
 const restore=$('#restore-action');if(restore){restore.hidden=!deletedActions.length;restore.onclick=restoreAnimation;restore.disabled=actionIds(project).length>=MAX_ACTIONS}
 $('#new-action').disabled=$('#duplicate-action').disabled=actionIds(project).length>=MAX_ACTIONS;
 $('#action-name').oninput=e=>{if(taskBusy)return;project.actions[action].name=truncateText(e.target.value.trim())||'动画 · Animation';markDirty()};
 $('#action-name').onchange=()=>{};
 $('#action-name').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();e.target.blur();render()}if(e.key==='Escape'){e.preventDefault();project.actions[action].name=e.target.dataset.originalName||project.actions[action].name;render()}};
 $('#action-name').onblur=e=>{const field=e.target.closest('label'),tab=field?.closest('.animation-browser-tab'),b=tab?.querySelector('[data-action]');if(!b)return;field.hidden=true;b.hidden=false;b.querySelector('.tab-name').textContent=compactActionLabel(project,action);b.title=actionLabel(project,action)+' · 双击或按 F2 重命名'};
 $('#undo-animation').onclick=undoAnimation;$('#undo-animation').title='撤销修改 · Ctrl+Z / ⌘Z';
 $('#back-character')?.addEventListener('click',()=>go('character'));
 $('#build-motion')?.addEventListener('click',buildMotion);
 $('#preview-celebration')?.addEventListener('click',previewCompletionCelebration);
 $('#generate-ai')?.addEventListener('click',()=>generateAIFrames(false));$('#recover-ai')?.addEventListener('click',()=>generateAIFrames(true));
 bindKeyframes();
 $('#idle-group')?.addEventListener('click',()=>{
  if(blockedByTask())return;
  openIdleGroup(project,(ids,preferred)=>{
   setIdleGroup(project,ids,preferred);markDirty();render();
  });
 });
 $('#combine-actions')?.addEventListener('click',()=>{
  if(blockedByTask())return;
  openCombine(project,action,(first,second)=>{
   const {draft}=combineActions(project,first,second);
   stop();action=newAnimationId();project.actions[action]=draft;frame=0;markDirty();render();
   toast('已合并为新动画，播放检查后即可确认。');
  });
 });
 const recoverControl=$('#recover-ai');
 if(recoverControl&&interiorSlots(project.actions[action]).every(Boolean)){recoverControl.disabled=true;recoverControl.title='所有姿势都已固定，无需恢复图集。'}
 $('#pose-count')?.addEventListener('change',e=>{
  if(taskBusy){e.target.value=project.actions[action].poseCount??6;return}
  const old=project.actions[action];
  try{
   const next=resizeSlots(old,+e.target.value);
   rememberAction(action,old);
   if(generationWarnings.has(old))generationWarnings.set(next,generationWarnings.get(old));
   project.actions[action]=next;markDirty();render();
  }catch(error){e.target.value=old.poseCount??6;toast(error.message)}
 });
 $('#animation-trigger')?.addEventListener('change',e=>{if(!taskBusy){project.actions[action].trigger=e.target.value;if(action===project.defaultIdle&&e.target.value!=='idle')project.defaultIdle=null;markDirty()}});
 $('#animation-direction')?.addEventListener('input',e=>{if(!taskBusy){project.actions[action].direction=e.target.value;markDirty()}});
 $('#check-ai')?.addEventListener('click',openProviderSettings);
 $('#import-frames')?.addEventListener('click',()=>$('#frames-file').click());
 for(const [selector,key,pose] of [['#lock-start','lockStart','firstPose'],['#lock-end','lockEnd','lastPose']]){
  $(selector)?.addEventListener('change',e=>editAction(a=>{
   if(e.target.checked)return setEndpoint(a,pose,null,project.reference.image);
   a[key]=false;delete a[pose];
  }));
 }
 $('#playback-mode')?.addEventListener('change',e=>editAction(a=>{a.playback=e.target.value}));
 for(const [selector,key] of [['#loop-start','loopStart'],['#loop-end','loopEnd']]){
  const el=$(selector);if(el){el.value=project.actions[action][key];el.onchange=e=>editAction(a=>{a[key]=+e.target.value;if(a.loopStart>a.loopEnd)throw new Error('循环终点不能早于起点。')})}
 }
 $('#sleep-preset')?.addEventListener('click',()=>editAction(a=>{a.playback='state';a.loopStart=Math.max(0,Math.floor(a.frames.length/2)-1);a.loopEnd=Math.min(a.frames.length-1,a.loopStart+1)}));
 $('#duration')?.addEventListener('input',e=>{$('#duration-label').textContent=(e.target.value/1000).toFixed(1)+'s'});
 $('#duration')?.addEventListener('change',e=>editAction(a=>{a.duration=+e.target.value}));
 $('#play-animation').onclick=()=>{if(playing){stop();refreshAnimationPreview()}else{const a=project.actions[action];playing=true;previewRelease=false;if(a.playback==='once'&&frame===a.frames.length-1)frame=0;lastTick=0;refreshAnimationPreview();raf=requestAnimationFrame(tick)}};
 $('#preview-exit').onclick=()=>{previewRelease=true;if(!playing){playing=true;lastTick=0;refreshAnimationPreview();raf=requestAnimationFrame(tick)}};
 $('#speed').value=speed;$('#speed').onchange=e=>speed=+e.target.value;

 function selectFrame(next,focus=false){
  const b=document.querySelector('[data-frame="'+next+'"]');
  if(!b||next<0||next>=project.actions[action].frames.length)return;
  if(next===frame&&!playing){if(focus)b.focus({preventScroll:true});return}
  stop();frame=next;refreshAnimationPreview();if(focus)b.focus({preventScroll:true});
  void animateUI(b,[{transform:'translateY(-2px) scale(.97)'},{transform:'translateY(-6px) scale(1)'}],180);
  void animateUI($('#animation-pet'),[{opacity:.5},{opacity:1}],180);
  const scroll=$('.timeline-scroll');
  if(scroll)revealItem(scroll,b.closest('.frame-cell')??b);
 }
 const scrub=createFrameWheelHandler({getIndex:()=>frame,getCount:()=>project.actions[action].frames.length,select:index=>selectFrame(index)});
 if(!$('#slot-file'))$('.timeline-scroll')?.addEventListener('wheel',e=>{if(e.altKey)scrub(e)},{passive:false});
 $$('[data-frame]').forEach(b=>{
  b.onclick=()=>selectFrame(+b.dataset.frame,true);
  b.onkeydown=e=>{
   if(e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return;
   const last=project.actions[action].frames.length-1;
   const next={ArrowLeft:frame-1,ArrowRight:frame+1,Home:0,End:last}[e.key];
   if(!Number.isInteger(next))return;
   e.preventDefault();selectFrame(Math.min(last,Math.max(0,next)),true);
  };
 });
 function moveFrame(from,to){
  const a=project.actions[action];
  if(taskBusy||from===to||to<0||to>=a.frames.length||lockedFrame(a,from)||lockedFrame(a,to))return;
  const scrollLeft=$('.timeline-scroll')?.scrollLeft||0;
  if(!editAction(draft=>editFrames(draft,'move',from,to),{selectedFrame:to}))return;
  const scroll=$('.timeline-scroll');if(scroll)scroll.scrollLeft=scrollLeft;
  const tile=$('[data-frame="'+to+'"]');
  tile?.focus({preventScroll:true});
  return $('.editable-frames');
 }
 if(!$('#slot-file'))bindFrameReorder({rail:$('.editable-frames'),canDrag:()=>!taskBusy,
  isLocked:index=>lockedFrame(project.actions[action],index),animate:animateUI,commit:moveFrame});
 const transform=(op,target)=>editAction(a=>editFrames(a,op,frame,target));
 $('#frame-left')?.addEventListener('click',()=>moveFrame(frame,frame-1));
 $('#frame-right')?.addEventListener('click',()=>moveFrame(frame,frame+1));
 $('#frame-repeat')?.addEventListener('click',()=>transform('repeat'));
 $('#frame-remove')?.addEventListener('click',()=>transform('remove'));
 $('#frame-repair')?.addEventListener('click',reviseSelectedPose);
 $('#frame-original')?.addEventListener('click',()=>editAction(a=>{if(lockedFrame(a,frame))return;a.frames[frame]=project.reference.image;a.source='remixed'}));
 $('#frame-reuse')?.addEventListener('click',()=>{const [id,i]=$('#frame-source').value.split(':');editAction(a=>{if(lockedFrame(a,frame))return;a.frames[frame]=project.actions[id].frames[+i];a.source='remixed'})});
 const hold=$('#frame-hold');if(hold){hold.value=project.actions[action].holds[frame];hold.onchange=e=>editAction(a=>{a.holds[frame]=+e.target.value})}
 $('#frame-colors')?.addEventListener('click',()=>editFrameBatch(openFrameColors));
 $('#batch-cutout')?.addEventListener('click',()=>editFrameBatch(openBatchCutout));
 $('#stabilize-animation')?.addEventListener('click',()=>editFrameBatch(options=>openStabilization({
  ...options,action:project.actions[action],smooth:smoothPet(project.styleId)
 })));
 $('#frame-wand')?.addEventListener('click',editFrameWand);
 $('#frame-transform')?.addEventListener('click',()=>adjustFrame(frame));
 const alignButton=$('#compare');alignButton.textContent='叠影';alignButton.setAttribute('aria-label','叠影');alignButton.setAttribute('aria-pressed',String(onionVisible));alignButton.title='显示或隐藏原图叠影；关闭后仍可拖动当前帧';
 const alignAction=project.actions[action];alignButton.disabled=playing||!alignAction.frames.length;
 alignButton.onclick=()=>{onionVisible=!onionVisible;render();$('#compare').focus({preventScroll:true})};
 refreshAnimationPreview();
 const notices=generationWarnings.get(alignAction)||[];
 const affected=alignAction.frames.flatMap((image,index)=>notices.some(n=>n.image===image)?[index+1]:[]);
 if(affected.length&&$('#ai-status'))$('#ai-status').textContent='请检查第 '+affected.join('、')+' 帧的边缘和裁切。位置可直接拖动调整；缺失或多余细节请用「修复」。可撤销本次生成。';
 for(const index of affected){const tile=document.querySelector('[data-frame="'+(index-1)+'"]');if(tile){tile.classList.add('frame-needs-check');tile.title='请检查此帧的边缘和裁切'}}

 $('#approve-action')?.addEventListener('click',()=>{if(taskBusy)return;const a=project.actions[action];if(a.approved){go('playground');return}a.approved=true;markDirty();render();toast(actionLabel(project,action)+' 已确认。')});
}

function refreshAnimationPreview(){
 generationWorkspace.restore();
 alignmentCleanup?.();alignmentCleanup=null;
 const a=project.actions[action],host=$('#animation-pet'),stage=$('#animation-stage');
 if(!host||!a.frames.length){generationWorkspace.sync();return}
 const locked=lockedFrame(a,frame),disabled=playing||locked;
 $('#compare').disabled=playing;stage.classList.toggle('canvas-align-active',!playing&&!taskBusy);
 if(playing||taskBusy){
  const image=document.createElement('img');image.id='anim-image';image.className='pet-image';image.alt='Animation preview';image.src=a.frames[frame];host.replaceChildren(image);
 }else{
  const selected=frame,chosenAction=action;
  alignmentCleanup=mountCanvasAlignment({host,image:a.frames[selected],reference:project.reference.image,onion:onionVisible,locked,onUndo:undoAnimation,isCurrent:()=>!taskBusy&&!playing&&page==='animation'&&action===chosenAction&&frame===selected&&project.actions[action]===a,apply:replacement=>{editAction(draft=>{draft.frames[selected]=replacement;draft.source='remixed'});$('.alignment-canvas')?.focus({preventScroll:true})}});
 }
 const adjust=$('#frame-transform');
 if(adjust){
  adjust.disabled=disabled||taskBusy;
  adjust.title=locked?'缩放与锚点需先解锁':playing?'暂停后调整此帧':'调整第 '+(frame+1)+' 帧的大小或对齐原图';
 }
 const colors=$('#frame-colors');
 if(colors){
  const editable=batchEditableFrames(a),available=editable.size;
  const wand=$('#frame-wand');
  if(wand){
   const pinned=!locked&&!editable.has(frame);
   wand.disabled=playing||taskBusy||pinned;
   wand.title=pinned?'此帧已固定为关键帧':locked?'仅修整本动作的锁定帧副本，不修改共享原图':'选取本帧相邻同色像素并预览去背';
  }
  colors.disabled=playing||taskBusy||!available;
  const stabilize=$('#stabilize-animation');
  if(stabilize){
   stabilize.disabled=colors.disabled;
   stabilize.title=!available?'没有可编辑的帧':playing?'请先暂停动画':'预览整段动画的统一缩放与对齐 · Stabilize animation';
  }
  const cutout=$('#batch-cutout');
  if(cutout){
   cutout.disabled=colors.disabled;
   cutout.title=!available?'没有可编辑的帧':playing?'请先暂停动画':'在本地批量移除纯色背景';
  }
  colors.title=!available?'没有可调色的帧':playing?'请先暂停动画':'按原图校正单帧或整段动画的色偏';
 }
 const states={'frame-left':disabled||frame===0||lockedFrame(a,frame-1),'frame-right':disabled||frame===a.frames.length-1||lockedFrame(a,frame+1),'frame-repeat':disabled||a.frames.length>=MAX_FRAMES,'frame-remove':disabled||a.frames.length<=2,'frame-repair':disabled,'frame-original':disabled,'frame-reuse':disabled,'frame-hold':playing};
 for(const [id,value] of Object.entries(states)){const control=$('#'+id);if(control)control.disabled=value}
 const hold=$('#frame-hold');
 if(hold){
  hold.querySelector('[data-combined]')?.remove();
  hold.value=a.holds[frame];
  if(!hold.value){
   const custom=new Option(Number(a.holds[frame].toFixed(3))+'×',a.holds[frame]);
   custom.dataset.combined='';hold.add(custom);custom.selected=true;
  }
 }
 const title=$('.selected-frame-tools h3');if(title)title.textContent='当前帧 · '+(frame+1)+(locked?' · 已锁定':'');
 const hint=$('.selected-frame-tools > p.fine-print');if(hint)hint.hidden=!locked;
 showFrame();setPlaybackControl();generationWorkspace.sync();
}

function showFrame(){if(document.body)document.body.dataset.playing=String(playing);const a=project.actions[action];if($('#anim-image'))$('#anim-image').src=a.frames[frame];if($('#frame-counter'))$('#frame-counter').textContent='帧 '+(frame+1)+' / '+a.frames.length;if($('#phase-label'))$('#phase-label').textContent=phaseLabel(a,frame)+(previewRelease?' · 正在结束':'');$$('[data-frame]').forEach(b=>(b.classList.toggle('active',+b.dataset.frame===frame),b.setAttribute('aria-pressed',String(+b.dataset.frame===frame))))}
function tick(t){
 if(!playing||page!=='animation')return;const a=project.actions[action],step=frameDuration(a,frame)/speed;
 if(!lastTick)lastTick=t;
 if(t-lastTick>=step){const next=nextFrame(a,frame,previewRelease);if(next===null){stop();refreshAnimationPreview();return}frame=next;showFrame();lastTick=t}
 raf=requestAnimationFrame(tick);
}
async function buildMotion(){
 if(taskBusy)return;const reference=project.reference,id=action;if(!reference.approved){toast('请先确认角色原图。');return}
 if(project.actions[id].approved&&!confirm('重新制作已确认的动画？若要保留当前版本，请先下载项目备份。'))return;
 taskBusy=true;const button=$('#build-motion');button.disabled=true;button.textContent='正在制作本地动作……';
 try{let middle;
 if(!smoothPet(project.styleId)&&reference.image===demoPNG()){
  middle=demoFrames(id).slice(1,7);
 }else{
  const im=await loadImage(reference.image),size=smoothPet(project.styleId)?PET_SIZE:64,base=canvas(size,size),bx=base.getContext('2d');
  bx.imageSmoothingEnabled=smoothPet(project.styleId);bx.drawImage(im,0,0,size,size);middle=[];
  for(let i=1;i<=6;i++){
   const c=canvas(),x=c.getContext('2d');x.imageSmoothingEnabled=smoothPet(project.styleId);
   const dy=id==='happy'?[0,-1,-3,-5,-5,-3,-1,0][i]:id==='idle'?(i>=2&&i<=4?-1:0):id==='sleeping'&&i===4?-1:0;
   const dx=id==='eating'?(i%2?1:0):0;
   x.drawImage(base,dx*5,dy*5,320,320);middle.push(c.toDataURL('image/png'));
  }
 }
 if(project.reference!==reference)throw new Error('原图已更改，请重新制作动画。');
 const pins=interiorSlots(project.actions[id]);
 if(pins.some(Boolean))middle=pins.map((pin,i)=>pin??middle[Math.round(i*(middle.length-1)/(pins.length-1))]);
 installPoses(id,reference,middle,'motion-study');stop();frame=0;markDirty();render();toast('本地动作已就绪，请播放检查后确认或继续编辑。');
 }catch(e){toast(e.message)}finally{endTask();if(button.isConnected){button.disabled=false;button.textContent='本地动作 · Local motion'}}
}
async function importFrames(files){
 if(blockedByTask())return;const list=[...files].sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true}));const locks=Number(project.actions[action].lockStart)+Number(project.actions[action].lockEnd);if(list.length<1||list.length+locks<2||list.length+locks>MAX_FRAMES){toast('包含锁定帧在内，动画需为 2–32 帧，请选择合适数量的姿势。');return}
 if(!project.reference.approved){toast('请先确认角色原图。');return}
 if(project.actions[action].approved&&!confirm('用导入姿势替换已确认的动画？如需保留当前版本，请先下载项目备份。'))return;
 taskBusy=true;const reference=project.reference,id=action;try{const middle=await Promise.all(list.map(readPNG));if(reference!==project.reference)throw new Error('原图已更改，请重新导入。');installPoses(id,reference,middle,'imported');stop();frame=0;markDirty();render();toast('姿势已导入，请调整循环范围并预览后确认。')}catch(e){toast(e.message)}finally{endTask()}
}
let speechTimer;
const lastLines=new Map();
function say(s,moment){
 const bubble=$('#speech');if(!bubble)return;
 const voice=project.behavior?.dialogue;
 const line=pickLine(voice?.banks?.[moment],lastLines.get(moment));
 if(line)lastLines.set(moment,line);
 if(!s&&!line)return;
 clearTimeout(speechTimer);
 bubble.textContent=line||s;bubble.classList.toggle('hidden',quiet||voice?.enabled===false);
 if(line)speechTimer=setTimeout(()=>{bubble.textContent='';bubble.classList.add('hidden')},4200);
}
function playApproved(id,loop=false,onDone=null){
 cancelAnimationFrame(raf);playbackSession=null;
 const resting=id==='idle'&&loop&&!onDone;
 if(resting){
  const assigned=(project.actions.idle?.trigger??defaultTrigger('idle'))==='idle';
  const preferred=resolveDefaultIdle(project);
  if(preferred)id=preferred;
  else{
   const alternative=chooseTriggeredAction(project,'idle',lastIdleAction);
   if(alternative){
    id=lastIdleAction=alternative;
    onDone=restBetweenIdles;
   }else if(!assigned)id=null;
  }
 }
 let a=project.actions[id];const el=$('#play-pet');if(!el)return;
 if(!exportableAction(project,id)){
  if(project.actions[id]&&!smoothPet(project.styleId)&&project.reference.image===demoPNG()&&ACTIONS.includes(id)){a={...newAction(id),frames:demoFrames(id),duration:id==='sleeping'?2200:1400,loopStart:id==='sleeping'?3:0,loopEnd:id==='sleeping'?4:7}}
  else{el.src=project.reference.image;onDone?.();return}
 }
 else if(resting||onDone===restBetweenIdles){
  a=idleMotion(project,id);
  if(resting&&id===project.defaultIdle)$('#activity-status').textContent='默认待机 · '+actionLabel(project,id);
 }
 const session={action:a,frame:0,releasing:false,onDone};playbackSession=session;el.src=a.frames[0];let last=0;
 function next(t){
  if(page!=='playground'||playbackSession!==session)return;
  if(!last)last=t;
  if(t-last>=frameDuration(a,session.frame)){
   const f=nextFrame(session.action,session.frame,session.releasing);
   if(f===null){playbackSession=null;if(session.onDone)session.onDone();else if(id!==resolveDefaultIdle(project))playApproved('idle',true);return}
   session.frame=f;el.src=a.frames[f];last=t;
  }
  raf=requestAnimationFrame(next);
 }
 raf=requestAnimationFrame(next);
}
function setPlayButtonLabel(selector,label){const button=$(selector),text=button.querySelector('.play-action-label');if(text)text.textContent=label;else button.textContent=label;button.setAttribute('aria-label',label);button.title=label}
function resetPlay(){playbackSession=null;cancelAnimationFrame(raf);clearTimeout(playgroundTimer);playState='idle';focusUntil=0;$('#play-pet').className='pet-image';$('#play-pet').src=project.reference.image;$('#little-food').classList.add('hidden');setPlayButtonLabel('#sleep-action','睡眠 · Sleep');$('#sleep-action').disabled=false;$('#focus-clock').textContent='慢慢来';syncFocusControl()}
function pet(){if(playState==='focus'||playState==='focus-ending')resetPlay();if(playState==='sleep'||playState==='waking'){say('再睡五分钟……');return}if(playState==='feeding')return;$('#play-pet').classList.remove('loved');void $('#play-pet').offsetWidth;$('#play-pet').classList.add('loved');say(['你好，我最喜欢的人。','真是美好的一刻。','收到摸摸啦。'][Math.floor(Math.random()*3)],'click');playApproved('happy');$('#activity-status').textContent='♡ 小小的关心，长长的陪伴。'}
function feed(){
 resetPlay();
 playState='feeding';
 say('给我的小点心？','feed');
 $('#play-pet').classList.add('eating');
 $('#little-food').classList.remove('hidden');
 playApproved('eating',true);
 $('#activity-status').textContent='休息一下，吃点东西。';
 playgroundTimer=setTimeout(()=>{
  if(page!=='playground')return;
  resetPlay();
  say('谢谢你的小点心！');
  $('#activity-status').textContent='悠闲地发一会儿呆。';
  playApproved('idle',true);
 },1800);
}
function triggerMotion(trigger){
 if(!['idle','custom','gesture'].includes(playState))return;
 const id=chooseTriggeredAction(project,trigger);if(!id){say(trigger==='click'?'请将已确认的动画设为点击触发。':'',trigger);return}
 resetPlay();playState='gesture';say(actionLabel(project,id),trigger);$('#activity-status').textContent=TRIGGERS[trigger]+' · '+actionLabel(project,id);
 playApproved(id,false,()=>{playState='idle';playApproved('idle',true)});
 if(playbackSession){playbackSession.action={...playbackSession.action,playback:trigger==='click'?'once':'state'};playbackSession.releasing=trigger==='click'}
}
function finishGesture(){if(playState==='gesture'&&playbackSession)playbackSession.releasing=true}
function syncFocusControl(){
 const ready=actionIds(project).filter(id=>exportableAction(project,id)&&project.actions[id].trigger==='focus');
 setPlayButtonLabel('#focus-action',ready.length?'专注 · Focus':'设置专注动画 · Set up Focus');
 $('#focus-action').disabled=false;$('#focus-action').setAttribute('aria-pressed','false');
 if($('#focus-help'))$('#focus-help').textContent=ready.length?'专注动画：'+ready.map(id=>actionLabel(project,id)).join('、')+'。试玩持续 30 秒，可随时结束。':'还没有已确认的专注动画。前往动画阶段，选择「专注」触发并确认动画。';
}
function finishFocus(completed=false){
 if(playState!=='focus')return;
 clearTimeout(playgroundTimer);focusUntil=0;playState='focus-ending';
 setPlayButtonLabel('#focus-action','正在结束……');$('#focus-action').disabled=true;
 $('#focus-clock').textContent=completed?'00:00':'已结束';$('#activity-status').textContent='正在播放专注退出动画。';
 const done=()=>{resetPlay();say(completed?'歇一会儿吧，辛苦啦。':'专注已结束。');$('#activity-status').textContent=completed?'专注时间结束，放松呼吸。':'已结束专注，恢复待机。';playApproved('idle',true)};
 if(playbackSession){playbackSession.releasing=true;playbackSession.onDone=done}else done();
}
function startFocus(){
 if(playState==='focus'){finishFocus();return}
 if(playState==='focus-ending')return;
 const id=chooseTriggeredAction(project,'focus');
 if(!id){
  action=actionIds(project).find(id=>project.actions[id].trigger==='focus')||action;
  go('animation');toast(project.reference.approved?'在「触发方式」选择「专注」，制作并确认动画后即可试玩。':'请先确认角色原图，再设置专注动画。');
  document.querySelector('[data-trigger="focus"]')?.scrollIntoView({block:'center'});
  return;
 }
 resetPlay();playState='focus';focusUntil=Date.now()+30000;
 setPlayButtonLabel('#focus-action','结束专注 · End Focus');$('#focus-action').setAttribute('aria-pressed','true');
 playApproved(id);if(playbackSession)playbackSession.action={...playbackSession.action,playback:'state'};
 say('你忙你的，我在这里陪你。','focus');
 function update(){
  if(page!=='playground'||playState!=='focus')return;
  const seconds=Math.max(0,Math.ceil((focusUntil-Date.now())/1000));
  $('#focus-clock').textContent='00:'+String(seconds).padStart(2,'0');
  $('#activity-status').textContent='专注 · '+actionLabel(project,id)+' · 剩余 '+seconds+' 秒';
  if(seconds)playgroundTimer=setTimeout(update,250);else finishFocus(true);
 }
 update();
}
function restBetweenIdles(){
 if(resolveDefaultIdle(project))playApproved('idle',true);
 else if($('#play-pet'))$('#play-pet').src=project.reference.image;
}
function refreshAfterBatch(message){
 stop();playState='idle';focusUntil=0;markDirty();render();toast(message);
}
function latestPlaygroundBatch(){
 const batch=playgroundUndo.get(project)?.at(-1);
 return batch?.every(({id,before,after})=>project.actions[id]===after&&actionUndo.get(id)?.at(-1)?.value===before)?batch:null;
}
function undoPlaygroundBatch(){
 if(taskBusy||page!=='playground')return false;
 const batch=latestPlaygroundBatch();
 if(!batch)return false;
 for(const {id,before,after} of batch){
  actionUndo.get(id).pop();
  // Keep renames, triggers and direction changes made since applying the batch.
  Object.assign(before,{name:after.name,trigger:after.trigger,direction:after.direction});
  project.actions[id]=before;
 }
 playgroundUndo.get(project).pop();
 refreshAfterBatch('已撤销整批修改 · '+batch.length+' 个动画');return true;
}
function bindPlaygroundBatch(){
 const colors=$('#project-colors'),cutout=$('#project-cutout'),undo=$('#project-batch-undo');
 if(!colors||!cutout||!undo)return;
 const owner=project,reference=project.reference,groups=approvedBatchGroups(project);
 const total=groups.reduce((n,g)=>n+g.frames.size,0);
 $('#project-batch-summary').textContent=total?groups.length+' 个已确认动画 · '+total+' 帧可处理':'确认动画后可批量处理未锁定的帧。';
 colors.disabled=cutout.disabled=!total;
 undo.hidden=!latestPlaygroundBatch();undo.onclick=undoPlaygroundBatch;
 const isCurrent=()=>!taskBusy&&page==='playground'&&project===owner&&project.reference===reference&&colors.isConnected;
 function open(mode){
  if(!total||!isCurrent())return;
  openProjectBatch({mode,reference:reference.image,groups,isCurrent,apply:replacements=>{
   if(!isCurrent())return;
   const changes=reviewedBatchChanges(project,groups,replacements);
   if(!changes.length){toast('动画已更改，请重新预览。');return}
   for(const {id,before,after} of changes){
    rememberAction(id,before);carryFrameWarnings(before,after,true);project.actions[id]=after;
   }
   const history=playgroundUndo.get(project)??[];
   playgroundUndo.set(project,[...history,changes].slice(-5));
   refreshAfterBatch('已确认并更新 '+changes.length+' 个动画 · Ctrl+Z 撤销整批修改');
  }});
 }
 colors.onclick=()=>open('colors');cutout.onclick=()=>open('cutout');
}
function bindPlayground(){
 disposeTabletop=mountTabletop(project,decodeProjectImages);
 const owner=project,settings=petBehavior(project.behavior),{edge,dialogue}=settings;
 const count=Object.values(dialogue.banks).reduce((n,lines)=>n+lines.length,0);
 const summary=$('#behavior-summary');
 if(summary)summary.textContent=({off:'自由移动',snap:'贴边',peek:'探头 · 露出 '+edge.visible+'%'})[edge.mode]+' · '+(dialogue.enabled?count+' 句台词':'台词已关闭');
 const apply=patch=>{
  if(owner!==project||page!=='playground'||taskBusy)return;
  project.behavior=petBehavior({...settings,...patch});refreshAfterBatch('试玩行为已更新。可下载项目备份保留设置。');
 };
 $('#edit-edges')?.addEventListener('click',()=>openEdgeEditor(project,apply));
 $('#edit-dialogue')?.addEventListener('click',()=>openDialogueEditor(project,apply));
 bindPlaygroundBatch();lastIdleAction=resolveDefaultIdle(project);playApproved('idle',true);
 const companion=$('.desktop-companion'),desktop=$('.desktop-preview');
 const touch=$('#pet-touch'),taskbar=desktop?.querySelector('.desktop-taskbar');
 const gestures=bindPetGestures(touch,{start:triggerMotion,finish:finishGesture,click:()=>triggerMotion('click'),dragTarget:companion||touch,
  ...(companion?{edge,onEdge:()=>say('躲在这里啦。','edge'),
   edgeBounds:()=>({minX:-companion.offsetLeft,maxX:desktop.clientWidth-companion.offsetLeft-touch.offsetWidth,
    minY:-companion.offsetTop-touch.offsetTop,maxY:desktop.clientHeight-(taskbar?.offsetHeight||0)-companion.offsetTop-companion.offsetHeight}),
   dragBounds:()=>({minX:12-companion.offsetLeft,maxX:desktop.clientWidth-companion.offsetLeft-companion.offsetWidth-12,
    minY:42-companion.offsetTop,maxY:desktop.clientHeight-companion.offsetTop-companion.offsetHeight-52})}:{})});
 const resize=companion?new ResizeObserver(()=>{if(desktop.clientWidth)gestures.constrain()}):null;if(resize)resize.observe(desktop);
 const talk=dialogue.enabled&&dialogue.interval&&dialogue.banks.idle.length?setInterval(()=>{
  if(playState==='idle'&&!quiet&&!document.querySelector('dialog[open]'))say('','idle');
 },dialogue.interval*1000):null;
 gestureCleanup=()=>{clearTimeout(speechTimer);clearInterval(talk);resize?.disconnect();gestures()};
 idleRotationTimer=setInterval(()=>{
  if(page!=='playground'||playState!=='idle'||playbackSession?.releasing)return;
  if(project.defaultIdle&&playbackSession?.onDone===restBetweenIdles)return;
  const id=chooseTriggeredAction(project,'idle',lastIdleAction);if(!id)return;
  const begin=()=>{lastIdleAction=id;playApproved(id,true,id===resolveDefaultIdle(project)?null:restBetweenIdles);$('#activity-status').textContent='随机待机 · '+actionLabel(project,id)};
  if(playbackSession){playbackSession.releasing=true;playbackSession.onDone=begin}else begin();
 },8000);
 say('你好呀。','hello');$('#pet-action').onclick=pet;$('#feed-action').onclick=feed;
 $('#sleep-action').onclick=()=>{
  if(playState==='waking')return;
  if(playState==='sleep'){
   playState='waking';setPlayButtonLabel('#sleep-action','正在醒来……');$('#sleep-action').disabled=true;say('伸个懒腰，醒来啦……');
   const done=()=>{resetPlay();say('新的一刻，精神满满。');$('#activity-status').textContent='醒来啦，很高兴见到你。';playApproved('idle',true)};
   if(playbackSession){playbackSession.releasing=true;playbackSession.onDone=done}else done();
  }else{
   resetPlay();playState='sleep';setPlayButtonLabel('#sleep-action','唤醒 · Wake');say('小睡一下，呼呼……','sleep');$('#activity-status').textContent='慢慢睡去，轻轻呼吸。';
   playApproved('sleeping',true,()=>{resetPlay();playApproved('idle',true)});
  }
 };
 $$('[data-play-custom]').forEach(b=>b.onclick=()=>{resetPlay();playState='custom';say(actionLabel(project,b.dataset.playCustom));playApproved(b.dataset.playCustom,false,()=>{playState='idle';playApproved('idle',true)})});
 $('#release-custom')?.addEventListener('click',()=>{if(playState==='focus'||playState==='focus-ending'){finishFocus();return}if(playbackSession){playbackSession.releasing=true;playbackSession.onDone=()=>{resetPlay();playApproved('idle',true)}}});
 $('#focus-action').onclick=()=>{gestures.reveal();startFocus()};syncFocusControl();
 $('#quiet-toggle').onclick=e=>{quiet=!quiet;e.currentTarget.classList.toggle('on',quiet);e.currentTarget.setAttribute('aria-checked',quiet);$('#speech').classList.toggle('hidden',quiet||!dialogue.enabled||!$('#speech').textContent)};
 $('#to-animations').onclick=()=>go('animation');
}
function download(blob,name){const a=document.createElement('a'),url=URL.createObjectURL(blob);a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000)}
const filename=()=>project.name.replace(/[^a-z0-9\u4e00-\u9fff_-]+/gi,'-').slice(0,40)||'petform';
function openExport(){generationWorkspace.restore();const count=actionIds(project).filter(id=>exportableAction(project,id)).length;$('#export-icon').src=project.reference.image;$('#export-summary-text').textContent=project.name+' · 原图 v'+project.reference.version+' · '+count+'/'+actionIds(project).length+' 个动画已确认。';
 if(project.defaultIdle)$('#export-summary-text').textContent+=resolveDefaultIdle(project)===project.defaultIdle?
  '默认待机 · '+actionLabel(project,project.defaultIdle)+'（循环）':'所选默认待机尚未确认，将使用自动待机。';
 $('#download-sheet').disabled=!exportableAction(project,action);
 openMotionDialog($('#export-dialog'));generationWorkspace.sync()}
$('#new-pet').onclick=()=>{if(taskBusy){toast('请等待当前操作完成。');return}$('#new-pet-name').value='';openMotionDialog($('#new-pet-dialog'));$('#new-pet-name').focus()};
$('#close-new-pet').onclick=$('#cancel-new-pet').onclick=()=>closeMotionDialog($('#new-pet-dialog'));
$('#new-pet-form').onsubmit=async e=>{
 e.preventDefault();if(taskBusy){toast('请等待当前操作完成。');return}
 const name=truncateText($('#new-pet-name').value.trim());if(!name){$('#new-pet-name').focus();return}
 const next={format:'petform-project',schemaVersion:2,styleId:DEFAULT_STYLE,name,characterPrompt:'',reference:{image:canvas().toDataURL('image/png'),empty:true,approved:false,version:1,styleNotes:''},actions:emptyActions(),history:[],updatedAt:null};
 const backup=e.submitter?.id!=='create-without-backup';
 if(backup){try{download(new Blob([JSON.stringify({...project,exportedAt:new Date().toISOString()},null,2)],{type:'application/json'}),filename()+'.petform.json')}catch{toast('备份下载失败，当前宠物未更改。');return}}
 rememberCharacter(project);
 stop();actionUndo.clear();deletedActions.length=0;disclosureState.clear();pendingImport=null;project=next;action='idle';frame=0;speed=1;quiet=false;page='character';
 await closeMotionDialog($('#new-pet-dialog'));markDirty();go('character');$('#pet-name').focus();toast(backup?'新宠物已创建，上一只宠物的备份已下载。':'新宠物已创建，未下载备份。');
};
$('#save-project').onclick=save;
$('#export-project').onclick=openExport;
$('#close-export').onclick=()=>closeMotionDialog($('#export-dialog'));
$('#download-json').onclick=()=>{download(new Blob([JSON.stringify({...project,history:[],exportedAt:new Date().toISOString()},null,2)],{type:'application/json'}),filename()+'.petform.json');toast('项目已下载，请保留为可编辑备份。')};
$('#download-sheet').onclick=async()=>{if(!exportableAction(project,action))return;try{const frames=project.actions[action].frames,c=canvas(frames.length*320,320),x=c.getContext('2d');x.imageSmoothingEnabled=smoothPet(project.styleId);const images=await Promise.all(frames.map(loadImage));images.forEach((im,i)=>x.drawImage(im,i*320,0,320,320));c.toBlob(b=>{if(b)download(b,filename()+'-'+action+'-'+frames.length+'x1.png')},'image/png')}catch(e){toast(e.message)}};
$('#character-file').onchange=e=>{if(e.target.files[0])loadCharacter(e.target.files[0]);e.target.value=''};
$('#frames-file').onchange=e=>{if(e.target.files.length)importFrames(e.target.files);e.target.value=''};
$('#import-project').onclick=()=>$('#project-file').click();
$('#project-file').onchange=async e=>{if(blockedByTask()){e.target.value='';return}const file=e.target.files[0];e.target.value='';if(!file)return;if(file.size>28*1024*1024){toast('项目文件需小于 28 MB。');return}try{const next=validateProject(JSON.parse(await file.text()));await decodeProjectImages(next);if(blockedByTask())return;if(dirty&&!confirm('打开此项目将替换未保存的修改，如需保留，请先导出备份。'))return;rememberCharacter(project);stop();actionUndo.clear();deletedActions.length=0;project=next;rememberCharacter(project);page='character';action='idle';markDirty();render();toast('项目已打开，保存后可在此浏览器继续使用。')}catch(err){toast('无法打开项目：'+err.message)}};
$$('[data-page]').forEach(b=>b.onclick=()=>go(b.dataset.page));
$('.brand').onclick=e=>{e.preventDefault();go('character')};
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue=''}});
for(const version of [...project.history].reverse())rememberCharacter({...project,...version},'legacy');
render();if(loadError)toast(loadError);else if(project.updatedAt)$('#save-status').textContent='已从此浏览器恢复';


let pendingImport=null;
async function readImportImage(file){
  if(!file||file.size>8*1024*1024||!['image/png','image/jpeg','image/webp'].includes(file.type))throw new Error('请选择不超过 8 MB 的 PNG、JPEG 或 WebP 图片。');
  const url=URL.createObjectURL(file);let im;try{im=await loadImage(url)}finally{URL.revokeObjectURL(url)}
  if(im.width>8192||im.height>8192||im.width*im.height>32000000)throw new Error('图片总像素不能超过 3200 万，单边不能超过 8192 像素。');
  return im;
}
async function prepareCharacter(file){
 if(blockedByTask())return;taskBusy=true;
 try{
  const im=await readImportImage(file);
  const matchUpload=$('#pet-style')?.value===MATCH_UPLOAD;
  stageCharacterImage(im,'',{styleId:matchUpload?MATCH_UPLOAD:project.styleId});
 }catch(e){toast(e.message)}finally{endTask()}
}
function stageCharacterImage(im,styleNotes='',{live=false,open=true,preserveFit=false,styleId=project.styleId,autoTolerance=styleId===MATCH_UPLOAD,poseTarget=null,keepAlpha=false}={}){
 if(im.width>8192||im.height>8192||im.width*im.height>32000000)throw new Error('图片总像素不能超过 3200 万，单边不能超过 8192 像素。');
 const size=importPreviewSize(im.width,im.height),c=canvas(size.width,size.height),x=c.getContext('2d');x.imageSmoothingEnabled=smoothPet(styleId);x.drawImage(im,0,0,c.width,c.height);
 pendingImport={canvas:c,data:x.getImageData(0,0,c.width,c.height),result:null,live,preserveFit,styleId,autoTolerance,poseTarget,ready:false};
 $('#import-source').src=c.toDataURL('image/png');$('#style-note').value=styleNotes;
 $('#import-remove').checked=!preserveFit&&!keepAlpha;$('#import-tolerance').value=28;$('#import-size').value=100;updateImportPreview();setImportMode();if(open)openMotionDialog($('#image-import-dialog'));
}
function updateImportPreview(){
 if(!pendingImport)return;
 const {canvas:c,data}=pendingImport.ai&&$('#import-remove').checked?pendingImport.ai:pendingImport;
 const result=$('#import-remove').checked?removeBackground(data.data,c.width,c.height,pendingImport.autoTolerance?'auto':+$('#import-tolerance').value):{pixels:new Uint8ClampedArray(data.data),confidence:false,reason:'已保留原始背景。'};pendingImport.result=result;
 const cutout=canvas(c.width,c.height),cx=cutout.getContext('2d');cx.putImageData(new ImageData(result.pixels,c.width,c.height),0,0);
 const hasAlpha=someTransparent(result.pixels),assessment=assessPetStyle(result.pixels,c.width,c.height,{styleId:pendingImport.styleId,backgroundSeparated:hasAlpha||result.confidence});
 const p=canvas(PET_SIZE,PET_SIZE),x=p.getContext('2d');x.imageSmoothingEnabled=smoothPet(pendingImport.styleId);
 const size=Number($('#import-size').value);
 if(assessment.bounds){
  if((pendingImport.preserveFit&&c===pendingImport.canvas)||(pendingImport.poseTarget&&c.width===PET_SIZE&&c.height===PET_SIZE)){const scale=size/100;x.drawImage(cutout,(PET_SIZE-c.width*scale)/2,(PET_SIZE-24)*(1-scale),c.width*scale,c.height*scale)}
  else{const fit=fitPetBounds(assessment.bounds,c.width,c.height,size);x.drawImage(cutout,fit.x,fit.y,c.width*fit.scale,c.height*fit.scale)}
 }
 pendingImport.ready=assessment.ready&&(!pendingImport.poseTarget||hasAlpha);pendingImport.preview=p;$('#import-preview').src=p.toDataURL('image/png');$('#import-detection').textContent=result.reason;
 $('#import-baseline').textContent=assessment.issues.length?'请检查画面：'+assessment.issues.join(' '):'画布已调整，请确认主体清晰，且为单个角色。';
 if(size>100)$('#import-baseline').textContent+=' 放大后会缩小默认 24 像素边距，请检查四周边缘。';
 if(pendingImport.poseTarget&&!hasAlpha)$('#import-baseline').textContent='Remove the background before using this image.';
 $('#apply-image-import').disabled=!pendingImport.ready;
 if(pendingImport.autoTolerance&&result.tolerance!==undefined)$('#import-tolerance').value=result.tolerance;
 $('#import-tolerance-label').textContent=pendingImport.autoTolerance?'自动 · Auto'+(result.tolerance===undefined?'':' ('+result.tolerance+')'):$('#import-tolerance').value;
 $('#import-size-label').textContent=size+'%';
}
function someTransparent(pixels){for(let i=3;i<pixels.length;i+=4)if(pixels[i]<128)return true;return false}
function setImportMode(){
 const live=!!pendingImport?.live;
 const match=pendingImport?.styleId===MATCH_UPLOAD,target=pendingImport?.poseTarget;
 const title=$('#image-import-title');
 title.dataset.originalTitle??=title.textContent;
 const label=target?'frame '+(target.index+1):'';
 title.textContent=target?'Prepare '+label:title.dataset.originalTitle;
 const characterDetails=$('#style-note')?.closest?.('label');
 if(characterDetails)characterDetails.hidden=!!target;
 $('#image-import-dialog').dataset.petStyle=pendingImport?.styleId??project.styleId;
 $('#ai-adapt-style').hidden=match||!!target;
 $('#import-retention-note').textContent=live?'角色已放入画布。有效调整会自动更新并保存；关闭面板会保留当前角色。':'可直接使用处理后的角色。AI 修订完成后会自动放入画布；失败或取消不会替换现有角色。';
 $('#apply-image-import').textContent=live?'完成调整 · Done':match&&project.styleId!==MATCH_UPLOAD?'保留画风并创建副本 · Use as a new pet':'使用此角色 · Use character';
 if(target){$('#import-retention-note').textContent='Preview and adjust the cutout before applying it to this animation.';$('#apply-image-import').textContent='Use '+label;}
 $('#cancel-image-import').textContent=live?'关闭 · Close':'取消 · Cancel';
}
function publishCharacterPreview(){
 if(!pendingImport?.ready||pendingImport.poseTarget)return false;
 const image=pendingImport.preview.toDataURL('image/png'),notes=$('#style-note').value.trim();
 if(project.reference.image===image&&(project.reference.styleNotes||'')===notes){if(pendingImport.historyKind){rememberCharacter(project,pendingImport.historyKind);pendingImport.historyKind=null}return true;}
 rememberCharacter(project);
 stop();actionUndo.clear();deletedActions.length=0;action='idle';frame=0;project=replaceReference(project,image,notes);
 rememberCharacter(project,pendingImport.historyKind||'saved');pendingImport.historyKind=null;page='character';markDirty();render();
 if(pendingImport.live)save({silent:true});
 return true;
}
function reviseImportPreview(){
 if(taskBusy)return;
 updateImportPreview();if(pendingImport?.live)publishCharacterPreview();
}
async function refineCharacter(){
 if(blockedByTask()||project.reference.empty)return;taskBusy=true;
 try{const image=await loadImage(project.reference.image);stageCharacterImage(image,project.reference.styleNotes||'',{live:true,preserveFit:true})}
 catch(e){toast(e.message)}finally{endTask()}
}
function applyCharacterImport(){
 if(taskBusy||!pendingImport?.ready)return;
 if(pendingImport.poseTarget){
  if(!isCurrentPoseTarget(pendingImport.poseTarget)){toast('The animation changed. Open the key pose again.');closeMotionDialog($('#image-import-dialog'));return;}
  const image=pendingImport.preview.toDataURL('image/png');
  const index=pendingImport.poseTarget.index;pendingImport=null;setKeyPose(index,image);closeMotionDialog($('#image-import-dialog'));return;
 }
 if(pendingImport.styleId===MATCH_UPLOAD&&project.styleId!==MATCH_UPLOAD){void restylePet(MATCH_UPLOAD,pendingImport);return}
 if(!publishCharacterPreview())return;
 pendingImport=null;closeMotionDialog($('#image-import-dialog'));toast('角色已放入画布，请检查并确认原图。');
}
document.addEventListener('paste',e=>{
 if(page!=='character'||$('#image-import-dialog').open||$('#export-dialog').open)return;
 const item=[...(e.clipboardData?.items||[])].find(i=>i.kind==='file'&&/^image\//.test(i.type));
 if(item){e.preventDefault();prepareCharacter(item.getAsFile())}
});
$('#import-remove').onchange=reviseImportPreview;
$('#import-tolerance').oninput=()=>{if(pendingImport)pendingImport.autoTolerance=false;updateImportPreview()};
$('#import-size').oninput=updateImportPreview;
$('#import-tolerance').onchange=()=>{if(pendingImport)pendingImport.autoTolerance=false;reviseImportPreview()};
$('#import-size').onchange=reviseImportPreview;
$('#style-note').onchange=()=>{if(!taskBusy&&pendingImport?.live)publishCharacterPreview()};
$('#apply-image-import').onclick=applyCharacterImport;
$('#close-image-import').onclick=$('#cancel-image-import').onclick=()=>closeMotionDialog($('#image-import-dialog'));
$('#image-import-dialog').addEventListener('close',()=>pendingImport=null);

function showGenerationWait(kind,recover,onCancel=()=>{}){
 const dialog=$('#generation-wait'),status=$('#generation-status'),started=Date.now(),cancel=$('#cancel-generation');
 cancel.disabled=false;cancel.textContent='取消本次操作 · Cancel';cancel.onclick=()=>{cancel.disabled=true;cancel.textContent='正在取消……';onCancel()};
 $('#generation-cancel-note').hidden=recover;
 const nested=!!document.querySelector('dialog[open]');$('#hide-generation').hidden=nested;
 $('#generation-wait-help').textContent=nested?'按 Esc 可取消本次操作，返回编辑。':'按 Esc 可取消；收起面板会继续生成，点击顶部进度可再次打开。';
 const titles={character:'召唤角色 · Summoning your character',frames:'赋予生命 · Bringing your pet to life',cutout:'清除背景 · Clearing the enchanted mist',style:'绘制角色副本 · Restyling your pet',pose:'打磨细节 · Refining a little detail'};
 $('#generation-title').textContent=recover?'恢复作品 · Recovering your saved artwork':titles[kind]||'创作中 · Creating your artwork';
 $('#generation-detail').textContent=recover?'正在载入已保存的图像，不会发起新的生成请求。':'图像服务正在绘制，可能需要几分钟。';
 const tick=()=>{const seconds=Math.floor((Date.now()-started)/1000),elapsed=Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');$('#generation-elapsed').textContent=elapsed+' 已用时';status.textContent='✦ '+(recover?'正在恢复':'正在生成')+' · '+elapsed;if(seconds>=180&&!recover)$('#generation-detail').textContent='仍在等待图像服务返回结果，请勿重复生成。'};
 generationWorkspace.start(onCancel);if(page==='animation')refreshAnimationPreview();
 tick();status.hidden=false;status.setAttribute('aria-label','查看生成进度');openMotionDialog(dialog);const timer=setInterval(tick,1000);
 dialog.oncancel=()=>cancel.onclick?.();
 status.onclick=()=>{if(!dialog.open)openMotionDialog(dialog)};$('#hide-generation').onclick=()=>closeMotionDialog(dialog);
 return ()=>{clearInterval(timer);generationWorkspace.settling();dialog.oncancel=null;cancel.disabled=true;cancel.onclick=null;const closing=closeMotionDialog(dialog);status.hidden=true;status.onclick=null;return closing};
}
function matchingSheet(){
 return lastSheet&&lastSheet.reference===project.reference&&lastSheet.id===action?lastSheet:null;
}
function consent(description){
 return confirmDemo(provider()+' · '+description+' 本次请求将发送至 OpenAI，消耗 ChatGPT 额度或产生 API 费用。','确认生成','生成一次');
}

// Only send the fields the paired image job needs. Timeline images, history,
// custom anchors and project metadata stay in this browser.
async function requestAI(kind,image,actionId,recover=false,extra={}){
 if(recover){
  const saved=matchingSheet();
  if(!saved||saved.id!==actionId)throw new Error('当前标签页没有匹配的图集。');
  return {image:saved.image,poseCount:saved.count,localCutout:true};
 }
 if(!provider())throw new Error('请先在顶部连接 AI。');
 const styleId=extra.styleId??project.styleId;
 const matteColor=project.matteColor==='transparent'?'auto':project.matteColor??'auto';
 const body={kind,image,styleId,matteColor};
 const descriptions={
  character:image?'发送当前原图和描述，绘制一个新角色。':'根据描述绘制一个新角色。',
  frames:'发送原图和动作描述，绘制 '+extra.poseCount+' 个姿势，保留已固定的关键帧。',
  pose:'发送原图、当前帧、选区和修复描述。',
  style:'发送当前角色图和风格描述，绘制独立的风格副本。'
 };
 if(kind==='character')body.prompt=extra.prompt;
 else if(kind==='frames')Object.assign(body,{actionName:extra.actionName,direction:extra.direction,poseCount:extra.poseCount});
 else if(kind==='pose')Object.assign(body,{pose:extra.pose,scope:extra.scope,mask:extra.mask,direction:extra.direction});
 else if(kind==='style')body.styleNotes=extra.styleNotes;
 else throw new Error('不支持此图像操作。');
 if(!await consent(descriptions[kind]))throw new Error('已取消，未发起生成。');
 const finish=showGenerationWait(kind,false,cancelGeneration);
 try{
  const decoded=await loadImage(await generate(body));
  return {image:decoded,localCutout:true,poseCount:extra.poseCount};
 }finally{await finish()}
}
async function generateStartingCharacter(){
 if(taskBusy)return;
 if(project.styleId===MATCH_UPLOAD&&project.reference.empty){$('#character-file').click();return}
 if(!provider())return demoCharacter();
 const prompt=project.characterPrompt?.trim();if(!prompt||prompt.length<3){toast('请先描述角色。');return}
 const owner=project;taskBusy=true;$('#character-ai-status').textContent='正在创建角色，可在等待面板查看进度。';const button=$('#generate-character');button.disabled=true;button.textContent='正在绘制角色……';
 try{
  const {image,localCutout,alphaStatus}=await requestAI('character',owner.styleId===MATCH_UPLOAD?owner.reference.image:undefined,undefined,false,{prompt});if(owner!==project)throw new Error('项目已更改，生成的角色未应用。');
  stageCharacterImage(image,prompt.slice(0,500),{live:true,open:false,keepAlpha:!!alphaStatus,autoTolerance:localCutout||owner.styleId===MATCH_UPLOAD});
  pendingImport.historyKind='generated';
  // Keep a usable original if automatic background removal erases the subject.
  if(!pendingImport.ready){$('#import-remove').checked=false;updateImportPreview()}
  if(!publishCharacterPreview())throw new Error('生成结果没有可见角色，已保留现有作品。');
  pendingImport=null;await historyWrites;
  $('#character-ai-status').textContent=(alphaStatus||'')+'角色已放入画布。可直接确认原图，或选择「调整角色」。';
  stopCompletionCelebration=playPixelCelebration($('#drop-zone'));
 }
 catch(e){toast(e.message);if($('#character-ai-status'))$('#character-ai-status').textContent=uiMessage(e.message)}
 finally{endTask();if(button.isConnected)button.disabled=false}
}
async function generateAIFrames(recover=false){
 if(taskBusy)return;const reference=project.reference,id=action;if(!reference.approved)return;
 const pins=interiorSlots(project.actions[id]),pinnedCells=pins.flatMap((pin,i)=>pin?[i+1]:[]);
 if(pins.every(Boolean)){
  if(recover)return;
  if(project.actions[id].frames.length&&!confirm('Replace the timeline with your keyframes?'))return;
  installPoses(id,reference,pins,'imported');stop();frame=0;markDirty();render();toast('All poses supplied. No generation needed.');return;
 }
 if(!recover&&!provider())return demoFramesFlow();
 if(recover&&!matchingSheet()){toast('当前标签页没有匹配的图集。');return}
 if(project.actions[id].frames.length&&!confirm(recover?'使用本页上次生成的图集重建时间轴？保留固定关键帧，重置姿势时长。不会消耗生成额度，修改可撤销。':'重新生成时间轴？保留已放置的关键帧，补全 '+(pins.length-pinnedCells.length)+' 个空位。时长设置将重置，可撤销。'))return;
 taskBusy=true;const b=$(recover?'#recover-ai':'#generate-ai');b.disabled=true;b.textContent=recover?'正在恢复图集……':'正在补全 '+(pins.length-pinnedCells.length)+' 个姿势……';
 try{
  const owner=project,existing=project.actions[id],count=existing.poseCount??6;
  const direction=existing.direction||'';
  const customStart=!!existing.firstPose,customEnd=!!existing.lastPose;
  const generated=await requestAI('frames',reference.image,id,recover,recover?{}:{poseCount:count,direction,actionName:actionLabel(project,id)}),im=generated.image;
  if(reference!==project.reference)throw new Error('原图已更改，生成的帧未被应用。');
  if(owner!==project||project.actions[id]!==existing)throw new Error('The animation changed before generation finished. No poses were replaced.');
  if(recover&&pinnedCells.length&&generated.poseCount!==count)throw new Error('保存的图集包含 '+generated.poseCount+' 个姿势。请先匹配姿势数量，当前关键帧已保留。');
  if(!recover&&generated.poseCount!==count)throw new Error('The returned pose count did not match. No poses were replaced.');
  const cells=gridCells(im.width,im.height,generated.poseCount);
  const originalImage=await loadImage(reference.image),originalCanvas=canvas(),ox=originalCanvas.getContext('2d');ox.imageSmoothingEnabled=smoothPet(project.styleId);ox.drawImage(originalImage,0,0,320,320);
  const originalBounds=alignmentBounds(ox.getImageData(0,0,320,320).data,320,320);
  const poses=[],warnings=[];
  const sizing=[];
  const reveal=!customEnd&&existing.lockEnd&&!pins[0]&&!pins.at(-1)&&!pins.at(-2)&&
   cells.every(c=>c.width===cells[0].width&&c.height===cells[0].height);
  for(const [poseIndex,cell] of cells.entries()){
   if(pins[poseIndex]){poses.push(null);if(reveal)sizing.push(null);continue}
   const source=canvas(cell.width,cell.height),sx=source.getContext('2d');sx.imageSmoothingEnabled=smoothPet(project.styleId);sx.drawImage(im,cell.x,cell.y,cell.width,cell.height,0,0,cell.width,cell.height);
   const data=sx.getImageData(0,0,cell.width,cell.height);
   const pixels=generated.localCutout?prepareGeneratedPixels(data.data,cell.width,cell.height,true):data.data;
   if(generated.localCutout)sx.putImageData(new ImageData(pixels,cell.width,cell.height),0,0);
   const bounds=opaqueBounds(pixels,cell.width,cell.height);
   if(!bounds)throw new Error('生成结果包含空白姿势，已保留现有帧。');
   if(reveal||!sizing.length)sizing.push(measurePose(pixels,cell.width,cell.height));
   try{requirePoseCellSeparation(bounds,cell,im.width,im.height,poseIndex)}
   catch{warnings.push({poseIndex,message:'姿势 '+(poseIndex+1)+' 接触图集分格边缘，请检查裁切和相邻姿势的残片。'})}
   poses.push({source,bounds});
  }
  const transform=settledReturnTransform(originalBounds,sizing,reveal?cells[0]:null,{customStart})
   ??alignmentTransform(originalBounds,sizing[0].bounds);
  if(!transform.tiles)poses.forEach((pose,poseIndex)=>{if(!pose)return;const {bounds}=pose;if(bounds.left*transform.scale+transform.x<0||bounds.top*transform.scale+transform.y<0||(bounds.right+1)*transform.scale+transform.x>320||(bounds.bottom+1)*transform.scale+transform.y>320)warnings.push({poseIndex,message:'当前尺寸超出画布，请向内修复被裁切的细节；画面未自动缩小。'})});
  const middle=poses.map((pose,i)=>{
   if(!pose)return pins[i];
   const {source}=pose,c=canvas(),x=c.getContext('2d');x.imageSmoothingEnabled=smoothPet(project.styleId);
   drawAlignedPose(x,source,transform);
   return c.toDataURL('image/png');
  });
  installPoses(id,reference,middle,'ai-generated');
  lastSheet={reference,id,image:im,count:generated.poseCount};
  if(warnings.length)generationWarnings.set(project.actions[id],warnings.map(v=>({image:middle[v.poseIndex],message:v.message})));
  markDirty();if(page==='animation'&&action===id){stop();frame=0;render()}toast(generated.alphaStatus?generated.alphaStatus+'请检查动画后确认。':recover?'已恢复 AI 图集，请检查动作、对齐和角色一致性后确认。':'AI 草稿已就绪。若颜色有偏差，可在时间轴点击「匹配原色」。');
  if(!recover&&!warnings.length&&page==='animation'&&action===id)stopCompletionCelebration=playPixelCelebration($('#animation-stage'));
 }catch(e){toast(e.message);if($('#ai-status'))$('#ai-status').textContent=uiMessage(e.message)}finally{endTask();if(b.isConnected){b.disabled=false;if(recover)b.textContent='恢复图集 · Recover'}}
}
async function generateRestyledOriginal(input,styleId,notes){
  const original=await loadImage(input),preview=canvas(),draw=preview.getContext('2d');
  const ratio=Math.min(320/original.width,320/original.height),w=original.width*ratio,h=original.height*ratio;
  draw.imageSmoothingEnabled=smoothPet(styleId);draw.drawImage(original,(320-w)/2,(320-h)/2,w,h);
  const result=await requestAI('style',preview.toDataURL('image/png'),undefined,false,{styleId,styleNotes:notes});
  const im=result.image,c=canvas(im.width,im.height),ctx=c.getContext('2d');
  ctx.drawImage(im,0,0);
  const pixels=prepareGeneratedPixels(ctx.getImageData(0,0,c.width,c.height).data,c.width,c.height,result.localCutout);
  const {bounds}=assessPetStyle(pixels,c.width,c.height,{styleId,backgroundSeparated:true});
  if(!bounds)throw new Error('生成结果没有可见角色。');
  ctx.putImageData(new ImageData(pixels,c.width,c.height),0,0);
  const fit=fitPetBounds(bounds,c.width,c.height),out=canvas(),drawing=out.getContext('2d');
  drawing.imageSmoothingEnabled=smoothPet(styleId);
  drawing.drawImage(c,fit.x,fit.y,c.width*fit.scale,c.height*fit.scale);
  return out.toDataURL('image/png');
}
async function restylePet(styleId,staged=null){
 if(blockedByTask())return;
 if(styleId!==MATCH_UPLOAD&&!provider()){openProviderSettings();return}
 const source=project,notes=staged?$('#style-note').value.trim():source.reference.styleNotes;
 const input=staged?(staged.ready?staged.preview:staged.canvas).toDataURL('image/png'):source.reference.image;
 taskBusy=true;
 try{
  // Preserve the source before creating a separate pet.
  if(!source.reference.empty)await rememberCharacter(source);
  const image=styleId===MATCH_UPLOAD?input:await generateRestyledOriginal(input,styleId,notes);
  if(source!==project||(staged&&staged!==pendingImport))return;
  const next=source.reference.empty?replaceReference({...source,styleId},image,notes):restyledCopy(source,styleId,image,crypto.randomUUID(),notes);
  await rememberCharacter(next,'style');
  if(source!==project)return;
  if(staged)await closeMotionDialog($('#image-import-dialog'));
  stop();actionUndo.clear();deletedActions.length=0;pendingImport=null;
  project=next;page='character';action='idle';frame=0;markDirty();render();save({silent:true});
  toast('已保存新形象，请确认原图后制作动画。');
 }catch(e){toast(e.message);if(staged)$('#import-detection').textContent=uiMessage(e.message)}
 finally{endTask()}
}
$('#ai-adapt-style').onclick=()=>{if(pendingImport&&!pendingImport.poseTarget)restylePet(project.styleId,pendingImport)};
async function reviseSelectedPose(){
 if(taskBusy)return;const owner=project,id=action,index=frame,previous=project.actions[id],reference=project.reference;
 if(!reference.approved||lockedFrame(previous,index)||!previous.frames[index])return;
 stop();const isCurrent=()=>owner===project&&reference===project.reference&&project.actions[id]===previous&&previous.frames[index]===image;
 const image=previous.frames[index];
 try{await openPoseRevision({image,isCurrent,request:async extra=>{
  if(taskBusy)throw new Error('请等待当前操作完成。');taskBusy=true;
  try{const generated=await requestAI('pose',reference.image,id,false,{...extra,styleNotes:reference.styleNotes||''});
   const c=canvas(),x=c.getContext('2d');x.imageSmoothingEnabled=smoothPet(project.styleId);x.drawImage(generated.image,0,0,320,320);
   if(generated.localCutout){const p=x.getImageData(0,0,320,320);x.putImageData(new ImageData(prepareGeneratedPixels(p.data,320,320,true),320,320),0,0)}
   return c;
  }finally{endTask()}
 },apply:replacement=>{if(!isCurrent())return;const next=replaceSelectedPose(previous,index,replacement);rememberAction(id,previous);project.actions[id]=next;if(generationWarnings.has(previous))generationWarnings.set(next,generationWarnings.get(previous));frame=index;markDirty();render();toast('已修复一帧，请检查动作后确认；可在当前帧工具中撤销。')}})}catch(e){toast(e.message)}
}

async function playSample(kind,apply){
 if(taskBusy)return;
 const owner=project,reference=owner.reference,id=action;
 let cancelled=false,done;
 taskBusy=true;
 const finish=showGenerationWait(kind,false,()=>{cancelled=true;done?.()});
 $('#generation-detail').textContent='正在准备内置 Mochi 样例。不会调用 AI，也不会根据描述绘制。';
 try{
  await new Promise(resolve=>{done=resolve;setTimeout(resolve,1100)});
  await finish();
  if(cancelled||owner!==project||reference!==project.reference||id!==action||page!==(kind==='character'?'character':'animation'))return;
  await apply(reference,id);
 }catch(e){toast(e.message)}finally{endTask()}
}
async function demoCharacter(){
 return playSample('character',async()=>{
  stageCharacterImage(await loadImage(demo()),'内置 Mochi 演示样例');
  $('#import-detection').textContent='内置示例已准备好。检查画布后选择「使用此角色」。';
 });
}
async function demoFramesFlow(){
 if(project.reference.image!==demo()){toast('Mochi 样例只适用于默认角色。上传的角色请使用「本地动作」，或连接 AI。');return}
 if(project.actions[action].frames.length&&!await confirmDemo('用内置 Mochi 样例替换当前动作？已固定的关键帧会保留，修改可撤销。'))return;
 return playSample('frames',(reference,id)=>{
  const poses=demoFrames(ACTIONS.includes(id)?id:'idle').slice(1,7);
  const pins=interiorSlots(project.actions[id]);
  const middle=pins.map((pin,i)=>pin??poses[Math.round(i*(poses.length-1)/(pins.length-1))]);
  installPoses(id,reference,middle,'motion-study');stop();frame=0;markDirty();render();
  toast('Mochi 样例草稿已就绪。播放、逐帧检查，再确认动画。');
 });
}

function enhanceDemo(){
 const label=(id,text)=>{const node=document.getElementById(id);if(node)node.textContent=text};
 const active=provider(),count=$('#pose-count');
 if(!(project.styleId===MATCH_UPLOAD&&project.reference.empty))label('generate-character',active?'生成角色 · '+active:'体验 Mochi 样例 · Demo');
 if(!interiorSlots(project.actions[action]).every(Boolean))label('generate-ai',active?'生成 '+(count?.value||6)+' 个姿势 · '+active:'体验 Mochi 样例 · Demo');
 if(!taskBusy){
  const status=$('#ai-status');
  if(status&&(!status.dataset.demoMessage||status.dataset.demoMessage===status.textContent)){
   status.textContent=status.dataset.demoMessage=active?'生成后请播放检查，再确认动画。':'内置样例适用于 Mochi。上传的角色可用「本地动作」或连接 AI。';
  }
  const info=$('#character-ai-status');
  if(info&&(!info.dataset.demoMessage||info.textContent===info.dataset.demoMessage)){
   info.textContent=info.dataset.demoMessage=active?'发送角色描述后绘制。检查结果与去背效果，满意后再使用。':'样例不会根据描述绘制。点击顶部「连接 AI」生成自己的角色。';
  }
 }
 label('check-ai',active?'管理连接':'连接 AI');
 if($('#recover-ai'))$('#recover-ai').hidden=!matchingSheet();
 document.querySelectorAll('[data-demo-page]').forEach(b=>b.setAttribute('aria-current',b.dataset.demoPage===page?'step':'false'));
 const messages={character:'01 · 试玩 Mochi、上传图片，或连接 AI 生成自己的角色。',animation:'02 · 切换动作、滚轮选帧、调整速度，修改后确认动画。',playground:'03 · 点击、长按或拖动 Mochi，也可以切换动作试玩。'};
 const guide=$('#demo-step');if(guide)guide.textContent=messages[page];
}
async function resetMochi(){
 if(taskBusy){toast('请等待当前操作完成。');return}
 if(!await confirmDemo('重置此标签页为默认 Mochi？当前编辑会被替换；已保存的浏览器备份不变。'))return;
 stop();actionUndo.clear();deletedActions.length=0;
 project=sampleProject();lastSheet=null;
 action='idle';frame=0;speed=1;quiet=false;markDirty();go('character');toast('Mochi 已重置。点击保存可覆盖此浏览器的试玩备份。');
}
$('#demo-reset').onclick=resetMochi;
document.addEventListener('petform-provider',enhanceDemo);
$('#demo-help').onclick=()=>openMotionDialog($('#demo-guide'));
$('#demo-guide-close').onclick=()=>closeMotionDialog($('#demo-guide'));
$$('[data-demo-page]').forEach(b=>b.onclick=()=>go(b.dataset.demoPage));
function confirmDemo(message,heading="确认操作",accept="继续"){return new Promise(resolve=>{const d=document.createElement("dialog");d.className="demo-guide";const title=document.createElement("h2");title.textContent=heading;const p=document.createElement("p");p.textContent=message;const yes=document.createElement("button"),no=document.createElement("button");yes.className="button button-dark";no.className="button button-outline";yes.textContent=accept;no.textContent="取消";const finish=async value=>{await closeMotionDialog(d);d.remove();resolve(value)};yes.onclick=()=>finish(true);no.onclick=()=>finish(false);d.addEventListener("cancel",e=>{e.preventDefault();void finish(false)});d.append(title,p,yes,no);document.body.append(d);void openMotionDialog(d)})}
