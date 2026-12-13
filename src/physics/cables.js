import {Vector3,Ray,Line3,Matrix4,Euler,Object3D,Vector2,MathUtils} from 'three';
import {launchShape} from '../athletes/inflate.js';
import {liftLayout} from '../world/lifts.js';
import {steps,snowUnder} from '../athletes/touchdown.js';
import {section,wingOffset,wingPitch,cells,flightPivot,pilotFrame,flightBoot,grip,ringPoint,drawLines,
  speedScale,speedPivotHeight,speedPivot,speedBrake,speedGrip,speedRing} from '../athletes/canopy.js';

// Keep the finite pieces of the rendered sag and the roller runs. Index
// their expanded bounds once per terrain so even a high flight is cheap.
const layouts=new WeakMap(),cell=x=>Math.floor(x/32);
function index(land){
  const grid=new Map(),{lines}=liftLayout(land);
  for(let i=0;i<lines.length;i+=2){
    const a=lines[i],b=lines[i+1];
    const low=a.clone().min(b).addScalar(-12);
    const high=a.clone().max(b).addScalar(12);
    for(let x=cell(low.x);x<=cell(high.x);x++)for(let z=cell(low.z);z<=cell(high.z);z++){
      const key=x*1000+z;
      if(!grid.has(key))grid.set(key,[]);
      grid.get(key).push({a,b,low,high});
    }
  }
  layouts.set(land,grid);
  return grid;
}

// Closed, reduced cross sections of the same sail as the visible mesh.
// A ring includes upper and lower cloth, the intake and the trailing hem.
const ribs=[];
let minY=Infinity,maxY=-Infinity,minZ=Infinity,maxZ=-Infinity;
function buildRibs(){
  const chord=[0,.06,.16,.32,.52,.75,1];
  for(let i=0;i<=cells;i++){
    const u=i*2/cells-1;
    const ring=[];
    for(const side of [1,-1])for(const t of side===1?chord:chord.slice(0,-1).reverse()){
      const v=section(u,t,side);
      // Include maximum brake displacement in the local bounds.
      minY=Math.min(minY,v.y-t**4*(.22+.34*Math.abs(u)));
      maxY=Math.max(maxY,v.y);
      minZ=Math.min(minZ,v.z);maxZ=Math.max(maxZ,v.z);
      ring.push({v,rest:v.clone(),t,t4:t**4});
    }
    ribs.push({u,ring});
  }
}

