import {courseGuides} from './guides.js';
import {mountain} from './region.js';
import {roadField} from './roads.js';
import {contains} from './footprint.js';
import {pisteField,clearPistes,packedAt} from './pistes.js';
import {collider,hutIndex} from '../physics/collision.js';

// LV95 metres, x east and z south from the northwest corner of the pack.
export const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export const rad=Math.PI/180;
export const full=[0,0,6000,6000];
export function inside([l,t,r,b],x,z){return x>=l&&x<=r&&z>=t&&z<=b}
export function decodeHeights(deltas,heightOffset=0){
  // Read signed deltas and reuse their storage for absolute decimetres.
  // Only high-altitude packs need the unsigned range.
  const dem=heightOffset?new Uint16Array(deltas.buffer,deltas.byteOffset,deltas.length):deltas;
  for(let row=0;row<dem.length;row+=3000){
    let height=heightOffset*10;
    for(let i=row;i<row+3000;i++){
      height+=deltas[i];
      dem[i]=height;
    }
  }
  return dem;
}
export function terrain(deltas,horizon,water,canopy,features,prepare){
  const dem=decodeHeights(deltas,mountain.heightOffset);
  function far(x,z){
    const a=clamp((x+27000)/50,0,1199.999),b=clamp((z+27000)/50,0,1199.999);
    const col=Math.floor(a),row=Math.floor(b);
    const i=row*1201+col,u=a-col,v=b-row;
    return (horizon[i]*(1-u)+horizon[i+1]*u)*(1-v)+(horizon[i+1201]*(1-u)+horizon[i+1202]*u)*v;
  }
  function height(x,z){
    const a=clamp((x-1)*.5,0,2998.99999),b=clamp((z-1)*.5,0,2998.99999);
    const col=Math.floor(a),row=Math.floor(b);
    const i=row*3000+col,u=a-col,v=b-row;
    // Full-detail tiles sample the survey grid at exact vertices.
    if(u===0&&v===0)return .1*dem[i];
    // Same diagonal as the near terrain mesh.
    return .1*(u+v<1?dem[i]*(1-u-v)+dem[i+1]*u+dem[i+3000]*v:
      dem[i+3001]*(u+v-1)+dem[i+1]*(1-v)+dem[i+3000]*(1-u));
  }
  function slope(x,z,d=4){
    const gx=(height(x+d,z)-height(x-d,z))/(2*d),gz=(height(x,z+d)-height(x,z-d))/(2*d);
    return {gx,gz,bearing:Math.atan2(-gx,gz),degrees:Math.atan(Math.hypot(gx,gz))/rad};
  }
  const lake=(x,z)=>water[clamp(z>>1,0,2999)*3000+clamp(x>>1,0,2999)];
  const {buildings,lifts,roofs}=features;
  const groom=pisteField();
  const huts=buildings.map(([x,z,w,d,a,y],i)=>({x,z,w,d,a,y,rings:roofs[i].rings,c:Math.cos(a),s:Math.sin(a)}));
  const hutsAt=hutIndex(huts);
  function building(x,z,clearance=false){
    return hutsAt(x,z).some(b=>{
      const u=x-b.x,v=z-b.z;
      return Math.abs(u*b.c-v*b.s)<b.w/2+.5&&Math.abs(u*b.s+v*b.c)<b.d/2+.5&&(clearance||contains(b.rings,x,z,.5));
    });
  }
  // Deterministic scatter within canopy cells. The rendered trunks and
  // collision checks share the same coordinates.
  let seed=44;
  const random=()=>((seed=Math.imul(1664525,seed)+1013904223|0)>>>0)/4294967296;
  const trees=new Array(250000);
  for(let i=0;i<trees.length;i++){
    const x=12*(i%500)+2+random()*8,z=12*Math.floor(i/500)+2+random()*8;
    const h=canopy[Math.floor(z/6)*1000+Math.floor(x/6)];
    if(h>=4&&!building(x,z,true)&&!lake(x,z)){
      const size=Math.min(32,h*1.15+random()*4);
      trees[i]={x,z,h:size,y:height(x,z)};
    }
  }
  const poles=lifts.flatMap(l=>l.points);
  // The original 12 m sample may miss a stand in the other three 6 m
  // cells. Only fill such gaps where several neighbouring canopy samples
  // agree. Keep the original stream and every established stem unchanged.
  for(let i=0;i<trees.length;i++){
    if(trees[i])continue;
    const left=2*(i%500),top=2*Math.floor(i/500);
    const k=left+1000*top;
    const nw=canopy[k],ne=canopy[k+1],sw=canopy[k+1000],se=canopy[k+1001];
    const support=(nw>=4)+(ne>=4)+(sw>=4)+(se>=4);
    const h=Math.max(nw,ne,sw,se);
    // Keep the first cell on ties, in survey order.
    const peak=h===nw?k:h===ne?k+1:h===sw?k+1000:k+1001;
    if(support<2||h<6)continue;
    const x=6*(peak%1000)+2+random()*2,z=6*Math.floor(peak/1000)+2+random()*2;
    if(lake(x,z)||building(x,z,true)||poles.some(([a,b])=>(a-x)**2+(b-z)**2<4))continue;
    const size=Math.min(32,h*1.15+random()*4);
    trees[i]={x,z,h:size,y:height(x,z),infill:true};
  }
  // Preserve the uncut scatter order for cosmetic seeds. A new piste
  // should never rotate or rescale the remaining forest.
  const scatter=trees.filter(Boolean);
  clearPistes(trees);
  const streets=roadField(trees);
  function obstacle(x,z){
    if(building(x,z))return 'Building';
    if(poles.some(([a,b])=>(a-x)**2+(b-z)**2<.72**2))return 'Lift tower';
    const tree=trees[Math.floor(z/12)*500+Math.floor(x/12)];
    if(tree&&Math.hypot(x-tree.x,z-tree.z)<.78)return 'Tree';
    return '';
  }
  // All water cells are solid in winter. Retain the mask for
  // shading, tree exclusion and firmer contact underfoot.
  const sweep=collider(huts,poles,trees,null,height,hutsAt);
  const land={streets,packed:(x,z)=>lake(x,z)?1:packedAt(groom,x,z),height,far,horizon,slope,lake,trees,scatter,canopy,obstacle,buildings,lifts,roofs,groom,dem,water,sweep};
  if(features.woodland50)land.woodland50=features.woodland50;
  prepare?.(land);
  land.guides=courseGuides(land);
  return land;
}
