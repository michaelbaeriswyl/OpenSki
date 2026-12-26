import {pisteLayer,mountain} from './region.js';
import {vectorGrid} from './vector-grid.js';
import {preparedRuns} from './runs.js';
export const pistes=preparedRuns();
export {trimFinish} from './approach.js';

export const colors={easy:'#1768cd',intermediate:'#ce301f',expert:'#1d1f27'};
export const levels={easy:'Blue',intermediate:'Red',expert:'Black'};
export function segments(visit,runs=pistes){
  for(const run of runs)for(let j=1;j<run.points.length;j++)
    visit(run.points[j-1],run.points[j],run);
}

// This is a display width, not a surveyed piste boundary. Map, snow,
// course markers and launch selection share the clipped lines.
export const pisteGrid=vectorGrid(pistes,2,2);
const {width:W,height:H,left,top}=pisteGrid;
export function pisteField(){
  const values=new Uint8Array(W*H);
  segments(([x,z],[u,v])=>{
    const dx=u-x,dz=v-z,len=dx*dx+dz*dz;
    if(!len)return;
    const a=Math.max(0,Math.floor((Math.min(x,u)-left-17)/2));
    const b=Math.max(0,Math.floor((Math.min(z,v)-top-17)/2));
    const c=Math.min(W,Math.ceil((Math.max(x,u)-left+17)/2));
    const d=Math.min(H,Math.ceil((Math.max(z,v)-top+17)/2));
    for(let j=b;j<d;j++)for(let i=a;i<c;i++){
      const X=i*2+left+1-x,Z=j*2+top+1-z;
      const t=Math.min(1,Math.max(0,(X*dx+Z*dz)/len));
      const mx=X-dx*t,mz=Z-dz*t;
      if(mx*mx+mz*mz>16*16)continue;
      const dist=Math.hypot(mx,mz);
      values[i+j*W]=Math.max(values[i+j*W],Math.round(255*(1-dist/16)));
    }
  });
  return values;
}
export const halfWidth=8;
// Bilinear sample at the same texel centres as the terrain shader. The
// transition straddles the poles, with full corduroy to about six metres.
export const feather=[.38,.62];
export function packedAt(field,x,z){
  const a=(x-left-1)/2,b=(z-top-1)/2;
  if(a<0||b<0||a>=W-1||b>=H-1)return 0;
  const i=Math.floor(a)+W*Math.floor(b),u=a%1,v=b%1;
  const level=((field[i]*(1-u)+field[i+1]*u)*(1-v)+(field[i+W]*(1-u)+field[i+W+1]*u)*v)/255;
  const t=Math.max(0,Math.min(1,(level-feather[0])/(feather[1]-feather[0])));
  return t*t*(3-2*t);
}

// Work on the shared 12 m scatter grid after generation. Retained trees
// keep the same centres and heights. Include closed end caps at bends.
export function clearPistes(trees){
  segments(([x,z],[u,v])=>{
    const dx=u-x,dz=v-z,len=dx*dx+dz*dz;
    const pad=halfWidth+.28*32+.25;
    const a=Math.max(0,Math.floor((Math.min(x,u)-pad)/12));
    const b=Math.max(0,Math.floor((Math.min(z,v)-pad)/12));
    const c=Math.min(499,Math.floor((Math.max(x,u)+pad)/12));
    const d=Math.min(499,Math.floor((Math.max(z,v)+pad)/12));
    for(let j=b;j<=d;j++)for(let i=a;i<=c;i++){
      const tree=trees[j*500+i];
      if(!tree)continue;
      const X=tree.x-x,Z=tree.z-z;
      const t=len?Math.min(1,Math.max(0,(X*dx+Z*dz)/len)):0;
      // Include maximum near branch and far billboard radii plus a buffer.
      if(Math.hypot(X-dx*t,Z-dz*t)<=halfWidth+.28*tree.h+.25)trees[j*500+i]=undefined;
    }
  },pisteLayer.runs); // keep the stations clear of trees too
}

const first=mountain.starts[0];
export const topLift={...first,heading:first.heading*Math.PI/180};

// Use the uppermost named segment and find a clear, descending launch
// with room for a straight glide. Preserve partial and mixed grades.
export function starts(land){
  const names=[...new Set(pistes.map(r=>r.name).filter(Boolean))];
  const drops=[];
  for(const name of names){
    const runs=pistes.filter(r=>r.name===name);
    let best;
    for(const run of runs)for(let i=1;i<run.points.length;i++){
      const [x,z]=run.points[i-1],[u,v]=run.points[i],length=Math.hypot(u-x,v-z);
      if(length<12)continue;
      const dx=(u-x)/length,dz=(v-z)/length;
      for(let t=0;t<length-10;t+=3){
        const a=x+t*dx,b=z+t*dz,y=land.height(a,b);
        if(best&&best.height>=y)continue;
        if(y-land.height(a+dx*12,b+dz*12)<.7||land.obstacle(a,b))continue;
        // The chase camera needs an unobstructed approach at spawn.
        if(land.sweep(a,b,dx*28,dz*28,0,0,true)||land.sweep(a,b,-dx*10,-dz*10,0,0,true))continue;
        const heading=Math.atan2(dx,-dz);
        best={name,x:a,z:b,height:y,heading,ref:run.ref,
          grade:run.grade,grades:[...new Set(runs.map(r=>levels[r.grade]))].join(' / ')};
      }
    }
    if(best)drops.push(best);
  }
  return drops.sort((a,b)=>b.height-a.height);
}
