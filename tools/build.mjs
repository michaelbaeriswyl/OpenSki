import {prepareRuns} from '../src/world/approach.js';
import {resolve} from 'node:path';
import {readPack,usesOSM} from './pack.mjs';
import {createHash} from 'node:crypto';
import {notices} from './notices.mjs';
import {mountainLayers} from './layers.mjs';
import {build} from 'esbuild';
import {jackets} from '../src/athletes/outfit.js';
import {readFileSync,writeFileSync,mkdirSync,lstatSync} from 'node:fs';
const read=file=>readFileSync(file,'utf8');
const multiplayer=process.argv.includes('--multiplayer');
const args=process.argv.slice(2).filter(a=>a!=='--pages'&&a!=='--multiplayer');
if(args.length&&(args.length!==2||args[0]!=='--mountain'))throw Error('Expected --mountain <id>');
const pack=readPack(args[1]??'schwarzsee');
const osm=usesOSM(pack);
const counts=process.argv.includes('--pages')&&pack.id==='schwarzsee';
if(multiplayer&&!counts)throw Error('Multiplayer requires a hosted Schwarzsee build (--pages)');
const escape=value=>value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const link='<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>';
const fields={
  JACKETS:Object.entries(jackets).map(([name,[color]])=>
    `<input type="radio" name="jacket" value="${escape(name)}" title="${escape(name)}" aria-label="${escape(name)}" style="--swatch:#${color.toString(16).padStart(6,'0')}"${name==='Ember'?' checked':''}>`
  ).join(''),
  PRIVACY:counts?'<h3>Privacy</h3><p>We count page loads, prompt copies, runs and play sessions. We keep separate daily totals for 30 days by sport, country, device and source. We also count multiplayer rooms, joins, races, rematches, rider starts and finishes. We group load times, frame rates and stutters into ranges and count startup failures and graphics interruptions. These counts use no cookies or player IDs. Your tab remembers when you play and how you arrived. In a race, riders share names, colors, positions and times. Rooms last up to an hour. Cloudflare handles web requests, including IP addresses.</p><label hidden><input id="excludeCounts" type="checkbox"> Exclude this browser from counts</label>':'',
  VERSION:escape(JSON.parse(read('package.json')).version),
  DIGEST:createHash("sha256").update(JSON.stringify(pack)).digest("hex"),
  ID:pack.id,NAME:escape(pack.name),CREDIT:escape(pack.credit),
  AREA:escape(pack.country?pack.name+', '+pack.country:pack.name),
  DESCRIPTION:escape(pack.description),SOURCE:escape(pack.source),
  OSM_DETAILS:osm?'<p class="credit">'+link+' · <a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noopener">ODbL 1.0</a></p>':''
};
const layers=mountainLayers(pack);
const elevations = {
  name: 'mountain-layers',
  setup(builder) {
    // Resolve terrain and art through the same digest-pinned loader.
    builder.onResolve({filter:/^#layer\//},({path})=>({path:resolve('src/world',path.slice(7)+'.gz')}));
    builder.onLoad({filter:/\.gz$/},({path})=>{
      const layer=layers.find(item=>path===resolve(item.path??'src/world/'+item.name+'.gz'));
      if(!layer)return;
      return counts?{contents:JSON.stringify(layer.request),loader:'json'}:{contents:layer.bytes,loader:'binary'};
    });
    builder.onLoad({filter:/[\\/]world[\\/]scenery\.js$/},()=>({contents:
      "export {default as structures} from '#layer/structures';"+
      "export {default as lighting} from '#layer/lighting';"}));
    // The download links already hold the exact UTF-8 source bytes.
    // Avoid a second copy of these vectors inside the game script.
    builder.onLoad({filter:/[\\/]mountains[\\/][^\\/]+[\\/](roads|pistes)\.json$/},({path})=>{
      const id=path.endsWith('roads.json')?'roadData':'pisteData';
      return {contents:"const encoded=document.getElementById('"+id+"').getAttribute('href').split(',')[1];"+
        "const bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));"+
        "export default JSON.parse(new TextDecoder().decode(bytes));"};
    });
    // Trim once at build time so menu setup doesn't have to parse every roof.
    builder.onLoad({filter:/[\\/]world[\\/]runs\.js$/},()=>{
      const {runs}=JSON.parse(read(pack.layers.pistes.path));
      const pistes=prepareRuns(runs,JSON.parse(read(pack.layers.features.path)));
      return {contents:'export const preparedRuns=()=>'+JSON.stringify(pistes)};
    });
  }
};
const {outputFiles,metafile}=await build({define:{COUNT_RUNS:String(counts),RACE_ROUTES:multiplayer?read('mountains/schwarzsee/races.json'):'null'},plugins:[elevations],metafile:true,alias:{'#mountain':resolve('mountains',pack.id)},entryPoints:['src/app/main.js'],bundle:true,minify:true,write:false,loader:{'.gz':'binary'},legalComments:'inline'});
// Check transitive imports as well as the files in dist. A temporary
// fixture can resolve dependencies from its parent node_modules.
for(const path of Object.keys(metafile.inputs)){
  if(path!=='<define:RACE_ROUTES>'&&!path.startsWith('src/')&&!path.startsWith('mountains/'+pack.id+'/')&&
      !/^(?:\.\.\/)*node_modules\//.test(path))
    throw Error('Unexpected game dependency: '+path);
}
const leaflet=read(new URL(import.meta.resolve('leaflet/dist/leaflet.css'))).replace(/url\([^)]*\)/g,'none');
// One pass over the trusted template. Metadata is text, even if it
// contains another placeholder, a replacement pattern or a dollar sign.
Object.assign(fields,{
  LEAFLET:leaflet,LICENSES:notices(true).replaceAll('&','&amp;').replaceAll('<','&lt;'),
  ROADS:readFileSync(pack.layers.roads.path).toString('base64'),
  PISTE_LABEL:JSON.parse(read(pack.layers.pistes.path)).shoreline?'Pistes and shoreline':'Pistes',
  PISTES:readFileSync(pack.layers.pistes.path).toString('base64'),
  STYLE:read('src/app/style.css')+(multiplayer?read('src/race/menu.css'):''),
  SCRIPT:outputFiles[0].text.replace(/<\/script/gi,'<\\/script')
});
const template=read('src/app/template.html');
// A portable build identifier. A source export has no Git metadata.
fields.BUILD=createHash('sha256').update(template).update(JSON.stringify(fields)).digest('hex').slice(0,8);
const html=template.replace(/{{([A-Z_]+)}}|\/\* ([A-Z_]+) \*\//g,(_,key,slot)=>{
  if(!Object.hasOwn(fields,key??slot))throw Error('Unknown template slot');
  return fields[key??slot];
});
mkdirSync('.build',{recursive:true});
const path='.build/openski.html';
const prior=lstatSync(path,{throwIfNoEntry:false});
if(!lstatSync('.build').isDirectory()||(prior&&(!prior.isFile()||prior.nlink!==1)))
  throw Error('Expected a local build directory and regular output file');
// Keep the script pin on static hosts that do not apply a headers file.
const script=html.match(/<script>([\s\S]*?)<\/script>/i)[1].replace(/\r\n?/g,'\n');
const hash=createHash('sha256').update(script).digest('base64');
const policy="default-src 'none'; script-src 'sha256-"+hash+"'; style-src 'unsafe-inline'; img-src data: blob:"+(counts?" 'self'":"")+"; "+(counts?"connect-src 'self'; ":"")+"base-uri 'none'; form-action 'none'";
writeFileSync(path,html
  .replace('<title>',()=>'<meta http-equiv="Content-Security-Policy" content="'+policy+'">\n<title>'));
