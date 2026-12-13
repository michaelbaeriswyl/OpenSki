import * as T from 'three';

// Each push leaves a small hollow with a feathered lip. Reuse the
// track material so snow boundaries clip pole and ski marks alike.
export function polePrints(scene,material,height){
  const capacity=96,sides=10,stride=1+3*sides;
  const geo=new T.BufferGeometry();
  const pos=new T.BufferAttribute(new Float32Array(capacity*stride*3),3);
  const tint=new T.BufferAttribute(new Float32Array(capacity*stride*4),4);
  geo.setAttribute('position',pos);geo.setAttribute('color',tint);
  const indices=[];
  for(let i=0;i<capacity;i++)for(let j=0;j<sides;j++){
    const start=i*stride,a=start+1+j,b=start+1+(j+1)%sides;
    indices.push(start,a,b);
    for(let k=0;k<2*sides;k+=sides){
      const u=a+k,v=b+k;
      indices.push(u,u+sides,v,v,u+sides,v+sides);
    }
  }
  geo.setIndex(indices);
  const mesh=new T.Mesh(geo,material);
  mesh.name='pole prints';mesh.frustumCulled=false;mesh.visible=false;
  scene.add(mesh);
  const y=new Float32Array(capacity*stride);
  let next=0,count=0;
  function stamp({x,z,yaw},loose){
    const base=next*stride,c=Math.cos(yaw),s=Math.sin(yaw);
    const radius=.073+.023*loose;
    function vertex(k,u,v,light,alpha){
      const a=x+c*u+s*v,b=z-s*u+c*v;
      y[k]=height(a,b)+.006;
      pos.setXYZ(k,a,y[k],b);
      tint.setXYZW(k,light?.94:.09,light?.97:.16,light?1:.25,alpha);
    }
    // The tip cuts a dark pocket before the basket pushes a small
    // ridge behind it. Give the shadow some width at chase distance.
    vertex(base,0,0,false,.61+.14*loose);
    for(let j=0;j<sides;j++){
      const angle=j*2*Math.PI/sides,back=Math.sin(angle);
      const u=radius*Math.cos(angle),v=radius*((1.64+.25*loose)*back+.45);
      vertex(base+1+j,u*.36,v*.36,false,.23+.15*loose);
      vertex(base+1+sides+j,u*.72,v*.72,true,(.16+.13*loose)*(1+.92*back));
      vertex(base+1+2*sides+j,u,v,true,0);
    }
    next=(next+1)%capacity;count=Math.min(count+1,capacity);
    tint.needsUpdate=true;
    geo.setDrawRange(0,count*sides*15);
    mesh.visible=true;
  }
  function update(compression){
    for(let i=0;i<count*stride;i++){
      pos.setY(i,y[i]-(compression?compression(pos.getX(i),pos.getZ(i)):0));
    }
    if(count)pos.needsUpdate=true;
  }
  return {stamp,update,clear(){count=next=0;mesh.visible=false;geo.setDrawRange(0,0)}};
}

// A trailing point cuts a much narrower line than a planted basket.
// Keep each short span independent so a lifted pole never joins two cuts.
export function poleScratches(scene,material,height){
  const capacity=128,stride=10;
  const geo=new T.BufferGeometry();
  const pos=new T.BufferAttribute(new Float32Array(capacity*stride*3),3);
  const tint=new T.BufferAttribute(new Float32Array(capacity*stride*4),4);
  const base=new Float32Array(capacity*stride);
  geo.setAttribute('position',pos);geo.setAttribute('color',tint);
  const indices=[];
  for(let i=0;i<capacity;i++)for(let j=0;j<4;j++){
    const a=i*stride+j;
    indices.push(a,a+1,a+5,a+5,a+1,a+6);
  }
  geo.setIndex(indices);
  const mesh=new T.Mesh(geo,material);
  mesh.name='pole scratches';mesh.frustumCulled=false;mesh.visible=false;
  scene.add(mesh);
  let next=0,count=0;
  function cut(x,z,u,v,loose){
    const dx=u-x,dz=v-z,len=Math.hypot(dx,dz);
    if(len<.001)return;
    const half=.039+.019*loose;
    const steps=Math.ceil(len/.36);
    for(let i=0;i<steps;i++){
      const start=next*stride;
      for(let j=0;j<stride;j++){
        const t=(i+(j<5?0:1))/steps,side=j%5-2;
        const offset=side*half*.5/len;
        const a=x+t*dx-dz*offset,b=z+t*dz+dx*offset;
        const k=start+j;
        base[k]=height(a,b)+.007;
        pos.setXYZ(k,a,base[k],b);
        if(!side)tint.setXYZW(k,.09,.16,.25,.41+.18*loose);
        else tint.setXYZW(k,.94,.97,1,Math.abs(side)===1?.15+.13*loose:0);
      }
      next=(next+1)%capacity;count=Math.min(capacity,count+1);
    }
    tint.needsUpdate=true;
    geo.setDrawRange(0,count*24);
    mesh.visible=true;
  }
  function update(compression){
    for(let k=0;k<count*stride;k++){
      pos.setY(k,base[k]-(compression?compression(pos.getX(k),pos.getZ(k)):0));
    }
    if(count)pos.needsUpdate=true;
  }
  return {cut,update,clear(){count=next=0;mesh.visible=false;geo.setDrawRange(0,0)}};
}
