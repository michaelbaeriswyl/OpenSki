// Input timestamps and requestAnimationFrame share the document clock.
// Sample transitions at each fixed step, even on a slow render frame.
export function controls(){
  const keys=new Set(),pointers=new Map(),events=[];
  let brakeTicks=0;
  const held=(a,b)=>keys.has(a)||keys.has(b)||keys.has("touch:"+a)||keys.has("touch:"+b);
  return {
    reset(){keys.clear();pointers.clear();events.length=0;brakeTicks=0},
    // Multiple fingers can share a button. Lost capture can follow up
    // or cancel, so release each pointer at most once.
    pointer(key,id,down,time,slide=false){
      let owners=pointers.get(key);
      if(down){
        if(!owners)pointers.set(key,owners=new Set());
        if(!owners.size)events.push({key,down,time,touch:true,slide});
        owners.add(id);
      }else if(owners?.delete(id)&&!owners.size){
        events.push({key,down,time,touch:true});
      }
    },
    change(key,down,time){
      events.push({key,down,time});
    },
    sample(time,waitingForBoost=false){
      let jump=false,boost=false;
      while(events.length&&events[0].time<=time){
        const {key,down,touch,slide}=events.shift();
        const source=touch?'touch:'+key:key;
        if(!down){keys.delete(source);continue}
        // Sliding back onto Space resumes descent. Only a new press can jump.
        if(key==='Space'&&!slide&&!held('Space'))jump=true;
        // A quick touch can start and finish between simulation ticks.
        if(waitingForBoost&&(key==='KeyW'||key==='ArrowUp'))boost=true;
        keys.add(source);
        if(key==='KeyS'||key==='ArrowDown')brakeTicks=8;
      }
      const brake=brakeTicks>0||held('ArrowDown','KeyS');
      if(brakeTicks)brakeTicks--;
      return {turn:Number(held('ArrowRight','KeyD'))-Number(held('ArrowLeft','KeyA')),
        tuck:boost||held('ArrowUp','KeyW'),jump,brake,descend:held('Space')};
    }
  };
}

// Keep simulation and input on the same timeline. A throttled tab only
// catches up 120 ms. Discard the gap, keeping the newest input times.
export function frameClock({steadyMotion=false}={}){
  const tick=1000/120,epsilon=1e-7;
  let last=0,remaining=0,previous;
  let cadence=0,offset=0,displayDt=0;
  const keys=['x','z','air','v','t','travel','edge','boardLean','plant','slip','tuck','brake','compress','landing','bank','swing','pitch','descend','inflation','flare'];
  return {
    reset(now){last=now;remaining=0;previous=null;cadence=offset=displayDt=0},
    get displayDt(){return displayDt},
    // Display a position between the last two fixed ticks. Keep the
    // simulator authoritative for impacts, recovery, touchdown and score.
    present(s,land){
      if(!previous||s.end||s.walk||s.fall||previous.fall)return s;
      const alpha=Math.min(1,(remaining+offset)/tick),pose={...s};
      for(const key of keys){
        const from=key==='boardLean'?previous.boardLean??previous.edge:previous[key];
        if(Number.isFinite(s[key])&&Number.isFinite(from))pose[key]=from+alpha*(s[key]-from);
      }
      // The flight camera follows sink speed as well as position.
      if(s.sport==='flight'||s.sport==='speed')pose.vy=previous.vy+alpha*(s.vy-previous.vy);
      for(const key of ['heading','course']){
        const d=s[key]-previous[key];
        pose[key]=previous[key]+alpha*Math.atan2(Math.sin(d),Math.cos(d));
      }
      pose.y=land.height(pose.x,pose.z);
      if(s.air||previous.air)pose.air=Math.max(0,pose.air+previous.y+alpha*(s.y-previous.y)-pose.y);
      return pose;
    },
    advance(now,step,state){
      const dt=Math.min(120,Math.max(0,now-last));
      last=Math.max(now,last);remaining+=dt;
      while(remaining+epsilon>=tick){
        remaining=Math.max(0,remaining-tick);
        // Only the final pair of ticks is presented, even on a slow frame.
        if(state&&remaining+epsilon<tick)previous={...state};
        if(step(last-remaining+epsilon)===false)break;
      }
      // Callbacks can alternate early and late around a steady refresh.
      // Filter only the display time. Never predict beyond the current
      // simulation tick or rewind the rider. Drop the correction on long gaps.
      const prior=offset;
      if(!steadyMotion||!previous||state?.fall||previous.fall||state?.end||state?.walk||dt>=85){
        cadence=offset=0;
      }else if(dt>0){
        if(!cadence)cadence=dt;
        cadence+=.18*(dt-cadence);
        // Limit the visual shift to less than half a physics tick.
        const correction=(prior+cadence-dt)*.91;
        offset=Math.min(4,tick-remaining,Math.max(-4,-remaining,prior-dt*.5,correction));
        if(Math.abs(offset)<epsilon)offset=0;
      }
      displayDt=Math.max(0,dt+offset-prior)*.001;
      return dt*.001;
    }
  };
}
