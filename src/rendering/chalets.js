import {glassField,reflectedAlps,riderGlass} from './glass.js';
import {snowBanks} from './drifts.js';
import {chaletLight} from './chalet-light.js';
import {receiveSun} from './prop-shade.js';
import {stationSites,terminal} from './terminals.js';
import {roofSnow} from "./roof-snow.js";
import {contains} from '../world/footprint.js';
import {fadeDetail} from './detail.js';
import * as T from 'three';

const finish={plaster:'#c1ad98',wood:['#a95b31','#9e512e','#a25732'],
  shutters:['#4f5b42','#832e1e','#475561'],trim:0x874928,wear:1.38};

// Soft overlapping fields tile across the six bays. Keep this stream
// independent so changing the finish preserves the window reflections.
function patina(g){
  let seed=310;
  const rnd=()=>((seed=Math.imul(1664525,seed)+1013904223|0)>>>0)/4294967296;
  const {wear}=finish;
  const ease=t=>t*t*(3-2*t);
  function field(w,h){
    const n=1536/w,k=256/h;
    const v=Float32Array.from({length:n*(k+1)},()=>rnd()-.5);
    return (x,y)=>{
      const i=(x/w)|0,j=(y/h)|0,s=ease(x/w-i),t=ease(y/h-j);
      const a=j*n+i,b=j*n+(i+1)%n;
      return (1-t)*(v[a]*(1-s)+v[b]*s)+t*(v[a+n]*(1-s)+v[b+n]*s);
    };
  }
  const horizontal=field(64,4),broad=field(64,64),wash=field(16,32),chip=field(4,4),drip=field(4,64);
  function plaster(){
    const image=g.getImageData(0,0,1536,256),p=image.data;
    for(let y=0,i=0;y<256;y++)for(let x=0;x<1536;x++,i+=4){
      const b=broad(x,y),w=wash(x,y),c=chip(x,y),f=rnd()-.5;
      // Broad trowel strokes feather into the surrounding limewash.
      // Keep deeper wear local to the foot of the plaster.
      const tone=b*.88+w*.52+c*.41+f*.23;
      const worn=Math.max(0,-tone-.24)*ease(y/256)*wear*wear;
      const water=Math.max(0,drip(x,y)+w*.5-.1)*Math.max(0,1-y/145);
      const light=wear*(tone*23-28*water+f*3);
      p[i]+=light-worn*12;
      p[i+1]+=light-worn*19;
      p[i+2]+=light-worn*26;
    }
    g.putImageData(image,0,0);
  }
  function wood(r){
    const upright=r===3,span=upright?256:1536,width=upright?14:16;
    g.save();
    g.beginPath();g.rect(0,0,1536,256);g.clip();
    if(upright)g.transform(0,1,1,0,0,0);
    for(let y=0;y<(upright?1536:256);y+=width){
      const fade=g.createLinearGradient(0,y,0,y+width);
      fade.addColorStop(0,'#ffdaa600');fade.addColorStop(.28,'#ffe1b6');
      fade.addColorStop(1,'#a9a196');
      g.globalAlpha=wear*(.014+.12*rnd());
      g.fillStyle=fade;g.fillRect(0,y,span,width);
      for(let x=rnd()*110;x<span;x+=90+rnd()*210){
        const v=y+width*(.27+.46*rnd()),size=3+rnd()*5;
        for(const sign of [-1,1])for(let j=0;j<4;j++){
          const depth=1.2+j*.92;
          g.beginPath();g.moveTo(x-20-rnd()*50,v+sign*j*.75);
          g.bezierCurveTo(x-7,v,x-8,v+sign*depth,x,v+sign*depth);
          g.bezierCurveTo(x+8,v+sign*depth,x+7,v,x+19+rnd()*61,v+sign*(j+.2));
          g.globalAlpha=wear*(.09+.20*rnd());
          g.strokeStyle=j===1?'#f5c889':'#261b18';g.lineWidth=.5+.5*rnd();g.stroke();
        }
        g.beginPath();g.ellipse(x,v,size,.8+rnd(),0,0,Math.PI*2);
        g.fillStyle='#2b1915';g.globalAlpha=wear*.5;g.fill();
      }
    }
    g.restore();
  }
  // Narrow rivulets run down from sill corners and the lower ends of
  // shutter stiles. Pale lime residue catches the light beside them.
  function runoff(x,y,len){
    g.save();
    const trace=rnd();
    for(let j=0;j<5;j++){
      const a=x+rnd()*12-6,length=len*(.32+rnd()*.68)*(.42+.58*trace),w=1+rnd()*5;
      const color=j===1?'#fff6db':'#5e4130';
      const fade=g.createLinearGradient(0,y,0,y+length);
      fade.addColorStop(0,color);fade.addColorStop(1,color+'00');
      g.globalAlpha=wear*(.04+.11*rnd())*(.5+.66*trace);g.fillStyle=fade;
      g.beginPath();g.moveTo(a-w,y);g.lineTo(a+w,y);
      g.lineTo(a+w*.33,y+length*.63);g.lineTo(a-1,y+length);g.closePath();g.fill();
    }
    g.restore();
  }
  // Shared undulating mortar joints keep adjacent courses fitted.
  const seam=(x,y)=>y+(y===0||y===256?0:
    3*Math.sin(4*x*Math.PI/768+y)+1.5*Math.cos(10*x*Math.PI/768-y)+.8*Math.sin(34*x*Math.PI/768+y));
  function stone(x,y,w,tone){
    const initial=seed;
    g.save();
    const depth=1+2*rnd(),corner=1+3.2*rnd();
    const face=g.createLinearGradient(x,y,x+6,y+30);
    const warm=8*rnd(),color=d=>'rgb('+(tone+d+warm)+','+(tone+d)+','+(tone+d-warm)+')';
    face.addColorStop(0,color(13));face.addColorStop(.51,color(0));face.addColorStop(1,color(-10));
    g.beginPath();
    for(let i=0;i<=8;i++){
      const a=x+corner+i*(w-2*corner)/8;
      g.lineTo(a,seam(a,y)+rnd()*2);
    }
    g.lineTo(x+w-1,seam(x+w,y)+corner);
    g.lineTo(x+w-depth,y+14);
    g.lineTo(x+w-1,seam(x+w,y+32)-2*corner);
    for(let i=8;i>=0;i--){
      const a=x+corner+i*(w-2*corner)/8;
      g.lineTo(a,seam(a,y+32)-1-rnd()*2);
    }
    g.lineTo(x+.5,seam(x,y+32)-2*corner);
    g.lineTo(x+depth,y+15);
    g.lineTo(x+.3,seam(x,y)+corner);
    g.closePath();g.fillStyle=face;g.fill();g.clip();
    // A few soft mineral faces, flecks and broken highlights.
    for(let i=0;i<25;i++){
      const a=x+w*rnd(),b=y+32*rnd(),size=3+rnd()*11;
      g.beginPath();g.moveTo(a-size,b);g.lineTo(a,b-5*rnd());
      g.lineTo(a+size,b-3);g.lineTo(a+size*.4,b+2+rnd()*5);
      g.fillStyle=rnd()<.5?'#f7e6c60e':'#2b232218';g.fill();
    }
    g.beginPath();
    for(let i=0;i<=7;i++){
      const a=x+corner+i*(w-2*corner)/7;
      g.lineTo(a,seam(a,y)+rnd()*2+1);
    }
    g.strokeStyle='#f8dfbf55';g.lineWidth=.7+rnd();g.stroke();g.restore();
    // Repaint the clipped portion across the wrap with identical flecks.
    if(x<0){
      seed=initial;
      stone(x+1536,y,w,tone);
    }
  }
  // Long silvered patches follow the lay of the grain. Keep the
  // warm heartwood visible where the exposed fibres have checked.
  function silver(r){
    const image=g.getImageData(0,r*256,1536,256),p=image.data;
    for(let y=0,i=0;y<256;y++)for(let x=0;x<1536;x++,i+=4){
      const u=r===3?x:y;
      const stain=broad(x,y)+.55*wash(x,y);
      const fibre=r===3?drip(x,y):horizontal(x,y);
      const salt=Math.max(0,stain+.58*fibre-.06)*.74;
      const light=20*stain+13*fibre-9*Math.max(0,1-(u%(r===3?14:16))*.28);
      p[i]+=light+salt*30;
      p[i+1]+=light+salt*52;
      p[i+2]+=light+salt*64;
    }
    g.putImageData(image,0,r*256);
  }
  return {plaster,wood,runoff,stone,silver};
}

