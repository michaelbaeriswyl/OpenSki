// Render the website's map, rising terrain and piste views from the bundled Schwarzsee data.
// Run from the repo root with Chromium installed. No remote tiles or player data.
import {writeFileSync} from 'node:fs';
import {build} from 'esbuild';
import {chromium} from 'playwright';

const {outputFiles}=await build({bundle:true,write:false,loader:{'.gz':'binary'},stdin:{
  resolveDir:process.cwd(),contents:`
import * as T from 'three';
import {load} from './src/world/load.js';
import {mountain,pisteLayer} from './src/world/region.js';
window.makeRelief=async()=>{
  const land=await load();
  const render=new T.WebGLRenderer({alpha:true,antialias:true});
  render.setSize(1600,1200);
  const scene=new T.Scene(), cam=new T.OrthographicCamera(-3440,3440,2580,-2580,10,25000);
  cam.position.set(-4850,7090,-9400);
  cam.lookAt(0,1410,0);
  cam.updateMatrixWorld();
  const size=4620, n=660, cx=2950, cz=3040;
  const base=800, metres=2, pixels=size/metres;
  // All the raised objects grow about the paper plane, including the edge walls.
  const relief=new T.Group();
  scene.add(relief);
  const top=(x,z)=>730+1.23*(land.height(x,z)-730);
  const grid=new T.PlaneGeometry(size,size,n,n).rotateX(-Math.PI/2);
  const pos=grid.attributes.position;
  for(let i=0;i<pos.count;i++) pos.setY(i,top(cx+pos.getX(i),cz+pos.getZ(i)));
  grid.computeVertexNormals();
  const surface=new T.MeshStandardMaterial({roughness:1});
  relief.add(new T.Mesh(grid,surface));
  // Show a section through the snow and rock along the two foreground edges.
  for(const edge of [1,n+1]){
    const vs=[];
    for(let i=0;i<n;i++){
      const a=new T.Vector3().fromBufferAttribute(pos,i*edge);
      const b=new T.Vector3().fromBufferAttribute(pos,(i+1)*edge);
      vs.push(...a.toArray(),a.x,base,a.z,...b.toArray(), ...b.toArray(),a.x,base,a.z,b.x,base,b.z);
    }
    const wall=new T.BufferGeometry();
    wall.setAttribute('position',new T.Float32BufferAttribute(vs,3));
    relief.add(new T.Mesh(wall,new T.MeshBasicMaterial({side:T.DoubleSide,color:edge===1?0x9fb5cf:0x667e9d})));
  }
  const sun=new T.DirectionalLight(0xffebd3,2.65);
  sun.position.set(-1,.86,.4);
  scene.add(sun,new T.HemisphereLight(0xbdd8ff,0x7395bb,1.30));
  const spruce=new T.Color(0x315d61);
  const trees=land.trees.filter(t=>t && Math.max(Math.abs(t.x-cx), Math.abs(t.z-cz))<size/2-8);
  const woods=new T.InstancedMesh(new T.ConeGeometry(1,1,5),new T.MeshLambertMaterial(),trees.length);
  trees.forEach(({x,z,h},i)=>{
    const high=17+h*1.7, r=high*.24;
    woods.setMatrixAt(i,new T.Matrix4().makeScale(r,high,r).setPosition(x-cx,top(x,z)+high*.39,z-cz));
    woods.setColorAt(i,spruce.clone().multiplyScalar(.7+(i%9)*.1));
  });
  relief.add(woods);
  const canvas=document.createElement('canvas');
  // Both views use one footprint, sampling grid and palette. Only the relief
  // adds directional shading and individual trees above the forest floor.
  canvas.width=canvas.height=pixels;
  const ctx=canvas.getContext('2d');
  const data=ctx.createImageData(pixels,pixels);
  const paper=document.createElement('canvas');
  paper.width=paper.height=pixels;
  const penMap=paper.getContext('2d');
  const flat=penMap.createImageData(pixels,pixels);
  const snow=[237,246,255], lake=[72,176,204], floor=[121,163,157];
  const forest=(x,z)=>land.canopy[Math.floor(z/6)*1000+Math.floor(x/6)]>=4?1:0;
  const needles=spruce.clone().convertLinearToSRGB().toArray().map(c=>c*255);
  for(let j=0;j<pixels;j++)for(let i=0;i<pixels;i++){
    const x=cx-size/2+metres*i,z=cz-size/2+metres*j;
    const k=4*(i+pixels*j);
    flat.data[k+3]=data.data[k+3]=255;
    if(land.lake(x,z)){
      data.data.set(lake,k);
      flat.data.set(lake,k);
      continue;
    }
    data.data.set(forest(x,z)?floor:snow,k);
    const cover=(forest(x,z)+forest(x+6,z)+forest(x,z+6)+forest(x+6,z+6))/4;
    const h=land.height(x,z), interval=Math.round(h/25), major=interval%4===0;
    const grade=Math.hypot(land.height(x+metres,z)-h,land.height(x,z+metres)-h);
    const distance=Math.abs(h-interval*25)/Math.max(.04,grade);
    const line=Math.max(0,1-distance/(major?4.5:2.8))*(major ? .36 : .18);
    for(let c=0;c<3;c++) flat.data[k+c]=(snow[c]*(1-cover)+needles[c]*cover)*(1-line);
  }
  penMap.putImageData(flat,0,0);
  const map=new T.CanvasTexture(canvas);
  map.colorSpace=T.SRGBColorSpace;
  const paperTexture=new T.CanvasTexture(paper);
  paperTexture.colorSpace=T.SRGBColorSpace;
  const sheet=new T.Mesh(new T.PlaneGeometry(size,size).rotateX(-Math.PI/2),
    new T.MeshStandardMaterial({map:paperTexture,roughness:1}));
  sheet.position.y=base;
  scene.add(sheet);
  const rim=new T.Mesh(new T.BoxGeometry(size,18,size),new T.MeshBasicMaterial({color:0x95abc2}));
  rim.position.y=base-9.1;
  scene.add(rim);
  const still=document.createElement('canvas');
  still.width=1600;still.height=1200;
  const pen=still.getContext('2d');
  function drawNames(){
    pen.fillStyle='#222b44'; pen.strokeStyle='#f4f9ff'; pen.lineJoin='round';
    for(const place of mountain.labels){
      if(place.kind==='minor' && place.text!=='Riggisalp')continue;
      const point=new T.Vector3(place.x-cx,base,place.z-cz).project(cam);
      const x=(point.x+1)*800, y=(1-point.y)*600;
      const lake=place.kind==='lake';
      if(!lake){
        pen.beginPath();
        if(place.kind==='peak'){
          pen.moveTo(x,y-19);pen.lineTo(x-17,y+11);pen.lineTo(x+17,y+11);pen.closePath();
        }else pen.arc(x,y,12,0,2*Math.PI);
        pen.lineWidth=9;pen.stroke();pen.fill();
      }
      pen.font=lake?'italic bold 52px Georgia':'bold 46px Arial';
      pen.textAlign=lake?'center':'left';
      pen.lineWidth=12;
      const labelX=lake?x:x+28, labelY=y+(lake?92:15);
      pen.strokeText(place.text,labelX,labelY);
      pen.fillText(place.text,labelX,labelY);
    }
  }
  const encode=(image,quality=.9)=>image.toDataURL('image/webp',quality).split(',')[1];
  function frame(amount){
    sheet.visible=amount===0;
    relief.visible=amount>0;
    relief.position.y=base*(1-amount);
    relief.scale.y=amount;
    map.needsUpdate=true;
    render.render(scene,cam);
    pen.clearRect(0,0,still.width,still.height);
    pen.drawImage(render.domElement,0,0);
    if(amount<.17){
      pen.globalAlpha=1-amount/.17;
      drawNames();
      pen.globalAlpha=1;
    }
    return still;
  }
  surface.map=map;
  const results=[encode(frame(0))];
  // Bake intermediate heights once. The homepage needs no WebGL or game download.
  const strip=document.createElement('canvas');
  strip.width=5*640;strip.height=5*480;
  const frames=strip.getContext('2d');
  for(let i=0;i<25;i++){
    const amount=(i+1)/26;
    ctx.putImageData(data,0,0);
    ctx.globalAlpha=Math.max(0,1-amount*1.5);
    ctx.drawImage(paper,0,0);
    ctx.globalAlpha=1;
    frames.drawImage(frame(amount),i%5*640,Math.floor(i/5)*480,640,480);
  }
  ctx.putImageData(data,0,0);
  results.push(encode(frame(1)));
  ctx.scale(1/metres,1/metres);ctx.translate(size/2-cx,size/2-cz);
  ctx.lineJoin=ctx.lineCap='round';
  function trace(line,colour,width){
    ctx.beginPath();
    for(const [x,z] of line.points)ctx.lineTo(x,z);
    ctx.strokeStyle=colour;ctx.lineWidth=width;ctx.stroke();
  }
  for(const run of pisteLayer.runs)trace(run,'white',42);
  for(const run of pisteLayer.runs)trace(run,({easy:'#1377e6',intermediate:'#f04726',expert:'#172238'})[run.grade],26);
  for(const lift of land.lifts){
    ctx.setLineDash([28,20]);trace(lift,'#263650',15);ctx.setLineDash([]);
    for(const [x,z] of [lift.points[0],lift.points.at(-1)]){
      ctx.beginPath();ctx.arc(x,z,26,0,2*Math.PI);ctx.fillStyle='#253044';ctx.fill();
      ctx.lineWidth=9;ctx.strokeStyle='white';ctx.stroke();
    }
  }
  results.push(encode(frame(1)),encode(strip,.78));
  // Order the reveal by distance along the mapped network from the upper station.
  // Sample in metres before projecting, so a switchback follows the piste.
  const [startX,startZ]=land.lifts.find(lift=>lift.name==='Kaiseregg').points.at(-1);
  const pending=[];
  for(const line of [...pisteLayer.runs,...land.lifts]){
    for(let i=1;i<line.points.length;i++){
      const [x,z]=line.points[i-1], [endX,endZ]=line.points[i];
      const dx=endX-x, dz=endZ-z, count=Math.ceil(Math.hypot(dx,dz)/18);
      for(let j=0;j<count;j++){
        pending.push({x:x+dx*j/count,z:z+dz*j/count,d:Infinity});
      }
    }
    const [x,z]=line.points.at(-1);
    pending.push({x,z,d:Infinity});
  }
  const points=[];
  let next={x:startX,z:startZ,d:0};
  while(next){
    const {x,z,d}=next;
    const projected=new T.Vector3(x-cx,top(x,z),z-cz).project(cam);
    points.push([Math.round((1+projected.x)*800),Math.round((1-projected.y)*600),Math.round(d)]);
    // Nearby samples connect at junctions. Penalize gaps between isolated runs
    // so the reveal follows connected trails before crossing to another branch.
    let best=-1;
    for(let i=0;i<pending.length;i++){
      const p=pending[i], gap=Math.hypot(p.x-x,p.z-z);
      p.d=Math.min(p.d,d+gap*(gap<=30?1:8));
      if(best===-1 || p.d<pending[best].d)best=i;
    }
    next=best===-1?null:pending.splice(best,1)[0];
  }
  return {results,points};
};
`}});
const browser=await chromium.launch({channel:'chromium',args:['--enable-unsafe-swiftshader']});
try {
  const page=await browser.newPage({offline:true});
  await page.addScriptTag({content:outputFiles[0].text});
  const {results:shots,points}=await page.evaluate(()=>window.makeRelief());
  writeFileSync('website/media/routes.js','// Generated by tools/website-relief.mjs. Image x, y and reveal distance.\nconst routePoints = '+JSON.stringify(points)+';\n');
  const names=['layer-1','layer-2','layer-3','rise'];
  shots.forEach((shot,i)=>writeFileSync('website/media/'+names[i]+'.webp',Buffer.from(shot,'base64')));
} finally {await browser.close()}
