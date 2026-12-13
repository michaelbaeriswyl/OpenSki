import {readFileSync} from 'node:fs';

export function notices(map=false){
  const files=['LICENSE','THREE-LICENSE.txt'];
  if(map)files.push('LEAFLET-LICENSE.txt');
  return files.map(file=>readFileSync(file==='LICENSE'?file:'licenses/'+file,'utf8').trimEnd()).join('\n\n')+'\n';
}
