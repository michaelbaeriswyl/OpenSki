// A convex seam between terrain triangles can support the middle of
// a running surface even when both metal edges clear the snow. On a
// plane the midpoint is exactly the mean and needs no refinement.
export function crossSupport(height,x,z,dx,dz,dy,left=height(x-dx,z-dz)+dy,right=height(x+dx,z+dz)-dy){
  const gap=t=>height(x+t*dx,z+t*dz)-t*dy;
  let middle=gap(0);
  let center=0,half=1;
  for(let i=0;i<5&&middle-(left+right)*.5>.00025;i++){
    half*=.5;
    const a=gap(center-half),b=gap(center+half);
    if(a>middle&&a>b){
      right=middle;middle=a;center-=half;
    }else if(b>middle){
      left=middle;middle=b;center+=half;
    }else{
      left=a;right=b;
    }
  }
  return Math.max(left,middle,right);
}
