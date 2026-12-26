// Two periodic height fields. Ski edges cut two narrow grooves and push
// snow to the outside of each arc. Snowboard slides leave wider ribbons.
// Keep the depressions and cross slopes so the sun can change sides.
export function snowHistory(){
  const N=512,mask=N-1,offset=(x,y)=>(x&mask)+N*(y&mask);
  const tracks=new Float32Array(N*N),churn=new Float32Array(N*N);
  let state=817;
  const rand=()=>((state=Math.imul(1664525,state)+1013904223)>>>0)/4294967296;
  const tau=2*Math.PI;
  for(let i=0;i<24;i++){
    const start=rand()*N,amp=5+rand()*35,phase=rand()*tau,second=rand()*tau;
    const freq=i%4===0?2:1,board=i%5===0,depth=.42+.54*rand();
    for(let y=0;y<N;y++){
      const t=tau*y/N;
      const arc=Math.sin(t*freq+phase),swing=Math.sin(3*t+second);
      const centre=start+amp*arc+6*swing;
      // Reverse the raised bank with signed curvature. The chip clusters
      // stay periodic at the texture seams, and require no per-frame work.
      const push=Math.max(-1,Math.min(1,(amp*freq*freq*arc+54*swing)/65));
      const pocket=.5+.29*Math.sin(13*t+phase)+.21*Math.sin(31*t+second);
      const stance=2.58+.34*Math.sin(4*t+phase)+.12*push;
      const thinning=1-.22*pocket;
      const force=depth*(.59+.37*Math.sin(phase+2*t)+.14*rand());
      const width=board?2+1.9*Math.sin(phase+t)**2:.93+.23*pocket;
      for(let x=Math.floor(centre)-8;x<centre+9;x++){
        const side=x<centre?-1:1;
        const edge=Math.abs(x-centre)-(board?0:stance);
        const d=Math.abs(edge),throwOut=edge>0?Math.max(0,side*push):0;
        const bank=throwOut*(.23+1.04*pocket);
        const u=d/width;
        const cut=Math.max(0,1-u*u*.6);
        const lip=Math.max(0,1-Math.abs(d-width*1.65-.58*bank)/(1.19+.77*bank));
        const chip=rand();
        tracks[offset(x,y)]+=force*(-cut*(board?1:1+.24*side*push)
          +lip*(thinning*(.23+.3*chip)+bank*(.16+.55*chip)));
      }
    }
  }
  // Loose chunks lie in overlapping drifts. Use an independent scale
  // for the smaller fragments to avoid a repeated stipple on the snow.
  for(let i=0;i<9800;i++){
    const cx=rand()*N,cy=rand()*N,r=1.2+rand()**3*9,w=r*(.42+rand()*.64);
    const a=(rand()-.39)*.68,skew=rand()-.5;
    for(let y=Math.floor(cy-r);y<=cy+r;y++){
      const v=(y-cy)/r,o=cx+skew*r*v;
      for(let x=Math.floor(o-w);x<=o+w;x++){
        const u=(x-o)/w,h=1-u*u-v*v;
        if(h>0)churn[offset(x,y)]+=a*h*h;
      }
    }
  }
  const data=new Uint8Array(N*N*4);
  const pack=v=>Math.min(255,Math.max(0,128+v));
  // Compand the strongest overlapping ridges before encoding them.
  function relief(v){
    const tail=Math.max(0,Math.abs(v)-104);
    return pack(v-Math.sign(v)*tail*tail/(23+tail));
  }
  for(let y=0;y<N;y++)for(let x=0;x<N;x++){
    const i=offset(x,y);
    data[4*i]=relief(112*(tracks[offset(x-1,y)]-tracks[offset(x+1,y)]));
    data[4*i+1]=relief(130*tracks[i]);
    data[4*i+2]=pack(192*(churn[offset(x-1,y)]-churn[offset(x+1,y)]));
    data[4*i+3]=pack(192*(churn[offset(x,y-1)]-churn[offset(x,y+1)]));
  }
  return data;
}

// Keep the simulation's unsigned distance in red. A groomer follows
// a line through each segment end, so its stripes need a signed lateral
// coordinate. Distance to a clamped endpoint would draw rings there.
export function ploughedEdges(groom,grid,segments){
  const {width,height,left,top,dx,dz}=grid;
  const rgba=new Uint8Array(groom.length*4);
  const smooth=t=>t<0?0:t>1?1:t*t*(3-2*t);
  let h=137;
  for(let i=0;i<groom.length;i++){
    const p=groom[i]/255;
    rgba[i*4]=groom[i];
    if(!p)continue;
    const shoulder=smooth((p-.09)/.265)*smooth((.58-p)/.19);
    h=(Math.imul(h,1664525)+1013904223)>>>0;
    rgba[i*4+3]=Math.round(shoulder*(76+148*h/4294967296));
  }
  // Green encodes 10 steps per metre. Only paint the segment matching
  // the closest distance, using a straight extension across its end cap.
  segments(([x,z],[u,v])=>{
    const a=u-x,b=v-z,len=Math.hypot(a,b);
    if(!len)return;
    const c=a/len,s=b/len;
    const x0=Math.max(0,Math.floor((Math.min(x,u)-13-left)/dx));
    const x1=Math.min(width,Math.ceil((Math.max(x,u)+13-left)/dx));
    const z0=Math.max(0,Math.floor((Math.min(z,v)-13-top)/dz));
    const z1=Math.min(height,Math.ceil((Math.max(z,v)+13-top)/dz));
    for(let j=z0;j<z1;j++)for(let i=x0;i<x1;i++){
      const k=i+j*width;
      if(groom[k]<55)continue;
      const X=left+(i+.5)*dx-x,Z=top+(j+.5)*dz-z;
      const across=c*Z-s*X,along=c*X+s*Z;
      const end=Math.max(0,-along,along-len);
      const d=Math.sqrt(across*across+end*end);
      if(Math.round(255*(1-d/16))===groom[k])rgba[4*k+1]=128+Math.round(10*across);
    }
  });
  // Fade ribs at junctions where unrelated passes meet. Interpolating
  // across a discontinuity would squeeze a whole run into a single pixel.
  const stride=4*width;
  for(let j=1;j<height-1;j++)for(let i=1;i<width-1;i++){
    const k=4*(i+j*width)+1;
    if(!rgba[k])continue;
    const bend=Math.max(Math.abs(rgba[k-4]+rgba[k+4]-2*rgba[k]),
                        Math.abs(rgba[k-stride]+rgba[k+stride]-2*rgba[k]));
    rgba[k+1]=Math.round(255*smooth((11-bend)/9));
  }
  return rgba;
}
