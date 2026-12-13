import {holdsSnow,loosePowder} from '../rendering/snow-contact.js';

export function sound(land){
  let ctx,volume,wind,edge,filter,edgeFilter,swish,swishFilter,enabled=true;
  function init(){
    if(ctx||!window.AudioContext)return;
    ctx=new AudioContext();volume=ctx.createGain();volume.gain.value=enabled?1:0;volume.connect(ctx.destination);
    const buffer=ctx.createBuffer(1,ctx.sampleRate*3,ctx.sampleRate);
    const samples=buffer.getChannelData(0);
    for(let i=0;i<samples.length;i++)samples[i]=Math.random()*2-1;
    const source=ctx.createBufferSource();source.buffer=buffer;source.loop=true;
    function noise(frequency,input=source){
      const f=ctx.createBiquadFilter();f.type='lowpass';f.frequency.value=frequency;
      const g=ctx.createGain();g.gain.value=0;input.connect(f).connect(g).connect(volume);
      return [f,g];
    }
    [filter,wind]=noise(240);[edgeFilter,edge]=noise(2400);source.start();

    // Loose snow moves past the boots in uneven tufts. Shape a second
    // noise loop once, then keep its body above the low wind rumble.
    const spray=ctx.createBufferSource();
    spray.buffer=ctx.createBuffer(1,ctx.sampleRate*5,ctx.sampleRate);
    const grains=spray.buffer.getChannelData(0);
    let level=1;
    for(let i=0;i<grains.length;){
      const count=Math.round(ctx.sampleRate*(.06+.12*Math.random()));
      const next=.55+.9*Math.random();
      for(let j=0;j<count&&i<grains.length;j++){
        const w=j/count;
        grains[i++]=(Math.random()*2-1)*(level+(next-level)*w*w*(3-2*w));
      }
      level=next;
    }
    const body=ctx.createBiquadFilter();body.type='highpass';body.frequency.value=460;
    [swishFilter,swish]=noise(1100,spray.connect(body));
    spray.loop=true;spray.start();
  }
  function unlock(){init();if(ctx?.state==='suspended')ctx.resume()}
  function chime(freq,delay=0){
    if(!ctx||!enabled)return;
    const t=ctx.currentTime+delay,o=ctx.createOscillator(),g=ctx.createGain();
    o.frequency.value=freq;g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(.071,t+.015);
    g.gain.exponentialRampToValueAtTime(.0001,t+.42);o.connect(g).connect(volume);o.start(t);o.stop(t+.44);
  }
  function update(s,active){
    if(!ctx)return;
    const t=ctx.currentTime, speed=active?s.v/22:0;
    filter.frequency.setTargetAtTime(180+230*speed,t,.08);
    wind.gain.setTargetAtTime(speed*.245,t,.11);
    // Use the same feathered piste edge as the spray. Ease the cutoff
    // through quick crossings so each carve keeps a continuous sound.
    let powder=0,snow=false;
    if(speed>0&&(s.sport==='ski'||s.sport==='speed')&&!s.air&&!s.fall){
      snow=holdsSnow(land,s.x,s.z);
      if(snow)powder=loosePowder(land.packed(s.x,s.z));
    }
    edgeFilter.frequency.setTargetAtTime(snow?2200-950*powder:2400,t,.085);
    const lean=Math.abs(s.lean),scrape=speed*(.021+.073*lean);
    edge.gain.setTargetAtTime(s.air?0:scrape*(snow ? .86-.12*powder:1),t,.05);
    swishFilter.frequency.setTargetAtTime(900+320*Math.min(speed,1.5),t,.08);
    swish.gain.setTargetAtTime(scrape*.54*Math.sqrt(powder),t,.06);
  }
  return {unlock,chime,update,toggle(){
    unlock();enabled=!enabled;if(volume)volume.gain.setTargetAtTime(enabled?1:0,ctx.currentTime,.015);
    return enabled;
  }};
}
