import {Vector3,MathUtils} from 'three';
const {smoothstep,lerp}=MathUtils;
const {sin,cos,PI,max,min,abs}=Math;

// Local x is to the pilot's right and z points back along the runout.
export function snowUnder(land,s){
  const c=cos(s.heading),d=sin(s.heading);
  return (x,z)=>land.height(s.x+c*x-d*z,s.z+d*x+c*z)-s.y;
}

function boot(ground,x,z,lift,roll=0){
  const pitch=Math.atan((ground(x,z-.19)-ground(x,z+.19))/.38)+roll;
  // Keep the downhill toe and uphill heel above the mesh, even
  // where one boot straddles the diagonal between terrain triangles.
  let y=-Infinity;
  // Match the load-bearing tread inside the lifted toe and rounded heel.
  for(const dz of [-.15,.07])for(const side of [-1,1]){
    const dx=side*(dz<0?.058:.05);
    const base=ground(x+dx,z+cos(pitch)*dz-.0735*sin(pitch));
    y=max(y,base+.0735*cos(pitch)+sin(pitch)*dz);
  }
  return {x,z,y:y+.0025+lift,pitch,lift};
}

function support(feet,sway,ceiling){
  return min(ceiling,...feet.map((p,i)=>{
    const lateral=sway===undefined?0:p.x-sway-(i?1:-1)*.121;
    return p.y+Math.sqrt(max(0,.823**2-p.z**2-lateral**2));
  }));
}

// Automatic runout and the pre-touchdown stance.
export function steps(w,ground){
  const distance=w?.distance??0;
  const pace=w?lerp(1,smoothstep(w.limit-distance,0,.64),smoothstep(w.age,0,.19)):1;
  const feet=[-1,1].map(side=>{
    const phase=(distance/1.32+(side===1?.5:0))%1;
    const swing=max(0,2*phase-1);
    return boot(ground,.143*side,pace*1.32*(phase-.25-smoothstep(swing,0,1)),.124*pace*sin(PI*swing)**2);
  });
  // Absorb a rough landing with a deeper, slower knee bend.
  const hard=w?.outcome==='Hard landing';
  const dip=w?(hard?.158:.088)*sin(PI*min(1,w.age/(hard?.61:.38))):0;
  const upright=w?smoothstep(w.age,1.6,2.7):0;
  return {feet,height:support(feet,undefined,.88+.017*upright)-dip};
}

