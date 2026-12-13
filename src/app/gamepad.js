// Standard gamepads only. A slot number is enough to debounce each device.
function axis(value){
  return Number.isFinite(value)?Math.max(-1,Math.min(1,value)):0;
}

function read(pad,previous){
  const held=new Set(),press=new Set();
  for(let i=0;i<=16;i++){
    const button=pad.buttons?.[i];
    const trigger=(i===6||i===7)&&Number.isFinite(button?.value);
    if(trigger ? button.value>.16 : button?.pressed||button?.value>.5)held.add(i);
  }
  const x=axis(pad.axes?.[0]),y=axis(pad.axes?.[1]);
  const left=held.has(14),right=held.has(15);
  const turn=left||right?Number(right)-Number(left):
    Math.abs(x)<=.16?0:Math.sign(x)*(Math.abs(x)-.16)/.84;
  // A second, lower release threshold keeps stick jitter from repeating
  // menu actions. A held direction and its D-pad button count as one.
  function direction(i,value){
    if(value>=(previous?.has(i) ? .35 : .55))held.add(i);
  }
  if(!held.has(12)&&!held.has(13)){direction(12,-y);direction(13,y)}
  if(!left&&!right){direction(14,-x);direction(15,x)}
  // A controller can first appear while a button is held. Seed its latch
  // without letting that same press start, pause or restart a run.
  if(previous)for(const i of held)if(!previous.has(i))press.add(i);
  const tuck=held.has(7)||held.has(12),brake=held.has(6)||held.has(13);
  return {held,input:{turn,tuck,brake,action:held.has(0),press,active:held.size>0||turn!==0}};
}

export function gamepad(){
  let selected=-1;
  const latches=[];
  function reset(){
    selected=-1;latches.length=0;
    return null;
  }
  // Hidden tabs can stop receiving animation frames before the next poll.
  globalThis.addEventListener?.('blur',reset);
  globalThis.document?.addEventListener?.('visibilitychange',reset);
  globalThis.addEventListener?.('gamepaddisconnected',e=>{delete latches[e.gamepad.index]});
  return function poll(){
    const doc=globalThis.document;
    if(doc?.hidden||doc?.hasFocus?.()===false)return reset();
    let pads;
    try{pads=globalThis.navigator?.getGamepads?.()}
    catch{return reset()} // Blocked by browser permissions policy.
    if(!pads?.length)return reset();
    // Signal loss of the controlling device even when a spare is connected.
    if(selected>=0&&(!latches[selected]||!pads[selected]||pads[selected].connected===false||
        pads[selected].mapping!=='standard'))return reset();
    latches.length=pads.length;
    let best=-1,result=null;
    for(let i=0;i<pads.length;i++){
      const pad=pads[i];
      if(!pad||pad.connected===false||pad.mapping!=='standard'){
        delete latches[i];continue;
      }
      // Update every latch, even while another pad controls the rider.
      const {held,input}=read(pad,latches[i]);
      latches[i]=held;
      if(!result||(input.active&&!result.active)||(i===selected&&input.active===result.active)){
        best=i;result=input;
      }
    }
    selected=best;
    return result;
  };
}
