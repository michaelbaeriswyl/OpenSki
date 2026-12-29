import {pickOnMap} from '../tests/map-click.mjs';
// Compile from a disposable project with no Schwarzsee data or preview art.
import assert from 'node:assert/strict';
import {createMountain} from '../tools/create.mjs';
import {rmSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright';

assert.throws(()=>createMountain(['--fixture','--hour','18:30']),/half hour/);
const root=createMountain(['--fixture','--hour','16:30']);
const read=name=>readFileSync(join(root,name),'utf8');
const run=(cmd,...args)=>execFileSync(cmd,args,{cwd:root,stdio:'inherit'});
try{
  const recipe=join(root,'input.json');
  const rejectInput=(value,err)=>{
    writeFileSync(recipe,JSON.stringify({id:'alpine',dem:['LICENSE'],...value}));
    assert.throws(()=>createMountain(['--config',recipe]),err);
  };
  rejectInput({dem:['src/../LICENSE']},/parent segments/);
  rejectInput({dem:['src']},/regular input/);
  rejectInput({trees:{path:'tools'}},/regular input/);
  rejectInput({roads:{path:recipe}},/relative recipe/);
  assert.throws(()=>createMountain(['--config',root]),/regular recipe/);
  // Fail on duplicate supports even before opening the intentionally invalid DEM.
  writeFileSync(join(root,'supports.json'),JSON.stringify({lifts:[{name:'Lift',points:[[1,1],[1,1]]}]}));
  rejectInput({features:{path:'supports.json'}},/duplicate consecutive points/);
  const folder='mountains/test-ridge',manifest=folder+'/manifest.json';
  const preview=read('dist/index.html');
  const {version}=JSON.parse(readFileSync('package.json','utf8'));
  assert.ok(preview.includes('id="version">v'+version+'</small>'));
  assert.match(preview,/content="test-ridge"/);
  assert.match(preview,/>Pistes \(JSON\)<\/a>/);
  for(const asset of ['fabric','spruce']){
    const bytes=readFileSync('src/rendering/assets/'+asset+'.gz');
    assert.ok(preview.includes(bytes.toString('base64')), 'Preview must embed the current '+asset+' asset');
  }
  const pack=JSON.parse(read(manifest));
  assert.equal(pack.startHour,16.5);
  pack.date='2028-02-29';
  pack.description+=' /* SCRIPT */ {{NAME}} /* LICENSES */ $&';
  writeFileSync(join(root,manifest),JSON.stringify(pack));
  assert.ok(!existsSync(join(root,'mountains/schwarzsee')));
  run(process.execPath,'tools/verify-mountains.mjs');
  for(const [script,out] of [['build:pages','pages-dist'],['build:site','dist']]){
    run(process.platform==='win32'?'npm.cmd':'npm','run',script,'--','--mountain',pack.id);
    const html=read(out+'/index.html');
    assert.match(html,/content="test-ridge"/);
    assert.doesNotMatch(html,/Kaiseregg|Schwarzsee|©swisstopo|\/_counts|connect-src|COUNTS_TOKEN/i);
    assert.match(read(out+'/NOTICES.md'),/OpenSki synthetic terrain/);
    assert.doesNotMatch(read(out+'/NOTICES.md'),/Schwarzsee|swisstopo|OpenStreetMap/i);
    for(const f of ['roads.json','pistes.json'])assert.equal(read(out+'/'+f),read(folder+'/'+f));
  }
  assert.equal(read('dist/index.html'),read('pages-dist/index.html'));
  // Even a side-effect import in an otherwise valid game must fail.
  const main='src/app/main.js',original=read(main);
  writeFileSync(join(root,'probe.js'),'console.log("development only")');
  writeFileSync(join(root,main),'import "../../probe.js";\n'+original);
  assert.throws(()=>runBundle(),/Unexpected game dependency: probe.js/);
  function runBundle(){
    execFileSync(process.execPath,['tools/build.mjs','--mountain',pack.id],{cwd:root,stdio:'pipe'});
  }
  writeFileSync(join(root,main),original);
  // Packaging must not silently mix a stale bundle and a new pack.
  const site=(...args)=>execFileSync(process.execPath,['tools/site.mjs',...args],{cwd:root,stdio:'pipe'});
  assert.throws(()=>site('--mountain','wrong-id'),/Rebuild the requested/);
  writeFileSync(join(root,manifest),JSON.stringify({...pack,credit:'Changed'}));
  assert.throws(()=>site(),/Pack changed/);
  writeFileSync(join(root,manifest),JSON.stringify(pack));
  const browser=await chromium.launch({channel:'chromium',args:['--enable-unsafe-swiftshader']});
  try{
    const page=await browser.newPage({offline:true,viewport:{width:900,height:600}});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
    page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())});
    await page.goto(pathToFileURL(join(root,'dist/index.html')).href);
    await page.waitForSelector('#mountain.live',{timeout:90000});
    assert.equal(await page.innerText('.region strong'),pack.name);
    assert.equal(await page.inputValue('#hour'),'16.5');
    assert.equal(await page.innerText('#timeLabel'),'16:30');
    assert.equal(await page.locator('input[type=date]').count(),0);
    assert.ok(read('dist/index.html').includes(pack.date),'pack date not bundled');
    await page.getByRole('button',{name:'About OpenSki'}).click();
    assert.ok((await page.innerText('#credits')).includes(pack.description));
    await page.click('#credits button');
    await page.click('#mapToggle');
    assert.equal(await page.locator('#runPicker,#areaRow').count(),0);
    assert.equal(await page.innerText('#elev'),'2,050 m');
    await pickOnMap(page,pack.starts[1]);
    assert.equal(await page.innerText('#elev'),'1,550 m');
    await page.click('#mapBack');
    // The isolated mountain has rendered and its map has accepted a click.
    // Software rendering can take several seconds per frame in CI. Keep the
    // simulation, inputs and HUD running at normal speed for the distance test.
    if(process.argv.includes('--motion-only'))await page.evaluate(()=>{
      const gl=WebGL2RenderingContext.prototype;
      for(const name of ['drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced']){
        gl[name]=()=>{};
      }
    });
    for(const sport of ['ski','board','flight','speed']){
      console.log('Testing movement on Test Ridge',sport);
      await page.click('[data-sport='+sport+']');
      await page.click('#mapToggle');
      await page.click('#start');
      if(sport==='speed')await page.keyboard.down('KeyW');
      await page.waitForFunction(()=>document.body.dataset.mode==='ski'&&parseInt(document.querySelector('#length').textContent)>4);
      if(sport==='speed')await page.keyboard.up('KeyW');
      await page.click('#miniButton');
      assert.match(await page.innerText('#position'),/^Test Ridge/);
      await page.click('#continueRun');
      await page.click('#openRoute');
      await page.click('#newRun');
    }
    assert.deepEqual(errors,[]);
    console.log('Isolated synthetic pack loaded, moved and resumed all four sports offline.');
  }finally{await browser.close()}
}finally{rmSync(root,{recursive:true,force:true})}
