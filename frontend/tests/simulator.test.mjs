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
  const points=sampleRoute([HOME,HOME,[99.5323,14.019]]);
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

import {metresFromUsualRoute, assessRoutePoint, DETOUR_ROUTE, EXIT_ROUTE} from '../lib/simulator.ts';

test('usual route, detour and exit give independent route and zone results', () => {
  function simulate(path) {
    let latest = null;
    return sampleRoute(path).map(point => {
      latest = assessRoutePoint(latest, point, 8, 40);
      return {...latest, insideZone: distance(point, HOME) + 8 <= 300};
    });
  }
  assert(simulate(USUAL_ROUTE).every(r => r.status === 'On usual route' && r.insideZone));
  const detour = simulate(DETOUR_ROUTE);
  assert(detour.every(r => r.insideZone));
  assert(detour.some(r => r.active));
  assert.equal(detour.at(-1).status, 'On usual route');
  assert.equal(detour.at(-1).start, null);
  assert.equal(detour.at(-1).detours, 1);
  const exit = simulate(EXIT_ROUTE).at(-1);
  assert(exit.active && !exit.insideZone);
});

test('uncertainty interrupts confirmation and preserves a confirmed detour until return', () => {
  const far = DETOUR_ROUTE[1];
  assert(metresFromUsualRoute(far) > 100);
  const read = (prev, p, accuracy=8) => assessRoutePoint(prev, p, accuracy, 40);
  let r = read(null, far);
  r = read(r, HOME, 50);
  assert.equal(r.status, 'Route position uncertain');
  assert.equal(r.streak, 0);
  const first = [99.53095,14.0206];
  r = read(r,first);
  r = read(r,far);
  assert.equal(r.active,false);
  r = read(r,far);
  assert.deepEqual(r.start,first);
  assert(r.active);
  r = read(r,HOME,50);
  assert(r.active);
  assert.equal(read(r,HOME).active,false);
});