// One repeating atlas. A bay spans about three metres. The rows contain
// roughcast, two timber finishes, plain gable boards and stone foundations.
function facade(){
  const canvas=document.createElement('canvas');
  canvas.width=1536;canvas.height=1536;
  const g=canvas.getContext('2d');
  const age=patina(g);
  let seed=984;
  const rand=()=>((seed=Math.imul(1664525,seed)+1013904223|0)>>>0)/4294967296;
  function fill(c,x,y,w,h){g.fillStyle=c;g.fillRect(x,y,w,h)}
  for(let r=0;r<6;r++){
    g.setTransform(1,0,0,1,0,256*r);
    fill([finish.plaster,...finish.wood,'#776d65','#36414a'][r],0,0,1536,256);
    if(r===5){
      // Continuous curtain wall for the glazed control room.
      for(let x=0;x<1536;x+=128){
        const glass=g.createLinearGradient(0,26,0,207);
        glass.addColorStop(0,'#263442');glass.addColorStop(.51,'#8ea8bc');
        glass.addColorStop(.54,'#526579');glass.addColorStop(1,'#1a232b');
        fill(glass,x+4,35,120,167);
        fill('#d2e3e88a',x+6,36,2,165);
        fill('#121a23',x+4,70,120,6);
        for(let j=0;j<120;j++){
          const y=114+13*Math.sin((j+x)/82)+5*Math.cos(j/17)+rand()*7;
          fill('#132034af',x+4+j,y,1,202-y);
        }
        rand(); // preserve the next bay's horizon profile
      }
      fill('#111924',0,205,1536,8);
      continue;
    }
    if(r===3){
      for(let x=0;x<1536;x+=14){
        fill('rgba(21,9,8,'+rand()*.46+')',x,0,14,256);
        fill('#2712199e',x,0,1.6,256);fill('#ffdfa64a',x+2,0,1,256);
      }
    }else if(r>0){
      for(let y=0;y<256;y+=16){
        fill('rgba(25,15,15,'+rand()*.3+')',0,y,1536,16);
        fill('#382622a6',0,y,1536,2);fill('#ffe5be40',0,y+2,1536,1);
        if(r===4)for(let x=rand()*40;x<1536;x+=33+rand()*33)
          fill('#392f2e90',x,y,2,16);
      }
    }
    for(let i=0;i<7000;i++)
      fill(rand()<.5?'#19121b0b':'#ffffff10',rand()*1536,rand()*256,r===0?2:2+rand()*36,1.5);
    if(r===4){
      // Staggered courses with a light broken edge over darker mortar.
      fill('#544e47',0,0,1536,256);
      // Fit each row to the circumference. The last block wraps around
      // to the left, eliminating a full-height cut through the masonry.
      for(let y=0;y<256;y+=32){
        const start=-rand()*44;
        let x=start;
        const blocks=[];
        while(x<1536){
          const w=34+rand()*58;
          const tone=84+rand()*40;
          blocks.push({x,w,tone});
          // Keep the glass row on its original random stream.
          for(let j=0;j<90*4;j++)rand();
          x+=w;
        }
        const scale=1536/(x-start);
        for(const b of blocks)age.stone(b.x*scale,y,b.w*scale,b.tone);
      }
    }else if(r>0){
      for(let j=0;j<5200;j++){
        const x=rand()*1536,y=rand()*256;
        const w=15+rand()*74;
        fill(rand()<.5?'#150a0822':'#ffe4b61f',x,y,r===3?.8:w,r===3?w:.8);
        if(j%47===0){
          g.beginPath();g.ellipse(x,y,6,1.7,r===3?Math.PI/2:0,0,Math.PI*2);
          g.fillStyle='#21161488';g.fill();
        }
      }
    }
    if(!r)age.plaster();
    else if(r<4){age.wood(r);age.silver(r)}
    if(r<3)for(let i=0;i<6;i++){
      g.save();g.translate(i*256,0);
      const wide=i===1||i===4,curtain=i%3!==2;
      if(wide){g.translate(-77,0);g.scale(1.6,1)}
      for(const x of [73,182])age.runoff(x,172,83);
      if(!wide)for(const x of [32,222])age.runoff(x,159,56);
      // The leaves stand away from the wall. Keep their soft contact
      // tones on the plaster so a second set never shows at a grazing angle.
      if(!wide)for(const x of [30,179]){
        for(let k=0;k<6;k++)fill('#170e1712',x-5+2*k,43+2*k,56-4*k,132-4*k);
        const shadow=g.createLinearGradient(x,0,x+47,0);
        shadow.addColorStop(x<128?0:1,'#1b152000');
        shadow.addColorStop(x<128?1:0,'#100d175e');
        fill(shadow,x,48,47,118);
      }
      fill('#402a22',77,44,102,126);fill('#f4d8aa',82,49,92,116);
      fill('#292229',86,53,84,109);
      // Paint all rooms unlit. A shader adds lamps at twilight.
      // Tint the room behind the pane. Keep the reflection separate
      // so it can move across curtains, reveals and the pendant light.
      const glass=g.createLinearGradient(0,56,0,156);
      glass.addColorStop(0,'#101823');
      glass.addColorStop(.49,'#263140');
      glass.addColorStop(1,'#131723');
      fill(glass,90,56,76,100);
      if((i+2*r)%6!==2)for(let j=0;j<76;j++)rand(); // preserve the station seed
      fill('#160e19a0',90,139-i,76,17+i);
      fill('#20152098',99+7*r,131-i,33,9);
      // A few books break up the straight edge of the lower shelf.
      for(let j=0;j<5;j++){
        const height=4+(7*i+3*j)%10;
        fill(j===2?'#854938bb':'#211c25b3',137+j*3,139-i-height,2.6,height);
      }
      if(curtain)for(const side of [-1,1]){
        g.save();g.translate(128+side*38,56);g.scale(-side,1);
        for(let j=0;j<7;j++){
          const fold=j%2?'#54494385':'#c2b2936b';
          g.fillStyle=fold;g.beginPath();g.moveTo(j*3,0);
          g.quadraticCurveTo(j*.7,65,j*1.9,100);
          g.lineTo(j*1.9+2,100);g.quadraticCurveTo(j*.7+2,65,j*3+3,0);g.fill();
        }
        g.restore();
      }
      if(wide)fill('#4d3328',90,124,76,3);
      fill('#39241d',125,54,6,106);if(i!==3)fill('#39241d',88,93,80,4);
      fill('#432b24',70,168,116,9);fill('#fff8ef',69,164,118,6);
      g.restore();
    }
  }
  const map=new T.CanvasTexture(canvas);
  map.colorSpace=T.SRGBColorSpace;map.wrapS=T.RepeatWrapping;map.anisotropy=4;
  return map;
}

// Mipmapped grain along the saw cut. Keep the relief and the colour in
// register. The last two channels hold isotropic limewash normal slopes.
function surfaceGrain(){
  let seed=819;
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223|0)>>>0)/4294967296;
  const field=Float32Array.from({length:256*256},()=>random()-.5);
  function noise(x,y,w,h){
    const u=x*w,v=y*h,i=Math.floor(u),j=Math.floor(v);
    const tx=u-i,ty=v-j,a=tx*tx*(3-2*tx),b=ty*ty*(3-2*ty);
    const p=i&(w-1),q=i+1&(w-1),r=(j&(h-1))*256,s=(j+1&(h-1))*256;
    return (1-b)*((1-a)*field[r+p]+a*field[r+q])+b*((1-a)*field[s+p]+a*field[s+q]);
  }
  const wood=new Float32Array(65536),lime=new Float32Array(65536);
  for(let i=0;i<65536;i++){
    const x=(i&255)/256,y=(i>>8)/256;
    const across=y+.062*noise(x,y,4,4)+.013*noise(x,y,8,16);
    const early=noise(x,across,4,32),fibre=noise(x,across,16,128);
    wood[i]=.45*early+.22*noise(x,across,8,64)+.45*fibre+.27*noise(x,across,4,8);
    lime[i]=noise(x,y,32,32)+.63*noise(x,y,64,64)+.4*field[i];
  }
  const data=new Uint8ClampedArray(4*65536);
  for(let i=0;i<65536;i++){
    const up=(i+256)&65535,down=(i-256)&65535;
    data[i*4]=128+181*wood[i];
    data[i*4+1]=128+230*(wood[down]-wood[up]);
    data[i*4+2]=128+205*(lime[(i&65280)|((i-1)&255)]-lime[(i&65280)|((i+1)&255)]);
    data[i*4+3]=128+205*(lime[down]-lime[up]);
  }
  const map=new T.DataTexture(new Uint8Array(data.buffer),256,256);
  map.wrapS=map.wrapT=T.RepeatWrapping;
  map.generateMipmaps=true;map.minFilter=T.LinearMipmapLinearFilter;
  map.magFilter=T.LinearFilter;map.anisotropy=4;map.needsUpdate=true;
  return map;
}

function surfaceFinish(shader,grain,code){
  shader.uniforms.surfaceGrain={value:grain};
  shader.fragmentShader='uniform highp sampler2D surfaceGrain;\n'+shader.fragmentShader
    .replace('#include <normal_fragment_maps>',code)
    // Keep shadow offsets, wall shelter and pane reflections on the flat face.
    .replace('#include <lights_fragment_end>','normal=nonPerturbedNormal;\n#include <lights_fragment_end>');
}

