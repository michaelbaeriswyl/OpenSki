import {Vector3} from 'three';

// The base meshes specify pairs of lower edge vertices, from nose to
// binding. Sample the posed edges so bends, pitch and plough are included.
export function runningBases(mount){
  const bases=[];
  mount.traverse(mesh=>{
    const range=mesh.userData.runningEdge;
    if(range)bases.push({mesh,...range});
  });
  return bases;
}

// Project the underside onto the axis across the actual glide. The deck
// already includes its brake yaw, edge angle, rocker and the terrain pitch.
// This avoids guessing the swept width from steering or brake pressure.
export function boardSweep({mesh,count},c,d){
  const m=mesh.matrixWorld.elements,pos=mesh.geometry.attributes.position;
  const a=c*m[0]+d*m[2],b=c*m[4]+d*m[6],e=c*m[8]+d*m[10];
  let lo=Infinity,hi=-Infinity;
  for(let i=0;i<count;i++){
    const w=a*pos.getX(i)+b*pos.getY(i)+e*pos.getZ(i);
    lo=Math.min(lo,w);hi=Math.max(hi,w);
  }
  return (hi-lo)*.5;
}

const left=new Vector3(),right=new Vector3();
function contactPoint({mesh,first,last,step,other},height,clearance){
  const pos=mesh.geometry.attributes.position;
  for(let i=first;i!==last;i+=step){
    left.fromBufferAttribute(pos,i).applyMatrix4(mesh.matrixWorld);
    right.fromBufferAttribute(pos,i+other).applyMatrix4(mesh.matrixWorld);
    if(left.y-height(left.x,left.z)<=clearance||right.y-height(right.x,right.z)<=clearance){
      return left.clone().lerp(right,.5);
    }
  }
}

// Extend only the live end of the groove. Archiving the tip positions
// would shift the entire wake sideways every time the rider steers.
export function trackFront(path,s,bases,height,contact){
  const row=path[0];
  if(!bases?.length||!row||row.skip||row.cut||(!s.skiSink&&(s.v<.08||path.length<2))||s.air||s.fall)return path;
  const noses=bases.map((base,i)=>{
    const nose=contactPoint(base,height,s.skiSink?Infinity:.009+(s.powder||0));
    if(!nose)return null;
    const p=row.tracksXZ[i];
    const x=(p[6]+p[9])*.5,z=(p[8]+p[11])*.5;
    const dx=nose.x-x,dz=nose.z-z;
    const steps=Math.ceil(Math.hypot(dx,dz)/.10);
    if(!steps)return null;
    if(contact)for(let j=0;j<=steps;j++){
      if(!contact.snow(x+dx*j/steps,z+dz*j/steps))return null;
    }
    return {x,z,dx,dz};
  });
  if(!noses.some(Boolean))return path;
  function section(t,opacity){
    const paint=row.paint.slice();
    for(let i=3;i<paint.length;i+=4)paint[i]*=opacity;
    const tracksXZ=row.tracksXZ.map((p,i)=>{
      const nose=noses[i];
      if(!nose)return p;
      const {x,z,dx,dz}=nose;
      const q=p.slice();
      // Narrow back to tip width as the centre moves out to the nose.
      const span=Math.hypot(p[9]-p[6],p[11]-p[8]);
      const taper=1-t*(.13+.87*(2*row.sweep/span));
      for(let j=0;j<p.length;j+=3){
        const u=x+t*dx+(p[j]-x)*taper,v=z+t*dz+(p[j+2]-z)*taper;
        q[j]=u;q[j+1]=height(u,v)+(p[j+1]-height(p[j],p[j+2]))*(1-.45*t);q[j+2]=v;
      }
      return q;
    });
    return {...row,tracksXZ,paint,depth:row.depth.map(d=>d*opacity)};
  }
  if(s.skiSink)return [section(1,.025),section(.85,.90),...path];return [section(1,.12),section(.72,.88),...path];
}
