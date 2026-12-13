// A tower or tree is a disc. A house uses the projected roof union with
// the same half-metre skier clearance for the drop map and movement.
export function contains(rings,x,z,margin=0){
  for(const ring of rings){
    let inside=false;
    for(let i=0,j=ring.length-1;i<ring.length;j=i++){
      const [a,b]=ring[j],[u,v]=ring[i],dx=u-a,dz=v-b;
      if((b>z)!==(v>z)&&x<a+dx*(z-b)/dz)inside=!inside;
      if(margin){
        const t=Math.max(0,Math.min(1,((x-a)*dx+(z-b)*dz)/(dx*dx+dz*dz||1)));
        if((a+dx*t-x)**2+(b+dz*t-z)**2<=margin**2)return true;
      }
    }
    if(inside)return true;
  }
  return false;
}
