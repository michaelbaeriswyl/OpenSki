// Exercise the CLI against a disposable, west-to-east downhill ramp.
import assert from 'node:assert/strict';
import {trimFinish} from '../src/world/pistes.js';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {gzipSync} from 'node:zlib';

const approach=[[0,0],[80,0],[96,0],[100,0]];
trimFinish(approach,([x])=>x>=84&&x<=88);
assert.deepEqual(approach,[[0,0],[80,0],[83.5,0]]);
const connector=[[0,0],[15,0]];
trimFinish(connector,([x])=>x>=5&&x<10);
assert.equal(connector[1][0],15);
const clear=[[0,0],[100,0]];
trimFinish(clear,([x])=>x<79);
assert.deepEqual(clear,[[0,0],[100,0]]);

const root=mkdtempSync(join(tmpdir(),'openski-launch-'));
const id='test-launch',dir='mountains/'+id,manifest=join(root,dir,'manifest.json');
const pack=JSON.parse(readFileSync('mountains/schwarzsee/manifest.json'));
function layer(key,bytes){
  const data=pack.layers[key];
  data.path=data.path.replace('schwarzsee',id);
  data.provider='Synthetic fixture';
  data.sha256=createHash('sha256').update(bytes).digest('hex');
  writeFileSync(join(root,data.path),bytes);
}
function check(code,...args){
  writeFileSync(manifest,JSON.stringify(pack));
  const result=spawnSync(process.execPath,['tools/check-runs.mjs',id,root,...args],{encoding:'utf8'});
  assert.equal(result.status,code,result.stderr||result.stdout);
  assert.deepEqual(JSON.parse(readFileSync(manifest)),pack);
  return JSON.parse(result.stdout);
}
try{
  mkdirSync(join(root,dir),{recursive:true});
  pack.id=id;
  pack.starts=[{name:'Uphill',x:3000,z:3000,heading:270}];
  const slope=Buffer.alloc(18000000);
  for(let i=0;i<9000000;i++)slope.writeInt16LE(i%3000?-5:20000,2*i);
  layer('height',gzipSync(slope));
  for(const key of ['horizon','water','trees']){
    layer(key,gzipSync(Buffer.alloc(pack.layers[key].side**2*(key==='horizon'?2:1))));
  }
  layer('features',JSON.stringify({buildings:[],roofs:[],lifts:[]}));
  layer('roads',JSON.stringify({roads:[]}));
  const run={name:'East',grade:'easy',points:[[3500,3000],[2500,3000]]};
  layer('pistes',JSON.stringify({runs:[run,{...run,name:'East start',points:[[2500,3500],[2500,2500]]}]}));
  const report=check(0,'--recommend');
  assert.ok(report.launches[0].tests.some(t=>!t.ok));
  assert.deepEqual(report.recommended,[{name:'East start 2',x:2500,z:3000,heading:90}]);
  pack.starts=report.recommended;
  const replay=check(0);
  assert.deepEqual(replay.launches[0].tests,report.best[0].tests);
  layer('pistes',JSON.stringify({runs:[{...run,name:'',points:[[10,800],[1500,800]]},{...run,name:''}]}));
  const choices=check(0,'--recommend').recommended;
  assert.equal(choices.length,2);
  assert.equal(choices[0].x,2500);
  const short=Array.from({length:16},(_,i)=>({...run,name:'Short '+i,points:[[5980,2500],[5998,2500]]}));
  layer('pistes',JSON.stringify({runs:[...short,{...run,name:''}]}));
  assert.equal(check(0,'--recommend').recommended[0].name,'Piste start');
  layer('pistes',JSON.stringify({runs:[]}));
  assert.deepEqual(check(1,'--recommend').recommended,[]);
  console.log('Launch recommendation, manifest replay and no-piste rejection passed.');
}finally{
  rmSync(root,{recursive:true,force:true});
}
