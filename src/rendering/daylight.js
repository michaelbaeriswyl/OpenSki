import {Vector3,MathUtils} from 'three';
import {mountain} from '../world/region.js';
import {localInstant,locationFor,solarPosition} from '../world/solar.js';

export const defaultHour=mountain.startHour??13;
export const defaultDate=mountain.date??'2027-01-12';
const location=locationFor(mountain);
export function daylight(hour=defaultHour,date=defaultDate){
  const utc=localInstant(date,hour);
  const position=solarPosition(utc,location);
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
