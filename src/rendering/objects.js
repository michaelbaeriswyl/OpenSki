import {distantForest} from './forest-distance.js';
import {propLight} from './prop-shade.js';
import {markers} from './markers.js';
import {firs} from './firs.js';
import {chalets} from './chalets.js';
import {lifts} from '../world/lifts.js';

// Flight statistics freeze at touchdown. Keep the environment moving
// through runout and walking without advancing the pilot's clock.
export function sceneryClock(){
  let walk,elapsed=0;
  return (s,dt)=>{
    if(!s.walk||walk!==s.walk)elapsed=0;
    else elapsed+=dt;
    walk=s.walk;
    return s.t+elapsed;
  };
}

export function objects(scene,land,profile,sky,horizon,surface,terrain,multisampled){
  const light=surface?.field&&propLight(surface);
  const guides=markers(scene,land,light),towers=lifts(scene,land,sky,horizon,light);
  const forest=firs(scene,land,profile,sky,horizon),houses=chalets(scene,land,sky,light,terrain);
  const distant=distantForest(scene,land,profile,sky,horizon,surface,multisampled);
  return (x,z,frustum,camera,state,seconds=state?.t,rider)=>{
    const changed=guides(x,z,state);
    distant(frustum,camera);towers(x,z);forest(frustum,camera,seconds,rider);houses(camera.x,camera.z,frustum);
    return changed;
  };
}
