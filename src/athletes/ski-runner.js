import {refitNormals} from '../rendering/indexed-normals.js';
import * as T from 'three';
import {twin,directional} from './ski-profile.js';

// Skis and snowboards share the same colour mask for the local rider
// and for each instance of the deck in a multiplayer race.
export function bindDeckAccents(mesh,accents){
  mesh.userData.deckAccents=accents;
  mesh.userData.paintDeckAccents=hex=>{
    const color=new T.Color(hex),paint=mesh.geometry.attributes.color;
    for(const i of accents)paint.setXYZ(i,color.r,color.g,color.b);
    paint.needsUpdate=true;
  };
}

// Both skier rigs use the same deck and flex. The speed wing uses a separate
// outline and paint pattern, with the same four vertices per station.
export function fitSki(foot,mesh,speed,{saffron,cream,slate,rubber}){
  const {stations}=speed?directional:twin;
  const v=[],idx=[],colors=[],accents=[],color=new T.Color();
  const last=stations.length-1;
  for(let j=0;j<=last;j++){
    const {z,y,w}=stations[j],t=j/last,end=Math.min(j,last-j);
    const top=speed
      ?(t<.085||t>.868?saffron:t<.111||t>.805?cream:slate)
      :(end<=8?saffron:end<=11?cream:slate);
    // Wrap the accent around the lip so it still reads from behind.
    const base=!speed&&end<=2?saffron:rubber;
    for(const [x,h] of [[-w,0],[-w,.015],[w,.015],[w,0]]){
      v.push(x,y+h,z);
      const paint=h?top:base;
      if(paint===saffron)accents.push(colors.length/3);
      color.setHex(paint).toArray(colors,colors.length);
    }
    for(let k=0;j&&k<4;k++){
      const a=j*4+k,b=j*4+(k+1)%4;
      idx.push(a-4,a,b,b,b-4,a-4);
    }
  }
  if(!speed){
    const n=last*4;
    idx.push(0,1,2,2,3,0,n,n+3,n+2,n+2,n+1,n);
  }
  const ski=new T.BufferGeometry();
  const pos=new T.Float32BufferAttribute(v,3);
  ski.setAttribute('position',pos);
  ski.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  ski.setIndex(idx);
  ski.computeVertexNormals();
  const runner=mesh(foot,ski,0xffffff);
  runner.material.side=T.DoubleSide;
  bindDeckAccents(runner,accents);
  runner.userData.runningEdge={first:last*4,last:38*4,step:-4,other:3};

  let previousBend=0;
  return function bendSki(amount){
    if(amount===previousBend)return;
    previousBend=amount;
    for(let j=0;j<=last;j++){
      const {y,weight}=stations[j],bottom=y+amount*weight;
      for(let i=0;i<4;i++)pos.setY(4*j+i,bottom+(i===1||i===2 ? .015 : 0));
    }
    pos.needsUpdate=true;
    refitNormals(ski);
  };
}
