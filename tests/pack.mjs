import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {linkSync,mkdirSync,mkdtempSync,renameSync,rmSync,symlinkSync,unlinkSync,writeFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {readPack} from '../tools/pack.mjs';
import {decodeHeights} from '../src/world/terrain.js';

// Exercise signed deltas over two rows, including an unsigned summit and a
// subarray like a decompressed Node buffer with a nonzero byte offset.
const deltas=new Int16Array(6002).subarray(2);
deltas.set([-20000,32767,15233,-32768]);
deltas.set([28000,-28000],3000);
const high=decodeHeights(deltas,2000);
assert.ok(high instanceof Uint16Array);
assert.deepEqual([...high.slice(0,4)],[0,32767,48000,15232]);
assert.deepEqual([...high.slice(3000,3002)],[48000,20000]);
const legacy=new Int16Array(3000);
legacy.set([-32768,32767,1,32767]);
assert.deepEqual([...decodeHeights(legacy).slice(0,4)],[-32768,-1,0,32767]);

// Keep every mutation inside a disposable repository. Rehash malformed
// layers to exercise the decoder and format checks independently of SHA.
const cwd=process.cwd(),tmp=mkdtempSync(cwd+'/.pack-test-');
const id='test-valley',dir='mountains/'+id,file=dir+'/manifest.json';
let rejected=0;
try{
  const pack=readPack('schwarzsee');
  process.chdir(tmp);
  mkdirSync(dir,{recursive:true});
  pack.id=id;
  pack.labels=[];
  const original={};
  const vectors={roads:{roads:[]},pistes:{runs:[]},features:{lifts:[],buildings:[],roofs:[]}};
  const encode=obj=>Buffer.from(JSON.stringify(obj));
  function layerData(p,k,bytes){
    writeFileSync(p.layers[k].path,bytes);
    p.layers[k].sha256=createHash('sha256').update(bytes).digest('hex');
  }
  for(const [key,layer] of Object.entries(pack.layers)){
    layer.path=layer.path.replace('schwarzsee',id);
    layer.provider='Synthetic fixture';
    const width=key==='height'||key==='horizon'?2:1;
    original[key]=vectors[key]?encode(vectors[key]):gzipSync(Buffer.alloc(layer.side**2*width));
    layerData(pack,key,original[key]);
  }
  writeFileSync(file,encode(pack));
  assert.deepEqual(readPack(id),pack);
  function reject(change,reason){
    const candidate=structuredClone(pack);
    change(candidate);
    writeFileSync(file,encode(candidate));
    assert.throws(()=>readPack(id),reason);
    rejected++;
  }
  for(const bad of ['','../test-valley','/tmp','a/b','x\\y','TEST','.',null,['test-valley']]){
    assert.throws(()=>readPack(bad),/unsafe mountain id/);
    rejected++;
  }
  reject(p=>p.id='other',/directory id/);
  reject(p=>p.schema='1',/schema/);
  for(const bad of ['2027-02-29','2027-13-01','2026-1-1','1899-04-01',null])
    reject(p=>p.date=bad,/world date/);
  for(const bad of [5.5,18.5,12.25,'13',null])reject(p=>p.startHour=bad,/start hour/);
  for(const bad of [2001,-2000,true,false,'2000',null])reject(p=>p.heightOffset=bad,/heightOffset/);
  reject(p=>p.origin.pop(),/origin/);
  reject(p=>p.crs='EPSG:4326',/crs/);
  reject(p=>p.sizeMetres=3000,/sizeMetres/);
  reject(p=>p.description='<script>bad()</script>',/plain text/);
  reject(p=>p.country='  ',/country/);
  reject(p=>delete p.credit,/credit/);
  reject(p=>p.source='  ',/source/);
  reject(p=>p.starts=[],/starts/);
  reject(p=>p.starts[0].z=-1,/outside/);
  reject(p=>p.summit.heading=360,/heading/);
  reject(p=>p.labels=[{text:'a',x:12,z:5,kind:'route'}],/label kind/);
  reject(p=>delete p.layers.pistes,/seven layers/);
  reject(p=>p.layers.height.provider='',/provider/);
  reject(p=>p.layers.height.path='mountains/test-valley/../test-valley/height.gz',/expected mountains/);
  reject(p=>p.reliefOverview=[0,0,500,600],/square bounds/);
  reject(p=>delete p.reliefBase,/relief base/);
  reject(p=>p.overview=[100,100,0,0],/map extent/);
  reject(p=>p.starts.push(p.starts[0]),/duplicate start/);
  reject(p=>p.layers.height.sha256='0'.repeat(64),/sha256/);
  reject(p=>p.layers.height.side=1500,/dimensions/);
  reject(p=>p.layers.horizon.spacingMetres=5,/dimensions/);
  reject(p=>p.layers.roads.provider='OpenStreetMap',/OpenStreetMap notices/);
  const alpine=structuredClone(pack);
  alpine.heightOffset=2000;
  const sample=Buffer.alloc(18e6);
  sample.writeInt16LE(-20000,0);
  sample.writeInt16LE(32767,2);
  sample.writeInt16LE(15233,4);
  sample.writeInt16LE(28000,6000);
  layerData(alpine,'height',gzipSync(sample));
  writeFileSync(file,encode(alpine));
  assert.deepEqual(readPack(id),alpine);
  sample.fill(0);
  for(const [start,delta] of [[28000,1],[-20000,-1],[28001,0],[-20001,0]]){
    sample.writeInt16LE(start,0);
    sample.writeInt16LE(delta,2);
    reject(p=>{
      p.heightOffset=2000;
      layerData(p,'height',gzipSync(sample));
    },/delta overflow/);
  }
  writeFileSync(pack.layers.height.path,original.height);
  const overflow=Buffer.alloc(18e6);
  overflow.writeInt16LE(32767,0);overflow.writeInt16LE(1,2);
  for(const [key,bytes,reason] of [
    ['roads',encode({roads:[],origin:[pack.origin[0]+1,pack.origin[1]]}),/origin differs/],
    ['features',encode({...vectors.features,origin:null}),/origin/],
    ['features',encode({...vectors.features,woodland50:'AA=='}),/woodland50/],
    ['features',encode({...vectors.features,woodland50:'!'.repeat(60000)}),/woodland50/],
    ['height',gzipSync(overflow),/delta overflow/],
    ['height',gzipSync(Buffer.alloc(1)),/decoded byte count/],
    ['water',Buffer.concat([gzipSync(Buffer.alloc(4e6)),gzipSync(Buffer.alloc(5e6))]),/gzip member/],
    ['water',gzipSync(Buffer.alloc(9e6,2)),/binary/],
    ['trees',gzipSync(Buffer.alloc(1e6+1)),/oversized/],
    ['features',encode({lifts:[],buildings:[[2586000,1171000,8,8,0,1200]],roofs:[{}]}),/envelope/],
    ['features',encode({...vectors.features,roofs:[{}]}),/roof count/],
    ['features',encode({...vectors.features,lifts:[{name:'Lift',points:[[0,0]]}]}),/lift points/],
    ['roads',encode({roads:[{kind:'service',points:[[0,0],[1,9000]]}]}),/outside/],
    ['pistes',encode({runs:[{grade:'red',points:[[0,0],[1,1]]}]}),/grade/],
    ['pistes',encode({runs:[{name:pack.starts[0].name,grade:'easy',points:[[0,0],[1,1]]}]}),/conflicts/],
    ['pistes',Buffer.from('export default {}'),/Invalid JSON/]
  ]){
    reject(p=>layerData(p,key,bytes),reason);
    writeFileSync(pack.layers[key].path,original[key]);
  }
  writeFileSync(file,encode(pack));
  for(const [path,link] of [[file,symlinkSync],[pack.layers.height.path,linkSync],[pack.layers.water.path,symlinkSync],[dir,symlinkSync],['mountains',symlinkSync]]){
    const saved=path+'-saved';
    renameSync(path,saved);
    link(process.cwd()+'/'+saved,path);
    assert.throws(()=>readPack(id),/real mountain directories|regular file/);
    rejected++;
    unlinkSync(path);
    renameSync(saved,path);
  }
  assert.deepEqual(readPack(id),pack);
}finally{
  process.chdir(cwd);
  rmSync(tmp,{recursive:true,force:true});
}
console.log('Verified Schwarzsee and an empty-vector fixture. Rejected '+rejected+' invalid inputs.');
