import {structureGLSL} from './structure-shadows.js';
import {shadowGLSL} from './sun.js';

// Share the snow's live solar field, skeleton and local depth map. Leave
// only the uniforms read by the props so textures stay bound once.
export function propLight({sun,field,distant,caster,bones,flight,structureMap,structureMatrix,structureCenter,structureActive}){
  return {sun,field,distant,caster,bones,flight,structureMap,structureMatrix,structureCenter,structureActive};
}

export const propGLSL=shadowGLSL+structureGLSL+`
  uniform highp sampler2D field,distant;
  float propSun(vec3 point,float height,vec3 up){
    if(sun.y<=0.)return 0.;
    // The 2 m horizon stores the incoming ray above snow, not absolute
    // elevation. Let roofs and crossarms emerge above a low obstruction.
    vec2 uv=point.xz/6000.;
    float blocked=max(textureLod(field,uv,0.).b,textureLod(distant,uv,0.).r)*63.75;
    float light=1.-smoothstep(.0,2.5,blocked-max(0.,height));
    if(light<=0.)return 0.;
    // Offset nearly one bilinear footprint along the receiving normal.
    // The same lift meshes that read the depth map also write to it.
    float structure=structureShadow(point+.11*up);
    return light*(1.-max(structure,shadow(point).x));
  }
`;

// Markers, supports and terminal models all pivot at the snow line.
// Walls already have a per-vertex clearance. Trim is anchored per box.
export function receiveSun(mesh,light,ground='instanceMatrix[3].y'){
  if(!light)return;
  const mat=mesh.material,previous=mat.onBeforeCompile,key=mat.customProgramCacheKey();
  mat.customProgramCacheKey=()=>key+'-solar-'+ground;
  mat.onBeforeCompile=function(shader,renderer){
    previous.call(this,shader,renderer);
    Object.assign(shader.uniforms,light);
    const attr=ground==='trimGround'?'attribute float trimGround;':'';
    shader.vertexShader=attr+'varying float propGround;\n'+shader.vertexShader.replace('#include <project_vertex>',`
      #include <project_vertex>
      propGround=${ground};`);
    shader.fragmentShader='uniform vec3 sun; varying float propGround;\n'+propGLSL+
      shader.fragmentShader.replace('#include <lights_fragment_end>',`
        #include <lights_fragment_end>
        vec3 surfacePoint=cameraPosition-vViewPosition*mat3(viewMatrix);
        float beam=propSun(surfacePoint,surfacePoint.y-propGround,normal*mat3(viewMatrix));
        reflectedLight.directDiffuse*=beam;
        reflectedLight.directSpecular*=beam;`);
  };
}
