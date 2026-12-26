import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {packedSky} from '../src/rendering/sky-data.js';

export function skyGrid(pack){
  const read=name=>gunzipSync(readFileSync(pack.layers[name].path));
  const raw=read('height'),dem=new Int32Array(3000*3000);
  for(let row=0;row<dem.length;row+=3000){
    let h=(pack.heightOffset??0)*10;
    for(let i=row;i<row+3000;i++)dem[i]=h+=raw.readInt16LE(2*i);
  }
  return packedSky({dem,canopy:read('trees')});
}
