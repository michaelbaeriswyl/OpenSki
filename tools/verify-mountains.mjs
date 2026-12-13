import {lstatSync,readdirSync} from 'node:fs';
import {readPack} from './pack.mjs';

if(!lstatSync('mountains').isDirectory())throw Error('Expected a real mountains directory');
const ids=[];
for(const entry of readdirSync('mountains',{withFileTypes:true})){
  if(entry.isSymbolicLink())throw Error('Linked item in mountains: '+entry.name);
  if(entry.isDirectory())ids.push(entry.name);
}
if(!ids.length)throw Error('Missing mountain packs');
for(const id of ids.sort()){
  readPack(id);
  console.log(id+' · manifest, hashes, raster dimensions, vectors and credits verified');
}
