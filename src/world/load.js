import h from '#mountain/height.gz';
import f from '#mountain/horizon.gz';
import w from '#mountain/water.gz';
import c from '#mountain/trees.gz';
import {features,mountain} from './region.js';
import {terrain} from './terrain.js';
import {unpack,elevation} from './elevation.js';

export class LayerError extends Error {}

async function layer(source,cache){
  if(source instanceof Uint8Array)return source;
  try{
    // Each URL includes a content hash. Keep the digest check on cache hits.
    const response=await fetch(source.url,{integrity:source.integrity,cache});
    if(!response.ok)throw Error('HTTP '+response.status);
    return new Uint8Array(await response.arrayBuffer());
  }catch(cause){
    throw new LayerError('Could not load '+source.url,{cause});
  }
}

export async function load(cache='force-cache'){
  const arrays=await Promise.all([
    layer(h,cache).then(data=>elevation(data,mountain.layers.height.side,false)),
    layer(f,cache).then(data=>elevation(data,mountain.layers.horizon.side,true)),
    layer(w,cache).then(data=>unpack(data,Uint8Array)),layer(c,cache).then(data=>unpack(data,Uint8Array))
  ]);
  return terrain(...arrays,features);
}
