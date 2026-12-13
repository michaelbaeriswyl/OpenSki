import assert from 'node:assert/strict';
import {gamepad} from '../src/app/gamepad.js';

const pad=()=>({mapping:'standard',connected:true,axes:[0,0],buttons:Array.from({length:17},()=>({pressed:false,value:0})),
  get id(){throw Error('device identity should not be read')}});
const idle={turn:0,tuck:false,brake:false,action:false,press:new Set(),active:false};
const events=new EventTarget();
let focused=true,pads=[];
globalThis.document=Object.assign(events,{hidden:false,hasFocus:()=>focused});
globalThis.addEventListener=events.addEventListener.bind(events);
const poll=gamepad();
assert.equal(poll(),null);
navigator.getGamepads=()=>{throw Error('blocked')};
assert.equal(poll(),null);
navigator.getGamepads=()=>pads;
const a=pad(),b=pad(),unsupported={mapping:'',buttons:[{pressed:true}]};
pads=[null,unsupported];
assert.equal(poll(),null);
pads.push(a);
a.buttons[0].pressed=true;
assert.equal(poll().press.size,0);
a.buttons[0].pressed=false;
assert.deepEqual(poll(),idle);
for(const key of [0,1,2,3,9,12,13,14,15]){
  a.buttons[key].pressed=true;
  assert.deepEqual(poll().press,new Set([key]));
  assert.equal(poll().press.size,0);
  a.buttons[key].pressed=false;
  assert.deepEqual(poll(),idle);
}

for(const x of [-.16,.16,NaN]){a.axes[0]=x;assert.deepEqual(poll(),idle)}
a.axes[0]=.58;
const steer=poll();
assert.ok(Math.abs(steer.turn-.5)<1e-6);
assert.deepEqual(steer.press,new Set([15]));
for(const x of [.49,.58,1.01]){a.axes[0]=x;assert.equal(poll().press.size,0)}
assert.equal(poll().turn,1);
a.axes[0]=.3;poll();a.axes[0]=.65;
assert.deepEqual(poll().press,new Set([15]));
a.buttons[14].pressed=true;
assert.equal(poll().turn,-1);
a.buttons[14].pressed=false;a.axes=[0,0];assert.deepEqual(poll(),idle);
a.axes=[-1,-1];
const diagonal=poll();
assert.equal(diagonal.turn,-1);
assert.equal(diagonal.tuck,true);
assert.deepEqual(diagonal.press,new Set([12,14]));
a.axes=[0,1];assert.equal(poll().brake,true);
a.axes=[0,0];assert.deepEqual(poll(),idle);
for(const [button,action] of [[7,'tuck'],[6,'brake'],[12,'tuck'],[13,'brake']]){
  a.buttons[button].value=.8;
  assert.equal(poll()[action],true);
  a.buttons[button].value=.02;
  a.buttons[button].pressed=button===6||button===7;
  assert.deepEqual(poll(),idle);
  a.buttons[button].pressed=false;
}

pads=[null,null,a,b];
a.buttons[0].pressed=true;
assert.equal(poll().action,true);
pads[2]=null;
assert.equal(poll(),null,'lost active pad with idle spare');
a.buttons[0].pressed=false;
pads=[a,b];
assert.deepEqual(poll(),idle);
b.buttons[1].pressed=true;
assert.deepEqual(poll().press,new Set([1]));
a.buttons[3].pressed=true;
assert.equal(poll().press.size,0);
b.buttons[1].pressed=false;
assert.equal(poll().press.size,0,'no stale edge on controller change');
b.connected=false;
for(const unavailable of [
  flag=>{a.connected=!flag},
  flag=>{focused=!flag},
  flag=>{document.hidden=flag},
  flag=>{pads[0]=flag?null:a}
]){
  unavailable(true);assert.equal(poll(),null);
  unavailable(false);assert.equal(poll().press.size,0);
  a.buttons[3].pressed=false;assert.deepEqual(poll(),idle);
  a.buttons[3].pressed=true;assert.deepEqual(poll().press,new Set([3]));
}
a.buttons[3].pressed=false;poll();
events.dispatchEvent(new Event('blur'));
a.buttons[9].pressed=true;
assert.equal(poll().press.size,0,'no pause on refocus');
console.log('Standard gamepad input, stick hysteresis, hotplug, focus and fallback passed');
