import {pattern,bootFinish,coatedFinish} from '../rendering/ski-kit.mjs';
import {snowUnder,walkingPose,settle,fabricPose} from './touchdown.js';
import {makeAthlete} from './rider.js';
import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {arc,cells,section,flightPivot,flightBoot,pilotFrame,grip,ringPoint,drawLines} from './canopy.js';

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
// Both wings use the same inflated shape. Keep the topology and UVs
// shared, but let each wing fold its own positions and normals.
let inflated;
export function prepareCanopy(){
  if(inflated)return;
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
  inflated=geo;
}

export function fabric(){
  prepareCanopy();
  const geo=new T.BufferGeometry();
  geo.setIndex(inflated.index);
  geo.setAttribute('uv',inflated.attributes.uv);
  geo.setAttribute('position',inflated.attributes.position.clone());
  geo.setAttribute('normal',inflated.attributes.normal.clone());
  return geo;
}

// Offset the trailing hem on the braked side. The suspension lines use
// the same expression on the CPU, keeping their endpoints on the fabric.
export function canopyMaterial(sunGLSL,controls){
  const mat=new T.MeshStandardMaterial({side:T.DoubleSide,roughness:.45});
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
  float sunUp=smoothstep(0.,.052,worldKey.y);
  float clothMix=edCanopyShade*inflation*sunUp;
  float cellAccess=directSun;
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
    cellAccess=mix(directSun,lightAccess,clothMix);
    vec3 skyFill=mix(vec3(.29,.33,.405),vec3(.45,.48,.53),openness*directSun);
    vec3 keyTint=mix(vec3(1.,.62,.37),vec3(1.,.97,.91),smoothstep(.035,.38,worldKey.y));
    vec3 direct=keyTint*lightAccess*(.10*openness+1.08*max(0.,side)+transmission);
    float quilt=.71+.29*arcLight-.13*seam+puckering;
    vec3 cloth=diffuseColor.rgb*(skyFill+direct)*quilt+reflectedLight.directSpecular*(1.-foldShadow);
    outgoingLight=mix(outgoingLight,cloth,clothMix);
  }
  // The coated fabric catches a broad reflection across each inflated
  // cell. The underside picks up snow even when the sun is behind it.
  vec3 eye=normalize(vViewPosition);
  vec3 ray=reflect(-eye,normal)*mat3(viewMatrix);
  float grazing=1.-clamp(dot(eye,normal),0.,1.);
  vec3 field=mix(vec3(.066,.077,.091),vec3(.019,.040,.073),smoothstep(-.25,.35,ray.y));
  float key=max(0.,dot(ray,worldKey));
  key*=key;key*=key;key*=key;
  float glint=key*key*cellAccess*smoothstep(0.,.32,dot(normal,lightDir));
  float film=(.85+.15*arcLight)*(1.-.38*rib-.20*seam);
  outgoingLight+=sunUp*film*(field*(.23+1.35*grazing*grazing)+vec3(.27,.22,.18)*glint);
#endif
        #include <opaque_fragment>`);
  };
  return mat;
}

