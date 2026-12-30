// Use a real loopback server. Browser route mocks can miss the final Origin header.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { chromium, webkit } from 'playwright';

// Allow only this test origin in the in-memory copy of the module.
const source = readFileSync('src/app/count.js','utf8')
  .replace(/const production = .*;/, 'const production = [location.origin];');
const posts = [];
const server = createServer(async (req,res) => {
  if (req.method === 'POST') {
    let body = '';
    for await (const chunk of req) body += chunk;
    const { origin, cookie, authorization, referer } = req.headers;
    posts.push({ path:req.url, body, origin, cookie, authorization, referer });
    if (body === 'copy' && req.url === '/_counts')
      res.writeHead(307, { Location:'/unexpected' });
    else res.writeHead(204);
    return res.end();
  }
  if (req.url === '/count.js') {
    res.writeHead(200, { 'Content-Type':'text/javascript' });
    return res.end(source);
  }
  res.writeHead(200, {
    'Content-Type':'text/html', 'Referrer-Policy':'no-referrer',
    'Set-Cookie':'example=private; Path=/; SameSite=Strict',
    'Content-Security-Policy':"default-src 'self'; connect-src 'self'"
  });
  res.end('<title>Test counts</title>');
});

await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
try {
  const origin = 'http://127.0.0.1:' + server.address().port;
  for (const engine of [chromium, webkit]) {
    posts.length = 0;
    const browser = await engine.launch(engine === chromium ? {channel:'chromium'} : {});
    try {
      const page = await browser.newPage();
      await page.goto(origin + '/private?example=private#private');
      assert.ok((await page.context().cookies()).some(c => c.name === 'example'));
      await page.evaluate(async () => {
        const { count, countPerformance } = await import('/count.js');
        await count('play');
        await count('copy');
        await countPerformance('perf:load:2');
        await countPerformance('perf:load:12');
        localStorage.setItem('openski.exclude','1');
        await count('play');
        await countPerformance('perf:frames:2:1');
      });
      assert.deepEqual(posts, ['play','copy','perf:load:2'].map(body => ({
        path:'/_counts', body, origin, cookie:undefined, authorization:undefined, referer:undefined
      })));
      console.log(engine.name(), 'verified count origin, privacy, redirect rejection and opt-out');
    } finally {
      await browser.close();
    }
  }
} finally {
  server.close();
}
