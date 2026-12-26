import {powderLightGLSL} from './water.js';
import {propGLSL} from './prop-shade.js';
import * as T from 'three';

// Classify only real creases. The sign of the opposite vertex relative
// to the neighbouring face distinguishes a convex ridge from a valley.
export function contours(faces){
  const pending=new Map(),seen=new Set(),creases=[];
  const point=([x,z,y])=>new T.Vector3(x,y,z);
  for(const face of faces){
    // Reuse the survey coordinate strings for both incident edges.
    const keys=face.map(String),id=keys.slice().sort().join('/');
    if(seen.has(id))continue;
    seen.add(id);
    const vertices=face.map(point),plane=new T.Plane().setFromCoplanarPoints(...vertices);
    if(plane.normal.y<0)plane.negate();
    for(let i=0;i<3;i++){
      const next=(i+1)%3,ends=[face[i],face[next]],aKey=keys[i],bKey=keys[next];
      const key=aKey<bKey?aKey+'/'+bKey:bKey+'/'+aKey;
      const opposite=vertices[(i+2)%3],other=pending.get(key);
      if(!other){pending.set(key,{ends,plane,opposite});continue}
      pending.delete(key);
      if(plane.normal.dot(other.plane.normal)>.992)continue;
      // A narrow triangle can put its tip within 2 cm of the adjacent
      // plane even at a sharp fold. Test both sides regardless of order.
      const a=other.plane.distanceToPoint(opposite),b=plane.distanceToPoint(other.opposite);
      if(a*b>0&&Math.max(Math.abs(a),Math.abs(b))>.02)
        creases.push({ends,kind:a<0?'ridge':'valley'});
    }
  }
  for(const {ends,opposite,plane} of pending.values())creases.push({ends,kind:'eave',opposite,plane});
  return creases;
}

// Pack one small elevation-detail tile per building in a shared R8 map.
// Contours continue across triangulation seams without changing the survey.
const preparing=new WeakMap();
function roofTiles(roofs){
  const n=2048,data=new Uint8Array(n*n).fill(128);
  const tiles=roofs.map(({faces},i)=>{
    const pts=faces.flat(),xs=pts.map(p=>p[0]),zs=pts.map(p=>p[1]);
    const x=Math.min(...xs),z=Math.min(...zs);
    return {x,z,w:Math.max(...xs)-x,h:Math.max(...zs)-z,i};
  });
  const order=tiles.slice().sort((a,b)=>b.h-a.h);
  let scale=4;
  function pack(){
    let u=0,v=0,row=0;
    for(const t of order){
      const w=Math.ceil(t.w*scale)+12,h=Math.ceil(t.h*scale)+12;
      if(u+w>n){v+=row;u=row=0}
      if(v+h>n||w>n)return false;
      t.u=u+6-t.x*scale;t.v=v+6-t.z*scale;
      u+=w;row=Math.max(row,h);
    }
    return true;
  }
  while(!pack())scale*=.9;
  // Cache a rounded byte only where the whole interval rounds to it.
  // Eaves and valleys are monotone. Ridges have one turning point.
  const profiles={
    ridge:d=>119*Math.exp(-6*d)-35*Math.exp(-1.6*d),
    eave:d=>33*Math.exp(-2.4*d),
    valley:d=>-118*Math.exp(-3.7*d)
  };
  const steps=4096,uncertain=127,table={};
  for(const [kind,profile] of Object.entries(profiles)){
    const values=table[kind]=new Int8Array(Math.ceil(1.44*steps));
    let a=Math.round(profile(0));
    for(let i=0;i<values.length;i++){
      const b=Math.round(profile((i+1)/steps));
      values[i]=a===b?a:uncertain;
      a=b;
    }
  }
  table.ridge[Math.floor(steps*Math.log((119*6)/(35*1.6))/(6-1.6))]=uncertain;
  let cursor=0;
  function paint(){
    const tile=tiles[cursor++],{u,v,i}=tile;
    const folds=tile.folds=contours(roofs[i].faces);
    for(const {ends:[[x,z],[a,b]],kind} of folds){
      const X=x*scale+u,Z=z*scale+v,dx=(a-x)*scale,dz=(b-z)*scale;
      const l=dx*dx+dz*dz;
      if(l<1)continue;
      const r=Math.ceil(scale*1.2),values=table[kind],profile=profiles[kind];
      for(let j=Math.floor(Z+Math.min(0,dz))-r;j<=Z+Math.max(0,dz)+r;j++){
        for(let k=Math.floor(X+Math.min(0,dx))-r;k<=X+Math.max(0,dx)+r;k++){
          const px=k+.5-X,pz=j+.5-Z,t=T.MathUtils.clamp((px*dx+pz*dz)/l,0,1);
          const d=((px-t*dx)**2+(pz-t*dz)**2)/scale**2;
          if(d>1.44)continue;
          const value=values[Math.floor(d*steps)];
          // Compare at the stored precision. At equal magnitude keep
          // the darker crease so intersecting strokes commute.
          const index=j*n+k,previous=data[index]-128,next=value===uncertain?Math.round(profile(d)):value;
          if(Math.abs(next)>Math.abs(previous)||next===-previous&&next<0)data[index]=128+next;
        }
      }
    }
  }
  return {n,data,scale,tiles,paint,get done(){return cursor===tiles.length}};
}

