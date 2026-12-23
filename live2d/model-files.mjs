// Validate model packages before passing their local File objects to Cubism's loader.
const MiB=1024*1024;
export function localPath(value){
  if(typeof value!=='string'||!value||value.length>512||/[\\:%?#\u0000-\u001f\u007f]/.test(value)||value.startsWith('/'))throw new Error('模型引用必须是本地相对路径 · Model references must be local relative paths.');
  const parts=value.split('/');
  if(parts.some(p=>!p||p==='.'||p==='..'))throw new Error('不支持跨目录引用 · Parent/empty path segments are not supported.');
  return parts.join('/');
}
function filePath(file){if(!file.webkitRelativePath)throw new Error('请选择整个模型目录 · Select the entire exported model folder.');return localPath(file.webkitRelativePath);}
const ext=(p,s)=>p.toLowerCase().endsWith(s);
function referencePaths(settings){
  if(settings?.Version!==3||!settings.FileReferences||typeof settings.FileReferences!=='object')throw new Error('需要 Cubism .model3.json 模型 · Expected a Cubism 3/4 model3.json export.');
  const r=settings.FileReferences, refs=new Set();
  function add(value,suffix,required=false){
    if(value==null&&!required)return;
    const p=localPath(value);
    if(suffix&&!ext(p,suffix))throw new Error('Unsupported reference: '+p);
    refs.add(p);
  }
  add(r.Moc,'.moc3',true);
  if(!Array.isArray(r.Textures)||!r.Textures.length)throw new Error('模型缺少贴图 · The model has no textures.');
  for(const p of r.Textures)add(p,'.png',true);
  for(const [k,s] of [['Physics','.physics3.json'],['Pose','.pose3.json'],['DisplayInfo','.cdi3.json'],['UserData','.userdata3.json']])add(r[k],s);
  if(r.Expressions!=null){
    if(!Array.isArray(r.Expressions))throw new Error('Invalid Expressions list.');
    for(const x of r.Expressions)add(x?.File,'.exp3.json',true);
  }
  if(r.Motions!=null){
    if(typeof r.Motions!=='object'||Array.isArray(r.Motions))throw new Error('Invalid Motions groups.');
    for(const moves of Object.values(r.Motions)){
      if(!Array.isArray(moves))throw new Error('Invalid motion group.');
      for(const m of moves){add(m?.File,'.motion3.json',true);if(m?.Sound)add(m.Sound,null);}
    }
  }
  return [...refs];
}
export async function validateModelFiles(input){
  const files=Array.from(input||[]);if(!files.length)throw new Error('No files selected.');
  if(files.length>500||files.reduce((sum,f)=>sum+f.size,0)>128*MiB)throw new Error('模型目录过大 · Limit: 500 files and 128 MiB.');
  const map=new Map();
  for(const f of files){const p=filePath(f);if(map.has(p))throw new Error('Duplicate model path: '+p);map.set(p,f)}
  const models=files.filter(f=>f.name.endsWith('.model3.json'));
  if(models.length!==1)throw new Error('请选择包含一个 .model3.json 的目录 · Select a folder containing exactly one model3.json.');
  const manifest=models[0];if(manifest.size>2*MiB)throw new Error('Model settings exceed 2 MiB.');
  let settings;try{settings=JSON.parse(await manifest.text())}catch{throw new Error('模型 JSON 无效 · Invalid model settings JSON.')}
  const paths=referencePaths(settings),root=filePath(manifest).split('/').slice(0,-1).join('/');
  const selected=[manifest];
  for(const ref of paths){
    const path=root?root+'/'+ref:ref, f=map.get(path);
    if(!f)throw new Error('缺少模型文件 · Missing '+ref);
    if(ext(ref,'.json')&&f.size>2*MiB)throw new Error('JSON exceeds 2 MiB: '+ref);
    if(ext(ref,'.moc3')){
      const magic=new Uint8Array(await f.slice(0,4).arrayBuffer());
      if(String.fromCharCode(...magic)!=='MOC3')throw new Error('Invalid MOC3 header: '+ref);
    }
    selected.push(f);
  }
  // Only referenced files are exposed to the renderer. Unrelated files stay ignored.
  const motions=Object.entries(settings.FileReferences.Motions||{}).flatMap(([group,entries])=>entries.map((entry,index)=>({group,index,label:group+' · '+(index+1)})));
  const expressions=(settings.FileReferences.Expressions||[]).map((entry,index)=>({index,name:typeof entry.Name==='string'?entry.Name:'Expression '+(index+1)}));
  return {files:selected,settings,name:manifest.name.replace(/\.model3\.json$/i,''),motions,expressions};
}
