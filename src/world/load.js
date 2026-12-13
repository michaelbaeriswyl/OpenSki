import h from '#mountain/height.gz';
import f from '#mountain/horizon.gz';
import w from '#mountain/water.gz';
import c from '#mountain/trees.gz';
import {features,mountain} from './region.js';
import {terrain} from './terrain.js';
import {unpack,elevation} from './elevation.js';

export async function load(){
  const arrays=await Promise.all([
    elevation(h,mountain.layers.height.side,false),
    elevation(f,mountain.layers.horizon.side,true),
    unpack(w,Uint8Array),unpack(c,Uint8Array)
  ]);
  return terrain(...arrays,features);
}
