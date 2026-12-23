import {prepareRoofs} from '../rendering/roof-snow.js';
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

async function layer(source,cache,signal){
  if(source instanceof Uint8Array)return source;
  try{
    // Each URL includes a content hash. Keep the digest check on cache hits.
    const response=await fetch(source.url,{integrity:source.integrity,cache,signal});
    if(!response.ok)throw Error('HTTP '+response.status);
    return new Uint8Array(await response.arrayBuffer());
  }catch(cause){
    throw new LayerError('Could not load '+source.url,{cause});
  }
}

async function readLayers(cache,progress,requests){
  let done=0;
  async function read(source){
    const bytes=await layer(source,cache,requests.signal);
    if(!requests.signal.aborted)progress?.(++done,lighting?8:6);
    return bytes;
  }
  const decode=async source=>unpack(await read(source),Uint8Array);
  try{
    return await Promise.all([
      read(h).then(data=>elevation(data,mountain.layers.height.side,false)),
      read(f).then(data=>elevation(data,mountain.layers.horizon.side,true)),
      decode(w),decode(c),
      lighting?decode(structures).then(data=>{
        const survey=JSON.parse(new TextDecoder().decode(data));
        prepareRoofs(survey.roofs,requests.signal);
        return survey;
      }):structures,
      lighting?decode(lighting):null,
      decode(spruce),decode(fabric)
    ]);
  }finally{
    // Cancel sibling downloads before retrying a failed layer.
    requests.abort();
  }
}

export async function load(cache='force-cache',prepare,progress,requests=new AbortController()){
  const [near,far,water,trees,features,sky,atlas,cloth]=await readLayers(cache,progress,requests);
  if(sky&&sky.length!==187500)throw Error('Invalid lighting grid');
  // A failed download must never leave a partially installed scene.
  setSpruce(atlas);
  setFabric(cloth);
  const land=terrain(near,far,water,trees,features,prepare);
  land.lightGrid=sky;
  return land;
}
