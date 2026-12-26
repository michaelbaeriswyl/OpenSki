// Schema 1 is the fixed grid consumed by terrain.js. Validate the actual
// files the bundler will use, without importing any code from the pack.
import {createHash} from 'node:crypto';
import {lstatSync,readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';

const rasters={
  height:[3000,2,2],horizon:[1201,50,2],water:[3000,2,1],trees:[1000,6,1]
};
const keys=[...Object.keys(rasters),'features','roads','pistes'];
const MiB=1024*1024;
function check(ok,where){
  if(!ok)throw Error('Invalid mountain pack: '+where);
}
function regular(file,limit){
  const stat=lstatSync(file);
  check(stat.isFile()&&stat.nlink===1&&stat.size>0&&stat.size<=limit,file+' must be a regular file without links and within the size limit');
  return readFileSync(file);
}
function json(data,file){
  try{
    const source=new TextDecoder('utf-8',{fatal:true}).decode(data);
    return JSON.parse(source,(key,value)=>{
      if(key==='__proto__'||typeof value==='number'&&!Number.isFinite(value))throw Error('unsafe JSON value');
      return value;
    });
  }catch(error){
    throw Error('Invalid JSON in '+file,{cause:error});
  }
}
function text(value,label){
  check(typeof value==='string'&&value.trim()&&!/[<>\p{Cc}\p{Cs}]/u.test(value),label+' must be plain text');
}
function list(value,label,min=0){
  check(Array.isArray(value)&&value.length>=min,label+' must be an array with at least '+min+' entries');
  return value;
}
function tuple(value,n,label){
  check(Array.isArray(value)&&value.length===n&&value.every(Number.isFinite),label+' needs '+n+' finite numbers');
}
function coordinate(value){
  return Number.isFinite(value)&&value>=0&&value<=6000;
}
function location(point,label){
  check(coordinate(point?.x)&&coordinate(point?.z),label+' outside the 6000 m grid');
}
function spawn(point,label){
  location(point,label);
  check(Number.isFinite(point.heading)&&point.heading>=0&&point.heading<360,label+' heading must be in degrees [0,360)');
}
function metadata(pack,id){
  check(pack?.schema===1&&pack.id===id,'schema or directory id');
  check(pack.crs==='EPSG:2056'&&pack.sizeMetres===6000,'crs or sizeMetres');
  tuple(pack.origin,2,'origin');
  check(pack.heightOffset===undefined||pack.heightOffset===0||pack.heightOffset===2000,'invalid heightOffset');
  if(pack.startHour!==undefined){
    const hour=pack.startHour;
    check(Number.isFinite(hour)&&hour>=6&&hour<=18&&Number.isInteger(hour*2),'invalid start hour');
  }
  if(pack.date!==undefined){
    const date=pack.date;
    check(typeof date==='string'&&/^(19|20)\d{2}-\d{2}-\d{2}$/.test(date)&&
      Number.isFinite(Date.parse(date))&&new Date(date).toISOString().slice(0,10)===date,'invalid world date');
  }
  if(pack.country!==undefined)text(pack.country,'country');
  for(const key of ['name','source','credit','description'])text(pack[key],key);
  for(const [i,start] of list(pack.starts,'starts',1).entries()){
    spawn(start,'starts['+i+']');
    text(start.name,'start name');
  }
  check(new Set(pack.starts.map(s=>s.name)).size===pack.starts.length,'duplicate start name');
  for(const key of ['overview','compactOverview','reliefOverview'])if(pack[key]!==undefined){
    tuple(pack[key],4,key);
    const [l,t,r,b]=pack[key];
    check(pack[key].every(coordinate)&&l<r&&t<b,'invalid map extent');
  }
  if(pack.reliefOverview){
    const [l,t,r,b]=pack.reliefOverview;
    check(r-l===b-t&&r-l>=3,'3D map requires square bounds');
    check(Number.isFinite(pack.reliefBase),'missing relief base elevation');
  }
  spawn(pack.summit,'summit');
  for(const label of list(pack.labels,'labels')){
    location(label,'label');
    text(label.text,'label text');
    if(label.elevation!==undefined)check(Number.isFinite(label.elevation),'peak elevation');
    check(['peak','lake','minor'].includes(label.kind),'label kind');
  }
  check(pack.layers&&Object.keys(pack.layers).length===keys.length&&
    keys.every(k=>Object.hasOwn(pack.layers,k)),'expected all seven layers');
}
function line(points,label){
  for(const [i,p] of list(points,label,2).entries()){
    tuple(p,2,label);
    check(p.every(coordinate),label+' outside grid');
    check(!i||p[0]!==points[i-1][0]||p[1]!==points[i-1][1],label+' duplicate consecutive points');
  }
}
function buildingPoint(p){
  // Allow real overhangs near the boundary but reject absolute survey coordinates.
  check(p[0]>=-256&&p[0]<=6256&&p[1]>=-256&&p[1]<=6256&&Math.abs(p[2])<=5000,'building outside local envelope');
}
export function validateLifts(data){
  for(const lift of list(data.lifts,'lifts')){
    text(lift?.name,'lift name');
    line(lift.points,'lift points');
  }
}
function features(data){
  validateLifts(data);
  if(data.woodland50!==undefined){
    const mask=data.woodland50;
    check(typeof mask==='string'&&mask.length===60000&&!/[^A-Za-z0-9+/]/.test(mask),'woodland50 must encode 600 × 600 bits');
  }
  const buildings=list(data.buildings,'buildings'),roofs=list(data.roofs,'roofs');
  check(buildings.length===roofs.length,'roof count must match building count');
  for(const [i,b] of buildings.entries()){
    tuple(b,6,'building');
    buildingPoint([b[0],b[1],b[5]]);
    check(b[2]>0&&b[3]>0&&b[2]<=512&&b[3]<=512,'building width and depth');
    // Surveyed roofs can extend across the boundary of the pack.
    const roof=roofs[i];
    for(const ring of list(roof?.rings,'roof rings',1))
      for(const p of list(ring,'roof ring',3)){tuple(p,3,'roof ring vertex');buildingPoint(p)}
    for(const face of list(roof.faces,'roof faces',1)){
      check(Array.isArray(face)&&face.length===3,'roof triangle');
      for(const p of face){tuple(p,3,'roof triangle vertex');buildingPoint(p)}
    }
  }
}
function vectors(key,layer,bytes,starts,origin){
  const data=json(bytes,layer.path);
  check(data&&typeof data==='object'&&!Array.isArray(data),layer.path+' must contain an object');
  if(data.origin!==undefined){
    tuple(data.origin,2,key+' origin');
    check(data.origin.every((v,i)=>v===origin[i]),key+' origin differs from pack');
  }
  if(/openstreetmap|\bosm\b/i.test(layer.provider)||/openstreetmap/i.test(data.credit)||/openstreetmap\.org/i.test(data.source)){
    check(data.credit==='© OpenStreetMap contributors'&&
      data.attribution==='https://www.openstreetmap.org/copyright'&&
      data.license==='https://opendatacommons.org/licenses/odbl/1-0/',key+' OpenStreetMap notices');
  }
  if(key==='features')return features(data);
  const roads=key==='roads',field=roads?'roads':'runs';
  for(const item of list(data[field],field)){
    line(item?.points,field+' points');
    if(!roads)check(!starts.has(item.name),'piste name conflicts with start');
    for(const k of ['name','ref'])if(item[k]!==undefined&&item[k]!=='')text(item[k],field+' '+k);
    if(roads)check(['secondary','residential','unclassified','service'].includes(item.kind),'road kind');
    else check(['easy','intermediate','expert'].includes(item.grade),'piste grade');
  }
  if(key==='pistes'&&data.shoreline!==undefined)line(data.shoreline?.points,'shoreline');
}
function raster(key,layer,bytes,heightOffset=0){
  const [side,spacing,width]=rasters[key];
  check(layer.side===side&&layer.spacingMetres===spacing,key+' grid dimensions');
  const length=side*side*width;
  let raw;
  try{raw=gunzipSync(bytes,{maxOutputLength:length})}
  catch(error){throw Error('Invalid gzip or oversized raster '+layer.path,{cause:error})}
  check(raw.length===length,key+' decoded byte count');
  // DecompressionStream expects a single gzip stream, while Node can
  // concatenate multiple members. Check the final member's declared size.
  check(bytes.readUInt32LE(bytes.length-4)===length,key+' must be one gzip member');
  if(key==='water')for(const byte of raw)check(byte<=1,'water mask must be binary');
  if(key==='height'){
    // Validate before writing to the runtime's 16-bit view. Legacy grids
    // allow signed elevations. Offset grids cover 0–4800 m above sea level.
    const min=heightOffset?0:-32768,max=heightOffset?48000:32767;
    for(let row=0;row<length;row+=2*side){
      let height=heightOffset*10;
      for(let i=row;i<row+2*side;i+=2){
        height+=raw.readInt16LE(i);
        check(height>=min&&height<=max,'height delta overflow');
      }
    }
  }
}
export function readPack(id){
  check(typeof id==='string'&&/^[a-z][a-z0-9-]{0,63}$/.test(id)&&
    !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/.test(id),'unsafe mountain id');
  const root='mountains/'+id;
  check(lstatSync('mountains').isDirectory()&&lstatSync(root).isDirectory(),'expected real mountain directories');
  const file=root+'/manifest.json';
  const pack=json(regular(file,MiB),file);
  metadata(pack,id);
  for(const key of keys){
    const layer=pack.layers[key],grid=Object.hasOwn(rasters,key);
    const path=root+'/'+key+(grid?'.gz':'.json');
    check(layer?.path===path,'expected '+path);
    text(layer.provider,key+' provider');
    const bytes=regular(path,(grid?20:16)*MiB);
    check(createHash('sha256').update(bytes).digest('hex')===layer.sha256,path+' sha256 mismatch');
    if(grid)raster(key,layer,bytes,pack.heightOffset);
    else vectors(key,layer,bytes,new Set(pack.starts.map(s=>s.name)),pack.origin);
  }
  return pack;
}

export function usesOSM(pack){
  return Object.values(pack.layers).some(({provider,path})=>
    /openstreetmap|\bosm\b/i.test(provider)||
    (path.endsWith('.json')&&/openstreetmap/i.test(readFileSync(path,'utf8'))));
}
