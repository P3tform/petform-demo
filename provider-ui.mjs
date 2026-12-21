import {openMotionDialog,closeMotionDialog} from './contextual-workspace.mjs';

const open=document.querySelector('#provider-settings');
const dialog=document.createElement('dialog');
dialog.id='ai-connection';
dialog.setAttribute('aria-labelledby','ai-title');
dialog.innerHTML=`
 <div class="dialog-head"><span class="eyebrow">PETFORM · AI</span><button class="icon-button" aria-label="关闭连接窗口" type="button">×</button></div>
 <h2 id="ai-title">连接图像服务</h2>
 <form autocomplete="off">
  <div class="ai-methods">
   <label><input type="radio" name="mode" value="codex" checked> <b>Codex CLI</b><small>ChatGPT 登录 · 推荐</small></label>
   <label><input type="radio" name="mode" value="api"> <b>OpenAI API</b><small>自带密钥 · 单独计费</small></label>
  </div>
  <ol>
   <li><a href="./petform-companion.mjs" download="petform-companion.mjs">下载本机助手 ↓</a> 需要 <a href="https://nodejs.org/en/download" target="_blank" rel="noopener noreferrer">Node.js 24+</a>，无需安装依赖。</li>
   <li><span id="ai-instructions"></span><div class="ai-command"><code></code><button type="button" class="text-button">复制</button></div></li>
   <li>保留终端窗口，粘贴终端显示的配对码。浏览器询问本地网络权限时，请选择允许。</li>
  </ol>
  <label class="field"><span class="field-label">一次性配对码 · Pairing code</span>
  <input id="pairing" class="input" required autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="18" pattern="[0-9a-fA-F]{18}" placeholder="18 位配对码，请勿输入 API 密钥"></label>
  <button class="button button-dark full" id="pair">检查并连接 · Connect</button>
 </form>
 <p role="status" class="demo-note"></p>
 <p class="fine-print">连接不会生成图片。点击生成后，描述及相关图片会由本机助手发送给 OpenAI，并使用所选账户额度。密钥仅在本机助手中使用。配对一小时后过期，刷新需重新连接。</p>
 <button class="button button-outline full" id="leave-ai"></button>`;
document.body.append(dialog);
const $=q=>dialog.querySelector(q);
const form=$('form'),note=$('[role=status]'),code=$('#pairing'),submit=$('#pair');
let session=null,job=null,expiry,connecting;
export const provider=()=>session?.name;
function change(next){
  clearTimeout(expiry);session=next;
  open.textContent=next?'✓ '+next.name:'连接 AI · Connect';
  open.title=next?'管理连接或断开':'通过 Codex 或 OpenAI API 生成真实图片';
  if(next)expiry=setTimeout(()=>change(null),3600000);
  document.dispatchEvent(new Event('petform-provider'));
}
change(null);
function instructions(){
 const cli=form.elements.mode.value==='codex';
 $('#ai-instructions').textContent=cli?'运行 npm install -g @openai/codex 安装 Codex CLI，再运行 codex login 用 ChatGPT 登录。在下载目录打开终端，运行以下命令。':'在下载目录打开终端，运行以下命令。按提示在终端粘贴密钥，输入不会显示。已设置 OPENAI_API_KEY 时自动使用。';
 $('code').textContent='node petform-companion.mjs'+(cli?'':' --api');
 $('.ai-command button').textContent='复制';
 note.textContent=cli?'使用本机 Codex 登录。生成文件会保存在本机 generated_images 目录。':'通过 OpenAI Images API 使用 GPT Image 2.5 Flare。实际权限和费用以 API 账户为准。';
}
form.onchange=e=>{if(e.target.name==='mode')instructions()};
$('.ai-command button').onclick=async e=>{
 const button=e.currentTarget;
 try{await navigator.clipboard.writeText($('code').textContent);button.textContent='已复制'}
 catch{button.textContent='请手动复制'}
};
async function send(path,auth,body,signal){
 if(window.top!==window.self||location.origin!=='https://p3tform.github.io')throw new Error('请在浏览器中直接打开 https://p3tform.github.io/petform-demo/ 进行配对。');
 let response;
 try{
   response=await fetch('http://127.0.0.1:43127/'+path,{
    method:'POST',credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',redirect:'error',signal,
    headers:{'Content-Type':'application/json','X-Petform-Session':auth},body:JSON.stringify(body)
   });
 }catch{
   if(signal.aborted)throw new Error('已停止等待。已提交的请求可能消耗额度。');
   throw new Error('无法连接本机助手。请确认终端仍在运行，并允许浏览器访问本地网络。');
 }
 if(response.status===403&&session?.token===auth)change(null);
 const data=await response.json();
 if(!response.ok)throw new Error(data.error||'连接失败，请重试。');
 return data;
}
form.onsubmit=async event=>{
 event.preventDefault();
 if(connecting)return;
 const mode=form.elements.mode.value,attempt=new AbortController();
 connecting=attempt;submit.disabled=true;note.textContent='正在检查本机助手……';
 try{
   const data=await send('connect',code.value.trim().toLowerCase(),{mode},AbortSignal.any([attempt.signal,AbortSignal.timeout(20000)]));
   if(attempt.signal.aborted||dialog.inert)return;
   if(data.mode!==mode||!/^[a-f0-9]{64}$/.test(data.token))throw new Error('请重新下载本机助手。');
   change({styles:data.styles===true,token:data.token,name:mode==='api'?'OpenAI API':'Codex'});
   await closeMotionDialog(dialog);
 }catch(e){note.textContent=e.message}
 finally{if(connecting===attempt)connecting=null;submit.disabled=false}
};
$('.icon-button').onclick=()=>closeMotionDialog(dialog);
dialog.addEventListener('close',()=>{code.value='';connecting?.abort()});
$('#leave-ai').onclick=async()=>{
 if(session){
   const current=session;job?.abort();change(null);
   void send('disconnect',current.token,{},AbortSignal.timeout(3000)).catch(()=>{});
 }
 await closeMotionDialog(dialog);
};
export function openProviderSettings(){
 form.hidden=!!session;
 $('#leave-ai').textContent=session?'断开连接 · Disconnect':'继续本地试玩 · Stay local';
 if(session)note.textContent=session.name+' 已连接。断开会停止当前请求，已提交的请求可能消耗额度。';
 else instructions();
 openMotionDialog(dialog);
}
open.onclick=openProviderSettings;
export function cancelGeneration(){job?.abort()}
export async function generate(body){
 if(!session||job)throw new Error('请先连接图像服务并等待当前任务结束。');
 if(!session.styles&&(body.kind==='style'||body.styleId!=='pixel-classic'||body.matteColor!=='auto'))throw new Error('此风格或底色需要新版助手。请断开连接，重新下载并启动助手。');
 job=new AbortController();
 try{
  const data=await send('generate',session.token,body,AbortSignal.any([job.signal,AbortSignal.timeout(340000)]));
  job.signal.throwIfAborted();
  if(typeof data.image!=='string'||!data.image.startsWith('data:image/png;base64,'))throw new Error('助手未返回 PNG 图片。');
  return data.image;
 }finally{job=null}
}