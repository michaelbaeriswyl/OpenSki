// Run from the checkout with a validated pack, including in a creator preview.
// npm run check:runs -- schwarzsee --route=named
import {readFileSync,statSync} from 'node:fs';
import {registerHooks} from 'node:module';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {gunzipSync} from 'node:zlib';
import {readPack} from '../tools/pack.mjs';
import {parseArgs} from 'node:util';
const {positionals,values:{route,search,recommend,seconds,defaultStart}}=parseArgs({allowPositionals:true,options:{
  defaultStart:{type:'boolean'},route:{type:'string'},seconds:{type:'string'},search:{type:'boolean'},recommend:{type:'boolean'}
}});
if(defaultStart && (search || recommend))throw Error('Check the default start separately from start selection');
if(!positionals.length||positionals.length>2)throw Error('Expected mountain id and optional preview directory');
const [id,project='.']=positionals;
const duration=Number(seconds??300);
if(!Number.isInteger(duration)||duration<1||duration>900||(seconds!==undefined&&route===undefined))throw Error('Use --seconds 1–900 with --route');
process.chdir(project);
const pack=readPack(id);
const hooks=registerHooks({resolve(name,context,next){
  if(name.startsWith('#mountain/'))return next(pathToFileURL(resolve('mountains',id,name.slice(10))).href,context);
  return next(name,context);
}});
const {terrain,rad,full}=await import('../src/world/terrain.js');
const {features,mountain,pisteLayer}=await import('../src/world/region.js');
const {starts,pistes}=await import('../src/world/pistes.js');
const {start}=await import('../src/physics/physics.js');
const {stepRun}=await import('../src/physics/run.js');
const {startFlight,stepFlight}=await import('../src/physics/flight.js');
const {startSpeed,stepSpeed}=await import('../src/physics/speed.js');
const {alpineAir}=await import('../src/physics/air.js');
const {forestFill}=await import('../src/rendering/forest-fill.js');
const {settings}=await import('../src/rendering/look.js');
hooks.deregister();
if(mountain.id!==id)throw Error('Incorrect mountain binding');
const arrays=['height','horizon','water','trees'].map((key,i)=>{
  const bytes=gunzipSync(readFileSync(pack.layers[key].path));
  return i<2?new Int16Array(bytes.buffer,bytes.byteOffset,bytes.length/2):bytes;
});
const land=terrain(...arrays,features,world=>forestFill(world,settings.forestFill));
const tenth=v=>Math.round(10*v)/10;
function trial(place,sport){
  const flight=sport==='flight',speed=sport==='speed';
  const s=(speed?startSpeed:flight?startFlight:start)(land,place);
  s.sport=sport;
  if(speed||flight)s.wind=alpineAir(pack.startHour??13,pack.date);
  const step=speed?stepSpeed:flight?stepFlight:stepRun;
  let on=0,maxAir=0;
  const input={turn:0,brake:false,jump:false,tuck:speed};
  for(let i=0;i<120*12&&!s.end;i++){
    step(land,full,s,input,1/120);
    if(land.packed(s.x,s.z)>.5)on++;
    maxAir=Math.max(maxAir,s.air||0);
  }
  const fall=land.height(place.x,place.z)-land.height(s.x,s.z);
  const ok=Number.isFinite(s.travel+fall+maxAir)&&!s.crashes&&!s.end&&s.travel>=60&&fall>=10&&(!flight||s.air>5)&&(!speed||s.launched);
  const wing=speed?{boosted:s.launched,clearedOneMetre:maxAir>1}:{};
  return {sport,ok,...wing,metres:tenth(s.travel),terrainDrop:tenth(fall),peakAir:tenth(maxAir),crashes:s.crashes||0,end:s.end||'',overPistePct:tenth(on/14.4)};
}
function launch(d){
  const block=land.obstacle(d.x,d.z)||!!land.sweep(d.x,d.z,-8*Math.sin(d.heading),8*Math.cos(d.heading),0,0,true);
  return {name:d.name,x:tenth(d.x),z:tenth(d.z),heading:tenth((d.heading/rad+360)%360)%360,block,tests:['ski','board','flight','speed'].map(s=>trial(d,s))};
}
const report={id,layerBytes:Object.values(pack.layers).reduce((n,l)=>n+statSync(l.path).size,0),
  trees:land.trees.filter(Boolean).length,buildings:features.buildings.length,lifts:features.lifts.length,
  pistePieces:pistes.length,namedStarts:starts(land).length,
  launches:(defaultStart ? pack.starts.slice(0,1) : pack.starts).map(d=>launch({...d,heading:d.heading*rad}))};