const ray=new Ray(),segment=new Line3(ray.origin,new Vector3()),end=segment.end;
const ski=new Ray(new Vector3(),new Vector3(0,0,1));
const point=new Vector3(),near=new Vector3(),inverse=new Matrix4(),rotation=new Euler();
function triangle(a,b,c,lengthSq){
  return ray.intersectTriangle(a,b,c,false,point)&&point.distanceToSquared(ray.origin)<=lengthSq;
}
// Prepare the same 96 segments once per near-cable tick. Do not fill
// the open space between the two fans or between individual strands.
const pivot=new Object3D(),pilot=new Object3D(),controls=new Vector2();
const lines=Array.from({length:96},()=>new Line3());
let count=0,stand,gait;
function pilotPose(land,s){
  if(stand===undefined){
    stand=1-MathUtils.smoothstep(s.air,.15,3.25);
    gait=stand?steps(null,snowUnder(land,s)):null;
    pilotFrame(pilot,s,stand,gait);
    pilot.updateMatrix();
  }
}
function addLine(a,b){lines[count++].set(a,b)}
function suspension(land,s,lengthSq,probe,layout,tension,cord){
  if(!count){
    const speed=s.sport==='speed';
    if(speed)speedPivot(pivot,s);
    else{
      pilotPose(land,s);
      pivot.scale.setScalar(1);
      flightPivot(pivot,s);
    }
    pivot.updateMatrix();
    controls.set(tension*cord,tension*s.edge);
    for(const side of [-1,1]){
      const hand=speed?speedGrip(new Vector3(),s,side):grip(new Vector3(),s,side).applyMatrix4(pilot.matrix);
      drawLines(side,speed?speedRing(new Vector3(),side,s,pivot):ringPoint(side,pilot),hand,pivot,controls,addLine,layout?.shape,layout?.slack,layout?.ground);
    }
  }
  // A closest pass within 25 mm warrants finer time resolution,
  // while only an actual 20 mm contact can stop the pilot.
  const margin=.025,radiusSq=.020**2;
  const {origin}=ray;
  const x0=Math.min(origin.x,end.x)-margin,x1=Math.max(origin.x,end.x)+margin;
  const y0=Math.min(origin.y,end.y)-margin,y1=Math.max(origin.y,end.y)+margin;
  const z0=Math.min(origin.z,end.z)-margin,z1=Math.max(origin.z,end.z)+margin;
  ray.direction.subVectors(end,origin).normalize();
  for(const line of lines){
    const {start:a,end:b}=line;
    if((a.x<x0&&b.x<x0)||(a.x>x1&&b.x>x1)||
       (a.y<y0&&b.y<y0)||(a.y>y1&&b.y>y1)||
       (a.z<z0&&b.z<z0)||(a.z>z1&&b.z>z1))continue;
    let gap=ray.distanceSqToSegment(a,b,near);
    if(gap>margin*margin)continue;
    // A ray extends beyond the second roller. Clamp to the actual
    // span before accepting the hit, including on parallel lines.
    if(near.distanceToSquared(origin)>lengthSq)gap=line.closestPointToPoint(end,true,near).distanceToSquared(end);
    if(gap<=radiusSq)return true;
    if(probe&&gap<=margin*margin)probe.close=true;
  }
  return false;
}
function touches(a,b,s,land,probe,layout){
  const local=p=>p.sub(point).applyMatrix4(inverse);
  point.set(s.x,s.y+s.air,s.z);
  inverse.makeRotationY(s.heading);
  const start=local(ray.origin.copy(a));
  local(end.copy(b));
  let lengthSq=start.distanceToSquared(end);
  const speed=s.sport==='speed',scale=speed?speedScale:1;
  // Pilot, boots and the two running surfaces. Clamp to finite cable ends.
  for(const [y,z,r] of speed?[[.42,0,.28],[.88,0,.31],[1.24,-.09,.29],[1.60,-.14,.2]]:
    [[.59,0,.33],[1,.02,.31],[1.36,0,.22]]){
    point.set(0,y,z);
    segment.closestPointToPoint(point,true,near);
    if(near.distanceToSquared(point)<=r*r)return true;
  }
  if(Math.min(start.y,end.y)<.65&&Math.max(start.y,end.y)>-.45){
    for(const side of [-1,1]){
      if(speed){
        point.set(.15*side,.16,0);
        segment.closestPointToPoint(point,true,near);
        if(near.distanceToSquared(point)<.2**2)return true;
        ski.origin.set(.15*side,.035,-.9);
        let gap=ski.distanceSqToSegment(start,end,near);
        if(near.z>.82){
          point.set(.15*side,.035,.82);
          gap=segment.closestPointToPoint(point,true,near).distanceToSquared(point);
        }
        if(gap<.07**2)return true;
      }else{
        pilotPose(land,s);
        flightBoot(point,s,side,stand);
        if(gait){
          const {x,y,z}=gait.feet[side<0?0:1];
          point.lerp(near.set(x,y-pilot.position.y,z),stand);
        }
        point.applyMatrix4(pilot.matrix);
        segment.closestPointToPoint(point,true,near);
        if(near.distanceToSquared(point)<=.175**2)return true;
      }
    }
  }
  const cord=speed?speedBrake(s):s.brake;
  const tension=MathUtils.smoothstep(s.inflation??1,.94,1);
  if(Math.max(start.y,end.y)>.35&&Math.min(start.y,end.y)<9&&
     Math.max(start.z,end.z)>-3.5&&Math.min(start.z,end.z)<(layout?7:3.5)&&suspension(land,s,lengthSq,probe,layout,tension,cord))return true;
  // A banked, braked hem can dip below 2.5 m. Cull only in cloth space.
  // Undo the live harness offset, bank, pitch and the cloth's pivot.
  const offset=wingOffset(s);
  point.set(scale*offset.x,(speed?speedPivotHeight:1)+scale*offset.y,0);
  inverse.makeRotationFromEuler(rotation.set(wingPitch(s),0,-s.bank,'ZXY')).transpose();
  local(start).divideScalar(scale).y++;local(end).divideScalar(scale).y++;
  lengthSq/=scale*scale;
  if(!ribs.length)buildRibs();
  if(!layout&&(Math.max(start.y,end.y)<minY||Math.min(start.y,end.y)>maxY||
     Math.max(start.z,end.z)<minZ||Math.min(start.z,end.z)>maxZ))return false;
  ray.direction.subVectors(end,start).normalize();
  // All segments of a nearby lift test the same pose. Bend this mesh
  // once per sample, then reject spans outside the actual cloth bounds.
  if(!layout?.bounds){
    const bounds=layout?{bottom:Infinity,top:-Infinity,front:Infinity,back:-Infinity}:null;
    for(const {u,ring} of ribs){
      const brake=.22*cord+.34*Math.max(0,u*s.edge);
      for(const {v,rest,t,t4} of ring){
        v.copy(rest);
        if(layout)layout.shape(v,u,t);
        v.y-=brake*tension*t4;
        if(bounds){
          bounds.bottom=Math.min(bounds.bottom,v.y);
          bounds.top=Math.max(bounds.top,v.y);
          bounds.front=Math.min(bounds.front,v.z);
          bounds.back=Math.max(bounds.back,v.z);
        }
      }
    }
    if(layout)layout.bounds=bounds;
  }
  if(layout){
    const {bottom,top,front,back}=layout.bounds;
    if(Math.max(start.y,end.y)<bottom||Math.min(start.y,end.y)>top||
       Math.max(start.z,end.z)<front||Math.min(start.z,end.z)>back)return false;
  }
  for(let i=1;i<ribs.length;i++){
    const left=ribs[i-1].ring,right=ribs[i].ring;
    for(let j=0,k=left.length-1;j<left.length;k=j++){
      const a=left[k].v,b=right[k].v,c=right[j].v,d=left[j].v;
      if(triangle(a,b,c,lengthSq)||triangle(a,c,d,lengthSq))return true;
    }
  }
  for(const {ring} of [ribs[0],ribs.at(-1)])for(let i=1;i+1<ring.length;i++)
    if(triangle(ring[0].v,ring[i].v,ring[i+1].v,lengthSq))return true;
  return false;
}

