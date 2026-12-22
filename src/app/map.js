import {mountain} from '../world/region.js';
import {startHeading} from '../world/start-heading.js';
import {roadsOnMap} from '../world/roads.js';
import {colors,pistes} from '../world/pistes.js';
import {sailContact} from '../physics/flight.js';
import {startSpeed} from '../physics/speed.js';
import {cableContact} from '../physics/cables.js';
import L from 'leaflet';
import {clamp,rad,full,inside} from '../world/terrain.js';
export const el=id=>document.getElementById(id);
const ll=([x,z])=>[-z,x];
const bounds=([l,t,r,b])=>[[-b,l],[-t,r]];
export const bearing=a=>String((Math.round(a/rad)%360+360)%360).padStart(3,'0')+'°';
export function relief({dem,canopy,water,roofs}){
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=1500;
  const ctx=canvas.getContext('2d'),image=ctx.createImageData(1500,1500);
  for(let y=0;y<1500;y++)for(let x=0;x<1500;x++){
    const i=6000*y+x*2+3001,j=4*(y*1500+x),a=dem[i];
    const dx=(dem[i+1]-dem[i-1])/40||0,dz=(dem[i+3000]-dem[i-3000])/40||0;
    const shade=clamp((.84+.7*dx+.46*dz)/Math.sqrt(1+dx*dx+dz*dz),-.7,1.1);
    const woods=clamp(canopy[Math.floor(y*2/3)*1000+Math.floor(x*2/3)]/12,0,1);
    const contour=Math.floor(a/250)!==Math.floor(dem[i-2]/250)||Math.floor(a/250)!==Math.floor(dem[i-6000]/250);
    const light=shade*58-38-woods*32-(contour?23:0);
    image.data[j]=water[i]?77:223+light*1.25-woods*55;
    image.data[j+1]=water[i]?169:228+light;
    image.data[j+2]=water[i]?186:226+light*.75-woods*14;
    image.data[j+3]=255;
  }
  ctx.putImageData(image,0,0);ctx.fillStyle='#53626a';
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
  for(let i=0;i<pixels.length;i+=4){
    const g=pixels[i+1],index=i/4;
    const level=clamp((g-80)/175,0,1);
    const lake=water[6000*Math.floor(index/1500)+2*(index%1500)+3001];
    pixels[i]=lake?40:14+60*level;
    pixels[i+1]=lake?128:25+72*level;
    pixels[i+2]=lake?164:45+85*level;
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
  L.imageOverlay(canvas.toDataURL('image/jpeg',.94),bounds(full)).addTo(map);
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
    L.polyline(lift.points.map(ll),{color:'#283c4c',weight:2,dashArray:'6 4',interactive:false}).addTo(map);
    for(const p of [lift.points[0],lift.points.at(-1)])L.circleMarker(ll(p),{radius:4,weight:2,color:'white',fillColor:'#163445',fillOpacity:1,interactive:false}).addTo(map);
  }
  for(const {x,z,text,kind,elevation} of mountain.labels){
    const html=document.createElement('div');
    html.textContent=kind==='peak'?'▲ '+text:text;
    if(kind==='peak'){
      const small=document.createElement('small');
      small.textContent=Math.round(elevation??land.height(x,z)).toLocaleString('en-US')+' m';
      html.append(document.createElement('br'),small);
    }
    const icon=L.divIcon({className:'label '+kind,iconSize:[0,0],html});
    L.marker(ll([x,z]),{interactive:false,keyboard:false,icon}).addTo(map);
  }
  const pin=L.marker([0,0],{interactive:false,keyboard:false,icon:L.divIcon({className:'pin',iconSize:[36,36],
    html:'<svg viewBox="0 0 24 24"><path fill="white" d="M12 1L21 21L12 17L3 21Z"/></svg><span id="pinName"></span>'}),zIndexOffset:1000}).addTo(map);
  function info(){
    const title=el('hint');
    el('runLabel').textContent=sport==='flight'?'Choose your launch':'Choose your start';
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
    el('pinName').textContent=name||'Your start';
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
    document.body.classList.toggle('mapping',open);
    el('mapToggle').setAttribute('aria-expanded',String(open));
    adjust(false);
    el('details').hidden=!open;
    el('map').inert=!open;
    el('details').scrollTop=0;
    if(open)fit();
  }
  showMap(false);
  el('mapToggle').onclick=()=>{
    showMap(true);
    (el('start').disabled?node:el('start')).focus({preventScroll:true});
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
  function pan(dx,dy,zoom){
    if(zoom)map.setZoom(map.getZoom()+zoom*.5);
    if(dx||dy)map.panBy([dx*36,dy*36],{animate:false});
  }
  return {home,openRoute,closeRoute,pan,pickCenter:()=>pick(map.getCenter())};
}
