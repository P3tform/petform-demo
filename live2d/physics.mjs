// Physics for the host overlay, independent of Cubism and the imported model.
export const GRAVITY=1000;
export function clamp(v,min,max){return Math.min(max,Math.max(min,v))}
export function dropTime(height,g=GRAVITY){if(!Number.isFinite(height)||!Number.isFinite(g)||g<=0)throw new RangeError('Invalid gravity or height');return Math.sqrt(2*Math.max(0,height)/g);}
export function sampleDrop(height,seconds,g=GRAVITY){
  const t=Math.max(0,seconds),h=Math.max(0,height),impact=dropTime(h,g);
  if(t<impact)return {phase:'airborne',height:Math.max(0,h-.5*g*t*t),squash:0,impact};
  const elapsed=t-impact,v=g*impact,amp=Math.min(0.19,v/2800);
  if(elapsed<.1)return {phase:'impact',height:0,squash:amp*Math.sin(Math.PI*elapsed/.1),impact};
  const vb=v*.21,flight=2*vb/g,bt=elapsed-.1;
  if(bt<flight)return {phase:'bounce',height:Math.max(0,vb*bt-.5*g*bt*bt),squash:0,impact};
  const settle=bt-flight;
  if(settle<.18)return {phase:'recover',height:0,squash:amp*.3*Math.sin(Math.PI*settle/.18),impact};
  return {phase:'idle',height:0,squash:0,impact};
}
