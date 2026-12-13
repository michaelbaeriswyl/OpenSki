import {propGLSL} from './prop-shade.js';
import * as T from 'three';

// Classify only real creases. The sign of the opposite vertex relative
// to the neighbouring face distinguishes a convex ridge from a valley.
export function contours(faces){
  const pending=new Map(),seen=new Set(),creases=[];
  const point=([x,z,y])=>new T.Vector3(x,y,z);
  for(const face of faces){
    const id=face.map(String).sort().join('/');
    if(seen.has(id))continue;
    seen.add(id);
    const vertices=face.map(point),plane=new T.Plane().setFromCoplanarPoints(...vertices);
    if(plane.normal.y<0)plane.negate();
    for(let i=0;i<3;i++){
      const ends=[face[i],face[(i+1)%3]],key=ends.map(String).sort().join('/');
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
  for(const {ends} of pending.values())creases.push({ends,kind:'eave'});
  return creases;
}

// Pack one small elevation-detail tile per building in a shared R8 map.
// Contours continue across triangulation seams without changing the survey.
function atlas(geometry,roofs,walls){
  const n=2048,data=new Uint8Array(n*n).fill(128);
  const uv=[],vents=[];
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
  for(const {u,v,i} of tiles){
    const {faces}=roofs[i],vent=walls[i].chimney??[-100,-100];
    for(const face of faces)for(const [x,z] of face){
      uv.push((x*scale+u)/n,(z*scale+v)/n);
      vents.push(vent[0],vent[1]);
    }
    for(const {ends:[[x,z],[a,b]],kind} of contours(faces)){
      const X=x*scale+u,Z=z*scale+v,dx=(a-x)*scale,dz=(b-z)*scale;
      const l=dx*dx+dz*dz;
      if(l<1)continue;
      const r=Math.ceil(scale*1.2);
      for(let j=Math.floor(Z+Math.min(0,dz))-r;j<=Z+Math.max(0,dz)+r;j++){
        for(let k=Math.floor(X+Math.min(0,dx))-r;k<=X+Math.max(0,dx)+r;k++){
          const px=k+.5-X,pz=j+.5-Z,t=T.MathUtils.clamp((px*dx+pz*dz)/l,0,1);
          const d=((px-t*dx)**2+(pz-t*dz)**2)/scale**2;
          if(d>1.44)continue;
          const value=kind==='ridge'?119*Math.exp(-6*d)-35*Math.exp(-1.6*d):
            kind==='eave'?65*Math.exp(-3*d)-145*Math.exp(-19*d):-118*Math.exp(-3.7*d);
          // Compare at the stored precision. At equal magnitude keep
          // the darker crease so intersecting strokes commute.
          const index=j*n+k,previous=data[index]-128,next=Math.round(value);
          if(Math.abs(next)>Math.abs(previous)||next===-previous&&next<0)data[index]=128+next;
        }
      }
    }
  }
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geometry.setAttribute('vent',new T.Float32BufferAttribute(vents,2));
  const map=new T.DataTexture(data,n,n,T.RedFormat);
  map.magFilter=T.LinearFilter;map.minFilter=T.LinearMipmapLinearFilter;
  map.generateMipmaps=true;map.needsUpdate=true;
  return map;
}

export function roofSnow(geometry,roofs,walls,sky,light){
  return new T.ShaderMaterial({
    side:T.DoubleSide,uniforms:{...sky,...light,contours:{value:atlas(geometry,roofs,walls)}},
    vertexShader:`attribute vec2 vent;
      ${light?'attribute float clearance; varying float above;':''}
      varying vec3 p,n;
      varying vec2 tile,stack;
      void main(){
        p=position;n=normal;tile=uv;stack=vent;
        ${light?'above=clearance;':''}
        gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`uniform sampler2D contours;
      uniform vec3 sun;
      uniform float noon;
      ${light?'varying float above;'+propGLSL:''}
      varying vec3 p,n;
      varying vec2 tile,stack;
      void main(){
        float d=distance(p,cameraPosition);
        float near=1.-smoothstep(56.,105.,d);
        float bank=(texture2D(contours,tile).r-.502)*near;
        vec3 up=n.y<0.?-n:n;
        vec2 q=p.xz;
        float drift=sin(q.x*1.14+sin(q.y*1.53))*.4+sin(q.y*2.12+.65*sin(q.x*3.5))*.24;
        drift+=.12*sin(6.8*q.y-3.5*q.x+2.*drift);
        vec2 wind=-normalize(sun.xz),gap=q-stack;
        float along=dot(gap,wind),side=abs(dot(gap,vec2(wind.y,-wind.x)));
        float occlusion=(1.-smoothstep(.23,.57+.06*max(along,0.),side))*smoothstep(-.28,.14,along)
          *(1.-smoothstep(.5,1.22,along*max(.15,dot(up,sun))))*(1.-smoothstep(65.,95.,d));
        float light=smoothstep(0.,.035,sun.y)*smoothstep(-.14,.84,dot(up,sun)+.067*near*drift)*(1.-occlusion);
        ${light?'light*=propSun(p,above,up);':''}
        vec3 snow=vec3(.386,.49,.69)*(.75+.25*up.y)+mix(vec3(.52,.298,.11),vec3(.49,.388,.24),noon)*light;
        snow+=bank*.43+.025*near*drift;
        gl_FragColor=vec4(mix(snow,vec3(.46,.46,.56),1.-exp(-d*d*.0000001764)),1.);
        #include <colorspace_fragment>
      }`
  });
}
