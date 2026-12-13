import {roadsLayer} from './region.js';
import {vectorGrid} from './vector-grid.js';
export const roads=roadsLayer.roads;
export const widths={secondary:6.8,residential:4.8,unclassified:4.4,service:3.6};
export function roadsOnMap(ctx){
  ctx.save();ctx.lineJoin=ctx.lineCap='round';
  for(const casing of [true,false])for(const {kind,points} of roads){
    ctx.strokeStyle=casing?'#35404c98':'#fff9e8';
    ctx.lineWidth=widths[kind]+(casing?5:0);
    ctx.beginPath();for(const p of points)ctx.lineTo(...p);ctx.stroke();
  }
  ctx.restore();
}
// One continuous distance field draped directly on the terrain triangles.
// Avoid z-fighting and ensure that intersections merge without seams.
// Retain the original sub-texel alignment for road shoulders.
const {width:W,height:H,left,top,dx,dz,uv}=vectorGrid(roads,1.25,1.125,.5,.25);
export const roadUV=uv;
export function roadField(trees){
  const data=new Uint8Array(W*H);
  for(const {kind,points} of roads)for(let k=1;k<points.length;k++){
    const [x,z]=points[k-1],[u,v]=points[k],a=u-x,b=v-z,l=a*a+b*b;
    const r=widths[kind]*.5,pad=r+4;
    const west=Math.min(x,u)-pad,east=Math.max(x,u)+pad;
    const north=Math.min(z,v)-pad,south=Math.max(z,v)+pad;
    function margin(X,Z){
      const t=l?Math.max(0,Math.min(1,((X-x)*a+(Z-z)*b)/l)):0;
      return r-Math.hypot(X-x-t*a,Z-z-t*b);
    }
    for(let j=Math.max(0,Math.floor((north-top)/dz));j<H&&j<(south-top)/dz;j++){
      for(let i=Math.max(0,Math.floor((west-left)/dx));i<W&&i<(east-left)/dx;i++){
        const m=margin(left+(i+.5)*dx,top+(j+.5)*dz);
        data[j*W+i]=Math.max(data[j*W+i],Math.round(128+32*m));
      }
    }
    for(let j=Math.max(0,Math.floor(north/12));j<500&&j<south/12;j++){
      for(let i=Math.max(0,Math.floor(west/12));i<500&&i<east/12;i++){
        const t=trees[j*500+i];
        if(t&&margin(t.x,t.z)>-.78)trees[j*500+i]=undefined;
      }
    }
  }
  function sample(x,z){
    const a=(x-left)/dx-.5,b=(z-top)/dz-.5;
    if(a<0||a>=W-1||b<0||b>=H-1)return -4;
    const i=Math.floor(a)+W*Math.floor(b),u=a%1,v=b%1;
    return (((1-u)*data[i]+u*data[i+1])*(1-v)+((1-u)*data[i+W]+u*data[i+W+1])*v-128)/32;
  }
  return {data,width:W,height:H,sample};
}

export const roadGLSL=`
  vec2 roadST=${roadUV};
  float margin=texture2D(streets,roadST).r*7.96875-4.;
  // Two worn strips in compacted snow. Break up the plough line with
  // low frequency drifts, then fade fine detail with distance.
  float nearRoad=1.-smoothstep(28.,105.,dist);
  float verge=margin+.16*drift+.06*fleck;
  float road=smoothstep(-.23,.32,verge);
  float berm=(1.-smoothstep(.0,.66,abs(verge+.32)))*nearRoad;
  float scar=abs(margin-1.36+.034*drift);
  float tyre=(1.-smoothstep(.05,.28,scar))*nearRoad;
  float slush=.46+.085*drift+.052*fleck+.12*(1.-smoothstep(.0,.75,verge));
  vec3 packedRoad=snow*max(.12,slush-.23*tyre)+vec3(.012,.011,.01);
  vec3 street=mix(col,packedRoad,road)+berm*vec3(.108,.113,.131);
  col=mix(col,street,local*(1.-run));
`;
