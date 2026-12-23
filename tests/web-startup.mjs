// Run after build:launch with Wrangler serving web-dist on loopback.
// Measure a new browser context each time. Reload once to check cache reuse.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {chromium,webkit} from 'playwright';

const port = Number(process.argv.slice(2).find(arg => arg !== '--webkit') ?? 8784);
assert(Number.isInteger(port) && port >= 1024 && port < 65536);
const url = 'http://127.0.0.1:' + port + '/play';
const response = await fetch(url, {redirect:'error'});
assert.equal(response.status, 200);
assert.ok(Buffer.from(await response.arrayBuffer()).equals(readFileSync('web-dist/play.html')),
  'Local preview differs from the launch build');
// WebKit can fetch a preloaded resource again when the game checks its
// integrity. Check requests before and after a second visit on the same tab.
async function checkWebKit() {
  const browser = await webkit.launch();
  try {
    const page = await browser.newPage({
      viewport:{width:390,height:844}, hasTouch:true, isMobile:true, reducedMotion:'reduce'
    });
    const layers = [], errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => {
      const path = new URL(request.url()).pathname;
      if (path.endsWith('.bin')) layers.push(path);
    });
    for (const visit of ['First visit','Return visit']) {
      layers.length = 0;
      await page.goto(url);
      await page.waitForSelector('#mountain.live');
      assert.deepEqual(layers.sort(), ['/media/fabric.bin','/media/height.bin','/media/horizon.bin','/media/lighting.bin','/media/spruce.bin','/media/structures.bin','/media/trees.bin','/media/water.bin']);
      await page.tap('#mapToggle');
      await page.tap('#start');
      await page.waitForFunction(() => parseInt(document.getElementById('length').textContent) > 0);
      await page.tap('#pause');
      await page.waitForSelector('#resume');
      assert.deepEqual(errors, []);
      console.log(visit, 'loaded eight layers, skied and paused in WebKit');
      await page.goto('about:blank');
    }
  } finally {
    await browser.close();
  }
}

if (process.argv.includes('--webkit')) {
  await checkWebKit();
  process.exit(0);
}
const browser = await chromium.launch({
  channel:'chromium', args:['--use-angle=swiftshader', '--enable-unsafe-swiftshader']
});
const samples = [];
try {
  for (let i = 0; i < 20; i++) {
    const page = await browser.newPage({viewport:{width:1280,height:720}});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      const times = window.startup = {};
      new MutationObserver(() => {
        if (document.body?.dataset.mode === 'map') times.menu ??= Math.round(performance.now());
        if (document.querySelector('#mountain.live')) times.preview ??= Math.round(performance.now());
      }).observe(document, {subtree:true, attributes:true, attributeFilter:['data-mode','class']});
    });
    const client = await page.context().newCDPSession(page);
    await client.send('Network.enable');
    await client.send('Network.emulateNetworkConditions', {
      offline:false, latency:40, downloadThroughput:1250000, uploadThroughput:250000
    });
    async function measure() {
      await page.waitForSelector('body:has(#mountain.live) #mapToggle:enabled', {timeout:50000});
      const stats = await page.evaluate(() => {
        const navigation = performance.getEntriesByType('navigation')[0];
        const assets = performance.getEntriesByType('resource').filter(item =>
          new URL(item.name).pathname.startsWith('/media/'));
        const all = [navigation, ...assets];
        return {ms:window.startup.preview, menu:window.startup.menu,
          firstByte:Math.round(navigation.responseStart),
          firstPaint:Math.round(performance.getEntriesByName('first-contentful-paint')[0]?.startTime),
          downloaded:Math.round(Math.max(...all.map(item => item.responseEnd))),
          layers:assets.filter(item => new URL(item.name).pathname.endsWith('.bin')).length,
          encoded:all.reduce((bytes,item) => bytes + item.encodedBodySize, 0),
          transfer:all.reduce((bytes,item) => bytes + item.transferSize, 0)};
      });
      assert.deepEqual(errors, []);
      return stats;
    }
    await page.goto(url, {waitUntil:'commit'});
    const sample = await measure();
    samples.push(sample);
    console.log('Cold', i + 1, sample);
    if (i === 0) {
      const started = await page.evaluate(() => performance.now());
      await page.click('#mapToggle');
      await page.click('#start');
      await page.waitForSelector('body[data-mode=ski] #pause');
      const ready = await page.evaluate(() => new Promise(resolve =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now())))));
      console.log('Start to play', Math.round(ready - started), 'ms');
      await page.click('#pause');
      await page.waitForSelector('#resume');
      assert.deepEqual(errors, []);
    }
    if (i === 19) {
      await page.reload({waitUntil:'commit'});
      const repeat = await measure();
      console.log('Reload', repeat);
      assert.ok(repeat.transfer < sample.transfer / 2, 'Check reuse of cached terrain');
    }
    await page.close();
  }
} finally {
  await browser.close();
}
const p75 = samples.map(s => s.ms).sort((a,b) => a-b)[14];
console.log('Cold p75', p75, 'ms');
assert.ok(samples.every(s => s.layers === 8 && s.menu > 0 && s.ms >= s.menu &&
  s.transfer > 0 && s.encoded > 0 && s.encoded < 8_000_000), 'Check terrain requests and 8 MB limit');
assert.ok(p75 <= 12000, 'Check the 12 second cold start target');
