import {buildingShadow} from './building-shadow.js';
import * as T from 'three';

// Render the same geometry and instance transforms seen in the main pass.
// Layer zero stays enabled. Layer one is reserved for lifts, markers and snow.
export function castStructure(...meshes){
  for(const mesh of meshes)mesh.layers.enable(1);
}

const size=2048,span=160,range=512;
export function structureShadows(renderer,scene){
  const camera=new T.OrthographicCamera(-span/2,span/2,span/2,-span/2,0,range);
  camera.layers.set(1);
  const map=new T.WebGLRenderTarget(size,size,{minFilter:T.NearestFilter,magFilter:T.NearestFilter});
  const transform=new T.Matrix4(),center=new T.Vector3(),anchor=new T.Vector3(),direction=new T.Vector3();
  const houses=buildingShadow(renderer);
  const uniforms={...houses.uniforms,
    structureMap:{value:map.texture},structureMatrix:{value:transform},
    structureCenter:{value:center},structureActive:{value:0}
  };
  // Pack depth to ~8 mm. A cable covers only a fraction of one texel.
  // Draw it behind solid casters so it cannot cut holes through a crossarm.
  const depth=new T.ShaderMaterial({
    side:T.DoubleSide,uniforms:{wire:{value:false}},
    vertexShader:`
      uniform bool wire;
      varying float depth,coverage;
      void main(){
        vec4 p=vec4(position,1.);
        #ifdef USE_INSTANCING
          p=instanceMatrix*p;
        #endif
        gl_Position=projectionMatrix*modelViewMatrix*p;
        depth=gl_Position.z*.5+.5;
        coverage=wire?.24:.94;
        if(wire)gl_Position.z=.99999;
      }`,
    fragmentShader:`
      varying float depth,coverage;
      void main(){
        if(depth<0.||depth>=1.)discard;
        float z=depth*255.;
        gl_FragColor=vec4(floor(z)/255.,fract(z),coverage,1.);
      }`
  });
  depth.onBeforeRender=(_renderer,_scene,_camera,_geometry,object)=>{
    depth.uniforms.wire.value=!!object.isLineSegments;
    depth.uniformsNeedUpdate=true;
  };
  const right=new T.Vector3(),up=new T.Vector3();
  let valid=false;
  let zoomScale=1;
  function update(x,y,z,sun,changed,air=0,snowCast){
    const next=air>(zoomScale===1?15:8)?3.35:1;
    if(next!==zoomScale){
      zoomScale=next;
      camera.zoom=1/next;
      camera.updateProjectionMatrix();
      valid=false;
    }
    center.set(x,y,z);
    houses.update(center,sun);
    uniforms.structureActive.value=sun.y>0?zoomScale:0;
    if(sun.y<=0){valid=false;return}
    if(valid&&!changed&&direction.equals(sun)&&anchor.distanceToSquared(center)<100)return;
    direction.copy(sun);
    anchor.copy(center);
    snowCast?.(zoomScale===1);
    // Snap both light-plane coordinates to whole texels. The fade follows
    // the player continuously, inside the unused 12 m border on every side.
    right.crossVectors(camera.up,sun).normalize();
    up.crossVectors(sun,right);
    camera.position.copy(center);
    for(const axis of [right,up]){
      const u=center.dot(axis)*size/(span*zoomScale);
      camera.position.addScaledVector(axis,(Math.round(u)-u)*span*zoomScale/size);
    }
    camera.lookAt(camera.position.clone().sub(sun));
    camera.position.addScaledVector(sun,range/2);
    camera.updateMatrixWorld();
    transform.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    const prior=renderer.getRenderTarget(),material=scene.overrideMaterial;
    try{
      scene.overrideMaterial=depth;
      renderer.setRenderTarget(map);
      renderer.render(scene,camera);
      valid=true;
    }finally{
      scene.overrideMaterial=material;
      renderer.setRenderTarget(prior);
    }
  }
  return {uniforms,update,target:map};
}

export const structureGLSL=`
  uniform highp sampler2D structureMap;
  uniform mat4 structureMatrix;
  uniform vec3 structureCenter;
  uniform float structureActive;
  float blockedByStructure(ivec2 pixel,float depth){
    vec3 hit=texelFetch(structureMap,pixel,0).rgb;
    float gap=(depth-dot(hit.rg,vec2(1.,1./255.)))*${range}.;
    return hit.b*smoothstep(.015,.08,gap);
  }
  float structureShadow(vec3 point,float centerDist){
    if(structureActive<=0.)return 0.;
    float dist=centerDist/structureActive;
    if(dist>=68.)return 0.;
    vec3 uvw=(structureMatrix*vec4(point,1.)).xyz*.5+.5;
    vec2 texel=uvw.xy*${size}.-.5;
    ivec2 p=ivec2(floor(texel));
    vec2 f=fract(texel);
    float a=mix(blockedByStructure(p,uvw.z),blockedByStructure(p+ivec2(1,0),uvw.z),f.x);
    float b=mix(blockedByStructure(p+ivec2(0,1),uvw.z),blockedByStructure(p+ivec2(1,1),uvw.z),f.x);
    float shade=mix(a,b,f.y);
    if(structureActive>1.)shade+=.073*smoothstep(0.,.12,shade)*(1.-smoothstep(.12,.25,shade));
    return shade*(1.-smoothstep(46.,68.,dist));
  }
  float structureShadow(vec3 point){
    return structureShadow(point,distance(point,structureCenter));
  }
`;
