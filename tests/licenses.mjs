import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=path=>readFileSync(path.endsWith('.txt')?'licenses/'+path:path,'utf8').replaceAll('\r\n','\n').trim();
assert.equal(read('THREE-LICENSE.txt'),read('node_modules/three/LICENSE'));
assert.equal(read('LEAFLET-LICENSE.txt'),read('node_modules/leaflet/LICENSE'));
const html=read('.build/openski.html');
for(const file of ['LICENSE','THREE-LICENSE.txt','LEAFLET-LICENSE.txt'])assert.ok(html.includes(read(file)),file);
const encoded=html.match(/id="pisteData" download="pistes.json" href="data:application\/json;base64,([^"]+)"/);
const roads=html.match(/id="roadData" download="roads.json" href="data:application\/json;base64,([^"]+)"/);
assert.deepEqual(Buffer.from(roads[1],'base64'),readFileSync('mountains/schwarzsee/roads.json'));
assert.ok(encoded);
assert.deepEqual(Buffer.from(encoded[1],'base64'),readFileSync('mountains/schwarzsee/pistes.json'));
for(const item of ['© OpenStreetMap contributors','https://www.openstreetmap.org/copyright','https://opendatacommons.org/licenses/odbl/1-0/'])assert.ok(html.includes(item));
const credits=html.match(/<dialog id="credits"[^>]*>([\s\S]*?)<\/dialog>/)[1].split(/<details\b/)[0];
assert.match(credits,/©swisstopo/);
assert.match(credits,/© OpenStreetMap contributors/);
for(const url of ['https://www.openstreetmap.org/copyright','https://opendatacommons.org/licenses/odbl/1-0/'])
  assert.ok(credits.includes('href="'+url+'"'));
console.log('Attribution, data extracts and bundled notices passed');
