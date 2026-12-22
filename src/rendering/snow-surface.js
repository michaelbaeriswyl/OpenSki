// One repeating 16 m patch. Store wind-shaped slopes beside the grain
// already sampled on the mountain. The mip chain averages the slopes as
// they shrink in the distance. A fixed light direction is never baked in.
export function snowSurface(grain){
  const heights=new Float32Array(256*256),pixels=new Uint8Array(4*256*256);
  const at=(x,y)=>(x&255)+((y&255)<<8);
  // Blend periodic smooth height fields. The wind elongates the broad
  // banks. Shorter ripples fill in the hollows between them.
  function layer(sx,sy,amplitude,offset){
    for(let j=0;j<256;j++){
      const y=j&-sy,t=(j-y)/sy,v=t*t*(3-2*t);
      for(let i=0;i<256;i++){
        const x=i&-sx,r=(i-x)/sx,u=r*r*(3-2*r);
        const a=grain[at(x+offset,y)],b=grain[at(x+sx+offset,y)];
        const c=grain[at(x+offset,y+sy)],d=grain[at(x+sx+offset,y+sy)];
        heights[at(i,j)]+=amplitude*((1-v)*(a+u*(b-a))+v*(c+u*(d-c))-127.5);
      }
    }
  }
  layer(64,32,.8,31);layer(32,8,.48,3);layer(8,4,.23,17);layer(4,2,.095,7);
  const byte=n=>Math.min(255,Math.max(0,128+n));
  for(let y=0;y<256;y++)for(let x=0;x<256;x++){
    const i=at(x,y);
    pixels[4*i]=grain[i];
    pixels[4*i+1]=byte((heights[at(x-1,y)]-heights[at(x+1,y)])*2.9);
    pixels[4*i+2]=byte((heights[at(x,y-1)]-heights[at(x,y+1)])*2.3);
    pixels[4*i+3]=byte(heights[i]*.86);
  }
  return pixels;
}
