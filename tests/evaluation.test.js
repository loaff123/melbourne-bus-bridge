import test from 'node:test';
import assert from 'node:assert/strict';
import { replay, checkMetrics } from '../scripts/audit.js';
import { readFileSync } from 'node:fs';
import { distribution, pairedSummary, tradeoff, settingsFor, runStudy, studySummary, itinerary } from '../scripts/evaluate.js';
import { settings, config, closeSection, demand } from '../src/core/scenario.js';
import { simulate } from '../src/core/sim.js';
import { dispatch } from '../src/core/planner.js';

const people = [
  { id:'a', from:'X', to:'Y', start:10, deadline:18 },
  { id:'b', from:'Y', to:'X', start:10, deadline:30 },
  { id:'c', from:'X', to:'Y', start:15, deadline:29 },
];
const events = [
  { id:'a', time:10, action:'start', state:'waiting', stop:'X' },
  { id:'b', time:10, action:'start', state:'waiting', stop:'Y' },
  { id:'b', time:11, action:'walk', state:'walking', stop:'Y' },
  { id:'a', time:12, action:'board', state:'riding', stop:'X' },
  { id:'b', time:14, action:'queue', state:'waiting', stop:'Z' },
  { id:'c', time:15, action:'start', state:'waiting', stop:'X' },
  { id:'a', time:18, action:'arrive', state:'arrived', stop:'Y', onTime:false },
  { id:'b', time:19, action:'full', state:'waiting', stop:'Z' },
  { id:'c', time:30, action:'arrive', state:'arrived', stop:'Y', onTime:true },
];

test('audit ignores reported flags, counts equality, late arrivals and censored waits', () => {
  const metrics = replay(people, events, 32);
  assert.equal(metrics.total, 3);
  assert.equal(metrics.arrived, 2);
  assert.equal(metrics.onTime, 1);
  assert.equal(metrics.waiting, 1);
  assert.equal(metrics.waitSeconds, 2 + 1 + 18 + 15);
  assert.equal(metrics.worstStop, 'Y');
  assert.deepEqual(metrics.queues, { Z:['b'] });
  assert.throws(() => checkMetrics(metrics, { ...metrics, onTime:2 }), /onTime/);
  assert.throws(() => replay(people, events.slice(1), 32), /start/);
  assert.throws(() => replay(people, events.concat(events.at(-1)), 32), /terminal/);
});

test('paired study compares the same seed and uses empirical nearest ranks', () => {
  const diff = [11, -7, 6, 2, 4];
  const rows = diff.map((delta, i) => ({
    seed:i + 101, profile:'peak', delaySeed:i + 200, total:100,
    policies:{ forecast:{onTime:60 + delta}, visitor:{onTime:60} },
  }));
  const paired = pairedSummary(rows, 'forecast', 'visitor');
  assert.deepEqual(paired.onTimeDelta, distribution(diff));
  assert.equal(paired.onTimeDelta.p50, 4);
  assert.equal(paired.onTimeDelta.mean, 3.2);
  assert.equal(paired.worst.seed, 102);
  assert.equal(paired.wins, 4);
  assert.equal(paired.losses, 1);
  assert.equal(paired.ties, 0);
});

test('network-wide gain can coexist with a local loss', () => {
  const stats = (x, y) => ({onTime:x+y, byStop:{
    X:{onTime:x,total:90}, Y:{onTime:y,total:10}
  }});
  assert.deepEqual(tradeoff(stats(81, 3), stats(75, 5)), {
    stop:'Y', total:10, before:5, after:3, overallBefore:80, overallAfter:84
  });
  assert.equal(tradeoff(stats(82, 5), stats(75, 5)), null);
  assert.equal(tradeoff(stats(75, 5), stats(81, 3)), null);
});

test('held-out pairs never use demo seeds and are balanced by demand profile', () => {
  const cases = settingsFor({ seed:10001, delaySeed:90001, profile:'peak', count:120, pairs:30 });
  assert.equal(cases.length, 31);
  assert.equal(new Set(cases.map(s => s.seed)).size, 31);
  assert.equal(new Set(cases.map(s => s.delaySeed)).size, 31);
  for (const profile of ['peak', 'dispersed', 'outlying']) {
    assert.equal(cases.slice(1).filter(s => s.profile === profile).length, 10);
  }
});

test('replay all held-out pairs and reproduce the published summary and passenger trace', () => {
  const study = runStudy({seed:11,delaySeed:settings.delaySeed,profile:'peak',count:120,pairs:30});
  for (const [name, data] of [['paired', studySummary(study)], ['trace', itinerary(study)]]) {
    const stored = readFileSync('docs/results/' + name + '.json', 'utf8');
    assert.ok(stored.trim() === JSON.stringify(data, null, 2), 'Recheck ' + name + ' via node scripts/evaluate.js');
  }
});

test('earlier is not always better even with identical routes, seats, riders and delays', () => {
  const network = JSON.parse(readFileSync('data/gtfs.json'));
  const passengers = demand(network, { seed: 10020, profile: 'dispersed' });
  function punctuality(express, south) {
    const plan = [{ route: 'express', dep: express }, { route: 'south', dep: south }];
    const duty = dispatch(closeSection(network), config, plan);
    return simulate(duty.network, passengers, { ...settings, delaySeed: 90020 }).stats.onTime;
  }
  assert.equal(punctuality(25920, 25920), 14);
  assert.equal(punctuality(26400, 26640), 19);
});
