import {mountain} from '../world/region.js';
import {startHeading} from '../world/start-heading.js';
import {roadsOnMap} from '../world/roads.js';
import {colors,pistes} from '../world/pistes.js';
import {sailContact} from '../physics/flight.js';
import {startSpeed} from '../physics/speed.js';
import {cableContact} from '../physics/cables.js';
import L from 'leaflet';
import * as T from 'three';
import {clamp,rad,full,inside} from '../world/terrain.js';
export const el=id=>document.getElementById(id);
const ll=([x,z])=>[-z,x];
const bounds=([l,t,r,b])=>[[-b,l],[-t,r]];
export const bearing=a=>String((Math.round(a/rad)%360+360)%360).padStart(3,'0')+'°';
export function relief({dem,canopy,water,roofs}){
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=1500;
  // Shade 100 rows at a time so the paper map needs 600 kB of scratch pixels.
  const ctx=canvas.getContext('2d'),rows=100,image=ctx.createImageData(1500,rows);
  let low=Infinity,high=-Infinity;
  for(let i=0;i<dem.length;i+=7){low=Math.min(low,dem[i]);high=Math.max(high,dem[i])}
  const range=Math.max(1,high-low);
  // Average nearby canopy samples for the paper map only. A running
  // box filter keeps the 6 m survey grid from showing up as speckles.
  const cover=new Uint8Array(1000000),row=new Uint8Array(1000000);
  for(let z=0;z<1000;z++){
    let sum=0;
    const off=z*1000;
    for(let x=-2;x<1000;x++){
      sum+=Math.min(16,canopy[off+Math.min(999,x+2)]);
      if(x<0){if(x===-2)sum*=3;continue}
      row[off+x]=sum;
      sum-=Math.min(16,canopy[off+Math.max(0,x-2)]);
    }
  }
  for(let z=0;z<1000;z++){
    const a=Math.max(0,z-2)*1000,b=Math.max(0,z-1)*1000,c=z*1000;
    const d=Math.min(999,z+1)*1000,e=Math.min(999,z+2)*1000;
    for(let x=0;x<1000;x++)cover[c+x]=(row[a+x]+row[b+x]+row[c+x]+row[d+x]+row[e+x])*.6375;
  }
  // Reuse the canopy scratch space. The two elevation encodings have
  // different minima, and contour lines repeat every 1000 decimetres.
  const levels=new Float64Array(row.buffer,0,65536),lines=new Float64Array(row.buffer,65536*8,1000);
  const min=dem instanceof Int16Array?-32768:0;
  for(let i=0;i<levels.length;i++)levels[i]=clamp((i+min-low)/range,0,1)*.83;
  for(let i=0;i<lines.length;i++)lines[i]=.055*Math.max(0,1-Math.min(i,1000-i)/25);
  for(let top=0;top<1500;top+=rows){
    for(let y=top;y<top+rows;y++)for(let x=0;x<1500;x++){
      const i=6000*y+x*2+3001,j=4*((y-top)*1500+x),a=dem[i];
      // Shade at landform scale. Keep edge samples inside the DEM.
      const sx=Math.min(48,2*x+1,2998-2*x),sz=Math.min(48,2*y+1,2998-2*y);
      const k=Math.min(sx,12),l=Math.min(sz,12)*3000,r=sz*3000;
      const dx=sx?(.32*(dem[i+k]-dem[i-k])/k+.68*(dem[i+sx]-dem[i-sx])/sx)/40:0;
      const dz=sz?(.32*(dem[i+l]-dem[i-l])/(l/3000)+.68*(dem[i+r]-dem[i-r])/sz)/40:0;
      const shade=(.60+.86*dx+.60*dz)/Math.sqrt(1+1.65*(dx*dx+dz*dz));
      const ridge=clamp((4*a-dem[i+sx]-dem[i-sx]-dem[i+r]-dem[i-r])/1100,-.6,.6);
      const woods=cover[Math.floor(y*2/3)*1000+Math.floor(x*2/3)]/255;
      const light=clamp((shade-.60)*.52+levels[a-min]+.21+ridge*.29-lines[Math.abs(a)%1000],-.35,1);
      const shore=water[i]&&(!water[i-18000]||!water[i+18000]||!water[i-6]||!water[i+6]);
      image.data[j]=water[i]?(shore?198:55):120+139*light-woods*48;
      image.data[j+1]=water[i]?(shore?242:158):169+88*light-woods*36;
      image.data[j+2]=water[i]?(shore?255:200):210+45*light-woods*44;
      image.data[j+3]=255;
    }
    ctx.putImageData(image,0,top);
  }
  ctx.fillStyle='#667c91';
  ctx.setTransform(.25,0,0,.25,0,0);
  roadsOnMap(ctx);
  for(const {rings} of roofs)for(const ring of rings){
    ctx.beginPath();for(const [x,z] of ring)ctx.lineTo(x,z);ctx.closePath();ctx.fill();
  }
  return canvas;
}
// The planner has already captured the light relief image. Tint its
// remaining canvas once for the HUD and keep the map aligned to grid north.
export function miniPistes(canvas,{lifts,water}){
  const ctx=canvas.getContext('2d');
  const image=ctx.getImageData(0,0,canvas.width,canvas.height),pixels=image.data;
  // Tint by green channel. Precompute the same clamped bytes once per shade.
  const tint=new Uint8ClampedArray(257*3);
  for(let g=0;g<256;g++){
    const level=clamp((g-80)/175,0,1);
    tint[g*3]=14+60*level;
    tint[g*3+1]=25+72*level;
    tint[g*3+2]=45+85*level;
  }
  tint.set([40,128,164],768);
  for(let y=0,i=0;y<1500;y++){
    for(let w=y*6000+3001,end=w+3000;w<end;w+=2,i+=4){
      const offset=water[w]?768:pixels[i+1]*3;
      pixels[i]=tint[offset];
      pixels[i+1]=tint[offset+1];
      pixels[i+2]=tint[offset+2];
    }
  }
  ctx.putImageData(image,0,0);
  ctx.setTransform(.25,0,0,.25,0,0);
  ctx.lineJoin='round';ctx.lineCap='round';
  const path=points=>{
    ctx.beginPath();
    for(const [x,z] of points)ctx.lineTo(x,z);
  };
  ctx.setLineDash([18,20]);ctx.lineWidth=6;ctx.strokeStyle='#ffffffad';
  for(const lift of lifts){path(lift.points);ctx.stroke()}
  ctx.setLineDash([]);
  const palette={easy:'#76b6ff',intermediate:'#ff8070',expert:'#10131c'};
  for(const r of pistes){
    path(r.points);
    ctx.strokeStyle=r.grade==='expert'?'#ffffffca':'#0d182f90';ctx.lineWidth=20;ctx.stroke();
    ctx.strokeStyle=palette[r.grade];ctx.lineWidth=12;ctx.stroke();
  }
}

