import assert from 'node:assert/strict';
import {locationFor,localInstant,solarPosition} from '../src/world/solar.js';
import {mountain} from '../src/world/region.js';
import {daylight,defaultDate,defaultHour} from '../src/rendering/daylight.js';
import {alpineAir} from '../src/physics/air.js';

function close(value,expected,tolerance){
  assert.ok(Math.abs(value-expected)<tolerance,JSON.stringify({value,expected,tolerance}));
}
// Reference location from PROJ (EPSG:2056 to EPSG:4326). Solar centre angles
// calculated independently using USNO's approximate right ascension method.
const here=locationFor(mountain);
close(here.latitude,46.66313935,.00003);
close(here.longitude,7.29491091,.00003);
close(here.gridBearing,-.105,.005);
const cases=[
  ['2027-01-12',6,5,98.648,-22.115],['2027-01-12',9,8,130.296,5.724],
  ['2027-01-12',12,11,170.280,21.130],['2027-01-12',15,14,213.669,14.664],
  ['2027-01-12',16,15,226.197,8.063],['2027-01-12',18,17,248.147,-9.170],
  ['2027-06-21',16,14,244.614,52.482],['2028-02-29',12.5,11.5,175.968,35.591],
  ['2027-03-28',10,8,115.864,26.116],['2027-10-31',10,9,144.563,22.177]
];
for(const [date,hour,utcHour,az,alt] of cases){
  const {utc,azimuth,elevation,direction,direct}=daylight(hour,date);
  assert.equal(utc,Date.parse(date+'T00:00Z')+utcHour*3600000);
  close(azimuth,az,.05);
  close(elevation,alt,.05);
  close(direction.length(),1,1e-9);
  close((Math.atan2(direction.x,-direction.z)*180/Math.PI+360)%360,az+.105,.05);
  close(Math.asin(direction.y)*180/Math.PI,alt,.05);
  assert.equal(direct,alt>0?1:0);
}
assert.equal(defaultDate,mountain.date);
assert.equal(defaultHour,13);
for(const d of ['2027-02-29','2026-11-31',''])assert.throws(()=>localInstant(d,16),RangeError);
const away=locationFor({...mountain,origin:[2700000,1180000]});
assert.ok(Math.abs(solarPosition(daylight().utc,away).azimuth-daylight().azimuth)>1);
for(const date of ['2027-01-12','2027-06-21']){
  let last=-1;
  for(let hour=6;hour<=18;hour+=.5){
    const {azimuth}=daylight(hour,date);
    assert.ok(azimuth>last);
    last=azimuth;
  }
}
const ground={slope:()=>({gx:0,gz:0})};
const lift=date=>alpineAir(6,date)(ground,360,360,20,0).up;
assert.equal(lift('2027-01-12'),0);
assert.ok(lift('2027-06-21')>0);
console.log('Swiss local time, leap day, daylight saving, pack coordinates, 50 sun bearings and solar lift passed.');