// Cross sections from toe to heel, in mm. The outsole and upper share a
// last, but keep the walking sole separate for terrain contact checks.
function flyingBoot(){
  const upper=pattern(),sole=pattern();
  const rubber=0x171c24,leather=0x313843,nylon=0x202932,stitch=0xcf801e;
  // Length, half-width, instep height, outsole depth and toe rocker.
  const last=[
    [-201,8,-20,46,26],[-196,29,-3,54,18],[-184,46,11,63,10],
    [-165,58,20,70,4],[-143,65,25,73.5,0],[-116,67,31,73.5,0],
    [-87,65,47,73.5,0],[-58,61,71,69,0],[-26,56,96,64,0],
    [1,55,105,69,0],[21,57,106,73.5,0],[51,58,99,73.5,0],
    [76,53,84,73.5,0],[93,42,54,71,0],[101,27,17,67,2],[105,9,-23,60,7]
  ];
  sole.surface(.86,0);
  sole.piece(last.map(([z,w,h,d,lift])=>[z,w,46-lift,d,rubber]),12,.39);
  sole.surface(.66,0);
  sole.piece(last.map(([z,w,h,d,lift])=>[z,w+.8,33-lift,54-lift,0x333b43]),12,.54);
  upper.surface(.57,.015);
  upper.piece(last.map(([z,w,h,d,lift])=>[z,Math.max(4,w-3),-h,48-lift,
    z<=-165||z>=76?rubber:z<=-143||z>=51?leather:nylon]),16,.78);
  const collar=pattern();
  collar.surface(.68,0);
  collar.piece([[20,57,-62,81,leather],[69,63,-60,89,nylon],
    [101,64,-58,85,leather],[125,62,-55,83,nylon],[135,56,-51,78,rubber]],16,.85);
  collar.piece([[65,10,79,92,nylon],[114,10,78,90,stitch],[137,10,73,85,nylon]],6);
  for(const [y,z] of [[28,-135],[37,-112],[50,-89],[65,-71],[80,-59]]){
    collar.piece([[y-4,32,z-6,z+10,rubber],[y,37,z-7,z+13,0x48515a],
      [y+4,32,z-3,z+14,leather]],8,.68);
  }
  return {upper:mergeGeometries([upper.finish().rotateX(PI/2),collar.finish()]),
    sole:sole.finish().rotateX(PI/2)};
}

// A padded harness with a sewn rear pocket. The cut, compression folds
// and webbing are baked once, in the same local frame as the pilot's back.
export function harnessPack(compact=false){
  const {piece,finish}=pattern();
  const base=0x253347,edge=0x121c28,face=0x315c77,tape=0x181f29;
  piece([
    [-319,96,-16,101,edge],[-300,159,-38,142,base],[-261,198,-45,175,base],
    [-231,210,-46,190,base],[-215,209,-48,189,edge],[-206,213,-47,197,base],
    [-167,217,-48,205,base],[-118,213,-46,203,base],[-70,210,-44,202,base],
    [-37,203,-44,196,edge],[3,208,-45,194,base],[53,206,-44,191,base],
    [99,207,-45,190,base],[145,204,-45,184,base],[204,201,-43,179,base],
    [239,202,-39,172,base],[253,196,-36,164,edge],[263,196,-35,164,base],
    [289,187,-31,151,base],[317,165,-22,128,base],[338,124,-10,101,base],
    [344,71,14,79,edge]
  ],28,.65);
  // A second curved panel tucks into the gusset, with a bound zipper lip.
  piece([
    [-190,88,132,184,edge],[-165,135,111,209,edge],[-147,158,105,223,face],
    [-108,176,103,236,face],[-74,178,106,232,face],[-45,173,111,225,face],
    [-21,179,104,236,face],[14,181,104,239,face],[51,182,101,230,face],
    [75,181,105,225,face],[104,183,104,225,face],[132,181,101,219,face],
    [151,179,104,208,edge],[159,180,103,209,edge],[168,179,104,215,face],
    [194,172,104,202,face],[220,148,110,181,face],[236,110,119,165,base]
  ],28,.64);
  for(const s of [-1,1]){
    // Flat compression straps taper toward the seat. Low-profile sliders.
    piece([[-224,11,133,187,tape,114*s],[-154,12,170,222,tape,120*s],
      [-102,12,197,237,tape,126*s],[-30,12,187,232,tape,137*s],
      [13,12,187,235,tape,142*s],[65,12,181,225,tape,147*s],
      [128,12,155,219,tape,159*s],[195,11,119,183,tape,165*s],
      [240,11,63,113,tape,164*s]],6,.35);
    piece([[-93,18,213,240,edge,128*s],[-88,18,215,242,0x677381,128*s],
      [-72,18,215,240,tape,129*s],[-66,18,213,239,0x556272,130*s]],8,.38);
  }
  piece([[87,50,219,231,0x93a2a8],[95,50,219,231,0xc1ced1]],6,.3);
  piece([[123,5,198,219,0xe28830,96],[157,6,186,208,0xe28830,104]],6,.45);
  const g=finish(),{position:p,color:c}=g.attributes;
  // Fold the panels along biased lines of tension. Keep the centre
  // taut, gathering more cloth toward the two compression straps.
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
    const tension=T.MathUtils.smoothstep(abs(x),.026,.155);
    const tuck=sin(69*y+24*x+1.7*sin(22*x+9*y))+.48*sin(113*y-29*x);
    const fold=(.0018+.0048*tension)*tuck;
    const pinch=T.MathUtils.smoothstep(z,.04,.17);
    p.setXYZ(i,x+fold*x*3,y-.019*pinch*(1-tension)+.003*sin(x*31+y*12),z+pinch*fold);
    const shade=.91+.09*tuck-.12*tension;
    c.setXYZ(i,c.getX(i)*shade,c.getY(i)*shade,c.getZ(i)*shade);
  }
  g.computeVertexNormals();
  // Fit each bag independently. Both jackets share the same shoulder
  // line, so the padding is cut in torso space, not scaled with the bag.
  if(compact)g.scale(.88,.84,.82).rotateX(.062).translate(0,.203,.126);
  else g.rotateX(.21).translate(0,.19,.115);
  const pack=new T.Mesh(mergeGeometries([g,shoulderPads(compact),waistBelt()]),
    coatedFinish({vertexColors:true},.45));
  pack.name='Pilot harness pack';
  return pack;
}