const pointsOfCompass=['N','NE','E','SE','S','SW','W','NW'];
export function compass(angle){
  const sector=Math.round(angle/(Math.PI/4));
  return pointsOfCompass[(sector%8+8)%8]+' '+bearing(angle);
}

export function selectSport(onChange){
  const sports=document.querySelectorAll('#sports button');
  for(const button of sports)button.onclick=()=>{
    for(const b of sports)b.setAttribute('aria-pressed',String(b===button));
    onChange?.(button.dataset.sport);
  };
}

export function planner(land,canvas,launch){
  let sport=document.querySelector('#sports [aria-pressed=true]').dataset.sport;
  const hint=()=>sport==='flight'?'Tap the map to launch in the air.':
    sport==='speed'?'Pick a slope with room behind you for the wing.':'Tap the map to pick another spot.';
  let drop,track;
  const map=L.map('map',{crs:L.CRS.Simple,zoomSnap:0,zoomDelta:.5,minZoom:-5,maxZoom:1,
    trackResize:false,maxBoundsViscosity:1,bounceAtZoomLimits:false,zoomAnimation:false,
    zoomControl:false,attributionControl:false,doubleClickZoom:false});
  L.control.zoom({position:'topright'}).addTo(map);
  L.control.scale({imperial:false}).addTo(map);
  const reliefOverlay=L.imageOverlay(canvas.toDataURL('image/jpeg',.94),bounds(full)).addTo(map);
  let extent,position,run=[];
  function fit(box){
    extent=box;
    if(!el('map').clientWidth)return;
    map.setMaxBounds([]);
    map.stop();
    map.invalidateSize({pan:false});
    // Simple CRS uses 2^zoom pixels per metre. Fill both dimensions
    // with the surveyed square, allowing for fractional panel sizes and Leaflet rounding.
    const {x:w,y:h}=map.getSize();
    const minZoom=Math.log2(Math.max((w+6)/(full[2]-full[0]),(h+6)/(full[3]-full[1])));
    const target=bounds(box??overview(run));
    map.setMinZoom(minZoom);
    map.fitBounds(target,{padding:h<260?[20,14]:[24,22],animate:false});
    map.panInside(ll(position??[drop.x,drop.z]),{padding:[22,22],animate:false});
    const pad=2/map.getZoomScale(map.getZoom(),0);
    const [l,t,r,b]=full;
    map.panInsideBounds(bounds([l+pad,t+pad,r-pad,b-pad]),{animate:false});
    map.setMaxBounds(bounds(full));
  }
  map.setView(ll([3000,3000]),-4);
  for(const r of pistes){
    const path=r.points.map(ll);
    L.polyline(path,{color:'white',weight:5,opacity:.88,interactive:false}).addTo(map);
    L.polyline(path,{color:colors[r.grade],weight:3,interactive:false}).addTo(map);
  }
  for(const lift of land.lifts){
    L.polyline(lift.points.map(ll),{color:'#fff',weight:4,opacity:.9,interactive:false}).addTo(map);
    L.polyline(lift.points.map(ll),{color:'#182640',weight:2,dashArray:'6 4',interactive:false}).addTo(map);
    for(const p of [lift.points[0],lift.points.at(-1)])L.circleMarker(ll(p),{radius:4,weight:2,color:'white',fillColor:'#163445',fillOpacity:1,interactive:false}).addTo(map);
  }
  const labels=[];
  const stations=land.lifts.flatMap(l=>[l.points[0],l.points.at(-1)]);
  for(const {x,z,text,kind,elevation} of mountain.labels){
    const point=kind==='minor'?stations.find(([u,v])=>Math.hypot(x-u,z-v)<200):null;
    const anchor=point??[x,z];
    const html=document.createElement('div');
    html.textContent=kind==='peak'?'▲ '+text:text;
    if(kind!=='lake'){
      const small=document.createElement('small');
      small.textContent=Math.round(elevation??land.height(...anchor)).toLocaleString('en-US')+' m';
      html.append(document.createElement('br'),small);
    }
    const side=kind==='minor'?(x>4000?'above':z<2500?'above':'west'):kind;
    const icon=L.divIcon({className:'label '+kind+' '+side,iconSize:[0,0],html});
    const marker=L.marker(ll(anchor),{interactive:false,keyboard:false,icon}).addTo(map);
    labels.push({marker,anchor,kind});
  }
  function placeLabels(){
    if(!drop)return;
    const p=map.latLngToContainerPoint(ll(position??[drop.x,drop.z]));
    const size=map.getSize();
    el('pinName').style.marginLeft=clamp(p.x,40,size.x-40)-p.x+'px';
    for(const {marker,anchor,kind} of labels){
      const a=map.latLngToContainerPoint(ll(anchor));
      const hide=kind==='minor'&&a.distanceTo(p)<65;
      marker.getElement().style.visibility=hide?'hidden':'visible';
    }
  }
  map.on('moveend zoomend',placeLabels);
  const pin=L.marker([0,0],{interactive:false,keyboard:false,icon:L.divIcon({className:'pin',iconSize:[36,36],
    html:'<svg viewBox="0 0 24 24"><path fill="white" d="M12 1L21 21L12 17L3 21Z"/></svg><span id="pinName"></span>'}),zIndexOffset:1000}).addTo(map);
  function info(){
    const title=el('hint');
    el('runLabel').textContent=sport==='flight'?'Choose your launch':'Choose your start';
    if(orbit){
      title.textContent=!inRelief(drop)?'Your start is outside this view. Tap to move it.':'Drag to turn or tilt. Tap to pick a start.'
      return
    }
    title.textContent=hint();
    if(run.length>1){
      const note=document.createElement('small');
      note.textContent='The dashed orange line shows your last ride.';
      title.append(note);
    }
  }
  function update(){
    const {x,z,heading,name}=drop;
    const {degrees}=land.slope(x,z);
    const elevation=Math.round(land.height(x,z)).toLocaleString('en-US')+' m';
    el('elev').textContent=elevation;
    el('grade').textContent=Math.round(degrees)+'°';
    el('compass').textContent=bearing(heading);
    el('degree').value=parseInt(bearing(heading));
    el('degree').setAttribute('aria-valuetext',bearing(heading));
    pin.setLatLng(ll([x,z])).getElement().firstChild.style.transform='rotate('+heading+'rad)';
    let problem=sport!=='flight'&&land.obstacle(x,z);
    if(!problem&&sport==='speed'){
      const rider=startSpeed(land,drop);
      // Leave room behind the skis and above the pilot.
      const blocked=s=>sailContact(land,s)||cableContact(land,s);
      if(blocked(rider)||blocked({...rider,inflation:1,launched:true}))problem='No room for the wing';
    }
    el('warning').textContent=problem?problem+' · Choose a different point.':sport==='flight'?'':degrees>42?'Very steep terrain':degrees<4?'Flat terrain · Push off to get moving.':'';
    el('start').disabled=!!problem;
    el('pinName').textContent=(name||'Your start')+'\n'+elevation;placeLabels();
    const place=name==='Top lift'?'the top lift':name||elevation;
    el('start').textContent=(sport==='flight'?'Launch from ':'Ride from ')+place;
  }
  function choose(x,z,preset){
    const suggested=preset?preset.heading*rad:startHeading(land,x,z);
    drop={x,z,heading:suggested,suggested,name:preset?.name};
    update();
    info();
  }
  selectSport(activity=>{
    sport=activity;
    update();
    info();
  });
  el('degree').oninput=e=>{drop.heading=e.target.value*rad;update()};
  el('auto').onclick=()=>{drop.heading=drop.suggested;update()};
  function adjust(open){
    el('direction').hidden=!open;
    el('bearing').setAttribute('aria-expanded',String(open));
  }
  el('bearing').onclick=()=>adjust(el('direction').hidden);
  el('start').onclick=()=>{
    showMap(false);
    launch(drop,full,sport);
  };
  const node=el('map');
  function pick(point){
    if(position||!inside(full,point.lng,-point.lat))return;
    extent=undefined;
    // For clicks within 1.5 pixels of a pack start, use its exact
    // position and bearing. Other clicks keep the chosen coordinates.
    const cursor=map.latLngToLayerPoint(point);
    const match=mountain.starts.find(d=>cursor.distanceTo(map.latLngToLayerPoint(ll([d.x,d.z])))<=1.5);
    if(match){
      choose(match.x,match.z,match);
      map.panInside(ll([match.x,match.z]),{padding:[22,22],animate:false});
    }else choose(point.lng,-point.lat);
  }
  map.on('click',e=>pick(e.latlng));
  node.addEventListener('keydown',e=>{
    if(e.target===node&&e.key==='Enter'&&!position){
      e.preventDefault();
      pick(map.getCenter());
    }
  });
  const views=document.createElement('div')
  views.id='views'
  views.setAttribute('role','group')
  views.setAttribute('aria-label','Map view')
  views.innerHTML='<button id="show2d" aria-pressed="true">2D</button><button id="show3d" aria-pressed="false">3D</button>'
  el('runLabel').after(views)
  views.hidden=!mountain.reliefOverview
  let orbit=null
  function changeView(enabled,closing=false){
    if(enabled===!!orbit)return
    if(enabled){
      try{
        orbit=mountainView(land,drop,p=>{
          if(drop.x===p.x&&drop.z===p.z)return
          extent=undefined
          choose(p.x,p.z,mountain.starts.find(t=>t.x===p.x&&t.z===p.z))
        })
      }catch(error){
        // A second graphics context can be unavailable on mobile.
        console.warn('3D map unavailable',error)
        el('mountainMap')?.remove()
        releaseMountain()
        fit()
        el('hint').textContent='3D unavailable. Tap the 2D map to pick a start.'
        return
      }
    }else{
      orbit.close()
      orbit=null
    }
    node.classList.toggle('inactive',enabled)
    el('show3d').setAttribute('aria-pressed',String(enabled))
    el('show2d').setAttribute('aria-pressed',String(!enabled))
    info()
    if(!enabled&&!closing)fit()
  }
  el('show3d').onclick=()=>changeView(true)
  el('show2d').onclick=()=>changeView(false)
  const first=mountain.starts[0];
  choose(first.x,first.z,first);
  function overview(points){
    const compact=el('map').clientHeight<260?mountain.compactOverview:null;
    const box=[...(compact??mountain.overview??full)];
    for(const [x,z] of [...points,[drop.x,drop.z]]){
      box[0]=Math.min(box[0],x-160);box[1]=Math.min(box[1],z-160);
      box[2]=Math.max(box[2],x+160);box[3]=Math.max(box[3],z+160);
    }
    return box;
  }
  new ResizeObserver(()=>fit(extent)).observe(node);
  function showMap(open){
    if(!open){changeView(false,true);releaseMountain()}
    document.body.classList.toggle('mapping',open);
    el('mapToggle').setAttribute('aria-expanded',String(open));
    adjust(false);
    el('details').hidden=!open;
    el('map').inert=!open;
    el('details').scrollTop=0;
    if(open&&!views.hidden)changeView(true);
  }
  showMap(false);
  el('mapToggle').onclick=()=>{
    showMap(true);
    (el('start').disabled?(orbit?el('show3d'):node):el('start')).focus({preventScroll:true});
  };
  el('mapBack').onclick=()=>{
    showMap(false);
    el('mapToggle').focus({preventScroll:true});
  };
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&document.body.classList.contains('mapping')){
      e.preventDefault();
      el('mapBack').click();
    }
  });
  function home(points){
    run=points;
    showMap(false);
    if(track)track.remove();
    track=L.polyline(points.map(ll),{
      className:'lastRide',color:'#ed8100',weight:3,dashArray:'6 7',interactive:false
    }).addTo(map);
    info();
  }
  function openRoute(s,points){
    position=[s.x,s.z];
    if(track)track.remove();
    track=L.polyline([...points,position].map(ll),{color:'#db381b',weight:4,interactive:false}).addTo(map);
    pin.setLatLng(ll(position)).getElement().firstChild.style.transform='rotate('+s.heading+'rad)';
    el('position').textContent=mountain.name+' · '+Math.round(s.y+s.air).toLocaleString('en-US')+' m';
    el('details').hidden=false;
    node.inert=false;
    el('details').scrollTop=0;
    fit([s.x-850,s.z-850,s.x+850,s.z+850]);
    el('continueRun').focus({preventScroll:true});
  }
  function closeRoute(){
    position=null;
    track.remove();track=null;
    update();
    showMap(false);
  }
  function pan(dx,dy,zoom){if(orbit)return orbit.pan(dx,dy,zoom);
    if(zoom)map.setZoom(map.getZoom()+zoom*.5);
    if(dx||dy)map.panBy([dx*36,dy*36],{animate:false});
  }
  return {home,openRoute,closeRoute,pan,relief:reliefOverlay.getElement(),pickCenter:()=>orbit?orbit.pickCenter():pick(map.getCenter())};
}

