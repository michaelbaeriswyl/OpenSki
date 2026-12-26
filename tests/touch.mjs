import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildSync} from 'esbuild';
import {chromium,webkit} from 'playwright';
import {checkHudLayout,testHudTaps} from './hud.mjs';

// Run the real controls without a GPU or a mountain. Check the input sampled
// by physics, including cases where the browser never delivered a release.
const template=readFileSync('src/app/template.html','utf8');
const hud=template.slice(template.indexOf('<div id="hud">'),template.indexOf('<section id="result"'));
const script=buildSync({bundle:true,write:false,stdin:{resolveDir:process.cwd(),contents:`
  import {controls} from './src/app/controls.js';
  import {touchControls} from './src/app/touch.js';
  const inputs=controls();
  const clear=touchControls(document.querySelector('#touch'),inputs,()=>document.body.dataset.mode==='ski');
  window.sample=()=>inputs.sample(Infinity);
  window.pause=()=>{clear();inputs.reset();document.body.dataset.mode='paused'};
`}}).outputFiles[0].text;
const engine=process.argv.includes('--webkit')?webkit:chromium;
const browser=await engine.launch(engine===chromium?{channel:'chromium'}:{});
try{
  const page=await browser.newPage({isMobile:true,hasTouch:true,offline:true});
  await page.setContent(`<meta name="viewport" content="width=device-width,initial-scale=1">
    <body data-mode="ski"><canvas id="mountain"></canvas>${hud}<p>Copy this</p></body>`);
  await page.addStyleTag({path:'src/app/style.css'});
  await page.addScriptTag({content:script});
  for(const [width,height] of [[320,568],[390,844],[844,390]]){
    await page.setViewportSize({width,height});
    await page.evaluate(()=>document.body.dataset.mode='ski');
    await checkHudLayout(page);
    await page.evaluate(()=>{
      const check=(ok,label)=>{if(!ok)throw Error(label)};
      const canceled=(el,type)=>!el.dispatchEvent(new Event(type,{bubbles:true,cancelable:true}));
      for(const el of document.querySelectorAll('#mountain,#tools button,#miniButton,#touch button')){
        const style=getComputedStyle(el);
        check((style.userSelect||style.webkitUserSelect)==='none','selectable HUD');
        check(canceled(el,'selectstart')&&canceled(el,'contextmenu'),'unguarded long press');
      }
      const finger=(identifier,key)=>{
        const target=document.querySelector('[data-key='+key+']');
        const r=target.getBoundingClientRect(),clientX=r.x+r.width/2,clientY=r.y+r.height/2;
        check(document.elementFromPoint(clientX,clientY)===target,'unreachable '+key);
        return {identifier,target,clientX,clientY};
      };
      function send(type,changed,...touches){
        const e=new Event(type,{bubbles:true,cancelable:true});
        Object.assign(e,{changedTouches:[changed],touches});
        changed.target.dispatchEvent(e);
        if(type==='touchstart'&&changed.target.closest('#touch'))check(e.defaultPrevented,'native long press');
        return sample();
      }
      // A second thumb may get no browser click. Replay the touch sequence
      // in both engines and check that steering still belongs to the first.
      const left=finger(1,'KeyA');
      send('touchstart',left,left);
      for(const id of ['pause','openRoute','miniButton','audio']){
        const target=document.getElementById(id),r=target.getBoundingClientRect();
        const tap={identifier:2,target,clientX:r.x+r.width/2,clientY:r.y+r.height/2};
        let clicks=0;
        const count=()=>clicks++;
        target.addEventListener('click',count);
        send('touchstart',tap,left,tap);
        check(!clicks,'early '+id);
        check(send('touchend',tap,left).turn===-1&&clicks===1,'second thumb on '+id);
        send('touchstart',tap,left,tap);
        send('touchcancel',tap,left);
        check(clicks===1,'cancelled '+id);
        target.removeEventListener('click',count);
      }
      send('touchend',left);
      // Mix taps, slides, releases and cancellations. Generate the same
      // sequence on every run so a failure can be replayed by seed and step.
      let seed=innerWidth;
      const pick=n=>{
        seed=(Math.imul(1664525,seed)+1013904223)>>>0;
        return Math.floor(seed*n/4294967296);
      };
      const groups=[['KeyA','KeyD'],['KeyS','KeyW'],['Space']];
      const thumbs=new Map();
      for(let step=0;step<2500;step++){
        const id=pick(3);
        let thumb=thumbs.get(id),type;
        if(!thumb){
          const keys=groups[pick(groups.length)],key=keys[pick(keys.length)];
          thumb={keys,key,touch:finger(id,key)};
          thumbs.set(id,thumb);
          type='touchstart';
        }else if(pick(2)){
          const key=thumb.keys[pick(thumb.keys.length+1)];
          const dest=key?finger(id,key):{clientX:100,clientY:100};
          thumb.touch={...thumb.touch,clientX:dest.clientX,clientY:dest.clientY};
          thumb.key=key;
          type='touchmove';
        }else{
          thumbs.delete(id);
          type=pick(4)?'touchend':'touchcancel';
        }
        const active=[...thumbs.values()];
        send(type,thumb.touch,...active.map(t=>t.touch));
        // Wait out the eight-tick minimum duration of a brake tap.
        for(let i=0;i<8;i++)sample();
        const state=sample(),down=key=>active.some(t=>t.key===key);
        const turn=Number(down('KeyD'))-Number(down('KeyA'));
        check(state.turn===turn&&state.tuck===down('KeyW')&&state.brake===down('KeyS')&&
          state.descend===down('Space')&&!state.jump,'contact mismatch at '+innerWidth+' step '+step);
      }
      pause();
      document.body.dataset.mode='ski';
      const push=finger(0,'KeyW');
      for(const direction of [-1,1]){
        const a=finger(1,direction<0?'KeyA':'KeyD');
        const b=finger(2,direction<0?'KeyD':'KeyA');
        for(let i=0;i<50;i++){
          const other=i%2?[push]:[];
          if(other.length)send('touchstart',push,push);
          check(send('touchstart',a,a,...other).turn===direction,'initial turn');
          // Drop every release signal for a. Sometimes the next finger reuses its ID.
          const next={...b,identifier:i%4<2?a.identifier:b.identifier};
          const turn=send('touchstart',next,next,...other);
          check(turn.turn===-direction&&turn.tuck===!!other.length,'stuck opposite turn');
          const up=send(i%3?'touchend':'touchcancel',next,...other);
          check(!up.turn&&up.tuck===!!other.length,'turn after release');
          if(other.length)send('touchend',push);
        }
        // A lost release can leave an ID that the next touch reuses on snow.
        send('touchstart',push,push);
        check(send('touchstart',a,a,push).turn===direction,'turn with push');
        const snow={identifier:a.identifier,target:document.querySelector('#mountain')};
        const onSnow=send('touchstart',snow,snow,push);
        check(!onSnow.turn&&onSnow.tuck&&!a.target.hasAttribute('data-held'),'stuck turn on snow');
        send('touchend',snow,push);
        send('touchend',push);

        send('touchstart',a,a);
        const same={...a,identifier:3};
        send('touchstart',same,a,same);
        check(send('touchend',same,a).turn===direction,'lost second thumb');
        const across={...b,identifier:a.identifier,target:a.target};
        check(send('touchmove',across,across).turn===-direction,'slide to opposite');
        const away={...across,clientY:100};
        check(!send('touchmove',away,away).turn,'slide outside');
        send('touchend',away);
      }
      const brake=finger(4,'KeyS');
      check(send('touchstart',brake,brake).brake,'brake');
      for(let i=0;i<8;i++)sample();
      const slide={...push,target:brake.target,identifier:4};
      const go=send('touchmove',slide,slide);
      check(go.tuck&&!go.brake,'brake stuck on push');
      const jump={...finger(4,'Space'),target:brake.target};
      const off=send('touchmove',jump,jump);
      check(!off.jump&&!off.tuck,'accidental jump');
      send('touchend',jump);
      // Sliding back onto Space resumes descent without another jump.
      const space=finger(4,'Space'),outside={...space,clientY:100};
      const press=send('touchstart',space,space);
      check(press.jump&&press.descend,'initial jump');
      check(!send('touchmove',outside,outside).descend,'descend outside button');
      const back=send('touchmove',space,space);
      check(back.descend&&!back.jump,'repeated jump without lifting');
      check(!send('touchend',space).descend,'descend after release');
      check(send('touchstart',space,space).jump,'missed jump after lifting');
      send('touchend',space);
      send('touchstart',push,push);
      pause();
      check(!sample().tuck&&!document.querySelector('[data-held]'),'pause reset');
      const text=document.querySelector('p');
      check(!canceled(text,'selectstart')&&!canceled(text,'contextmenu'),'menu copy blocked');
    });
    console.log(engine.name(),width+'×'+height,'2,500 mixed inputs, 100 missed releases, multi-touch, slides and pause passed');
  }
  // Also check a browser-generated tap through the mobile event path.
  await page.evaluate(()=>document.body.dataset.mode='ski');
  await page.tap('[data-key=Space]');
  const tap=await page.evaluate(()=>sample());
  assert.ok(tap.jump&&!tap.descend,'tap must jump once and release');
  if(engine===chromium){
    const client=await page.context().newCDPSession(page);
    const point=async(key,id)=>{
      const {x,y,width,height}=await page.locator('[data-key='+key+']').boundingBox();
      return {x:x+width/2,y:y+height/2,id};
    };
    const send=(type,...touchPoints)=>client.send('Input.dispatchTouchEvent',{type,touchPoints});
    const push=await point('KeyW',1),left=await point('KeyA',2),right=await point('KeyD',2);
    await send('touchStart',push);
    await send('touchStart',push,left);
    await page.waitForTimeout(5000);
    const held=await page.evaluate(()=>({...sample(),selected:!getSelection().isCollapsed}));
    assert.ok(held.turn===-1&&held.tuck&&!held.selected,'interrupted hold');
    await send('touchMove',push,right);
    await page.waitForFunction(()=>sample().turn===1,null,{timeout:1500});
    await send('touchCancel');
    const idle=await page.evaluate(()=>sample());
    assert.ok(!idle.turn&&!idle.tuck,'stuck after cancellation');
    console.log('Five-second hold, slide and cancellation passed');
    await testHudTaps(page,send,left);
  }
}finally{await browser.close()}
