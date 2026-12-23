import {mountain} from '../world/region.js';
import {start} from '../physics/physics.js';
import {startSpeed} from '../physics/speed.js';
import {startFlight} from '../physics/flight.js';
import {rad} from '../world/terrain.js';

// This is a stationary portrait. Keep the selected map drop and the
// simulation clock independent of time spent in the planner.
const summit={...mountain.summit,heading:mountain.summit.heading*rad};
export function portrait(land,sport,jacket,hour){
  const s=sport==='flight'?startFlight(land,summit):sport==='speed'?startSpeed(land,summit):start(land,summit);
  // Preview the open wing. Starting a run still lays it on the snow.
  if(sport==='speed')s.inflation=1;
  if(sport==='ski')s.summitPreview=true;
  return Object.assign(s,{sport,jacket,hour});
}

export function summitCamera(camera,s,{seconds,width,height,frameHeight=height,left}){
  const yaw=summit.heading+(12+1.65*seconds)*rad;
  const speed=s.sport==='speed',flight=s.sport==='flight'||speed;
  const xFraction=flight&&left===0 ? .5 : Math.max(.67,(left+width)/(2*width));
  const distance=speed?Math.max(11,9.5*frameHeight/(width-left)):flight?Math.max(17,14*frameHeight/(width-left)):10;
  const focus=speed?3.05:flight?4.1:2.4;
  const y=s.y+s.air;
  camera.position.set(s.x-distance*Math.sin(yaw),y+focus+distance*.17,s.z+distance*Math.cos(yaw));
  camera.lookAt(s.x,y+focus,s.z);
  camera.fov=51;
  // Frame the rider above the card and extend the same view to the bottom.
  // Match the cover crop on wide displays. Bound the zoom so a very
  // wide screen still includes the skis. Wings need their own framing.
  const photoWidth=Math.max(width*xFraction/.69,width*(1-xFraction)/.31);
  const projection=flight?frameHeight:Math.min(frameHeight*1.35,Math.max(frameHeight,photoWidth*1520/2560));
  camera.setViewOffset(width,projection,(.5-xFraction)*width,projection*.5-frameHeight*(flight?.515:.53),width,height);
}

// The mountain, renderer and sound context are shared with the actual run.
// The menu can stop rendering entirely while the player uses the map.
export function summitPreview(land,fx,render){
  const id=name=>document.getElementById(name);
  const canvas=id('mountain'),audio=id('audio'),wind=id('wind'),motion=id('orbit');
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const phone=matchMedia('(max-width:740px) and (orientation:portrait)');
  let moving=!reduced.matches,seconds=0,last=0,dirty=true,enabled=true,unlocked=false;
  const active=()=>document.body.dataset.mode==='map'&&!document.hidden;
  function controls(){
    motion.setAttribute('aria-pressed',String(moving));
    motion.title=moving?'Pause camera':'Rotate camera';
    motion.setAttribute('aria-label',motion.title);
    wind.setAttribute('aria-pressed',String(enabled&&unlocked));
    wind.title=enabled&&unlocked?'Mute sound':'Enable wind sound';
    wind.setAttribute('aria-label',wind.title);
    audio.setAttribute('aria-pressed',String(enabled));
    audio.title=enabled?'Mute sound':'Enable sound';
    audio.querySelector('span').textContent=enabled?'Sound on':'Muted';
  }
  function breeze(){
    if(unlocked&&document.body.dataset.mode==='map'){
      // Air only. The soft gusts use the same filtered noise as a run.
      const t=performance.now()/1000;
      fx.update({air:1,lean:0,v:4.2+.85*Math.sin(.73*t)+.55*Math.sin(1.39*t)},active()&&enabled);
    }
  }
  function unlock(){
    if(!unlocked){fx.unlock();unlocked=true;controls();breeze()}
  }
  function toggle(event){
    if(!unlocked&&event.currentTarget===wind)unlock();
    else{enabled=fx.toggle();unlocked=true}
    controls();breeze();
  }
  wind.onclick=audio.onclick=toggle;
  // Unlock audio on a user gesture. A first tap on the sound control
  // itself must enable sound exactly once.
  document.addEventListener('click',e=>{
    if(e.isTrusted&&active()&&!wind.contains(e.target))unlock();
  },true);
  motion.onclick=()=>{moving=!moving;last=0;controls()};
  reduced.addEventListener('change',()=>{moving=!reduced.matches;last=0;controls()});
  controls();
  const invalidate=()=>{dirty=true;last=0};
  window.addEventListener('resize',invalidate);
  document.addEventListener('visibilitychange',()=>{invalidate();breeze()});
  new ResizeObserver(invalidate).observe(id('planner'));
  let changeAt=0;
  id('hour').addEventListener('input',()=>{changeAt=performance.now()+110;invalidate()});
  id('setup').addEventListener('click',invalidate);
  id('setup').addEventListener('change',invalidate);
  id('credits').addEventListener('close',invalidate);
  let gust=0,failed=false,orbitAfter=0;
  function frame(now){
    if(!active())return;
    if(now>=gust){breeze();gust=now+230}
    if(failed||!id('details').hidden||id('credits').open){last=0;return}
    if(now<changeAt||!dirty&&(!moving||now-last<1000/30-1))return;
    // Hold the matching first frame until the still has faded away.
    if(last&&moving&&now>orbitAfter)seconds+=Math.min(.1,(now-Math.max(last,orbitAfter))/1000);
    last=now;dirty=false;
    const panel=id('planner').getBoundingClientRect();
    const width=innerWidth,height=innerHeight;
    const frameHeight=phone.matches?Math.max(120,Math.ceil(panel.top+22)):height;
    const left=phone.matches?0:Math.min(width*.6,panel.right);
    const sport=document.querySelector('#sports [aria-pressed=true]').dataset.sport;
    const jacket=document.querySelector('input[name=jacket]:checked').value;
    const s=portrait(land,sport,jacket,id('hour').valueAsNumber);
    try{
      render(s,{width,height,frameHeight,left,seconds});
      if(!canvas.classList.contains('live')){
        canvas.classList.add('live');
        orbitAfter=performance.now()+(reduced.matches?0:360);
      }
    }catch(e){
      failed=true;canvas.classList.remove('live');console.error(e);
    }
  }
  return {frame,enter(){invalidate();canvas.classList.remove('live');breeze()},unlock};
}
