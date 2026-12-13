import {readPack,usesOSM} from './pack.mjs';
import {createHash} from 'node:crypto';
import {copyFileSync,lstatSync,mkdirSync,readdirSync,readFileSync,writeFileSync} from 'node:fs';

const pages=process.argv.includes('--pages');
const dir=pages?'pages-dist':'dist';
const sources={
  'index.html':'.build/openski.html',
  'roads.json':null,
  'pistes.json':null,
  ...Object.fromEntries(['LICENSE','THREE-LICENSE.txt','LEAFLET-LICENSE.txt','NOTICES.md'].map(file=>[file,file.endsWith('.txt')?'licenses/'+file:file]))
};
const allowed=new Set(Object.keys(sources));
if(pages)allowed.add('_headers');
mkdirSync(dir,{recursive:true});
if(!lstatSync(dir).isDirectory())throw Error('Expected a real '+dir+'/ directory.');
// Refuse unexpected files and links before copying any release assets.
for(const entry of readdirSync(dir,{withFileTypes:true})){
  if(!allowed.has(entry.name)||!entry.isFile()||lstatSync(dir+'/'+entry.name).nlink!==1)
    throw Error('Unexpected item in '+dir+'/. Build in a clean directory to avoid publishing extra files.');
}
// Derive downloads from the built page, even if site.mjs runs separately.
const page=readFileSync(sources['index.html'],'utf8');
const pack=readPack(page.match(/<meta name="openski-mountain" content="([^"]+)">/)?.[1]);
const digest=createHash('sha256').update(JSON.stringify(pack)).digest('hex');
if(!page.includes('<meta name="openski-digest" content="'+digest+'">'))throw Error('Pack changed, rebuild first');
const policy=page.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/)?.[1];
if(!policy||policy.includes("connect-src 'self'")!==(pages&&pack.id==='schwarzsee'))
  throw Error('Rebuild the game for this packaging mode first');
const requested=process.argv.indexOf('--mountain');
if(requested!==-1&&process.argv[requested+1]!==pack.id)throw Error('Rebuild the requested mountain first');
for(const key of ['roads','pistes']){
  const source=pack.layers[key].path;
  if(!page.includes('data:application/json;base64,'+readFileSync(source).toString('base64')+'"'))
    throw Error('Rebuild before packaging changed '+key);
  sources[key+'.json']=source;
}
for(const [name,source] of Object.entries(sources))copyFileSync(source,dir+'/'+name);
if(pack.id!=='schwarzsee'){
  const attribution=usesOSM(pack)?'\n© OpenStreetMap contributors · https://www.openstreetmap.org/copyright · ODbL 1.0 · https://opendatacommons.org/licenses/odbl/1-0/\n':'';
  const notices=readFileSync('NOTICES.md','utf8');
  const boundary=notices.indexOf('\n## Schwarzsee\n');
  if(boundary<0)throw Error('Missing boundary for Schwarzsee notices');
  const code=notices.slice(0,boundary+1);
  writeFileSync(dir+'/NOTICES.md',code+'## Geographic data\n\n    '+pack.name+' · '+pack.credit+'\n    '+pack.source+'\n'+attribution);
}

if(pages){
  // Pin the one bundled script and match the page’s connection policy.
  const html=readFileSync(dir+'/index.html','utf8').replace(/\r\n?/g,'\n');
  const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/gi)];
  if(scripts.length!==1)throw Error('Expected a single bundled game script');
  const hash=createHash('sha256').update(scripts[0][1]).digest('base64');
  const policy=[
    "default-src 'none'", "script-src 'sha256-"+hash+"'", "style-src 'unsafe-inline'",
    "img-src data: blob:", ...(pack.id==='schwarzsee'?["connect-src 'self'"]:[]), "base-uri 'none'", "frame-ancestors 'none'", "form-action 'none'"
  ];
  writeFileSync(dir+'/_headers',[
    '/*',
    '  Content-Security-Policy: '+policy.join('; '),
    '  X-Content-Type-Options: nosniff',
    '  X-Frame-Options: DENY',
    '  Referrer-Policy: no-referrer',
    '  Permissions-Policy: camera=(), microphone=(), geolocation=()',
    '  Cache-Control: public, no-cache, no-transform',
    ''
  ].join('\n'));
}
console.log('OpenSki static site ready in '+dir+'/');
