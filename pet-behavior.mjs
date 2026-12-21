export const SIDES=['left','right','top','bottom'];
export const MOMENTS={hello:'见面',idle:'待机',click:'轻点',hold:'长按',drag:'拖动',edge:'贴边',feed:'进食',sleep:'睡觉',focus:'专注'};
export const LINE_LIMIT=48, BANK_LIMIT=10;

export function cleanBanks(input={},required=false){
 const banks={};
 for(const [key,label] of Object.entries(MOMENTS)){
  const raw=input?.[key]??[];
  if(!Array.isArray(raw)||raw.some(s=>typeof s!=='string'))throw new Error(label+'台词格式错误。');
  const lines=[...new Set(raw.map(s=>s.trim()).filter(Boolean))];
  if(required&&lines.length<2)throw new Error(label+'台词不足，请重新生成。');
  if(lines.length>BANK_LIMIT||lines.some(s=>[...s].length>LINE_LIMIT||/[\u0000-\u001f\u007f]/u.test(s)))throw new Error(label+'最多 10 句，每句最多 48 个字。');
  banks[key]=lines;
 }
 return banks;
}
export function petBehavior(value){
 const edge=value?.edge??{},d=value?.dialogue??{};
 const sides=SIDES.filter(s=>!Array.isArray(edge.sides)||edge.sides.includes(s));
 return {
  edge:{mode:['snap','peek'].includes(edge.mode)&&sides.length?edge.mode:'off',sides:sides.length?sides:[...SIDES],
   visible:Number.isInteger(edge.visible)?Math.max(35,Math.min(85,edge.visible)):52,hover:edge.hover!==false},
  dialogue:{enabled:d.enabled!==false,interval:[0,30,60,180,300].includes(d.interval)?d.interval:60,
   description:typeof d.description==='string'?d.description.slice(0,600):'',banks:cleanBanks(d.banks)}
 };
}
export function exportBehavior(value){
 const {edge,dialogue}=petBehavior(value);
 const {enabled,interval,banks}=dialogue;
 return {edge,dialogue:{enabled,interval,banks}};
}
export function pickLine(lines,previous,random=Math.random){
 if(!lines?.length)return '';
 const options=lines.length>1?lines.filter(s=>s!==previous):lines;
 return options[Math.floor(random()*options.length)]||lines[0];
}