const wallNormal=`
  vec2 cell=6.*vMapUv;
  float row=5.-floor(cell.y);
  float detail=1.-smoothstep(22.,70.,length(vViewPosition));
  vec3 up=viewMatrix[1].xyz,across=cross(up,normal);
  vec2 grainUv=row==3.?cell.yx:cell;
  vec4 relief=texture2D(surfaceGrain,grainUv*vec2(row==0.||row==4.?2.:1.,2.))-.5;
  float course=row==3.?cell.x*(256./14.):cell.y*16.;
  float fade=1.-smoothstep(.08,.48,fwidth(course));
  // Avoid laying the grain of the wall across a window or its shutters.
  vec2 at=abs(fract(cell)-vec2(.5,.57));
  float clearPanel=row>=3.?1.:smoothstep(-.018,.018,max(at.x-.4,at.y-.274));
  if(row==0.||row==4.){
    roughnessFactor=.91-.09*relief.r;
    normal=normalize(normal+detail*clearPanel*.61*(across*relief.b+up*relief.a));
  }else if(row<4.){
    vec3 axis=row==3.?across:up;
    float board=fract(course+(row==3.?-.07:.06))-.5;
    float mould=board*board*board*fade;
    normal=normalize(normal+axis*detail*clearPanel*(3.8*mould+.33*relief.g));
    roughnessFactor=.72+relief.r*.24;
    diffuseColor.rgb*=1.+((row==3.?-.09:.24)+.95*relief.r)*detail*clearPanel;
  }
  roughnessFactor-=.13*(1.-smoothstep(.05,.52,offsets.z));
  // Save the grain normal before shelter and window lighting switch back
  // to the flat wall. The standard specular term already receives shadows.
  vec3 finishNormal=normal;
  float wetWall=0.;
  if(bay.x>=0. && row>=1. && row<=4.){
    bool stone=row==4.;
    float coverage=stone ? .66+.34*(1.-smoothstep(.15,1.8,offsets.z))+.38*relief.b
                         : clearPanel*(.84-.87*relief.r);
    wetWall=(stone?edStoneWet:edWoodWet)*saturate(coverage)*(1.-smoothstep(45.,96.,length(vViewPosition)));
    roughnessFactor=max(.31,roughnessFactor-(stone?.65:.47)*wetWall/(.48+wetWall));
    diffuseColor.rgb*=1.-wetWall*(stone?.26:.18);
  }
`;

// 0 glass, .25 smooth paint, .5 porch bulb. 1 timber. 2 painted metal. 3 masonry.
const trimFinish=new Map([
  [0xf1f5ff,5],[0x1b1f28,.25],[0xffbc61,.5],
  ...[0xe1ad6e,0x29303c,0x455974,0x657991,0xeda969,0xd4995e,
    0x425869,0xc09869].map(c=>[c,0]),
  ...[0x4b4a4a,0x575657,0xc79646,0x33323b,0x34424e,0x323e49,0x222d36,0x212d35,
    0x8e9aa3,0x515b62,0x53616b].map(c=>[c,2]),
  ...finish.shutters.map(c=>[parseInt(c.slice(1),16),4]),
  ...[0x846c58,0x695e59,0x76685a,0x8c8277].map(c=>[c,3])
]);

// The longest axis of each beam carries the grain. Use face-local metres
// to keep fibres and rounded edges the same width on long and short pieces.
const joinery='varying vec4 cut; varying vec3 along; varying vec4 partKind;\n';
const beamVertex=`
  #include <normal_vertex>
  vec3 dims=vec3(length(im[0]),length(im[1]),length(im[2]));
  vec3 axis=dims.x>=dims.y && dims.x>=dims.z?vec3(1,0,0):
            dims.y>=dims.z?vec3(0,1,0):vec3(0,0,1);
  float endCut=abs(dot(axis,normal));
  if(endCut>.5)axis=axis.yzx;
  vec3 side=cross(normal,axis);
  cut=vec4(dot(axis,position*dims),dot(side,position*dims),
           .5*dot(abs(axis),dims),.5*dot(abs(side),dims));
  along=normalize(normalMatrix*im*axis);
  float seed=fract(dot(instanceMatrix[3].xyz,vec3(.31,.77,.49)));
  float kind=wallOffset.y;
  // A negative material ID marks exposed fascia and gutter pieces.
  partKind=vec4(abs(kind),endCut,seed,float(kind<0.));
`;
const trimNormal=`
  float detail=1.-smoothstep(18.,64.,length(vViewPosition));
  vec3 side=cross(normal,along);
  vec4 fibre=texture2D(surfaceGrain,cut.xy*vec2(.64,1.6)+partKind.z)-.5;
  vec2 edge=max(cut.zw-abs(cut.xy),0.);
  vec2 pixel=fwidth(cut.xy);
  vec2 bevel=sign(cut.xy)*(1.-smoothstep(vec2(0.),.012+pixel,edge))*
      (.012/(.012+pixel));
  vec2 tilt=.62*bevel;
  if(partKind.x>4.5){
    // Snow accumulated against the wall is thinner at the tip.
    // Ease the bevel into a round crest and cool the underside.
    float top=max(0.,dot(normal,viewMatrix[1].xyz));
    diffuseColor.rgb*=mix(vec3(.52,.55,.60),vec3(.88,.90,.92),top)+detail*fibre.r*.34;
    tilt+=.37*bevel+.24*fibre.ba;
    roughnessFactor=.88;
  }else if(partKind.x>3.5){
    // Projecting shutters use the long axis of each leaf. Filter the
    // louvers and strap hinges before their spacing drops below a pixel.
    float pitch=.072;
    float freq=(cut.x+cut.z)/pitch;
    float board=fract(freq);
    float reveal=1.-smoothstep(.15,.63,pixel.x/pitch);
    float inside=smoothstep(.041,.06,edge.y)*smoothstep(.062,.085,edge.x);
    float louver=inside*reveal;
    float strap=1.-smoothstep(.018,.029+pixel.x,abs(edge.x-.113));
    strap*=1.-smoothstep(.02,.14,pixel.x);
    diffuseColor.rgb*=.77+fibre.r*.35+.21*partKind.z
        +louver*(-.72+.96*smoothstep(.03,.26,board)-.25*smoothstep(.5,.98,board));
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.023,.021,.02),strap);
    tilt.x-=louver*.33;
    roughnessFactor=.65;
  }else if(partKind.x>2.5){
    roughnessFactor=.91;
    tilt+=.44*fibre.ba;
    diffuseColor.rgb*=1.+detail*(.48*fibre.a+.25*fibre.r);
  }else if(partKind.x>1.5){
    roughnessFactor=.47;
    tilt+=.29*cut.xy/max(cut.zw,.01)*step(cut.zw,vec2(.085));
  }else if(partKind.x>.5){
    float growth=1.-.54*partKind.y;
    float split=fibre.r*growth;
    diffuseColor.rgb*=1.+detail*(1.86*split+vec3(.13,.27,.36)*max(0.,fibre.r));
    roughnessFactor=.69+.36*split+.08*partKind.y;
    tilt.y+=.42*growth*fibre.g;
  }else{
    roughnessFactor=.91;
  }
  normal=normalize(normal+detail*(along*tilt.x+side*tilt.y));
  float wetEdge=edRoofWet*partKind.w*detail;
  roughnessFactor=mix(roughnessFactor,.31,.85*min(1.,wetEdge));
  diffuseColor.rgb*=1.-.16*wetEdge;
  vec3 edgeNormal=normal;
`;

// Pack the 12 m tree grid and the snow elevation below it together.
// High and low bytes interpolate linearly, including across carries.
function reflectionField(land){
  const data=new Uint8Array(500*500*4);
  for(let i=0;i<250000;i++){
    const h=Math.round((land.height(12*(i%500)+6,12*Math.floor(i/500)+6)+1024)*8);
    data[4*i]=h>>8;data[4*i+1]=h&255;
    data[4*i+2]=(land.trees[i]?.h??0)*7;
  }
  const map=new T.DataTexture(data,500,500);
  map.magFilter=map.minFilter=T.LinearFilter;
  map.needsUpdate=true;
  return map;
}

// Use the same landscape and animated athlete on the atlas and the
// smaller pieces of glass in doors, cellars, gables and ticket booths.
const valleyShader=`
uniform vec3 solar;
uniform float clearSky,edGlass;
uniform highp sampler2D valley;
// Bring up lamps between sunset and roughly four degrees below the horizon.
float lampLight(){return 1.-smoothstep(-.073,0.,solar.y);}
vec3 valleyGlass(vec3 origin,vec3 ray){
  float shine=clamp(dot(ray,solar),0.,1.);
  vec3 environment;
  vec3 skyTint=mix(vec3(.86,.47,.33),vec3(.42,.705,1.),clearSky);
  environment=mix(skyTint,vec3(.026,.20,.62),smoothstep(.01,.48,ray.y));
  environment+=vec3(2.3,1.6,.95)*pow(shine,210.)*smoothstep(.0,.05,solar.y);
  // Nearby powder reflects a bright upper band. Lower rays
  // meet cooler shaded snow near the foot of the wall.
  vec3 snow=mix(vec3(.36,.43,.64),vec3(.94,.83,.79),clearSky);
  snow=mix(snow,vec3(.26,.36,.59),1.-smoothstep(-.19,.08,ray.y));
  // Walk backwards down the reflected ray in geometric steps.
  // Feather ridges in angular space to avoid sparkling peaks.
  float dist=2304.;
  for(int i=0;i<8;i++){
    vec3 p=origin+ray*dist;
    vec3 h=textureLod(valley,p.xz/6000.,0.).rgb;
    float ground=dot(h.rg,vec2(8160.,31.875))-1024.;
    float gap=p.y-ground;
    float blur=.27+.0045*dist;
    float density=smoothstep(.0,.44,h.b);
    float tip=abs(fract((p.x+p.z*.61)/7.2)-.5);
    float canopy=density*(1.-smoothstep(-blur,blur,gap-33.*h.b*(1.-1.2*tip)));
    vec3 slope=mix(snow,vec3(.048,.079,.114),.84*canopy);
    slope=mix(slope,vec3(.095,.16,.25),smoothstep(32.,1600.,dist));
    environment=mix(environment,slope,max(canopy,1.-smoothstep(-blur,blur,gap)));
    dist*=.5;
  }
  return environment*(.32+.68*smoothstep(-.09,.12,solar.y));
}
`;

