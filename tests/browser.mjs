import {readPack} from '../tools/pack.mjs';
import {pickOnMap} from '../tests/map-click.mjs';
import {checkHudLayout} from './hud.mjs';
import {chromium} from 'playwright';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';

const starts=readPack('schwarzsee').starts;
const point=name=>starts.find(d=>d.name===name);
const browser=await chromium.launch({channel:'chromium',args:['--use-angle=metal','--enable-unsafe-swiftshader']});
try{
  const p=await browser.newPage({viewport:{width:1230,height:740},hasTouch:true});
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  p.on('request',r=>{if(!r.url().startsWith('file:'))errors.push(r.url())});
  p.setDefaultTimeout(15000);
  const expectMode=async mode=>await p.waitForSelector('body[data-mode='+mode+']',{state:'attached'});
  const shot=async n=>{if(process.env.SCREENSHOTS)await p.screenshot({path:'kaiseregg-'+n+'.jpg',quality:92})};
  // Simulate a missing release before any game listener sees it.
  await p.addInitScript(()=>{
    for(const type of ['pointerup','lostpointercapture','pointercancel','touchend','touchcancel']){
      window.addEventListener(type,e=>{if(window.dropRelease)e.stopImmediatePropagation()},true);
    }
  });
  await p.goto(pathToFileURL('dist/index.html').href);
  await expectMode('map');await shot('start');
  assert.equal(await p.innerText('h1'),'OpenSki');
  await p.getByRole('button',{name:'Build your own',exact:true}).click();
  assert.ok(await p.locator('#creator[open] > summary:focus').isVisible());
  assert.ok((await p.innerText('#creator')).includes('Test Ridge'));
  await p.keyboard.press('Escape');
  assert.ok(await p.isHidden('#credits'));
  assert.equal(await p.locator('.brand i').count(),0);
  assert.equal(await p.locator('#result .brand svg circle').count(),1);
  await p.waitForSelector('#mountain.live');
  assert.equal(await p.evaluate(()=>getComputedStyle(document.body).backgroundImage.includes('url(')),false,
    'The live summit should be the only mountain backdrop');
  assert.equal(await p.innerText('.region strong'),'Schwarzsee, Switzerland');
  assert.ok(!await p.isVisible('#map')&&await p.isVisible('#mapToggle'));
  assert.equal(await p.locator('#preview,#previewBar,#drop').count(),0);
  assert.equal(await p.locator('#planner #starts').count(),0);
  await p.waitForSelector('#mapToggle:enabled');
  assert.equal(await p.innerText('#mapToggle'),'Ride Solo');
  assert.equal(await p.locator('#piste,#runPicker,#places,#routes,#areaRow,#draw,#reset').count(),0);
  assert.equal(await p.textContent('#compass'),'284°');
  assert.equal(await p.textContent('#elev'),'1,747 m');
  const hour=p.getByRole('slider',{name:'Time of day'});
  async function checkTime(value,label){
    assert.equal(await hour.inputValue(),value);
    assert.equal(await hour.getAttribute('aria-valuetext'),label);
    assert.equal(await p.innerText('#timeLabel'),label);
  }
  await checkTime('13','13:00');
  await hour.press('Home');await checkTime('6','06:00');
  await hour.press('End');await checkTime('18','18:00');
  await hour.press('ArrowLeft');await checkTime('17.5','17:30');
  for(let i=0;i<3;i++)await hour.press('ArrowLeft');
  await checkTime('16','16:00');
  await p.getByRole('button',{name:'About OpenSki'}).click();await shot('credits');
  assert.equal(await p.locator('#credits').evaluate(e=>e.scrollTop),0);
  assert.equal(await p.locator('#credits details[open]').count(),0);
  const about=await p.innerText('#credits');
  for(const text of ['Ride your mountain.', 'Ski, snowboard, paraglide or speed fly.', '©swisstopo', '© OpenStreetMap contributors', 'Never use this map for navigation or safety decisions.'])
    assert.ok(about.includes(text),text);
  await p.click('#mapSources summary');
  for(const id of ['pisteData','roadData'])assert.ok(await p.isVisible('#'+id));
  for(const name of ['swissALTI3D','DHM25','swissSURFACE3D Raster','swissBUILDINGS3D','Winter sports railways','OpenStreetMap contributors']){
    assert.ok((await p.innerText('#credits')).includes(name));
  }
  await p.click('#licenses summary');
  for(const text of ['©swisstopo','OpenSki contributors','three.js authors','CloudMade'])
    assert.ok((await p.innerText('#credits')).includes(text));
  await p.click('#credits button');await expectMode('map');
  async function checkCoverage(){
    assert.ok(await p.locator('h2#runLabel').evaluate(title=>{
      const box=title.getBoundingClientRect(),style=getComputedStyle(title);
      const map=document.querySelector('#map').getBoundingClientRect();
      return box.height>0&&(box.bottom<=map.top||box.left>=map.right)&&
        box.top>=0&&title.scrollWidth<=title.clientWidth+1&&parseFloat(style.fontSize)>=15&&
        Number(style.fontWeight)>=600;
    }),'prominent instruction above or beside the start map');
    const frame=await p.locator('#map').boundingBox();
    const image=await p.locator('#map .leaflet-image-layer').boundingBox();
    // Leaflet rounds projected corners to whole CSS pixels.
    assert.ok(image.x<=frame.x+.5&&image.y<=frame.y+.5&&
      image.x+image.width>=frame.x+frame.width-.5&&
      image.y+image.height>=frame.y+frame.height-.5,
      'Terrain does not fill map '+JSON.stringify({frame,image}));
  }
  await p.click('#mapToggle');await p.click('#show2d');await shot('map');
  assert.ok(await p.isHidden('#planner')&&await p.isVisible('#map'));
  assert.equal(await p.innerText('#start'),'Ride from the top lift');
  await p.click('#mapBack');
  assert.ok(!await p.isVisible('#map')&&await p.isVisible('#mapToggle'));
  await p.click('#mapToggle');await p.click('#show2d');
  for(const [width,height] of [[1425,831],[544,800],[650,750],[750,920],[650,850],[740,920],[390,815],[844,390],[320,568],[740,920],[1230,740]]){
    await p.setViewportSize({width,height});
    await p.waitForTimeout(400); // Let any animated Leaflet pan finish.
    await p.waitForFunction(()=>{
      const pin=document.querySelector('.pin').getBoundingClientRect();
      const action=document.querySelector('#start').getBoundingClientRect();
      const map=document.querySelector('#map').getBoundingClientRect();
      const side=document.querySelector('#details').getBoundingClientRect();
      return pin.x>map.x&&pin.right<map.right&&pin.top>map.top&&pin.bottom<map.bottom&&
        side.top>=0&&action.bottom<=innerHeight&&action.right<=innerWidth&&
        (map.bottom<=action.top||map.right<=action.left);
    },null,{timeout:2500});
    await checkCoverage();
    if(width===1425){
      await shot('wide');
      await p.click('.leaflet-control-zoom-in');
      // The taller map can fit the whole run above minimum zoom.
      for(let i=0;i<6&&!await p.isDisabled('.leaflet-control-zoom-out');i++)
        await p.click('.leaflet-control-zoom-out');
      assert.ok(await p.isDisabled('.leaflet-control-zoom-out'));
      const a=await p.locator('#map').boundingBox();
      await p.mouse.move(a.x+a.width*.2,a.y+45);
      await p.mouse.down();
      await p.mouse.move(a.x+a.width*.9,a.y+a.height-30,{steps:12});
      await p.mouse.up();
      await p.waitForTimeout(400);
      await checkCoverage();
      for(const fraction of [.02,.98]){
        const x=a.x+fraction*a.width;
        await p.mouse.click(x,a.y+a.height*.5);
        const pin=await p.locator('.pin').boundingBox();
        assert.ok(Math.abs(pin.x+pin.width/2-x)<2,'edge pin shifted');
      }
      await p.click('#mapBack');await p.click('#mapToggle');await p.click('#show2d');
      await pickOnMap(p,point('Top lift'));
      await checkCoverage();
    }
    if(width===844||width===320){
      for(const name of ['Village','Summit','Lake view','Top lift']){
        await pickOnMap(p,point(name));
        await checkCoverage();
        assert.ok(await p.evaluate(()=>{
          const map=document.querySelector('#map').getBoundingClientRect();
          const pin=document.querySelector('.pin').getBoundingClientRect();
          return pin.top>=map.top&&pin.bottom<=map.bottom&&pin.left>=map.left&&pin.right<=map.right;
        }),name+' clipped by compact map');
      }
    }
    if([320,390,844,740].includes(width))await shot('map-'+width);
  }
  const lake=await p.locator('.label.lake div').boundingBox();
  await p.mouse.click(lake.x+lake.width/2,lake.y);assert.ok(await p.isEnabled('#start'));
  const picked=await p.innerText('#elev');
  assert.match(picked,/^[0-9,]+ m$/);
  assert.equal(await p.innerText('#start'),'Ride from '+picked);
  assert.doesNotMatch(await p.textContent('#setup'),/map pin/i);
  for(const sport of ['flight','board','ski']){
    await p.click('#mapBack');
    await p.click('[data-sport='+sport+']');
    await p.click('#mapToggle');await p.click('#show2d');
    assert.ok(await p.isEnabled('#start'));
  }
  await pickOnMap(p,point('Summit'));
  assert.equal(await p.innerText('#elev'),'2,185 m');
  assert.equal(await p.innerText('#pinName'),'Summit\n'+await p.innerText('#elev'));
  await p.click('#start');await expectMode('ski');await shot('summit');
  await p.setViewportSize({width:1100,height:750});
  await p.waitForFunction(()=>document.querySelector('#mountain').width===1100);
  await p.setViewportSize({width:1230,height:740});
  await p.waitForFunction(()=>document.querySelector('#mountain').width===1230);
  await p.keyboard.press('Escape');await expectMode('paused');
  assert.equal(await p.locator('#summary dd').first().innerText(),'16:00');
  await shot('pause');
  async function checkPause(){
    assert.match(await p.innerText('#summary'),/Top speed\s*\d+ km\/h/i);
    assert.equal(await p.locator('#result kbd').count(),0,'shortcuts in pause dialog');
    const buttons=p.locator('#result button:visible');
    assert.deepEqual(await buttons.allTextContents(),['Resume','Restart','Back to start']);
    const [resume,retry,home]=await buttons.evaluateAll(nodes=>nodes.map(el=>el.getBoundingClientRect().toJSON()));
    assert.ok(resume.bottom<retry.top&&retry.top===home.top&&retry.right<home.left,'pause action rows');
    assert.ok(resume.left===retry.left&&resume.right===home.right&&home.height>=44,'pause action bounds');
  }
  await checkPause();
  await p.keyboard.press('KeyM');await expectMode('paused');
  await p.focus('#backToStart');await p.keyboard.press('Space');await expectMode('map');
  assert.equal(await p.getAttribute('#mapToggle','aria-expanded'),'false');
  assert.equal(await p.innerText('#pinName'),'Summit\n'+await p.innerText('#elev'));
  await p.click('#mapToggle');await p.click('#show2d');
  await pickOnMap(p,point('Top lift'));
  assert.equal(await p.innerText('#compass'),'284°');
  assert.equal(await p.innerText('#elev'),'1,747 m');
  await p.click('#start');await shot('lift');await expectMode('ski');
  await p.keyboard.press('KeyR');await expectMode('ski');
  await p.keyboard.press('Escape');await expectMode('paused');
  await p.click('#resume');await expectMode('ski');await p.keyboard.press('KeyM');
  await expectMode('route');
  assert.equal(await p.innerText('#newRun'),'Back to start');
  await p.click('#newRun');await expectMode('map');
  assert.equal(await p.getAttribute('#mapToggle','aria-expanded'),'false');
  await p.click('#mapToggle');await p.click('#show2d');await checkCoverage();
  const field=await p.locator('#map').boundingBox();
  await p.mouse.click(field.x+field.width*.6,field.y+field.height*.64);assert.notEqual(await p.innerText('#elev'),'1,747 m');
  await pickOnMap(p,point('Top lift'));
  await p.locator('#start').press('Enter');await expectMode('ski');
  await p.keyboard.down('KeyW');
  await p.waitForFunction(()=>parseInt(document.querySelector('#length').innerText)>16);
  await p.keyboard.up('KeyW');await p.keyboard.press('Space');
  await p.keyboard.down('ArrowLeft');await p.waitForTimeout(410);await p.keyboard.up('ArrowLeft');
  await shot('ski');
  await p.click('#miniButton');await expectMode('route');
  assert.equal(await p.locator('#map path.lastRide').count(),0);
  assert.equal(await p.locator('#map path[stroke="#db381b"]:not([stroke-dasharray])').count(),1);
  await p.click('#newRun');await expectMode('map');
  assert.equal(await p.getAttribute('#mapToggle','aria-expanded'),'false');
  await p.click('#mapToggle');await p.click('#show2d');
  assert.match(await p.innerText('#hint'),/dashed orange line shows your last ride/);
  // A short run can round to a horizontal stroke at overview zoom.
  // Its SVG bounding box has zero height even though it paints.
  await p.waitForFunction(()=>{
    const path=document.querySelector('#map path.lastRide');
    return path?.getTotalLength()>0&&path.checkVisibility()&&getComputedStyle(path).strokeWidth!=='0px';
  });
  const previous=p.locator('#map path.lastRide');
  assert.equal(await previous.getAttribute('stroke'),'#ed8100');
  assert.equal(await previous.getAttribute('stroke-dasharray'),'6 7');
  assert.ok(await p.locator('#map path[stroke="#ce301f"]:not([stroke-dasharray])').count()>0);
  assert.ok(await p.locator('#map path[stroke]').count()>10);
  await p.locator('#map').press('Enter');
  assert.match(await p.innerText('#start'),/ m$/);
  await pickOnMap(p,point('Top lift'));
  await checkCoverage();
  await shot('piste');
  await p.click('#mapBack');
  assert.equal(await p.locator('#jackets input:checked').inputValue(),'Ember');
  await p.check('#jackets [value=Lagoon]');
  await hour.press('ArrowLeft');
  for(const sport of ['board','flight','speed','ski']){
    await p.click('[data-sport='+sport+']');
    await p.click('#mapToggle');await p.click('#show2d');
    assert.equal(await p.innerText('#runLabel'),sport==='flight'?'Choose your launch':'Choose your start');
    assert.equal(await p.locator('#airRow,#breeze').count(),0);
    assert.equal(await p.locator('#jackets input:checked').inputValue(),'Lagoon');
    assert.equal(await p.getAttribute('[data-sport='+sport+']','aria-pressed'),'true');
    await p.click('#start');await expectMode('ski');
    await checkHudLayout(p);
    assert.equal(await p.inputValue('#hour'),'15.5');
    await shot(sport+'-start');
    await expectMode('ski');
    assert.equal(await p.innerText('[data-key=Space]'),sport==='flight'?'Descend':'Jump');
    const drive={board:'Pump',flight:'Speed',speed:'Boost',ski:'Push'}[sport];
    assert.equal(await p.textContent('[data-key=KeyW]'),drive);
    assert.equal(await p.textContent('#help span:nth-child(2)'),'W '+drive);
    if(sport==='flight'){
      assert.equal(await p.textContent('#measure'),'Clearance');
      assert.ok(parseInt(await p.textContent('#down'))>40);
    }
    if(sport==='speed'){
      assert.equal(parseInt(await p.innerText('#length')),0);
      assert.equal(await p.textContent('#help span:nth-child(3)'),'S Brake');
    }
    await p.keyboard.down('KeyW');
    await p.waitForFunction(()=>parseInt(document.querySelector('#length').innerText)>5);
    if(sport==='speed'){
      assert.equal(await p.textContent('[data-key=KeyW]'),'Tuck');
      await p.waitForFunction(()=>parseInt(document.querySelector('#length').innerText)>7);
      await p.keyboard.down('Space');
      await p.waitForFunction(()=>document.querySelector('[data-key=KeyS]').textContent==='Flare');
      assert.deepEqual(await p.locator('#help span').allTextContents(),
        ['A / D Bank','W Dive','S Flare','Space Descend','R Restart','Esc Pause']);
      assert.equal(await p.textContent('[data-key=KeyW]'),'Dive');
      assert.ok(await p.isEnabled('[data-key=Space]'));
      assert.equal(await p.textContent('[data-key=Space]'),'Descend');
      await p.keyboard.up('Space');
      await p.keyboard.up('KeyW');
      await p.keyboard.press('KeyR');
      await p.keyboard.down('KeyW');
      await p.waitForFunction(()=>parseInt(document.querySelector('#length').innerText)>6);
      await p.keyboard.up('KeyW');
      await p.keyboard.down('KeyS');
      await expectMode('end');
      assert.equal(await p.innerText('#title'),'Wing collapsed');
      await p.keyboard.up('KeyS');
      await p.click('#retry');await expectMode('ski');
      assert.equal(await p.textContent('[data-key=KeyW]'),'Boost');
    }
    await p.keyboard.up('KeyW');
    await p.keyboard.press('KeyR');await expectMode('ski');
    await p.keyboard.press('Escape');await expectMode('paused');
    await checkPause();
    assert.equal(await p.locator('#summary dd').first().innerText(),'15:30');
    assert.ok((await p.innerText('#summary')).toLowerCase().includes({board:'ridden',ski:'skied',flight:'flown',speed:'distance'}[sport]));
    await p.click('#resume');await p.click('#openRoute');await p.click('#newRun');await expectMode('map');
  }
  await p.click('#mapToggle');await p.click('#show2d');await pickOnMap(p,point('Village'));
  await p.click('#start');await expectMode('ski');await shot('village');
  await p.click('#openRoute');await p.click('#newRun');
  await p.setViewportSize({width:390,height:815});await shot('mobile-start');
  await hour.tap();await checkTime('12','12:00');
  await p.tap('#jackets [value=Berry]');
  assert.equal(await p.locator('#jackets input:checked').inputValue(),'Berry');
  await p.tap('#mapToggle');await pickOnMap(p,point('Lake view'),true);await p.tap('#mapBack');
  assert.equal(await p.innerText('#pinName'),'Lake view\n'+await p.innerText('#elev'));await shot('mobile');
  await p.tap('#mapToggle');await p.tap('#start');
  assert.equal(await p.inputValue('#hour'),'12');
  await expectMode('ski');
  // Hold beyond the long-press threshold, release, then steer the other way.
  const touch=await p.context().newCDPSession(p);
  for(const key of ['KeyA','KeyD']){
    const control=p.locator('#touch [data-key='+key+']');
    const {x,y,width,height}=await control.boundingBox();
    const before=await p.locator('#miniButton').evaluate(b=>parseInt(b.ariaDescription.split(' ')[1]));
    await control.evaluate(button=>button.addEventListener('pointerdown',event=>{
      button.dataset.testPointer=event.pointerId;
    },{once:true}));
    await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:x+width/2,y:y+height/2}]});
    await p.waitForTimeout(850);
    assert.ok(await control.evaluate(button=>{
      const style=getComputedStyle(button);
      return style.userSelect==='none'&&style.touchAction==='none'&&window.getSelection().isCollapsed&&
        ['selectstart','contextmenu'].every(type=>!button.dispatchEvent(new Event(type,{bubbles:true,cancelable:true})));
    }));
    await p.waitForFunction(({before,direction})=>{
      const now=parseInt(document.querySelector('#miniButton').ariaDescription.split(' ')[1]);
      return direction*((now-before+540)%360-180)>2;
    },{before,direction:key==='KeyA'?-1:1},{timeout:3000});
    assert.ok(await control.evaluate(button=>button.hasPointerCapture(Number(button.dataset.testPointer))));
    if(key==='KeyA')await p.evaluate(()=>{window.dropRelease=true});
    await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await p.evaluate(()=>{window.dropRelease=false});
    assert.equal(await p.locator('#touch [data-held]').count(),key==='KeyA'?1:0);
    assert.ok(await control.evaluate(button=>!button.hasPointerCapture(Number(button.dataset.testPointer))));
  }
  await touch.detach();
  await p.tap('#pause');await shot('mobile-pause');
  await checkPause();
  assert.ok(await p.locator('#result').evaluate(el=>el.scrollWidth===el.clientWidth));
  await p.tap('#backToStart');await expectMode('map');
  assert.equal(await p.getAttribute('#mapToggle','aria-expanded'),'false');
  assert.equal(await p.innerText('#pinName'),'Lake view\n'+await p.innerText('#elev'));
  await p.tap('#mapToggle');await p.tap('#start');await expectMode('ski');
  await p.tap('#pause');await p.tap('#resume');
  await p.tap('#miniButton');await expectMode('route');
  await p.tap('#continueRun');await expectMode('ski');
  await p.tap('[data-key=Space]');await p.tap('#openRoute');
  assert.equal(await p.innerText('#newRun'),'Back to start');
  await p.tap('#newRun');await expectMode('map');
  assert.equal(await p.getAttribute('#mapToggle','aria-expanded'),'false');
  for(const width of [320,360,390]){
    await p.setViewportSize({width,height:815});
    assert.ok(await p.locator('#sports').evaluate(el=>el.scrollWidth<=el.clientWidth&&
      [...el.children].every(btn=>btn.scrollWidth<=btn.clientWidth)), 'Sport row overflow at '+width);
  }
  for(const sport of ['flight','speed','board']){
    await p.tap('[data-sport='+sport+']');await p.tap('#mapToggle');await p.tap('#start');await expectMode('ski');
    if(sport==='speed'){
      await p.tap('[data-key=KeyW]');
      await p.waitForFunction(()=>parseInt(document.querySelector('#length').innerText)>1);
    }
    await p.tap('[data-key=Space]');await shot('mobile-'+sport);
    await p.tap('#openRoute');await p.tap('#newRun');await expectMode('map');
  }
  assert.deepEqual(errors,[]);
  console.log('Kaiseregg offline map, direct drops, time of day, starts, restart, route and touch passed');
}finally{await browser.close()}
