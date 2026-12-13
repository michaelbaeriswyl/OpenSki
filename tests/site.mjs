import assert from 'node:assert/strict';
import {readPack,usesOSM} from '../tools/pack.mjs';
import {pathToFileURL} from 'node:url';
import {readFileSync,readdirSync} from 'node:fs';
import {chromium} from 'playwright';

// Keep the hosted check small. Full graphics comparisons run separately
// on a reference GPU. The packaged page must also run without a server.
const pages=process.argv.includes('--pages');
const browser=await chromium.launch({channel:'chromium',args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try{
  const page=await browser.newPage({offline:true,reducedMotion:'reduce',viewport:{width:800,height:580}});
  const errors=[],remote=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  page.on('request',r=>{if(/^https?:/.test(r.url()))remote.push(new URL(r.url()).origin)});
  page.setDefaultTimeout(90000);
  if(pages){
    const files=['index.html','roads.json','pistes.json','NOTICES.md','LICENSE','LEAFLET-LICENSE.txt','THREE-LICENSE.txt','_headers'];
    assert.deepEqual(readdirSync('pages-dist').sort(),files.sort());
    const [scope,...lines]=readFileSync('pages-dist/_headers','utf8').trimEnd().split('\n');
    assert.equal(scope,'/*');
    const headers=Object.fromEntries(lines.map(line=>line.trim().split(/: (.*)/).slice(0,2)));
    assert.match(headers['Content-Security-Policy'],/script-src 'sha256-[A-Za-z0-9+/]+=*';/);
    assert.match(headers['Content-Security-Policy'],/frame-ancestors 'none'/);
    assert.equal(headers['X-Content-Type-Options'],'nosniff');
    // Fulfil the one allowed request locally. No CDN, DNS or credentials needed.
    await page.route('https://openski.test/',route=>route.fulfill({
      headers,contentType:'text/html; charset=utf-8',path:'pages-dist/index.html'
    }));
    await page.goto('https://openski.test/');
  }else await page.goto(pathToFileURL('dist/index.html').href);
  assert.equal(await page.title(),'OpenSki');
  const policy=await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
  assert.match(policy,/default-src 'none'; script-src 'sha256-[A-Za-z0-9+/]+=*';/);
  await page.locator('#mountain.live').waitFor();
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
  await page.locator('#map').waitFor();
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
  assert.deepEqual(remote,pages?['https://openski.test']:[]);
  assert.deepEqual(errors,[]);
  console.log('Packaged game loaded, opened the map, launched and paused offline.');
}finally{await browser.close()}
