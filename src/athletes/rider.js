import {clearPole,clearSkis} from '../rendering/poles.mjs';
import {sleeveShape,tailorSleeve} from './sleeves.js';
import {restWeight} from './idle.js';
import {landingFlex,braceSpine,hinge,seatHips,fallLoad} from './knees.js';
import {poseFall} from '../physics/ragdoll.js';
import * as T from 'three';
import {fitSki} from './ski-runner.js';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';

const V=(...p)=>new T.Vector3(...p);
const {cos,sin,abs,min,max,sqrt}=Math;
const up=V(0,1,0),down=V(0,-1,0),flipX=new T.Quaternion(1,0,0,0);
const carbon=0x131820, rubber=0x0a0e12, slate=0x283641, hem=0x88260d, orange=0xf45812,
      saffron=0xff8723, cream=0xffebbc, silver=0x9ca4aa, bib=0x192831;

// A ring describes the width, depth and offset at a given height.
// Angular variations interrupt the folds around each sleeve and pant leg.
function clothGeometry(rows,fold,seed,segments){
  const pos=[],tri=[],colors=[];
  rows.forEach(([y,w,d,z=0,tint=1],i)=>{
    for(let j=0;j<segments;j++){
      const a=j*Math.PI*2/segments;
      const wave=sin(a*3+seed+i*.76)*.51+sin(7*a+i*.51)*.28+cos(a*11-i)*.21;
      // Bias compression folds across the sleeve and down the flanks.
      // Sew the shading into the mesh so it follows the moving fabric.
      const diagonal=sin(3*a+.62*seed+1.71*i+.65*cos(2*a-i*.4));
      const valley=max(0,-diagonal)*max(0,.62-.38*sin(a));
      const r=1+fold*(.83*wave+.39*diagonal-.24*valley);
      pos.push(r*w*cos(a),y+T.MathUtils.clamp(fold*(.105*sin(a*2+i*.86+seed)+.055*diagonal),-.009,.009),z+r*d*sin(a));
      const fabricLight=tint*(.986-.21*valley*valley+.038*wave);
      colors.push(fabricLight,fabricLight,fabricLight);
      const k=i*segments+j,b=i*segments+(j+1)%segments;
      if(i)tri.push(k-segments,k,b,b,b-segments,k-segments);
    }
  });
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  g.setIndex(tri);g.computeVertexNormals();return g;
}
// Each leg can reach a sphere around the ankle, translated by the hip
// socket offset. Keep a little knee bend even at full extension.
function fitPelvis(pelvis,supports,brace=0){
  const reach=.825-.055*brace;
  const [a,b]=supports.map(({ankle,hipOffset})=>ankle.clone().sub(hipOffset));
  const middle=a.clone().lerp(b,.5);
  const width=a.distanceTo(b);
  if(width>2*reach){
    // Two disjoint reach spheres only occur on impossible terrain. Unload
    // the skis and bring the feet in until the hips have room to flex.
    for(const [i,center] of [a,b].entries()){
      const offset=middle.clone().sub(center).multiplyScalar(1-1.45/width);
      supports[i].foot.position.add(offset);
      supports[i].ankle.add(offset);
      center.add(offset);
    }
  }
  // Normally shifting down a little is enough. Preserve the turn lean.
  const desired=pelvis.clone();
  for(const center of [a,b]){
    const span=Math.hypot(pelvis.x-center.x,pelvis.z-center.z);
    if(span<=reach)pelvis.y=min(pelvis.y,center.y+sqrt(reach**2-span**2));
  }
  const fits=p=>p.distanceToSquared(a)<=reach**2&&p.distanceToSquared(b)<=reach**2;
  if(fits(pelvis))return;
  // In a steep traverse the horizontal span alone can exceed reach.
  // The midpoint is feasible, so move toward it only as far as needed.
  let lo=0,hi=1;
  for(let i=0;i<12;i++){
    const t=(lo+hi)/2;
    if(fits(pelvis.lerpVectors(desired,middle,t)))hi=t;
    else lo=t;
  }
  pelvis.lerpVectors(desired,middle,hi);
}

