import {setSpruce} from '../rendering/winter-spruce.js';
import {setFabric} from '../rendering/scan-fit.mjs';
import spruce from '../rendering/assets/spruce.gz';
import fabric from '../rendering/assets/fabric.gz';
import {structures,lighting} from './scenery.js';
import h from '#mountain/height.gz';
import f from '#mountain/horizon.gz';
import w from '#mountain/water.gz';
import c from '#mountain/trees.gz';
import {mountain} from './region.js';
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

export async function load(cache='force-cache',prepare){
  const decode=async source=>unpack(await layer(source,cache),Uint8Array);
  const [near,far,water,trees,features,sky,atlas,cloth]=await Promise.all([
    layer(h,cache).then(data=>elevation(data,mountain.layers.height.side,false)),
    layer(f,cache).then(data=>elevation(data,mountain.layers.horizon.side,true)),
    decode(w),decode(c),
    lighting?decode(structures).then(data=>JSON.parse(new TextDecoder().decode(data))):structures,
    lighting?decode(lighting):null,
    decode(spruce),decode(fabric)
  ]);
  if(sky&&sky.length!==187500)throw Error('Invalid lighting grid');
  // A failed download must never leave a partially installed scene.
  setSpruce(atlas);
  setFabric(cloth);
  const land=terrain(near,far,water,trees,features,prepare);
  land.lightGrid=sky;
  return land;
}
