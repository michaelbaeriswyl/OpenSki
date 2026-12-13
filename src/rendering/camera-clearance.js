import {MathUtils,Quaternion,Vector3} from 'three';
import {rootRadius} from '../world/spruce.js';

// Work in the horizontal plane of the chase boom. A hard ray hit alone
// would snap the camera several metres when rounding a corner. Ease in
// from either side of each obstacle, then damp only the release.
export function cameraClearance(land,camera){
  const walls=land.buildings.map(([x,z,w,d,,top],i)=>({
    x,z,r:Math.hypot(w,d)/2,top,rings:land.roofs[i].rings
  }));
  const posts=land.lifts.flatMap(l=>l.points.map(([x,z])=>({x,z,top:land.height(x,z)+11.25})));
  const right=new Vector3(),tilt=new Quaternion();
  let previous,shorten=0;
  return (s,dt)=>{
    const p=camera.position;
    const dx=p.x-s.x,dz=p.z-s.z,back=Math.hypot(dx,dz);
    if(back<.001)return;
    const x=dx/back,z=dz/back;
    const focus=s.y+s.air+.9,low=Math.min(p.y,focus);
    // Present a constant approach margin even for the long, narrow
    // portrait flight orbit. Sample its rising sightline at each stem.
    const feather=Math.max(3,back/2.6),rise=Math.max(0,p.y-focus)/back;
    const flying=s.air>0&&(s.sport==='flight'||s.sport==='speed');
    let length=back,above=0;
    // u measures distance behind the rider, v distance off axis.
    function limit(u,v,r){
      length=Math.min(length,above+Math.max(.03,u-r)+Math.max(0,-u)*9+Math.max(0,Math.abs(v)-r)*feather);
    }
    function stem(a,b,r,top){
      const u=a-s.x,v=b-s.z;
      const along=u*x+v*z;
      if(Math.abs(along)>back+r)return;
      above=Math.max(0,low+Math.max(0,along-r)*rise-top)*feather;
      if(above<length)limit(along,v*x-u*z,r);
    }
    for(const t of posts)stem(t.x,t.z,1,t.top+.4);
    for(let j=Math.max(0,Math.floor((s.z-back-4)/12));j<=Math.min(499,Math.floor((s.z+back+4)/12));j++){
      for(let i=Math.max(0,Math.floor((s.x-back-4)/12));i<=Math.min(499,Math.floor((s.x+back+4)/12));i++){
        const t=land.trees[i+500*j];
        if(t)stem(t.x,t.z,t.h*rootRadius+.45,t.y+t.h+.25);
      }
    }
    for(const wall of walls){
      const reach=wall.r+back+4;
      if(Math.abs(wall.x-s.x)>reach||Math.abs(wall.z-s.z)>reach)continue;
      // In flight the camera rises well above the rider. Check the
      // sightline at the surveyed wall, including where it clears the roof.
      const clearance=low-wall.top-.15;
      const crossing=flying&&rise>0&&clearance<0?-clearance/rise:0;
      above=flying?Math.max(0,clearance)*back/.75:Math.max(0,low-wall.top-1.2)*feather;
      if(above>=length)continue;
      // The limit is piecewise linear. Evaluate the endpoints and
      // each change of slope on the actual surveyed wall segment.
      const r=1.25;
      function wallLimit(u,v){
        if(flying)above=Math.max(0,clearance+Math.max(0,u)*rise)*back/.75;
        limit(u,v,r);
      }
      for(const ring of wall.rings){
        let u,v;
        for(let i=0;i<=ring.length;i++){
          const a=ring[i%ring.length][0]-s.x,b=ring[i%ring.length][1]-s.z;
          const h=a*x+b*z,k=b*x-a*z;
          wallLimit(h,k);
          if(i){
            const du=h-u,dv=k-v;
            if(u*h<0)wallLimit(0,v-u*dv/du);
            if(crossing&&(u-crossing)*(h-crossing)<0)wallLimit(crossing,v+(crossing-u)*dv/du);
            if((u-r-.03)*(h-r-.03)<0)wallLimit(r+.03,v+(r+.03-u)*dv/du);
            if((v-r)*(k-r)<0)wallLimit(u+(r-v)*du/dv,r);
            if((v+r)*(k+r)<0)wallLimit(u-(r+v)*du/dv,-r);
          }
          u=h;v=k;
        }
      }
    }
    shorten=dt&&previous===s.sport?Math.max(back-length,MathUtils.damp(shorten,0,8,dt)):back-length;
    previous=s.sport;
    if(shorten<.005){shorten=0;return}
    length=Math.max(.03,back-shorten);
    const dy=p.y-focus;
    p.x=s.x+x*length;p.z=s.z+z*length;
    p.y=Math.max(p.y,land.height(p.x,p.z)+1.45,focus+3.85-.49*length);
    // Follow the rider’s chest as the camera rises. Leave a little
    // more space at the bottom of the frame for the tails at close range.
    const pitch=Math.atan2(p.y-focus,length)-Math.atan2(dy,back)+.08*(1-MathUtils.smoothstep(length,0,3));
    camera.quaternion.premultiply(tilt.setFromAxisAngle(right.set(z,0,-x),-pitch));
  };
}