// Sew the waist webbing into both lower sides of the pack. Wider padded
// wings on the flanks narrow to a single strap through the front buckle.
function waistBelt(){
  const {piece,finish}=pattern();
  const rim=0x141c26,pad=0x304259,tape=0x1b2634,metal=0x74808c;
  piece([[49,206,-179,152,rim],[54,219,-194,172,rim],
         [64,224,-198,177,pad],[71,224,-198,177,pad],
         [74,228,-202,181,rim],[80,229,-203,182,tape],
         [111,229,-203,182,tape],[116,228,-202,181,rim],
         [119,224,-198,177,pad],[130,224,-198,177,pad],
         [137,219,-194,172,rim],[141,207,-179,152,rim]],32,.97);
  const band=finish(),p=band.attributes.position;
  for(let i=0;i<p.count;i++){
    const front=T.MathUtils.smoothstep(-p.getZ(i),.035,.178);
    p.setY(i,.095+(p.getY(i)-.095)*(1-.36*front));
  }
  band.computeVertexNormals();
  const fittings=pattern();
  fittings.piece([[73,42,-213,-187,rim],[78,46,-218,-187,metal],
    [112,46,-218,-187,metal],[117,42,-213,-187,rim]],8,.38);
  fittings.piece([[80,25,-222,-208,rim],[110,25,-222,-208,tape]],8,.3);
  for(const side of [-1,1]){
    fittings.piece([[70,10,-43,2,rim,side*226],[75,12,-45,4,metal,side*226],
      [114,12,-45,4,metal,side*226],[119,10,-43,2,rim,side*226]],8,.36);
    fittings.piece([[79,10,-34,-7,tape,side*232],[110,10,-34,-7,tape,side*232]],6,.4);
  }
  return mergeGeometries([band,fittings.finish()]);
}