// Project a short penumbra down the wall from the actual overhang and
// balcony heights. Ambient shelter remains on the shaded side of a chalet.
function exterior(sky,valley,grain,strip){
  const mat=new T.MeshStandardMaterial({roughness:.78,map:facade(),vertexColors:true,side:T.DoubleSide});
  mat.onBeforeCompile=shader=>{
    shader.uniforms.edStationFinish=sky.edStationFinish;
    shader.uniforms.edBaseWet=sky.edBaseWet;
    shader.uniforms.edWoodWet=sky.edWoodWet;
    shader.uniforms.edStoneWet=sky.edStoneWet;
    shader.uniforms.solar=sky.sun;
    shader.uniforms.shelterField=sky.skyLoss;
    shader.uniforms.clearSky=sky.noon;
    shader.uniforms.alpineStrip={value:strip.tex};shader.uniforms.stripCount={value:strip.rows};
    shader.uniforms.edGlass=sky.edGlass;shader.uniforms.edWall=sky.edWall;shader.uniforms.valley={value:valley};
    surfaceFinish(shader,grain,wallNormal);
    shader.vertexShader='attribute vec3 shelter; attribute vec4 baySize; varying vec4 bay; varying vec3 offsets;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>','#include <begin_vertex>\n offsets=shelter; bay=baySize;');
    shader.fragmentShader=reflectedAlps+valleyShader+riderGlass(shader,sky)+'uniform float edWall,edStationFinish,edBaseWet,edWoodWet,edStoneWet; uniform highp sampler2D shelterField; varying vec4 bay; varying vec3 offsets;\n'+shader.fragmentShader.replace(
      '#include <opaque_fragment>',`
      // Wall shelter
      float facing=dot(normal,mat3(viewMatrix)*solar);
      float slope=max(0.,solar.y)/max(.22,facing);
      float roof=offsets.x-.24-.72*slope;
      float deck=offsets.y-.18-1.07*slope;
      float below=smoothstep(-.08,.04,offsets.y);
      float blocked=max(1.-smoothstep(-.06,.12,roof),below*(1.-smoothstep(-.08,.15,deck)));
      // Projected solid angle of a long horizontal shelf. A balcony
      // hides the eave above it, so use the larger of the two losses.
      vec2 gap=max(offsets.xy-vec2(.32,.25),0.)/vec2(.605,1.06);
      vec2 loss=.5*(1.-gap*inversesqrt(1.+gap*gap));
      float overhead=max(loss.x,below*loss.y);
      float base=1.-smoothstep(-.12,.54,offsets.z);
      float near=1.-smoothstep(64.,96.,length(vViewPosition));
      // A plate also spans the plaster below a sloping gable.
      float plate=max(0.,abs(bay.z)-.075)/.14;
      overhead=max(overhead,.5*(1.-plate*inversesqrt(1.+plate*plate)));
      float frame=0.;
      if(near>0. && bay.x>0.){
        // Match the timber boxes below. The vertical UV skips one
        // percent at each edge to keep neighbouring atlas rows out.
        vec2 grid=6.*vMapUv;
        float wide=1.-abs(mod(floor(grid.x),3.)-1.);
        float halfPane=bay.x*mix(.199,.318,wide);
        float sill=bay.x*mix(.245,.36,wide);
        float x=(fract(grid.x)-.5)*bay.x;
        float y=((fract(grid.y)-.01)/.98-.348)*bay.y;
        float high=.49*bay.y;
        // The head, sill and jamb occupy different parts of the
        // hemisphere. Taper each strip at the ends of the timber.
        vec3 d=max(vec3(abs(high-y)-.0525,max(y-.045,-y-.15),
                        abs(abs(x)-halfPane)-.039),0.)/vec3(.15,.215,.119);
        vec3 trim=.5*(1.-d*inversesqrt(1.+d*d));
        trim*=1.-smoothstep(vec3(-.08),vec3(.12),vec3(abs(x)-halfPane-.095,
                     abs(x)-sill,abs(y-.5*high)-.5*high));
        overhead=max(overhead,trim.x);
        frame=trim.y+trim.z*(1.-trim.y);
        // Project only the direct component behind the window trim.
        // Combine with the main eave mask before attenuating sunlight.
        vec3 outward=normal*mat3(viewMatrix);
        float across=clamp(dot(solar.xz,vec2(outward.z,-outward.x))/max(.22,facing),-1.8,1.8);
        float u=x+.115*across;
        float v=y+.115*slope;
        float ledge=(1.-smoothstep(.065,.125,abs(v+.053)-.115*slope))*
          (1.-smoothstep(-.04,.04,abs(u)-sill));
        float jamb=(1.-smoothstep(.022,.055,abs(abs(x+.06*across)-halfPane)-.06*abs(across)))*
          (1.-smoothstep(-.025,.025,abs(y+.06*slope-.5*high)-.5*high));
        float lintel=(1.-smoothstep(.03,.07,abs(y+.075*slope-high)-.075*slope))*
          (1.-smoothstep(.06,.13,abs(x+.075*across)-halfPane));
        blocked=max(blocked,max(ledge,max(jamb,lintel)));
      }
      outgoingLight-=edWall*blocked*near*(.90*reflectedLight.directDiffuse+reflectedLight.directSpecular);
      // Recover a part of the difference between the calibrated snow
      // beam and the directional light. Only the unobstructed beam counts.
      outgoingLight+=near*.26*(1.-blocked)*reflectedLight.directDiffuse;
      // Near-field ambient shelter under the eaves and around timber.
      vec3 occlusion=overhead*vec3(1.08,1.02,.95)+frame*(1.-overhead);
      occlusion=max(occlusion,.34*base*vec3(1.,.91,.74));
      // The short balcony screens the wall from the snow. Integrate
      // the solid deck, the open cross braces and the snow on the rail.
      if(bay.w>-2. && bay.w<3. && near>0.){
        float gapToDeck=max(0.,abs(bay.w+.105)-.09)/.42;
        float deckLoss=.5*(1.-gapToDeck*inversesqrt(1.+gapToDeck*gapToDeck));
        vec3 slopeToRail=(vec3(.08,.71,.94)-bay.w)/.38;
        vec3 projected=slopeToRail*inversesqrt(1.+slopeToRail*slopeToRail);
        float screen=.5*(projected.z-projected.y+.34*(projected.y-projected.x));
        float reach=1.-smoothstep(1.3,2.3,abs(bay.w-.42));
        occlusion=max(occlusion,vec3(reach*max(deckLoss,screen)));
      }
      // The same sky sample supplies lost skylight and warm return
      // from sunlit snow across the valley, in world space.
      vec4 transfer=texture2D(shelterField,(cameraPosition-vViewPosition*mat3(viewMatrix)).xz/6000.);
      float valleyLoss=transfer.r;
      vec3 bank=transfer.gab-vec3(128./255.,0.,128./255.);
      float snowBounce=max(0.,dot(bank,solar))*smoothstep(0.,.07,solar.y);
      occlusion+=.62*valleyLoss*(1.-occlusion);
      occlusion=min(occlusion,vec3(.79));
      outgoingLight+=near*reflectedLight.indirectDiffuse*(vec3(.92,.74,.58)*snowBounce*(1.-occlusion)-occlusion);
      // Saturated wood and plaster follow the height of the local
      // snowline rather than repeating at the bottom of each floor.
      // Sun-dried cladding and exposed end grain retain a warm tint.
      if(vMapUv.y>.33334)outgoingLight*=vec3(1.08,.97,.88);
      if(near>0. && offsets.z<.65 && vMapUv.y>.33334){
        float u=6.2831853*vMapUv.x;
        float wick=.29+.086*sin(9.*u)+.057*sin(32.*u)+.038*sin(69.*u)+.02*sin(175.*u);
        float damp=1.-smoothstep(wick-.24,wick+.13,offsets.z);
        outgoingLight*=1.-near*damp*${finish.wear.toFixed(2)}*vec3(.32,.305,.25);
      }
      // A thin film catches the snowfield and a narrow band of bright
      // horizon across bowed planks and broken stone. Respect eave shade.
      if(wetWall>0.){
        vec3 eye=normalize(vViewPosition);
        vec3 ray=reflect(-eye,finishNormal)*mat3(viewMatrix);
        float grazing=1.-saturate(dot(eye,finishNormal));
        float daylight=smoothstep(-.08,.23,solar.y);
        vec3 snow=mix(vec3(.16,.22,.34),vec3(.76,.81,.91),daylight);
        vec3 sky=mix(vec3(.12,.085,.10),vec3(.086,.24,.52),clearSky);
        vec3 reflected=mix(snow,sky,smoothstep(-.15,.30,ray.y));
        reflected+=daylight*vec3(.47,.46,.39)*(1.-smoothstep(.0,.19,abs(ray.y-.065)));
        outgoingLight+=wetWall*(1.-occlusion)*reflected*(.028+.18*grazing*grazing*grazing);
      }
      // Reflections on the glazed part only. The canvas is opaque,
      // so resolve the edges of the muntins with a pixel footprint.
      vec2 tile=6.*vMapUv;
      vec2 pixel=max(vec2(.7),128.*fwidth(tile));
      bool station=tile.y<1.;
      if(near>0. && (bay.x>0. || station)){
        float slot=mod(floor(tile.x),6.);
        float wide=1.-abs(mod(slot,3.)-1.);
        vec2 pane=256.*vec2(fract(tile.x)-.5,1.-fract(tile.y));
        pane.x/=1.+.6*wide;
        float edge=min(38.-abs(pane.x),abs(pane.x)-3.);
        float bars=min(pane.y-56.,156.-pane.y);
        if(slot!=3.)bars=min(bars,abs(pane.y-95.)-2.);
        if(wide>0.)bars=min(bars,abs(pane.y-125.5)-1.5);
        if(station){
          // Two full-height glazed bays per atlas tile, with a transom.
          edge=60.-abs(128.*fract(tile.x*2.)-64.);
          bars=min(min(pane.y-35.,202.-pane.y),abs(pane.y-73.)-3.);
        }
        float glass=smoothstep(-pixel.x,pixel.x,edge)*smoothstep(-pixel.y,pixel.y,bars);
        vec3 look=normalize(vViewPosition);
        vec3 ray=reflect(-look,normal)*mat3(viewMatrix);
        vec3 origin=cameraPosition-vViewPosition*mat3(viewMatrix);
        if(glass>0.){
          // Two uncoated air/glass interfaces at normal incidence.
          float grazing=1.-clamp(dot(normal,look),0.,1.);
          // A slight alternating lean follows the expansion joints.
          // Each pane catches a slightly different piece of the ridge.
          float band=fract(tile.x*2.);
          float expansion=fract(floor(tile.x*2.)*.618)-.5;
          if(station){
            ray.y+=expansion*.011+(band-.5)*.006;
            ray=normalize(ray);
          }
          float coating=station ? .28+.032*expansion : .235;
          float wetGlass=station ? (bay.x< -1.5 ? edBaseWet : edStationFinish) : 0.;
          coating+=.16*wetGlass;
          float reflectance=coating+(1.-coating)*pow(grazing,5.);
          vec3 room=.78*diffuseColor.rgb;
          if(station){
            room=mix(vec3(.008,.027,.047),room,.09);
            if(mod(floor(tile.x*2.),3.)!=0. && abs(band-.5)<.27 && abs(pane.y-85.)<2.)
              room+=lampLight()*vec3(.62,.31,.10);
          }else if(mod(slot+2.*(5.-floor(tile.y)),6.)==2. && lampLight()>0.){
            // The light fades across the curtains and ends at the shelf.
            vec2 lamp=pane-vec2(-20.,76.);
            float halo=1.-smoothstep(0.,48.,length(lamp));
            float shade=1.-smoothstep(0.,1.5,max(abs(lamp.x)-8.,abs(lamp.y)-3.));
            float cord=(1.-smoothstep(.18,1.,abs(lamp.x)))*step(lamp.y,-3.);
            float shelf=1.-smoothstep(125.,142.,pane.y);
            room+=lampLight()*shelf*(1.-.78*cord)*(vec3(.17,.057,.014)+halo*vec3(.31,.17,.04)
                                    +shade*vec3(.48,.42,.23));
          }
          float reveal=smoothstep(0.,8.,min(edge,bars));
          room*=.54+.46*reveal;
          vec3 environment;
          if(station){
            environment=alpineGlass(ray,floor(-bay.z-9.5),solar,clearSky);
          }else{
            environment=valleyGlass(origin,ray);
          }
          // Attenuate reflected sky where an overhang blocks it.
          float eave=offsets.x-.24-.66*ray.y/max(.13,1.-grazing);
          environment*=.17+.83*smoothstep(-.04,.08,eave);
          environment=riderGlass(environment,origin,ray);
          environment*=.71+.29*smoothstep(0.,3.,min(edge,bars));
          vec3 glaze=mix(room,environment,reflectance);
          // Frosted station panes scatter more light than clear house windows.
          if(station){
            // A sheltered strip below the transom and packed snow
            // reflected near the seal add depth to the service bays.
            float reveal=sin(3.14159*band);
            float seal=smoothstep(128.,194.,pane.y)*smoothstep(0.,.4,reveal);
            glaze=mix(glaze,vec3(dot(glaze,vec3(.213,.715,.072))),.12-.08*wetGlass);
            glaze*=.80+.13*reveal+.065*expansion;
            // Reflection of sunlit snow is strongest in panes looking
            // over open slopes. Fade the band in enclosed valleys.
            // Station walls have no balcony. The negative channel
            // carries their panorama weight across the entire bay.
            float openSlope=clamp(-12.-bay.w,0.,1.)*smoothstep(0.,.13,solar.y);
            glaze+=seal*mix(vec3(.022,.025,.044),vec3(.067,.058,.049),openSlope);
            glaze*=mix(vec3(.85,.96,1.05),vec3(1.09,1.,.95),openSlope);
          }
          outgoingLight=mix(outgoingLight,glaze,edGlass*near*glass);
        }
      }
      // End wall shelter
      #include <opaque_fragment>`);
  };
  return mat;
}

