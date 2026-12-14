// Reuse the same controls, focus and validation as keyboard and touch.
export function controllerMenu(mode,press,planner){
  const el=id=>document.getElementById(id);
  const click=id=>el(id).click();
  const accept=press.has(0),cancel=press.has(1),menu=press.has(9);
  const dx=Number(press.has(15))-Number(press.has(14));
  const dy=Number(press.has(13))-Number(press.has(12));
  let rows,initial;
  const about=el('credits');
  if(about.open){
    if(cancel||menu)return about.close();
    if(dx)return about.scrollBy(0,dx*about.clientHeight*.65);
    rows=[...about.querySelectorAll('button,summary,details[open] a')];
  }else if(mode==='map'){
    if(menu)return click('start');
    if(press.has(2)||accept&&el('details').hidden&&document.activeElement===el('mapToggle')){
      click('mapToggle');
      return el('mapToggle').focus();
    }
    if(!el('details').hidden){
      if(cancel)return click('mapToggle');
      if(accept){
        planner.pickCenter();
        if(!el('start').disabled){click('mapToggle');el('start').focus()}
      }else planner.pan(dx,dy,Number(press.has(5))-Number(press.has(4)));
      return;
    }
    rows=[document.querySelector('#sports [aria-pressed=true]'),document.querySelector('#jackets :checked'),
      el('mapToggle'),el('hour'),el('start'),el('creditsButton'),el('makeMountain')].filter(b=>!b.disabled);
    initial=el('start').disabled?el('mapToggle'):el('start');
  }else if(mode==='route'){
    if(menu||cancel||press.has(2))return click('continueRun');
    rows=[el('continueRun'),el('newRun')];
  }else if(mode==='paused'||mode==='end'){
    if(press.has(3))return click('retry');
    if(cancel||menu)return click(mode==='paused'?'resume':'backToStart');
    rows=[el('retry'),el('backToStart')];
    if(mode==='paused')rows.unshift(el('resume'));
  }else return;
  const current=rows.includes(document.activeElement)?document.activeElement:initial??rows[0];
  const step=dy||(mode==='map'?0:dx);
  if(step)return rows[(rows.indexOf(current)+step+rows.length)%rows.length].focus();
  current.focus();
  if(accept){
    current.click();
    if(about.open&&current.matches('summary'))current.scrollIntoView({block:'start'});
    return;
  }
  if(!dx)return;
  if(current===el('hour')){
    current.stepUp(dx);
    current.dispatchEvent(new Event('input'));
  }else if(current.matches('#sports button,#jackets input')){
    const options=[...current.parentElement.querySelectorAll('button,input')];
    const next=options[(options.indexOf(current)+dx+options.length)%options.length];
    next.focus();next.click();
  }
}
