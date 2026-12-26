import * as T from 'three';

// Only static textures can release their CPU copy after upload. Retain the
// inputs so Three can request the exact same bytes on a later upload.
export function staticTexture(width,height,format,build){
  const texture=new T.DataTexture(null,width,height,format);
  let pixels;
  texture.image={width,height,get data(){return pixels??=build()}};
  texture.onUpdate=()=>{pixels=null};
  return texture;
}