export function chalets(scene,land,sky,light,terrain){
  if(!land.roofs.length)return ()=>{};
  const sites=stationSites(land),strip=glassField(land,sites);
  for(const site of sites.values()){
    const mesh=terminal(site,sky,strip);
    receiveSun(mesh,light,'modelMatrix[3].y');
    scene.add(mesh);
  }
  const pos=[],uv=[],indices=[],colors=[],bays=[],shelter=[],snow=[],walls=[],o=new T.Object3D();
  // The source contains roof triangles, not surveyed façades. Preserve
  // ridges and valleys and build a vertical envelope at their outer edges.
  for(const [id,{faces,rings}] of land.roofs.entries()){
    const [x,z,w,d]=land.buildings[id],h=land.height(x,z);
    const start=indices.length,first=snow.length/3;
    const station=sites.has(id);
    // Station bays have no domestic windows. Encode both terminals
    // in the unused width so their finishes stay separate from houses.
    const terminalWidth=station?(sites.get(id).upper?-1:-2):0;
    // A high terminal sees more of the sunlit mountains across the
    // valley. Integrate the adjacent terrain once, outside the draw loop.
    let panorama=0;
    if(station){
      for(let j=0;j<12;j++){
        const a=j*Math.PI/6;
        panorama+=(h-land.height(x+400*Math.cos(a),z+400*Math.sin(a)))/12;
      }
      panorama=T.MathUtils.smoothstep(panorama,2,54);
    }
    const style=id%6,tint=.65+.34*Math.abs(Math.sin(x)),shed=w*d<48;
    let best=0;
    const seams=new Map();
    let door,chimney;
    const edges=[];
    for(const face of faces){
      for(const [u,v,y] of face)snow.push(u,y,v);
      const [[a,b],[u,v],[l,r]]=face;
      const area=Math.abs((u-a)*(r-b)-(v-b)*(l-a));
      if(!station&&area>best&&area>9&&!shed){
        best=area;chimney=face[0].map((p,j)=>(p+face[1][j]+face[2][j])/3);
      }
      for(let j=0;j<3;j++){
        const pair=[face[j],face[(j+1)%3]],key=pair.map(String).sort().join('/');
        if(seams.has(key))seams.delete(key);
        else seams.set(key,pair);
      }
    }
    // On stepped roofs the outer footprint omits the upper-storey walls
    // between wings. Find unshared facet edges inside the projected union.
    const outline=rings.flatMap(r=>r.map((p,i)=>[p,r[(i+1)%r.length],false]));
    for(const [a,b] of seams.values()){
      const dx=b[0]-a[0],dz=b[1]-a[1],l=Math.hypot(dx,dz);
      if(l<.3)continue;
      const m=(a[0]+b[0])/2,n=(a[1]+b[1])/2;
      if([-1,1].every(k=>contains(rings,m+k*.07*dz/l,n-k*.07*dx/l)))outline.push([a,b,true]);
    }
    // A floor follows the eaves, but openings must clear the slope.
    // Test both jambs and the outer edge of the projecting sill.
    function grade(point,u,width){
      let y=-Infinity;
      for(const a of [u-width,u,u+width])for(const v of [0,.26]){
        const [x,,z]=point(a,0,v);
        y=Math.max(y,land.height(x,z));
      }
      return y;
    }
    for(const [[X,Z,A],[U,V,B],inner] of outline){
      const length=Math.hypot(U-X,V-Z);
      if(length<.001)continue;
      const c=(U-X)/length,s=(V-Z)/length;
      const point=(u,y,v=0)=>[X+c*u-s*v,y,Z+s*u+c*v];
      const count=Math.max(1,Math.round(length/(shed?3.7:3.1))),bay=length/count;
      const top=Math.min(A,B)-.2;
      const floors=Math.max(1,Math.round((top-h)/3)),level=(top-h)/floors;
      const edge={inner,offset:(style+edges.length)%6,point,length,angle:-Math.atan2(s,c),A,B,top,count,bay,level,floors};
      edges.push(edge);
      if(inner||bay<2||level<2.4)continue;
      for(let k=0;k<count;k++){
        const u=bay*(k+.5),[a,,b]=point(u,h,.55),gap=h-land.height(a,b);
        const cost=Math.abs(gap-.1)+.012*Math.abs(u-length/2);
        if(gap>=-.16&&gap<=.82&&(!door||cost<door.cost))door={edge,k,u,cost,gap};
      }
    }
    // Surveyed gables can split a straight wall. Carry the stone courses
    // across those edges. Line up paired attic lights across a ridge.
    for(const edge of edges){
      if(edge.inner||Math.abs(edge.B-edge.A)<=1.85)continue;
      const crest=edge.point(edge.A>edge.B?0:edge.length,0);
      edge.attic=edge.top;
      for(const other of edges){
        if(other===edge||other.inner||Math.abs(other.B-other.A)<=1.85)continue;
        const p=other.point(other.A>other.B?0:other.length,0);
        if(Math.hypot(p[0]-crest[0],p[2]-crest[2])<.04&&Math.abs(edge.top-other.top)<.5)
          edge.attic=Math.max(edge.attic,other.top);
      }
    }
    let foundation=style;
    for(const edge of edges){
      const {point,length,A,B,top,count,bay,level,floors}=edge;
      if(!station&&!edge.inner&&bay>=1.85&&level>=2){
        edge.windows=Array.from({length:count},(_,k)=>{
          const u=(k+.5)*bay;
          const snow=grade(point,u,bay*.37)-h;
          // Raise a short window in quarter-metre steps. If even a
          // clerestory would meet snow, leave that bay boarded in.
          const rise=Math.max(0,.25*Math.ceil((snow+.20-.348*level)/(.652*.25)));
          return {u,rise,cellar:snow< -1.35&&!shed&&bay>=2.4};
        });
      }
      // A shallow guard projects only into the existing 50 cm margin.
      edge.guard=floors===1&&length>4.3&&length<15&&door?.edge!==edge&&
        edge.windows?.every(w=>w.cellar);
      edge.firstVertex=pos.length/3;
      function wall(row,l,r,low,highL,highR=highL,offset=edge.offset,storey=level){
        const n=pos.length/3,span=Math.max(1,Math.round((r-l)/bay))/6;
        pos.push(...point(l,low),...point(r,low),...point(r,highR),...point(l,highL));
        for(let i=0;i<4;i++){
          uv.push((i===0||i===3?0:span)+offset/6,1-(row+(i<2?.99:.01))/6);
          colors.push(tint,tint,tint);
          const j=(n+i)*3,y=pos[j+1];
          const distance=i===0||i===3?l:r;
          const eave=T.MathUtils.lerp(A,B,distance/length);
          const plate=!station&&!edge.inner&&length>2.8&&level>=2.25&&Math.abs(A-B)<Math.tan(.75)*length;
          bays.push(row<3?bay:terminalWidth,storey,plate?top-.14-y:station?-10-sites.get(id).glassRow:-10,edge.guard?y-h:-12-panorama);
          const balcony=!station&&!edge.inner&&floors>=2&&length>4.3;
          shelter.push(eave-y,balcony?top-level-y:-10,y-land.height(pos[j],pos[j+2]));
        }
        edge.lastVertex=n+4;
        indices.push(n,n+1,n+2,n,n+2,n+3);
      }
      const base=Math.min(h,top);
      if(!edge.inner){
        wall(4,0,length,base-10,base-2.6,base-2.6,foundation);
        wall(4,0,length,base-2.6,base,base,foundation);
        foundation=(foundation+count)%6;
      }
      wall(3,0,length,top,A,B);
      for(let f=0;f<floors&&level>0;f++){
        const low=h+f*level,row=station?(f===floors-1?5:4):bay<1.85||level<2?3:!f&&!shed&&style<3?0:1+style%2;
        if(edge.windows&&((!f&&door?.edge===edge)||edge.windows.some(w=>w.rise>f*level))){
          for(let k=0;k<count;k++){
            const l=k*bay,r=(k+1)*bay,offset=edge.offset+k;
            const rise=Math.max(0,edge.windows[k].rise-f*level);
            if((!f&&door?.edge===edge&&k===door.k)||level-rise<1.55){
              wall(3,l,r,low,low+level,low+level,offset);
            }else{
              if(rise)wall(3,l,r,low,low+rise,low+rise,offset);
              wall(row,l,r,low+rise,low+level,low+level,offset,level-rise);
            }
          }
        }else wall(row,0,length,low,low+level);
      }
    }
    const radius=Math.hypot(w/2,d/2,land.buildings[id][5]-h+12);
    const sphere=new T.Sphere(new T.Vector3(x,h,z),radius);
    walls.push({x,z,w,d,h,station,site:sites.get(id),style,edges,door,chimney,sphere,start,end:indices.length,first,last:snow.length/3});
  }
  const geo=new T.BufferGeometry();
  for(const [name,arr,num] of [['position',pos,3],['uv',uv,2],['color',colors,3],['shelter',shelter,3],['baySize',bays,4]])
    geo.setAttribute(name,new T.Float32BufferAttribute(arr,num));
  geo.setIndex(indices);geo.computeVertexNormals();
  const grain=surfaceGrain(),valley=reflectionField(land);
  const facadeMesh=new T.Mesh(geo,exterior(sky,valley,grain,strip));facadeMesh.name='Chalet walls';scene.add(facadeMesh);
  const illuminate=chaletLight(facadeMesh,land,light);
  receiveSun(facadeMesh,light,'position.y-shelter.z');
  const roofs=new T.BufferGeometry();
  roofs.setAttribute('position',new T.Float32BufferAttribute(snow,3));roofs.computeVertexNormals();
  if(light){
    const clearance=new Float32Array(snow.length/3);
    for(let i=0;i<snow.length;i+=3)clearance[i/3]=snow[i+1]-land.height(snow[i],snow[i+2]);
    roofs.setAttribute('clearance',new T.BufferAttribute(clearance,1));
  }
  const cap=new T.Mesh(roofs,roofSnow(roofs,land.roofs,walls,sky,light,grain));
  cap.name='Surveyed roofs';scene.add(cap);
  // Repack visible building indices without splitting materials into hundreds
  // of draw calls. Vertices stay resident for the lifetime of the scene.
  const wallIndex=geo.index.array.slice(),roofIndex=roofs.index.array;
  light?.buildingDepth?.register?.(walls,geo,wallIndex,roofs,roofIndex);
  roofs.setIndex(new T.BufferAttribute(roofIndex.slice(),1));
  for(const g of [geo,roofs])g.index.setUsage(T.DynamicDrawUsage);
  // Keep the visible prefix on the GPU. A distant house crossing the
  // frame only changes the suffix, and roof detail never changes walls.
  function commit(g,start,count){
    g.setDrawRange(0,count);
    if(count<=start)return;
    const index=g.index;
    for(const range of index.updateRanges){
      start=Math.min(start,range.start);
      count=Math.max(count,range.start+range.count);
    }
    index.clearUpdateRanges();
    index.addUpdateRange(start,count-start);
    index.needsUpdate=true;
  }
  function cull(frustum,cx,cz){
    let a=0,b=0,wallStart=Infinity,roofStart=Infinity;
    for(const house of walls){
      const visible=frustum.intersectsSphere(house.sphere);
      if(house.visible!==visible){
        house.visible=visible;
        wallStart=Math.min(wallStart,a);
        roofStart=Math.min(roofStart,b);
      }
      if(!visible)continue;
      illuminate(house,cx,cz);
      // The rolled snow edge has faded into the roof by 225 metres.
      const {start,end,first}=house;
      const last=(cx-house.x)**2+(cz-house.z)**2<=(227+house.sphere.radius)**2?house.last:house.core;
      if(last!==house.capEnd){
        house.capEnd=last;
        roofStart=Math.min(roofStart,b);
      }
      if(a>=wallStart)geo.index.array.set(wallIndex.subarray(start,end),a);
      if(b>=roofStart)roofs.index.array.set(roofIndex.subarray(first,last),b);
      a+=end-start;b+=last-first;
    }
    commit(geo,wallStart,a);
    commit(roofs,roofStart,b);
  }
  const trim=new T.InstancedMesh(new T.BoxGeometry(),fadeDetail(new T.MeshStandardMaterial({roughness:.72}),65,95),48000);
  const ground=light&&new T.InstancedBufferAttribute(new Float32Array(trim.instanceMatrix.count),1);
  if(ground)trim.geometry.setAttribute('trimGround',ground);
  // The wall blocks skylight at the back of a projecting sill or
  // rafter. Measure depth along the box, leaving the outer face alone.
  const offset=new T.InstancedBufferAttribute(new Float32Array(trim.instanceMatrix.count*2),2);
  trim.geometry.setAttribute('wallOffset',offset);
  const fade=trim.material.onBeforeCompile;
  trim.material.customProgramCacheKey=()=> 'chalet-trim-physical';
  trim.material.onBeforeCompile=shader=>{
    fade(shader);
    surfaceFinish(shader,grain,trimNormal);
    shader.uniforms.edRoofWet=sky.edRoofWet;
    shader.uniforms.solar=sky.sun;
    shader.uniforms.clearSky=sky.noon;
    shader.uniforms.edGlass=sky.edGlass;
    shader.uniforms.valley={value:valley};
    shader.vertexShader=joinery+'attribute vec2 wallOffset; varying float clearance;\n'+shader.vertexShader.replace(
      '#include <normal_vertex>',beamVertex).replace(
      '#include <begin_vertex>',`
        #include <begin_vertex>
        clearance=wallOffset.x+position.z*length(instanceMatrix[2].xyz)+10.*abs(normal.z);
      `);
    shader.fragmentShader=joinery+valleyShader+riderGlass(shader,sky)+'uniform float edRoofWet; varying float clearance;\n'+shader.fragmentShader.replace(
      '#include <opaque_fragment>',`
        float d=max(0.,clearance)/.21;
        outgoingLight-=reflectedLight.indirectDiffuse*.5*(1.-d*inversesqrt(1.+d*d));
        if(partKind.x==0.){
          vec3 eye=normalize(vViewPosition);
          vec3 ray=reflect(-eye,normal)*mat3(viewMatrix);
          vec3 origin=cameraPosition-vViewPosition*mat3(viewMatrix);
          vec3 reflection=riderGlass(valleyGlass(origin,ray),origin,ray);
          float grazing=1.-saturate(dot(eye,normal));
          float lamp=step(diffuseColor.b*1.4,diffuseColor.r)*lampLight();
          vec3 room=mix(vec3(.014,.024,.043),diffuseColor.rgb*.45,lamp);
          outgoingLight=mix(outgoingLight,mix(room,reflection,.24+.76*pow(grazing,5.)),edGlass);
        }else if(partKind.x==.5){
          outgoingLight=mix(vec3(.06,.066,.073),vec3(.94,.45,.12),lampLight());
        }
        if(wetEdge>0.){
          vec3 viewDir=normalize(vViewPosition);
          float rim=1.-saturate(dot(viewDir,edgeNormal));
          float sky=smoothstep(-.16,.35,dot(reflect(-viewDir,edgeNormal),viewMatrix[1].xyz));
          outgoingLight+=wetEdge*(1.+3.*rim*rim)*mix(vec3(.026,.030,.036),vec3(.006,.013,.026),sky);
        }
        #include <opaque_fragment>
      `);
  };
  receiveSun(trim,light,'trimGround');
  trim.name='Chalet trim';trim.frustumCulled=false;scene.add(trim);
  const tint=new T.Color(),timber=finish.trim,white=0xf1f5ff,slate=0x33323b;
  const drifts=terrain&&snowBanks(scene,terrain,land,walls);
  let lastX=Infinity,lastZ=Infinity;
  return (cx,cz,frustum)=>{
    cull(frustum,cx,cz);
    if(Math.hypot(cx-lastX,cz-lastZ)<5)return;
    lastX=cx;lastZ=cz;
    drifts?.(cx,cz);
    let n=0;
    function box(color,xyz,angle,width,height,depth,roll=0,wallOffset=10,roofEdge=false){
      // Matching fadeDetail's instance centre and 95 m cutoff, plus
      // the 5 m we can move before refreshing the cache.
      if((xyz[0]-cx)**2+(xyz[2]-cz)**2>100**2)return;
      if(n>=trim.instanceMatrix.count)throw Error("Chalet trim capacity exceeded");
      o.position.set(...xyz);o.rotation.set(0,angle,roll,'YXZ');o.scale.set(width,height,depth);o.updateMatrix();
      if(ground)ground.setX(n,land.height(xyz[0],xyz[2]));
      offset.setXY(n,wallOffset,(roofEdge?-1:1)*(trimFinish.get(color)??1));
      trim.setMatrixAt(n,o.matrix);trim.setColorAt(n++,tint.setHex(color));
    }
    for(const {x,z,w,d,h,station,style:cladding,edges,door,chimney} of walls){
      if(Math.hypot(x-cx,z-cz)>128+Math.hypot(w,d)/2)continue;
      if(chimney){
        // A flashing collar seats the flue into the snow cap. Leave
        // clear sky between the masonry coping and the metal rain hood.
        const [u,v,y]=chimney;
        const stack=1.0+.42*Math.abs(Math.sin(x+z));
        box(0x846c58,[u,y+stack*.5-.22,v],0,.58,stack+.44,.58);
        box(slate,[u,y+.28,v],0,.67,.31,.67);
        box(0x695e59,[u,y+stack,v],0,.69,.13,.69);
        for(const i of [-1,1])for(const j of [-1,1])
          box(slate,[u+i*.249,y+stack+.185,v+j*.249],0,.07,.25,.07);
        box(slate,[u,y+stack+.35,v],0,.77,.091,.77);
        box(white,[u,y+stack+.44,v],0,.80,.104,.80);
      }
      for(const edge of edges){
        const {length,point,angle,A,B,top,level,floors}=edge;
        if(length<.4)continue;
        // Snow on the eave continues over the top of the wall.
        const part=(color,u,y,v,w,h,d,roll,roofEdge)=>box(color,point(u,y,v),angle,w,h,d,roll,
          color===white&&roll!==undefined?10:v,roofEdge);
        const roll=Math.atan2(B-A,length),mid=length/2,rise=(A+B)/2;
        const span=Math.hypot(length,A-B);
        if(station){
          part(0x34424e,mid,rise-.21,.21,span+.14,.43,.62,roll);
          part(white,mid,rise+.038,.23,span+.17,.16,.68,roll);
          if(edge.inner||level<=0)continue;
          part(0x323e49,mid,top-level+.17,.18,length,.28,.4);
          part(white,mid,top-level+.34,.19,length,.08,.42);
          // Access doors and sheltered ticket windows follow the local
          // snow line rather than a single floor height across the slope.
          for(let k=0;k<edge.count;k++){
            const u=(k+.5)*edge.bay,[a,,b]=point(u,h,.33);
            const sill=Math.ceil(land.height(a,b)*2)/2-.12;
            if(edge.bay<2.2||top-level-sill<2.45)continue;
            const entrance=k===Math.floor(edge.count/2);
            if(!entrance&&k%3===0)continue;
            const base=sill+(entrance?0:.88);
            part(0x222d36,u,(base+sill+2.21)/2,.095,1.85,2.21+sill-base,.18);
            for(const side of [-1,1]){
              part(entrance||k%3===1?0x425869:0xc09869,u+side*.415,sill+1.56,.20,.76,1,.06);
              part(0x212d35,u+side*.415,sill+1.83,.24,.79,.05,.05);
              part(0xbba584,u+side*.415,sill+1.96,.245,.48,.035,.03);
              if(entrance)part(0x8e9aa3,u+side*.10,sill+.95,.26,.048,.46,.07);
            }
            part(0x515b62,u,sill+2.32,.34,2.1,.15,.76);
            part(white,u,sill+2.44,.34,2.16,.10,.79);
          }
          for(let k=0;k<=edge.count;k++){
            part(0x53616b,k*edge.bay,top-level/2,.09,.115,level,.24);
          }
          continue;
        }
        part(0x38231e,mid,rise-.19,.25,span+.12,.26,.71,roll);
        part(timber,mid,rise-.12,.61,span+.14,.21,.1,roll,true);
        if(!edge.inner&&length>2.8){
          // Exposed stepped verge boards and a separate shadow groove.
          if(Math.abs(roll)>.10){
            part(0x6a422b,mid,rise-.242,.644,span+.12,.102,.093,roll,true);
            part(0x9b6746,mid,rise-.188,.677,span+.10,.026,.052,roll,true);
          }
        }
        // Let the eave meet the snow surface without a raised white rail.
        if(edge.inner)continue;
        if(top>h)part(timber,.06,(top+h)/2,0,.14,top-h,.14);
        // A timber wall plate carries short projecting rafters.
        // Fit their undersides to the local pitch, leaving the
        // gable lights below the purlins clear.
        if(length>2.8&&level>=2.25&&Math.abs(roll)<.75){
          part(0x533324,mid,top-.14,.06,length,.15,.16);
          const bays=Math.ceil(length/(Math.abs(roll)<.06?1.35:2.1));
          for(let j=0;j<bays;j++){
            const u=(j+.5)*length/bays;
            const y=A+(B-A)*u/length-.38/Math.cos(roll);
            part(0x65422e,u,y,.26,.16,.18,.62,roll);
            if(Math.abs(roll)>.1){
              part(0x875537,u,y,.635,.185,.185,.154,roll);
              part(0x492b1b,u,y-.121,.322,.132,.069,.542,roll);
            }
          }
        }
        // Drip edge and a metal leader clear of the balcony.
        if(length>4.3&&Math.abs(roll)<.06&&top-h>2){
          part(0x4b4a4a,mid,rise-.075,.70,length,.11,.14,0,true);
          const depth=.19;
          const [a,,b]=point(.19,h,depth),foot=land.height(a,b)-.16;
          if(foot<rise-.2)part(0x575657,.19,(foot+rise-.12)/2,depth,.1,rise-.12-foot,.1);
          part(0x575657,.19,rise-.15,(depth+.7)/2,.11,.11,Math.abs(depth-.7)+.12);
        }
        // Small attic light at the high end of gable boards.
        if(Math.abs(B-A)>1.85&&length>3&&Math.abs(roll)<.8){
          const u=A>B?.91:length-.91,attic=edge.attic;
          const peak=Math.max(A,B);
          // Seat the king post and braces against the gable, clear of
          // both attic windows and the sloping soffit.
          if(Math.abs(B-A)>2.6&&length>4.2){
            if(A>B)part(0x573422,.06,(peak+top)/2-.13,.068,.22,peak-top-.26,.185);
            const start=A>B?length-1.08:1.08,end=A>B?1.57:length-1.57;
            const climb=Math.abs(B-A)*(length-1.57)/length-.42;
            part(0x69432e,(start+end)/2,top+climb/2,.055,
              Math.hypot(end-start,climb),.163,.152,Math.atan(climb/(end-start)));
          }
          part(0x331e18,u,attic+.74,.048,.91,.94,.14);
          part(0xcfaa7e,u,attic+.74,.12,.76,.79,.04);
          for(const side of [-1,1])part(0x29303c,u+side*.168,attic+.74,.15,.29,.67,.04);
          part(0x4f3024,u,attic+.74,.17,.71,.055,.043);
          for(const side of [-1,1])part(timber,u+side*.445,attic+.74,.149,.072,.91,.11);
          part(0x6f4933,u,attic+1.235,.112,1.06,.096,.213);
          part(white,u,attic+.27,.15,1,.095,.25);
        }
        if(level>=2&&edge.bay>=1.85)for(let f=0;f<floors;f++)for(let k=0;k<edge.count;k++){
          if(!f&&door?.edge===edge&&door.k===k)continue;
          const lift=Math.max(0,(edge.windows?.[k].rise??0)-f*level);
          if(level-lift<1.55)continue;
          const u=edge.bay*(k+.5),y=h+f*level+lift+.348*(level-lift);
          const style=(k+edge.offset)%6,width=edge.bay*([1,4].includes(style)?.72:.49);
          part(timber,u,y-.09,.11,width,.12,.24);
          part(white,u,y,.115,width+.035,.09,.28);
          const pane=edge.bay*([1,4].includes(style)?.636:.398);
          const high=.49*(level-lift);
          if(style!==1&&style!==4){
            // Hinge each leaf beside its jamb. Keep the bottom clear of sill snow.
            const leaf=edge.bay*.18;
            const palette=f===0&&w*d>=48&&cladding<4?0:1+cladding%2;
            const enamel=parseInt(finish.shutters[palette].slice(1),16);
            for(const side of [-1,1]){
              const phi=.095+.28*Math.abs(Math.sin(u+side*x+z));
              const mid=u+side*(pane*.5+.028+.5*leaf*Math.cos(phi));
              const depth=.057+.5*leaf*Math.sin(phi);
              box(enamel,point(mid,y+.50*high,depth),angle-side*phi,leaf,high-.145,.065,0,depth);
            }
          }
          // Recess the light-coloured rebate behind the timber casing.
          for(const side of [-1,1])
            part(0xa78b6b,u+side*(pane*.5-.061),y+.5*high,.035,.051,.957*high,.070);
          for(const sign of [-1,1])part(0x432f25,u+sign*pane/2,y+high/2,.061,.078,high,.116);
          part(0x4a3225,u,y+high,.073,pane+.19,.105,.155);
        }
        if(edge.guard){
          const n=Math.ceil(length/1.55),step=(length-.4)/n;
          part(0x41291f,mid,h-.105,.195,length-.14,.18,.45);
          part(timber,mid,h+.137,.386,length-.14,.116,.108);
          part(0x684331,mid,h+.784,.386,length-.14,.141,.135);
          part(white,mid,h+.895,.386,length-.12,.092,.164);
          for(let j=0;j<=n;j++){
            const u=.2+j*step;
            part(0x593626,u,h+.378,.373,.134,.81,.14);
            part(timber,u,h-.242,.197,.144,.166,.523);
            if(j<n){
              const length=Math.hypot(step-.08,.542);
              for(const side of [-1,1])part(j%2?0x68452e:0x744d34,u+step/2,h+.45,.371+side*.034,
                length,.11,.069,side*Math.atan2(.542,step-.08));
            }
          }
          for(const u of [.2,length-.2])part(0x65402a,u,h+.78,.172,.135,.128,.42);
        }else if(edge.windows){
          for(const {u,rise} of edge.windows)if(!rise&&(edge!==door?.edge||u!==door.u))
            part(timber,u,h+.072,.053,edge.bay,.147,.147);
        }
        // Small paired lights in a thick stone reveal on exposed cellars.
        if(edge.windows)for(let k=0;k<edge.count;k++){
          const {cellar,u}=edge.windows[k];
          if(!cellar)continue;
          const lit=(k+edge.offset)%5===1;
          part(0x403731,u,h-.84,.026,1.23,.66,.09);
          part(0x1b1f28,u,h-.84,.076,1.04,.49,.03);
          for(const side of [-1,1]){
            part(lit?0xd4995e:0x455974,u+side*.237,h-.81,.096,.416,.33,.018);
            part(lit?0xeda969:0x657991,u+side*.237,h-.726,.107,.416,.12,.012);
          }
          part(0x76685a,u,h-.526,.072,1.31,.122,.176);
          part(0x8c8277,u,h-1.14,.082,1.36,.115,.21);
          part(white,u,h-1.055,.092,1.32,.075,.205);
        }
        if(floors>=2&&length>4.3){
          const y=top-level;
          part(0x39251f,mid,y-.13,.51,length,.24,1.1);
          part(timber,mid,y+.18,1.02,length,.12,.12);
          part(timber,mid,y+.91,1.02,length,.13,.15);
          part(white,mid,y+1.02,1.02,length,.105,.2);
          const count=Math.round(length/.195);
          for(let i=0;i<count;i++){
            const u=(i+.5)*length/count;
            part([0x76503a,0x6a4533,0x896244,0x77513a,0x694837][i%5],u,y+.52,1.025,.135,.77,.075);
            if(i%7===0){
              part(timber,u,y+.48,.98,.14,.98,.15);
              part(timber,u,y-.3,.45,.16,.19,1.21);
            }
          }
          for(const u of [.08,length-.08]){
            part(timber,u,y+.91,.54,.14,.13,.98);
            part(white,u,y+1.02,.54,.16,.105,.98);
          }
        }
        if(door?.edge!==edge)continue;
        const u=door.u;
        for(const side of [-1,1]){
          part(0x563321,u+.771*side,h+1.136,.103,.16,2.27,.218);
          part(0x87522e,u+.771*side,h+2.163,.278,.155,.17,.597);
        }
        part(0xffbc61,u,h+2.31,.51,.32,.11,.29);
        part(0x271e1b,u,h+1.16,.04,1.42,2.34,.16);
        part(0x785134,u,h+1.06,.13,1.16,2.1,.04);
        for(let i=-3;i<=3;i++)part(0x442717,u+i*.15,h+.99,.16,.014,1.91,.02);
        part(0x38241c,u,h+1.51,.18,.86,.73,.05);
        for(const side of [-1,1])part(0xe1ad6e,u+.193*side,h+1.51,.21,.327,.57,.04);
        part(0xc79646,u+.41,h+.978,.23,.17,.046,.09);
        part(timber,u,h+2.35,.38,1.91,.16,.83);
        part(white,u,h+2.49,.38,1.98,.14,.87);
        const stairs=Math.max(1,Math.ceil(door.gap/.2));
        for(let i=0;i<stairs;i++){
          const y=h-i*.19,v=.26+.32*i,depth=i===0?.54:.34;
          const [px,,pz]=point(u,h,v);
          const base=Math.min(y-.2,Math.min(...[-.9,0,.9].map(dx=>land.height(px+dx,pz)),land.height(px,pz-.9),land.height(px,pz+.9))-1.2);
          part(0x695e59,u,(base+y)/2,v,1.78,y-base,depth);
          part(white,u,y+.04,v,1.84,.08,depth+.02);
        }
      }
    }
    // Capacity covers the village. Only the nearby trim was rewritten.
    // On open snow there are no instances to upload at all.
    trim.count=n;
    if(!n)return;
    for(const attr of [trim.instanceMatrix,trim.instanceColor,ground,offset])if(attr){
      attr.clearUpdateRanges();attr.addUpdateRange(0,n*attr.itemSize);attr.needsUpdate=true;
    }
  };
}
