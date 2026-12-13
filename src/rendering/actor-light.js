import * as T from 'three';
import {treeShadeGLSL} from './tree-shade.js';

// The horizon stores clearance above snow. Keep the 2 m DEM under the
// athlete (including both wingtips) so each fragment can recover its
// own height. Recenter in whole cells, with identical overlapping values.
const size=20;
export function actorLight(land,forest,sun){
  const data=new Float32Array(size*size),corner=new T.Vector2(Infinity,Infinity);
  const ground=new T.DataTexture(data,size,size,T.RedFormat,T.FloatType);
  const highestTree={value:0},visibility={value:1};
  function update(x,z){
    const i=Math.floor((x-1)/2),j=Math.floor((z-1)/2);
    if(Math.abs(i-corner.x-size/2)<4&&Math.abs(j-corner.y-size/2)<4)return;
    corner.set(i-size/2,j-size/2);
    for(let v=0;v<size;v++){
      const row=T.MathUtils.clamp(corner.y+v,0,2999)*3000;
      for(let u=0;u<size;u++)
        data[v*size+u]=.1*land.dem[row+T.MathUtils.clamp(corner.x+u,0,2999)];
    }
    ground.needsUpdate=true;
    // Skip the local ray march in open terrain and above the treetops.
    // 96 m covers the full 65 m ray plus the entire moving patch.
    let ceiling=-Infinity;
    const cx=Math.floor(x/12),cz=Math.floor(z/12);
    for(let v=Math.max(0,cz-8);v<=Math.min(499,cz+8);v++)
      for(let u=Math.max(0,cx-8);u<=Math.min(499,cx+8);u++){
        const tree=land.trees[v*500+u];
        if(tree)ceiling=Math.max(ceiling,tree.y+tree.h);
      }
    highestTree.value=Number.isFinite(ceiling)?ceiling+.01:-1e6;
  }
  return {update,uniforms:{...forest,sun,visibility,highestTree,ground:{value:ground},corner:{value:corner}}};
}

export const actorLightGLSL=`
uniform vec3 sun;
uniform float visibility;
uniform highp sampler2D ground;
uniform float highestTree;
uniform vec2 corner;
`+treeShadeGLSL+`
// Use the same diagonal as the terrain mesh and land.height().
float groundHeight(vec2 xz){
  vec2 uv=(xz-1.)*.5-corner;
  ivec2 a=clamp(ivec2(floor(uv)),ivec2(0),textureSize(ground,0)-2);
  vec2 f=clamp(uv-vec2(a),0.,1.);
  bool upper=f.x+f.y>1.;
  if(upper)f=1.-f;
  float y=texelFetch(ground,upper?a+ivec2(1):a,0).r;
  vec2 edge=vec2(texelFetch(ground,a+ivec2(1,0),0).r,texelFetch(ground,a+ivec2(0,1),0).r);
  return y+dot(edge-y,upper?f.yx:f);
}
float actorSun(vec3 p){
  if(visibility<=0.)return 0.;
  float above=max(0.,p.y-groundHeight(p.xz));
  float blocked=textureLod(distant,p.xz/6000.,0.).r*63.75;
  float skyOpen=1.-smoothstep(0.,2.5,blocked-above);
  if(skyOpen<=0.)return 0.;
  float cover=0.;
  if(p.y<=highestTree)cover=firShade(p,distance(cameraPosition,p)).x;
  return visibility*skyOpen*(1.-cover)*(1.-structureShadow(p));
}
`;
