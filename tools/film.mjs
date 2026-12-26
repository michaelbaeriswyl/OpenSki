// Re-record the four website clips with the game renderer and physics.
// Run with Chromium and ffmpeg (libx264) installed. No changes to gameplay.
import {resolve} from 'node:path';
import {build} from 'esbuild';
import {chromium} from 'playwright';
import {renameSync} from 'node:fs';
import {once} from 'node:events';
import {spawn} from 'node:child_process';

const shots = [
  ["ski",4360,3280,282,12,"Ember",1],
  ["board",4350,3300,254,16,"Alpine",1],
  ["flight",4300,3700,303,13.5,"Ember",1],
  ["speed",4240,3350,316,15.6,"Cobalt",1]
];
const {outputFiles}=await build({bundle:true,write:false,loader:{'.gz':'binary','.bin':'binary'},
  plugins:[{name:'staged-scenery',setup(b){
    b.onLoad({filter:/world\/scenery\.js$/},()=>({resolveDir:resolve('web-dist/media'),contents:
      "export {default as structures} from './structures.bin'; export {default as lighting} from './lighting.bin';"}))
  }}],stdin:{
  resolveDir:process.cwd(),contents:`
import {settings} from './src/rendering/look.js';
import {forestFill} from './src/rendering/forest-fill.js';
import {load} from './src/world/load.js';
import {view} from './src/rendering/view.js';
import {start} from './src/physics/physics.js';
import {stepRun} from './src/physics/run.js';
import {startSpeed,stepSpeed} from './src/physics/speed.js';
import {startFlight,stepFlight} from './src/physics/flight.js';
import {alpineAir} from './src/physics/air.js';
import {defaultDate} from './src/rendering/daylight.js';
function replay(land,shot){
  const [sport,x,z,heading,hour,jacket,turn]=shot;
  const speed=sport==='speed', flight=sport==='flight';
  const step=flight?stepFlight:speed?stepSpeed:stepRun;
  const s=(flight?startFlight:speed?startSpeed:start)(land,{x,z,heading:heading*Math.PI/180});
  Object.assign(s,{sport,hour,jacket,date:defaultDate});
  if(speed||flight)s.wind=alpineAir(hour,defaultDate);
  if(!flight&&!speed)s.v=16;
  return i=>{
    const steer=i<0?0:flight?.4:speed?.23:i<22?0:i<55?.67:i<94?-.59:0;
    const input={turn:turn*steer,tuck:speed&&i<30,brake:false,jump:speed&&i===-6,descend:false};
    for(let k=0;k<4;k++)step(land,[0,0,6000,6000],s,input,1/120);
    return s;
  };
}
window.prepare=async shot=>{
  let seed=713;
  Math.random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  const land=await load('force-cache',world=>forestFill(world,settings.forestFill));
  land.crownWidth=settings.crownWidth;
  const canvas=document.querySelector('canvas'),draw=view(land,canvas,false,settings,shot[4]);
  const advance=replay(land,shot);
  for(let i=shot[0]==='speed'?-108:-35;i<-15;i++)advance(i);
  window.frame=i=>{
    const s=advance(i);
    if(s.end||s.fall)throw Error('Run interrupted at '+i);
    draw(s,i===-15?0:1/30,1);
    if(i>=0)return canvas.toDataURL('image/jpeg',.98).split(',')[1];
  };
};
`}});

const browser=await chromium.launch({channel:'chromium',args:[process.platform==='darwin'?'--use-angle=metal':'--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const out='website/media/schwarzsee.mp4';
const temp='website/media/.render-'+process.pid+'.mp4';
const encoder=spawn('ffmpeg',['-loglevel','error','-y','-f','image2pipe','-framerate','30','-vcodec','mjpeg','-i','-','-an','-c:v','libx264','-vf','scale=in_range=full:out_range=tv:in_color_matrix=bt601:out_color_matrix=bt709,format=yuv420p','-color_range','tv','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-preset','slow','-crf','20','-maxrate','9500k','-bufsize','12000k','-pix_fmt','yuv420p','-movflags','+faststart','-metadata','comment=OpenSki · Terrain © swisstopo · Map © OpenStreetMap contributors (ODbL 1.0) · https://www.openstreetmap.org/copyright',temp],{stdio:['pipe','ignore','inherit']});
const done=once(encoder,'close');
try{

  for(const shot of shots){
    const page=await browser.newPage({viewport:{width:1920,height:1080},offline:true});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
    await page.setContent('<canvas></canvas>');
    await page.addScriptTag({content:outputFiles[0].text});
    await page.evaluate(shot=>window.prepare(shot),shot);
    for(let i=-15;i<120;i++){
      const frame=await page.evaluate(i=>window.frame(i),i);
      if(errors.length)throw Error(errors.join(" ").slice(0,320));
      if(frame&&!encoder.stdin.write(Buffer.from(frame,'base64')))await once(encoder.stdin,'drain');
    }
    console.log('Recorded',shot[0]);
    await page.close();
  }
}finally{
  encoder.stdin.end();
  await browser.close();
}
if((await done)[0]!==0)throw Error('Video encoder failed');
renameSync(temp,out);
