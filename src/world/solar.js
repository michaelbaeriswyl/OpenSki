// Schema 1 packs use Swiss LV95. Convert the centre once using swisstopo's
// approximate inverse projection. Measure grid north on the central grid line.
const rad=Math.PI/180;
function geographic(east,north){
  const x=(east-2600000)/1e6,y=(north-1200000)/1e6;
  return {
    latitude:(16.9023892+3.238272*y-.270978*x*x-.002528*y*y-.0447*x*x*y-.014*y**3)/.36,
    longitude:(2.6779094+4.728982*x+.791484*x*y+.1306*x*y*y-.0436*x**3)/.36
  };
}
export function locationFor({origin,sizeMetres}){
  const x=origin[0]+sizeMetres/2,y=origin[1]-sizeMetres/2;
  const centre=geographic(x,y),north=geographic(x,y+100);
  const gridBearing=Math.atan2((north.longitude-centre.longitude)*Math.cos(centre.latitude*rad),
    north.latitude-centre.latitude)/rad;
  return {...centre,gridBearing};
}

export const timeZone='Europe/Zurich';
const swissClock=new Intl.DateTimeFormat('en-GB',{timeZone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
// Menu hours (06–18) never overlap a Swiss clock change. Resolve the offset
// on the selected day, including the first morning after a DST change.
export function localInstant(date,hour){
  const midnight=Date.parse(date+'T00:00:00Z');
  if(!Number.isFinite(midnight)||new Date(midnight).toISOString().slice(0,10)!==date||
      !Number.isFinite(hour)||hour<6||hour>18)throw new RangeError('Invalid mountain date or hour');
  const minutes=Math.round(hour*60),probe=midnight+minutes*60000;
  const [h,m]=swissClock.format(probe).split(':').map(Number);
  return probe-(h*60+m-minutes)*60000;
}

// NOAA / Meeus solar coordinates. Geometric centre, without refraction.
// Azimuth is clockwise from true north. The renderer uses grid north.
export function solarPosition(utc,{latitude,longitude,gridBearing=0}){
  const t=(utc/86400000-10957.5)/36525;
  const l=((280.46646+t*(36000.76983+.0003032*t))%360)*rad;
  const m=(357.52911+t*(35999.05029-.0001537*t))*rad;
  const e=.016708634-t*(.000042037+.0000001267*t);
  const omega=(125.04-1934.136*t)*rad;
  const centre=Math.sin(m)*(1.914602-t*(.004817+.000014*t))
    +Math.sin(2*m)*(.019993-.000101*t)+.000289*Math.sin(3*m);
  const lambda=l+(centre-.00569-.00478*Math.sin(omega))*rad;
  const tilt=(23+(26+(21.448-t*(46.815+t*(.00059-.001813*t)))/60)/60+.00256*Math.cos(omega))*rad;
  const dec=Math.asin(Math.sin(tilt)*Math.sin(lambda)),y=Math.tan(tilt/2)**2;
  const equation=y*Math.sin(2*l)-2*e*Math.sin(m)+4*e*y*Math.sin(m)*Math.cos(2*l)
    -.5*y*y*Math.sin(4*l)-1.25*e*e*Math.sin(2*m);
  const ha=((utc%86400000)/240000+longitude-180)*rad+equation;
  const lat=latitude*rad;
  const east=-Math.cos(dec)*Math.sin(ha);
  const north=Math.cos(lat)*Math.sin(dec)-Math.sin(lat)*Math.cos(dec)*Math.cos(ha);
  const up=Math.sin(lat)*Math.sin(dec)+Math.cos(lat)*Math.cos(dec)*Math.cos(ha);
  const azimuth=(Math.atan2(east,north)/rad+360)%360;
  const elevation=Math.atan2(up,Math.hypot(east,north))/rad;
  return {azimuth,elevation,bearing:(azimuth-gridBearing+360)%360};
}