// Every sport uses the same clothed rig. Only the pack and equipment
// change. The flight harness replaces the touring pack.
export function makeAthlete(scene,shadow,sunDirection,flight=false,touring=!flight,compact=false){
  const fabric=(rows,fold,seed,segments=28)=>clothGeometry(rows,fold,seed,compact?12:segments);
  const mats=new Map();
  function mesh(p,g,c,x=0,y=0,z=0){
    const cloth=!!g.attributes.color,key=c+(cloth?0x1000000:0);
    // Restore the shell's diffuse return after the folded panels and
    // seams darken it. Preserve the same palette in light and shadow.
    if(cloth&&c===orange){
      const color=g.attributes.color.array;
      for(let i=0;i<color.length;i++)color[i]*=1.22;
    }
    if(!mats.has(key)){
      const glossy=[silver,0xfcb12c,0xd84a04].includes(c);
      const m=new T.MeshStandardMaterial({color:c,vertexColors:cloth,roughness:glossy?.18:cloth?.86:.52,metalness:glossy?.3:.035});
      if(cloth)m.onBeforeCompile=shader=>{
        shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
          float grazing=pow(1.-max(0.,dot(normal,normalize(vViewPosition))),3.);
          vec3 worldKey=normalize(${sunDirection||'vec3(.25,.1,-1.)'});
          vec3 keyDir=mat3(viewMatrix)*worldKey;
          float rim=smoothstep(-.24,.37,dot(normal,keyDir))*grazing;
          outgoingLight*=.91;
          outgoingLight+=.07*grazing*reflectedLight.indirectDiffuse;
          #ifdef ACTOR_SHADOWS
            rim*=directSun;
          #endif
          outgoingLight+=vec3(1.,.55,.25)*rim*${m.userData.rimGain??.55}*smoothstep(0.,.035,worldKey.y);
          #include <opaque_fragment>`);
      };
      if(c===orange||c===hem)m.name=c===orange?'jacket':'trim';
      mats.set(key,m);
    }
    const obj=new T.Mesh(g,mats.get(key));obj.castShadow=obj.receiveShadow=true;
    obj.position.set(x,y,z);p.add(obj);return obj;
  }
  const group=p=>{const g=new T.Group();p.add(g);return g};
  const root=group(scene),body=group(root),head=group(body);
  body.name='shell';head.name='helmet';
  shadow?.(body,[0,.01,0],[0,.38,0],.224);
  shadow?.(head,[0,0,-.025],[0,.05,0],.151);
  const detail=new T.SphereGeometry(1,12,8),sphere=compact?detail:new T.SphereGeometry(1,24,16);
  function oval(p,c,x,y,z,w,h,d){
    const m=mesh(p,Math.max(w,h,d)<.09?detail:sphere,c,x,y,z);m.scale.set(w,h,d);return m;
  }
  const box=(p,c,x,y,z,w,h,d,r=.01)=>mesh(p,Math.max(w,h,d)<.10?new T.BoxGeometry(w,h,d):new RoundedBoxGeometry(w,h,d,compact?1:2,r),c,x,y,z);
  function align(m,a,b){
    m.position.copy(a);m.scale.y=a.distanceTo(b);
    const axis=b.clone().sub(a).normalize();
    // The arm usually points down. Align from below so a hanging arm
    // cannot swivel a sleeve patch half a turn across the vertical.
    if(m.name==='upper'||m.name==='forearm')
      m.quaternion.setFromUnitVectors(down,axis).multiply(flipX);
    else m.quaternion.setFromUnitVectors(up,axis);
    m.userData.tailor?.(a,b);
  }
  function shaft(p,c,w){
    const m=mesh(p,new T.CylinderGeometry(w,w,1,10).translate(0,.5,0),c);
    // The shaft spans .09–.90 m along the pole. Include the full
    // grip and tip in its shadow even while the wrist rotates.
    if(w===.009)shadow?.(m,[0,(-.106-.09)/.81,0],[0,(1.18-.09)/.81,0],.016);
    return (a,b)=>align(m,a,b);
  }
  function limb(color,start,end,seed,cast=true,ease=0){
    const profile=[[-.09,.51,.58],[-.04,.9,.86],[.02,1,.99],[.1,1.065,1],[.14,.943,.78],[.2,1.055,1],
      [.27,1.06,1],[.36,1,1],[.52,1,1],[.67,1.04,.96],[.71,.94,.72],[.77,1.058,.97],[.8,.986,.89],[.89,1.05,1],[.99,.994,.92],[1.07,.87,.8],[1.12,.42,.6]];
    const part=mesh(root,fabric(profile.map(([y,r,t])=>{
      // Add volume between joints only. Keep the cuffs on the boots
      // and the original width where the upper legs meet the jacket.
      const room=T.MathUtils.smoothstep(y,0,.23)*(1-T.MathUtils.smoothstep(y,.68,1));
      const w=(start+(end-start)*y+ease*room)*r;
      return [y,w,w*1.06,0,t];
    }),.082,seed,color===bib?36:28),color);
    if(cast)shadow?.(part,[0,0,0],[0,1,0],(start+end)*.5+ease*.6);
    return part;
  }
  // Loose storm shell, contrasting dropped hem, folded hood and neck gaiter.
  mesh(body,fabric([[-.168,.11,.09,0,.45],[-.151,.228,.161],[-.114,.237,.171],[-.038,.229,.169],
    [.01,.225,.16],[.036,.213,.15,0,.69],[.067,.225,.161],[.106,.210,.148],[.143,.205,.142],
    [.211,.212,.149],[.31,.229,.151],[.405,.252,.16],[.48,.229,.145],[.515,.178,.124],[.54,.066,.078]],.077,11),orange);
  mesh(body,fabric([[-.162,.218,.16],[-.145,.229,.17],[-.129,.237,.175]],.053,11),hem);

  // A tapered gaiter follows the collar on every rig.
  mesh(body,fabric([[0.468,0.111,0.11,0,0.42],[0.505,0.108,0.109,-0.004,0.49],[0.522,0.098,0.095,-0.018,0.61],[0.53,0.092,0.089,-0.034,0.75],[0.541,0.084,0.086,-0.051,0.94],[0.548,0.083,0.081,-0.054,0.64],[0.559,0.08,0.081,-0.057,0.89],[0.576,0.075,0.078,-0.067,0.78],[0.59,0.073,0.074,-0.075,0.53],[0.634,0.064,0.061,-0.086,0.41]],.026,7,20),0x384150);
  oval(body,hem,0,.473,.057,.199,.093,.165);
  mesh(body,fabric([[.47,.134,.118,.037,.56],[.494,.179,.141,.055,.71],
    [.527,.182,.154,.061],[.572,.173,.15,.054],[.601,.161,.142,.046,.78],
    [.620,.15,.129,.041],[.630,.138,.114,.036],[.617,.126,.105,.028,.43],
    [.545,.116,.103,.023,.37]],.072,3),orange);

  // Compact touring pack with webbing, zipper pulls and cinch straps.
  oval(body,bib,0,-.084,.003,.192,.116,.131);
  if(touring){
    const pack=group(body);pack.name='touring-pack';pack.position.set(0,.243,.133);pack.rotation.x=-.047;pack.scale.set(.85,.90,.91);
    // A tapered sack follows the back. The folded lid hangs over the
    // front pocket and the compression straps pinch the side panels.
    mesh(pack,fabric([[-.235,.04,.03,.039,.46],[-.226,.104,.067,.049,.7],
      [-.192,.139,.099,.059,.88],[-.142,.15,.108,.066],[-.112,.138,.106,.064,.62],
      [-.086,.153,.112,.064,.8],[.015,.157,.104,.062],[.078,.147,.1,.061,.69],
      [.135,.161,.102,.056],[.177,.15,.097,.048],[.212,.12,.078,.044],
      [.224,.046,.037,.034]],.062,7),0x263949);
    mesh(pack,fabric([[-.178,.032,.012,.135,.38],[-.158,.083,.023,.148,.79],
      [-.102,.099,.03,.158],[-.014,.109,.037,.15],[.06,.102,.029,.145,.91],
      [.082,.094,.024,.142,.53],[.095,.031,.014,.133]],.051,5),0x233241);
    mesh(pack,fabric([[.074,.103,.035,.119,.58],[.088,.132,.054,.114],
      [.158,.149,.075,.088,.92],[.204,.14,.068,.077],[.223,.11,.049,.056],
      [.233,.027,.016,.055]],.055,4),0x30414e);
    for(const s of [-1,1]){
      for(const y of [-.111,.078]){
        box(pack,carbon,s*.131,y,.098,.042,.026,.119).rotation.y=-s*.37;
        box(pack,silver,s*.111,y,.158,.025,.02,.014);
      }
      box(pack,slate,s*.054,-.024,.187,.014,.199,.009).rotation.z=-s*.44;
      const strap=box(body,rubber,s*.151,.458,.008,.057,.083,.291,.025);strap.name='pack-strap';strap.rotation.z=-s*.14;
      box(body,carbon,s*.169,.112,.106,.067,.094,.18).name='pack-strap';
    }
  }
  head.position.set(0,.649,-.086);
  head.scale.setScalar(.834);
  // Matte vented helmet and wraparound amber lens.
  oval(head,rubber,0,.012,0,.137,.152,.162);
  oval(head,carbon,0,.047,0,.147,.134,.171);
  oval(head,0x3a4144,0,.015,0,.151,.028,.176);
  oval(head,carbon,0,.052,-.063,.15,.042,.151);
  oval(head,0xd84a04,0,.003,-.118,.146,.068,.086);
  oval(head,0xfcb12c,0,.021,-.145,.14,.033,.065);
  box(head,silver,0,.017,.176,.045,.015,.008);
  for(const s of [-1,1]){
    oval(head,rubber,s*.119,-.038,.019,.032,.061,.053);
    for(const x of [.037,.074]){
      oval(head,rubber,s*x,.163-(x-.037)*.47,.051,.01,.008,.048).rotation.x=.36;
    }
    box(head,saffron,s*.139,.015,.063,.01,.032,.025).rotation.y=s*-.4;
  }

  function limbs(side,fit){
    const relaxed=fit==='relaxed',extra=relaxed?.015:0;
    const shin=limb(bib,.101,.113,side*4,true,relaxed?.018:0);
    const thigh=limb(bib,.115,.134,side,true,extra);
    box(shin,rubber,0,.034,0,.209,.076,.221,.032);
    box(thigh,slate,side*(.105+extra),.52,.014,.043,.404,.159,.02);
    box(thigh,carbon,side*(.125+extra),.67,.014,.011,.066,.16);
    const knee=oval(root,bib,0,0,0,.115,.118,.118);
    // Opponents share instanced geometry. Move two rigid segments at
    // each elbow so different riders can push and tuck independently.
    const upper=compact?limb(orange,.099,.09,side,false):mesh(root,sleeveShape(side),orange);
    const sleeve=compact?limb(orange,.091,.077,side*3,false):group(root);
    const shoulder=group(root),elbow=group(root);
    shadow?.(upper,[0,0,0],[0,1,0],.090);
    if(!flight)shadow?.(sleeve,[0,0,0],[0,1,0],.0755);
    if(!compact)sleeve.userData.tailor=tailorSleeve(upper);
    const glove=oval(root,rubber,0,0,0,.057,.077,.083);glove.name='glove';
    const cuff=oval(root,carbon,0,0,0,.072,.067,.075);
    cuff.name='glove-cuff';shin.name='shin';thigh.name='thigh';upper.name='upper';sleeve.name='forearm';
    return {shin,thigh,knee,upper,sleeve,shoulder,elbow,glove,cuff};
  }
  return {root,body,head,limbs,mesh,box,group,align,shaft};
}