// Roof contours only need the survey. Use short slices while the larger
// terrain layers download. A retry has its own survey and abort signal.
export function prepareRoofs(roofs,signal){
  if(!roofs.length||signal.aborted)return;
  const work=roofTiles(roofs);
  preparing.set(roofs,work);
  function slice(){
    if(signal.aborted||!preparing.has(roofs))return;
    const until=performance.now()+5;
    do work.paint();while(!work.done&&performance.now()<until);
    if(!work.done)setTimeout(slice,0);
  }
  slice();
}

function atlas(geometry,roofs,walls){
  const work=preparing.get(roofs)??roofTiles(roofs);
  preparing.delete(roofs);
  while(!work.done)work.paint();
  const {n,data,scale,tiles}=work;
  // Allocate the finished geometry once. Each eave has four inner
  // corners, three vertices per outer sample and six faces per span.
  let vertices=0,indices=0;
  for(const {i,folds} of tiles){
    vertices+=roofs[i].faces.length*3;
    indices+=roofs[i].faces.length*3;
    if(walls[i].station)continue;
    for(const f of folds)if(f.kind==='eave'){
      const [a,b]=f.ends,length=Math.hypot(b[0]-a[0],b[1]-a[1]);
      if(length<.01)continue;
      f.length=length;
      f.spans=Math.min(12,Math.ceil(length/2.6));
      vertices+=4+3*(1+f.spans);
      indices+=6+18*f.spans;
    }
  }
  const ground=geometry.getAttribute('clearance');
  const clear=ground&&new Float32Array(vertices);
  const uv=new Float32Array(vertices*2),vents=new Float32Array(vertices*2);
  const pos=new Float32Array(vertices*3),norm=new Int8Array(vertices*3);
  const offset=new Int16Array(vertices*3),index=new Uint32Array(indices);
  let written=0,at=0;
  function triangle(a,b,c){
    index[at++]=a;index[at++]=b;index[at++]=c;
  }
  for(const {u,v,i,folds} of tiles){
    const {faces}=roofs[i],vent=walls[i].chimney??[-100,-100];
    const wall=walls[i],start=wall.first;
    wall.first=at;
    let cursor=start;
    const lift=wall.station?0:.30;
    const gaps=new Map();
    function vertex(x,z,y,nx,ny,nz,gap,dx=0,dy=lift,dz=0){
      const a=written*2,b=written*3;
      uv[a]=(x*scale+u)/n;uv[a+1]=(z*scale+v)/n;
      // Stations have no chimney. Store local coordinates under
      // the service platform, well outside the surveyed X range.
      if(wall.site){
        const {x:X,z:Z,angle,upper}=wall.site,dx=x-X,dz=z-Z;
        vents[a]=-1000+dx*Math.cos(angle)-dz*Math.sin(angle);
        vents[a+1]=(dx*Math.sin(angle)+dz*Math.cos(angle))/(upper?5.5:7.5);
      }else{vents[a]=vent[0];vents[a+1]=vent[1]}
      pos[b]=x-dx;pos[b+1]=y-dy;pos[b+2]=z-dz;
      offset[b]=Math.round(dx*16000);offset[b+1]=Math.round(dy*16000);offset[b+2]=Math.round(dz*16000);
      norm[b]=Math.round(nx*127);norm[b+1]=Math.round(ny*127);norm[b+2]=Math.round(nz*127);
      if(ground)clear[written]=gap;
      return written++;
    }
    // Lift only the visible cap. Keep every join between survey facets.
    for(const face of faces)for(const p of face){
      const [x,z,y]=p,gap=ground?.getX(cursor)??0;
      const {normal}=geometry.attributes,sign=normal.getY(cursor)<0?-1:1;
      gaps.set(String(p),gap);
      index[at++]=vertex(x,z,y+lift,sign*normal.getX(cursor),sign*normal.getY(cursor),sign*normal.getZ(cursor),gap+lift);
      cursor++;
    }
    wall.core=at;
    if(!wall.station){
      // Join the two offset contours at each corner. Limit the length
      // of a mitre on the very acute ends of stepped wings.
      const joins=new Map();
      for(const f of folds)if(f.spans){
        const [a,b]=f.ends,dx=b[0]-a[0],dz=b[1]-a[1],len=f.length;
        const side=(f.opposite.x-a[0])*dz-(f.opposite.z-a[1])*dx>0?-1:1;
        const dir=new T.Vector2(side*dz/len,-side*dx/len);
        f.dir=dir;
        for(const p of f.ends){
          const k=String(p),sum=joins.get(k)??new T.Vector2();
          joins.set(k,sum.add(dir));
        }
      }
      for(const {ends:[a,b],dir,spans:count,plane} of folds)if(dir){
        const ends=[a,b].map(p=>{
          const m=joins.get(String(p)).clone().normalize();
          return m.multiplyScalar(1/Math.max(.68,m.dot(dir)));
        });
        const g0=gaps.get(String(a)),g1=gaps.get(String(b));
        // The inner seam uses exactly the same two endpoints as the
        // original triangle. Subdivide only the outer, wind-loaded edge.
        const first=written;
        for(const p of [a,b]){
          const {x,y,z}=plane.normal;
          vertex(p[0],p[1],p[2]+.30,x,y,z,gaps.get(String(p))+.30);
        }
        // Keep the underside closed after the timber fades at distance.
        for(const p of [a,b])vertex(p[0],p[1],p[2]-.075,0,-1,0,gaps.get(String(p))-.075,0,-.075);
        for(let j=0;j<=count;j++){
          const t=j/count,s=1-t,x=s*a[0]+t*b[0],z=s*a[1]+t*b[1],y=s*a[2]+t*b[2];
          const off=ends[0].clone().lerp(ends[1],t);
          const load=.065*Math.sin(x*1.23+z*.74)+.046*Math.sin(z*1.74-x*.67);
          const row=written;
          function rim(w,h,tilt){
            vertex(x+off.x*w,z+off.y*w,y+h,dir.x*Math.sin(tilt),Math.cos(tilt),dir.y*Math.sin(tilt),s*g0+t*g1+h,off.x*w,h,off.y*w);
          }
          rim(.45,.31+load,.18);
          rim(.68+load*.45,.21+load, .78);
          rim(.73+load*.42,-.035+load*.24,1.51);
          if(j){
            triangle(first,row-3,row);triangle(first+2,row+2,row-1);
            for(let k=row;k<row+2;k++){triangle(k-3,k-2,k);triangle(k,k-2,k+1)}
          }
        }
        triangle(first,written-3,first+1);triangle(first+2,first+3,written-1);
      }
    }
    wall.last=at;
  }
  geometry.setIndex(new T.BufferAttribute(index,1));
  geometry.setAttribute('position',new T.BufferAttribute(pos,3));
  geometry.setAttribute('normal',new T.BufferAttribute(norm,3,true));
  geometry.setAttribute('snowOffset',new T.BufferAttribute(offset,3));
  if(ground)geometry.setAttribute('clearance',new T.BufferAttribute(clear,1));
  geometry.setAttribute('uv',new T.BufferAttribute(uv,2));
  geometry.setAttribute('vent',new T.BufferAttribute(vents,2));
  const map=new T.DataTexture(data,n,n,T.RedFormat);
  map.magFilter=T.LinearFilter;map.minFilter=T.LinearMipmapLinearFilter;
  map.generateMipmaps=true;map.needsUpdate=true;
  return map;
}

