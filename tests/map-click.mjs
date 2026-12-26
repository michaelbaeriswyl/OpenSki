import assert from 'node:assert/strict';

// Use the rendered terrain overlay, including Leaflet pan and zoom, to
// exercise the same click or tap as a player. No access to game state.
export async function pickOnMap(page,{x,z},touch=false){
  if(await page.isVisible('#mountainMap'))await page.click('#show2d');
  const map=page.locator('#map');
  await map.waitFor();
  await page.waitForFunction(()=>document.querySelector('#map .leaflet-image-layer')?.width>0);
  const frame=await map.boundingBox();
  const tile=await page.locator('#map .leaflet-image-layer').boundingBox();
  const px=tile.x+x*tile.width/6000,py=tile.y+z*tile.height/6000;
  assert.ok(px>=frame.x&&px<=frame.x+frame.width&&py>=frame.y&&py<=frame.y+frame.height,'target outside the map');
  if(touch)await page.touchscreen.tap(px,py);
  else await page.mouse.click(px,py);
}
