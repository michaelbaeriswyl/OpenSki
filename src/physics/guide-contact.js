import {guideCell,guideKey,capCenter,capHeight} from '../world/guides.js';

// Swept rider footprint including the marker cap, in metres. Soft posts
// never participate in solid clearance, spawn selection or fall recovery.
const radius=.46;
export function guideContact({cells},s,x,z,y,dt){
  const dx=s.x-x,dz=s.z-z,dy=s.y+s.air-y;
  const length=Math.hypot(dx,dz);
  if(s.guideHits?.length)s.guideHits=s.guideHits.filter(hit=>s.t-hit.release<.8);
  const left=guideCell(Math.min(x,s.x)-radius),right=guideCell(Math.max(x,s.x)+radius);
  const top=guideCell(Math.min(z,s.z)-radius),bottom=guideCell(Math.max(z,s.z)+radius);
  for(let i=left;i<=right;i++)for(let j=top;j<=bottom;j++){
    const poles=cells.get(guideKey(i,j));
    if(!poles)continue;
    for(const p of poles){
      const u=p.x-x,v=p.z-z;
      if(Math.abs(u)>radius+Math.abs(dx)||Math.abs(v)>radius+Math.abs(dz))continue;
      // Intersect the path with the upright post, including a jump
      // that descends through the cap during the horizontal crossing.
      const side=length?(u*dz-v*dx)/length:Math.hypot(u,v);
      if(Math.abs(side)>=radius)continue;
      const half=Math.sqrt(radius**2-side**2);
      const along=length?(u*dx+v*dz)/length:0;
      let entry=length?Math.max(0,(along-half)/length):0;
      let exit=length?Math.min(1,(along+half)/length):1;
      const clearance=p.y+capCenter+capHeight/2-y;
      if(dy>0)exit=Math.min(exit,clearance/dy);
      else if(dy<0)entry=Math.max(entry,clearance/dy);
      else if(clearance<0)continue;
      if(entry>exit)continue;
      const end=s.t-(1-exit)*dt;
      const previous=s.guideHits?.find(hit=>hit.id===p.id);
      if(previous){
        previous.release=Math.max(previous.release,end);
        continue;
      }
      if(!length)continue;
      const t=s.t-(1-entry)*dt,strength=half/radius;
      // Centre hits fold forward. A graze brushes out to the side.
      const a=side/radius;
      const hit={id:p.id,t,release:Math.max(t+.075,end),
        dx:(strength*dx+a*dz)/length,dz:(strength*dz-a*dx)/length,
        angle:strength*(.87+.54*Math.min(1,s.v/14))};
      (s.guideHits??=[]).push(hit);
      const loss=strength*Math.min(.025*s.v,.65);
      if(s.air){
        s.flat=Math.max(0,s.flat-loss);
        s.v=Math.hypot(s.flat,s.vy);
      }else s.v-=loss;
    }
  }
}
