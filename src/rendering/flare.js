import {aperture} from './aperture.js';
import * as T from 'three';
import {Lensflare,LensflareElement} from 'three/addons/objects/Lensflare.js';

// Three samples visibility from the depth-tested scene at the solar disc.
// Keep ghosts weak and attenuate them before the disc leaves the frame.
export function optics(scene,land){
  const lens=new Lensflare();
  lens.material.depthWrite=false;
  // Generate the falloff directly. Canvas gradient dithering is magnified
  // into coloured spots when a small flare covers a high-DPI viewport.
  const size=512,rgba=new Uint8Array(size*size*4).fill(255);
  const stops=[[0,1],[.12,.6],[.28,.22],[.58,.065],[1,0]];
  for(let j=0;j<size;j++)for(let i=0;i<size;i++){
    const r=Math.min(1,Math.hypot(i+.5-size/2,j+.5-size/2)*2/size);
    let k=1;
    while(r>stops[k][0])k++;
    const [a,u]=stops[k-1],[b,v]=stops[k];
    rgba[(j*size+i)*4+3]=Math.round(255*(u+(v-u)*(r-a)/(b-a)));
  }
  const texture=new T.DataTexture(rgba,size,size);
  texture.magFilter=texture.minFilter=T.LinearFilter;
  texture.needsUpdate=true;
  const elements=[[.82,0,0xffce95,.026],[.14,.37,0xfc8249,.042],[.24,.74,0x78b6bf,.032]].map(([scale,d,color,k])=>{
    const tint=new T.Color(color).multiplyScalar(k);
    const element=new LensflareElement(texture,128,d,tint.clone());
    lens.addElement(element);
    return {element,scale,tint,d};
  });
  // One broad, broken spectral arc around the reflected disc. Encode
  // smooth bands directly so the texture stays stable on high-DPI screens.
  const arcSize=256,colors=new Uint8Array(arcSize*arcSize*4);
  let angle,spread;
  function spectrum(o){
    if(!o.spectrum||angle===o.arcAngle&&spread===o.arcWidth)return;
    angle=o.arcAngle;spread=o.arcWidth;
    const c=Math.cos(angle*Math.PI/180),s=Math.sin(angle*Math.PI/180);
    for(let j=0;j<arcSize;j++)for(let i=0;i<arcSize;i++){
    const x=(i+.5)*2/arcSize-1,y=(j+.5)*2/arcSize-1;
    const r=Math.hypot(x,y),offset=(j*arcSize+i)*4;
    const channel=v=>Math.min(255,Math.round(v));const band=(centre,width)=>Math.exp(-(((r-centre)/(width*spread))**2));
    const rim=band(.74,.13),warm=band(.48,.025);
    colors[offset]=channel(210*band(.805,.046)+44*rim+180*warm);
    colors[offset+1]=channel(145*band(.745,.046)+59*rim+52*warm);
    colors[offset+2]=channel(135*band(.685,.055)+45*rim+27*warm);
    colors[offset+3]=Math.round(255*T.MathUtils.smoothstep(-.72*(x*c+y*s)-.69*(y*c-x*s),-.26,.79));
  }
    rainbow.needsUpdate=true;
  }
  const rainbow=new T.DataTexture(colors,arcSize,arcSize);
  rainbow.magFilter=rainbow.minFilter=T.LinearFilter;rainbow.needsUpdate=true;
  const arc=new LensflareElement(rainbow,128,.94);
  lens.addElement(arc);
  const drawAperture=aperture(lens);scene.add(lens);
  const pixel=new T.Vector3(),direction=new T.Vector3(),forward=new T.Vector3();
  return (camera,height,sun,opt)=>{const glow=opt.flare;
    if(!glow||sun.y<=0){lens.visible=false;return}
    direction.copy(sun).normalize();
    lens.position.copy(camera.position).addScaledVector(direction,40000);
    pixel.copy(lens.position).project(camera);
    const fade=1-T.MathUtils.smoothstep(Math.max(Math.abs(pixel.x),Math.abs(pixel.y)),.962-.122*opt.flareEdge,.962);
    lens.visible=fade>0&&pixel.z<1;
    if(!lens.visible)return;
    // Suppress the optical pass behind the skyline, including steep
    // slopes near the camera. The depth sample still handles branches.
    let margin=1;
    for(let t=2;t<26000;t+=Math.max(2,t*.018)){
      const x=camera.position.x+t*sun.x,z=camera.position.z+t*sun.z;
      const ground=x>=0&&z>=0&&x<6000&&z<6000?land.height(x,z):land.far(x,z);
      margin=Math.min(margin,(camera.position.y+t*sun.y-ground)/t);
      if(margin<-.012){lens.visible=false;return}
    }
    // Stay independent of screen aspect ratio. Use the true angle
    // to the sun, leaving the outer field at its original exposure.
    const alignment=camera.getWorldDirection(forward).dot(direction);
    const facing=T.MathUtils.smoothstep(alignment,Math.cos(.65),Math.cos(.12));
    const gain=glow*fade*T.MathUtils.smoothstep(margin,-.012,.018)*(1+1.85*opt.flareFocus*facing);
    const warmth=1.-T.MathUtils.smoothstep(direction.y,.06,.42);
    spectrum(opt);
    drawAperture(height,gain,opt,elements,arc,warmth,facing);
  };
}
