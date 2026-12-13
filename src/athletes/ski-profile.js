// Shared dimensions in metres for the rendered ski and its snow support points.
// Local +Z is the tail. The lifted shovel and tail are part of the contact envelope.
export function skiProfile(t){
  const tip=Math.max(0,(t-.831)/.169),tail=Math.max(0,(.118-t)/.118);
  return {
    z:.887-1.957*t,
    y:.011+.146*tip**2.3+.073*tail**2,
    w:(.056+.016*(2*t-1)**2)*Math.sqrt(1-.91*Math.max(tip,tail)**6)
  };
}

// The binding plate stays rigid. Outside it, flex increases smoothly with
// distance from the boot. A unit bend is measured 0.8 m from the binding.
export function flexWeight(z){
  return (Math.max(0,Math.abs(z)-.22)/.58)**2;
}
