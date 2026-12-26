// Shared dimensions in metres for the rendered ski and its snow support points.
// Local +Z is the tail. Mirror the rocker and rounded outline about the ski
// midpoint, preserving the offset from the binding and the waist underfoot.
const length=1.957;
export function skiProfile(t){
  const end=length*Math.min(t,1-t);
  const rocker=Math.max(0,1-end/.275),round=Math.max(0,1-end/.110);
  return {
    z:.887-length*t,
    y:.011+.090*rocker**2,
    w:(.056+.016*(2*t-1)**2)*Math.sqrt(1-.91*round**2)
  };
}

// The speed wing retains its directional skis.
function speedProfile(t){
  const tip=Math.max(0,(t-.831)/.169),tail=Math.max(0,(.118-t)/.118);
  return {
    z:.887-length*t,
    y:.011+.146*tip**2.3+.073*tail**2,
    w:(.056+.016*(2*t-1)**2)*Math.sqrt(1-.91*Math.max(tip,tail)**6)
  };
}

// The binding plate stays rigid. Outside it, flex increases smoothly with
// distance from the boot. A unit bend is measured 0.8 m from the binding.
export function flexWeight(z){
  return (Math.max(0,Math.abs(z)-.22)/.58)**2;
}

// The live edge, flex and final snow fit all use the same 81 stations.
function samples(profile,count){
  return Array.from({length:count+1},(_,i)=>{
    const point=profile(i/count);
    return {...point,weight:flexWeight(point.z)};
  });
}
function shape(profile){
  return {base:samples(profile,32),stations:samples(profile,80)};
}
export const twin=shape(skiProfile),directional=shape(speedProfile);
