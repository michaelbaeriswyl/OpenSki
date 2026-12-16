import {clamp,full,inside,rad} from './terrain.js';
import {halfWidth,segments} from './pistes.js';

// Aim along the nearest run. Mapped segments can run in either direction.
function pisteAxis(x,z){
  let best=halfWidth**2,axis;
  segments(([a,b],[u,v])=>{
    const dx=u-a,dz=v-b,length2=dx*dx+dz*dz;
    if(!length2)return;
    const t=clamp(((x-a)*dx+(z-b)*dz)/length2,0,1);
    const distance=(a+t*dx-x)**2+(b+t*dz-z)**2;
    if(distance<best){best=distance;axis=Math.atan2(dx,-dz)}
  });
  return axis;
}

export function startHeading(land,x,z){
  const {bearing}=land.slope(x,z);
  const axis=pisteAxis(x,z),height=land.height(x,z);
  // Compare paths only on selection. Keep the tapped position fixed.
  let best=-Infinity,choice=bearing,clear=false;
  function consider(angle){
    const dx=Math.sin(angle),dz=-Math.cos(angle);
    if(!inside(full,x+24*dx,z+24*dz))return;
    const hit=land.sweep(x,z,24*dx,24*dz,0,0,true);
    if(clear&&hit)return;
    // Look past small ridges, but avoid starting uphill to reach a later drop.
    const near=height-land.height(x+8*dx,z+8*dz);
    const far=height-land.height(x+24*dx,z+24*dz);
    let score=Math.cos(angle-bearing)+clamp(near/3,-2,1)+clamp(far/6,-2,1);
    if(far<=0)score-=2;
    if(axis!=null){
      score+=3*Math.abs(Math.cos(angle-axis));
      for(const d of [6,12,18,24])score+=1.5*land.packed(x+d*dx,z+d*dz);
    }
    // Prefer a clear route. In dense woods favour room to steer before a hit.
    if(hit)score-=10*(1-hit.fraction);
    if((!clear&&!hit)||score>best){best=score;choice=angle;clear=!hit}
  }
  for(let i=0;i<36;i++)consider(bearing+10*i*rad);
  if(axis!=null){consider(axis);consider(axis+Math.PI)}
  return choice;
}
