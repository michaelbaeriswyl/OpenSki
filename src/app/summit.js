import {mountain} from '../world/region.js';
import {start} from '../physics/physics.js';
import {startSpeed} from '../physics/speed.js';
import {startFlight} from '../physics/flight.js';
import {full,inside,rad} from '../world/terrain.js';

// This is a stationary portrait. Keep the selected map drop and the
// simulation clock independent of time spent in the planner.
const summit={...mountain.summit,heading:mountain.summit.heading*rad};

// Follow a broad downhill line from the crest. Check the centre and
// both sides out to 48 m, including the terrain beyond the portrait.
function runout(land){
  let heading=summit.heading,longest=0;
  for(let i=0;i<36;i++){
    const angle=summit.heading+(i%2?-1:1)*Math.ceil(i/2)*10*rad;
    const dx=Math.sin(angle),dz=-Math.cos(angle);
    let previous=land.height(summit.x,summit.z);
    for(let d=2;d<=48;d+=2){
      const x=summit.x+dx*d,z=summit.z+dz*d;
      const y=land.height(x,z),width=Math.min(.7*d,5);
      if(y>=previous||[-width,0,width].some(offset=>{
        const u=x+dz*offset,v=z-dx*offset;
        return !inside(full,u,v)||land.slope(u,v,1.5).degrees>37||land.obstacle(u,v)||land.lake(u,v);
      }))break;
      previous=y;
      if(d===48)return angle;
      if(d>longest){heading=angle;longest=d}
    }
  }
  return heading;
}

// All three grounded riders share the same snow and track origin.
function footing(land,sport){
  if(sport==='flight')return {...summit,heading:summit.heading+166*rad};
  const heading=runout(land);
  const dx=Math.sin(heading),dz=-Math.cos(heading);
  let best={...summit,heading,approachLength:0},score=Infinity;
  let previous=land.height(summit.x,summit.z);
  for(let i=1;i<=44;i++){
    const distance=i*.125,x=summit.x+dx*distance,z=summit.z+dz*distance;
    const y=land.height(x,z);
    if(y>previous||land.obstacle(x,z)||land.lake(x,z))break;
    previous=y;
    const a=land.height(x+dx,z+dz),b=land.height(x-dx,z-dz);
    const error=Math.abs((a+b)/2-y)+.08*Math.abs(a-b)+.04*(5.5-distance);
    if(error<score){best={x,z,heading,approachLength:distance};score=error}
  }
  return best;
}

export function portrait(land,sport,jacket,hour,spot=footing(land,sport)){
  const s=sport==='flight'?startFlight(land,summit):sport==='speed'?startSpeed(land,spot):start(land,spot);
  // Preview the open wing. Starting a run still lays it on the snow.
  if(sport==='speed')s.inflation=1;
  s.heading=s.course=spot.heading;
  s.approachLength=spot.approachLength;
  if(sport==='ski'||sport==='board'){
    s.summitPreview=true;
    s.tuck=sport==='ski'?.43:.64;
  }
  // Plant the two baskets beside the tails at their own snow heights.
  if(sport==='ski'){
    const c=Math.cos(s.heading),d=Math.sin(s.heading);
    s.anchors=[-1,1].map(side=>{
      const x=s.x+.56*side*c-.30*d,z=s.z+.56*side*d+.30*c;
      return {x,y:land.height(x,z)-.01,z,poleSide:side,weight:1};
    });
  }
  return Object.assign(s,{sport,jacket,hour});
}

export function summitCamera(camera,s,{seconds,width,height,frameHeight=height,left}){
  // A gentle arc keeps the goggles in view while the peaks move past.
  const orbit=16*Math.sin(seconds*.10);
  const speed=s.sport==='speed',flight=s.sport==='flight'||speed;
  const angle=speed?153:s.sport==='board'?119:126;
  const yaw=(s.sport==='flight'?summit.heading+12*rad:s.heading-angle*rad)+orbit*rad;
  const xFraction=left===0 ? .5 : Math.max(.67,(left+width)/(2*width));
  const aspect=frameHeight/(width-left);
  const distance=speed?Math.max(11,9.5*aspect):flight?Math.max(17,14*aspect):Math.max(10.8,7*aspect);
  const focus=speed?3.05:flight?4.1:1.98;
  const y=s.y+s.air;
  camera.position.set(s.x-distance*Math.sin(yaw),y+focus+distance*.17,s.z+distance*Math.cos(yaw));
  camera.lookAt(s.x,y+focus,s.z);
  camera.fov=51;
  // Frame the rider above the card and extend the same view to the bottom.
  camera.setViewOffset(width,frameHeight,(.5-xFraction)*width,flight?-.015*frameHeight:0,width,height);
}

// The mountain, renderer and sound context are shared with the actual run.
// The menu can stop rendering entirely while the player uses the map.
export function summitPreview(land,fx,render){
  const slope=footing(land,'ski'),sky=footing(land,'flight');
  const id=name=>document.getElementById(name);
  const canvas=id('mountain'),audio=id('audio'),wind=id('wind'),motion=id('orbit');
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const phone=matchMedia('(max-width:740px) and (orientation:portrait)');
  let moving=!reduced.matches,seconds=0,last=0,dirty=true,enabled=true,unlocked=false;
  const active=()=>document.body.dataset.mode==='map'&&!document.hidden;
  const canPrepare=()=>active()&&id('details').hidden&&!id('race')?.open&&!id('credits').open;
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
    // Start the orbit only after the live view has faded in.
    if(last&&moving&&now>orbitAfter)seconds+=Math.min(.1,(now-Math.max(last,orbitAfter))/1000);
    last=now;dirty=false;
    const room=id('race');
    const panel=(room?.open?room:id('planner')).getBoundingClientRect();
    const width=innerWidth,height=innerHeight;
    // Use the space above the controls on phones. Keep wide race
    // dialogs from squeezing the camera into the last few pixels.
    const above=phone.matches||room?.open&&width-panel.right<60;
    const frameHeight=above?Math.max(1,Math.ceil(panel.top*1.05)):height;
    const left=above?0:panel.right;
    const sport=document.querySelector('#sports [aria-pressed=true]').dataset.sport;
    const jacket=document.querySelector('input[name=jacket]:checked').value;
    const s=portrait(land,sport,jacket,id('hour').valueAsNumber,sport==='flight'?sky:slope);
    try{
      render(s,{width,height,frameHeight,left,seconds,canPrepare});
      if(!canvas.classList.contains('live')){
        id('summitLoading')?.remove();
        canvas.classList.add('live');
        orbitAfter=performance.now()+(reduced.matches?0:360);
      }
    }catch(e){
      id('summitLoading')?.remove();
      failed=true;canvas.classList.remove('live');console.error(e);
    }
  }
  return {frame,invalidate,enter(){invalidate();canvas.classList.remove('live');breeze()},unlock};
}
