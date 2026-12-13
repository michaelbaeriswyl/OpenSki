import {receiveSun} from './prop-shade.js';
import {stationSites,terminal} from './terminals.js';
import {roofSnow} from "./roof-snow.js";
import {contains} from '../world/footprint.js';
import {fadeDetail} from './detail.js';
import * as T from 'three';

const finish={plaster:'#cdb8a1',wood:['#75563f','#634838','#694832'],
  shutters:['#3e594f','#742e24','#3d5364'],trim:0x472d20,wear:1.3};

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
  const broad=field(64,64),wash=field(16,32),chip=field(4,4),drip=field(4,64);
  function plaster(){
    const image=g.getImageData(0,0,1536,256),p=image.data;
    for(let y=0,i=0;y<256;y++)for(let x=0;x<1536;x++,i+=4){
      const b=broad(x,y),w=wash(x,y),c=chip(x,y),f=rnd()-.5;
      // Broad trowel strokes feather into the surrounding limewash.
      // Keep deeper wear local to the foot of the plaster.
      const tone=b*.61+w*.42+c*.38+f*.14;
      const worn=Math.max(0,-tone-.24)*ease(y/256)*wear*wear;
      const water=Math.max(0,drip(x,y)+w*.5-.1)*Math.max(0,1-y/145);
      const light=wear*(tone*21-19*water+f*3);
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
      g.globalAlpha=wear*(.024+.16*rnd());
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
  function shutter(x){
    g.save();
    for(let j=0;j<19;j++){
      g.globalAlpha=wear*rnd()*.26;
      g.fillStyle=rnd()<.75?'#fae5c0':'#182925';
      g.fillRect(x+4,59+6*j,39,3);
    }
    for(let k=0;k<42;k++){
      g.globalAlpha=wear*(.14+rnd()*.31);g.fillStyle='#edc89e';
      g.fillRect(x+(rnd()<.5?0:44)+rnd()*2,51+rnd()*108,1+rnd(),.7+rnd()*4);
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
  return {plaster,wood,runoff,shutter,stone};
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
        if(rand()>.54)fill('#ffc67d',x+29,83,72,4);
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
          const tone=91+rand()*44;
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
    else if(r<4)age.wood(r);
    if(r<3)for(let i=0;i<6;i++){
      g.save();g.translate(i*256,0);
      const shutter=finish.shutters[r];
      const wide=i===1||i===4,curtain=i%3!==2;
      if(wide){g.translate(-77,0);g.scale(1.6,1)}
      for(const x of [73,182])age.runoff(x,172,83);
      if(!wide)for(const x of [32,222])age.runoff(x,159,56);
      // Recesses behind shutters, sills and the frame.
      const sill=g.createLinearGradient(0,169,0,192);
      sill.addColorStop(0,'#301827ad');sill.addColorStop(1,'#1f102100');
      fill(sill,71,169,116,23);
      if(!wide)for(const x of [30,179])fill('#180e1140',x+3,53,48,116);
      fill('#180e1152',80,53,108,128);
      if(!wide)for(const x of [30,179]){
        fill(shutter,x,50,47,115);
        fill('#160e1660',x+4,55,39,105);
        for(let j=59;j<157;j+=6){
          fill(shutter,x+4,j,39,4);
          fill('#ffe8cf46',x+4,j,39,1);
        }
        // Bleached outer edge and paired strap hinges face the jamb.
        fill('#ffe6be55',x+(x<128?0:45),50,2,115);
        age.shutter(x);
        const hinge=x+(x<128?27:0);
        for(const y of [59,148]){
          fill('#211f20',hinge,y,20,4);
          fill('#b09c86',hinge+8,y+1,2,2);
        }
      }
      fill('#402a22',77,44,102,126);fill('#f4d8aa',82,49,92,116);
      fill('#292229',86,53,84,109);
      const lit=(i+2*r)%6===2;
      const glass=g.createLinearGradient(0,57,0,155);
      glass.addColorStop(0,lit?'#fff7ae':'#8796a2');glass.addColorStop(1,lit?'#ed8a39':'#1a2431');
      fill(glass,90,56,76,100);
      if(curtain)for(let j=0;j<16;j+=2){
        const c=j%4?'#ffdec466':'#e7c19b33';
        fill(c,91+j,58,2,96);fill(c,163-j,58,2,96);
      }
      if(!lit)for(let j=0;j<76;j++){
        const top=98-9*Math.sin(j*.076+i)+rand()*8;
        fill('#19233383',90+j,top,1.2,156-top);
      }
      if(wide)fill('#4d3328',90,124,76,3);
      fill('#39241d',125,54,6,106);if(i!==3)fill('#39241d',88,93,80,4);
      fill('#432b24',70,168,116,9);fill('#fff8ef',69,164,118,6);
      g.restore();
    }
    const shadow=g.createLinearGradient(0,0,0,80);
    shadow.addColorStop(0,'#1b101eaa');shadow.addColorStop(1,'#1b101e00');
    fill(shadow,0,0,1536,80);
  }
  const map=new T.CanvasTexture(canvas);
  map.colorSpace=T.SRGBColorSpace;map.wrapS=T.RepeatWrapping;map.anisotropy=4;
  return map;
}

// Project a short penumbra down the wall from the actual overhang and
// balcony heights. Ambient shelter remains on the shaded side of a chalet.
function exterior(sky){
  const mat=new T.MeshLambertMaterial({map:facade(),vertexColors:true,side:T.DoubleSide});
  mat.onBeforeCompile=shader=>{
    shader.uniforms.solar=sky.sun;
    shader.vertexShader='attribute vec3 shelter; varying vec3 offsets;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>','#include <begin_vertex>\n offsets=shelter;');
    shader.fragmentShader='uniform vec3 solar; varying vec3 offsets;\n'+shader.fragmentShader.replace(
      '#include <opaque_fragment>',`
      // Wall shelter
      float facing=dot(normal,mat3(viewMatrix)*solar);
      float slope=max(0.,solar.y)/max(.22,facing);
      float roof=offsets.x-.24-.72*slope;
      float deck=offsets.y-.18-1.07*slope;
      float below=smoothstep(-.08,.04,offsets.y);
      float blocked=max(1.-smoothstep(-.06,.12,roof),below*(1.-smoothstep(-.08,.15,deck)));
      float ambient=max(1.-smoothstep(.08,1.02,offsets.x),below*(1.-smoothstep(0.,1.14,offsets.y)));
      float base=1.-smoothstep(-.12,.54,offsets.z);
      float near=1.-smoothstep(64.,96.,length(vViewPosition));
      outgoingLight-=reflectedLight.directDiffuse*blocked*.90*near;
      outgoingLight*=1.-near*max(.30*ambient,.28*base)*vec3(1.,.91,.74);
      // Saturated wood and plaster follow the height of the local
      // snowline rather than repeating at the bottom of each floor.
      if(near>0. && offsets.z<.65 && vMapUv.y>.33334){
        float u=6.2831853*vMapUv.x;
        float wick=.29+.086*sin(9.*u)+.057*sin(32.*u)+.038*sin(69.*u)+.02*sin(175.*u);
        float damp=1.-smoothstep(wick-.24,wick+.13,offsets.z);
        outgoingLight*=1.-near*damp*${finish.wear.toFixed(2)}*vec3(.32,.305,.25);
      }
      // End wall shelter
      #include <opaque_fragment>`);
  };
  return mat;
}

export function chalets(scene,land,sky,light){
  if(!land.roofs.length)return ()=>{};
  const sites=stationSites(land);
  for(const site of sites.values()){
    const mesh=terminal(site);
    receiveSun(mesh,light,'modelMatrix[3].y');
    scene.add(mesh);
  }
  const pos=[],uv=[],indices=[],colors=[],shelter=[],snow=[],walls=[],o=new T.Object3D();
  // The source contains roof triangles, not surveyed façades. Preserve
  // ridges and valleys and build a vertical envelope at their outer edges.
  for(const [id,{faces,rings}] of land.roofs.entries()){
    const [x,z,w,d]=land.buildings[id],h=land.height(x,z);
    const start=indices.length,first=snow.length/3;
    const station=sites.has(id);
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
    // across those edges without changing window or doorway positions.
    let foundation=style;
    for(const edge of edges){
      const {point,length,A,B,top,count,bay,level,floors}=edge;
      function wall(row,l,r,low,highL,highR=highL,offset=edge.offset){
        const n=pos.length/3,span=Math.max(1,Math.round((r-l)/bay))/6;
        pos.push(...point(l,low),...point(r,low),...point(r,highR),...point(l,highL));
        for(let i=0;i<4;i++){
          uv.push((i===0||i===3?0:span)+offset/6,1-(row+(i<2?.99:.01))/6);
          colors.push(tint,tint,tint);
          const j=(n+i)*3,y=pos[j+1];
          const distance=i===0||i===3?l:r;
          const eave=T.MathUtils.lerp(A,B,distance/length);
          const balcony=!station&&!edge.inner&&floors>=2&&length>4.3;
          shelter.push(eave-y,balcony?top-level-y:-10,y-land.height(pos[j],pos[j+2]));
        }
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
        const low=h+f*level,row=station?(f===floors-1?5:4):bay<1.85||level<2?3:!f&&!shed&&style<4?0:1+style%2;
        if(!station&&!f&&door?.edge===edge){
          for(let k=0;k<count;k++)wall(k===door.k?3:row,k*bay,(k+1)*bay,low,low+level,low+level,edge.offset+k);
        }else wall(row,0,length,low,low+level);
      }
    }
    const radius=Math.hypot(w/2,d/2,land.buildings[id][5]-h+12);
    const sphere=new T.Sphere(new T.Vector3(x,h,z),radius);
    walls.push({x,z,w,d,h,station,edges,door,chimney,sphere,start,end:indices.length,first,last:snow.length/3});
  }
  const geo=new T.BufferGeometry();
  for(const [name,arr,num] of [['position',pos,3],['uv',uv,2],['color',colors,3],['shelter',shelter,3]])
    geo.setAttribute(name,new T.Float32BufferAttribute(arr,num));
  geo.setIndex(indices);geo.computeVertexNormals();
  const facadeMesh=new T.Mesh(geo,exterior(sky));facadeMesh.name='Chalet walls';scene.add(facadeMesh);
  receiveSun(facadeMesh,light,'position.y-shelter.z');
  const roofs=new T.BufferGeometry();
  roofs.setAttribute('position',new T.Float32BufferAttribute(snow,3));roofs.computeVertexNormals();
  if(light){
    const clearance=new Float32Array(snow.length/3);
    for(let i=0;i<snow.length;i+=3)clearance[i/3]=snow[i+1]-land.height(snow[i],snow[i+2]);
    roofs.setAttribute('clearance',new T.BufferAttribute(clearance,1));
  }
  const cap=new T.Mesh(roofs,roofSnow(roofs,land.roofs,walls,sky,light));
  cap.name='Surveyed roofs';scene.add(cap);
  // Repack visible building indices without splitting materials into hundreds
  // of draw calls. Vertices stay resident for the lifetime of the scene.
  const wallIndex=geo.index.array.slice(),roofIndex=Uint32Array.from({length:snow.length/3},(_,i)=>i);
  roofs.setIndex(new T.BufferAttribute(roofIndex.slice(),1));
  for(const g of [geo,roofs])g.index.setUsage(T.DynamicDrawUsage);
  function cull(frustum){
    let dirty=false;
    for(const b of walls){
      const visible=frustum.intersectsSphere(b.sphere);
      if(b.visible!==visible){dirty=true;b.visible=visible}
    }
    if(!dirty)return;
    let a=0,b=0;
    for(const {visible,start,end,first,last} of walls)if(visible){
      geo.index.array.set(wallIndex.subarray(start,end),a);a+=end-start;
      roofs.index.array.set(roofIndex.subarray(first,last),b);b+=last-first;
    }
    for(const [g,count] of [[geo,a],[roofs,b]]){
      g.setDrawRange(0,count);g.index.clearUpdateRanges();
      if(count){g.index.addUpdateRange(0,count);g.index.needsUpdate=true}
    }
  }
  const trim=new T.InstancedMesh(new T.BoxGeometry(),fadeDetail(new T.MeshLambertMaterial(),65,95),48000);
  const ground=light&&new T.InstancedBufferAttribute(new Float32Array(trim.instanceMatrix.count),1);
  if(ground)trim.geometry.setAttribute('trimGround',ground);
  receiveSun(trim,light,'trimGround');
  trim.name='Chalet trim';trim.frustumCulled=false;scene.add(trim);
  const tint=new T.Color(),timber=finish.trim,white=0xf1f5ff,slate=0x33323b;
  let lastX=Infinity,lastZ=Infinity;
  return (cx,cz,frustum)=>{
    cull(frustum);
    if(Math.hypot(cx-lastX,cz-lastZ)<5)return;
    lastX=cx;lastZ=cz;
    let n=0;
    function box(color,xyz,angle,width,height,depth,roll=0){
      // Matching fadeDetail's instance centre and 95 m cutoff, plus
      // the 5 m we can move before refreshing the cache.
      if((xyz[0]-cx)**2+(xyz[2]-cz)**2>100**2)return;
      if(n>=trim.instanceMatrix.count)throw Error("Chalet trim capacity exceeded");
      o.position.set(...xyz);o.rotation.set(0,angle,roll,'YXZ');o.scale.set(width,height,depth);o.updateMatrix();
      if(ground)ground.setX(n,land.height(xyz[0],xyz[2]));
      trim.setMatrixAt(n,o.matrix);trim.setColorAt(n++,tint.setHex(color));
    }
    for(const {x,z,w,d,h,station,edges,door,chimney} of walls){
      if(Math.hypot(x-cx,z-cz)>128+Math.hypot(w,d)/2)continue;
      if(chimney){
      const [u,v,y]=chimney;
      box(0x846c58,[u,y+.33,v],0,.61,1.35,.61);
      box(slate,[u,y+1,v],0,.81,.13,.81);
      box(white,[u,y+1.1,v],0,.83,.09,.83);
      }
      for(const edge of edges){
        const {length,point,angle,A,B,top,level,floors}=edge;
        if(length<.4)continue;
        const part=(color,u,y,v,w,h,d,roll)=>box(color,point(u,y,v),angle,w,h,d,roll);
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
        part(timber,mid,rise-.12,.61,span+.14,.21,.1,roll);
        part(white,mid,rise+.041,.28,span+.16,.18,.84,roll);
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
          }
        }
        // Drip edge and a metal leader clear of the balcony.
        if(length>4.3&&Math.abs(roll)<.06&&top-h>2){
          part(0x4b4a4a,mid,rise-.075,.70,length,.11,.14);
          const depth=.19;
          const [a,,b]=point(.19,h,depth),foot=land.height(a,b)-.16;
          if(foot<rise-.2)part(0x575657,.19,(foot+rise-.12)/2,depth,.1,rise-.12-foot,.1);
          part(0x575657,.19,rise-.15,(depth+.7)/2,.11,.11,Math.abs(depth-.7)+.12);
        }
        // Small attic light at the high end of gable boards.
        if(Math.abs(B-A)>1.85&&length>3&&Math.abs(roll)<.8){
          const u=A>B?.91:length-.91;
          part(0x331e18,u,top+.74,.048,.91,.94,.14);
          part(0xcfaa7e,u,top+.74,.12,.76,.79,.04);
          for(const side of [-1,1])part(0x29303c,u+side*.168,top+.74,.15,.29,.67,.04);
          part(white,u,top+.27,.15,1,.095,.25);
        }
        if(level>=2&&edge.bay>=1.85)for(let f=0;f<floors;f++)for(let k=0;k<edge.count;k++){
          if(!f&&door?.edge===edge&&door.k===k)continue;
          const u=edge.bay*(k+.5),y=h+(f+.348)*level;
          const style=(k+edge.offset)%6,width=edge.bay*([1,4].includes(style)?.72:.49);
          part(timber,u,y-.09,.11,width,.12,.24);
          part(white,u,y,.115,width+.035,.09,.28);
          const pane=edge.bay*([1,4].includes(style)?.636:.398);
          const high=.49*level;
          for(const sign of [-1,1])part(0x432f25,u+sign*pane/2,y+high/2,.061,.078,high,.116);
          part(0x4a3225,u,y+high,.073,pane+.19,.105,.155);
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
    trim.count=n;trim.instanceMatrix.needsUpdate=true;
    if(ground&&n){ground.clearUpdateRanges();ground.addUpdateRange(0,n);ground.needsUpdate=true}
    if(trim.instanceColor)trim.instanceColor.needsUpdate=true;
  };
}
