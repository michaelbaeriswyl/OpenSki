import {snowUnder,walkingPose,settle,fabricPose} from './touchdown.js';
import {makeAthlete} from './rider.js';
import * as T from 'three';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';
import {arc,cells,section,flightPivot,flightBoot,pilotFrame,divePull,grip,ringPoint,drawLines} from './canopy.js';

const {sin,cos,abs,sqrt,PI}=Math;
const V=(...p)=>new T.Vector3(...p);
// A ray through the inflated wing exits the ellipse of arc(u) at
// the farther root. Check the swept, tapering chord there. Ignore the
// receiving cell itself so silk can still transmit light from above.
export const wingShadowGLSL=`
uniform mat4 wingFrame;
uniform float inflation;
float wingShadow(vec3 point,vec3 lightDir){
  if(inflation<=0.)return 0.;
  // The speed wing is a scaled version of the same local arch.
  mat3 frame=transpose(mat3(wingFrame))/dot(wingFrame[0].xyz,wingFrame[0].xyz);
  vec3 p=frame*(point-wingFrame[3].xyz),d=frame*lightDir;
  vec2 radii=vec2(6.19,5.47);
  vec2 q=(p.xy-vec2(0.,7.84-5.47))/radii,ray=d.xy/radii;
  float a=dot(ray,ray),b=dot(q,ray),h=b*b-a*(dot(q,q)-1.);
  if(h<=0.||a<1.e-6)return 0.;
  float t=(sqrt(h)-b)/a;
  vec3 hit=p+d*t;
  if(t<.85||hit.y<4.8)return 0.;
  float u=asin(clamp(abs(hit.x)/6.19,0.,1.))/1.025;
  float u2=u*u,u4=u2*u2;
  float chord=2.81*(1.-.48*u2-.33*u4*u4);
  float gap=abs(hit.z-(.99*u2-.69+.25*chord))-.5*chord;
  float edge=1.-smoothstep(-.10,.10,gap);
  return inflation*edge*(1.-smoothstep(.97,1.02,u))*smoothstep(.85,1.6,t)*smoothstep(0.,.00014,h);
}
`;
export function fabric(){
  const vertices=[],uv=[],tri=[];
  const steps=cells*7,rows=25;
  for(let i=0;i<=steps;i++){
    const u=2*i/steps-1;
    for(let j=0;j<rows*2;j++){
      const top=j<rows;
      const t=.5-.5*cos(PI*(top?j:rows*2-j-1)/(rows-1));
      vertices.push(...section(u,t,top?1:-1).toArray());
      uv.push(u,t);
      if(i&&j){
        const k=i*rows*2+j;
        tri.push(k-rows*2-1,k-rows*2,k,k,k-1,k-rows*2-1);
      }
    }
    if(i){
      const a=(i-1)*rows*2,b=a+rows*2;
      // Recessed leading-edge cell mouths.
      tri.push(a,b-1,b+rows*2-1,b+rows*2-1,b,a);
    }
  }
  for(const edge of [0,steps*rows*2]){
    for(let j=1;j<rows;j++){
      const a=edge+j,b=edge+rows*2-j;
      tri.push(a-1,b,a,a,b,b-1);
    }
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geo.setIndex(tri);geo.computeVertexNormals();
  return geo;
}

// Offset the trailing hem on the braked side. The suspension lines use
// the same expression on the CPU, keeping their endpoints on the fabric.
export function canopyMaterial(sunGLSL,controls){
  const mat=new T.MeshStandardMaterial({side:T.DoubleSide,roughness:.79});
  mat.onBeforeCompile=shader=>{
    shader.uniforms.brakes={value:controls};
    shader.vertexShader='varying vec2 clothUV; uniform vec2 brakes;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      clothUV=uv;
      transformed.y-=pow(uv.y,4.)*(.22*brakes.x+.34*max(0.,uv.x*brakes.y));`);
    shader.fragmentShader='varying vec2 clothUV; uniform vec2 brakes; uniform float edCanopyShade;\n'+shader.fragmentShader
      .replace('#include <color_fragment>',`
        float u=abs(clothUV.x),t=clothUV.y;
        float cell=fract(20.*clothUV.x);
        float rib=1.-smoothstep(0.,.08,min(cell,1.-cell));
        vec3 ink=vec3(.011,.024,.070);
        vec3 silk=mix(vec3(1.,.052,.009),vec3(1.,.47,.007),smoothstep(.05,.81,u-.16*t));
        // Long swept bands continue onto the underside.
        float band=u-.134*t+.069*sin(3.14*t);
        silk=mix(silk,vec3(.89,.008,.025),1.-smoothstep(.27,.28,band));
        if(band>.595&&band<.681)silk=vec3(.99,.924,.757);
        if(band>.681&&band<.706)silk=ink;
        if(band>.763||u>.946)silk=mix(ink,vec3(.017,.094,.175),.5+.5*cos(14.*band));
        if(u>.91&&u<.93)silk=vec3(1.,.33,.01);
        if(t>.936||t<.002)silk=ink;
        if(t>.906&&t<.936)silk=vec3(1.,.82,.4);
        diffuseColor.rgb=silk*(1.-.24*rib)*(.95+.05*sin(cell*3.14));
      `)
      .replace('#include <opaque_fragment>',`
        vec3 worldKey=normalize(${sunGLSL});
        vec3 lightDir=mat3(viewMatrix)*worldKey;
        float through=max(0.,-dot(normal,lightDir))*smoothstep(0.,.035,worldKey.y);
        #ifdef ACTOR_SHADOWS
          through*=directSun;
        #endif
        // Keep the original twilight fill but favour transmitted sunlight by day.
        float fill=.22-.14*smoothstep(0.,.14,worldKey.y);
        outgoingLight+=diffuseColor.rgb*(fill+.67*through);
        float arcLight=sin(3.14159*cell);
        float seam=1.-smoothstep(.0,.014,abs(t-.77));
        float puckering=.038*sin(109.*t+7.*sin(6.28*cell))*(1.-arcLight);
        outgoingLight*=.40+.36*arcLight-.14*seam+puckering;
        outgoingLight+=silk*vec3(.24,.143,.069)*through*arcLight;

#ifdef WING_SHADOWS
  float clothMix=edCanopyShade*inflation*smoothstep(0.,.052,worldKey.y);
  if(clothMix>0.){
    // Transform the sun into the current banking and pitching wing.
    vec3 localKey=normalize(worldKey*mat3(wingFrame));
    float angle=clothUV.x*1.025;
    vec2 tangent=vec2(6.19*cos(angle),-5.47*sin(angle));
    float spacing=length(tangent)*.05125;
    tangent=normalize(tangent);
    float across=dot(localKey.xy,tangent);
    float u2=u*u,u4=u2*u2;
    float chord=2.81*(1.-.48*u2-.33*u4*u4);
    float drag=.22*brakes.x+.34*max(0.,clothUV.x*brakes.y);
    float slope=.092-.176*cos(3.14159*t)+4.*drag*t*t*t/chord;
    vec3 arch=normalize(vec3(-tangent.y,tangent.x,slope));
    float exposureArc=dot(localKey,arch);
    // Project the bulging chamber up-sun onto the fabric at each rib.
    // Fade the penumbra below a few pixels per cell.
    float resolved=1.-smoothstep(.10,.42,fwidth(20.*clothUV.x));
    float toCrest=fract(1.-sign(across)*(cell-.5));
    float heightLoss=.025*chord*pow(max(0.,sin(3.14159*t)),.55)*(1.-arcLight);
    float clearance=abs(exposureArc)*toCrest*spacing-heightLoss*abs(across);
    float foldShadow=resolved*smoothstep(.08,.46,abs(across))*
      (1.-smoothstep(-.020,.020,clearance))*smoothstep(.0,.18,1.-arcLight);
    // Thin fabric transmits some sun. The partitions inside the inflated
    // cells absorb more of it as the path across the span gets longer.
    float openness=smoothstep(-.28,.65,exposureArc);
    float side=dot(normal,lightDir);
    float path=abs(across)*chord*(.055+.13*(1.-t))/(spacing*(.21+abs(exposureArc)));
    float transmission=max(0.,-side)*(.29+.52*openness)/(1.+.32*path);
    float lightAccess=directSun*(1.-.56*foldShadow);
    vec3 skyFill=mix(vec3(.29,.33,.405),vec3(.45,.48,.53),openness*directSun);
    vec3 keyTint=mix(vec3(1.,.62,.37),vec3(1.,.97,.91),smoothstep(.035,.38,worldKey.y));
    vec3 direct=keyTint*lightAccess*(.10*openness+1.08*max(0.,side)+transmission);
    float quilt=.71+.29*arcLight-.13*seam+puckering;
    vec3 cloth=diffuseColor.rgb*(skyFill+direct)*quilt+reflectedLight.directSpecular*(1.-foldShadow);
    outgoingLight=mix(outgoingLight,cloth,clothMix);
  }
#endif
        #include <opaque_fragment>`);
  };
  return mat;
}

export function makeWing(mount,bind=()=>{},sunGLSL='normalize(vec3(-1.,.16,-.5))',land){
  const dark=0x122032,carbon=0x10161b,cream=0xffedd2,
        tab=0xfcb91e,grey=0x31465a,blue=0x14719a,steel=0xbbc8cd;
  const add=(p,m,x=0,y=0,z=0)=>{p.add(m);m.position.set(x,y,z);return m};
  const group=(p,...args)=>add(p,new T.Group(),...args);
  const materials=new Map();
  function mesh(p,color,g,...args){
    if(!materials.has(color))materials.set(color,new T.MeshStandardMaterial({color,roughness:color===steel?.25:.75}));
    return add(p,new T.Mesh(g,materials.get(color)),...args);
  }
  const sphere=new T.SphereGeometry(1,24,14);
  function oval(p,c,x,y,z,a,b,d){
    const m=mesh(p,c,sphere,x,y,z);m.scale.set(a,b,d);return m;
  }
  const box=(p,c,x,y,z,a,b,d,r=.012)=>mesh(p,c,new RoundedBoxGeometry(a,b,d,2,r),x,y,z);
  const up=V(0,1,0);
  function rod(p,c,a,b=a){
    const limb=mesh(p,c,new T.CylinderGeometry(b,a,1,12));
    limb.name='riser';
    return (start,end,visible)=>{
      limb.visible=visible;
      if(!visible)return;
      limb.position.lerpVectors(start,end,.5);limb.scale.y=start.distanceTo(end);
      limb.quaternion.setFromUnitVectors(up,end.clone().sub(start).normalize());
      return limb;
    };
  }
  const pivot=group(mount,0,1,0),cloth=group(pivot,0,-1,0);
  const controls=new T.Vector2();
  const sail=add(cloth,new T.Mesh(fabric(),canopyMaterial(sunGLSL,controls)));
  sail.name='canopy';
  sail.userData.inflation={value:1};
  const shapeFabric=fabricPose(sail.geometry),shadows=[];
  for(let i=0;i<8;i++)shadows.push(bind(cloth,arc(i/4-1),arc((i+1)/4-1),.69));

  // The pilot hangs independently of the rolling canopy.
  const walkPose=walkingPose();
  const {root:pilot,body,head,limbs,align}=makeAthlete(mount,bind,sunGLSL,true);
  pilot.position.y=.61;pilot.name='pilot';
  const back=group(body,0,.19,.115);back.rotation.x=.21;
  const belt=oval(pilot,carbon,0,.038,-.01,.245,.176,.208);
  const seat=box(pilot,carbon,0,-.064,-.065,.487,.129,.52,.06);
  box(back,dark,0,.019,.073,.435,.671,.217,.097);
  box(back,grey,0,-.012,.138,.399,.553,.163,.079);
  box(back,blue,0,.067,.173,.367,.386,.108,.049);
  for(const side of [-1,1]){
    box(back,carbon,side*.147,.01,.224,.028,.4,.022).rotation.z=-side*.179;
    box(back,steel,side*.125,-.082,.241,.04,.037,.014);
    box(back,carbon,side*.145,.312,.014,.058,.162,.235,.028);
  }
  box(back,cream,0,.168,.226,.133,.018,.011);
  box(back,tab,0,.034,.228,.078,.078,.009).rotation.z=PI/4;
  const moves=[];
  const cableGeometry=new T.BufferGeometry();
  // Two riser sets, twelve forks on each side, four segments per fork.
  const cable=new T.Float32BufferAttribute(new Float32Array(2*12*4*6),3);
  cableGeometry.setAttribute('position',cable);
  const wires=add(mount,new T.LineSegments(cableGeometry,new T.LineBasicMaterial({
    color:0x625b55,transparent:true,opacity:.34,depthWrite:false
  })));
  wires.frustumCulled=false;
  let n;
  function line(a,b){cable.setXYZ(n++,a.x,a.y,a.z);cable.setXYZ(n++,b.x,b.y,b.z)}
  for(const side of [-1,1]){
    const {thigh,shin,knee,shoulder,upper,sleeve,elbow,cuff,glove:hand}=limbs(side);
    const shoe=group(pilot);shoe.name='shoe';
    bind(shoe,[0,-.043,-.145],[0,-.043,.052],.059);
    box(shoe,carbon,0,0,-.039,.145,.117,.291,.054);
    box(shoe,tab,0,-.057,-.048,.15,.033,.307);
    box(shoe,dark,0,.071,.018,.152,.128,.144,.024);
    const riser=rod(mount,carbon,.015);
    const ring=oval(mount,steel,0,0,0,.026,.032,.023);
    ring.name='connector';
    let pendulum=0;
    moves.push((s,stand,step,shape,slack,ground,dt)=>{
      const press=Math.max(0,side*s.edge);
      const bend=knee.position.set(side*.134,-.065-.198*stand,-.388+.154*stand);
      const hang=T.MathUtils.smoothstep(s.air,3.25,6.75);
      const boot=flightBoot(shoe.position,s,side,stand,hang);
      shoe.rotation.x=.26-.33*stand+.17*s.tuck+hang*(-.34+.081*sin(1.76*s.t+side*.87));
      if(step){
        const {x,y,z,pitch}=step;
        boot.lerp(V(x-(s.walk?.onFoot?pilot.position.x:0),y-pilot.position.y,z),stand);
        shoe.rotation.x=T.MathUtils.lerp(shoe.rotation.x,pitch,stand);
      }
      if(step||hang){
        const hip=V(side*.121,0,0),axis=hip.clone().sub(boot);
        const reach=sqrt(Math.max(0,.414**2-.25*axis.lengthSq()));
        const forward=V(0,axis.z,-axis.y).normalize();
        bend.lerp(hip.lerp(boot,.5).addScaledVector(forward,reach),stand+hang);
      }
      align(thigh,bend,V(side*.121,0,0));align(shin,boot,bend);
      const pull=divePull(s);
      const el=elbow.position.set(side*(.382+.08*pull),.357-.1*press-.082*s.brake-.09*pull,.041);
      shoulder.position.set(side*.21,.422-.016*slack,0);
      const palm=grip(hand.position,s,side);
      el.lerp(V(side*.29,.14,.096),slack);
      palm.lerp(V(side*.31,-.087,-.11+.16*side*(1-slack)),slack);
      // Unshrug both shoulders as the lines slacken. Move the whole arm
      // together so the same swing still reaches the relaxed glove.
      el.y-=.016*slack;
      palm.y-=.016*slack;
      if(s.walk?.onFoot){
        // Swing opposite the boot on this side. Rotate from the shoulder
        // so the upper arm and forearm retain their lengths.
        el.lerp(V(side*.29,.124,.068),s.walk.moving);
        palm.lerp(V(side*.31,-.113,-.083),s.walk.moving);
        // Hands follow the opposite leg with a small delay instead of
        // copying the sudden direction changes at heel contact.
        const stride=step.z-s.walk.speed*.018;
        pendulum+=(stride-pendulum)*(1-Math.exp(-dt*15));
        const angle=.98*pendulum;
        const c=cos(angle),d=sin(angle);
        for(const p of [el,palm]){
          const y=p.y-shoulder.position.y,z=p.z;
          p.y=shoulder.position.y+c*y-d*z;
          p.z=d*y+c*z;
        }
        for(const p of [el,palm,shoulder.position])p.applyQuaternion(body.quaternion);
      }
      else pendulum=0;
      align(upper,shoulder.position,el);align(sleeve,el,palm);
      cuff.position.lerpVectors(el,palm,.83);
      const mountPoint=p=>p.clone().applyMatrix4(pilot.matrix);
      const strap=mountPoint(V(side*.221,.09,-.102));
      const end=ring.position.copy(ringPoint(side,pilot,slack));
      // Gather the loose hardware into the harness with the last lines.
      const gather=T.MathUtils.smoothstep(wires.material.opacity,0,.34);
      end.lerp(strap,1-gather);
      ring.visible=wires.visible;
      ring.scale.set(.026,.032,.023).multiplyScalar(gather);
      riser(strap,end,wires.visible);
      if(!wires.visible)return;
      drawLines(side,end,mountPoint(palm),pivot,controls,line,shape,slack,ground);
    });
  }
  return (s,dt=0)=>{
    const stand=1-T.MathUtils.smoothstep(s.air,.15,3.25);
    const w=s.walk,age=w?.age??0,slack=T.MathUtils.smoothstep(age,.24,2.28);
    // The suspended seat folds behind the thighs as the pilot stands.
    seat.rotation.x=-1.32*stand;
    seat.position.set(0,-.064+.10*stand,-.065+.215*stand);
    seat.scale.x=1-.18*stand;
    belt.position.y=.038-.085*stand;
    belt.scale.set(.245,.176-.045*stand,.208);
    const released=1-T.MathUtils.smoothstep(age,0,1.05);
    const ground=land&&stand?snowUnder(land,s):()=>0;
    const gait=stand?walkPose(s,ground,dt):null;
    const anchor=w?.anchor;
    // The collapsed cloth and its shadow capsules share the same
    // landing frame, even as the pilot crosses a slope or turns around.
    const clothGround=anchor&&land?snowUnder(land,anchor):ground;
    const shape=w?settle(w,clothGround):null;
    shapeFabric(shape,w);
    sail.userData.inflation.value=1-T.MathUtils.smoothstep(age,.1,.65);
    for(const [i,part] of shadows.entries())if(part){
      for(const [point,u] of [[part.a,i/4-1],[part.b,(i+1)/4-1]]){
        point.fromArray(arc(u));
        if(shape)shape(point,u,.25);
      }
      part.radius=.69-.51*slack;
    }
    controls.set(s.brake*released,s.edge*released);
    if(anchor){
      pivot.position.set(anchor.x-s.x,anchor.y-s.y+1,anchor.z-s.z).applyAxisAngle(up,s.heading);
      pivot.rotation.set(0,s.heading-anchor.heading,0,'ZXY');
    }else flightPivot(pivot,s,released);
    wires.material.opacity=.34*(1-T.MathUtils.smoothstep(age,3.35,4));
    wires.visible=wires.material.opacity>0;
    // The hips shift toward the brake while the torso follows the lines.
    // Preserve the physical drop point and keep the feet centred on landing.
    pilotFrame(pilot,s,stand,gait);
    // Bring the head above the shoulders only after the landing dip.
    // Reset the cached helmet position each time the wing deploys.
    if(body.userData.down)head.position.set(0,.646+.022*slack,-.042+.017*slack);
    else head.position.set(0,.649+.039*slack,-.086+.051*slack);
    head.rotation.set(-.061+.047*sin(s.t*2.43),-.38*s.edge,.077*s.edge);
    body.rotation.set(0,0,0);
    if(w)head.rotation.set(-.045,head.rotation.y*released,head.rotation.z*released);
    if(w?.onFoot){
      pilot.position.x=gait.sway;
      const twist=.16*(gait.feet[1].z-gait.feet[0].z);
      body.rotation.set(-.014*w.moving,twist-.041*gait.turn,-.71*gait.sway);
      head.rotation.set(-.045+.04*w.moving,-.75*twist-.09*gait.turn,.45*gait.sway);
    }
    pivot.updateMatrix();cloth.updateMatrix();pilot.updateMatrix();
    n=0;
    moves.forEach((move,i)=>move(s,stand,gait?.feet[i],shape,slack,ground,dt));
    cableGeometry.setDrawRange(0,n);cable.needsUpdate=true;
  };
}
