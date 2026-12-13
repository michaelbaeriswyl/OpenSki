import {pistes,colors,halfWidth} from './pistes.js';

export const guideCell=x=>Math.floor(x/32);
export const guideKey=(i,j)=>i+256*j;
export const capCenter=1.56,capHeight=.27;

// Place flexible guides once for both the renderer and the rider.
// Inside a hairpin or crossing, check the entire groomed network.
export function courseGuides(land){
  const poles=[];
  for(const r of pistes){
    let next=14;
    for(let j=1;j<r.points.length;j++){
      const [x,z]=r.points[j-1],[u,v]=r.points[j],length=Math.hypot(u-x,v-z);
      if(!length)continue;
      const dx=(u-x)/length,dz=(v-z)/length;
      for(;next<length;next+=38)for(const side of [-1,1]){
        // Aim just outside the corduroy, leaving space for the cap.
        // A bend may need a small extra offset. At a merge skip the
        // inside guide instead of extending it across the other piste.
        for(const margin of [.55,1]){
          const offset=side*(halfWidth+margin);
          const a=x+dx*next-dz*offset,b=z+dz*next+dx*offset;
          if(land.packed(a,b)>.35)continue;
          if(!land.obstacle(a,b))poles.push({id:poles.length,x:a,y:land.height(a,b),z:b,color:colors[r.grade]});
          break;
        }
      }
      next-=length;
    }
  }
  // One centre per guide. Sweep the rider's expanded bounds across
  // all touched cells, even if a long step starts outside this cell.
  const cells=new Map();
  for(const pole of poles){
    const key=guideKey(guideCell(pole.x),guideCell(pole.z));
    if(!cells.has(key))cells.set(key,[]);
    cells.get(key).push(pole);
  }
  return {poles,cells};
}
