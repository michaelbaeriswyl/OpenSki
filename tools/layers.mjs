import {gzipSync} from 'node:zlib';
import {skyGrid} from './bake-sky.mjs';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {compactGrid} from './elevation.mjs';

// The game and its hosted assets are packaged in the same process.
// readPack verifies both survey digests before each packaging step.
let lighting;
function skyLayer(pack){
  const key=[pack.layers.height.sha256,pack.layers.trees.sha256,pack.heightOffset??0].join(':');
  if(lighting?.key!==key)lighting={key,layer:pin('lighting',null,gzipSync(skyGrid(pack),{level:9}))};
  return lighting.layer;
}

// Both builds decode identical bytes. A hosted layer has its own cache key
// and a full digest pinned inside the game script.
export function mountainLayers(pack) {
  const layers=['height','horizon','water','trees'].map(name=>{
    const {path,side}=pack.layers[name];
    const source=readFileSync(path);
    const bytes=name==='height'||name==='horizon'?compactGrid(source,side,name==='horizon'):source;
    return pin(name,path,bytes);
  });
  for(const name of ['spruce','fabric']){
    const path='src/rendering/assets/'+name+'.gz';
    layers.push(pin(name,path,readFileSync(path)));
  }
  const features=readFileSync(pack.layers.features.path);
  layers.push(pin('structures',null,gzipSync(features,{level:9})));
  layers.push(skyLayer(pack));
  return layers;
}

function pin(name,path,bytes){
  const hash=createHash('sha256').update(bytes).digest();
  const url='media/'+name+'.bin?v='+hash.toString('hex').slice(0,16);
  return {name,path,bytes,request:{url,integrity:'sha256-'+hash.toString('base64')}};
}
