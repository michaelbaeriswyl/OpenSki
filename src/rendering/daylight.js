import {Vector3,MathUtils} from 'three';
import {mountain} from '../world/region.js';
import {localInstant,locationFor,solarPosition} from '../world/solar.js';

export const defaultHour=mountain.startHour??13;
export const defaultDate=mountain.date??'2027-01-12';
const location=locationFor(mountain);
export function daylight(hour=defaultHour,date=defaultDate,settings){
  const utc=localInstant(date,hour);
  const position=solarPosition(utc,location);

  if(settings?.sunHeight || settings?.sunTurn){
    const lift=settings.sunHeight||0,turn=settings.sunTurn||0;
    const day=MathUtils.smoothstep(position.elevation,0,21);
    position.elevation=Math.min(85,position.elevation+lift*day);
    position.bearing=(position.bearing+turn+360)%360;
    position.azimuth=(position.azimuth+turn+360)%360;
  }
  const {bearing,elevation}=position;
  const az=bearing*Math.PI/180,alt=elevation*Math.PI/180;
  const direction=new Vector3(Math.sin(az)*Math.cos(alt),Math.sin(alt),-Math.cos(az)*Math.cos(alt));
  // The sun sets geometrically. Retain enough blue skylight for play in twilight.
  const high=MathUtils.smoothstep(elevation,8,22);
  const direct=MathUtils.smoothstep(elevation,0,2);
  const clear=Math.max(MathUtils.smoothstep(elevation,8,17),
    .46*(1-MathUtils.smoothstep(elevation,-12,2)));
  return {...position,utc,direction,high,clear,direct};
}
