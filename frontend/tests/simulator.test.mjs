import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sampleRoute, distance, circle, HOME, USUAL_ROUTE, routeLength} from '../lib/simulator.ts';

test('sampling preserves endpoints and limits point count',()=>{
  const samples=sampleRoute(USUAL_ROUTE);
  assert.deepEqual(samples[0],HOME);
  assert.deepEqual(samples.at(-1),HOME);
  assert(samples.length>20 && samples.length<=300);
  assert.equal(sampleRoute(USUAL_ROUTE,1,10).length,10);
  assert(samples.every((p,i)=>!i||distance(samples[i-1],p)<=12.1));
});
test('stationary and duplicate drawing vertices are safe',()=>{
  assert.deepEqual(sampleRoute([HOME]),[]);
  assert.deepEqual(sampleRoute([HOME,HOME]),[]);
  const points=sampleRoute([HOME,HOME,[-0.125,51.5074]]);
  assert(points.every(p=>p.every(Number.isFinite)));
});
test('zone boundary uses requested radius and closes exactly',()=>{
  const boundary=circle(HOME,300);
  assert.deepEqual(boundary[0],boundary.at(-1));
  for(const p of boundary)assert(Math.abs(distance(HOME,p)-300)<.001);
  assert(routeLength(USUAL_ROUTE)>400);
});
test('invalid input is rejected',()=>{
  assert.throws(()=>sampleRoute([HOME,[NaN,0]]));
  assert.throws(()=>sampleRoute(USUAL_ROUTE,0));
});
