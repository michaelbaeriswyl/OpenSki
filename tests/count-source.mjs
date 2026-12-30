import assert from 'node:assert/strict';
import {test} from 'node:test';

test('only a known category survives a trip from the homepage to a first run', async t => {
  const tab = new Map(), posts = [];
  const fake = {
    location: {origin:'https://www.openski.dev'},
    document: {},
    navigator: {onLine:true},
    localStorage: {getItem:()=>null},
    sessionStorage: {getItem:k=>tab.get(k), setItem:(k,v)=>tab.set(k,v)},
    fetch: async (url, options) => posts.push([url, options.body])
  };
  for (const [key,value] of Object.entries(fake)) {
    const old = Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{configurable:true,value});
    t.after(()=>{ if(old) Object.defineProperty(globalThis,key,old); else delete globalThis[key] });
  }

  const app = 'Mozilla/5.0 (iPhone) LinkedInApp/1.2.3 private';
  const cases = [
    ['linkedin', '?utm_source=LinkedIn&utm_campaign=private', 'https://github.com/'],
    ['linkedin', '?ref=lnkd.in'],
    ['linkedin', '?source=LinkedIn_Post'],
    ['linkedin', '?utm_source=www.linkedin.com'],
    ['linkedin', '', 'https://www.linkedin.com/feed/private'],
    ['linkedin', '', 'https://lnkd.in/private'],
    ['linkedin', '', 'android-app://com.linkedin.android/private'],
    ['linkedin', '', '', app],
    ['github', '?utm_source=github&ref=linkedin', '', app],
    ['search', '', 'https://www.google.ch/search?q=private', app],
    ['other', '', 'https://linkedin.com.example/private'],
    ['other', '', 'android-app://com.linkedin.android.example/'],
    ['direct', '?utm_source=linkedin-private&private=linkedin', '', 'NotLinkedInApp/1.2'],
    ['direct', '', 'invalid referrer'],
    ['direct', '', 'https://openski.dev/'],
    ['direct', '', '', 'Mozilla/5.0 (iPhone) AppleWebKit/605.1']
  ];
  for (const [i, [category, query, referrer='', agent='']] of cases.entries()) {
    tab.clear();
    posts.length = 0;
    fake.location.origin = i % 2 ? 'https://openski.dev' : 'https://www.openski.dev';
    fake.location.search = query;
    fake.document.referrer = referrer;
    fake.navigator.userAgent = agent;
    // A full navigation loses module state. Only sessionStorage survives.
    const home = await import('../src/app/count.js?home=' + i);
    await home.count('home');
    fake.location.search = '';
    fake.document.referrer = '';
    const game = await import('../src/app/count.js?play=' + i);
    await game.count('play');
    await game.count('ski');
    await game.count('speed');
    const expected = ['home','play','ski:'+category,'speed:again'];
    assert.deepEqual(posts, expected.map(body=>[fake.location.origin+'/_counts', body]), 'case '+i);
    assert.deepEqual([...tab.keys()], ['openski.play']);
    const state = JSON.parse(tab.get('openski.play'));
    assert.deepEqual(state, {last:state.last, started:true, ...(category==='direct'?{}:{source:category})});
  }
});
