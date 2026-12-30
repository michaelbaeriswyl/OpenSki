import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { chromium } from 'playwright';
import { checkCounts } from './counts-browser.mjs';

const dir = 'web-dist/';
const out = '.build/preview/';
mkdirSync(out, { recursive: true });
const icons = [...readFileSync('website/index.html','utf8').matchAll(/<img src="media\/([a-z0-9-]+\.svg)"/g)].map(m => m[1]);
assert.equal(new Set(icons).size, 4);
const expected = ['index.html','about.html','play.html','site.css','site.js','_headers','LICENSE','NOTICES.md',
  'LEAFLET-LICENSE.txt','THREE-LICENSE.txt','pistes.json','roads.json','media',
  ...['height.bin','spruce.bin','fabric.bin','structures.bin','lighting.bin','horizon.bin','trees.bin','water.bin','summit.jpg','sunset.jpg','sunset-portrait.jpg','board.jpg','ski.jpg','flight.jpg','speed.jpg','layer-1.webp', 'layer-2.webp', 'layer-3.webp', 'rise.webp', 'routes.js',
  ...icons, 'icons.txt','openski-trailer.mp4'].map(name=>'media/'+name)];
assert.deepEqual(readdirSync(dir,{recursive:true}).sort(), expected.sort());
assert.ok(readFileSync(dir+'play.html').equals(readFileSync('pages-dist/index.html')));
const game = readFileSync(dir+'play.html','utf8');
const {version} = JSON.parse(readFileSync('package.json','utf8'));
assert.ok(game.includes(`id="version">v${version}</small>`));
assert.ok(readFileSync(dir+'index.html','utf8').includes(`/releases/tag/v${version}">v${version}</a>`));
const multiplayer = process.argv.includes('--multiplayer');
assert.equal(game.includes('/_race/'), multiplayer);
let total = Buffer.byteLength(game);
for (const layer of ['spruce','fabric','structures','lighting','height','horizon','trees','water']) {
  const bytes = readFileSync(dir+'media/'+layer+'.bin');
  const hash = createHash('sha256').update(bytes).digest();
  const url = 'media/'+layer+'.bin?v='+hash.toString('hex').slice(0,16);
  // A fetch preload and a pinned fetch can download the same file twice in WebKit.
  assert.equal(game.split(url).length, 2, 'Each terrain URL should appear once');
  assert.ok(game.includes('sha256-'+hash.toString('base64')));
  total += bytes.length;
}
assert.ok(total < 8_000_000, 'Check total startup bytes including terrain');
const rules = {};
let headers;
for (const line of readFileSync(dir+'_headers','utf8').trimEnd().split('\n')) {
  if (line.startsWith('/')) headers = rules[line] = {};
  else {
    const [key,value] = line.trim().split(/: (.*)/);
    headers[key] = value;
  }
}
assert.deepEqual(rules['/play'], rules['/play.html']);
assert.match(rules['/play']['Content-Security-Policy'], /script-src 'sha256-/);
for (const path of ['/', '/play']) assert.match(rules[path]['Content-Security-Policy'], /; connect-src 'self';/);
assert.equal(rules['/*']['X-Content-Type-Options'],'nosniff');
assert.match(rules['/']['Content-Security-Policy'], /default-src 'none'/);
for (const path of ['/index','/index.html','/about','/about.html']) assert.deepEqual(rules[path],rules['/']);

const browser = await chromium.launch({channel:'chromium',args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
try {
  const page = await browser.newPage({offline:true,viewport:{width:1360,height:820},permissions:['clipboard-read','clipboard-write']});
  const errors = [], requests = [];
  page.on('pageerror', e=>errors.push(e.message));
  page.on('console', m=>{ if(m.type()==='error') errors.push(m.text()) });
  const origin = 'https://openski.test';
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    const file = path === '/' ? 'index.html' : path.slice(1);
    if (url.origin !== origin || !expected.includes(file)) {
      errors.push(url.href);
      return route.abort();
    }
    requests.push(file);
    return route.fulfill({path:dir+file, headers:{...rules['/*'],...rules[path]}});
  });
  await page.goto(origin+'/');
  const meta = property => page.locator('meta[property="'+property+'"]').getAttribute('content');
  const canonical = 'https://www.openski.dev/';
  assert.equal(await page.locator('link[rel=canonical]').getAttribute('href'),canonical);
  assert.equal(await meta('og:url'),canonical);
  assert.equal(await meta('og:title'),await page.title());
  assert.equal(await meta('og:description'),await page.locator('meta[name=description]').getAttribute('content'));
  assert.equal(await page.locator('meta[name="twitter:card"]').getAttribute('content'),'summary_large_image');
  const cover = page.locator('img.vista');
  await cover.evaluate(img=>img.decode());
  assert.equal(await meta('og:image'),canonical+await cover.getAttribute('src'));
  assert.deepEqual([Number(await meta('og:image:width')),Number(await meta('og:image:height'))],
    await cover.evaluate(img=>[img.naturalWidth,img.naturalHeight]));
  assert(!requests.includes('media/openski-trailer.mp4') && !requests.includes('play.html'));
  await page.screenshot({path:out+'home.jpg',quality:90});
  const watch = page.getByRole('link',{name:'Watch trailer 0:50'});
  assert.equal(await watch.getAttribute('href'),'media/openski-trailer.mp4');
  assert.equal(await page.locator('video').getAttribute('src'),await watch.getAttribute('href'));
  await watch.click();
  await page.waitForFunction(()=>document.querySelector('video').currentTime>0);
  assert.equal(await page.evaluate(()=>document.querySelector('video').duration),50);
  const film = page.getByRole('dialog',{name:'OpenSki trailer'});
  assert.ok(await film.getByRole('button',{name:'Close video'}).isVisible());
  assert.equal(await film.getAttribute('aria-describedby'),'filmCredits');
  assert.match(await film.locator('#filmCredits').textContent(),/©swisstopo.*© OpenStreetMap contributors/);
  assert.equal(await film.locator('small').count(),0);
  assert.ok(await film.evaluate(dialog =>
    Math.abs(dialog.getBoundingClientRect().bottom - dialog.querySelector('video').getBoundingClientRect().bottom) < 1
  ), 'The video should fill the dialog to its bottom edge');
  await page.keyboard.press('Escape');
  await page.waitForFunction(()=>document.querySelector('video').paused);
  assert.ok(await page.locator('#watch:focus').isVisible());
  await page.click('[href="#build"]');
  await page.click('#copy');
  const shown = await page.innerText('.prompt code');
  const prompt = await page.evaluate(()=>navigator.clipboard.readText());
  assert.equal(await page.locator('#build input, #build form').count(),0);
  const repo = 'https://github.com/michaelbaeriswyl/OpenSki';
  assert(!shown.includes('github.com'));
  assert.equal(await page.getAttribute('.prompt code a','href'),repo);
  assert.equal(prompt,shown.replace('the OpenSki repo',repo));
  assert.equal(prompt,'Clone the latest from '+repo+' with --depth 1. Use skills/openski/SKILL.md to build La Berra in Switzerland and open it locally.');
  assert.equal(await page.locator('.prompt code').evaluate(el=>{
    const selection = window.getSelection();
    selection.selectAllChildren(el);
    const clipboardData = new DataTransfer();
    el.dispatchEvent(new ClipboardEvent('copy',{bubbles:true,cancelable:true,clipboardData}));
    selection.removeAllRanges();
    return clipboardData.getData('text/plain');
  }),prompt);
  for(const path of ['README.md','docs/openski-skill.md']){
    assert.ok(readFileSync(path,'utf8').includes(prompt),path+' should match the copied prompt');
  }
  await page.click('nav a[href="#how"]');
  assert.equal(await page.locator('#relief img:visible').getAttribute('src'),'media/layer-1.webp');
  assert.equal(await page.innerText('#relief .location'),'Schwarzsee, Switzerland');
  const canvas = page.locator('#relief canvas');

  for(const i of [1,2,0]){
    await page.locator('.layers button').nth(i).click();
    assert.equal(await page.locator('.layers button[aria-pressed=true] b').innerText(),String(i+1));
    await canvas.waitFor({state:'visible',timeout:2000});
    assert.equal(await page.locator('#relief img:visible').getAttribute('src'),'media/layer-'+(i+1)+'.webp');
    await page.locator('#relief img:visible').evaluate(img=>img.decode());
    assert(await canvas.evaluate(el=>el.getContext('2d').getImageData(800,600,1,1).data[3]>0));
    if(i===2){
      // Only the upper runs should appear initially. A whole-image swap fails this check.
      await page.waitForFunction(()=>{
        const ctx = document.querySelector('#relief canvas').getContext('2d');
        function red(x,y,w,h){
          const data = ctx.getImageData(x,y,w,h).data;
          for(let i=0;i<data.length;i+=4) if(data[i]>145 && data[i]>data[i+1]*1.5) return true;
          return false;
        }
        return red(510,350,100,110) && !red(750,615,140,110);
      },null,{timeout:1500});
    }
    await canvas.waitFor({state:'hidden'});
  }
  await page.emulateMedia({reducedMotion:'reduce'});
  for(const i of [2,0]){
    await page.locator('.layers button').nth(i).click();
    assert(await canvas.isHidden());
    assert.equal(await page.locator('#relief img:visible').getAttribute('src'),'media/layer-'+(i+1)+'.webp');
  }
  await page.emulateMedia({reducedMotion:'no-preference'});
  assert.deepEqual(await page.locator('[href="play.html"]').allTextContents(),['Play now','Play now','Play now']);
  assert.equal(await page.locator('.agents a').count(),4);
  await page.evaluate(()=>Promise.all([...document.images].filter(img=>!img.hidden).map(img=>{img.loading='eager';return img.decode()})));
  await page.evaluate(()=>scrollTo(0,0));
  await page.screenshot({path:out+'site.jpg',fullPage:true,quality:88});
  assert.equal(await page.locator('footer a[href="#sources"]').count(),0);
  assert.equal(await page.getByRole('link',{name:'Feature request or bug report ↗'}).getAttribute('href'),repo+'/issues');
  const privacy = page.getByRole('dialog',{name:'Privacy'});
  await page.getByRole('button',{name:'Privacy'}).click();
  assert.ok(await privacy.isVisible());
  const notice = await privacy.locator('p').innerText();
  assert.equal(notice,'We count page loads, prompt copies, runs and play sessions. We keep separate daily totals for 30 days by sport, country, device and source. We also count multiplayer rooms, joins, races, rematches, rider starts and finishes. We group load times, frame rates and stutters into ranges and count startup failures and graphics interruptions. These counts use no cookies or player IDs. Your tab remembers when you play and how you arrived. In a race, riders share names, colors, positions and times. Rooms last up to an hour. Cloudflare handles web requests, including IP addresses.');
  await privacy.getByRole('button',{name:'Close privacy notice'}).click();
  assert.ok(await privacy.isHidden());
  await page.click('#showPrivacy');
  assert.ok(readFileSync(dir+'play.html','utf8').includes('<h3>Privacy</h3><p>'+notice+'</p>'));
  await page.keyboard.press('Escape');
  assert.ok(await page.locator('#showPrivacy:focus').isVisible());
  await page.waitForSelector('#sources');
  assert.doesNotMatch(await page.innerText('#sources'),/page loads|Global Privacy Control|Do Not Track/);
  assert.deepEqual(await page.locator('#sources .credits a:visible').allTextContents(),
    ['©swisstopo','© OpenStreetMap']);
  assert.ok(await page.locator('#sources').getByRole('link',{name:'© OpenStreetMap contributors',exact:true}).isVisible());
  assert.equal(await page.locator('#sources [download], #sources details').count(),0);
  assert.deepEqual(await page.locator('#sources a').evaluateAll(links=>links.map(a=>a.href)),
    ['https://www.swisstopo.admin.ch/en','https://www.openstreetmap.org/copyright']);
  await page.goto(origin+'/about.html');
  await page.waitForURL(origin+'/index.html#how');
  for (const width of [320,390,768,980]) {
    await page.setViewportSize({width,height:844});
    await page.goto(origin+'/index.html');
    await page.evaluate(()=>scrollTo(0,0));
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow '+width);
    const image = width <= 390 ? 'sunset-portrait.jpg' : 'sunset.jpg';
    assert.equal(await cover.evaluate(img=>img.currentSrc), origin+'/media/'+image);
    if(width===390) await page.screenshot({path:out+'phone.jpg'});
  }
  await page.setViewportSize({width:1100,height:740});
  await page.click('#how .primary');
  await page.waitForSelector('#mountain.live',{timeout:90000});
  assert.match(await page.innerText('.region strong'),/Schwarzsee/);
  await page.click('#creditsButton');
  assert.ok((await page.innerText('#credits')).includes(notice));
  await page.click('#creator summary');
  assert.equal(await page.innerText('#creator blockquote'),prompt);
  await page.click('#credits button');
  for (const sport of ['ski','board','flight','speed']) {
    await page.click('[data-sport='+sport+']');
    assert.equal(await page.getAttribute('[data-sport='+sport+']','aria-pressed'),'true');
    assert.equal(await page.getByRole('button',{name:'Ride with Friends',exact:true}).isVisible(),
      multiplayer && (sport === 'ski' || sport === 'board'));
    await page.getByRole('button',{name:'Ride Solo',exact:true}).click();
    await page.click('#start');
    await page.waitForSelector('body[data-mode=ski] #pause');
    console.log('Started', sport);
    await page.click('#pause');
    await page.click('#backToStart');
  }
  await page.unroute('**/*');
  await page.goto(pathToFileURL(dir+'index.html').href);
  await page.waitForSelector('#copy');
  assert.deepEqual(errors,[]);
  console.log('Verified launch package, deferred video, prompt, credits, responsive layout and four sport starts.');
  await page.close();
  await checkCounts(browser, rules);
} finally {
  await browser.close();
}