// Test the exact tenths that would be written to the manifest. Use the
// named-start clearance envelope (10 m behind, 28 m ahead) even at bends.
function candidate(run,x,z,degrees,offset){
  x=tenth(x);z=tenth(z);
  const heading=tenth((degrees+360)%360)%360;
  const dx=Math.sin(heading*rad),dz=-Math.cos(heading*rad);
  const drop=d=>land.height(x,z)-land.height(x+dx*d,z+dz*d);
  if(drop(12)<.7||land.lake(x,z)||land.obstacle(x,z)||
    land.sweep(x,z,-10*dx,-10*dz,0,0,true)||land.sweep(x,z,28*dx,28*dz,0,0,true))return;
  // Cheap estimate before spending 5,760 physics steps per trial. Reward
  // a long straight on snow without asking for the steepest terrain.
  let estimate=Math.min(15,drop(60))-.08*offset;
  for(const d of [20,40,60,80,100])estimate+=10*land.packed(x+dx*d,z+dz*d);
  return {name:run.name||'',grade:run.grade,x,z,heading,offset,estimate};
}
function samples(run){
  const choices=[];
  // Sample from both ends. The order of mapped vertices need not be downhill.
  for(const points of [run.points,run.points.toReversed()]){
    let offset=0,next=0;
    for(let i=1;i<points.length&&next<180;i++){
      const [x,z]=points[i-1],[u,v]=points[i],len=Math.hypot(u-x,v-z);
      const degrees=Math.atan2(u-x,z-v)/rad;
      for(;next<offset+len&&next<180;next+=12){
        const t=(next-offset)/len;
        const c=candidate(run,x+t*(u-x),z+t*(v-z),degrees,next);
        if(c)choices.push(c);
      }
      offset+=len;
    }
  }
  return choices;
}
const gradeRank={easy:0,intermediate:1,expert:2};
function evaluate(c){
  const q=launch({...c,heading:c.heading*rad});
  const [ski,board,,speed]=q.tests;
  const score=1000*q.tests.filter(t=>t.ok).length+2*Math.min(ski.overPistePct,board.overPistePct)
    +Math.min(120,...q.tests.map(t=>t.metres))+(speed.clearedOneMetre?20:0)-.25*c.offset-50*gradeRank[c.grade];
  return {...q,grade:c.grade,offset:c.offset,score:tenth(score)};
}
const valid=q=>!q.block&&q.tests.every(t=>t.ok);
function findLaunches(){
  const groups=new Map();
  for(const run of pistes){
    const key=run.name||run;
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(...samples(run));
  }
  const best=[];
  let tested=0;
  // Up to 16 groups and one fallback, 10 trials and 4 heading refinements each.
  // Keep separate unnamed ways for ski areas without any named pistes.
  const ranked=[...groups.values()].filter(g=>g.length);
  for(const g of ranked)g.sort((a,b)=>b.estimate-a.estimate);
  ranked.sort(([a],[b])=>Number(!a.name)-Number(!b.name)||gradeRank[a.grade]-gradeRank[b.grade]||b.estimate-a.estimate);
  const shortlist=ranked.slice(0,16);
  if(shortlist.every(([c])=>c.name)){
    const fallback=ranked.find(([c])=>!c.name);
    if(fallback)shortlist.push(fallback);
  }
  for(const choices of shortlist){
    if(!choices[0].name&&best.some(q=>q.name&&valid(q)))continue;
    const trials=choices.slice(0,10).map(evaluate);
    tested+=trials.length;
    let winner=trials.sort((a,b)=>b.score-a.score)[0];
    for(const step of [6,2]){
      const base=winner;
      for(const delta of [-step,step]){
        const c=candidate(base,base.x,base.z,base.heading+delta,base.offset);
        if(!c)continue;
        const q=evaluate(c);
        tested++;
        if(q.score>winner.score)winner=q;
      }
    }
    best.push(winner);
  }
  report.search={tested,eligibleGroups:ranked.length};
  return best.sort((a,b)=>b.score-a.score);
}
function recommendations(best){
  // Pack validation checks even names on pieces trimmed away near stations.
  const used=new Set(pisteLayer.runs.map(r=>r.name));
  const chosen=[];
  const cleared=q=>q.tests.find(t=>t.sport==='speed').clearedOneMetre;
  // A catchment can contain runs from a neighbouring resort at the edge.
  // Prefer central starts with enough room to ride before hitting the boundary.
  const priority=q=>q.score-Math.hypot(q.x-3000,q.z-3000)*.04;
  for(const q of best.filter(valid).sort((a,b)=>Number(cleared(b))-Number(cleared(a))||priority(b)-priority(a))){
    if(chosen.some(s=>Math.hypot(s.x-q.x,s.z-q.z)<30))continue;
    const label=q.name?q.name+' start':'Piste start';
    let name=label;
    for(let i=2;used.has(name);i++)name=label+' '+i;
    used.add(name);
    chosen.push({name,x:q.x,z:q.z,heading:q.heading});
    if(chosen.length===4)break;
  }
  return chosen;
}
if(search||recommend)report.best=findLaunches();
if(recommend)report.recommended=recommendations(report.best);
// Follow a single mapped line using steering, push and brake only.
function descent(run,sport){
  const {points}=run;
  const segments=[];
  let length=0;
  for(let i=1;i<points.length;i++){
    const [x,z]=points[i-1],[u,v]=points[i];
    const len=Math.hypot(u-x,v-z);
    segments.push({x,z,dx:(u-x)/len,dz:(v-z)/len,len,at:length});
    length+=len;
  }
  if(length<30)return null;
  const first=segments[0];
  const s={...start(land,{...first,heading:Math.atan2(first.dx,-first.dz)}),sport};
  let progress=0,maxOffset=0,off=0,ticks=0,finished=false;
  const [endX,endZ]=points.at(-1);
  for(;ticks<duration*120&&!s.end;ticks++){
    let offset=Infinity,along=progress;
    for(const seg of segments){
      if(seg.at>progress+12||seg.at+seg.len<progress-10)continue;
      const x=s.x-seg.x,z=s.z-seg.z;
      const t=Math.max(0,Math.min(seg.len,x*seg.dx+z*seg.dz,progress+12-seg.at));
      const d=Math.hypot(x-t*seg.dx,z-t*seg.dz);
      if(d<offset){offset=d;along=t+seg.at}
    }
    progress=Math.max(progress,along);
    maxOffset=Math.max(maxOffset,offset);
    if(offset>8)off++;
    if(progress>=length-12&&Math.hypot(s.x-endX,s.z-endZ)<12){finished=true;break}
    const target=Math.min(length,progress+Math.max(6,.95*s.v));
    const b=segments.find(k=>k.at+k.len>=target)??segments.at(-1);
    const angle=Math.atan2(b.x+b.dx*(target-b.at)-s.x,s.z-b.z-b.dz*(target-b.at))-s.course;
    const err=Math.atan2(Math.sin(angle),Math.cos(angle));
    const turn=Math.min(1,Math.max(-1,err*2.4));
    stepRun(land,full,s,{turn,brake:s.v>9,tuck:s.v<4,jump:false},1/120);
  }
  return {id:run.id,name:run.name,sport,finished,withinWidth:off===0,length:tenth(length),metres:tenth(s.travel),progressPct:tenth(progress/length*100),seconds:tenth(ticks/120),crashes:s.crashes,maxOffset:tenth(maxOffset),offLineSeconds:tenth(off/120),end:s.end};
}
if(route!==undefined){
  const all=route==='named'||route==='all';
  if(!all&&!/^\d+$/.test(route))throw Error('Expected a numeric way ID, named or all');
  const matches=pistes.filter(p=>all?(route==='all'||p.name):String(p.id)===route);
  if(!matches.length||(!all&&matches.length!==1))throw Error('Expected named pistes or a unique way ID');
  report.routeLimitSeconds=duration;
  report.descents=[];
  report.shortSegments=[];
  for(const r of matches){
    const ski=descent(r,'ski');
    if(!ski){
      if(!all)throw Error('Select a descent of at least 30 m');
      report.shortSegments.push({id:r.id,name:r.name});
      continue;
    }
    report.descents.push(ski,descent(r,'board'));
  }
  if(!report.descents.length)throw Error('No matching descents of at least 30 m');
}
console.log(JSON.stringify(report,null,2));
if(report.descents?.some(q=>!q.finished||q.crashes||!q.withinWidth))process.exitCode=1;
if(recommend?!report.recommended.length:!report.launches.every(valid))process.exitCode=1;
