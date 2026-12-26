// Bilinear filtering at texel centres, including edge clamping.
export function sampleSky(data,x,z,channel=0){
  const u=Math.min(374,Math.max(0,x/16-.5)),v=Math.min(374,Math.max(0,z/16-.5));
  const a=Math.min(373,Math.floor(u)),b=Math.min(373,Math.floor(v));
  const i=4*(b*375+a)+channel,dx=u-a,dz=v-b;
  return ((data[i]*(1-dx)+data[i+4]*dx)*(1-dz)+(data[i+1500]*(1-dx)+data[i+1504]*dx)*dz)/255;
}

// The moment points away from the bank. Recover the side of the
// jacket facing it and the incident energy once per frame.
export function snowReturn(data,x,z,sun,grounded,out){
  const nx=sampleSky(data,x,z,1)-128/255;
  const nz=sampleSky(data,x,z,2)-128/255;
  const ny=sampleSky(data,x,z,3);
  const light=grounded*Math.max(0,sun.x*nx+sun.y*ny+sun.z*nz);
  const strength=light/Math.sqrt(.001+nx*nx+nz*nz);
  out.set(-nx*strength,light,-nz*strength);
}
