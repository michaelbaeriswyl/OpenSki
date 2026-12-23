import * as T from 'three';

// Round pockets of settled snow tucked into the 50 cm collision margin.
// Use the terrain's own snow, direct light, shadows and foundation shading.
export function snowBanks(scene,material,land,walls){
  const geometry=new T.BufferGeometry(),mesh=new T.Mesh(geometry,material);
  mesh.name='Foundation drifts';
  mesh.visible=false;
  scene.add(mesh);
  // The chalet cache refreshes after 5 m. Load the full 52 m blend,
  // plus travel and the outermost vertex, before anything becomes visible.
  const reach=155+17;
  let capacity=0,pos,normal,index;
  function reserve(vertices){
    if(vertices<=capacity)return;
    capacity=Math.max(8192,T.MathUtils.ceilPowerOfTwo(vertices));
    const attr=()=>new T.BufferAttribute(new Float32Array(capacity*3),3).setUsage(T.DynamicDrawUsage);
    const Index=capacity>65535?Uint32Array:Uint16Array;
    geometry.dispose();
    pos=attr();normal=attr();
    index=new T.BufferAttribute(new Index(capacity/4*18),1).setUsage(T.DynamicDrawUsage);
    geometry.setAttribute('position',pos);
    geometry.setAttribute('normal',normal);
    geometry.setIndex(index);
    geometry.boundingSphere=new T.Sphere();
  }
  const near=[],cache=new Map();
  let oldX=Infinity,oldZ=Infinity;
  const smooth=T.MathUtils.smoothstep;
  return (cx,cz)=>{
    if(Math.hypot(cx-oldX,cz-oldZ)<11)return;
    oldX=cx;oldZ=cz;near.length=0;
    for(const wall of walls){
      const d=(cx-wall.x)**2+(cz-wall.z)**2;
      if(d<(reach+wall.sphere.radius)**2)near.push(wall);
    }
    // Reuse the existing GPU buffers while the set of nearby buildings is stable.
    if(near.length===cache.size&&near.every(w=>cache.has(w)))return;
    // Keep the expensive DEM and section samples only while nearby.
    for(const wall of cache.keys())if(!near.includes(wall))cache.delete(wall);
    if(!near.length){mesh.visible=false;return}
    // Never drop an entire wall when entering a dense village.
    let vertices=0;
    for(const wall of near)for(const edge of wall.edges){
      if(!edge.inner&&edge.length>=.001)vertices+=4*(Math.ceil(edge.length/.325)+2+1);
    }
    reserve(vertices);
    let n=0,k=0;
    const bounds=new T.Box3(),vertex=new T.Vector3();
    for(const wall of near){
      const {door,station,edges}=wall;
      for(const edge of edges){
        const {inner,point,length,angle,count,bay}=edge;
        if(inner||length<.001)continue;

        const steps=Math.ceil(length/.325)+2;
        let sections=cache.get(wall);
        if(!sections)cache.set(wall,sections=new Map());
        let out=sections.get(edge);
        if(!out){
          sections.set(edge,out=new Float32Array((steps+1)*24));
          let p=0;
          const gate=(Math.floor(count/2)+.5)*bay
          const [gx,,gz]=point(gate,0,.33)
          const entry=station&&bay>=2.2&&edge.top-edge.level-(Math.ceil(land.height(gx,gz)*2)/2-.12)>=2.45
          const entrance=entry?(Math.floor(count/2)+.5)*bay:door?.edge===edge?door.u:Infinity;
          const c=Math.cos(angle),s=-Math.sin(angle);
          for(let i=0;i<=steps;i++){
            const u=i===0?-.26:i===steps?length+.26:length*(i-1)/(steps-2);
            const [px,,pz]=point(u,0);

            const amount=smooth(Math.min(u,length-u),-.26,.06)*smooth(Math.abs(u-entrance),1.13,1.72);
            // Big slumps below the eave alternate with compact scallops.
            // Keep entrances free and stay inside the ski collision margin.
            const a=px*1.24+pz*.93,b=px*2.87-pz*3.41,d=px*.83-pz*1.45;
            const broad=.49+.28*Math.sin(a)+.23*Math.sin(d);
            const cap=.5+.5*Math.sin(b);
            // The downpipe stands 19 cm out from the first corner. Settle a
            // compact mound there even where the long drift is shallow.
            const corner=length>2.2?1-smooth(Math.min(Math.abs(u-.19),length-u),.05,.97):0;
            const pile=.64*broad+.36*cap;
            const width=.35+.54*pile+.14*broad+.24*corner;
            // Keep the upper surface clear of the actual window ledge.
            const opening=edge.windows?.[Math.floor(u/bay)];
            // Leave the jamb and corner clear of the window height limit.
            const sill=opening&&Math.abs(u-opening.u)<Math.min(.88,bay*.4)&&edge.level-opening.rise>=1.55
              ?wall.h+.348*edge.level+.652*opening.rise:Infinity;
            const rise=amount*(station?.88:1)*Math.min(.63,.15+.19*broad+.32*pile*pile+corner*(.19-.1*pile));
            const grad=.28*(1.24*c+.93*s)*Math.cos(a)+.23*(.83*c-1.45*s)*Math.cos(d);
            const tangent=amount*(.19*grad+.72*pile*(.64*grad+.18*(2.87*c-3.41*s)*Math.cos(b)));
            function row(v,y,slope){
              const x=px-s*v,z=pz+c*v;
              const snow=land.height(x,z)-.019;
              y=Math.min(y,Math.max(.055,(sill-.09-snow)/1.4));
              out[p++]=x;out[p++]=snow;out[p++]=z;
              out[p++]=y;out[p++]=c*tangent-s*slope;out[p++]=s*tangent+c*slope;
            }
            row(-.04,rise*(.74+.16*cap),.74*rise);
            row(.085+.095*pile+.045*corner,rise,-rise*.08);
            row(width*(.54+.11*cap),rise*(.41+.19*cap),-1.93*rise/width);
            row(width,0,0);
          }

        }
        for(let i=0,p=0;i<=steps;i++){
          if(i)for(let j=n;j<n+3;j++){
            const t=index.array;
            t[k++]=j-4;t[k++]=j;t[k++]=j-3;
            t[k++]=j-3;t[k++]=j;t[k++]=j+1;
          }
          for(let j=0;j<4;j++,p+=6){
            vertex.set(out[p],out[p+1],out[p+2]);
            bounds.expandByPoint(vertex);
            pos.setXYZ(n,vertex.x,vertex.y,vertex.z);
            vertex.y+=out[p+3];
            bounds.expandByPoint(vertex);
            normal.setXYZ(n++,out[p+4],5+out[p+3],out[p+5]);
          }
        }
      }
    }
    mesh.visible=k>0;
    if(!k)return;
    bounds.getBoundingSphere(geometry.boundingSphere);
    geometry.setDrawRange(0,k);
    for(const a of [pos,normal,index]){
      a.clearUpdateRanges();a.addUpdateRange(0,a===index?k:3*n);
      a.needsUpdate=true;
    }
  };
}
