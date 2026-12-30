import assert from 'node:assert/strict';

// Intercept every request in an offline context. Only the browser's online
// signal changes, so a failed assertion cannot send real production counts.
export async function checkCounts(browser, rules) {
  const page = await browser.newPage({offline:true, reducedMotion:'reduce', viewport:{width:1000,height:720}});
  const home = 'https://openski.dev', play = 'https://www.openski.dev';
  const errors = [], counts = [], diagnostics = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => {
    const scenario = location.hash.slice(1);
    Object.defineProperties(navigator, {
      onLine: {value:scenario !== 'offline'},
      doNotTrack: {value:scenario === 'dnt' ? '1' : '0'},
      globalPrivacyControl: {value:scenario === 'gpc'},
      clipboard: {value:{writeText:async () => {}}}
    });
  });
  for (const url of [home, play])
    await page.context().addCookies([{name:'test',value:'omit-me',url}]);
  await page.route('**/*', async route => {
    const request = route.request();
    const {origin,pathname} = new URL(request.url());
    if (pathname === '/_counts') {
      const headers = await request.allHeaders();
      const target = request.postData()?.startsWith('perf:') ? diagnostics : counts;
      target.push([request.url(), request.method(), request.postData(), headers.origin, headers['content-type'],
        headers.cookie, headers.referer, headers.authorization]);
      // A failed request must leave the game playable and never retry.
      return request.postData() === 'board:again' ? route.abort() : route.fulfill({status:204});
    }
    const file = pathname === '/' ? 'index.html' : pathname === '/play' ? 'play.html' : pathname.slice(1);
    if (request.method() !== 'GET' || !/^(index\.html|play\.html|site\.(css|js)|media\/[\w.-]+)$/.test(file)) {
      errors.push(request.url());
      return route.abort();
    }
    return route.fulfill({path:'web-dist/'+file, headers:{...rules['/*'],...rules[pathname]}});
  });

  await page.goto(home+'/?ignored=1');
  await page.click('#copy');
  assert.equal(await page.innerText('[role=status]'),'Copied');
  await page.evaluate(() => { navigator.clipboard.writeText = async () => { throw Error('denied') } });
  await page.click('#copy');
  assert.equal(await page.innerText('[role=status]'),'Text selected. Use Copy.');
  await page.goto(play+'/play?ignored=1');
  await page.waitForSelector('#mountain.live',{timeout:90000});
  assert.equal(await page.getByRole('button',{name:'Ride with Friends'}).isVisible(),process.argv.includes('--multiplayer'));
  for (const sport of ['ski','board','flight','speed']) {
    await page.click('[data-sport='+sport+']');
    await page.click('#mapToggle');
    await page.click('#start');
    await page.click('#pause');
    if (sport === 'ski') {
      await page.click('#resume');
      await page.click('#openRoute');
      await page.click('#continueRun');
      await page.keyboard.press('r');
      await page.click('#pause');
      await page.click('#retry');
      await page.click('#pause');
    }
    await page.click('#backToStart');
  }
  const expected = ['home','copy','play','ski:direct','ski:again','ski:again','board:again','flight:again','speed:again'].map(event => {
    const origin = ['home','copy'].includes(event) ? home : play;
    return [origin+'/_counts','POST',event,origin,'text/plain;charset=UTF-8',undefined,undefined,undefined];
  });
  assert.deepEqual(counts,expected);

  const loads = () => diagnostics.filter(row => row[2].startsWith('perf:load:')).length;
  assert.equal(loads(),1);
  const beforeOptOut = diagnostics.length;
  for (const url of [home+'/?1#dnt',home+'/?2#gpc',home+'/?3#offline','http://openski.dev/','https://preview.openski.dev/']) {
    await page.goto(url);
    await page.click('#copy');
    assert.equal(await page.innerText('[role=status]'),'Copied');
  }
  await page.goto(play+'/play#gpc');
  await page.click('#mapToggle',{timeout:90000});
  await page.click('#start');
  await page.click('#pause');
  assert.deepEqual(counts,expected);
  await page.goto(play+'/#privacy');
  const exclude = page.getByLabel('Exclude this browser from counts');
  await exclude.check();
  await page.reload();
  assert.equal(await exclude.isChecked(),true);
  await page.goto(play+'/play');
  await page.click('#creditsButton');
  assert.equal(await exclude.isChecked(),true);
  assert.equal(diagnostics.length,beforeOptOut);
  await exclude.uncheck();
  assert.equal(await page.evaluate(()=>localStorage.getItem('openski.exclude')),null);
  await exclude.check();
  await page.keyboard.press('Escape');
  await page.click('#mapToggle',{timeout:90000});
  await page.click('#start');
  await page.click('#pause');
  assert.deepEqual(counts,expected);
  await page.goto(play+'/#privacy');
  assert.equal(diagnostics.length,beforeOptOut);
  await exclude.uncheck();
  await page.goto(play+'/?utm_source=signal&ignore=private');
  await page.goto(play+'/play');
  await page.click('#mapToggle',{timeout:90000});
  await page.click('#start');
  await page.click('#pause');
  assert.deepEqual(counts.slice(expected.length).map(c=>c[2]),['home','play','ski:signal']);
  await page.goto(play+'/');
  await page.goto(play+'/#privacy');
  await exclude.waitFor();
  const before = counts.length;
  await page.evaluate(() => {
    Storage.prototype.setItem = () => { throw new DOMException('Full','QuotaExceededError') };
  });
  await exclude.check();
  await page.getByRole('alert').waitFor();
  await page.getByRole('button',{name:'Close privacy notice'}).click();
  await page.click('#copy');
  assert.equal(await page.innerText('[role=status]'),'Copied');
  assert.equal(counts.length,before);
  for (const row of diagnostics) {
    assert.match(row[2],/^perf:(?:load:[0-4]|frames:[0-4]:[0-3])$/);
    assert.deepEqual(row,[play+'/_counts','POST',row[2],play,'text/plain;charset=UTF-8',undefined,undefined,undefined]);
  }
  assert.deepEqual(errors,[]);
  await page.close();
  console.log('Verified anonymous counts, restarts, resumes, failed requests, offline mode and privacy signals.');
}