export function cableContact(land,s,probe){
  if(!land.lifts?.length)return false;
  const nearby=(layouts.get(land)??index(land)).get(cell(s.x)*1000+cell(s.z));
  if(!nearby)return false;
  count=0;stand=undefined;
  const y=s.y+s.air,layout=launchShape(land,s);
  for(const {a,b,low,high} of nearby){
    if(s.x<low.x||s.x>high.x||s.z<low.z||s.z>high.z||y<low.y||y>high.y)continue;
    if(touches(a,b,s,land,probe,layout))return true;
  }
  return false;
}

// The 12 m padding around each lift segment leaves several metres of
// approach clearance at normal flight speeds. Avoid pose copies outside
// that volume, including on long glides directly above the lifts.
export function cableStart(land,s){
  if(!land.lifts?.length)return;
  const nearby=(layouts.get(land)??index(land)).get(cell(s.x)*1000+cell(s.z));
  if(!nearby)return;
  const y=s.y+s.air;
  for(const {low,high} of nearby){
    if(s.x<low.x||s.x>high.x||s.z<low.z||s.z>high.z||y<low.y||y>high.y)continue;
    return {...s};
  }
}

const poseKeys=['heading','bank','swing','pitch','tuck','brake','edge','descend'];
// Bound spacing by translation plus the motion of a wingtip about its
// pivot. Sample the actual rig, never inflate the individual strands.
export function cableTime(land,start,s,dx,dy,dz,dt,limit){
  const angular=Math.abs(s.heading-start.heading)+Math.abs(s.bank-start.bank)+
    Math.abs(s.pitch-start.pitch)+.5*Math.abs(s.swing-start.swing);
  const cord=s.sport==='speed'?speedBrake(s)-speedBrake(start):s.brake-start.brake;
  const motion=Math.hypot(dx,dy,dz)+9*angular+.34*Math.abs(s.edge-start.edge)+.22*Math.abs(cord)
    +.32*Math.abs(s.descend-start.descend)+16*Math.abs((s.inflation??1)-(start.inflation??1))
    +.12*Math.abs((s.flare??0)-(start.flare??0));
  const n=Math.min(48,Math.max(1,Math.ceil(limit*motion/.025)));
  const sample={...start};
  const probe={close:false};
  function hit(f){
    for(const key of poseKeys)sample[key]=start[key]+f*(s[key]-start[key]);
    if(start.sport==='speed'){
      sample.liftoff=s.liftoff;
      sample.inflation=start.inflation+f*(s.inflation-start.inflation);
      sample.flare=start.flare+f*(s.flare-start.flare);
    }
    sample.t=start.t+f*dt;
    sample.x=start.x+f*dx;sample.z=start.z+f*dz;
    sample.y=land.height(sample.x,sample.z);
    sample.air=start.y+start.air+f*dy-sample.y;
    probe.close=false;
    return cableContact(land,sample,probe);
  }
  let previousClose=false;
  for(let i=0;i<=n;i++){
    let hi=limit*i/n,lo=Math.max(0,limit*(i-1)/n);
    let contact=hit(hi);
    const refine=previousClose||probe.close;
    previousClose=probe.close;
    // A finite cable end may just brush a line and leave before the
    // next coarse sample. Test the intervening fractions in time order.
    if(i>0&&(refine||contact)){
      const subdivisions=8,step=(hi-lo)/subdivisions;
      for(let k=1;k<subdivisions;k++){
        const f=lo+step*k;
        if(hit(f)){hi=f;contact=true;break}
      }
      lo=hi-step;
    }
    if(!contact)continue;
    for(let j=0;j<5&&lo<hi;j++){
      const mid=(lo+hi)*.5;
      if(hit(mid))hi=mid;else lo=mid;
    }
    // Freeze the same attitude as the contact, even on a fast bank.
    if(start.sport==='speed'){
      s.inflation=start.inflation+hi*(s.inflation-start.inflation);
      s.flare=start.flare+hi*(s.flare-start.flare);
    }
    for(const key of poseKeys)s[key]=start[key]+hi*(s[key]-start[key]);
    return hi;
  }
}
