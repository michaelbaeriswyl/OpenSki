import {MathUtils} from 'three';
import {speedScale,speedPivotHeight} from './canopy.js';
import {snowUnder} from './touchdown.js';
const {smoothstep,lerp}=MathUtils;

// Express every fold in the unscaled canopy frame. The rendered cloth,
// line ends, shadow capsules and contact probes all use this same map.
// As the centre cells fill, the last folds to lift are the outer tips.
export function launchShape(land,s){
  const k=s.inflation;
  if(s.sport!=='speed'||!(k<.94))return;
  const ground=snowUnder(land,s);
  const fill=smoothstep(k,0,.42),aloft=smoothstep(s.air,0,1.6);
  const shape=(p,u,t)=>{
    const tip=u*u;
    const lift=smoothstep(k,.15+.14*tip,.9+.04*tip);
    const flat=1-lift;
    const ripple=Math.sin(39*u+3*t)+.48*Math.sin(83*u-4*t);
    const loose=flat*(1-fill);
    p.x+=loose*(.44*u+.052*ripple);
    const z=p.z*speedScale;
    const back=(4.71-.83*tip)*Math.sqrt(1-lift*lift);
    p.z=(z+back+loose*(.085*ripple-.25*z))/speedScale;
    const floor=lerp(ground(p.x*speedScale,p.z*speedScale)-s.air,0,aloft);
    const slack=.065+.028*ripple+.022*Math.sin(21*t+5*u)**2;
    const arch=(p.y-1)*speedScale+speedPivotHeight;
    const foot=floor+slack+(.07+.24*fill)*(arch-(6.17-1.9*tip));
    const height=Math.max(floor+.024,lerp(foot,arch,lift));
    p.y=1+(height-speedPivotHeight)/speedScale;
    return p;
  };
  return {shape,ground,slack:1-smoothstep(k,.1,.74)};
}
