// Snow accumulates in fixed patches, not in time with the skier. Sample
// world metres so retracing a line finds the same soft and shallow spots.
function patch(i,j){
 const k=Math.imul(i,0x1f1f1f1f)^Math.imul(j,0x41c64e6d)
 const bits=Math.imul(k^(k>>>16),0x45d9f3b)
 return (bits^(bits>>>16))/2147483648
}
function field(x,z){
 const i=Math.floor(x),j=Math.floor(z)
 let u=x-i,v=z-j
 u=u*u*(3-2*u);v=v*v*(3-2*v)
 const a=patch(i,j),b=patch(i+1,j),c=patch(i,j+1),d=patch(i+1,j+1)
 return (a+(b-a)*u)*(1-v)+(c+(d-c)*u)*v
}
export function powderFactor(x,z){
 // Oblique drifts with a smaller cross-grain. Smooth, bounded contrast
 // gives noticeable depth changes without introducing sharp steps.
 const broad=field((.8*x+.6*z)/19,(.8*z-.6*x)/13)
 const fine=field((.6*x-.8*z)/8+57,(.8*x+.6*z)/7-71)
 const v=.8*broad+.2*fine
 // Preserve the original depth in thin patches. Only add drift depth.
 const t=Math.max(0,Math.min(1,(v+.65)/1.3))
 return 1+.25*t*t*(3-2*t)
}