function shoulderPads(compact){
  // Chest to pack, in mm. Half-width and thickness taper into the webbing.
  const path=[
    [150,302,-108,19,4],[154,338,-122,21,7],[159,373,-121,25,10],
    [164,410,-105,28,12],[166,439,-76,29,13],[166,456,-39,30,14],
    [165,464,0,30,14],[164,463,42,30,15],[163,456,86,30,17],
    [159,443,125,29,18],[144,419,compact?159:179,27,15],
    [125,381,compact?184:215,24,8]
  ];
  const {piece,finish}=pattern(),sides=10;
  for(const side of [-1,1]){
    piece(path.map(([x,y,z,w,r],i)=>[i,w,-r,r,0x212c39,side*x]),sides,.48);
  }
  const g=finish(),{position:p,color:c}=g.attributes;
  for(let i=0;i<p.count;i++){
    const j=Math.round(p.getY(i)*1000),[x,y,z]=path[j];
    const a=path[Math.max(0,j-1)],b=path[Math.min(path.length-1,j+1)];
    const dy=b[1]-a[1],dz=b[2]-a[2],d=p.getZ(i)/Math.hypot(dy,dz);
    // Roll the outer edge down against the sloping sleeve.
    const roll=(abs(p.getX(i))-.001*x)*(j<7?.43:.26);
    p.setXYZ(i,p.getX(i),y*.001+dz*d-roll,z*.001-dy*d);
    if(i%sides===0||i%sides===sides/2)c.setXYZ(i,.009,.014,.02);
  }
  g.computeVertexNormals();
  return g;
}

export function makeWing(mount,bind=()=>{},sunGLSL='normalize(vec3(-1.,.16,-.5))',land){
  const carbon=0x10161b,steel=0xbbc8cd;
  const add=(p,m,x=0,y=0,z=0)=>{p.add(m);m.position.set(x,y,z);return m};
  const group=(p,...args)=>add(p,new T.Group(),...args);
  const materials=new Map();
  function mesh(p,color,g,...args){
    if(!materials.has(color))materials.set(color,color===steel?
      new T.MeshStandardMaterial({color,roughness:.25}):coatedFinish({color},.61));
    return add(p,new T.Mesh(g,materials.get(color)),...args);
  }
  const sphere=new T.SphereGeometry(1,24,14);
  function oval(p,c,x,y,z,a,b,d){
    const m=mesh(p,c,sphere,x,y,z);m.scale.set(a,b,d);return m;
  }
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
  add(body,harnessPack());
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
  const bootGeometry=flyingBoot(),shoeFinish=bootFinish();
  for(const side of [-1,1]){
    const {thigh,shin,knee,shoulder,upper,sleeve,elbow,cuff,glove:hand}=limbs(side);
    const shoe=group(pilot);shoe.name='shoe';
    bind(shoe,[0,-.043,-.145],[0,-.043,.052],.059);
    add(shoe,new T.Mesh(bootGeometry.upper,shoeFinish));
    add(shoe,new T.Mesh(bootGeometry.sole,shoeFinish));
    const reachAxis=V(),bendAxis=V();
    const riser=rod(mount,carbon,.015);
    const ring=oval(mount,steel,0,0,0,.026,.032,.023);
    ring.name='connector';
    let pendulum=0;
    moves.push((s,stand,step,shape,slack,ground,dt)=>{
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
      // The sleeve, elbow and hand live in the pilot frame. Seat the cap
      // on the fitted yoke and raise it slightly while the lines are taut.
      const halfSpan=body.userData.down?.194+(body.userData.shoulderEase??0):.21;
      const sh=shoulder.position.set(side*halfSpan,(body.userData.down?.374:.406)+.016*(1-slack),0);
      const palm=grip(hand.position,s,side);
      // Solve back from the brake handle so a pull bends the arm rather
      // than shrinking the upper sleeve. Keep the elbow clear of the riser.
      reachAxis.subVectors(palm,sh);
      const lift=sqrt(Math.max(0,.284**2-.25*reachAxis.lengthSq()));
      reachAxis.normalize();
      bendAxis.set(.71*side,-.58,.77);
      bendAxis.addScaledVector(reachAxis,-bendAxis.dot(reachAxis)).normalize();
      const el=elbow.position.lerpVectors(sh,palm,.5).addScaledVector(bendAxis,lift);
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
      // Seat the riser inside the belt and follow torso twist on landing.
      const strap=mountPoint(V(side*.198,.095,-.097).applyQuaternion(body.quaternion).add(body.position));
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
    if(body.userData.down)head.position.set(0,.624+.012*slack,-.055+.013*slack);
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
