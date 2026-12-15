import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {compactGrid} from './elevation.mjs';

// Both builds decode identical bytes. A hosted layer has its own cache key
// and a full digest pinned inside the game script.
export function mountainLayers(pack) {
  return ['height','horizon','water','trees'].map(name=>{
    const {path,side}=pack.layers[name];
    const source=readFileSync(path);
    const bytes=name==='height'||name==='horizon'?compactGrid(source,side,name==='horizon'):source;
    const hash=createHash('sha256').update(bytes).digest();
    const url='media/'+name+'.bin?v='+hash.toString('hex').slice(0,16);
    return {name,path,bytes,request:{url,integrity:'sha256-'+hash.toString('base64')}};
  });
}
