// Run after build:launch with Wrangler serving web-dist on loopback.
// Measure a new browser context each time. Reload once to check cache reuse.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {chromium} from 'playwright';

const url = 'http://127.0.0.1:8784/play';
const response = await fetch(url, {redirect:'error'});
assert.equal(response.status, 200);
assert.ok(Buffer.from(await response.arrayBuffer()).equals(readFileSync('web-dist/play.html')),
  'Local preview differs from the launch build');
const browser = await chromium.launch({
  channel:'chromium', args:['--use-angle=swiftshader', '--enable-unsafe-swiftshader']
});
const samples = [];
try {
  for (let i = 0; i < 20; i++) {
    const page = await browser.newPage({viewport:{width:1280,height:720}});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const client = await page.context().newCDPSession(page);
    await client.send('Network.enable');
    await client.send('Network.emulateNetworkConditions', {
      offline:false, latency:40, downloadThroughput:1250000, uploadThroughput:250000
    });
    async function measure() {
      await page.waitForSelector('body:has(#mountain.live) #start:enabled', {timeout:50000});
      const stats = await page.evaluate(() => {
        const navigation = performance.getEntriesByType('navigation')[0];
        return {ms:Math.round(performance.now()), encoded:navigation.encodedBodySize,
          transfer:navigation.transferSize};
      });
      assert.deepEqual(errors, []);
      return stats;
    }
    await page.goto(url, {waitUntil:'commit'});
    const sample = await measure();
    samples.push(sample);
    console.log('Cold', i + 1, sample);
    if (i === 0) {
      await page.click('#start');
      await page.waitForSelector('body[data-mode=ski] #pause');
      await page.click('#pause');
      await page.waitForSelector('#resume');
      assert.deepEqual(errors, []);
    }
    if (i === 19) {
      await page.reload({waitUntil:'commit'});
      console.log('Reload', await measure());
    }
    await page.close();
  }
} finally {
  await browser.close();
}
const p75 = samples.map(s => s.ms).sort((a,b) => a-b)[14];
console.log('Cold p75', p75, 'ms');
assert.ok(samples.every(s => s.transfer > 0 && s.encoded > 0 && s.encoded < 10000000), 'Check the 10 MB limit');
assert.ok(p75 <= 12000, 'Check the 12 second cold start target');
