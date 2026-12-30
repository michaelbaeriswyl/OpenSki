import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {linkSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';

// This independent manifest is the complete public upload.
const files={
  'index.html':'.build/openski.html',
  'roads.json':'mountains/schwarzsee/roads.json',
  'pistes.json':'mountains/schwarzsee/pistes.json',
  'LICENSE':'LICENSE',
  'THREE-LICENSE.txt':'licenses/THREE-LICENSE.txt',
  'LEAFLET-LICENSE.txt':'licenses/LEAFLET-LICENSE.txt',
  'NOTICES.md':'NOTICES.md'
};
assert.deepEqual(readdirSync('dist').sort(),Object.keys(files).sort());
for(const [name,source] of Object.entries(files)){
  assert.ok(readFileSync('dist/'+name).equals(readFileSync(source)),name+' differs from '+source);
}

assert.doesNotMatch(readFileSync('dist/index.html','utf8'),/\/_counts|\/_race\/|Ride with Friends|connect-src|COUNTS_TOKEN|perf:(?:frames|load|failed|lost)/);
const stale=spawnSync(process.execPath,['tools/site.mjs','--pages'],{encoding:'utf8'});
assert.notEqual(stale.status,0);
assert.match(stale.stderr,/packaging mode/);

// Verify refusal before any copy, even if an allowed filename points
// elsewhere. Only temporary test fixtures are created and removed.
const root=mkdtempSync(join(tmpdir(),'openski-package-'));
try{
  for(const kind of ['extra','directory','symlink','hardlink']){
    const cwd=join(root,kind),dist=join(cwd,'dist'),safe=join(cwd,'keep');
    mkdirSync(safe,{recursive:true});
    writeFileSync(join(safe,'index.html'),'keep');
    if(kind==='directory')symlinkSync(safe,dist,'junction');
    else{
      mkdirSync(dist);
      if(kind==='extra')writeFileSync(join(dist,'private.txt'),'local');
      else (kind==='hardlink'?linkSync:symlinkSync)(join(safe,'index.html'),join(dist,'index.html'));
    }
    const result=spawnSync(process.execPath,[resolve('tools/site.mjs')],{cwd,encoding:'utf8'});
    assert.notEqual(result.status,0,kind);
    assert.match(result.stderr,/Expected a real dist|Unexpected item in dist/,kind);
    assert.equal(readFileSync(join(safe,'index.html'),'utf8'),'keep');
  }
}finally{rmSync(root,{recursive:true,force:true})}
console.log('Seven release files match their sources. Unexpected files and linked outputs rejected.');