export function roofSnow(geometry,roofs,walls,sky,light,grain){
  return new T.ShaderMaterial({
    side:T.DoubleSide,uniforms:{...sky,...light,roofGrain:{value:grain},contours:{value:atlas(geometry,roofs,walls)}},
    vertexShader:`attribute vec2 vent; attribute vec3 snowOffset;
      ${light?'attribute float clearance; varying float above;':''}
      varying vec3 p,n;
      varying vec2 tile,stack;
      void main(){
        // Taper to the surveyed surface before culling the skirt.
        float fade=smoothstep(135.,225.,distance(position,cameraPosition));
        p=position+snowOffset*((1.-fade)/16000.);
        n=normal;tile=uv;stack=vent;
        ${light?'above=clearance-fade*snowOffset.y/16000.;':''}
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }`,
    fragmentShader:'uniform float edRoof,edRoofWet;\n'+powderLightGLSL+`uniform sampler2D contours,roofGrain,skyLoss;
      uniform vec3 sun;
      uniform float noon;
      ${light?'varying float above;'+propGLSL:''}
      varying vec3 p,n;
      varying vec2 tile,stack;
      void main(){
        float d=distance(p,cameraPosition);
        float near=1.-smoothstep(56.,105.,d);
        // Keep ridge folds readable past the trim distance. Mipmaps soften
        // the silhouette detail as the roof retreats into the valley.
        float relief=1.-smoothstep(100.,225.,d);
        float bank=(texture2D(contours,tile).r-.502)*relief;
        vec3 up=normalize(n);
        vec2 q=p.xz;
        float drift=sin(q.x*1.14+sin(q.y*1.53))*.4+sin(q.y*2.12+.65*sin(q.x*3.5))*.24;
        drift+=.12*sin(6.8*q.y-3.5*q.x+2.*drift);
        vec2 wind=-normalize(sun.xz),gap=q-stack;
        // A pair of broad crosswind drifts, warped along the crest.
        // Differentiate their height in metres for stable moving light.
        vec2 u=vec2(.6,-.8),v=vec2(.8,.6);
        float x=dot(q,u),z=dot(q,v);
        float a=.96*x+.72*sin(1.42*z)+.73*sin(.58*x-.36*z);
        float b=1.84*z+.42*sin(1.8*x)+1.14*sin(.79*z+.22*x);
        vec2 grad=.116*cos(a)*(.96*u+1.0224*cos(1.42*z)*v+.73*cos(.58*x-.36*z)*(.58*u-.36*v))
                 +.055*cos(b)*(1.84*v+.756*cos(1.8*x)*u+1.14*cos(.79*z+.22*x)*(.79*v+.22*u))
                 +.014*cos(4.1*z-.7*x)*(4.1*v-.7*u);
        vec2 lee=gap-.31*u;
        grad-=.62*lee*exp(-1.95*dot(lee,lee))*near;
        vec3 local=normalize(up-vec3(grad.x,0.,grad.y)*up.y*relief);
        float along=dot(gap,wind),side=abs(dot(gap,vec2(wind.y,-wind.x)));
        // A square chimney casts onto the local pitch. Soften its far end
        // and fade the footprint with the trim mesh.
        float width=.31*(abs(wind.x)+abs(wind.y));
        float blur=.065+.045*max(0.,along);
        float slope=max(.1,dot(up,sun))/max(.2,up.y);
        float occlusion=(1.-smoothstep(width-blur,width+blur,side))*smoothstep(-.32,.04,along)
          *(1.-smoothstep(.59,.94,along*slope))*near;
        float base=max(abs(gap.x),abs(gap.y));
        float contact=1.-smoothstep(.29,.72,base+.08*drift);

        float daylight=smoothstep(0.,.035,sun.y);
        float beam=1.;
        float light=daylight*smoothstep(-.14,.84,dot(local,sun))*(1.-occlusion);
        ${light?'beam=propSun(p,above,up);':''}

        light*=beam;
        float blocked=daylight*(1.-beam*(1.-occlusion));
        float fill=.48+.52*local.y;
        vec3 snow=powderLight(fill,light);
        // The terrain crosses from fine powder to the cooler, coarser
        // snow field over the same distance interval.
        snow+=blocked*smoothstep(230.,850.,d)*fill*(vec3(.265,.36,.55)-vec3(.454,.484,.684));
        vec4 transfer=texture2D(skyLoss,q/6000.);
        vec3 basin=transfer.gab-vec3(128./255.,0.,128./255.);
        float returned=max(0.,dot(basin,sun))*smoothstep(0.,.07,sun.y);
        snow*=1.+(.72-.46*light)*(vec3(.90,.75,.56)*returned-.56*transfer.r);
        // Keep the same cool midday return as the open snow below.

        float shelter=1.-smoothstep(.75,.995,up.y);
        float twilight=(1.-daylight)*(.375-.28*shelter+.095*dot(up.xz,sun.xz));
        snow*=1.+twilight-blocked*(.062+.14*shelter);
        snow=mix(snow,snow*vec3(.86,.99,1.06)+vec3(.04,.065,.072),noon);
        // Wind packs uneven snow around the stack and exposed roof folds.
        // The sky near the low sun is brighter and warmer than the
        // opposite sky. Even in shade, each pitch faces a different sky.
        float horizon=dot(local.xz,sun.xz)*smoothstep(0.,.065,sun.y)*(1.-light);

        // Suppress the warm horizon facing the mountain in cast shade.
        // Keep the pitches distinct with cooler, directional sky fill.
        snow+=mix(vec3(.142,.110,.062),vec3(.084,.094,.118),blocked)*horizon;
        // Wind scours crests and deposits denser snow on the lee slope.
        float hollow=.5-.25*(sin(a)+sin(b));
        // Break the smooth mantle where wind catches the eaves.
        // The shared filtered atlas keeps this stable at skiing distance.
        vec3 frost=texture2D(roofGrain,q*vec2(.31,.43)+drift*.035).rgb-.5;
        float scuff=smoothstep(.016,.13,bank);
        snow+=bank*.21+(.039*drift-.086*hollow+frost.b*.126+frost.r*.051)*relief;
        snow*=1.-.14*scuff*smoothstep(.01,.22,frost.b+.19*drift);
        if(stack.x< -500.){
          // Snow sheltered under the service deck receives less sky.
          float side=abs(stack.x+1000.);
          float reach=max(side-3.84,5.*(abs(stack.y)-1.));
          float exposed=smoothstep(-.8,.95,reach+drift*.25+frost.b*.25);
          snow=mix(snow,vec3(dot(snow,vec3(.21,.72,.07))),.41)*(.39+.61*exposed);
          // The steel deck shelters part of the snow from new accumulation.
          snow*=1.-.59*(1.-exposed)*smoothstep(.08,.25,frost.b+.19*drift);
        }else if(relief>0. && edRoofWet>0. && up.y>0.){
          // Wind-packed patches and melt at the rolled eave catch a broad
          // sky reflection. The tighter solar glint follows the drift normal
          // and disappears in mountain, structure and chimney shadows.
          float crust=smoothstep(-.23,.28,.37*drift+bank+.32*frost.b-.21*frost.r);
          float wet=edRoofWet*relief*(.37+.63*crust)*smoothstep(0.,.32,up.y);
          vec3 eye=normalize(cameraPosition-p);
          vec3 ray=reflect(-eye,local);
          float grazing=1.-clamp(dot(eye,local),0.,1.);
          float align=clamp(dot(ray,sun),0.,1.);
          float lobe=pow(align,12.);
          float glint=lobe*(.26+.73*pow(lobe,7.))*daylight*beam*(1.-occlusion)
            *smoothstep(0.,.24,dot(local,sun));
          vec3 sky=mix(vec3(.37,.22,.21),vec3(.60,.78,.99),noon);
          sky=mix(sky,vec3(.09,.27,.64),smoothstep(.03,.62,ray.y));
          // Roll the specular peak off before it erases the roof relief.
          glint/=1.+glint*2.6;
          snow+=wet*(sky*(.034+.26*grazing*grazing)*(1.-transfer.r)
            +vec3(1.,.88,.71)*glint-snow*vec3(.21,.18,.145));
        }
        snow*=.16+.64*smoothstep(-.36,.02,up.y)+.20*smoothstep(.02,.63,up.y);
        snow*=1.-near*contact*vec3(.25,.21,.16);

        // Use the same shadow, midday and winter terms as the snow below.
        snow*=1.-blocked*vec3(.272,.248,.217);
        snow*=1.-.113*noon*blocked;
        snow*=1.-smoothstep(.035,.26,sun.y)*blocked*vec3(.239,.223,.205);
        float haze=1.-exp(-d*d*.0000001764);
        vec3 fog=mix(vec3(.46,.46,.56),mix(vec3(.24,.32,.53),vec3(.3,.51,.82),noon),blocked);
        haze=mix(haze,.82*(1.-exp(-d*.000113)),blocked);
        gl_FragColor=vec4(mix(max(snow,vec3(.003))*edRoof,fog,haze),1.);
        #include <colorspace_fragment>
      }`
  });
}
