import {DynamicDrawUsage} from 'three';

// A camera turn can reveal a single tile or building at either end of a long
// draw. Slide the draw range to keep the larger unchanged end resident.
// Each part is a stable view of immutable indices in original draw order.
export function visibleStream(geometry){
  const index=geometry.index.setUsage(DynamicDrawUsage);
  // Keep array capacity across changes to the visible set. Both lists
  // refer only to immutable parts already owned by the scene.
  let previous=[],next=[],used=0,previousLength=0,count=0;
  function push(part){
    next[used++]=part;
    count+=part.length;
  }
  function commit(){
    let first=0,prefix=0,suffix=0,last=used;
    while(first<last&&first<previousLength&&next[first]===previous[first])prefix+=next[first++].length;
    let tail=previousLength;
    while(last>first&&tail>first&&next[last-1]===previous[tail-1]){
      suffix+=next[--last].length;
      tail--;
    }
    const old=geometry.drawRange,limit=index.count-count;
    const left=old.start,right=old.start+old.count-count;
    // Leave space at both ends on the first draw or when neither end fits.
    let offset=previousLength?left:Math.floor(limit/2);
    if(right>=0&&right<=limit&&(suffix>prefix||left>limit))offset=right;
    if(offset>limit)offset=Math.floor(limit/2);
    if(offset!==left){first=0;prefix=0}
    if(offset!==right)last=used;
    geometry.setDrawRange(offset,count);
    let start=offset+prefix,end=start;
    for(let i=first;i<last;i++){
      index.array.set(next[i],end);
      end+=next[i].length;
    }
    if(end>start){
      // A culled mesh may still have an unsubmitted update.
      for(const range of index.updateRanges){
        start=Math.min(start,range.start);
        end=Math.max(end,range.start+range.count);
      }
      index.clearUpdateRanges();
      index.addUpdateRange(start,end-start);
      index.needsUpdate=true;
    }
    const spare=previous;
    previous=next;next=spare;
    previousLength=used;used=0;
    count=0;
  }
  return {push,commit};
}
