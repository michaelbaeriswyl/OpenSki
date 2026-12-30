import assert from 'node:assert/strict';
import { test } from 'node:test';
import { samplePerformance } from '../src/app/performance.js';

function fixture() {
  const reports = [];
  return {reports, sample:samplePerformance(event => reports.push(event))};
}

test('startup timing is coarse, bounded and mutually exclusive with failure', t => {
  const clock = t.mock.method(performance, 'now');
  for (const [ms, bucket] of [[1999,0],[2000,1],[4000,2],[8000,3],[15000,4],[80000,4]]) {
    clock.mock.mockImplementation(() => ms);
    const {sample,reports} = fixture();
    sample.preview();
    sample.preview();
    sample.failed();
    sample.graphicsLost();
    sample.graphicsLost();
    assert.deepEqual(reports, ['perf:load:'+bucket,'perf:lost']);
  }
  const {sample,reports} = fixture();
  sample.failed();
  sample.failed();
  sample.preview();
  assert.deepEqual(reports,['perf:failed']);
});

test('hidden or interrupted startup never reports a misleading load time', () => {
  const {sample,reports} = fixture();
  sample.skipPreview();
  sample.preview();
  sample.failed();
  assert.deepEqual(reports, []);
});

test('only the first ten seconds of active frames contribute, across pauses', () => {
  for (const [fps, bucket] of [[15,0],[20,1],[30,2],[45,3],[55,4],[60,4],[120,4]]) {
    const {sample,reports} = fixture();
    for (let i=0;i<=fps*5;i++) sample.frame(i*1000/fps);
    sample.pause();
    for (let i=0;i<fps*5;i++) sample.frame(50000+i*1000/fps);
    assert.deepEqual(reports,[]);
    sample.frame(55000);
    for (let i=1;i<=fps*20;i++) sample.frame(55000+i*1000/fps);
    assert.deepEqual(reports,['perf:frames:'+bucket+':0']);
  }
});

test('stutters count only frame intervals above 100 ms and are bucketed', () => {
  for (const [stalls, bucket] of [[0,0],[1,1],[2,2],[4,2],[5,3],[8,3]]) {
    const {sample,reports} = fixture();
    sample.frame(0);
    sample.frame(100);
    let t=100;
    for (let i=0;i<stalls;i++) sample.frame(t+=101);
    while(t<10000) sample.frame(t+=16);
    assert.deepEqual(reports,['perf:frames:4:'+bucket]);
  }
});
