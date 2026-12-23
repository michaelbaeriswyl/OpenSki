import * as T from 'three';
import {pisteGrid} from '../world/pistes.js';

// Both passes use the rider's camera for the distance fades. The shadow
// camera sits hundreds of metres away, beyond the last visible drift.
export const snowDisplacement=`
  uniform float edBerm,edPileHeight;
  uniform sampler2D groom;
  void displaceSnow(inout vec3 p,inout vec3 n,vec3 eye){
    // Drift normals carry the rise in y. Fade height and lighting
    // every frame, independently of the less frequent geometry refresh.
    if(n.y>=3.){
      float buildingBank=step(4.,n.y);
      float distBank=distance(eye.xz,p.xz);
      float blend=1.-mix(smoothstep(23.,52.,distBank),smoothstep(86.,155.,distBank),buildingBank);
      float mass=(n.y-3.-2.*buildingBank)*blend*edPileHeight;
      p.y+=mass-.12*(1.-blend);
      n=vec3(n.x*blend*edPileHeight,2.+mass,n.z*blend*edPileHeight);
    }
    float reach=distance(eye,p);
    if(reach<175.){
      float piled=textureLod(groom,${pisteGrid.uv},0.).a;
      p.y+=edBerm*.52*piled*smoothstep(3.,8.,reach)*(1.-smoothstep(80.,175.,reach));
    }
  }
`;

// Share the 7.8 cm structure map. Only faces turned away from the sun
// can cap a ridge shadow. A sun-facing plane writes no depth at all.
export function snowShadows(scene,surface,eye){
  const {edBerm,edPileHeight,groom}=surface.uniforms;
  const material=new T.ShaderMaterial({
    side:T.BackSide,allowOverride:false,
    uniforms:{edBerm,edPileHeight,groom,eye:{value:eye}},
    vertexShader:snowDisplacement+`
      uniform vec3 eye;
      void main(){
        vec3 p=position,n=normal;
        displaceSnow(p,n,eye);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
      }`,
    fragmentShader:`
      void main(){
        // Bias by one texel on the slope so a grazing face won't
        // shadow itself when the receiver filters adjacent texels.
        float depth=gl_FragCoord.z;
        float z=min(1.,depth+fwidth(depth))*255.;
        gl_FragColor=vec4(floor(z)/255.,fract(z),.62,1.);
      }`
  });
  // Use the live drift buffers, including their draw ranges and visibility.
  const banks=[];
  for(const name of ['Foundation drifts','Snow around trees and lift poles']){
    const source=scene.getObjectByName(name);
    if(!source)continue;
    const mesh=new T.Mesh(source.geometry,material);
    mesh.layers.set(1);
    mesh.frustumCulled=false;
    source.add(mesh);
    banks.push(mesh);
  }
  // The wider airborne map no longer resolves decimetre-scale drifts.
  return near=>{
    for(const bank of banks)bank.visible=near;
  };
}
