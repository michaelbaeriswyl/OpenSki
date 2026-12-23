import assert from 'node:assert/strict';

export async function checkHudLayout(page){
  const {width}=page.viewportSize();
  const tools=await page.locator('#tools').boundingBox();
  const map=await page.locator('#miniButton').boundingBox();
  assert.ok(tools&&tools.x>=0&&tools.x<44&&tools.y>=0&&tools.y<44,'icons at top left');
  assert.ok(map&&map.y===tools.y&&map.x+map.width<=width&&map.x+map.width>width-44,'minimap at top right');
  assert.ok(tools.x+tools.width<map.x,'icons overlap minimap');
  assert.equal(await page.locator('#hud #speed').count(),0);
  assert.doesNotMatch(await page.innerText('#hud'),/km\/h/i);
  const readings=page.locator('#hud #readings');
  assert.equal(await readings.locator('#measure,#down').count(),2);
  assert.equal(await readings.evaluate(el=>getComputedStyle(el).clipPath),'inset(50%)','live readings are for screen readers only');
}

// Chromium omits click for a second thumb while a movement button is held.
export async function testHudTaps(page,send,left){
  await page.evaluate(()=>{
    window.actions=[];
    document.querySelector('#hud').addEventListener('click',e=>{
      const button=e.target.closest('#tools button,#miniButton');
      if(button)actions.push(button.id);
    });
  });
  const clicks=()=>page.evaluate(()=>actions.splice(0));
  async function press(id){
    const {x,y,width,height}=await page.locator('#'+id).boundingBox();
    const thumb={x:x+width/2,y:y+height/2,id:3};
    await send('touchStart',left);
    await send('touchStart',left,thumb);
    return thumb;
  }
  for(const id of ['pause','openRoute','miniButton','audio']){
    const thumb=await press(id);
    assert.deepEqual(await clicks(),[],'acted before release');
    await send('touchEnd',thumb);
    assert.deepEqual(await clicks(),[id],'second thumb on '+id);
    assert.equal(await page.evaluate(()=>sample().turn),-1,'lost steering');
    await send('touchEnd');
    await page.tap('#'+id);
    await page.click('#'+id);
    await page.press('#'+id,'Enter');
    assert.deepEqual(await clicks(),[id,id,id],'extra or missing tap, mouse or keyboard click');
  }
  // Releasing the movement button first still leaves one valid tap.
  await press('audio');
  await send('touchEnd',left);
  await send('touchEnd');
  assert.deepEqual(await clicks(),['audio'],'lifted steering thumb first');
  const map=await press('miniButton');
  await send('touchMove',left,{...map,x:map.x-80});
  await send('touchMove',left,map);
  await send('touchEnd');
  await press('pause');
  await send('touchCancel');
  await press('audio');
  await page.evaluate(()=>pause());
  await send('touchEnd');
  await page.evaluate(()=>document.body.dataset.mode='ski');
  assert.deepEqual(await clicks(),[],'dragged, cancelled or stale tap');
  console.log('HUD taps while steering, drags and cancellation passed');
}
