// Exercise the packaged game with a standard pad. Only the input device is
// mocked in the default run. Read flight clearance, direction and distance from the HUD.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright';

const browser=await chromium.launch({channel:'chromium',args:[process.platform==='darwin'?'--use-angle=metal':'--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try{
  const page=await browser.newPage({offline:true,viewport:{width:1040,height:680}});
  page.setDefaultTimeout(15000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  page.on('request',r=>{if(!r.url().startsWith('file:'))errors.push(r.url())});
  // CI uses software WebGL. Keep the scene, physics, HUD and browser input loop
  // running, but avoid rasterizing hundreds of full mountain frames in this test.
  // The separate site and launch tests always draw the real game.
  if(process.argv.includes('--input-only'))await page.addInitScript(()=>{
    const gl=WebGL2RenderingContext.prototype;
    for(const name of ['drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced']){
      gl[name]=()=>{};
    }
  });
  await page.addInitScript(()=>{
    window.pad={index:0,id:'Standard controller',mapping:'standard',connected:true,
      axes:[0,0,0,0],buttons:Array.from({length:17},()=>({value:0,pressed:false}))};
    window.polls=0;
    Object.defineProperty(navigator,'getGamepads',{value:()=>{
      window.polls++;
      return [window.pad.connected?window.pad:null];
    }});
  });
  // Wait for the game to read both edges. Holding a button for multiple
  // polls must not repeat menu choices or toggle pause a second time.
  async function set(buttons=[],axis=0){
    const target=await page.evaluate(({buttons,axis})=>{
      window.pad.axes[0]=axis;
      window.pad.buttons.forEach((b,i)=>{
        b.pressed=buttons.includes(i);b.value=Number(b.pressed);
      });
      return window.polls+2;
    },{buttons,axis});
    await page.waitForFunction(n=>window.polls>=n,target);
  }
  async function tap(button){await set([button]);await set()}
  const mode=name=>page.waitForSelector('body[data-mode='+name+']',{state:'attached'});
  const selection=()=>page.getAttribute('#sports [aria-pressed=true]','data-sport');
  const reading=selector=>page.evaluate(s=>parseInt(document.querySelector(s).textContent),selector);
  const clearance=async()=>await (await page.waitForFunction(()=>{
    if(parseInt(document.querySelector('#length').textContent)>=30)
      return parseInt(document.querySelector('#down').textContent);
  })).jsonValue();
  await page.goto(pathToFileURL('.build/openski.html').href);
  // Software WebGL can take longer to compile the first scene on a hosted runner.
  // Keep the shorter input timeout for the actual controller interactions.
  await page.locator('#mountain.live').waitFor({timeout:90000});
  await mode('map');await set();
  assert.equal(await page.getAttribute('body','data-controller'),null,'idle controller took over');
  assert.equal(await selection(),'ski');
  for(let i=0;i<3;i++)await tap(12);
  assert.notEqual(await page.getAttribute('body','data-controller'),null);
  for(let i=0;i<5;i++)await tap(13);
  await tap(0);assert.ok(await page.isVisible('#credits'));
  assert.ok(await page.isVisible('#creator[open] > summary:focus'));
  await tap(12);await tap(0);
  assert.ok(await page.isVisible('#mapSources[open] #pisteData'));
  await tap(13);assert.ok(await page.isVisible('#pisteData:focus'));
  assert.equal(await page.locator('#pisteData').evaluate(e=>getComputedStyle(e).outlineStyle),'solid');
  await tap(12);await tap(0);
  assert.ok(await page.isHidden('#roadData'));
  await tap(13);await tap(13);await tap(0);
  assert.ok(await page.isVisible('#licenses[open] pre'));
  await tap(1);
  assert.ok(await page.isHidden('#credits'));
  await tap(12);await tap(0);
  assert.equal(await page.locator('#credits details[open]').count(),0);
  await tap(0);assert.ok(await page.isHidden('#credits'));
  for(let i=0;i<4;i++)await tap(12);
  await tap(15);assert.equal(await selection(),'board');
  for(let i=0;i<3;i++)await tap(13);
  await tap(0);assert.ok(await page.isVisible('#mountainMap canvas'));
  await tap(0);await mode('ski');
  assert.equal(await page.textContent('#help span:nth-child(2)'),'RT Pump');
  await tap(9);await mode('paused');await tap(13);await tap(15);await tap(0);await mode('map');
  for(let i=0;i<3;i++)await tap(12);
  await tap(15);assert.equal(await selection(),'flight');
  await tap(15);assert.equal(await selection(),'speed');
  await tap(9);await tap(9);await mode('ski');
  assert.equal(await page.textContent('#help span:nth-child(2)'),'RT Boost');
  assert.equal(await page.textContent('#help span:nth-child(3)'),'LT Brake / pull up');
  assert.equal(await page.textContent('#help span:nth-child(4)'),'A / × Jump / descend');
  await set([7]);await page.waitForFunction(()=>parseInt(document.querySelector('#length').textContent)>5);await set();
  await tap(9);await mode('paused');await tap(13);await tap(15);await tap(0);await mode('map');
  for(let i=0;i<3;i++)await tap(12);
  await tap(14);assert.equal(await selection(),'flight');
  await tap(2);assert.ok(await page.isVisible('#mountainMap canvas'));
  await tap(2);assert.ok(!await page.isVisible('#mountainMap canvas'));
  await tap(9);await tap(9);await mode('ski');
  assert.ok(!await page.isVisible('#help'));
  assert.equal(await page.textContent('#measure'),'Clearance');
  await tap(9);await mode('paused');
  assert.equal(await page.locator('#result kbd').count(),0);
  assert.notEqual(await page.getAttribute('body','data-controller'),null);
  await tap(13);assert.ok(await page.isVisible('#retry:focus'));
  await tap(15);assert.ok(await page.isVisible('#backToStart:focus'));
  await tap(0);await mode('map');
  assert.equal(await page.getAttribute('#mapToggle','aria-expanded'),'false');
  assert.equal(await selection(),'flight');
  await tap(9);await tap(9);await mode('ski');
  await tap(9);await mode('paused');
  // Reverse directly from the direction held on Resume, with no neutral poll.
  await set([9],1);await mode('ski');
  const heading=await page.evaluate(()=>parseInt(document.querySelector('#miniButton').ariaDescription.split(' ')[1]));
  await set([],-1);
  await page.waitForFunction(h=>parseInt(document.querySelector('#miniButton').ariaDescription.split(' ')[1])<h-2,heading);
  await set();await tap(3);
  await tap(2);await mode('route');
  await tap(1);await mode('ski');

  // Let the wing settle, then average the whole-metre distance over two seconds.
  // Match frameClock's 120 ms cap when software rendering stalls a frame.
  const flightSpeed=()=>page.evaluate(async()=>{
    const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
    const distance=()=>parseInt(document.querySelector('#length').textContent);
    let last=await frame();
    async function advance(ms){
      let elapsed=0;
      while(elapsed<ms){
        const now=await frame();
        elapsed+=Math.min(120,now-last);
        last=now;
      }
      return elapsed;
    }
    await advance(1500);
    const start=distance(),elapsed=await advance(2000);
    return (distance()-start)*3600/elapsed;
  });
  await set([7]);
  assert.ok(await flightSpeed()>40,'RT speed bar did not accelerate above 40 km/h');
  await set([6]);
  const braked=await flightSpeed();
  assert.ok(braked>0&&braked<26,'LT did not slow flight below 26 km/h');
  await set([],.65);
  await page.waitForFunction(()=>parseInt(document.querySelector('#miniButton').ariaDescription.split(' ')[1])>290);
  await tap(3);assert.ok(await reading('#length')<10,'controller restart');
  // The launch slopes away underneath the pilot. Compare clearance at
  // the same distance on three flights, not with the initial altitude.
  const glide=await clearance();
  await tap(3);await set([0]);
  const pad=await clearance();
  assert.ok(pad<=glide-10,'held pad action did not descend');
  await page.evaluate(()=>{window.pad.connected=false});
  await mode('paused');
  assert.equal(await page.locator('#result kbd').count(),0);
  assert.equal(await page.getAttribute('body','data-controller'),null);
  await page.keyboard.press('Escape');await mode('ski');
  await page.keyboard.press('KeyR');
  assert.ok(await reading('#length')<10,'keyboard restart after disconnect');
  await page.keyboard.down('Space');
  const keyboard=await clearance();
  await page.keyboard.up('Space');
  assert.ok(keyboard<=glide-10&&Math.abs(pad-keyboard)<=2,'Space did not match held pad descent');
  await page.keyboard.press('Escape');await mode('paused');
  assert.deepEqual(errors,[]);
  console.log('Standard controller menu, map, flight, disconnect and keyboard passed. Clearance at 30 m',{glide,pad,keyboard});
}finally{await browser.close()}
