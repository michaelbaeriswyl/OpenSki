import {raceAction,raceMenu} from '../race/menu.js';
import {forestFill} from '../rendering/forest-fill.js';
import {settings} from '../rendering/look.js';
import {defaultDate,defaultHour} from '../rendering/daylight.js';
import {summitPreview} from './summit.js';
import {alpineAir} from '../physics/air.js';
import {renderBudget} from '../rendering/resolution.js';
import {stepLanding} from '../physics/landing.js';
import {gamepad} from './gamepad.js';
import {controllerMenu} from './controller-menu.js';
import {controls,frameClock} from './controls.js';
import {touchControls} from './touch.js';
import {load,LayerError} from '../world/load.js';
import {relief,miniPistes,compass,planner,selectSport,el} from './map.js';
import {view} from '../rendering/view.js';
import {startSpeed,stepSpeed} from '../physics/speed.js';
import {startFlight,stepFlight} from '../physics/flight.js';
import {start} from '../physics/physics.js';
import {stepRun} from '../physics/run.js';
import {sound} from './sound.js';
import {count,setupCounts,watchCounts,performanceAllowed,countPerformance} from './count.js';
import {samplePerformance} from './performance.js';

let sample;
if(COUNT_RUNS&&performanceAllowed()){
  sample=samplePerformance(event=>{
    // Defer network work until after the draw. A preference change discards pending reports.
    setTimeout(()=>{if(sample&&!document.hidden)countPerformance(event)},0);
  });
  const stopWatching=watchCounts(()=>{
    if(!performanceAllowed()){sample=null;stopWatching()}
  });
  if(document.hidden)sample.skipPreview();
  document.addEventListener('visibilitychange',()=>{
    sample?.skipPreview();
    sample?.pause();
  });
}