// Bend the elbow behind the wrist in the skier's travel plane. A small
// lateral offset gives the padded sleeve clearance past the jacket.
function strokeBend(side,axis,spread=.34){
  const bend=V(0,axis.z,-axis.y).normalize();
  bend.x=side*spread;
  return bend.addScaledVector(axis,-bend.dot(axis)).normalize();
}

export function makeRider(scene,shadow,sunDirection,land,brakeGrip,compact=false){
  const {root,body,head,limbs,mesh,box,group,align,shaft}=makeAthlete(scene,shadow,sunDirection,false,!brakeGrip&&!compact,compact);
  const moves=[],legs=[];
  let dynamic;
  const targetJoint=V(),targetWrist=V(),priorTip=V();
  const balance=new T.Quaternion(),terrainFrame=new T.Quaternion();
  for(const side of [-1,1]){
    const foot=group(root);foot.name='ski-boot';
    shadow?.(foot,[0,.025,-.86],[0,.025,.81],.057);
    shadow?.(foot,[0,.082,-.12],[0,.082,.12],.088);
    const bendSki=fitSki(foot,mesh,!!brakeGrip,{saffron,cream,slate,rubber});
    box(foot,rubber,0,.048,.006,.12,.061,.436);
    box(foot,carbon,0,.095,-.034,.136,.107,.312,.038);
    box(foot,rubber,0,.143,.093,.131,.14,.136,.029);
    box(foot,saffron,0,.131,.132,.139,.032,.071);
    box(foot,silver,0,.09,-.194,.128,.056,.055);
    const {shin,thigh,knee,upper,sleeve,shoulder,elbow,glove,cuff}=limbs(side);
    let pole,tip,grip,basket;
    if(!brakeGrip){
      pole=shaft(root,carbon,.009);tip=shaft(root,saffron,.007);grip=shaft(root,carbon,.019);
      basket=mesh(root,new T.TorusGeometry(.044,.007,6,22),rubber);
      basket.name='basket';
    }
    function braceArm(sh,el,hand,w){
      hand.lerp(dynamic(side,'hand'),w);
      dynamic.wrist(hand,sh,side);
      el.copy(dynamic.bend(sh,hand,el.clone().lerp(dynamic(side,'elbow'),w),.315,.091,elbow));
    }
    const ankle=V(),hipOffset=V();
    legs.push((edge,fly,stance,hipLoad)=>{
      const inside=side*edge;
      if(stance){
        const target=stance.feet[side<0?0:1];
        if(!compact)bendSki(target.bend);
        foot.position.copy(target.position).applyQuaternion(balance);
        foot.quaternion.copy(target.rotation).premultiply(balance);
        ankle.set(0,.156,.008).applyQuaternion(foot.quaternion).add(foot.position);
      }else{
        bendSki(0);
        foot.position.set(side*(.154+.023*fly),.016*abs(edge)+fly*(.057+.033*side),-.103*inside-.087*side*fly);
        foot.rotation.set(.11*fly,side*.046*fly,-.53*edge);
        ankle.copy(foot.position).add(V(.024*edge,.156,.008));
      }
      hipOffset.set(.114*side,-.025-.023*side*hipLoad,-.016).applyQuaternion(body.quaternion);
      return {ankle,hipOffset,foot,bend:stance?.feet[side<0?0:1].bend??0};
    });
    moves.push((edge,plant,fly,tuck,compress,stance,s,upperEdge,glide,supports)=>{
      const inside=side*upperEdge;
      const hip=body.position.clone().add(hipOffset);
      const axis=hip.clone().sub(ankle).normalize();
      const fall=s.fall;
      const flex=V(.32*edge-(fall?fall.side*.65*fall.drop:0),.1,-1);
      // Aim just inside the cuffs. The skis already draw together in a tuck.
      if(body.userData.down&&stance&&!fall)flex.x-=side*.035*stance.grounded*(1-.6*tuck);
      flex.addScaledVector(axis,-flex.dot(axis)).normalize();
      const bend=sqrt(max(stance?0:.011,.42**2-.25*hip.distanceToSquared(ankle)));
      const kn=knee.position.lerpVectors(ankle,hip,stance ? .5 : .48).addScaledVector(flex,bend);
      if(fall)kn.copy(hinge(ankle,hip,foot.quaternion,.42,flex,fall));
      align(shin,ankle,kn);align(thigh,kn,hip);

      // Keep elbows flexed and let the downhill hand lead the edge change.
      const swing=max(0,plant*side)*(1-(s.pivotLean||0));
      const halfSpan=(body.userData.down?.194:.214)+(body.userData.shoulderEase??0);
      const sh=shoulder.position.copy(V(side*halfSpan,body.userData.down?.374:.405,0).applyQuaternion(body.quaternion).add(body.position));
      if(brakeGrip){
        const hand=glove.position,el=elbow.position;
        brakeGrip(side,sh,el,hand,root,s,body.quaternion);
        if(dynamic)braceArm(sh,el,hand,fall.doll.weight);
        align(upper,sh,el);align(sleeve,el,hand);cuff.position.lerpVectors(el,hand,.845);
        return hand.clone().applyQuaternion(root.quaternion);
      }
      const el=elbow.position.copy(sh).add(V(side*(.154+.032*inside+.109*fly-.047*tuck),-.236+.078*tuck+.074*fly,-.052-.048*swing+.086*tuck+.083*inside));
      const hand=glove.position.copy(el).add(V(side*(.039+.057*inside-.098*tuck+.068*fly),-.065-.126*inside-.042*tuck-.061*swing+.034*compress,-.285-.047*swing+.064*fly));
      // Let the poles trail behind the boots with the wrists below
      // the jacket. Rotate each sleeve without shortening it.
      const rest=stance?restWeight(s):0;
      if(rest){
        const fore=hand.clone().sub(el),upperArm=el.clone().sub(sh);
        const a=T.MathUtils.lerp(upperArm.length(),.286,rest),b=T.MathUtils.lerp(fore.length(),.295,rest);
        upperArm.lerp(V(side*(body.userData.down?0.0746:.086),-.282,body.userData.down?0.0557:.014),rest).setLength(a);
        fore.lerp(V(side*(body.userData.down?0.0238:.019),-.25,body.userData.down?-0.278:-.155),rest).setLength(b);
        el.copy(sh).add(upperArm);hand.copy(el).add(fore);
      }
      if(glide){
        // Let the elbows hang beside the ribs. Draw the grips together
        // as the chest lowers, keeping the forearms ahead of the knees.
        const joint=targetJoint.set(side*(.071-.061*tuck),-.277+.016*tuck,.058-.056*tuck).add(sh);
        el.lerp(joint,glide);
        hand.lerp(joint.set(joint.x-side*(.04+.07*tuck),joint.y-.132+.024*tuck,joint.z-.258-.01*tuck),glide);
      }
      if(s.guard){
        hand.z+=.17*s.guard;el.z+=.08*s.guard;
        hand.y+=.12*s.guard;
      }
      // Both hands reach together, load the shafts and sweep past the hip.
      // Recover with the baskets clear of the snow for the next stroke.
      const stroke=(s.pole||0)*(1-.92*(s.pivot?.weight||0)),phase=((s.stroke||0)-.1)*Math.PI*2;
      if(stroke){
        const reach=cos(phase),lift=-sin(phase);
        const wrist=V(.139*side,-.391+.125*reach+.027*lift,-.11-.365*reach).add(sh);
        hand.lerp(wrist,stroke);
        const axis=wrist.clone().sub(sh).normalize();
        const out=strokeBend(side,axis);
        const target=sh.clone().lerp(wrist,.5).addScaledVector(out,sqrt(max(0,.315**2-.25*sh.distanceToSquared(wrist))));
        el.lerp(target,stroke);
      }
      if(fall){
        // Catch the fall with the downhill glove. Let the opposite arm
        // sweep outward to balance the twist, then gather the poles.
        const low=side===fall.side;
        const reach=low?V(side*(.32-.15*fall.push),.083-sh.y,.16-.38*fall.push)
          :V(side*.41,.14-.47*fall.push,-.32);
        reach.clampLength(.24,.618);
        hand.lerp(reach.add(sh),fall.brace);
        const v=hand.clone().sub(sh).normalize();
        const out=V(side,.56,.54);
        out.addScaledVector(v,-out.dot(v)).normalize();
        const target=sh.clone().lerp(hand,.5).addScaledVector(out,sqrt(max(0,.315**2-.25*sh.distanceToSquared(hand))));
        el.lerp(target,fall.brace);
      }
      if(dynamic)braceArm(sh,el,hand,fall.doll.weight);

      // Keep the grips ahead of the knees without flaring the elbows.
      const jump=stance?.jump;
      if(jump){
        const {weight,gather,reach}=jump;
        const upper=targetJoint.set(side*(.116+.036*gather),-.255+.042*gather,.008-.064*reach)
          .setLength(.286).add(sh);
        el.lerp(upper,weight);
        const fore=targetWrist.set(side*(.037-.052*gather),-.13+.06*gather,-.253-.038*reach).setLength(.295);
        hand.lerp(fore.add(upper),weight);
      }
      const axisPole=V(side*(.21+.107*inside),-.76+.25*tuck+.31*fly,.923+.29*inside+.34*tuck-.87*swing).normalize();
      // Rotate the shaft to meet the snow without telescoping it.
      // Measure pole reach relative to the slope, even as the torso
      // stays upright. Bring the shaft back to the wrist frame before IK.
      const handHeight=hand.clone().applyQuaternion(terrainFrame).y;
      const length=1.18;
      if(rest){
        const dy=T.MathUtils.clamp(-handHeight/length,-.98,-.2);
        const back=Math.sqrt(1-dy*dy);
        axisPole.lerp(V(side*.32*back,dy,.9474*back),rest).normalize();
      }
      if(glide){
        // Hold the baskets just clear on traverses, then stream the
        // shafts back as the hands come together.
        const dy=T.MathUtils.clamp((.113+.266*tuck-handHeight)/length,-.64,-.2);
        const dx=side*(.235+.055*tuck);
        axisPole.lerp(targetJoint.set(dx,dy,sqrt(1-dx*dx-dy*dy)),glide).normalize();
      }
      if(stroke){
        const dy=T.MathUtils.clamp((-handHeight+.29*max(0,-sin(phase)))/length,-.985,-.2);
        const span=sqrt(1-dy*dy);
        axisPole.lerp(V(side*.14*span,dy,.99*span),stroke).normalize();
      }
      if(jump){
        const dy=-.63+.30*jump.sweep-.04*jump.reach;
        axisPole.lerp(targetJoint.set(side*.17,dy,.94),jump.weight).normalize();
      }
      if(fall)axisPole.lerp(V(.71*side,-.06,.7),fall.brace).normalize();
      if(-axisPole.y*length>handHeight+.047){
        axisPole.y=-(handHeight+.047)/length;
        const z=sqrt(max(0,1-axisPole.y**2))/Math.hypot(axisPole.x,axisPole.z);
        axisPole.x*=z;axisPole.z*=z;
      }
      axisPole.applyQuaternion(balance);
      const p=s.pivot??s.anchors?.[side<0?0:1];
      if(p?.poleSide===side&&p.weight>0&&!fall){
        // Intersect the arm reach sphere with the fixed-length shaft.
        // Project a forward grip onto that circle, then bend the elbow.
        const dx=p.x-s.x,dz=p.z-s.z,c=cos(s.heading),d=sin(s.heading);
        const anchor=V(c*dx+d*dz,p.y-s.y,-d*dx+c*dz).applyQuaternion(root.quaternion.clone().invert());
        const line=anchor.clone().sub(sh),distance=max(.001,line.length());
        line.multiplyScalar(1/distance);
        const reach=T.MathUtils.clamp(max(.484,abs(length-distance)+.015),.46,.62);
        const along=T.MathUtils.clamp((distance**2+reach**2-length**2)/(2*distance),-reach,reach);
        const across=V(.14*side,-.22,-.38);
        across.addScaledVector(line,-line.dot(across)).normalize();
        const wrist=sh.clone().addScaledVector(line,along).addScaledVector(across,sqrt(max(0,reach**2-along**2)));
        const axis=anchor.sub(wrist).normalize();
        const mix=p.weight;
        hand.lerp(wrist,mix);axisPole.lerp(axis,mix).normalize();
        // Blend the direction of the elbow, then solve both lengths
        // again. Blending joint positions shortens one sleeve mid-stroke.
        const fore=hand.clone().sub(sh).normalize();
        const out=el.clone().sub(sh);
        out.addScaledVector(fore,-out.dot(fore));
        const guide=strokeBend(side,fore,s.pivot?.48:.34);
        out.lerp(guide.multiplyScalar(.18),Math.max(stroke,mix));
        out.addScaledVector(fore,-fore.dot(out)).normalize();
        el.copy(sh).lerp(hand,.5).addScaledVector(out,sqrt(max(0,.315**2-.25*hand.distanceToSquared(sh))));
      }
      if((p||rest||stroke)&&stance?.height){
        // Raw interpolation can swing the tip underground on a traverse.
        // Lift it along the constant-length arc in the heading frame.
        const gripPoint=hand.clone().applyQuaternion(root.quaternion);
        gripPoint.y+=s.air;
        const shaft=axisPole.clone().applyQuaternion(root.quaternion);
        const bearing=Math.atan2(shaft.x,shaft.z),x=sin(bearing),z=cos(bearing);
        // Carry the free pole above the surface during the push so
        // both baskets never appear to plant on the same turn.
        const clearance=p?(side===p.poleSide?-.018:.01+.105*p.weight):-.01;
        const clear=y=>{
          const r=length*sqrt(max(0,1-y*y));
          return gripPoint.y+length*y>=stance.height(gripPoint.x+x*r,gripPoint.z+z*r)+clearance;
        };
        if(!clear(shaft.y)){
          let low=shaft.y,high=1;
          for(let i=0;i<13;i++){
            const mid=(low+high)/2;
            if(clear(mid))high=mid;else low=mid;
          }
          const r=sqrt(max(0,1-high*high));
          const lifted=V(x*r,high,z*r).applyQuaternion(root.quaternion.clone().invert());
          axisPole.lerp(lifted,p?1:T.MathUtils.smoothstep(max(rest,stroke),0,.33)).normalize();
        }
      }
      if(!fall)clearPole(side,hand,axisPole,sh,el,body,hip,kn,ankle,p,length);

      // A free pole must clear the tail as the hips move across the skis.
      // Rotate out in the slope plane so the basket keeps its height.
      if(!fall&&stance&&side*(hand.x-foot.position.x)<.25){
        const pin=p?.poleSide===side?p.weight:0;
        const inverse=foot.quaternion.clone().invert();
        const origin=hand.clone().sub(foot.position).applyQuaternion(inverse);
        const ray=axisPole.clone().applyQuaternion(inverse);
        const along=T.MathUtils.clamp((origin.y-.15)/max(.01,-ray.y),.3,length);
        const gap=.16-side*(origin.x+along*ray.x);
        if(gap>0&&pin<.8){
          const shaft=axisPole.clone().applyQuaternion(terrainFrame);
          const dx=gap/along*(1-T.MathUtils.smoothstep(pin,.4,.8));
          shaft.x+=side*dx;
          shaft.z=Math.sign(shaft.z)*sqrt(max(0,1-shaft.x**2-shaft.y**2));
          axisPole.copy(shaft.normalize()).applyQuaternion(balance);
        }
      }
      // An outward correction can push the tip into an uphill bank.
      // Recheck the new contact locally, limiting lift on abrupt cliffs.
      priorTip.copy(hand).addScaledVector(axisPole,length);
      let allowance=.018;
      for(let pass=0;pass<4;pass++){
        if(!clearSkis(side,hand,axisPole,sh,el,supports,length,targetJoint,targetWrist)&&pass===0)break;
        if(pass===3||fall||!stance?.height)break;
        const point=targetJoint.copy(hand).addScaledVector(axisPole,length).applyQuaternion(root.quaternion);
        if(pass===0){
          priorTip.applyQuaternion(root.quaternion);
          allowance=max(allowance,.85*(stance.height(priorTip.x,priorTip.z)-priorTip.y-(s.air??0)));
        }
        const depth=stance.height(point.x,point.z)-point.y-(s.air??0)-allowance;
        if(depth<=0)break;
        const lift=targetWrist.set(0,1,0).applyQuaternion(balance);
        const gain=max(.16,1-lift.dot(axisPole)**2);
        axisPole.addScaledVector(lift,min(.18,depth/(length*gain))).normalize();
      }
      align(upper,sh,el);align(sleeve,el,hand);cuff.position.lerpVectors(el,hand,.845);
      const at=t=>hand.clone().addScaledVector(axisPole,t);
      const point=at(length);
      grip(at(-.106),at(.1));pole(at(.09),at(.9));tip(at(.9),point);
      basket.position.copy(at(1.111));basket.quaternion.setFromUnitVectors(V(0,0,1),axisPole);
      root.localToWorld(point);
      // Retain the shaft direction for the point where it enters the snow.
      point.axis=axisPole.transformDirection(root.matrixWorld);
      return point;
    });
  }
  return (position,yaw,pitch,roll,s)=>{
    const {plant,tuck,air,vy}=s,edge=s.stance?.edge??s.edge;
    const compress=s.stance?.compression??s.compress;
    const fly=min(1,air*1.36);
    // Unbank the rider frame before the turn and tuck are applied. Carry
    // each boot back into the terrain frame so the skis keep their fit.
    const brace=max(s.guard||0,s.fall?fallLoad(s.fall):0);
    const correction=s.stance?T.MathUtils.clamp(roll,-.68,.68)*(1-brace)*s.stance.grounded:0;
    balance.setFromAxisAngle(V(0,sin(pitch),cos(pitch)),correction);
    terrainFrame.copy(balance).invert();
    root.position.copy(position);
    root.rotation.set(s.stance?pitch:pitch+vy*.034*T.MathUtils.smoothstep(air,0,.22),yaw,roll-correction,'ZXY');
    // The loaded speed wing supports a standing skier. Ease out of the
    // downhill tuck after takeoff and flex again as the skis approach snow.
    const hang=brakeGrip&&!s.fall?T.MathUtils.smoothstep(air,.24,1.15):0;
    const crouch=T.MathUtils.lerp(min(1,.76*compress+.7*tuck+.77*fly),.09+.15*abs(edge),hang);
    // Edge is already damped by the flight integrator. A further ground
    // lean filter would separate the risers from the cable collision rig.
    const lean=T.MathUtils.lerp(s.stance?.lean??edge,edge,hang);
    // Keep contact and edge angle in the existing foot solver. The
    // outside leg carries the turn while the inside knee draws up.
    // Ease into a loaded edge even if the run begins mid-turn.
    // Ground reaction fades as the speed wing takes the load. Leave the
    // hanging pose, brake handles and suspension to the flight solver.
    const support=brakeGrip ? .68*(1-T.MathUtils.smoothstep(air,0,.32)) : 1;
    const hipLoad=s.stance?support*lean*s.stance.grounded*T.MathUtils.smoothstep(s.t??0,0,.48)*
      T.MathUtils.smoothstep(s.v,4,10)*(1-brace)*(1-(s.pole||0))*(1-tuck):0;
    body.position.set(.33*lean+.044*hipLoad,
      .868-.079*edge**2-.156*crouch-.018*hipLoad**2,.093+.104*crouch+.021*hipLoad**2);
    body.position.y+=.04*(s.jumpStretch||0)-.105*(s.jumpLoad||0);
    body.position.z+=.035*(s.jumpLoad||0);
    const soak=landingFlex(s);
    body.position.y-=.135*soak;
    body.position.z+=.027*soak;
    // Counter-rotate the shell and gaze to look through the next turn.
    body.rotation.set(-.232-.117*abs(edge)-.435*tuck-.092*crouch-.102*soak,-yaw*.55,-.222*lean,'YXZ');
    head.rotation.set(.429+.385*tuck+.076*crouch,-yaw*.25,.12*edge);
    if(hang){
      body.rotation.x=T.MathUtils.lerp(body.rotation.x,-.065+.5*s.pitch,hang);
      head.rotation.x=T.MathUtils.lerp(head.rotation.x,.18-.38*s.pitch,hang);
    }
    head.rotation.z=0;
    let upperEdge=edge;
    if(s.stance){
      // Let the shoulders follow the hip transfer through an edge change.
      // Give the angle back at the neck so the gaze still leads the skis.
      const transfer=s.fall?0:
        support*s.stance.grounded*T.MathUtils.smoothstep(s.v,4,9)*(1-s.pole)*(1-brace);
      upperEdge=T.MathUtils.lerp(edge,lean,.85*transfer);
      const twist=.098*hipLoad*transfer;
      // Sink into a fast carve. Ease out before impact and on slow entries.
      const flexion=transfer*(1-tuck)*(.033+.039*abs(hipLoad))*T.MathUtils.smoothstep(s.v,9,15)*
        T.MathUtils.smoothstep(s.t??0,0,.48);
      body.position.y-=flexion;
      body.position.z+=flexion*.76;
      body.rotation.x-=flexion*1.54;
      head.rotation.x+=flexion*1.17;
      body.rotation.y=.235*upperEdge+twist;
      head.rotation.z=.083*hipLoad*transfer;
      body.rotation.x-=.19*s.pole*(1-cos(2*Math.PI*(s.stroke-.1)));
      body.position.y-=.055*s.pole*max(0,sin(2*Math.PI*(s.stroke-.1)));
      head.rotation.y=-.31*edge-.12*plant+.235*(edge-upperEdge)-twist;
      if(s.pivot){
        const {side,load,weight}=s.pivot;
        body.position.y-=.047*load;
        body.rotation.y-=side*.17*weight;
        head.rotation.y-=side*.24*weight;
      }
    }
    if(s.fall){
      const f=s.fall,q=s.tumble;
      body.position.lerp(V(.345*f.side,.245+.053*f.push,.327),f.drop);
      body.rotation.x+=.47*q-.31*f.hit-.32*f.push;
      body.rotation.z-=f.side*(1.12*q+.12*f.hit);
      body.rotation.y+=f.side*(.46*f.drop-.35*f.push);
      head.rotation.x+=.27*f.hit-.31*f.push;
      head.rotation.z=.37*f.side*q;
    }
    if(s.avoid){
      body.position.x+=.78*s.avoid.x;
      body.position.z+=.55*s.avoid.z;
      body.rotation.x+=.43*s.avoid.z+.55*max(0,s.avoid.z-.50);
      body.rotation.z-=.63*s.avoid.x;
    }
    if(body.userData.down){
      const ease=restWeight(s);
      // Stand ready over the boot tongues in the summit portrait.
      // The bindings stay planted and the eyes stay near the horizon.
      if(s.summitPreview){
        body.position.y-=.032;
        body.position.z-=.042;
        body.rotation.x-=.147;
        body.rotation.y-=.23;
        head.rotation.x+=.12;
        head.rotation.y-=.22;
      }
      body.position.y+=0.0737*ease;
      body.position.z-=0.099*ease;
      body.rotation.x+=0.0544*ease; head.rotation.x-=.137+0.0471*ease;
    }
    // In a straight glide, flex at the ankles and bring the ribcage forward
    // over the boots. Give control back to the turn, pole and jump poses.
    const glide=body.userData.down&&s.stance&&!s.fall?
      support*s.stance.grounded*T.MathUtils.smoothstep(s.v,1,4)*(1-brace)*
      (1-T.MathUtils.smoothstep(abs(edge),.06,.82))*
      (1-max(s.pole||0,s.jumpLoad||0,s.brake||0,s.pivot?.weight||0)):0;
    // Preserve the original response through turns, landings and stops.
    // The shoulders counter the leg motion while the gaze stays level.
    const straight=glide&&s.stance.rebound!=null?glide*
      (1-T.MathUtils.smoothstep(max(abs(edge),abs(lean),abs(plant)),.02,.24)):0;
    const flex=straight?s.stance.rebound*straight:0;
    if(glide){
      const counter=flex*(1.7-.5*tuck);
      body.position.y+=flex;
      body.rotation.x-=counter;
      head.rotation.x+=counter;
      body.position.y+=glide*(.046+.035*tuck);
      body.position.z-=.078*glide;
      const fold=glide*(.214-.09*tuck);
      body.rotation.x-=fold;
      head.rotation.x+=fold*.68;
    }
    if(s.stance?.jump){
      const {fold,gather,reach}=s.stance.jump;
      const bend=fold*(.082+.107*gather-.035*reach);
      body.rotation.x-=bend;
      head.rotation.x+=bend*.83;
      body.position.y+=fold*(.048-.061*gather+.02*reach);
      body.position.z-=fold*(.04+.029*reach);
    }
    dynamic=poseFall(root,body,head,s.fall);
    const supports=legs.map(leg=>leg(edge,fly,s.stance,hipLoad));
    if(s.stance){
      // Follow a shared rise in the snow to keep the boots below the hips,
      // while allowing the legs to absorb smaller changes individually.
      const [left,right]=supports;
      const shift=left.foot.position.clone().lerp(right.foot.position,.5);
      if(!dynamic&&shift.length()>.09)body.position.addScaledVector(shift,1-.09/shift.length());
      if(s.fall){
        const [a,b]=supports;
        const base=a.foot.quaternion.clone().slerp(b.foot.quaternion,.5);
        const center=a.ankle.clone().lerp(b.ankle,.5);
        for(const [i,leg] of supports.entries()){
          leg.hipOffset.lerp(V(i?.114:-.114,-.025,-.016).applyQuaternion(base),fallLoad(s.fall));
        }
        seatHips(body.position,center,base,s.fall,false);
        braceSpine(body,base,s.fall);
      }
      // Move the pelvis vertically in the world, leaving the two fitted
      // boots where they are. Each knee solves its own remaining travel.
      if(support&&s.stance.absorb){
        body.position.add(V(0,support*s.stance.absorb*(1-straight),0).applyQuaternion(root.quaternion.clone().invert()))
      }
      fitPelvis(body.position,supports,s.stance.brace);
    }
    return moves.map(move=>move(edge,plant,fly,tuck,compress,s.stance,s,upperEdge,glide,supports));
  };
}
