import {powderFactor} from './powder-depth.mjs';
import {skiWake,eject,edgeRoll,rollSnow} from '../rendering/edge-spray.mjs';
import {boardSweep,trackFront} from './track-front.js';
import {polePrints,poleScratches} from './pole-prints.js';
import {loosePowder} from './snow-contact.js';
import * as T from 'three';

// Fixed, overlapping pockets of loose snow. Evaluate once per recorded
// cross-section so the settled edge doesn't crawl between frames.
function pocket(x,z){
  const i=Math.floor(x),j=Math.floor(z),a=x-i,b=z-j;
  const u=a*a*(3-2*a),v=b*b*(3-2*b);
  const k=Math.imul(i,3793)+Math.imul(j,2153);
  return (1-v)*(grain(k)*(1-u)+grain(k+3793)*u)+v*(grain(k+2153)*(1-u)+grain(k+5946)*u);
}
function grain(k){
  const n=Math.imul(k^(k>>>15),0x45d9f3b);
  return (n^(n>>>16))/2147483648;
}

// Spray uses recent timed samples. Tracks persist by distance along the run.
export function trail(scene,height,random,light,deform,contact){
  const count=2010, width=6, rows=320;
  const grains=24,capacity=count+2*grains;
  const poles=[{},{}];
  const seeds=Array.from({length:count},()=>Array.from({length:5},random));
  const cloud=new T.InstancedBufferGeometry().copy(new T.PlaneGeometry());
  cloud.instanceCount=count;
  const center=new T.InstancedBufferAttribute(new Float32Array(capacity*3),3);
  const data=new T.InstancedBufferAttribute(new Float32Array(capacity*3),3);
  cloud.setAttribute('origin',center);cloud.setAttribute('params',data);
  // Keep the original grain number above the two light-row bits.
  // Packed particles retain exactly the same noise and light sample.
  const uv=light&&new T.InstancedBufferAttribute(new Uint16Array(capacity*2),2);
  const source=uv&&{setXY(i,x,y){uv.setXY(i,x*512,4*i+4*y-.5)}};
  if(uv)cloud.setAttribute('sourceUV',uv);
  for(const attr of [center,data,uv])if(attr)attr.setUsage(T.DynamicDrawUsage);
  const haze=new Uint8Array(128*128);
  for(let i=0;i<haze.length;i++)haze[i]=random()*255;
  const noise=new T.DataTexture(haze,128,128,T.RedFormat);
  noise.magFilter=noise.minFilter=T.LinearFilter;
  noise.wrapS=noise.wrapT=T.RepeatWrapping;noise.needsUpdate=true;
  const spray=new T.Mesh(cloud,new T.ShaderMaterial({
    transparent:true,depthWrite:false,defines:light?{LIT_PLUME:1}:{},
    uniforms:{edSprayLight:light?.brightness??{value:1},edSprayDensity:light?.density??{value:1},edSprayShade:light?.strength??{value:0},noise:{value:noise},snowLight:{value:light?.texture}},
    vertexShader:`attribute vec3 origin; attribute vec3 params; varying vec2 st; varying vec2 alpha, seed;
      #ifdef LIT_PLUME
        uniform sampler2D snowLight;
        attribute vec2 sourceUV;
        varying vec3 sourceSnow; varying float incident; uniform float edSprayShade,edSprayLight,edSprayDensity;
      #endif
      void main(){
        vec4 p=viewMatrix*vec4(origin,1.);
        st=uv*2.-1.;
        alpha=params.yz;
        alpha.x*=alpha.y>1.?smoothstep(2.8,5.36,-p.z):smoothstep(.7,3.2,-p.z);
        // A faded sprite can fill the entire viewport as it passes the
        // camera. Clip all four vertices before rasterising any pixels.
        if(alpha.x<=0.){
          gl_Position=vec4(2.,2.,2.,1.);
          return;
        }
        #ifdef LIT_PLUME

          float grain=floor(sourceUV.y*.25);
          vec2 sampleUV=vec2(sourceUV.x/512.,(mod(sourceUV.y,4.)+.5)*.25);
          vec4 localSnow=texture2D(snowLight,sampleUV);
          sourceSnow=localSnow.rgb;
          incident=localSnow.a;
        #else
          float grain=float(gl_InstanceID);
        #endif
        seed=vec2(grain*.571,grain*.361);
        p.xy+=position.xy*params.x;
        if(alpha.y>1.)p.x+=st.y*.12*params.x*(fract(seed.x)-.5);
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader:`varying vec2 st; varying vec2 alpha, seed;
      #ifdef LIT_PLUME
        varying vec3 sourceSnow; varying float incident; uniform float edSprayShade,edSprayLight,edSprayDensity;
      #endif
      uniform sampler2D noise;
      void main(){
        float d=dot(st,st); if(d>=1.)discard;
        float detail=texture2D(noise,seed+st*.054).r*.61+texture2D(noise,seed+st*.131).r*.39;
        vec3 tint=mix(vec3(.875,.919,.976),vec3(1.,1.,1.),clamp(.52+st.y*.34+.25*detail,0.,1.));
        #ifdef LIT_PLUME
          float grain=alpha.y>1. ? 1.29+.43*st.y+.58*(detail-.54) : 1.28+.68*detail;
          if(edSprayShade!=1.)tint=linearToOutputTexel(vec4(sourceSnow*grain,1.)).rgb;
        #endif
        float opacity=alpha.x*pow(1.-d,alpha.y);
        if(alpha.y>1.){
          float billow=smoothstep(.17,.78,detail+.16*(1.-d));
          opacity*=mix(.25,3.12,billow)*(1.-.22*st.y);
          #ifdef LIT_PLUME
            if(edSprayShade!=1.)tint=mix(tint,linearToOutputTexel(vec4(sourceSnow*1.62,1.)).rgb,.22*billow);
          #endif
        }

        #ifdef LIT_PLUME
        // Scale all channels together. Limit the brightest channel first
        // so the sun cannot bleach a warm or cool plume towards white.
        vec3 baseSnow=linearToOutputTexel(vec4(sourceSnow,1.)).rgb;
        float peak=max(.001,max(baseSnow.r,max(baseSnow.g,baseSnow.b)));
        float relief=clamp((grain-1.)*.74,-.16,.55);
        float scatter=mix(.06,.105,incident)+relief*mix(.12,.17,incident);
        float factor=min(1./peak,(1.+scatter)*edSprayLight);
        opacity*=alpha.y>1.?edSprayDensity:pow(edSprayDensity,.6);
        tint=mix(tint,baseSnow*factor,edSprayShade);
        #endif
        gl_FragColor=vec4(tint,opacity);
      }`
  }));spray.frustumCulled=false;spray.name='Powder plume';scene.add(spray);
  // Paired lips and a blue shadow in loose snow, a light cool scratch
  // on corduroy. Per-vertex alpha lets old marks keep their own finish.
  const trailTint=new T.Color();
  const palettes=[
    [0xd6dfef,0xffffff,0x6177a1,0x92a6ca,0xf8fcff,0xcbd6ed],
    [0xbdccde,0xd9e6ee,0x9aabbc,0xabbac9,0xd3e1eb,0xb3c3d3],
    [0xc6cad6,0xffe8d6,0x717e9b,0xadb2c3,0xe7deea,0xc7cee2]
  ].map(row=>row.map(hex=>new T.Color(hex)));
  // Only the two middle vertices run under the base. This mask stays
  // fixed as rows move, including on the wider snowboard strip.
  const pressed=new T.BufferAttribute(new Uint8Array(width*rows),1);
  for(let i=0;i<rows;i++){
    pressed.array.fill(2,i*width,i*width+width);
    pressed.array.fill(1,i*width+2,i*width+4);
  }
  // The two skis follow different positions but share colour and gaps.
  // Upload one copy of those attributes, including after jumps and resets.
  const color=new T.BufferAttribute(new Float32Array(width*rows*4),4);
  const links=new T.BufferAttribute(new Uint16Array(width*rows*6),1);
  // The first few rows follow the bindings. Keep each older sample in
  // its own slot across new rows, archive merges and contact changes.
  // The last slot holds the end of the strip.
  const pinned=10,used=new Uint8Array(rows),settled=new Array(rows);
  const dirty=new Uint8Array(rows);
  function changedRows(attr){
    const stride=width*attr.itemSize;
    // A previous draw may have been skipped. Merge its pending rows.
    for(const range of attr.updateRanges)dirty.fill(1,range.start/stride,(range.start+range.count)/stride);
    attr.clearUpdateRanges();
    for(let i=0;i<rows;i++)if(dirty[i]){
      const first=i;
      while(i+1<rows&&dirty[i+1])i++;
      attr.addUpdateRange(first*stride,(i-first+1)*stride);
    }
    if(attr.updateRanges.length)attr.needsUpdate=true;
  }
  color.setUsage(T.DynamicDrawUsage);links.setUsage(T.DynamicDrawUsage);
  const tracks=[-1,1].map(side=>{
    const geo=new T.BufferGeometry();
    const position=new T.BufferAttribute(new Float32Array(width*rows*3),3);
    position.setUsage(T.DynamicDrawUsage);
    geo.setAttribute('position',position);geo.setAttribute('color',color);
    geo.setAttribute('pressed',pressed);
    geo.setIndex(links);
    const mesh=new T.Mesh(geo,new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide,transparent:true,opacity:1}));
    if(contact?.clip)mesh.material.onBeforeCompile=contact.clip;
    mesh.frustumCulled=false;mesh.name='Cut track';scene.add(mesh);return {geo,position,color,side,mesh};
  });
  // Keep old impressions on the CPU for revisits. The two coloured
  // strips retain their existing vertex and draw-call budget.
  const samples=new Array(111);
  const history=[],path=[],archive=[],wake=skiWake(height,contact);
  // Keep the nearest 40 m at full resolution. At the archive boundary,
  // remove a row only if its neighbours reproduce both tracks, including
  // the snow profile. Never merge across jumps, crashes or piste edges.
  let recent=0;
  // Once the coloured strip expires, revisits only need the running
  // centres, pressure and contact boundaries. Drop all paint and lips.
  function impression({x,z,distance,pack,skip,cut,tracksXZ,depth,sweep},board){
    // The single board channel is centred at x,z. Store its sweep
    // instead of duplicating those two coordinates.
    if(board)return {x,z,distance,pack,skip,cut,sweep,depth:[depth[0]]};
    const centers=[];
    for(let side=0;side<2;side++){
      const p=tracksXZ[side];
      centers.push((p[6]+p[9])*.5,(p[8]+p[11])*.5);
    }
    return {x,z,distance,pack,skip,cut,centers,depth};
  }
  // Check the swept contact between samples too, including when two
  // rows are merged in the distance archive. A low frame rate must not
  // connect two patches of snow on opposite sides of a bare strip.
  function crossesBare(a,b){
    if(!contact||!b||a.skip||b.skip)return false;
    const dx=b.x-a.x,dz=b.z-a.z,length=Math.hypot(dx,dz);
    if(length>=5)return true;
    const steps=Math.ceil(length/.15);
    for(let i=1;i<steps;i++){
      if(!contact.snow(a.x+dx*i/steps,a.z+dz*i/steps))return true;
    }
    return false;
  }
  function redundant(a,b,c){
    if(b.cut||c.cut||crossesBare(c,a))return false;
    if(a.skip!==b.skip||b.skip!==c.skip)return false;
    if(b.skip)return true;
    const span=c.distance-a.distance;
    if(a.paired||span<=0||span>1.61||a.pack!==b.pack||b.pack!==c.pack)return false;
    const t=(b.distance-a.distance)/span;
    for(let side=0;side<tracks.length;side++){
      const left=a.tracksXZ[side],middle=b.tracksXZ[side],right=c.tracksXZ[side];
      for(let i=0;i<middle.length;i+=3){
        const x=left[i]+t*(right[i]-left[i]);
        const y=left[i+1]+t*(right[i+1]-left[i+1]);
        const z=left[i+2]+t*(right[i+2]-left[i+2]);
        if((x-middle[i])**2+(z-middle[i+2])**2>.04**2||
           Math.abs(y-middle[i+1])>.012||y<=height(x,z))return false;
      }
    }
    return true;
  }
  let prints,scratches;
  // Latch each solved tip until it lifts clear. A planted pole can stay
  // put through an entire stroke, even as the skis move underneath it.
  function plant(s,slot){
    poles.forEach((pole,i)=>{
      const tip=s.poleTips?.[i];
      const pushing=s.pole>.1||s.pivot?.poleSide===(i?1:-1)&&s.pivot.weight>0;
      if(!tip||s.sport!=='ski'||s.air||s.fall||(!pushing&&s.v<=.05)){
        pole.down=pole.stamped=false;pole.last=null;
        return;
      }
      let {x,z}=tip,y=height(x,z);
      const gap=tip.y-y;
      // The last centimetres can be buried on a traverse. Estimate the
      // visible entry along the lower shaft instead of projecting upwards.
      if(!pushing&&tip.axis&&gap<0){
        const {axis}=tip;
        // Usually the first sample brackets the surface. A shallow shaft
        // can stay buried much farther, so continue up to the grip.
        let low=0,below=gap;
        const length=1.18*(s.visualScale??1);while(low<length){
          const high=Math.min(length,low+.28);
          const above=tip.y-high*axis.y-height(x-high*axis.x,z-high*axis.z);
          if(above>=0){
            const shift=low+(high-low)*(-below)/(above-below);
            x-=shift*axis.x;z-=shift*axis.z;
            y=height(x,z);
            break;
          }
          low=high;below=above;
        }
      }
      const down=gap<=(pole.down?.018:.003)&&contact.snow(x,z);
      if(!down)pole.stamped=false;
      if(down&&(!pole.down||pushing&&!pole.stamped)){
        const loose=loosePowder(contact.packed(x,z));
        if(!pole.down)pole.puff={x,y,z,t:s.t,yaw:s.yaw,slot,scale:1+.28*loose};
        if(pushing&&gap<=.003){
          prints??=polePrints(scene,tracks[0].mesh.material,height);
          prints.stamp({x,z,yaw:s.yaw},loose);
          pole.stamped=true;
        }
      }
      // The latch keeps spray from retriggering on tiny vertical changes.
      // Only cut while the actual tip is touching, even inside that band.
      if(down&&!pushing&&gap<=.003){
        const last=pole.last;
        const distance=last?Math.hypot(last.x-x,last.z-z):Infinity;
        if(distance>=.025){
          scratches??=poleScratches(scene,tracks[0].mesh.material,height);
          const loose=loosePowder(contact.packed(x,z));
          if(distance<2&&s.t-last.t<=.1&&!crossesBare(last,{x,z})){
            scratches.cut(last.x,last.z,x,z,loose);
          }else{
            // Even a one-frame touch leaves a short nick along the ski.
            scratches.cut(x+.05*Math.sin(s.yaw),z+.05*Math.cos(s.yaw),x,z,loose);
          }
          pole.last={x,z,t:s.t};
        }
      }else pole.last=null;
      pole.down=down;
    });
  }
  // A few flecks and a softer core share the ski plume's material,
  // light sample and draw call. Keep each burst fixed in world space.
  function scatter(t){
    poles.forEach(({puff},i)=>{
      if(!puff)return;
      const {x,y,z,yaw,slot,scale}=puff,f=t-puff.t;
      if(f>=.28)return;
      const side=i?1:-1,c=Math.cos(yaw),d=Math.sin(yaw);
      for(let j=0;j<grains;j++){
        const [a,b,r,w]=seeds[i*grains+j],mist=j<5;
        const across=f*side*(1.6*a-.4)*scale,back=f*(1.8*b-.55);
        const up=f*((.68+1.13*r)*scale-4.9*f);
        const k=cloud.instanceCount++;
        center.setXYZ(k,x+c*across+d*back,y+.018+up,z+c*back-d*across);
        const size=mist?.09+.86*f:.012+.023*w;
        data.setXYZ(k,size*scale,(mist?.43:1)*(1-f/.28),mist?2.12:.45);
        if(source)source.setXY(k,slot,i?.875:.625);
      }
    });
  }
  function section(s,random){
    const board=s.sport==='board',pack=s.packed??0;
    const base=board&&s.bases?.[0];
    const angle=base?s.course??-s.yaw:-s.yaw;
    const c=Math.cos(angle),d=Math.sin(angle);
    // Widen only the floor. Keep a narrow bank of displaced snow on
    // either side, even when the board slides almost fully sideways.
    const size=s.visualScale??1,waist=(.16-.016*pack)*size,lipWidth=(.218-.055*pack)*size,fade=(.304-.129*pack)*size;
    const sweep=base?Math.max(0,boardSweep(base,c,d)-waist):0;
    // Without a posed deck (standalone replays), estimate from brake.
    const band=board?(base?1:1+.8*Math.min(1,s.brake)):s.packed==null?1:1.17-.58*pack;
    const curve=board?[-fade,-lipWidth,-waist,waist,lipWidth,fade]:[-.13,-.084,-.044,.029,.075,.128];
    const dy=[.002,.019,.008,.007,.021,.002];
    // Freeze the same drift sampled by the rider into each new cross-section.
    // The mesh and the archived impression both use this row's depth.
    const loose=loosePowder(pack);
    const driftScale=s.packed!=null&&loose>0?1+loose*(powderFactor(s.x,-s.d)-1):1;
    const paint=new Float32Array(width*4);
    for(let i=0;i<width;i++){
      const edge=i===0||i===width-1;
      const tint=s.packed==null?palettes[2][i]:trailTint.copy(palettes[0][i]).lerp(palettes[1][i],pack);
      tint.toArray(paint,i*4);
      paint[i*4+3]=s.packed==null?.496:edge?.16*(1-.56*pack):T.MathUtils.lerp(.502,.1892,pack);
      // Outside the short deformation patch, the strip carries the groove.
      // Vary the compressed floor gently, keeping the lip highlights intact.
      if(i===2||i===3)paint[i*4+3]*=1+.65*(driftScale-1);
    }
    // Throw a berm on the loaded side of the groove. In a turn the
    // outside ski carries more pressure. A board cuts with the uphill
    // edge. Freeze relief in the track row at the moment of contact.
    const steer=Math.min(1,s.v/8)*s.edge;
    const pressure=Math.min(1,.36*Math.abs(steer)+.42*s.brake+.87*s.landing);
    // Lateral snow throw needs a resolved ski or board contact.
    const looseEdge=s.bases?.length?(1-.86*pack)*Math.min(1,s.v/5):0;
    const drift=.58*pocket(s.x*.71,-s.d*.71)+.42*pocket(s.x*1.8,-s.d*1.8);
    const depth=[];
    const tracksXZ=tracks.map(({side})=>{
      const load=pressure-(board?0:.31*side*steer);
      const clump=.6*drift+.4*pocket(s.x*2.9+side*47,-s.d*2.9);
      depth.push((.015+.021*Math.max(0,load))*(1-.94*pack)*(1+.22*clump*looseEdge)*driftScale);
      return curve.flatMap((offset,i)=>{
        const outer=board?-Math.sign(offset)*steer:0;
        const relief=s.packed==null?0:load+.41*outer;
        // Hold both running edges in place. The loaded outside bank
        // spreads downwind, while the inside ski stays clear of it.
        const sign=i<3?-1:1;
        const push=Math.min(1,Math.max(0,-sign*steer)+.28*s.brake+.24*s.landing);
        const outside=board||sign===side;
        const spill=outside?looseEdge*(.12+push)*Math.max(.04,.68+1.06*clump)*1.0:0;
        const rim=i===1||i===4,floor=i===2||i===3;
        const shift=floor?0:sign*size*spill*(rim?.044:.107);
        const jitter=random();
        const w=shift+(board?offset*band+Math.sign(offset)*sweep+(i===0||i===5?(jitter-.5)*.008:0)
          :side*(s.halfTrack??.154)+offset*size*band*(.815+.09*clump+.058*relief));
        const x=s.x+w*c,z=-s.d+w*d;
        const lip=rim&&s.packed!=null?.029-.041*pack:0;
        // Leave the compressed base above the terrain depth buffer.
        const clearance=base&&floor?.010:0;
        const lift=clearance+(rim?.031*spill:0)+(rim?.025:floor?-.007:0)*relief*(1-.94*pack);
        // Raise the displaced lip with deeper cuts. Preserve the original
        // clearance at the groove floor to avoid depth-buffer clipping.
        const bankScale=rim?driftScale:1;
        return [x,height(x,z)+dy[i]+lip*bankScale+lift*bankScale+.005+random()*.008,z];
      });
    });
    const distance=s.travel??s.d;
    const row={tracksXZ,depth,paint,distance,pack,sweep,x:s.x,z:-s.d,skip:!!(s.air||s.fall||s.sport==='flight')};
    const bare=contact&&!contact.snow(row.x,row.z);
    if(bare)row.skip=true;
    return {row,base,bare,loose};
  }
  function upload(attribute,length){
    if(!length)return;
    length=Math.max(length,attribute.updateRanges[0]?.count??0);
    attribute.clearUpdateRanges();
    attribute.addUpdateRange(0,length);
    attribute.needsUpdate=true;
  }
  function drawTracks(live,s){
    const compression=deform?.(live,s,archive);
    prints?.update(compression);scratches?.update(compression);
    used.fill(0);dirty.fill(0);
    for(let j=pinned;j<live.length-1;j++){
      const id=live[j].trackSlot;
      if(id!==undefined)used[id]=1;
    }
    let n=0,changed=false,available=pinned,previous=0;
    for(let j=0;j<live.length;j++){
      const h=live[j];
      let slot=j;
      if(j>=pinned){
        if(j===live.length-1){slot=rows-1;h.trackSlot=undefined;}
        else if(h.trackSlot!==undefined)slot=h.trackSlot;
        else{
          while(used[available])available++;
          slot=h.trackSlot=available++;
        }
      }
      if(j<pinned)h.trackSlot=undefined;
      const moving=compression&&Math.abs(h.x-s.x)<3.5&&Math.abs(h.z+s.d)<3.5;
      if(moving||settled[slot]!==h){
        const offset=slot*width;
        color.array.set(h.paint,offset*4);
        for(let side=0;side<(s.sport==='board'?1:2);side++){
          const p=h.tracksXZ[side],xyz=tracks[side].position.array;
          xyz.set(p,offset*3);
          if(moving)for(let i=0;i<width;i++){
            xyz[(offset+i)*3+1]-=compression(p[i*3],p[i*3+2]);
          }
        }
        dirty[slot]=1;
        settled[slot]=moving?null:h;
      }
      // Indices keep the same triangle order, even across reused slots.
      if(j&&!h.skip&&!live[j-1].skip&&!live[j-1].cut&&live[j-1].distance-h.distance<5){
        const index=links.array;
        if(index[n]===previous*width&&index[n+2]===slot*width+1)n+=(width-1)*6;
        else{
          changed=true;
          for(let i=1;i<width;i++){
            const a=previous*width+i,b=slot*width+i;
            index[n++]=a-1;index[n++]=a;index[n++]=b;
            index[n++]=b;index[n++]=b-1;index[n++]=a-1;
          }
        }
      }
      previous=slot;
    }
    if(changed)upload(links,n);
    changedRows(color);
    tracks.forEach(({geo,position},side)=>{
      if(side&&s.sport==='board'){geo.setDrawRange(0,0);return}
      geo.setDrawRange(0,n);
      changedRows(position);
    });
  }

  // Only mark the snow between the bindings and the summit. No spray,
  // random state changes or entries in the live history while in the menu.
  function approach(s){
    const live=[],length=s.approachLength;
    if(length>0&&!s.air){
      const sample={...s,bases:null};
      const dx=Math.sin(s.yaw),dz=Math.cos(s.yaw);
      const steps=Math.ceil(length/.125);
      for(let i=0;i<=steps;i++){
        const back=length*i/steps;
        sample.x=s.x+back*dx;
        sample.d=s.d-back*dz;
        sample.travel=-back;
        const {row,bare}=section(sample,()=>.5);
        if(bare)break;
        const fade=T.MathUtils.smoothstep(back,0,.35)*T.MathUtils.smoothstep(length-back,0,.26);
        for(let j=0;j<width;j++){
          const rim=j===1||j===4,base=j===2||j===3;
          // The track shader reads green as relief. Flatten the lips
          // of these settled tracks so they don't hide the cut floor.
          row.paint[4*j+1]=base?.18:.8;
          row.paint[4*j+3]=fade*(base?.68:rim?.32:0);
          for(const strip of row.tracksXZ){
            const k=3*j;
            strip[k+1]=height(strip[k],strip[k+2])+(rim?.016:.009);
          }
        }
        live.push(row);
      }
    }
    drawTracks(live,s);
  }
  let previewSport;
  return s=>{
    if(s.preview&&previewSport===s.sport)return;
    if(s.preview||previewSport||!s.t||s.t<history[0]?.t||s.sport!==history[0]?.sport){
      history.length=path.length=archive.length=recent=0;
      settled.fill(null);
      prints?.clear();scratches?.clear();
      for(const pole of poles){pole.down=pole.stamped=false;pole.puff=pole.last=null}
    }
    previewSport=s.preview?s.sport:undefined;
    if(s.preview){
      cloud.instanceCount=0;
      approach(s);
      return;
    }
    if(cloud.instanceCount>count)data.array.fill(0,count*3);
    const waiting=s.sport==='speed'&&s.launched===false;
    cloud.instanceCount=s.sport==='flight'||waiting?0:count;
    if(!cloud.instanceCount){
      deform?.(path,s,archive);
      for(const {geo} of tracks)geo.setDrawRange(0,0);
      return;
    }
    if(!history.length||history[0].t<s.t){
      const {row,base,bare,loose}=section(s,random);
      const {pack}=row;
      const {fall,poleTips,bases,...sample}=s;
      sample.cuts=wake(s);
      sample.roll=edgeRoll(s,height,contact);
      sample.sinYaw=Math.sin(s.yaw);
      sample.sinAngle=s.travel==null?0:sample.sinYaw;
      sample.cosAngle=s.travel==null?1:Math.cos(s.yaw);
      sample.dx=Math.sin(s.course??-s.yaw);
      sample.dz=-Math.cos(s.course??-s.yaw);
      // The newest strip follows the bindings every frame. Freeze a row
      // every half metre and on either side of a contact transition.
      // Keep broad board triangles short over uneven terrain.
      const spacing=base?.32:.5;
      if(path.length>1&&!path[0].cut&&path[0].skip===row.skip&&path[1].skip===row.skip&&path[0].distance-path[1].distance<spacing){
        row.cut=crossesBare(row,path[1]);
        path[0]=row;
      }else{
        row.cut=crossesBare(row,path[0]);
        path.unshift(row);
        recent++;
        while(recent>1&&row.distance-path[recent-1].distance>=40){
          const j=--recent;
          if(path[j+1]&&redundant(path[j+1],path[j],path[j-1])){
            // Merge two source intervals at most, regardless of frame rate.
            path[j+1].paired=true;
            path.splice(j,1);
          }
        }
      }
      // A slot is reused only after all 250 retained samples have expired.
      // Airborne samples have zero opacity and the speed flyer has no
      // pole bursts that would need a separate ground colour.
      if(light)sample.slot=s.sport==='speed'&&s.air?0:light.sample(s);
      if(contact)plant(s,sample.slot);
      // Give powder more volume around the boots and a little more lift.
      // Store both at emission so older spray survives a change of surface.
      const sizeScale=s.packed==null?1:1.18-.36*pack+.046*loose;
      const loft=s.packed==null?1:1.18-.36*pack+.022*loose;
      history.unshift({...sample,bare,sizeScale,loft,crashing:!!fall,y:height(s.x,-s.d)});
      if(history.length>250)history.pop();
    }
    // Keep two slots available for the current equipment contact.
    while(path.length>rows-(s.bases?.length?2:0)){
      const expired=path.pop();
      if(deform){
        archive.unshift(impression(expired,s.sport==='board'));
        if(archive.length>1024)archive.pop();
      }
    }
    recent=Math.min(recent,path.length);
    const live=trackFront(path,s,s.bases,height,contact);
    drawTracks(live,s);
    let k=0;
    for(let j=0;j<=110;j++){
      while(k+1<history.length&&history[k].t>s.t-j*.01)k++;
      samples[j]=history[k];
    }
    // Finish the takeoff plume before skipping the particle buffers.
    // Keep recording history and tracks above for the next touchdown.
    if(s.sport==='speed'&&samples.every(h=>h.air)){
      cloud.instanceCount=0;
      return;
    }
    const elapsed=s.t-history.at(-1).t+.018;
    for(let i=0;i<count;i++){
      const seed=seeds[i],f=(s.t+seed[0])%1,h=samples[Math.floor(f*100)];
      const b=seed[1],c=seed[2],d=seed[3],e=seed[4];
      // Reuse a share of the existing chip budget for the dense side roll.
      if(i>=1490&&h.roll&&f<.32&&f<=elapsed){
        rollSnow(h.roll,h,i,f,b,c,d,e,center,data,source);
        continue;
      }
      if(s.edgeSpray&&h.cuts){
        if(f>elapsed)data.setXYZ(i,0,0,0);
        else eject(h.cuts,h,i,f,b,c,d,e,center,data,source);
        continue;
      }
      const force=Math.min(1.43,(.33+.75*Math.abs(h.edge)+.42*h.brake+.92*h.landing)*Math.min(1,h.v/8));
      const mist=i<890,side=e>.5?1:-1;
      if(source)source.setXY(i,h.slot??0,side<0?.125:.375);
      const drag=1-Math.exp(-1.75*f);
      // A snowplow sheds powder out past its tails. Split the plume so
      // the skis stay visible through the spray in the chase camera.
      const spread=(h.halfTrack??.154*(h.visualScale??1))-.154;
      // On touchdown the skis push snow outwards. Keep the centre of
      // the wake readable even in shadow without reducing the spray count.
      const fan=h.sport==='board'?.38*Math.min(1,h.brake):.21*h.landing;
      const fluff=h.sizeScale;
      // Snow from the loaded edge leaves in a fan. The fine cloud
      // follows the edge while heavier fragments settle sooner.
      const load=Math.min(1,Math.abs(h.edge)+.58*h.brake+.7*h.landing);
      const outside=Math.min(1,Math.max(0,-side*h.edge));
      const plume=mist?load*loosePowder(h.packed??1):0;
      // As the fine cloud expands, spread the same snow over more area.
      const expansion=1+.48*plume*drag;
      const lateral=side*(.145+spread+fan*b+drag*(b*(1.54+.52*(1-(h.packed??1)))*force*fluff+spread*5))-h.edge*1.36*drag+side*plume*drag*(.28+outside*.44)*b;
      const x=h.x+lateral*h.cosAngle+(light?.16:-.22)*h.sinYaw;
      const y=h.y+.031+f*(1.37+c*3.14)*force*h.loft*(1-.035*plume+.04*outside+.08*h.landing)-f*f*(mist?3.43:5.28);
      // Larger crystals and the trailing mist settle into a low roll.
      const settling=mist?Math.max(0,Math.min(1,(f-.36)*6)):0;
      // Turbulence rolls off below the knee. A few heavy grains pass
      // through the plume. Keep the crest clear of the rider's back.
      const rise=Math.max(0,y-h.y-.44);
      const rolling=y-settling*.52*Math.max(0,y-h.y-.14)
        -(mist?rise*rise/(rise+.32):0);
      center.setXYZ(i,x-f*d*3.88*h.sinAngle,rolling,-h.d+.16*h.cosAngle-lateral*h.sinAngle-f*d*3.88*h.cosAngle);
      const size=mist?(.22+f*1.47)*(.49+d*.55)*expansion:.006+.021*d*d;
      data.setXYZ(i,size*fluff,h.air||h.bare||f>s.t?0:(mist?(.343-spread*1.18)/(expansion*expansion):1)*force*fluff*(mist&&h.crashing?.62:1)*(1-f)**2.15,mist?2.12:.45);
    }
    scatter(s.t);
    // The vertex shader clips zero-alpha particles. Keep just the live
    // ones in the submitted prefix, in their original blending order.
    if(uv&&s.edgeSpray){
      const origins=center.array,params=data.array,light=uv.array;
      let next=0;
      for(let i=0;i<cloud.instanceCount;i++){
        const j=i*3;
        if(params[j+1]<=0)continue;
        if(next!==i){
          const k=next*3;
          origins[k]=origins[j];origins[k+1]=origins[j+1];origins[k+2]=origins[j+2];
          params[k]=params[j];params[k+1]=params[j+1];params[k+2]=params[j+2];
          light[next*2]=light[i*2];light[next*2+1]=light[i*2+1];
        }
        next++;
      }
      cloud.instanceCount=next;
    }
    const active=cloud.instanceCount;
    upload(center,active*3);
    upload(data,active*3);
    if(uv)upload(uv,active*2);
  };
}