// Keep the supporting ankle on its world-space footprint. The free boot
// steps to a predicted contact, then settles there through the next swing.
export function walkingPose(){
  let run,anchors,next,step,heading,turn,sway,previous;
  return (s,ground,dt)=>{
    const w=s.walk;
    if(!w?.onFoot){run=null;return steps(w,ground)}
    // Predict the next support point with a short acceleration lead.
    const accel=run===w&&dt?(w.speed-previous)/dt:0;
    previous=w.speed;
    // Never project a backward step from the final deceleration to zero.
    const lead=min(.4,abs(w.speed));
    const speed=w.speed+MathUtils.clamp(.15*accel,-lead,lead);
    const target=(k,time)=>{
      // Displacement follows the midpoint tangent of a turn. The
      // lateral foot offset follows the heading at the end of the arc.
      const yaw=s.heading+turn*time,course=(s.heading+yaw)*.5,side=k?1:-1;
      const lateral=side*(.143-.015*w.moving),ahead=speed*time;
      return {x:s.x+lateral*cos(yaw)+ahead*sin(course),z:s.z+lateral*sin(yaw)-ahead*cos(course)};
    };
    if(run!==w||!dt){
      run=w;heading=s.heading;turn=sway=0;step=null;next=0;
      anchors=[target(0,0),target(1,0)];
    }
    const change=s.heading-heading;
    heading=s.heading;
    const rate=dt?MathUtils.clamp(change/dt,-2,2):0;
    turn+=(rate-turn)*(1-Math.exp(-dt*12));
    const error=k=>{
      const q=target(k,0);
      return Math.hypot(q.x-anchors[k].x,q.z-anchors[k].z);
    };
    if(!step){
      const moving=abs(w.speed)>.08||abs(rate)>.1;
      const k=moving?next:Number(error(1)>error(0));
      if(moving||error(k)>.022){
        // Allow a longer support phase on straight, deliberate steps.
        // Shorten the reach for pivots to clear the planted boot.
        const travel=smoothstep(abs(w.speed),.15,.8);
        const settle=smoothstep(error(k),.11,.29)*(1-smoothstep(abs(rate),.1,.75));
        const length=lerp(.22+.07*settle,lerp(w.speed>0?.333:.40,.30,smoothstep(abs(rate),.2,1.15)),travel);
        step={k,from:anchors[k],age:0,length,sign:Math.sign(w.speed)};
        next=1-k;
      }
    }
    let lift=0,roll=0;
    if(step){
      const {k,from,length}=step;
      step.age+=dt;
      const f=step.age>length-1e-8?1:step.age/length;
      if(f<.72||!step.to)step.to=target(k,length*(1.5-f));
      const t=smoothstep(f,.075,.925),to=step.to;
      const shoe=anchors[k]={x:lerp(from.x,to.x,t),z:lerp(from.z,to.z,t)};
      // On the inside of a curve, a straight chord can pass through the
      // planted boot. Guide only the swinging ankle around its neighbour.
      const other=anchors[1-k],sign=k?1:-1;
      const width=sign*((shoe.x-other.x)*cos(heading)+(shoe.z-other.z)*sin(heading));
      const out=sign*max(0,.17-width);
      shoe.x+=out*cos(heading);
      shoe.z+=out*sin(heading);
      const span=Math.hypot(to.x-from.x,to.z-from.z);
      const arc=sin(PI*f)**(3-smoothstep(span,.16,.4));
      lift=arc*(.025+.051*smoothstep(span,.08,.5));
      roll=-step.sign*.16*sin(2*PI*f)*arc;
      if(f===1)step=null;
    }
    const weight=step?(step.k?-1:1)*lift*.47:0;
    sway+=(weight-sway)*(1-Math.exp(-dt*16));
    const feet=anchors.map((a,i)=>{
      const dx=a.x-s.x,dz=a.z-s.z;
      const x=dx*cos(heading)+dz*sin(heading),z=-dx*sin(heading)+dz*cos(heading);
      // Roll off the trailing toe and receive the next step on the heel.
      const rocker=(z>0?-.242:.17)*smoothstep(abs(z),.12,.32);
      return boot(ground,x,z,step?.k===i?lift:0,MathUtils.clamp(rocker+(step?.k===i?roll:0),-.245,.245));
    });
    // Round off the transfer of weight between legs. Using a hard
    // minimum makes a straight knee snap as the other foot lands.
    const easeMin=(a,b)=>Math.min(a,b)-Math.max(0,.046-abs(a-b))**2/.184;
    const reach=feet.map((p,i)=>{
      const dx=p.x-sway-(i?1:-1)*.121;
      return p.y+Math.sqrt(max(0,.826**2-p.z**2-dx**2));
    });
    // Let the supporting knee extend just short of lockout. Keep the
    // stance bounded by the lower boot on traverses and long strides.
    const effort=max(w.moving,smoothstep(max(abs(feet[0].z),abs(feet[1].z)),.08,.25));
    const height=lerp(support(feet,sway,.897),easeMin(.916,easeMin(...reach)),effort);
    return {feet,height,sway,turn};
  };
}

// Collapse tips first, spilling the centre cells last. A single mapping
// drives both cloth surfaces, shadow capsules and suspension anchors.
function folds(u,t){
  const tip=abs(u),wave=sin(29*u+3*t)+.53*sin(54*u-6*t);
  return {
    start:.14+.18*(1-tip),end:3.02-.61*tip+.16*sin(7*u)+.24*(1-t),
    wave,drift:.87-.08*tip,hem:.23*sin(12*u+2*t)+.051*sin(49*u),
    slack:.028+.041*wave**2+.052*sin(17*t+3*u)**2
  };
}

export function settle(w,ground){
  return (p,u,t,pattern=folds(u,t))=>{
    const drop=smoothstep(w.age,pattern.start,pattern.end);
    const fold=smoothstep(drop,.48,1);
    p.x*=1-.16*fold;
    p.x+=fold*.095*pattern.wave;
    p.z+=w.distance*pattern.drift+drop*(.58+.31*u)+fold*(pattern.hem-.26*p.z);
    const floor=ground(p.x,p.z);
    const slack=pattern.slack+.026*(p.y-5);
    p.y=max(floor+.018,lerp(p.y,floor+slack,drop)+.11*sin(7*w.age+6*u)*drop*(1-drop));
    return p;
  };
}

// Shared UVs have identical, read-only fold patterns in both sports.
const foldPatterns=new WeakMap();

// Always deform from the inflated mesh. Restore it when a cached actor
// launches again, even if the player restarted halfway through a landing.
export function fabricPose(geometry){
  const {position,uv}=geometry.attributes,original=position.array.slice(),point=new Vector3();
  let patterns=foldPatterns.get(uv);
  if(!patterns){
    patterns=Array.from({length:position.count},(_,i)=>folds(uv.getX(i),uv.getY(i)));
    foldPatterns.set(uv,patterns);
  }
  let active=false,settled;
  return (shape,w)=>{
    if(w&&w===settled)return;
    settled=w?.age>=3.5?w:undefined;
    if(!shape&&!active)return;
    if(shape)for(let i=0;i<position.count;i++){
      point.fromArray(original,i*3);
      shape(point,uv.getX(i),uv.getY(i),patterns[i]);
      position.setXYZ(i,point.x,point.y,point.z);
    }
    else position.array.set(original);
    active=!!shape;
    position.needsUpdate=true;
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
  };
}
