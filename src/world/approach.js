import {contains} from './footprint.js';

function trimEnd(points,blocked){
  while(points.length>1&&blocked(points.at(-1))){
    const [x,z]=points.pop(),[a,b]=points.at(-1),len=Math.hypot(a-x,b-z);
    for(let t=.5;t<len;t+=.5){
      const p=[x+(a-x)*t/len,z+(b-z)*t/len];
      if(!blocked(p)){points.push(p);return}
    }
  }
}
// A station can have separate buildings with a short gap between them.
// Scan only the final approach. End before the first blocked part, leaving
// the downloaded line untouched and never drawing a path around a building.
export function trimFinish(points,blocked){
  // Leave short connectors intact.
  let length=0;
  for(let j=1;j<points.length&&length<100;j++)length+=Math.hypot(points[j][0]-points[j-1][0],points[j][1]-points[j-1][1]);
  if(length<100)return;
  let remaining=20,cut;
  for(let i=points.length-1;i>0&&remaining>0;i--){
    const [x,z]=points[i], [a,b]=points[i-1],len=Math.hypot(a-x,b-z);
    for(let t=0;t<Math.min(len,remaining);t+=.5){
      const u=x+(a-x)*t/len,v=z+(b-z)*t/len;
      if(blocked([u,v]))cut={i,u,v};
    }
    remaining-=len;
  }
  if(cut){
    points.splice(cut.i,points.length,[cut.u,cut.v]);
    trimEnd(points,blocked);
  }
}

export function prepareRuns(runs,features){
  // Some source ways begin or end inside lift stations. Trim only those
  // approaches along their existing lines. Leave the download unchanged,
  // and never invent a detour or move a surveyed obstacle.
  const towers=features.lifts.flatMap(l=>l.points);
  function nearStation([x,z],margin=1.5){ // additional lateral room for steering, in metres
    if(towers.some(([a,b])=>(a-x)**2+(b-z)**2<=(.72+margin)**2))return true;
    return features.buildings.some(([a,b,w,d],i)=>
      (a-x)**2+(b-z)**2<=(Math.hypot(w,d)/2+.5+margin)**2&&
      contains(features.roofs[i].rings,x,z,.5+margin));
  }
  return runs.flatMap(run=>{
    const points=run.points.slice();
    trimEnd(points,nearStation);
    trimFinish(points,p=>nearStation(p,0));
    trimEnd(points.reverse(),nearStation);
    return points.length>1?[{...run,points:points.reverse()}]:[];
  });
}
