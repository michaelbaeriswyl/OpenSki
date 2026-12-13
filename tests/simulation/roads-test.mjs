import assert from 'node:assert/strict';
import {roads,widths} from '../../src/world/roads.js';

export function checkRoads(land){
  const {sample}=land.streets;
  let metres=0,samples=0,missed=0,trees=0,shoulder=0;
  const errors=[];
  for(const {points,kind} of roads){
    const radius=widths[kind]/2;
    for(let j=1;j<points.length;j++){
      const [a,b]=points[j-1],[u,v]=points[j];
      const length=Math.hypot(u-a,v-b);
      if(!length)continue;
      metres+=length;
      const c=(u-a)/length,s=(v-b)/length;
      for(let k=0;k<=Math.ceil(length);k++){
        const t=Math.min(k,length),x=a+t*c,z=b+t*s;
        samples++;
        if(sample(x,z)<.65)missed++;
        for(const sign of [-1,1]){
          const margin=r=>sample(x-s*r*sign,z+c*r*sign);
          // Junctions may widen the road. Probe only isolated verges.
          if(margin(radius+1.2)>-.65)continue;
          let lo=0,hi=radius+1.2;
          for(let n=0;n<10;n++){
            const m=(lo+hi)/2;
            if(margin(m)>0)lo=m;
            else hi=m;
          }
          errors.push(Math.abs(radius-lo));shoulder++;
        }
      }
      // A trunk in an adjacent cell can still touch a verge. Check the
      // continuous centreline and both end caps, including its clearance.
      const minX=Math.floor((Math.min(a,u)-5)/12),maxX=Math.floor((Math.max(a,u)+5)/12);
      const minZ=Math.floor((Math.min(b,v)-5)/12),maxZ=Math.floor((Math.max(b,v)+5)/12);
      for(let x=Math.max(0,minX);x<=Math.min(maxX,499);x++)for(let z=Math.max(0,minZ);z<=Math.min(maxZ,499);z++){
        const tree=land.trees[z*500+x];
        if(!tree)continue;
        const along=(tree.x-a)*c+(tree.z-b)*s,cross=(tree.x-a)*s-(tree.z-b)*c;
        if(Math.hypot(cross,Math.max(0,-along,along-length))<radius+.78)trees++;
      }
    }
  }
  errors.sort((a,b)=>a-b);
  const p95=errors[Math.floor(.95*errors.length)];
  console.log('Roads',metres.toFixed(1),'m, missed',missed,'of',samples,'samples, verge p95',p95.toFixed(3),'m, trunk overlaps',trees);
  assert.equal(new Set(roads.map(r=>r.id)).size,172);
  assert.ok(Math.abs(metres-23484.47)<.01&&samples>23000&&shoulder>20000);
  assert.ok(!missed&&!trees&&p95<.16);
  // Named controls from independent road and street captures.
  assert.ok(sample(2417.97,2182.98)>2&&sample(2206.5,2068.86)>1);
  assert.ok(sample(4500,3540)<-3);
}