function timeLabel(hour){
  const minutes=Math.round(hour*60);
  return String(Math.floor(minutes/60)).padStart(2,'0')+':'+String(minutes%60).padStart(2,'0');
}
function error(e){
  if(COUNT_RUNS)sample?.failed();
  document.body.dataset.mode='loading';
  el('loading').classList.add('failed');
  el('message').textContent='Could not load the mountain. Use a recent browser with WebGL 2 enabled.';
  console.error(e);
}
function retryDownload(){
  document.body.dataset.mode='loading';
  el('loading').classList.add('failed');
  el('message').textContent='Could not download the mountain. Check your connection.';
  const retry=document.createElement('button');
  retry.textContent='Retry';
  el('loading').append(retry);
  return new Promise(resolve=>{
    retry.onclick=()=>{
      retry.remove();
      el('loading').classList.remove('failed');
      resolve();
    };
  });
}
async function init(){
  const about=el('credits');
  if(COUNT_RUNS)setupCounts(el('excludeCounts'));
  function showAbout(build=false){
    if(COUNT_RUNS)sample?.skipPreview();
    const creator=el('creator');
    for(const panel of about.querySelectorAll('details'))panel.open=build&&panel===creator;
    about.showModal();
    about.scrollTop=0;
    if(build){
      creator.querySelector('summary').focus();
      creator.scrollIntoView({block:'start'});
    }
  }
  el('creditsButton').onclick=()=>showAbout();
  el('makeMountain').onclick=()=>showAbout(true);
  const hour=el('hour');
  hour.value=defaultHour;
  function showHour(){
    const text=timeLabel(hour.valueAsNumber);
    el('timeLabel').value=text;
    hour.setAttribute('aria-valuetext',text);
  }
  hour.oninput=showHour;
  showHour();
  const ride=el('mapToggle'),label=ride.textContent;
  let jacket=document.querySelector('#jackets :checked').value;
  el('jackets').onchange=e=>{jacket=e.target.value};
  selectSport();
  const friends=RACE_ROUTES&&['https:','http:'].includes(location.protocol)?raceAction(ride):null;
  el('planner').inert=false;
  // Let players choose the rider and time before the terrain arrives.
  // Keep these choices across retries and unlock the map only when safe.
  let land,cache;
  while(!land){
    const requests=new AbortController();
    let slow,restart=false;
    document.body.dataset.mode='map';
    if(COUNT_RUNS){
      ride.disabled=true;
      ride.setAttribute('aria-live','polite');
      ride.setAttribute('aria-busy','true');
      ride.textContent=label;
      // A slow connection can still finish. Never discard its progress
      // just because a download took longer than expected.
      slow=setTimeout(()=>{
        ride.removeAttribute('aria-busy');
        ride.textContent='Still loading · Retry';
        ride.disabled=false;
        ride.onclick=()=>{restart=true;requests.abort()};
      },20000);
    }
    try{
      land=await load(cache,world=>forestFill(world,settings.forestFill),requests);
    }catch(e){
      if(!(e instanceof LayerError))throw e;
      clearTimeout(slow);
      if(!restart){
        if(COUNT_RUNS)sample?.failed();
        await retryDownload();
      }
      cache='reload';
    }finally{
      clearTimeout(slow);
      ride.onclick=null;
      ride.disabled=true;
    }
  }
  land.crownWidth=settings.crownWidth;
  const mapImage=relief(land),fx=sound(land);
  const inputs=controls(),clock=frameClock({steadyMotion:true}),budget=renderBudget(),ctx=el('mini').getContext('2d');
  const alpine=new URLSearchParams(location.search).get("look")==="alpine";
  let sport,mode,drop,area,draw,s,points=[];
  const resetTouch=touchControls(el('touch'),inputs,()=>mode==='ski');
  const poll=gamepad();
  let usingPad=false,padJump=false,padDescend=false;
  let lastPad,waitForRelease={};
  function resetPad(){
    padJump=padDescend=false;
    const {turn,tuck,brake}=lastPad??{};
    waitForRelease={turn,tuck,brake};
  }
  function set(next){
    if(COUNT_RUNS)sample?.pause();
    resetPad();
    mode=document.body.dataset.mode=next;
    resetTouch();inputs.reset();fx.update({lean:0},false);
    clock.reset(performance.now());
  }
  const preview=summitPreview(land,fx,(state,frame)=>{
    try{
      draw??=view(land,el('mountain'),alpine,undefined,hour.valueAsNumber);
      draw({...state,date:defaultDate},0,2,frame);
    }catch(e){
      if(COUNT_RUNS)sample?.failed();
      throw e;
    }
    if(COUNT_RUNS)sample?.preview();
  });
  set('map');
  function spawn(){
    const state=sport==='flight'?startFlight(land,drop):sport==='speed'?startSpeed(land,drop):start(land,drop);
    const day=defaultDate;
    if(sport==='flight'||sport==='speed')state.wind=alpineAir(hour.valueAsNumber,day);
    return Object.assign(state,{sport,jacket,hour:hour.valueAsNumber,date:day});
  }
  let waiting=false,flying=false;
  function setControls(walking=false,announce=true){
    const flight=sport==='flight',board=sport==='board',speed=sport==='speed';
    el('finish').hidden=!walking;
    el('journey').textContent=flight?'Flown':'Distance';
    el('measure').textContent=walking?'Walked':flight?'Clearance':'Descent';
    waiting=speed&&!s.launched;
    flying=speed&&!!s.air;
    const [turn,drive,brake,action]=walking?['Turn','Walk','Back','Finish']:
      flight?['Bank','Speed','Brake','Descend']:
      flying?['Bank','Dive','Flare','Descend']:
      ['Carve',speed?(waiting?'Boost':'Tuck'):board?'Pump':'Push','Brake','Jump'];
    for(const [key,label] of [['KeyS',brake],['KeyW',drive],['Space',action]])
      document.querySelector('[data-key='+key+']').textContent=label;
    const actions=[['A / D',turn],['W',drive],['S',brake],['Space',action],['R','Restart'],['Esc','Pause']];
    if(usingPad){
      const buttons=['Stick','RT','LT','A / ×','Y / △','Menu'];
      actions.forEach((a,i)=>a[0]=buttons[i]);
      actions.push(['X / □','Map']);
    }
    el('help').replaceChildren(...actions.map(([key,action])=>{
      const pair=document.createElement('span'),kbd=document.createElement('kbd');
      kbd.textContent=key;pair.append(kbd,' '+action);return pair;
    }));
    if(!announce)return;
    // Briefly show new bindings on launch and again when the pilot can walk.
    el('help').getAnimations().forEach(animation=>animation.cancel());
    el('help').hidden=flight&&!walking;
    el('help').style.opacity=waiting?'1':'';
    if(!waiting&&!el('help').hidden)el('help').animate([{opacity:1,offset:0},{opacity:1,offset:.88},{opacity:0}],7500);
  }
  const plannerUI=planner(land,mapImage,(point,region,activity)=>{
    sport=activity;drop=point;area=region;
    try{
      draw??=view(land,el('mountain'),alpine,undefined,hour.valueAsNumber);
      go();
    }catch(e){error(e)}
  });
  miniPistes(mapImage,land);
  ride.textContent=label;
  ride.removeAttribute('aria-busy');
  ride.disabled=false;
  ride.removeAttribute('aria-live');
  const miniButton=el('miniButton');
  const marks=new Path2D();
  for(let i=1;i<24;i++){
    if(i%6===0)continue;
    const angle=i*Math.PI/12,length=155;
    marks.moveTo(168*Math.sin(angle),-168*Math.cos(angle));
    marks.lineTo(length*Math.sin(angle),-length*Math.cos(angle));
  }
  // The planner needs the full point list. The live minimap can
  // retain the same path and append just the newest segment.
  let routeInk;
  function addPoint(){
    routeInk.lineTo(s.x,s.z);
    points.push([s.x,s.z]);
  }
  function release(){
    resetTouch();inputs.reset();resetPad();
  }
  function launch(state){
    if(COUNT_RUNS)sample?.skipPreview();
    delete document.body.dataset.walk;
    preview.unlock();fx.unlock();s=state;setControls();points=[[s.x,s.z]];
    routeInk=new Path2D();routeInk.moveTo(s.x,s.z);
    set('ski');budget();draw(s);hud();
    // Do not advance the new run by the time spent compiling shaders.
    clock.reset(performance.now());
  }
  const race=RACE_ROUTES&&friends?raceMenu({
    home:back,release,invalidate:preview.invalidate,freeze:()=>set('waiting'),
    launch(session,pose){
      sport=session.sport;area=[0,0,6000,6000];
      draw??=view(land,el('mountain'),alpine,undefined,session.hour);
      launch({...start(land,pose),...pose,sport,jacket:session.id,hour:session.hour,date:defaultDate,race:session});
    },
    reset(pose){
      s={...s,...start(land,pose),...pose};
      routeInk.moveTo(s.x,s.z);
      if(mode==='waiting')set('ski');
      clock.reset(performance.now());
    }
  },RACE_ROUTES,plannerUI.relief,friends):null;
  function go(){
    if(race?.active)return;
    launch(spawn());
    if(COUNT_RUNS)count(sport);
  }
  function stop(){
    if(race?.active)return race.pause();
    const paused=!s.end;
    set(paused?'paused':'end');
    el('title').textContent=paused?'Paused':s.end;
    el('resume').hidden=!paused;
    const distance={ski:'Skied',board:'Ridden',flight:'Flown',speed:'Distance'}[sport];
    const stats=[['Time',timeLabel(s.hour)],[distance,Math.round(s.travel)+' m'],
      ['Descent',Math.round(s.descent)+' m'],['Top speed',Math.round(3.6*s.top)+' km/h']];
    if(s.walk?.anchor)stats.push(['Walked',Math.round(s.walk.travel)+' m']);
    el('summary').replaceChildren(...stats.map(([label,value])=>{
      const cell=document.createElement('div'),key=document.createElement('dt'),amount=document.createElement('dd');
      key.textContent=label;amount.textContent=value;cell.append(key,amount);
      return cell;
    }));
  }
  function back(){
    if(mode==='route')plannerUI.closeRoute();
    set('map');plannerUI.home(points);preview.enter();
  }
  function reading(id,value){
    const label=el(id);
    if(label.textContent!==value)label.textContent=value;
  }
  function hud(){
    if(s.walk){
      const phase=!s.walk.anchor?'landing':s.walk.onFoot?'walking':'ready';
      if(document.body.dataset.walk!==phase){
        document.body.dataset.walk=phase;
        if(s.walk.anchor)setControls(true);
      }
    }
    if(sport==='speed'){
      if(waiting&&s.launched)setControls();
      else if(flying!==!!s.air)setControls(false,false);
    }
    reading('down',Math.round(s.walk?.travel??(sport==='flight'?s.air:s.descent))+' m');
    reading('length',Math.round(s.travel)+' m');
    const [x,z]=points.at(-1);
    if(!s.walk&&(Math.hypot(x-s.x,z-s.z)>4||s.end))addPoint();
    const label=compass(s.heading);
    if(miniButton.ariaDescription!==label)miniButton.ariaDescription=label;
    ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,360,360);
    // The map uses east +x and south +z. Rotate the world underneath
    // the rider, using the unrounded heading even across grid north.
    ctx.translate(180,180);ctx.rotate(-s.heading);
    ctx.save();ctx.scale(.37,.37);ctx.translate(-s.x,-s.z);
    ctx.globalAlpha=.81;
    ctx.drawImage(mapImage,0,0,6000,6000);
    ctx.globalAlpha=1;ctx.lineWidth=6;ctx.strokeStyle='#ffffffbf';
    ctx.strokeRect(area[0],area[1],area[2]-area[0],area[3]-area[1]);
    ctx.strokeStyle='#dc3619';ctx.stroke(routeInk);
    race?.map(ctx);
    ctx.restore();
    ctx.strokeStyle='#ffffffb3';ctx.lineWidth=3;ctx.stroke(marks);
    // Rotate the four points with the map while keeping letters upright.
    const nx=-149*Math.sin(s.heading),ny=-149*Math.cos(s.heading);
    ctx.setTransform(1,0,0,1,180,180);
    ctx.font='bold 36px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';
    ctx.strokeStyle='#101b34';ctx.lineWidth=8;ctx.lineJoin='round';
    ctx.fillStyle='white';
    ctx.strokeText('N',nx,ny);ctx.fillText('N',nx,ny);
    ctx.strokeText('E',-ny,nx);ctx.fillText('E',-ny,nx);
    ctx.strokeText('S',-nx,-ny);ctx.fillText('S',-nx,-ny);
    ctx.strokeText('W',ny,-nx);ctx.fillText('W',ny,-nx);
    ctx.beginPath();ctx.moveTo(0,-31);ctx.lineTo(21,23);ctx.lineTo(0,14);ctx.lineTo(-21,23);ctx.closePath();
    ctx.lineJoin='round';ctx.lineWidth=11;ctx.strokeStyle='#101b34';ctx.stroke();
    ctx.fillStyle='#ff6937';ctx.fill();ctx.lineWidth=5;ctx.strokeStyle='white';ctx.stroke();
  }
  function usePad(enabled){
    if(enabled===usingPad)return;
    usingPad=enabled;
    document.body.toggleAttribute('data-controller',enabled);
    if(mode==='ski'||mode==='paused')setControls(!!s.walk?.anchor);
  }
  for(const event of ['keydown','pointerdown'])window.addEventListener(event,()=>usePad(false),true);
  function controller(pad){
    const previous=lastPad;
    lastPad=pad;
    if(!pad){
      if(!previous)return;
      resetPad();
      if(usingPad&&mode==='ski')stop();
      usePad(false);
      return;
    }
    if(pad.active)usePad(true);
    // Menu navigation and the landing runout must not initiate movement.
    for(const key of ['turn','tuck','brake']){
      if(!pad[key])waitForRelease[key]=false;
    }
    // An opposite input releases the old direction between polls.
    if(pad.turn*waitForRelease.turn<0)waitForRelease.turn=false;
    const {press}=pad;
    if(mode!=='ski'){
      if(press.size)controllerMenu(mode,press,plannerUI);
      return;
    }
    if(press.has(9))return stop();
    if(press.has(2))return openRoute();
    if(press.has(3))return go();
    // A launch or resume press must be released before it can descend.
    if(press.has(0))padJump=padDescend=true;
    if(!pad.action)padDescend=false;
  }
  // Rebuild from a clean page after GPU loss. Restoring WebGL alone
  // does not restore the contents of our cached shadow and snow maps.
  let lost=false;
  el('mountain').addEventListener('webglcontextlost',event=>{
    event.preventDefault();
    lost=true;
    if(COUNT_RUNS)sample?.graphicsLost();
    race?.close();
    set('loading');
    if(about.open)about.close();
    el('loading').classList.add('failed');
    el('message').textContent='Graphics interrupted. Reload to start a new run.';
    const reload=document.createElement('button');
    reload.textContent='Reload game';
    reload.onclick=()=>location.reload();
    el('loading').append(reload);
    reload.focus();
  },{once:true});
  function frame(now){
    if(lost)return;
    requestAnimationFrame(frame);
    if(document.hidden)return;
    const before=mode,pad=poll();
    if(!race?.open)controller(pad);
    else lastPad=pad;
    if(before!==mode)return;
    if(mode==='map')return preview.frame(now);
    if(mode!=='ski')return;
    if(race?.active&&!race.tick(s,clock)){
      if(COUNT_RUNS)sample?.pause();
      return;
    }
    if(COUNT_RUNS)sample?.frame(now);
    const dt=clock.advance(now,time=>{
      const input=inputs.sample(time,sport==='speed'&&!s.launched);
      if(pad&&!race?.open){
        if(!waitForRelease.turn)input.turn||=pad.turn;
        if(!waitForRelease.tuck)input.tuck||=pad.tuck;
        if(!waitForRelease.brake)input.brake||=pad.brake;
        input.jump||=padJump;
        input.descend||=padDescend;
        padJump=false;
      }
      if(sport==='flight'){
        const walk=s.walk,ready=walk?.anchor;
        if(!walk)stepFlight(land,area,s,input,1/120);
        // Ground contact starts a runout for either grade of landing.
        // Only stepLanding decides which outcomes permit a walk.
        if(walk||s.end)stepLanding(land,area,s,1/120,input);
        if(!walk&&s.walk)addPoint();
        if(!ready&&s.walk?.anchor){resetTouch();inputs.reset();resetPad()}
      }else if(sport==='speed')stepSpeed(land,area,s,input,1/120);
      else stepRun(land,area,s,input,1/120);
      return !s.end;
    },s);
    draw(clock.present(s,land),clock.displayDt,budget(dt));hud();
    const crash=s.fall?s.fall.speed*s.landing:0;
    fx.update({...s,v:s.v+crash,lean:Math.abs(s.edge)+.8*s.skid+s.tumble},true);
    if(s.end){
      if(race?.active)race.recover();
      else stop();
    }
  }
  el('retry').onclick=go;
  el('pause').onclick=stop;
  el('finish').onclick=()=>{
    if(mode==='ski'&&s.walk?.anchor){s.end=s.walk.outcome;stop()}
  };
  el('resume').onclick=()=>set('ski');
  el('backToStart').onclick=el('newRun').onclick=back;
  function openRoute(){
    if(race?.active)return;
    set('route');
    plannerUI.openRoute(s,points);
  }
  function resumeRoute(){
    plannerUI.closeRoute();
    set('ski');
    el('openRoute').focus({preventScroll:true});
  }
  el('openRoute').onclick=el('miniButton').onclick=openRoute;
  el('continueRun').onclick=resumeRoute;
  el('setup').onclick=e=>{
    if(mode==='route'&&e.target===el('setup'))resumeRoute();
  };
  window.addEventListener('keydown',e=>{
    if(race?.open||mode==='map'||mode==='loading'||e.metaKey||e.ctrlKey||e.altKey)return;
    const k=e.code;
    if(mode==='route'){
      if(k==='Escape'||k==='KeyM'){
        e.preventDefault();if(!e.repeat)resumeRoute();
      }
      return;
    }
    if(k==='Enter'&&e.target.closest?.('#tools button,#miniButton,#result button'))return;
    if(k==='Space'&&(mode==='paused'||mode==='end')&&e.target.closest?.('#result button'))return;
    if(!['ArrowLeft','ArrowRight','ArrowDown','ArrowUp','KeyW','KeyA','KeyS','KeyD','Space','Escape','Enter','KeyR','KeyM'].includes(k))return;
    e.preventDefault();
    if(e.repeat)return;
    if(k==='KeyM'){if(mode==='ski')openRoute();return}
    if(k==='KeyR')go();
    else if(mode==='ski'){
      if(k==='Escape')stop();
      else inputs.change(k,true,e.timeStamp);
    }else if(mode==='paused'&&(k==='Escape'||k==='Enter'))set('ski');
    else if(mode==='end'&&k==='Escape')back();
  });
  window.addEventListener('keyup',e=>{if(mode==='ski')inputs.change(e.code,false,e.timeStamp)});
  const interrupt=()=>{if(mode==='ski')race?.active?release():stop()};
  window.addEventListener('blur',interrupt);
  window.addEventListener('pagehide',interrupt);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)interrupt()});
  // During play the next animation frame resizes with the interpolated
  // pose. Drawing the raw state here can rewind the trail on that frame.
  window.addEventListener('resize',()=>{if(!lost&&s&&draw&&mode!=='map'&&mode!=='ski')draw(s)});
  // Paint the working menu before constructing the WebGL scene.
  requestAnimationFrame(()=>requestAnimationFrame(frame));
  if(COUNT_RUNS)count('play');
}
init().catch(error);
