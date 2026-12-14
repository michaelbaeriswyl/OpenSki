// Use the live finger list on phones. A missed release must not survive the
// next touch, even when another thumb stays down on Push or Brake.
export function touchControls(pad,inputs,playing){
  const buttons=[...pad.querySelectorAll('[data-key]')];
  const contacts=new Map();
  const clearTaps=hudTaps(pad.closest('#hud'),playing);
  function change(id,button,time,slide=false){
    const contact=contacts.get(id);
    const old=contact.button;
    if(old===button)return;
    contact.button=button;
    if(old){
      inputs.pointer(old.dataset.key,id,false,time);
      if(![...contacts.values()].some(c=>c.button===old))old.removeAttribute('data-held');
    }
    if(button){
      inputs.pointer(button.dataset.key,id,true,time,slide);
      button.setAttribute('data-held','');
    }
  }
  function release(id,time){
    if(!contacts.has(id))return;
    change(id,null,time);
    contacts.delete(id);
  }
  function start(id,target,time){
    release(id,time);
    const button=target.closest('[data-key]');
    if(!button||!pad.contains(button)||button.disabled)return;
    const key=button.dataset.key;
    // Never trigger a jump or finish a flight just by sliding a thumb.
    const pair={KeyA:'KeyD',KeyD:'KeyA',KeyW:'KeyS',KeyS:'KeyW'}[key];
    const other=buttons.find(b=>b.dataset.key===pair);
    contacts.set(id,{button:null,choices:other?[button,other]:[button]});
    change(id,button,time);
  }
  function move(id,x,y,time){
    const contact=contacts.get(id);
    if(!contact)return;
    const inside=(button,margin)=>{
      if(button.disabled)return false;
      const r=button.getBoundingClientRect();
      return x>=r.left-margin&&x<=r.right+margin&&y>=r.top-margin&&y<=r.bottom+margin;
    };
    // Keep a little tolerance for thumb drift in a gap. Landing on the
    // adjacent control wins immediately, even inside that tolerance.
    const next=contact.choices.find(b=>inside(b,0));
    if(!next&&contact.button&&inside(contact.button,12))return;
    change(id,next??null,time,true);
  }
  function reconcile(e){
    if(!contacts.size)return;
    const live=new Set(Array.from(e.touches,t=>t.identifier));
    // A new touch can reuse a lost finger's ID, even outside the pad.
    if(e.type==='touchstart')for(const t of e.changedTouches)live.delete(t.identifier);
    for(const id of contacts.keys())if(typeof id==='number'&&!live.has(id))release(id,e.timeStamp);
  }
  for(const type of ['touchstart','touchmove','touchend','touchcancel']){
    window.addEventListener(type,reconcile,{capture:true,passive:true});
  }
  pad.addEventListener('touchstart',e=>{
    if(!playing())return;
    if(e.cancelable)e.preventDefault();
    for(const t of e.changedTouches)start(t.identifier,t.target,e.timeStamp);
  },{passive:false});
  pad.addEventListener('touchmove',e=>{
    for(const t of e.changedTouches)move(t.identifier,t.clientX,t.clientY,e.timeStamp);
  },{passive:true});

  // A touch can produce both event streams. Only mouse, pen and browsers
  // without Touch Events need the pointer path.
  const pointer=e=>'p'+e.pointerId;
  pad.addEventListener('pointerdown',e=>{
    if(!playing()||e.button!==0||(e.pointerType==='touch'&&('ontouchstart' in window||window.TouchEvent)))return;
    e.preventDefault();
    start(pointer(e),e.target,e.timeStamp);
    if(contacts.has(pointer(e))&&!e.target.hasPointerCapture(e.pointerId)){
      try{e.target.setPointerCapture(e.pointerId)}
      catch{release(pointer(e),e.timeStamp)}
    }
  });
  window.addEventListener('pointermove',e=>{
    if(!contacts.size)return;
    if(!e.buttons)release(pointer(e),e.timeStamp);
    else move(pointer(e),e.clientX,e.clientY,e.timeStamp);
  });
  for(const type of ['pointerup','pointercancel','lostpointercapture']){
    window.addEventListener(type,e=>release(pointer(e),e.timeStamp),true);
  }
  for(const type of ['selectstart','contextmenu']){
    document.addEventListener(type,e=>{if(playing())e.preventDefault()},true);
  }
  // Called alongside inputs.reset() on pause, restart and mode changes.
  return ()=>{
    clearTaps();
    contacts.clear();
    for(const b of buttons)b.removeAttribute('data-held');
  };
}

// A second thumb gets touch events but may never get a click. Own only
// those taps, suppressing the browser click before dispatching our own.
function hudTaps(hud,playing){
  const taps=new Map();
  hud.addEventListener('touchstart',e=>{
    for(const t of e.changedTouches){
      taps.delete(t.identifier);
      if(e.touches.length<2||!playing())continue;
      const button=t.target.closest('#tools button,#miniButton');
      if(!button||button.disabled)continue;
      if(e.cancelable)e.preventDefault();
      taps.set(t.identifier,{button,x:t.clientX,y:t.clientY});
    }
  },{passive:false});
  function update(e){
    if(!taps.size)return;
    for(const t of e.changedTouches){
      const tap=taps.get(t.identifier);
      if(!tap)continue;
      const {button,x,y}=tap;
      const inside=e.type!=='touchcancel'&&Math.hypot(t.clientX-x,t.clientY-y)<=12&&
        button.contains(document.elementFromPoint(t.clientX,t.clientY));
      if(inside&&e.type==='touchmove')continue;
      taps.delete(t.identifier);
      if(inside&&playing())button.click();
    }
  }
  for(const type of ['touchmove','touchend','touchcancel']){
    hud.addEventListener(type,update,{passive:true});
  }
  return ()=>taps.clear();
}
