import * as T from 'three';
import {staticTexture} from './static-texture.js';
const width=2400,height=2400;
let high,low,atlas;

// Four byte lengths precede interleaved Int16 vertices and Uint16
// indices for the two crown meshes. The final plane is a 6-bit atlas.
export function setSpruce(bytes){
  const sizes=new DataView(bytes.buffer,bytes.byteOffset,16);
  let offset=16;
  function mesh(first){
    const v=sizes.getUint32(first,true),f=sizes.getUint32(first+4,true);
    if(!v||!f||v%14||f%6||offset+v+f>bytes.length)throw Error('Unexpected spruce mesh');
    const points=new Int16Array(bytes.buffer,bytes.byteOffset+offset,v/2).slice();
    const faces=new Uint16Array(bytes.buffer,bytes.byteOffset+offset+v,f/2).slice();
    offset+=v+f;
    if(faces.some(i=>i>=points.length/7))throw Error('Invalid spruce index');
    return [points,faces];
  }
  const detailed=mesh(0),distant=mesh(8);
  const data=bytes.subarray(offset);
  if(data.length!==width*height)throw Error('Unexpected spruce atlas size');
  for(let i=0;i<data.length;i++)if(data[i]>63)throw Error("Invalid spruce palette index");
  high=detailed;
  low=distant;
  // Keep the compact palette indices for subsequent uploads.
  atlas=data.slice();
}
function expandAtlas(data){
  // One linear luminance channel and one mask. Keeping the material
  // neutral lets each time of day tint the needles and snow separately.
  const levels=new Uint8Array(128);
  for(let i=1;i<64;i++){
    const tone=i*4;
    const g=tone+T.MathUtils.smoothstep(tone,91,140)*(67-.335*tone);
    levels[2*i+1]=255;
    levels[2*i]=Math.round(255*((g/255+.055)/1.055)**2.4);
  }
  // Expand each luminance and alpha pair with a single word store.
  const pairs=new Uint16Array(levels.buffer),pixels=new Uint16Array(data.length);
  for(let i=0;i<data.length;i++)pixels[i]=pairs[data[i]];
  return new Uint8Array(pixels.buffer);
}
export function winterTexture(){
  const source=atlas;
  const t=staticTexture(width,height,T.RGFormat,()=>expandAtlas(source));
  t.unpackAlignment=1;
  t.magFilter=T.LinearFilter;t.minFilter=T.LinearMipmapLinearFilter;t.generateMipmaps=true;
  t.anisotropy=1;t.needsUpdate=true;
  return t;
}

export function winterCrown(detail){
  const [raw,faces]=detail?high:low;
  const n=raw.length/7;
  const xyz=new Float32Array(3*n),uv=new Float32Array(2*n),axis=new Float32Array(4*n);
  const g=new T.BufferGeometry();
  for(let i=0;i<n;i++){
    const a=raw[i*7+5],component=[2,0,1][a];
    for(let j=0;j<3;j++)xyz[3*i+j]=raw[i*7+j]/30000;
    const u=raw[i*7+3]/30000,v=raw[i*7+4]/30000;
    uv[i*2]=u;uv[i*2+1]=v;
    const slab=raw[i*7+6]/30000;
    // The atlas has a transparent gutter. Use the encoded surface depth
    // to collapse detailed vertices onto their parent slice in the distance.
    axis[i*4+component]=1;
    axis[i*4+3]=(slab-xyz[3*i+component])*(a===2?1:.66);
    xyz[i*3]*=.66;xyz[i*3+2]*=.66;
  }
  g.setAttribute('position',new T.BufferAttribute(xyz,3));
  const tones=new Float32Array(n*3);
  for(let i=0;i<n;i++){
    const light= .67+.14*xyz[3*i+1];
    tones.set([light*.94,light,light],3*i);
  }
  g.setAttribute('color',new T.BufferAttribute(tones,3));
  g.setAttribute('uv',new T.BufferAttribute(uv,2));
  g.setAttribute('sliceAxis',new T.BufferAttribute(axis,4));
  g.setIndex(new T.BufferAttribute(faces,1));
  g.computeBoundingSphere();
  return g;
}