const [west,north,east,south]=mountain.reliefOverview??full
const side=east-west,half=side/2,centerX=west+half,centerZ=north+half
const base=mountain.reliefBase,slab=base+70
const inRelief=({x,z})=>x>=west&&x<=east&&z>=north&&z<=south
function makeMountain(world){
 const render=new T.WebGLRenderer({alpha:true,antialias:true})
 render.setPixelRatio(Math.min(devicePixelRatio,2))
 const scene=new T.Scene()
 const height=(x,z)=>base+1.23*(world.height(x,z)-base)
 // Build the same 330-square plane directly in its final buffers. Avoid
 // temporary growable arrays for 109,561 vertices and 653,400 indices.
 const n=330,row=n+1,step=side/n,grid=new T.BufferGeometry()
 const pos=new T.BufferAttribute(new Float32Array(row*row*3),3)
 const uv=new T.BufferAttribute(new Float32Array(row*row*2),2)
 const index=new Uint32Array(n*n*6)
 for(let j=0,k=0;j<=n;j++)for(let i=0;i<=n;i++){
   const a=i+j*row,b=a+row
   const x=Math.fround(i*step-half),z=Math.fround(j*step-half)
   pos.setXYZ(a,x,height(centerX+x,centerZ+z),z)
   if(i<n&&j<n){
     index[k++]=a;index[k++]=b;index[k++]=a+1
     index[k++]=b;index[k++]=b+1;index[k++]=a+1
   }
 }
 grid.setIndex(new T.BufferAttribute(index,1))
 grid.setAttribute('position',pos)
 grid.setAttribute('uv',uv)
 const canvas=document.createElement('canvas')
 function paint(){
  canvas.width=canvas.height=1540
  // Reuse one strip of pixels while painting the full resolution map.
  const rows=110,pen=canvas.getContext('2d'),image=pen.createImageData(canvas.width,rows)
  // Pack the palette with the same byte order and rounding as the canvas.
  const palette=new Uint32Array(257),rgba=new Uint8ClampedArray(palette.buffer)
  for(let i=0;i<256;i++){
    const d=Math.min(1,i/12)
    rgba.set([237-d*120,246-d*86,255-d*83,255],4*i)
  }
  rgba.set([66,170,207,255],1024)
  const pixels=new Uint32Array(image.data.buffer),step=side/canvas.width
  const ci=new Uint16Array(canvas.width),wi=new Uint16Array(canvas.width)
  for(let i=0;i<canvas.width;i++){
    const x=west+step*i
    ci[i]=Math.floor(x/6)
    wi[i]=x>>1
  }
  for(let top=0;top<canvas.height;top+=rows){
    const end=Math.min(top+rows,canvas.height)
    for(let j=top,k=0;j<end;j++){
      const z=north+step*j,canopyRow=Math.floor(z/6)*1000,waterRow=(z>>1)*3000
      for(let i=0;i<ci.length;i++){
        pixels[k++]=palette[world.water[waterRow+wi[i]]?256:world.canopy[canopyRow+ci[i]]]
      }
    }
    pen.putImageData(image,0,top)
  }
  pen.setTransform(1/step,0,0,1/step,-west/step,-north/step)
  pen.lineCap=pen.lineJoin='round'
  function stroke(points,color,width){
    pen.strokeStyle=color;pen.lineWidth=width;pen.beginPath()
    for(const [x,z] of points)pen.lineTo(x,z)
    pen.stroke()
  }
  for(const p of pistes)stroke(p.points,'#fff',52)
  for(const p of pistes)stroke(p.points,colors[p.grade],31)
  for(const l of world.lifts){
    pen.setLineDash([32,23]);stroke(l.points,'#192e4a',16);pen.setLineDash([])
    for(const [x,z] of [l.points[0],l.points.at(-1)]){
     pen.beginPath();pen.arc(x,z,24,0,Math.PI*2);pen.fillStyle='#192e4a';pen.fill()
     pen.lineWidth=9;pen.strokeStyle='#fff';pen.stroke()
    }
  }
 }
 paint()
 const texture=new T.CanvasTexture(canvas)
 // The map is static. Release the 1540-square backing store after
 // upload and repaint from the survey if WebGL restores this context.
 texture.onUpdate=()=>{canvas.width=0}
 // While 2D is selected the renderer is detached. Wait until its
 // next draw before allocating the replacement canvas.
 let restored=false
 render.domElement.addEventListener('webglcontextrestored',()=>{restored=true})
 texture.colorSpace=T.SRGBColorSpace
 texture.anisotropy=Math.min(4,render.capabilities.getMaxAnisotropy())
 const terrain=new T.Mesh(grid,new T.MeshLambertMaterial({map:texture}))
 terrain.onBeforeRender=()=>{
   if(!restored)return
   paint()
   texture.needsUpdate=true
   restored=false
 }
 scene.add(terrain)
 const sun=new T.DirectionalLight(0xffefdc,2.55)
 sun.position.set(-1,.86,.4)
 scene.add(sun,new T.HemisphereLight(0xc5ddff,0x7796b4,1.37))
 // All four exposed edges must meet the same terrain vertices when turning.
 for(const [start,stride] of [[0,1],[n*(n+1),1],[0,n+1],[n,n+1]]){
   const vs=[]
   for(let j=0;j<n;j++){
     const a=start+j*stride,b=a+stride
     const x=pos.getX(a),z=pos.getZ(a),u=pos.getX(b),v=pos.getZ(b)
     vs.push(x,pos.getY(a),z,x,slab,z,u,pos.getY(b),v,u,pos.getY(b),v,x,slab,z,u,slab,v)
   }
   const wall=new T.BufferGeometry()
   wall.setAttribute('position',new T.Float32BufferAttribute(vs,3))
   scene.add(new T.Mesh(wall,new T.MeshBasicMaterial({side:T.DoubleSide,color:stride===1?0x9fb5cf:0x667e9d})))
 }
 const inView=t=>t&&Math.max(Math.abs(t.x-centerX),Math.abs(t.z-centerZ))<half-10
 let count=0
 for(const t of world.trees)if(inView(t))count++
 const woods=new T.InstancedMesh(new T.ConeGeometry(1,1,4),new T.MeshLambertMaterial(),count)
 // Retain only positions and indices for camera framing and point picking.
 // The raycaster otherwise also reads the discarded normals and UVs.
 const hitGrid=new T.BufferGeometry()
 hitGrid.setAttribute('position',pos)
 hitGrid.setIndex(grid.index)
 const pickSurface=new T.Mesh(hitGrid,terrain.material)
 function release(){this.array=null}
 function rebuild(){
   uv.array??=new Float32Array(uv.count*2)
   if(grid.attributes.normal)grid.attributes.normal.array??=new Float32Array(pos.count*3)
   for(let j=0;j<=n;j++)for(let i=0;i<=n;i++)uv.setXY(i+j*row,i/n,1-j/n)
   grid.computeVertexNormals()
   uv.onUpload(release)
   grid.attributes.normal.onUpload(release)
   woods.instanceMatrix.array??=new Float32Array(count*16)
   if(woods.instanceColor)woods.instanceColor.array??=new Float32Array(count*3)
   const matrix=new T.Matrix4(),color=new T.Color()
   let i=0
   for(const tree of world.trees)if(inView(tree)){
     const {x,z,h}=tree,high=16+h*1.6,r=.24*high
     woods.setMatrixAt(i,matrix.makeScale(r,high,r).setPosition(x-centerX,height(x,z)+high*.39,z-centerZ))
     woods.setColorAt(i,color.setHex(0x416773).multiplyScalar(.8+(i%9)*.065))
     i++
   }
   woods.instanceMatrix.onUpload(release)
   woods.instanceColor?.onUpload(release)
 }
 rebuild()
 render.domElement.addEventListener('webglcontextrestored',rebuild)
 scene.add(woods)
 return {scene,render,terrain:pickSurface,pos,height}
}
let reliefView
// Reuse during 2D/3D comparisons, free the second WebGL context for riding.
function releaseMountain(){
 if(!reliefView)return
 const {scene,render}=reliefView
 reliefView=null
 scene.traverse(o=>{
   o.geometry?.dispose()
   o.material?.map?.dispose()
   o.material?.dispose()
   if(o.isInstancedMesh)o.dispose()
 })
 render.dispose()
 render.forceContextLoss()
}
function mountainView(world,drop,done){
 const root=document.createElement('div')
 root.id='mountainMap'
 const dom=root.attachShadow({mode:'open'})
 dom.innerHTML=`<style>*{box-sizing:border-box}
#stage,#land,canvas{position:absolute;inset:0;user-select:none;-webkit-user-select:none}
#stage{overflow:hidden;touch-action:none;cursor:grab;background:linear-gradient(#c1d9ef,#ebf5fe 70%,#dceaf5);color:#222b44}
#stage.dragging{cursor:grabbing}
#land{pointer-events:none}
button{appearance:none;-webkit-appearance:none;cursor:pointer;border:none;color:inherit;background:white;padding:0;font:inherit}
.pin{pointer-events:auto;position:absolute;border-radius:50%;width:14px;height:14px;border:2px solid white;background:#222b44;box-shadow:0 1px 6px #1b3e5a66;transform:translate(-50%,-50%);overflow:visible}
.pin span{position:absolute;display:grid;text-align:center;gap:1px;white-space:nowrap;background:white;box-shadow:0 2px 7px #14334a29;border-radius:8px;padding:5px 8px;font-size:12px;font-weight:750;line-height:1.15}
.pin em{font-style:normal;font-weight:550;font-size:11px}
.pin i{position:absolute;background:white;box-shadow:0 0 2px #16365060;left:50%;top:50%;height:2px;transform-origin:0 0;pointer-events:none}
.pin[aria-pressed=true]{outline:5px solid #cc442333;z-index:3;background:#cc4423}
.pin[aria-pressed=true] span,.pin[aria-pressed=true] i{background:#222b44;color:white}
.pin:hover span,.pin:focus-visible span{box-shadow:0 0 0 2px #cc4423}
nav{position:absolute;bottom:12px;left:50%;transform:translateX(-50%);display:flex;align-items:center;background:white;border-radius:11px;overflow:hidden;box-shadow:0 2px 9px #24335329;cursor:default}
nav button{width:42px;height:38px;font-size:22px;font-weight:600}
nav svg{display:block;width:18px;height:18px;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;fill:none;margin:auto}
nav button:nth-child(3),nav button:last-child{border-left:1px solid #d8e1ec}
nav button:last-child{font-size:13px;font-weight:700;width:48px}
nav button:hover,nav button:focus-visible{background:#edf3fa}
#stage.compact .pin span{padding:4px 6px;font-size:11px}
#stage.compact .pin em{font-size:10px}
#stage.short nav{bottom:5px}
#stage.short nav button{height:32px;width:37px}
#stage.short .pin span{font-size:10px;padding:3px 5px}
#stage.short .pin em{display:none}
</style>
<div id="stage" aria-label="3D terrain and pistes">
  <div id="land">
</div>
  <nav aria-label="Mountain controls">
    <button id="left" aria-label="Turn left">
<svg viewBox="0 0 24 24">
<path d="M4 4v6h6M4.4 10a8 8 0 1 1 2 7.6"/>
</svg>
</button>
    <button id="right" aria-label="Turn right">
<svg viewBox="0 0 24 24">
<path d="M20 4v6h-6m5.6 0a8 8 0 1 0-2 7.6"/>
</svg>
</button>
    <button id="minus" aria-label="Zoom out">−</button>
    <button id="plus" aria-label="Zoom in">+</button>
    <button id="reset">Fit</button>
  </nav>
</div>
`
 const [land,stage,plus,minus,reset,left,right]=['land','stage','plus','minus','reset','left','right'].map(k=>dom.getElementById(k))
 const {render,scene,terrain,pos,height}=reliefView??=makeMountain(world)
 stage.prepend(render.domElement)
 const cam=new T.OrthographicCamera(-1,1,1,-1,10,25000)
 let current,custom,zoom=1,dx=0,dy=0,frame=0,yaw,tilt
 function select(pin){
   current?.setAttribute('aria-pressed','false')
   if(custom&&custom!==pin){custom.remove();custom=null}
   current=pin;pin.setAttribute('aria-pressed','true')
   done(pin.loc)
 }
 function place(p,label){
   const pin=document.createElement('button')
   pin.loc=p;pin.className='pin'
   pin.point=new T.Vector3(p.x-centerX,height(p.x,p.z),p.z-centerZ)
   const name=p.name||'Your start',h=Math.round(world.height(p.x,p.z)).toLocaleString('en-US')+' m'
   pin.title=name+' · '+h
   pin.setAttribute('aria-label',pin.title)
   pin.setAttribute('aria-pressed','false')
   if(label){
     const tag=document.createElement('span'),e=document.createElement('em')
     tag.textContent=name;e.textContent=h;tag.append(e)
     pin.append(document.createElement('i'),tag)
   }
   pin.onclick=()=>select(pin)
   land.appendChild(pin)
   return pin
 }
 for(const p of mountain.starts){
   const pin=place(p,true)
   if(p.x===drop.x&&p.z===drop.z)select(pin)
 }
 if(!current){
   if(inRelief(drop)){
     custom=place(drop,false);select(custom)
   }
 }
 el('map').after(root)
 let w,h,ceiling,floor,blocked,compact,lastYaw,lastTilt,top
 function resize(){
   cancelAnimationFrame(frame)
   w=stage.clientWidth;h=stage.clientHeight
   if(!w||!h)return
   render.setSize(w,h)
   compact=w<410||h<320
   stage.classList.toggle('short',h<275)
   stage.classList.toggle('compact',compact)
   ceiling=10
   floor=dom.querySelector('nav').offsetTop-6
   blocked=[{left:0,right:w,top:floor,bottom:h}]
   for(const pin of land.children){
     const tag=pin.querySelector('span')
     if(tag){pin.hidden=false;pin.radius=pin.clientWidth/2;pin.tw=tag.offsetWidth;pin.th=tag.offsetHeight}
   }
   draw()
 }
 function draw(){
   frame=0
   cam.position.set(Math.sin(yaw)*Math.cos(tilt)*11000,base+680+Math.sin(tilt)*11000,Math.cos(yaw)*Math.cos(tilt)*11000)
   cam.lookAt(0,base+680,0);cam.updateMatrixWorld()
   const a=cam.matrixWorldInverse.elements
   const rx=half*(Math.abs(a[0])+Math.abs(a[8]))
   const bottom=slab*a[5]+a[13]-half*(Math.abs(a[1])+Math.abs(a[9]))
   // Pan, zoom and resize leave the projected terrain height unchanged.
   if(lastYaw!==yaw||lastTilt!==tilt){
     lastYaw=yaw;lastTilt=tilt
     top=-Infinity
     for(let i=0;i<pos.count;i++){
       const y=a[1]*pos.getX(i)+a[5]*pos.getY(i)+a[9]*pos.getZ(i)+a[13]
       if(y>top)top=y
     }
     top+=58
   }
   const available=Math.max(72,floor-ceiling),pad=Math.min(32,w*.035)
   const scale=Math.min((w-2*pad)/(2*rx),available/(top-bottom))*zoom
   const mx=Math.max(0,rx*scale-w/2+pad),my=Math.max(0,((top-bottom)*scale-available)/2)
   dx=clamp(dx,-mx,mx);dy=clamp(dy,-my,my)
   cam.left=(-w/2-dx)/scale;cam.right=(w/2-dx)/scale
   cam.top=(top+bottom)/2+((floor+ceiling)/2+dy)/scale;cam.bottom=cam.top-h/scale
   cam.updateProjectionMatrix()
   render.render(scene,cam)
   labels()
 }
 function labels(){
   const taken=blocked.slice()
   for(const pin of land.children){
     const v=pin.point.clone().project(cam),x=(1+v.x)*w/2,y=(1-v.y)*h/2
     pin.style.left=x+'px';pin.style.top=y+'px';pin.x=x;pin.y=y
     taken.push({left:x-9,right:x+9,top:y-9,bottom:y+9})
   }
   for(const pin of land.children){
     const tag=pin.querySelector('span')
     if(!tag)continue
     const {x,y,tw,th}=pin
     pin.hidden=x<0||x>w||y<0||y>h
     if(pin.hidden)continue
     const dir=x<w/2?-1:1,sign=y<(floor+ceiling)/2?-1:1
     const choices=[[0,sign],[dir,0],[dir,sign],[-dir,0],[0,-sign],[dir,-sign],[-dir,sign],[-dir,-sign]]
     if(pin.loc.name==='Top lift'||pin.loc.name==='Lake view')choices.unshift([dir,0])
     let best,score=Infinity
     for(const gap of [compact?19:26,46,72,98])for(const [i,j] of choices){
       const l=clamp(x+i*(tw/2+gap)-tw/2,8,w-tw-8),t=clamp(y+j*(th/2+gap)-th/2,5,h-th-5)
       const r=l+tw,b=t+th
       const cost=taken.reduce((sum,o)=>sum+Math.max(0,Math.min(r,o.right+5)-Math.max(l,o.left-5))*Math.max(0,Math.min(b,o.bottom+5)-Math.max(t,o.top-5)),0)
       if(cost<score){best={left:l,right:r,top:t,bottom:b};score=cost}
     }
     taken.push(best)
     tag.style.left=best.left-x+pin.radius+'px'
     tag.style.top=best.top-y+pin.radius+'px'
     const u=clamp(x,best.left+7,best.right-7)-x,v=clamp(y,best.top+7,best.bottom-7)-y
     const line=pin.firstChild
     line.style.width=Math.hypot(u,v)+'px'
     line.style.transform='rotate('+Math.atan2(v,u)+'rad)'
   }
 }
 function redraw(){if(!frame)frame=requestAnimationFrame(draw)}
 function fit(){
   yaw=Math.atan2(-4850,-9400);tilt=Math.atan2(5680,Math.hypot(4850,9400))
   zoom=1;dx=dy=0
 }
 function magnify(f){
   const next=clamp(zoom*f,1,4)
   dx*=next/zoom;dy*=next/zoom;zoom=next;redraw()
 }
 plus.onclick=()=>magnify(1.32)
 minus.onclick=()=>magnify(1/1.32)
 reset.onclick=()=>{fit();redraw()}
 left.onclick=()=>{yaw+=Math.PI/8;redraw()}
 right.onclick=()=>{yaw-=Math.PI/8;redraw()}
 stage.onwheel=e=>{e.preventDefault();magnify(Math.exp(-.002*e.deltaY))}
 const pointers=new Map()
 let gesture
 function sample(){
   const [a,b]=pointers.values()
   if(!b)return {x:a.clientX,y:a.clientY,dist:0}
   return {x:(a.clientX+b.clientX)/2,y:(a.clientY+b.clientY)/2,dist:Math.max(1,Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY))}
 }
 stage.onpointerdown=e=>{
   if(e.target.closest('nav,button')||e.button!==0||pointers.size>=2)return
   pointers.set(e.pointerId,e)
   stage.setPointerCapture(e.pointerId)
   gesture={...sample(),moved:pointers.size>1,pan:e.shiftKey}
 }
 stage.onpointermove=e=>{
   if(!pointers.has(e.pointerId))return
   pointers.set(e.pointerId,e)
   const pt=sample(),x=pt.x-gesture.x,y=pt.y-gesture.y
   if(!gesture.moved&&Math.hypot(x,y)<5)return
   gesture.moved=true;stage.classList.add('dragging')
   if(gesture.pan||pt.dist){
     if(pt.dist)magnify(pt.dist/gesture.dist)
     dx+=x;dy+=y
   }else{
     yaw-=x*Math.PI*1.5/w;tilt=clamp(tilt+y*2/h,.34,1.42)
   }
   Object.assign(gesture,pt);redraw()
 }
 stage.onpointercancel=stage.onpointerup=e=>{
   if(!pointers.delete(e.pointerId))return
   if(pointers.size){gesture={...sample(),moved:true};return}
   stage.classList.remove('dragging')
   if(gesture.moved||e.type==='pointercancel')return
   const rect=stage.getBoundingClientRect()
   pickAt(e.clientX-rect.left,e.clientY-rect.top)
 }
 function pickAt(x,y){
   const ray=new T.Raycaster()
   ray.setFromCamera({x:x/w*2-1,y:1-y/h*2},cam)
   const hit=ray.intersectObject(terrain,false)[0]
   if(hit){
     custom?.remove()
     custom=place({x:hit.point.x+centerX,z:hit.point.z+centerZ},false)
     select(custom);labels()
   }
 }
 fit()
 const observer=new ResizeObserver(resize)
 observer.observe(stage)
 render.domElement.addEventListener('webglcontextrestored',redraw)
 return {
   pan(x,y,zoom){
     yaw-=x*.15;tilt=clamp(tilt+y*.1,.34,1.42)
     magnify(1.32**zoom)
   },
   pickCenter:()=>pickAt(w/2,(ceiling+floor)/2),
   close(){
     observer.disconnect()
     render.domElement.removeEventListener('webglcontextrestored',redraw)
     cancelAnimationFrame(frame)
     root.remove()
     render.domElement.remove()
     render.setSize(1,1)
   }
 }
}
