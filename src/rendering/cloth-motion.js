// Exact first-order response to a linearly changing input. This avoids a
// frame of extra delay when the same turn is rendered at 30 instead of 60 Hz.
function follow(value,from,to,k){
  const gain=-Math.expm1(-k);
  return value+(from-value)*gain+(to-from)*(1-gain/k);
}

const unit=x=>Math.max(0,Math.min(1,x));
const signed=x=>Math.max(-1,Math.min(1,x));

// One small set of state per jacket. The owner reads it until the next
// step. Game time freezes the fabric during a pause.
export function clothMotion(board){
  const m={sway:0,drift:0,billow:0,wave:0,ripple:0,bend:0,turn:0,impact:0,flutter:0};
  let last,previousEdge,previousFlex,previousLoad,previousSpeed,previousSide;
  let speed,side,phase,travel,previousPack;
  function step(s,angle,pack,frameDt,opt){
    const t=s.t??((last??0)+(frameDt||0));
    const dt=t-last;
    const brake=s.brake||0;
    const edge=signed(board ? .62*(s.boardLean??s.edge??0)+.38*(s.edge||0)-.32*brake : s.edge||0);
    const flex=unit(.56*((angle||0)-.27)+.50*(s.tuck||0)+.19*brake+.16*(s.compress||0));
    const load=unit((s.landing||0)+.65*(s.jumpLoad||0));

    // Course is the direction of travel. Heading is the direction the skis
    // or board point. A sideslip therefore pushes fabric across the rider.
    // Use sampled wind, when supplied, without invoking a physics callback.
    const wind=s.wind;
    const v=Math.max(0,s.v||0);
    let east=wind?.east||0,south=wind?.south||0;
    if(!wind&&opt?.clothBreeze>0){
      // Cloth only. Use the same terrain-anchored gusts as alpineAir.
      // The bearing points towards the direction the breeze travels.
      const bearing=(opt.clothBearing??75)*Math.PI/180;
      const breeze=opt.clothBreeze;
      const gust=unit((v+Math.max(0,breeze-3))/3);
      east=breeze*(Math.sin(bearing)+gust*.16*Math.sin(t*.38+(s.z||0)*.007));
      south=breeze*(-Math.cos(bearing)+gust*.12*Math.sin(t*.27+(s.x||0)*.012));
    }
    const heading=s.heading||0;
    const slip=s.slip??(heading-(s.course??heading));
    const along=v*Math.cos(slip)-east*Math.sin(heading)+south*Math.cos(heading);
    const cross=v*Math.sin(slip)+east*Math.cos(heading)+south*Math.sin(heading);
    const air=s.fall?0:Math.min(38,Math.sqrt(along*along+cross*cross));
    const lateral=s.fall?0:signed(cross/9);

    if(dt===0&&previousEdge===edge&&previousFlex===flex&&previousLoad===load&&previousSpeed===air&&previousSide===lateral&&previousPack===pack)return m;
    if(!(dt>0&&dt<.25)||s.fall){
      // New scene, restart or time skip. Never carry over the last turn.
      m.turn=edge;m.bend=flex;m.impact=load;
      speed=air;side=lateral;phase=0;travel=0;
    }else{
      m.turn=follow(m.turn,previousEdge,edge,dt*9);
      m.bend=follow(m.bend,previousFlex,flex,dt*12);
      m.impact=follow(m.impact,previousLoad,load,dt*19);
      side=follow(side,previousSide,lateral,dt*11);
      speed=follow(speed,previousSpeed,air,dt*10);
      // Advect the cloth along the flow. Integrating speed prevents phase
      // jumps on acceleration. Keep both oscillations below 6 Hz.
      travel+=.5*dt*(previousSpeed+air);
      phase+=dt;
    }
    last=t;previousPack=pack;previousEdge=edge;previousFlex=flex;previousLoad=load;
    previousSpeed=air;previousSide=lateral;
    const strength=unit((speed-1.2)/24);
    const pressure=strength*(1.38-.38*strength);
    const free=pack ? .57 : 1;
    // Keep inertial weight transfer independent of the wind control.
    m.sway=signed(1.48*(m.turn-edge))*free;
    m.drift=(.64*side-.22*m.turn*pressure)*free;
    m.billow=free*pressure*(1-.23*m.bend);
    m.flutter=free*pressure*(1-.14*m.bend)*unit((speed-3)/2);
    if(!m.flutter){
      m.wave=0;m.ripple=0;
      return m;
    }
    // Broad folds travel more slowly than the free edge. Different periods
    // keep the two from moving in lockstep on a long straight.
    const broad=6.8*phase+.29*travel;
    const fine=12.7*phase+.57*travel;
    m.wave=m.flutter*(.76*Math.sin(broad)+.24*Math.sin(.67*fine+.8));
    m.ripple=m.flutter*(.68*Math.sin(fine+1.1)+.32*Math.sin(1.41*broad-.3));
    return m;
  }
  return {step};
}
