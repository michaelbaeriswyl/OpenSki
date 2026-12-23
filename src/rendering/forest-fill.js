import {mountain,pisteLayer} from '../world/region.js';
import {roads,widths} from '../world/roads.js';

// One trunk per survey cell is an invariant of snow contact, camera,
// tree shadows, drop validation and the swept collision grid.
const cell=t=>Math.floor(t.x/12)+500*Math.floor(t.z/12);
const around=[-501,-500,-499,-1,1,499,500,501];

// Exclude complete corridor cells, including bends and end caps. A tree
// can be up to sqrt(4²+4²) metres away from its survey square's centre.
function reserve(land){
  const closed=new Uint8Array(250000);
  function line(points,margin){
    const r=margin+5.66;
    for(let k=0;k<points.length;k++){
      const [x,z]=points[k],[u,v]=points[k+1]??points[k];
      const dx=u-x,dz=v-z,length2=dx*dx+dz*dz;
      const right=Math.min(499,Math.floor((Math.max(x,u)+r)/12));
      const bottom=Math.min(499,Math.floor((Math.max(z,v)+r)/12));
      for(let j=Math.max(0,Math.floor((Math.min(z,v)-r)/12));j<=bottom;j++){
        for(let i=Math.max(0,Math.floor((Math.min(x,u)-r)/12));i<=right;i++){
          const a=i*12+6-x,b=j*12+6-z;
          const t=length2?Math.max(0,Math.min(1,(a*dx+b*dz)/length2)):0;
          if((a-dx*t)**2+(b-dz*t)**2<=r*r)closed[j*500+i]=1;
        }
      }
    }
  }
  for(const {points} of pisteLayer.runs)line(points,18);
  for(const {points,kind} of roads)line(points,8+widths[kind]*.5);
  for(const {points} of land.lifts)line(points,12);
  for(const [x,z,w,d] of land.buildings)line([[x,z]],Math.hypot(w,d)/2+9);
  for(const {x,z} of mountain.starts)line([[x,z]],35);
  // Never re-introduce a stem cleared by the original survey pass.
  for(const t of land.scatter)closed[cell(t)]=1;
  return closed;
}

function candidates(land){
  const closed=reserve(land),extra=[];
  const {trees,canopy}=land;
  // Select the same stems regardless of camera position or time of day.
  let seed=41379;
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223)>>>0)/4294967296;
  for(let j=1;j<499;j++)for(let i=1;i<499;i++){
    const index=i+j*500;
    if(closed[index])continue;
    const k=2*i+2000*j;
    let peak=k;
    for(const d of [1,1000,1001])if(canopy[k+d]>canopy[peak])peak=k+d;
    if(canopy[peak]<4)continue;
    // Require an existing stand around the missed canopy sample. Never
    // propagate from newly placed trees or bridge a clearing.
    let count=0,mean=0;
    for(const d of around){
      const t=trees[index+d];
      if(t){count++;mean+=t.h}
    }
    if(count<3)continue;
    const x=(peak%1000)*6+2+2*random(),z=Math.floor(peak/1000)*6+2+2*random();
    if(land.slope(x,z).degrees>42||land.packed(x,z)>0)continue;
    if(land.streets.sample(x,z)>-3)continue;
    if(around.some(d=>{
      const t=trees[index+d];
      return t&&(t.x-x)**2+(t.z-z)**2<6.5**2;
    }))continue;
    const h=Math.min(22,Math.max(5,.56*canopy[peak]+.44*mean/count)*(1+.12*random()));
    // Keep even the crown back from the lake and prevent two new stems
    // from clustering on opposite edges of adjacent 12 m cells.
    let safe=true;
    for(let dz=-8;dz<=8&&safe;dz+=2)for(let dx=-8;dx<=8;dx+=2){
      if(land.lake(x+dx,z+dz)){safe=false;break}
    }
    if(!safe)continue;
    extra.push({index,x,z,y:land.height(x,z),h,rank:random()});
    for(const d of around)closed[index+d]=1;
  }
  return extra;
}

// Fill the survey once, before the first frame. Both collision queries
// and rendering keep the same tree array. Generate candidates before
// writing any new stems so infill never propagates across an open run.
export function forestFill(land,amount){
  if(amount<=0||!land.canopy||!land.scatter)return;
  for(const {index,x,y,z,h,rank} of candidates(land)){
    if(rank>=amount)continue;
    const tree={x,y,z,h,infill:true,supplemental:true};
    land.trees[index]=tree;
    land.scatter.push(tree);
  }
}
