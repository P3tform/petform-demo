// Shared pixel celebration for the real completion moment and the Remix preview.
const running=new WeakMap();
const variation=(i,salt)=>{const n=Math.sin((i+1)*127.1+salt*311.7)*43758.5453;return n-Math.floor(n)};

export function confettiParticles(width,height,scale=1){
 const tempo=Math.min(8,Math.max(.25,scale));
 return Array.from({length:40},(_,i)=>{
  const side=i%2===0?1:-1,origin=.7+variation(i,1)*.1;
  const gravity=height*(1.8+variation(i,2)*.7),rise=height*(.32+variation(i,3)*.28),upward=Math.sqrt(2*gravity*rise);
  const flight=(upward+Math.sqrt(upward*upward+2*gravity*(height*(1-origin)+24)))/gravity;
  const drag=1.6+variation(i,4)*1.2,velocity=width*(.8+variation(i,5)*.65);
  const flutter=3+variation(i,6)*6,phase=variation(i,7)*Math.PI*2,spin=(180+variation(i,8)*360)*(variation(i,9)>.5?1:-1);
  return {side,origin,width:6+Math.floor(variation(i,11)*5),height:4+Math.floor(variation(i,12)*4),
   color:Math.floor(variation(i,10)*4),
   frames:Array.from({length:49},(_,step)=>{
    const progress=step/48,t=flight*progress;
    const x=side*velocity/drag*(1-Math.exp(-drag*t))+Math.sin(t*8+phase)*flutter*(1-Math.exp(-t*2));
    const y=-upward*t+.5*gravity*t*t;
    const tumble=.35+.65*Math.cos(t*(7+variation(i,13)*3)+phase);
    return {offset:progress,opacity:Math.min(1,progress/.04,(1-progress)/.16),transform:'translate('+x+'px,'+y+'px) rotate('+(phase*180/Math.PI+spin*t)+'deg) scaleX('+tumble+')'};
   }),
   options:{duration:flight*1000*tempo,delay:variation(i,14)*130*tempo,easing:'linear',fill:'both'}
  };
 });
}

export function playPixelCelebration(target,{scale=1,reduced=()=>false}={}){
 if(!target)return ()=>{};
 running.get(target)?.();
 const doc=target.ownerDocument,view=doc?.defaultView,media=view?.matchMedia?.('(prefers-reduced-motion: reduce)');
 if(!doc||!target.isConnected||doc.hidden||media?.matches||reduced()||!target.animate||target.clientWidth<=0||target.clientHeight<=0)return ()=>{};
 const layer=doc.createElement('div'),animations=[],finished=[];
 layer.className='pf-completion-confetti';layer.setAttribute('aria-hidden','true');layer.inert=true;
 Object.assign(layer.style,{position:'absolute',inset:'0',overflow:'hidden',pointerEvents:'none',zIndex:'20',borderRadius:'inherit'});
 const previousPosition=target.style.position;
 const positioned=view.getComputedStyle(target).position==='static';
 if(positioned)target.style.position='relative';
 let done=false,timer;
 const stop=()=>{
  if(done)return;done=true;clearTimeout(timer);
  for(const animation of animations)animation.cancel();
  layer.remove();if(positioned&&target.style.position==='relative')target.style.position=previousPosition;
  media?.removeEventListener('change',motionChange);doc.removeEventListener('visibilitychange',visibilityChange);
  view.removeEventListener('pagehide',stop);target.removeEventListener('close',stop);
  if(running.get(target)===stop)running.delete(target);
 };
 const motionChange=()=>{if(media?.matches||reduced())stop()};
 const visibilityChange=()=>{if(doc.hidden)stop()};
 running.set(target,stop);
 media?.addEventListener('change',motionChange);doc.addEventListener('visibilitychange',visibilityChange);
 view.addEventListener('pagehide',stop);target.addEventListener('close',stop);
 target.append(layer);
 const colors=['var(--pf-accent,#d4004d)','var(--pf-rose,#ed6d97)','var(--pf-lime-strong,#bfdc5c)','var(--pf-heading,#414a30)'];
 try{
  const particles=confettiParticles(target.clientWidth,target.clientHeight,scale);
  for(const p of particles){
   const pixel=doc.createElement('i');pixel.dataset.side=p.side===1?'left':'right';
   Object.assign(pixel.style,{position:'absolute',left:p.side===1?'0':'100%',top:p.origin*100+'%',width:p.width+'px',height:p.height+'px',background:colors[p.color]});
   layer.append(pixel);const animation=pixel.animate(p.frames,p.options);animations.push(animation);finished.push(animation.finished.catch(()=>{}));
  }
  void Promise.all(finished).then(stop);
  timer=setTimeout(stop,Math.max(...particles.map(p=>p.options.duration+p.options.delay))+100);
 }catch{stop()} // Decorative feedback must never turn successful generation into an error.
 return stop;
}
