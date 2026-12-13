import {MathUtils,Quaternion,Vector3} from 'three';

// Keep the shell attached to the shoulders while its lower rings follow
// the waistband. Board hips face across the deck even when looking ahead.
export function fitJacket(mount,board){
  const body=mount.getObjectByName('shell');
  const panels=body.children.filter(m=>m.isMesh&&m.geometry.attributes.color&&
    ['jacket','trim'].includes(m.material.name)).map(m=>({
      geometry:m.geometry,rest:m.geometry.attributes.position.array.slice()
    }));
  const seat=body.children.find(m=>m.isMesh&&m.material.color.getHex()===0x192831);
  const hips=new Quaternion().setFromAxisAngle(new Vector3(0,1,0),board?-Math.PI/2:0);
  const local=new Quaternion(),v=new Vector3();
  for(const thigh of mount.getObjectsByProperty('name','thigh')){
    const p=thigh.geometry.attributes.position;
    for(let i=0;i<p.count;i++){
      const scale=1-(board?.11:.44)*MathUtils.smoothstep(p.getY(i),.59,.94);
      p.setX(i,p.getX(i)*scale);p.setZ(i,p.getZ(i)*scale);
    }
    thigh.geometry.computeVertexNormals();
  }
  return s=>{
    local.copy(body.quaternion).invert().multiply(hips);
    if(s.fall)local.slerp(new Quaternion(),s.fall.drop??0);
    seat.quaternion.copy(local);
    seat.position.set(0,-.078,-.012).applyQuaternion(local);
    seat.scale.set(.202,.122,.137);
    for(const {geometry,rest} of panels){
      const p=geometry.attributes.position;
      for(let i=0;i<p.count;i++){
        const x=rest[i*3],y=rest[i*3+1],z=rest[i*3+2];
        if(y>.18)continue;
        const w=1-MathUtils.smoothstep(y,-.073,.18);
        v.set(x*1.045,y+.074,z*1.12-.042).applyQuaternion(local);
        p.setXYZ(i,x+(v.x-x)*w,y+(v.y-y)*w,z+(v.z-z)*w);
      }
      p.needsUpdate=true;
      geometry.computeVertexNormals();
    }
  };
}
