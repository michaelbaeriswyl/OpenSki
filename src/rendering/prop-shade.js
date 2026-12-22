import {settings} from './look.js';
import {structureGLSL} from './structure-shadows.js';
import {shadowGLSL} from './sun.js';

// Share the snow's live solar field, skeleton and local depth map. Leave
// only the uniforms read by the props so textures stay bound once.
export function propLight({sun,field,distant,caster,bones,flight,structureMap,structureMatrix,structureCenter,structureActive,buildingDepth,
    edMarkerFinish={value:settings.markerFinish??1},edLiftFinish={value:settings.liftFinish??1}}){
  return {sun,field,distant,caster,bones,flight,structureMap,structureMatrix,structureCenter,structureActive,buildingDepth,edMarkerFinish,edLiftFinish};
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
    float structure=structureShadow(point+.11*max(1.,structureActive)*up);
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

// Lacquered guide poles and galvanised supports share the cheap diffuse
// pass. Use the live beam for the warm glint, never for the cool sky rim.
// Roll off the narrow lobe when a cylinder gets thinner than a few pixels.
export function coatedMetal(mesh,light,marker){
  receiveSun(mesh,light);
  if(!light)return;
  const mat=mesh.material,compile=mat.onBeforeCompile,key=mat.customProgramCacheKey();
  mat.customProgramCacheKey=()=>key+(marker?'-guide':'-tower');
  mat.onBeforeCompile=(shader,renderer)=>{
    compile.call(mat,shader,renderer);
    shader.uniforms.coatStrength=marker?light.edMarkerFinish:light.edLiftFinish;
    const varying='varying vec2 response;\n';
    const response=marker?`vec2((position.y-${marker.capCenter})/${marker.capHeight}+.5,1.-abs(normal.y))`:'coating';
    shader.vertexShader=(marker?'':'attribute vec2 coating;')+varying+shader.vertexShader.replace(
      '#include <begin_vertex>',`#include <begin_vertex>\n response=${response};`);
    shader.fragmentShader=varying+shader.fragmentShader;
    shader.fragmentShader='uniform float coatStrength;\n'+shader.fragmentShader.replace(
      '#include <opaque_fragment>',`
      vec3 eye=normalize(vViewPosition);
      vec3 mirror=reflect(-eye,normal)*mat3(viewMatrix);
      float edge=1.-saturate(dot(eye,normal));
      float daylight=smoothstep(-.1,.23,sun.y);
      float range=1.-smoothstep(${marker?'14.,54.':'48.,148.'},length(vViewPosition));
      float strength=coatStrength*range;
      vec3 sky=mix(vec3(.057,.067,.083),vec3(.021,.043,.081),smoothstep(-.1,.28,mirror.y));
      float spec=saturate(dot(mirror,sun));
      float gloss=spec*spec;
      gloss*=gloss; gloss*=gloss; gloss*=gloss;
      float lit=beam*smoothstep(0.,.04,sun.y)*saturate(dot(normal,mat3(viewMatrix)*sun)*4.);
      vec3 glint=vec3(1.,.88,.72)*lit*gloss*(.15+.52*gloss*gloss*range);
      vec3 rim=sky*(.38+.62*daylight)*(.36+2.6*edge*edge);
      ${marker?`
      // A rolled lip above a recessed joint. Keep it in local space
      // through a pole strike, then filter it away at riding distances.
      float joint=1.-smoothstep(.0,.16,abs(response.x+.016));
      float lip=smoothstep(.93,1.,response.x)*response.y;
      float closeUp=1.-smoothstep(4.,16.,length(vViewPosition));
      outgoingLight+=strength*(.76*rim+1.12*glint-.10*outgoingLight
        +closeUp*(lip*(.05+.13*lit)-.26*joint*outgoingLight));
      `:`
      // One shared material also draws the concrete feet and the snow.
      // Only the orange protective jackets get the warm vinyl response.
      outgoingLight+=strength*(response.x*(rim+glint-.15*outgoingLight)
        +response.y*(vec3(.078,.028,.002)*(.32+.68*lit)+.50*rim+.82*glint));
      `}
      #include <opaque_fragment>`);
  };
}
