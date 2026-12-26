import {contains} from '../world/footprint.js';
// Sweep the skier's horizontal footprint. Object radii and roof margins
// include the same clearance as the map's drop check.
const {min,max,sqrt,floor,abs}=Math;

// Point-query terrain providers have no geometry to intersect. Bound the
// unobserved distance, then bracket the first occupied point.
export function sampleSweep(land,x,z,dx,dz){
  const n=max(1,Math.ceil(Math.hypot(dx,dz)/.05));
  for(let j=1;j<=n;j++){
    const kind=land.obstacle(x+dx*j/n,z+dz*j/n);
    if(!kind)continue;
    let lo=(j-1)/n,hi=j/n;
    for(let i=0;i<10;i++){
      const m=(lo+hi)/2;
      if(land.obstacle(x+m*dx,z+m*dz))hi=m;
      else lo=m;
    }
    return {kind,fraction:lo};
  }
}

// Return the time interval inside one slab. The two local axes of an
// oriented hut and its roof height all need to overlap in time.
function slab(x,v,r){
  if(abs(v)<1e-12)return abs(x)<=r?[0,1]:[1,0];
  const a=(-r-x)/v,b=(r-x)/v;
  return [min(a,b),max(a,b)];
}

const tile=v=>floor(v/64);
// Share the swept-contact index with tree placement and drop selection.
// A point query only needs footprints touching its own 64 m cell.
export function hutIndex(huts){
  const cells=new Map(),empty=[];
  // Index x and z separately so repeated point queries need no string keys.
  for(const h of huts){
    h.radius=Math.hypot(h.w/2+.5,h.d/2+.5);
    // Index all touched cells in survey order to preserve ties.
    for(let i=tile(h.x-h.radius);i<=tile(h.x+h.radius);i++){
      if(!cells.has(i))cells.set(i,new Map());
      const column=cells.get(i);
      for(let j=tile(h.z-h.radius);j<=tile(h.z+h.radius);j++){
        if(!column.has(j))column.set(j,[]);
        column.get(j).push(h);
      }
    }
  }
  return (x,z)=>cells.get(tile(x))?.get(tile(z))??empty;
}

export function collider(huts,poles,trees,lake,height,hutsAt=hutIndex(huts)){
  const towers=poles.map(([x,z])=>({x,z,top:height(x,z)+11.25}));
  for(const h of huts){
    // The roof projection has a measured peak. Only synthetic
    // rectangular fixtures need an inferred minimum building height.
    h.top=(h.rings?h.y:max(h.y,height(h.x,h.z)+2.6+min(3,h.d*.24)))+.25;
  }
  return (x,z,dx,dz,y,dy,grounded=false)=>{
    let best;
    function consider(kind,entry,exit,top){
      // Grounded obstacles use the exact same footprint as the drop map.
      // Altitude matters only in flight, e.g. a jump across the lake edge.
      if(!grounded){
        if(dy<0)entry=max(entry,(top-y)/dy);
        else if(dy>0)exit=min(exit,(top-y)/dy);
        else if(y>top)return;
      }
      entry=max(0,entry);
      if(entry<=min(1,exit)&&(!best||entry<best.fraction))best={kind,fraction:entry};
    }
    const len2=dx*dx+dz*dz;
    function circle(kind,cx,cz,r,top){
      const u=x-cx,v=z-cz;
      if(abs(u)>r+abs(dx)||abs(v)>r+abs(dz))return;
      const c=u*u+v*v-r*r;
      if(!len2){
        if(c<=0)consider(kind,0,1,top);
        return;
      }
      const b=dx*u+dz*v,disc=b*b-len2*c;
      if(disc<0)return;
      const span=sqrt(disc);
      consider(kind,(-b-span)/len2,(-b+span)/len2,top);
    }
    // Fixed ticks usually stay inside one convex cell. For long
    // sweeps and cell crossings use the full original narrow phase.
    const local=tile(x)===tile(x+dx)&&tile(z)===tile(z+dz);
    const nearby=local?hutsAt(x,z):huts;
    for(const h of nearby){
      const u=x-h.x,v=z-h.z;
      if(abs(u)>h.radius+abs(dx)||abs(v)>h.radius+abs(dz))continue;
      const a=slab(u*h.c-v*h.s,dx*h.c-dz*h.s,h.w/2+.5);
      const b=slab(u*h.s+v*h.c,dx*h.s+dz*h.c,h.d/2+.5);
      const enter=max(a[0],b[0],0),exit=min(a[1],b[1],1);
      if(enter>exit)continue;
      if(!h.rings){consider('Building',enter,exit,h.top);continue}
      // A downward flight may enter the building volume after it has
      // already crossed a wall. Start testing at roof altitude.
      const t=!grounded&&dy<0?max(enter,(h.top-y)/dy):enter;
      if(t>exit)continue;
      if(contains(h.rings,x+dx*t,z+dz*t,.5)){
        consider('Building',t,exit,h.top);continue;
      }
      for(const ring of h.rings)for(let i=0;i<ring.length;i++){
        const [px,pz]=ring[i],[qx,qz]=ring[(i+1)%ring.length];
        circle('Building',px,pz,.5,h.top);
        const l=Math.hypot(qx-px,qz-pz);
        if(!l)continue;
        const c=(qx-px)/l,s=(qz-pz)/l;
        const along=slab((x-px)*c+(z-pz)*s-l/2,dx*c+dz*s,l/2);
        const across=slab((z-pz)*c-(x-px)*s,dz*c-dx*s,.5);
        consider('Building',max(along[0],across[0]),min(along[1],across[1]),h.top);
      }
    }
    for(const p of towers)circle('Lift tower',p.x,p.z,.72,p.top);
    const x0=min(x,x+dx),x1=max(x,x+dx),z0=min(z,z+dz),z1=max(z,z+dz);
    for(let j=max(0,floor((z0-.78)/12));j<=min(499,floor((z1+.78)/12));j++){
      for(let i=max(0,floor((x0-.78)/12));i<=min(499,floor((x1+.78)/12));i++){
        const t=trees[500*j+i];
        if(t)circle('Tree',t.x,t.z,.78,t.y+t.h);
      }
    }
    if(!lake)return best; // Solid winter surface
    // A short step can cross a corner of a 2 m lake cell without ending in it.
    for(let j=floor(z0/2);j<=floor(z1/2);j++)for(let i=floor(x0/2);i<=floor(x1/2);i++){
      const u=i*2+1,v=j*2+1;
      if(!lake(u,v))continue;
      const a=slab(x-u,dx,1),b=slab(z-v,dz,1);
      consider('Lake',max(a[0],b[0]),min(a[1],b[1]),height(u,v)+.05);
    }
    return best;
  };
}
