import {MathUtils,Vector2} from 'three';

// Position a smaller texture at whole cells of a fixed survey. Keep it
// still until the sampled region needs a new edge. At the survey boundary
// the original and local textures both clamp to the same outermost cell.
export function surveyWindow(side,size,fill){
  const origin=new Vector2();
  const last=side-size;
  const fits=(p,start,r)=>(start===0||p-start>=r)&&(start===last||start+size-p>=r);
  const corner=p=>MathUtils.clamp(Math.floor(p)-Math.floor(size/2),0,last);
  let dirty=true;
  function update(x,z,radius){
    if(!dirty&&fits(x,origin.x,radius)&&fits(z,origin.y,radius))return;
    origin.set(corner(x),corner(z));
    fill(origin.x,origin.y);
    dirty=false;
  }
  return {origin,update,invalidate(){dirty=true}};
}
