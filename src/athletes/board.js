import {pattern,bootFinish} from '../rendering/ski-kit.mjs';
import {absorption,glideSpring} from './absorption.js';
import {makeAirbornePose} from './airborne.js';
import {crossSupport} from './base-contact.js';
import {restWeight} from './idle.js';
import {landingFlex,braceSpine,hinge,seatHips} from './knees.js';
import {poseFall} from '../physics/ragdoll.js';
import * as T from 'three';
import {bindDeckAccents} from './ski-runner.js';
import {jackets} from './outfit.js';
import {makeAthlete} from './rider.js';
import {clamp} from '../world/terrain.js';

const {sin,cos,abs,sqrt,max,min,atan}=Math;
const V=(...v)=>new T.Vector3(...v);
const ink=0x101727,midnight=0x222d42,slate=0x304258,
  ice=0xfff3db,accent=jackets.Ember[0],chrome=0x94b8c7;

// Rounded twin tips, progressive sidecut and upturned rocker. Share the
// actual base stations with the terrain solver so the tips stay clear.
const stations=Array.from({length:101},(_,i)=>{
  const z=(i-50)*.0168,d=abs(z)/1.05,u=max(0,(d-.63)/.17);
  return {z,w:(.144+.022*min(1,d/.61)**2)*sqrt(max(0,1-u*u)),y:.092*u*u};
});
function deck(accents){
  const pos=[],colors=[],tri=[];
  // Separate the edges from the graphic so the top sheet shades flat.
  function strip(a,b,color){
    const n=pos.length/3;
    stations.forEach((p,i)=>{
      const j=n+i*2;
      pos.push(...a(p),...b(p));
      const tint=color(p.z);
      if(tint===accent)accents.push(j,j+1);
      const c=new T.Color(tint);
      colors.push(...c.toArray(),...c.toArray());
      if(i)tri.push(j-2,j,j+1,j+1,j-1,j-2);
    });
  }
  const point=(s,h)=>({z,w,y})=>[s*w,y+h,z];
  strip(point(1,0),point(-1,0),z=>abs(z)<.45?slate:accent);
  for(const side of [-1,1]){
    strip(point(side,side<0?0:.018),point(side,side<0?.018:0),()=>ink);
    strip(point(side<0?-1:.96,.018),point(side<0?-.96:1,.018),()=>chrome);
  }
  for(let i=-12;i<12;i++){
    strip(point(i*.08,.018),point((i+1)*.08,.018),z=>{
      const d=abs(z)+.006*i;
      if(d>.72)return accent;
      if(d>.684)return midnight;
      if(d>.63)return ice;
      if(d>.57)return accent;
      if(d>.50-.04*sin(i*.7))return slate;
      if(d<.1&&abs(i)<3)return accent;
      return ink;
    });
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  g.setIndex(tri);g.computeVertexNormals();return g;
}

// A rigid board has one contact plane, even when riding on one edge.
// Sample in its yawed axes, balance the ends and seat the lowest edge.
function seat(root,land,s,yaw,bank,fly,limit=0,smoothGround){
  let c=cos(s.heading-yaw),d=sin(s.heading-yaw);
  const height=(x,z)=>land.height(s.x+x*c-z*d,s.z+x*d+z*c)-s.y;
  const grade=(height(0,-.58)-height(0,.58))/1.16;
  const across=(height(.34,0)-height(-.34,0))/.68;
  let pitch=atan(grade);
  const v=V(),tilt=new T.Quaternion(),angles=new T.Euler();
  for(let pass=0;pass<3;pass++){
    let roll=atan(across*cos(pitch))+bank;
    // Test clearance after applying the aerial pose. This stops the
    // lifted nose driving the tail through the snow just before landing.
    if(pass===2){
      // A descending board should follow its flight path. Blending
      // toward a world-horizontal deck can leave the tail scraping a
      // steep crest while the bindings are already clear of the snow.
      const tangent=s.flat>.5?Math.atan2(s.vy,s.flat):pitch;
      // A modest nose lead relative to the slope fades before contact.
      // Only longer flights should track the descending trajectory.
      pitch+=.082*T.MathUtils.smoothstep(s.air,.015,.26)+(s.jumpPitch||0);
      roll+=(.08-.6*roll)*fly;
      // Far above the hill, the terrain under the board can change
      // orientation completely in a single frame. Follow the arc.
      const free=T.MathUtils.smoothstep(s.air,.34,.8);
      pitch+=free*(tangent+.082-pitch);
      roll+=free*(.08-roll);
      // During fast drops, start matching a rising landing face before
      // the tip reaches it. Otherwise the contact solver has to raise
      // the whole rider while the board catches up with the slope.
      if(limit&&s.air>.34&&s.vy< -12&&s.flat>.5){
        const vx=s.flat*sin(s.course),vz=-s.flat*cos(s.course);
        const gap=t=>s.y+s.air+t*(s.vy-.5*9.81*t)-land.height(s.x+vx*t,s.z+vz*t);
        let t=.22;
        if(gap(t)<0){
          let low=0;
          for(let i=0;i<5;i++){
            const mid=(low+t)*.5;
            if(gap(mid)<0)t=mid;else low=mid;
          }
          const x=s.x+vx*t,z=s.z+vz*t;
          const g=(r,f)=>land.height(x+r*c+f*d,z+r*d-f*c);
          const slope=atan((g(0,.58)-g(0,-.58))/1.16);
          const edge=atan((g(.34,0)-g(-.34,0))*cos(slope)/.68)+bank;
          const mix=(1-T.MathUtils.smoothstep(t,0,.22))*T.MathUtils.smoothstep(s.air,.34,.72);
          pitch+=mix*(slope-pitch);
          roll+=mix*(edge-roll);
          yaw*=1-mix;
        }
      }
      if(smoothGround){
        // Smooth only the terrain angles. Apply turn pressure immediately,
        // then solve the actual edges against the snow below this frame.
        [pitch,roll]=smoothGround(pitch,roll-bank);
        roll+=bank;
      }
      if(limit){
        tilt.setFromEuler(angles.set(pitch,yaw,roll,'YXZ'));
        root.quaternion.rotateTowards(tilt,limit);
        // Seat the actual rendered edges after limiting the rotation.
        ({x:pitch,y:yaw,z:roll}=root.rotation);
        c=cos(s.heading-yaw);d=sin(s.heading-yaw);
      }else root.rotation.set(pitch,yaw,roll,'YXZ');
    }
    tilt.setFromEuler(angles.set(pitch,0,roll,'XYZ'));
    let nose=-Infinity,tail=-Infinity,edge=-Infinity;
    const width=V(1,0,0).applyQuaternion(tilt);
    for(let i=0;i<stations.length;i+=pass===2?1:4){
      const {w,y,z}=stations[i];
      v.set(0,y,z).applyQuaternion(tilt);
      const dx=w*width.x,dz=w*width.z,dy=w*width.y;
      const left=height(v.x-dx,v.z-dz)+dy,right=height(v.x+dx,v.z+dz)-dy;
      edge=max(edge,max(left,right)-v.y);
      const h=(pass===2?crossSupport(height,v.x,v.z,dx,dz,dy,left,right):max(left,right))-v.y;
      if(z<0)nose=max(h,nose);
      else tail=max(h,tail);
    }
    if(pass<2)pitch=clamp(pitch+atan((nose-tail)*cos(pitch)/1.15),-1.43,1.43);
    else{
      // Let a sharp ridge pack down under a loaded board. Keep an
      // edge engaged instead of balancing the rider on the centreline.
      const support=max(nose,tail);
      const free=s.air||s.fall?1:T.MathUtils.smoothstep(s.landing||0,0,.65);
      const rise=T.MathUtils.lerp(min(support,edge+.008),support,free)+.003-s.air;
      root.position.y=s.fall?.doll?.weight&&!s.air?rise:max(0,rise);
    }
  }
}

// Board hips face across the deck while the shell rotates toward the
// nose. Ease the top rings of each trouser leg into the pelvis under
// that angled hem, leaving the bone endpoints and pockets untouched.
function waist(thigh,side){
  const p=thigh.geometry.attributes.position;
  for(let i=0;i<p.count;i++){
    const tuck=T.MathUtils.smoothstep(p.getY(i),.68,.90);
    const scale=1-.45*tuck;
    p.setX(i,p.getX(i)*scale);
    p.setZ(i,p.getZ(i)*scale-.046*side*tuck);
  }
  thigh.geometry.computeVertexNormals();
}

// Soft boot and ratchet binding in the same millimetre-based pattern
// as the skier's hardware. Keep the footbed on the 18 mm deck and the
// back of the boot inside the highback. One rigid batch per foot.
function softBoot(side){
  const {surface,piece,finish}=pattern();
  const rubber=0x131921,leather=0x29303a,trim=0x080c12,steel=0x777b7d;
  surface(.42,.08);
  piece([[18,66,-146,146,trim],[25,72,-146,146,midnight],[38,70,-144,142,rubber]],12,.48);
  surface(.71,.02);
  piece([[36,66,-145,129,rubber],[48,69,-149,130,trim],[58,67,-149,128,rubber],
    [68,63,-144,124,leather],[86,62,-137,120,leather],[106,63,-106,116,rubber],
    [132,64,-84,115,leather],[165,64,-57,110,rubber],[198,68,-54,106,leather],
    [232,66,-54,106,trim]],16,.67);
  surface(.36,.07);
  piece([[26,67,93,143,midnight],[56,74,101,147,trim],[112,73,107,146,leather],
    [162,70,104,139,leather],[212,64,100,131,leather],[222,63,100,129,0xe58b25],
    [251,57,96,125,leather],[261,49,97,122,leather]],12,.55);
  for(const [y,z] of [[93,-131],[146,-70]]){
    surface(.47,.035);
    piece([[y-24,65,z-9,z+8,trim],[y-14,76,z-18,z+30,leather],
      [y+9,76,z-15,z+33,leather],[y+18,66,z-3,z+32,rubber]],10,.46);
    surface(.29,.43);
    piece([[y-14,8,z-15,z+20,trim,side*73],[y+6,11,z-15,z+20,steel,side*73],
      [y+12,9,z-10,z+16,chrome,side*73]],6);
  }
  return finish();
}

export function makeBoard(mount,bind,sunGLSL,land,compact=false){
  const {root,body,head,limbs,mesh,group,align}=makeAthlete(mount,bind,sunGLSL,false,!compact,compact);
  root.name='board';
  const accents=[];
  const base=mesh(root,deck(accents),0xffffff);base.name='deck';
  bindDeckAccents(base,accents);
  base.material=new T.MeshStandardMaterial({vertexColors:true,roughness:.32,metalness:.045});
  base.material.defines.SKI_HARDWARE=1;
  const boots=bootFinish();
  base.userData.runningEdge={first:0,last:50*2,step:2,other:1,count:stations.length*2};
  for(const x of [-.094,0,.094])bind?.(root,[x,.015,-.73],[x,.015,.73],.06);
  function solve(a,b,direction,length,joint,first,second,drawIn=0){
    const ab=b.clone().sub(a).normalize();
    direction.addScaledVector(ab,-direction.dot(ab)).normalize();
    const h=sqrt(max(0,length*length-.25*a.distanceToSquared(b)));
    joint.position.lerpVectors(a,b,.5).addScaledVector(direction,h);
    if(dynamic)joint.position.copy(dynamic.bend(a,b,joint.position,length,.091,joint));
    if(drawIn){
      // Measure from the torso, so the elbow stays tucked on either edge.
      // Reuse the solve vectors to swing the upper arm toward the side seam.
      ab.subVectors(joint.position,a);
      direction.copy(down).applyQuaternion(body.quaternion);
      const angle=ab.angleTo(direction);
      ab.applyAxisAngle(direction.crossVectors(ab,direction).normalize(),drawIn*angle);
      joint.position.copy(a).add(ab);
      // Keep the forearm aimed at the moving glove target at its full length.
      b.sub(joint.position).setLength(length).add(joint.position);
    }
    align(first,a,joint.position);align(second,joint.position,b);
  }
  const poses=[];
  let dynamic;
  for(const side of [-1,1]){
    const boot=group(root);boot.name='binding';
    boot.position.z=side*.282;boot.rotation.y=-Math.PI*.5-side*.265;
    bind?.(boot,[0,.085,-.096],[0,.085,.094],.088);
    mesh(boot,softBoot(side),0xffffff).material=boots;
    const {shin,thigh,knee,upper,sleeve:lower,shoulder,elbow,glove:hand,cuff}=limbs(side,'relaxed');
    waist(thigh,side);
    poses.push((lean,brake,fly,tuck,pump,fall,guard,rest,turn,counterReach,jump,ready)=>{
      const hip=V(0,0,side*.121).add(body.position),ankle=V(0,.157,side*.282);
      const bend=V(1,.1,side*.22-.09+.23*guard);
      if(fall){
        knee.position.copy(hinge(ankle,hip,boot.quaternion,.425,bend,fall));
        align(shin,ankle,knee.position);align(thigh,knee.position,hip);
      }else solve(ankle,hip,bend,.425,knee,shin,thigh);
      // The fitted pants face local -Z. Face their knee panels across
      // the board with the hips, keeping each joint on its original axis.
      if(body.userData.down){
        shin.rotateY(-Math.PI/2);
        thigh.rotateY(-Math.PI/2);
      }
      const shoulderWidth=body.userData.down?.194+body.userData.shoulderEase:.216;
      // Leave room for the sleeve to roll up as the rider reaches across the board.
      const sh=shoulder.position.copy(V(side*shoulderWidth,body.userData.down?.354:.397,0).applyQuaternion(body.quaternion).add(body.position));
      // The left hand leads the nose. Drop the trailing hand on toe
      // edge, reach through the front knee on heels, open up in the air.
      const span=.33+.15*fly+.065*brake-.08*tuck-.052*side;
      const aim=V(.067+.08*lean+.11*side*pump+.15*brake+.12*side,
        -.493+.15*fly+.075*brake-side*(.066*lean+.041),side*span);
      const relax=side<0&&!fall?(1-fly)*(1-guard)*(1-.55*tuck):0;
      if(side<0){
        // The glove settles alongside the thigh between turns. As the
        // knees load, reach over the nose rather than across the torso.
        const reach=gloveTurn*relax;
        const load=reach*reach*(2-reach*reach);
        aim.x+=.018*relax+.021*reach;
        aim.y-=.068*relax+.063*turn-.119*load;
        aim.z+=.095*relax-.151*load+.012*reach;
        // Counter the board roll immediately, even while the hand trails.
        aim.applyAxisAngle(lengthwise,.52*turn);
        aim.z+=.51*guard;aim.y+=.12*guard;
      }else{
        // Open the back arm behind the binding as the nose turns.
        // Counterbalance across the board without mirroring the lead hand.
        aim.x-=.145*counterReach;
        aim.y+=.122*abs(counterReach)+.066*counterReach;
        aim.z+=.105*abs(counterReach);
      }
      if(jump){
        // Draw in the arms over the apex and reopen for touchdown.
        const gather=jump.fold*jump.gather;
        aim.z-=side*.064*gather;
        aim.y-=.065*gather-.024*jump.weight*jump.reach;
        aim.x+=.04*gather;
      }
      if(fall){
        const brace=side===fall.side?V(.31*side,.09-sh.y,.25*side):V(-.25*side,.08,.52*side);
        aim.lerp(brace,fall.brace);
      }
      // Rest each glove just outside the thigh, with the leading
      // arm slightly forward. Preserve the two-link elbow solve.
      if(rest)aim.lerp(V(.008+.087*side,-.585-.003*side,.159*side),rest);
      // Keep both gloves low with room to flex the elbows.
      if(ready)aim.set(.14,side>0?-.52:-.47,side>0?.23:-.28);
      aim.clampLength(.33,.612);
      hand.position.copy(sh).add(aim);
      if(dynamic){
        hand.position.lerp(dynamic(side,'hand'),fall.doll.weight);
        dynamic.wrist(hand.position,sh,side);
      }
      // The board is pitched and edged. Convert the glove target to
      // world coordinates before testing the actual snow under it.
      if(fall&&fall.brace){
        const world=root.localToWorld(hand.position.clone());
        const floor=land.height(world.x,world.z)+.08;
        if(world.y<floor){
          world.y=floor;
          hand.position.copy(root.worldToLocal(world)).sub(sh).clampLength(.08,.623).add(sh);
        }
      }
      const out=V(-1,fall?-.45+.98*fall.brace:-.45,side*.18+.65*guard+.17*relax);
      if(relax)out.z+=relax*(.18*elbowTurn+.12*elbowTurn*elbowTurn);
      if(rest)out.lerp(V(-.62,-.18,.6*side),rest);
      if(dynamic)out.lerp(dynamic(side,'elbow').sub(sh).normalize(),fall.doll.weight);
      const drawIn=side<0&&!fall ? .30*(1-rest)*(1-fly)*(1-guard) : 0;
      solve(sh,hand.position,out,.315,elbow,upper,lower,drawIn);
      cuff.position.lerpVectors(elbow.position,hand.position,.845);cuff.quaternion.copy(lower.quaternion);
      // Align the glove's wrist axis with the forearm as the rider reaches.
      hand.quaternion.setFromUnitVectors(down,wrist.subVectors(hand.position,elbow.position).normalize());
      if(relax)hand.rotateX(-relax*(1-rest)*(.15+.32*(elbowTurn-gloveTurn)));
    });
  }
  const counter=new T.Quaternion(),angles=new T.Euler();
  const vertical=V(0,1,0),lengthwise=V(0,0,1);
  let previousTime,previousHeading,terrainTilt,landingLoad,rearTurn=0,rebound=0;
  let elbowTurn=0,gloveTurn=0,previousTurn=0;
  const down=V(0,-1,0),wrist=V(),spring=glideSpring(),airborne=makeAirbornePose(land);
  return (s,dt,trajectory=s,packed=1)=>{
    const jump=airborne(trajectory);
    const fly=T.MathUtils.smoothstep(s.air,0,.52);
    const pressure=s.boardLean??s.edge;
    const brake=s.brake*(1-fly),edge=pressure*(1-brake);
    const bounce=s.bounce||0;
    // During launch only the powered part drives the repeating pump.
    const cycle=(s.drive??s.pole)*sin(s.stroke*2*Math.PI)*(1-bounce);
    // Load both knees, then move over the lead binding as the legs extend.
    const age=s.pushOff?s.t-s.pushOff.t:0;
    const dip=bounce*(1-T.MathUtils.smoothstep(age,.17,.4));
    const reachForward=bounce*T.MathUtils.smoothstep(age,.10,.38);
    const lean=edge-.73*brake;
    const fall=s.fall,slide=fall?fall.side*fall.drop:0;
    const sameFrame=s.t===previousTime&&dt===0;
    const continuous=dt>0&&s.t>previousTime&&s.t-previousTime<=dt*1.8;
    previousTime=s.t;
    const limit=continuous&&!fall&&(s.air||s.landing)?11*dt:0;
    // Undo any heading change of the parent mount before limiting
    // rotation in world space, including a cross-slope touchdown.
    if(limit)root.quaternion.premultiply(counter.setFromAxisAngle(vertical,s.heading-previousHeading));
    previousHeading=s.heading;
    const bank=-.52*lean-.27*slide;
    if(!continuous||fall||s.air||s.landing)terrainTilt=null;
    const smoothGround=(pitch,roll)=>{
      const blend=1-Math.exp(-dt*12);
      const target=[pitch,roll];
      terrainTilt=target.map((v,i)=>v+clamp(((terrainTilt?.[i]??v)-v)*(1-blend),-.14,.14));
      return terrainTilt;
    };
    let yaw=1.22*brake+.26*fly+.66*slide;
    root.position.set(0,0,0);
    const weight=fall?.doll?.weight;
    if(weight){
      const [a,b]=fall.doll.legs.map(leg=>leg.ankle.p);
      const angle=Math.atan2(b.x-a.x,b.z-a.z)+s.heading-yaw;
      yaw+=weight*Math.atan2(sin(angle),cos(angle));
      const dx=((a.x+b.x)*.5-s.x)*weight,dz=((a.z+b.z)*.5-s.z)*weight;
      root.position.set(dx*cos(s.heading)+dz*sin(s.heading),0,dz*cos(s.heading)-dx*sin(s.heading));
      seat(root,land,{...s,x:s.x+dx,z:s.z+dz},yaw,bank*(1-weight),fly);
    }else seat(root,land,s,yaw,bank,fly,limit,fall||s.air||s.landing?null:smoothGround);
    // The same knees take the load of a tuck and a carve. Avoid
    // adding two full compressions when the player holds both inputs.
    const tuck=s.tuck*(1-.78*abs(edge))*(1-.66*fly)*(1-.66*brake);
    // Absorb the landing impulse over several frames. Keep the knees
    // slightly bent as the airborne tuck opens just before contact.
    const preload=s.air&&s.vy<0?.30*(1-fly)*T.MathUtils.smoothstep(-s.vy,1,5):0;
    const load=max(preload,s.landing);
    landingLoad=continuous&&!fall?T.MathUtils.lerp(landingLoad,load,1-Math.exp(-dt*14.5)):load;
    const crouch=min(1,max(.48*abs(edge),.62*brake,.78*fly,.84*tuck,.74*landingLoad,.55*s.tumble));
    // Stay tall on the flat base. A pump gets most of its vertical
    // travel from compression so the extension never locks a knee.
    const rise=(.033-.006*T.MathUtils.smoothstep(s.v,0,9))*(1-Math.abs(cycle))*(1-(fall?.drop??0));
    // Ease into the leading knee, even when starting on an edge.
    const pressureShift=abs(edge)*T.MathUtils.smoothstep(s.t??0,0,.48)*T.MathUtils.smoothstep(s.v,4,10)*
      (1-fly)*(1-tuck)*(1-brake)*(1-(s.guard||0));
    body.position.set(-.052-.035*brake+.041*edge,.936+rise-.105*crouch-.049*cycle-.091*dip,
      -.038-.02*tuck-.046*cycle+.053*brake+.019*dip-.073*reachForward-.022*pressureShift);
    body.position.y+=.04*(s.jumpStretch||0)-.105*(s.jumpLoad||0);
    body.position.z+=.035*(s.jumpLoad||0);
    const soak=landingFlex(s,s.air&&s.air<1.5?land?.slope?.(s.x,s.z,1):null);
    body.position.y-=.17*soak;
    // The board remains rigid. Soften both knees over a roller and
    // counter-rotate the chest and gaze as on skis. Blend out for carves.
    const c=cos(s.heading),d=sin(s.heading);
    const glide=(fall||s.air||s.avoid||s.pivot)?0:T.MathUtils.smoothstep(s.v,1,4)*
      (1-T.MathUtils.smoothstep(abs(edge),.06,.68))*
      (1-max(s.pole||0,s.jumpLoad||0,brake,s.landing||0,s.guard||0));
    const relief=glide?absorption(s,(r,b)=>land.height(s.x+c*r-d*b,s.z+d*r+c*b)-s.y):0;
    const target=glide*(spring(s,dt,relief,packed)-.003*(1-tuck));
    // Keep load transfer continuous at a sudden crest or obstacle.
    const travel=.22*dt;
    rebound=continuous?clamp(target,rebound-travel,rebound+travel):target;
    const ready=(s.summitPreview&&!fall)?1:0;
    const gather=jump?jump.fold*jump.gather:0;
    body.position.y+=rebound-.018*ready-.041*gather;
    body.position.z-=glide*.006+.023*ready+.012*gather;
    if(s.avoid){
      body.position.x+=.79*s.avoid.x;
      body.position.z+=.82*s.avoid.z;
    }
    // Keep a little bend even atop a pump. Brace both legs before
    // tree contact so the first recoil cannot start from a locked knee.
    const reach=(.842-.032*(s.guard||0))**2-body.position.x**2-(.161+abs(body.position.z))**2;
    body.position.y=min(body.position.y,.157+sqrt(max(0,reach)));
    // Keep the chest quieter than the deck on both cross slopes and
    // linked turns. Let the hips absorb the load underneath it.
    // The filtered weight transfer already eases taps and reversals.
    const guard=s.guard||0;
    const turn=edge*(1-fly)*(1-guard)*(1-(fall?.hit||0));
    body.rotation.set(-.115-.09*reachForward-.105*crouch-.115*tuck+.048*fly-.105*soak,
      -.92-.08*edge-.30*turn+.14*brake+.22*fly,-.038-.064*tuck-.061*cycle-.12*reachForward,'YXZ');
    head.rotation.set(.105+.10*crouch+.12*tuck,clamp(-body.rotation.y-yaw-.34*pressure,-.95,1.07),.07*lean);
    const hingeForward=glide*(.074-.045*tuck)+ready*.055+rebound*1.35+.088*gather;
    body.rotation.x-=hingeForward;
    head.rotation.x+=hingeForward*.75;
    // Keep the shoulders over the bindings and turn just the gaze.
    if(ready){
      body.rotation.x-=.095;
      body.rotation.y-=.41;
      head.rotation.x+=.13;
      head.rotation.y=.73;
    }
    angles.set(-.71*root.rotation.x*(1-fly),0,-.66*root.rotation.z*(1-fly),'ZXY');
    body.quaternion.premultiply(counter.setFromEuler(angles));
    if(fall){
      // Both bindings stay on the deck as the hips skid sideways.
      body.position.lerp(V(fall.side*.48,.348,.135),fall.drop);
      body.quaternion.slerp(new T.Quaternion().setFromEuler(angles.set(-.14-.35*fall.hit-.27*fall.push,-.9+.39*slide,-.09,'YXZ')),fall.drop);
      body.quaternion.premultiply(counter.setFromAxisAngle(V(0,0,1),-.95*fall.side*s.tumble));
      head.rotation.z+=.22*fall.side*s.tumble;
    }
    dynamic=poseFall(root,body,head,fall);
    if(fall){
      const frame=new T.Quaternion().setFromAxisAngle(V(0,1,0),-Math.PI*.5);
      seatHips(body.position,V(0,.157,0),frame,fall,true);
      braceSpine(body,frame,fall,true);
      const p=body.position;
      const span=Math.hypot(p.x,p.y-.157,abs(p.z)+.161);
      const limit=.849-.055*(weight||0);
      if(span>limit)p.sub(V(0,.157,0)).multiplyScalar((limit-.162)/(span-.161)).add(V(0,.157,0));
    }
    const rest=restWeight({...s,edge:pressure});
    // The shoulder turns with the chest. The elbow follows first and
    // the glove settles last. Reset on cuts, preserve paused re-renders.
    if(continuous&&!fall){
      // Sample halfway through each step for consistent lag at 30–120 Hz.
      const lastElbow=elbowTurn;
      elbowTurn=T.MathUtils.damp(elbowTurn,(previousTurn+turn)*.5,24,dt);
      gloveTurn=T.MathUtils.damp(gloveTurn,(lastElbow+elbowTurn)*.5,16,dt);
    }else if(fall||!sameFrame)elbowTurn=gloveTurn=turn;
    previousTurn=turn;
    // Let the trailing hand follow the weight transfer a beat later.
    rearTurn=continuous&&!fall?T.MathUtils.damp(rearTurn,edge,13,dt):edge;
    const counterReach=fall?0:rearTurn*(1-fly)*(1-guard)*(1-brake);
    for(const pose of poses)pose(lean,brake,fly,tuck,cycle,fall,guard,rest,turn,counterReach,jump,ready);
  };
}
