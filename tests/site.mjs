import assert from 'node:assert/strict';
import {readPack,usesOSM} from '../tools/pack.mjs';
import {pathToFileURL} from 'node:url';
import {readFileSync,readdirSync} from 'node:fs';
import {chromium} from 'playwright';

// Keep the hosted check small. Full graphics comparisons run separately
// on a reference GPU. The packaged page must also run without a server.
const pages=process.argv.includes('--pages');
const multiplayer=process.argv.includes('--multiplayer');
assert.ok(!multiplayer||pages);
const game=readFileSync(pages?'pages-dist/index.html':'dist/index.html','utf8');
for(const marker of ['/_race/','Ride with Friends','.raceActions'])
  assert.equal(game.includes(marker),multiplayer,marker);
const browser=await chromium.launch({channel:'chromium',args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try{
  const page=await browser.newPage({offline:true,reducedMotion:'reduce',viewport:{width:800,height:580}});
  const errors=[],remote=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  page.on('request',r=>{if(/^https?:/.test(r.url()))remote.push(new URL(r.url()).origin+new URL(r.url()).pathname)});
  page.setDefaultTimeout(90000);
  const assets=['height.bin','spruce.bin','fabric.bin','structures.bin','lighting.bin','horizon.bin','water.bin','trees.bin','summit.jpg'];
  if(pages){
    const files=['index.html','roads.json','pistes.json','NOTICES.md','LICENSE','LEAFLET-LICENSE.txt','THREE-LICENSE.txt','_headers','media'];
    assert.deepEqual(readdirSync('pages-dist/media').sort(),assets.sort());
    assert.deepEqual(readdirSync('pages-dist').sort(),files.sort());
    const [scope,...lines]=readFileSync('pages-dist/_headers','utf8').trimEnd().split('\n');
    assert.equal(scope,'/*');
    const headers=Object.fromEntries(lines.map(line=>line.trim().split(/: (.*)/).slice(0,2)));
    assert.match(headers['Content-Security-Policy'],/script-src 'sha256-[A-Za-z0-9+/]+=*';/);
    assert.match(headers['Content-Security-Policy'],/frame-ancestors 'none'/);
    assert.equal(headers['X-Content-Type-Options'],'nosniff');
    await page.route('https://openski.test/',route=>route.fulfill({
      headers,contentType:'text/html; charset=utf-8',path:'pages-dist/index.html'
    }));
    // Try a damaged grid, then a failed transfer. Neither can start a
    // partial game. The second retry should lead to normal play.
    let failure='corrupt',release;
    const held=new Promise(resolve=>{release=resolve});
    await page.route('https://openski.test/media/*',route=>{
      const file=new URL(route.request().url()).pathname.slice('/media/'.length);
      if(file==='water.bin'&&failure){
        if(failure==='corrupt')return held.then(()=>route.fulfill({body:'damaged'}));
        return route.abort();
      }
      return assets.includes(file)?route.fulfill({path:'pages-dist/media/'+file}):route.abort();
    });
    await page.goto('https://openski.test/',{waitUntil:'domcontentloaded'});
    // Keep one layer pending while the rider picks a sport and time.
    await page.waitForSelector('#planner:not([inert])');
    assert.equal(await page.innerText('#mapToggle'),'Ride Solo');
    assert.equal(await page.getAttribute('#mapToggle','aria-busy'),'true');
    assert.ok(await page.isDisabled('#mapToggle'));
    const friends=page.getByRole('button',{name:'Ride with Friends'});
    assert.equal(await friends.count(),multiplayer?1:0);
    if(multiplayer)assert.ok(await friends.isVisible()&&await friends.isDisabled());
    const firstActions=multiplayer?await friends.boundingBox():null;
    assert.equal(await page.evaluate(()=>getComputedStyle(document.body).backgroundImage.includes('url(')),false);
    assert.ok(await page.isHidden('#mountain'));
    const firstMenu=await page.locator('#planner').boundingBox();
    assert.ok(firstMenu&&await page.isHidden('#loading'));
    await page.click('[data-sport=board]');
    await page.click('input[value=Lagoon]');
    await page.locator('#hour').press('ArrowRight');
    const time=await page.inputValue('#hour');
    release();
    for(const next of ['offline',null]){
      const retry=page.getByRole('button',{name:'Retry'});
      await retry.waitFor();
      assert.equal(await page.getAttribute('body','data-mode'),'loading');
      assert.match(await page.innerText('#message'),/connection/);
      failure=next;
      errors.length=remote.length=0;
      await retry.click();
    }
    await page.waitForSelector('#mapToggle:enabled');
    assert.equal(await page.getAttribute('#mapToggle','aria-busy'),null);
    if(multiplayer){
      assert.ok(await friends.isEnabled());
      assert.deepEqual(await friends.boundingBox(),firstActions,'race button moved during loading');
    }
    assert.deepEqual(await page.locator('#planner').boundingBox(),firstMenu,'menu moved during loading');
    assert.equal(await page.getAttribute('[data-sport=board]','aria-pressed'),'true');
    assert.equal(await page.inputValue('#jackets input:checked'),'Lagoon');
    assert.equal(await page.inputValue('#hour'),time);
    assert.equal(await page.locator('#jackets input').count(),8);
    for(const name of ['Violet','Graphite','Lagoon']){
      await page.check('#jackets input[value='+name+']');
      assert.equal(await page.inputValue('#jackets input:checked'),name);
    }
    await page.click('[data-sport=ski]');
  }else await page.goto(pathToFileURL('dist/index.html').href);
  assert.equal(await page.title(),'OpenSki');
  const policy=await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
  assert.match(policy,/default-src 'none'; script-src 'sha256-[A-Za-z0-9+/]+=*';/);
  await page.locator('#mountain.live').waitFor();
  assert.equal(await page.getByRole('button',{name:'Ride with Friends'}).count(),multiplayer?1:0);
  assert.equal(await page.innerText('h1'),'OpenSki');
  const pack=readPack(await page.locator('meta[name=openski-mountain]').getAttribute('content'));
  assert.equal(await page.textContent('.region strong'),[pack.name,pack.country].filter(Boolean).join(', '));
  assert.equal(await page.locator('#piste,#draw,#areaRow,#runPicker').count(),0);
  const credit=page.locator('#credits');
  assert.equal(await page.locator('#note').count(),0);
  assert.ok(await credit.isHidden());
  await page.getByRole('button',{name:'About OpenSki'}).click();
  assert.equal(await page.innerText('#creditsTitle'),'About OpenSki');
  assert.ok(await credit.isVisible());
  assert.match(await credit.locator('#buildId').textContent(),/^OpenSki · Build [0-9a-f]{8}$/);
  const source=credit.locator('h3 span').first();
  assert.ok(await source.isVisible());
  assert.equal(await source.textContent(),pack.credit);
  if(usesOSM(pack)){
    const osm=credit.getByRole('link',{name:'© OpenStreetMap contributors'});
    assert.ok(await osm.isVisible());
    assert.equal(await osm.getAttribute('href'),'https://www.openstreetmap.org/copyright');
  }
  await credit.getByRole('button',{name:'Close'}).click();
  await page.click('#mapToggle');
  await page.locator('#mountainMap canvas').waitFor();
  assert.equal(await page.getAttribute('#show3d','aria-pressed'),'true');
  await page.click('#show2d');
  await page.locator('#map').waitFor();
  assert.ok(await page.isHidden('#planner'));
  assert.match(await page.innerText('#start'),/^Ride from /);
  const heading=await page.inputValue('#degree');
  await page.click('#bearing');
  await page.locator('#degree').press('Home');
  await page.locator('#degree').press('ArrowRight');
  assert.equal(await page.innerText('#compass'),'001°');
  await page.click('#auto');
  assert.equal(await page.inputValue('#degree'),heading);
  await page.keyboard.press('Escape');
  assert.ok(await page.isVisible('#mapToggle'));
  await page.click('#mapToggle');
  assert.ok(await credit.isHidden());
  assert.ok(await page.isEnabled('#start'));
  await page.click('#start');
  await page.locator('body[data-mode=ski] #pause').waitFor();
  assert.ok(await credit.isHidden());
  await page.click('#pause');
  await page.locator('#resume').waitFor();
  assert.ok(await credit.isHidden());
  assert.deepEqual(await page.locator('#result button:visible').allTextContents(),['Resume','Restart','Back to start']);
  await page.click('#backToStart');
  assert.equal(await page.getAttribute('#mapToggle','aria-expanded'),'false');
  await page.locator('#creditsButton').waitFor({state:'visible'});
  assert.ok(await credit.isHidden());
  // Portrait mode must render the whole mountain view behind the start menu.
  await page.setViewportSize({width:682,height:822});
  await page.waitForFunction(()=>document.querySelector('#mountain.live')?.width===innerWidth);
  const view=await page.locator('#mountain').evaluate(c=>[c.clientWidth,c.clientHeight,c.width,c.height]);
  assert.deepEqual(view,[682,822,682,822],'clipped or stretched summit view');
  assert.deepEqual(remote.sort(),pages?assets.filter(file=>file.endsWith('.bin')).map(file=>'https://openski.test/media/'+file).sort():[]);
  assert.deepEqual(errors,[]);
  console.log('Packaged game loaded, opened the map, launched and paused offline.');
}finally{await browser.close()}
