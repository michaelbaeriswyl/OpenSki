// Crop each distance texture to its own linework. Keep an empty border
// wider than the 16 m piste falloff, so clamped samples outside are bare.
// A missing layer needs only a single black texel.
export function vectorGrid(lines,stepX,stepZ,phaseX=0,phaseZ=0){
  let west=Infinity,east=-Infinity,north=Infinity,south=-Infinity;
  for(const {points} of lines)for(const [x,z] of points){
    west=Math.min(west,x);east=Math.max(east,x);
    north=Math.min(north,z);south=Math.max(south,z);
  }
  function axis(min,max,step,phase){
    if(min===Infinity)return [0,step,1];
    const start=phase+step*Math.floor((min-32-phase)/step);
    const span=max+32-start;
    // Stay within the WebGL 2 texture minimum even on a full-width road.
    const size=Math.min(4096,Math.ceil(span/step));
    return [start,Math.max(step,span/size),size];
  }
  const [left,dx,width]=axis(west,east,stepX,phaseX);
  const [top,dz,height]=axis(north,south,stepZ,phaseZ);
  const uv='(p.xz-vec2('+left+','+top+'))/vec2('+width*dx+','+height*dz+')';
  return {left,top,dx,dz,width,height,uv};
}
