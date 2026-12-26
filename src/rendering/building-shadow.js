import * as T from 'three';

// The terrain horizon has 2 m cells. Resolve individual eaves on the snow
// with a local orthographic depth map. Keep the original roof index since
// buildings outside the eye frustum can still shade the visible slope.
const size=1024,span=160,range=512;
const packDepth=`
  void main(){
    float z=gl_FragCoord.z*255.;
    gl_FragColor=vec4(floor(z)/255.,fract(z),1.,1.);
  }`;
export function buildingShadow(renderer){
  const world=new T.Scene();
  const camera=new T.OrthographicCamera(-span/2,span/2,span/2,-span/2,0,range);
  const map=new T.WebGLRenderTarget(size,size,{format:T.RGFormat,minFilter:T.NearestFilter,magFilter:T.NearestFilter});
  const matrix=new T.Matrix4(),anchor=new T.Vector3(),direction=new T.Vector3();
  const uniforms={buildingDepth:{value:map.texture,register},lightSpace:{value:matrix},buildingShadows:{value:false}};
  const right=new T.Vector3(),up=new T.Vector3(),frustum=new T.Frustum();
  let cached=false,pack;
  function register(walls,geo,wallIndex,roofs,roofIndex){
    function layer(source,index,snow){
      const g=new T.BufferGeometry();
      g.setAttribute('position',source.attributes.position);
      if(snow)g.setAttribute('snowOffset',source.attributes.snowOffset);
      g.setIndex(new T.BufferAttribute(index.slice(),1).setUsage(T.DynamicDrawUsage));
      const mat=new T.ShaderMaterial({
        side:T.DoubleSide,
        vertexShader:`
          ${snow?'attribute vec3 snowOffset;':''}
          void main(){
            vec3 p=position${snow?'+snowOffset/16000.':''};
            gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
          }`,
        fragmentShader:packDepth
      });
      const mesh=new T.Mesh(g,mat);
      mesh.frustumCulled=false;world.add(mesh);
      return g;
    }
    const skin=layer(geo,wallIndex,false),cap=layer(roofs,roofIndex,true);
    const shape=new T.BoxGeometry(),pose=new T.Object3D();
    const vents=new T.InstancedMesh(shape,new T.ShaderMaterial({
      vertexShader:`void main(){
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
      }`,
      fragmentShader:packDepth
    }),walls.length*2);
    vents.frustumCulled=false;world.add(vents);
    function stack(x,y,z,w,h){
      pose.position.set(x,y,z);pose.scale.set(w,h,w);pose.updateMatrix();
      vents.setMatrixAt(vents.count++,pose.matrix);
    }
    function commit(g,n){
      g.setDrawRange(0,n);
      g.index.clearUpdateRanges();
      if(n){g.index.addUpdateRange(0,n);g.index.needsUpdate=true}
    }
    // The shadow camera can move while the same static casters remain in view.
    const packed=[];
    pack=()=>{
      let count=0,changed=false;
      for(const house of walls)if(frustum.intersectsSphere(house.sphere)){
        if(packed[count]!==house)changed=true;
        packed[count++]=house;
      }
      if(!changed&&count===packed.length)return count>0&&cap.drawRange.count>0;
      packed.length=count;
      let a=0,b=0;vents.count=0;
      for(const house of packed){
        const {start,end,first,last}=house;
        if(house.chimney){
          const [x,z,y]=house.chimney;
          stack(x,y+.33,z,.61,1.35);
          stack(x,y+1.04,z,.83,.21);
        }
        skin.index.array.set(wallIndex.subarray(start,end),a);a+=end-start;
        cap.index.array.set(roofIndex.subarray(first,last),b);b+=last-first;
      }
      if(vents.count){
        vents.instanceMatrix.clearUpdateRanges();
        vents.instanceMatrix.addUpdateRange(0,vents.count*16);
        vents.instanceMatrix.needsUpdate=true;
      }
      commit(skin,a);commit(cap,b);
      return b>0;
    };
  }
  function update(center,sun){
    if(!pack||sun.y<=0){cached=false;uniforms.buildingShadows.value=false;return}
    if(cached&&direction.equals(sun)&&anchor.distanceToSquared(center)<144)return;
    direction.copy(sun);anchor.copy(center);
    right.crossVectors(camera.up,sun).normalize();
    up.crossVectors(sun,right);
    camera.position.copy(center);
    // World-locked texels keep the edge stationary during camera motion.
    for(const axis of [right,up]){
      const u=center.dot(axis)*size/span;
      camera.position.addScaledVector(axis,(Math.round(u)-u)*span/size);
    }
    camera.lookAt(camera.position.clone().sub(sun));
    camera.position.addScaledVector(sun,range/2);
    camera.updateMatrixWorld();
    matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(matrix);
    cached=true;
    uniforms.buildingShadows.value=pack();
    if(!uniforms.buildingShadows.value)return;
    const prior=renderer.getRenderTarget(),clear=renderer.getClearColor(new T.Color()),alpha=renderer.getClearAlpha();
    try{
      // White is beyond the far plane in packed RG depth. No coverage
      // channel is needed because every building fragment is opaque.
      renderer.setRenderTarget(map);renderer.setClearColor(0xffffff,1);renderer.render(world,camera);
    }finally{
      renderer.setClearColor(clear,alpha);renderer.setRenderTarget(prior);
    }
  }
  return {uniforms,update};
}

export const buildingGLSL=`
  uniform bool buildingShadows;
  uniform highp sampler2D buildingDepth;
  uniform mat4 lightSpace;
  float houseHit(ivec2 pixel,float depth){
    vec2 hit=texelFetch(buildingDepth,pixel,0).rg;
    float gap=(depth-dot(hit,vec2(1.,1./255.)))*${range}.;
    return hit.r==1.?0.:smoothstep(.025,.12,gap);
  }
  float buildingShade(vec3 point,float dist){
    if(!buildingShadows||dist>64.)return 0.;
    vec3 q=(lightSpace*vec4(point,1.)).xyz*.5+.5;
    if(max(abs(q.x-.5),abs(q.y-.5))>.497)return 0.;
    vec2 uv=q.xy*${size}.-.5;
    ivec2 i=ivec2(floor(uv));
    vec2 f=fract(uv);
    float a=mix(houseHit(i,q.z),houseHit(i+ivec2(1,0),q.z),f.x);
    float b=mix(houseHit(i+ivec2(0,1),q.z),houseHit(i+ivec2(1,1),q.z),f.x);
    return mix(a,b,f.y)*(1.-smoothstep(44.,64.,dist));
  }
`;
