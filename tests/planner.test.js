import test from 'node:test';
import assert from 'node:assert/strict';
import { toy } from '../src/core/toy.js';
import { simulate } from '../src/core/sim.js';
import {
  busiestFirst, dispatch, dispatchDuties, initialTravel, legalPlans, optimise
} from '../src/core/planner.js';

// Keep both sides of line 1, the walk B–F, and the indirect F–G–H–D tram.
const closed = { ...toy, trips: toy.trips.flatMap(t => {
  if (t.route !== '1') return t;
  const k = t.calls[0].stop === 'A' ? 3 : 2;
  return [{ ...t, calls: t.calls.slice(0, k) }, { ...t, id: t.id + '-2', calls: t.calls.slice(k) }];
}) };
const t0 = toy.meta.start;
const east = seconds => ({ route: 'east', dep: t0 + seconds });
const west = seconds => ({ route: 'west', dep: t0 + seconds });
const service = {
  starts: ['C', 'D'], capacity: 1, dwell: 20, turnaround: 60, cycles: 2,
  slots: [120, 180, 480].map(n => t0 + n),
  routes: [
    { id: 'east', stops: ['C', 'D'], times: [120] },
    { id: 'west', stops: ['D', 'C'], times: [120] }
  ]
};
const rider = (id, from, start, deadline) => ({
  id, from, to: from === 'C' ? 'D' : 'C', start: t0 + start, deadline: t0 + deadline
});
const waves = ['C', 'D'].flatMap(from => [
  rider(from + '1', from, 100, 300), rider(from + '2', from, 420, 680)
]);

test('every legal two-bus plan and exact optimum match an independent seat calculation', () => {
  // Exhaustive hand oracle. Only direct buses can meet either deadline.
  // C–D positioning takes 115s plus 20s dwell, ruling out cross-dispatch at +120.
  const feasible = [
    [east(120), east(180), east(480), west(180), west(480)],
    [west(120), west(180), west(480), east(180), east(480)]
  ];
  const scores = [];
  for (const a of feasible[0]) {
    for (const b of feasible[1]) {
      const plan = [a, b];
      const waits = [];
      let onTime = 0;
      for (const direction of ['east', 'west']) {
        // One seat per departure, same route a second time after 380s.
        const departures = plan.filter(d => d.route === direction)
          .flatMap(d => [d.dep - t0, d.dep - t0 + 380]).sort((x, y) => x - y);
        let wait = 0;
        for (const [start, due] of [[100, 300], [420, 680]]) {
          const i = departures.findIndex(dep => dep >= start);
          if (i < 0) break;
          const dep = departures.splice(i, 1)[0];
          if (dep + 120 <= due) onTime++;
          wait += dep - start;
        }
        waits.push(wait);
      }
      // For all-rider successes, no-one uses the detour and every wait is known.
      const empty = 480 + 115 * (Number(a.route === 'west') + Number(b.route === 'east'));
      scores.push({ plan, onTime, wait: waits[0] + waits[1], worst: Math.max(...waits) / 2, empty });
    }
  }
  const optimum = scores.filter(s => s.onTime === 4)
    .sort((a, b) => a.wait - b.wait || a.worst - b.worst || a.empty - b.empty)[0];
  assert.deepEqual(optimum, { plan: [east(120), west(120)], onTime: 4, wait: 200, worst: 50, empty: 480 });
  const result = optimise(closed, service, waves, { limit: Infinity });
  assert.equal(result.exact, true);
  assert.equal(result.evaluated, 25);
  assert.deepEqual(new Set(result.shortlist.map(p => JSON.stringify(p))),
    new Set(scores.map(s => JSON.stringify(s.plan))));
  assert.deepEqual(result.plan, optimum.plan);
  assert.deepEqual(result.score, [-optimum.onTime, optimum.wait, optimum.worst, optimum.empty]);
  for (const { plan, onTime } of scores) {
    const { network } = dispatch(closed, service, plan);
    assert.equal(simulate(network, waves).stats.onTime, onTime, JSON.stringify(plan));
  }
});

test('dwell, empty return and both turns consume the bus, even with no riders', () => {
  const { network, timelines, emptySeconds } = dispatch(closed, service, [east(120), west(120)]);
  const buses = network.trips.filter(t => t.mode === 'bus');
  assert.equal(buses.length, 4);
  assert.equal(emptySeconds, 480);
  assert.deepEqual(buses.map(t => t.calls[0].dep - t0), [120, 500, 120, 500]);
  assert.deepEqual(timelines[0].map(e => [e.type, e.end - t0]), [
    ['idle', 100], ['dwell', 120], ['ride', 240], ['turnaround', 300],
    ['empty', 420], ['turnaround', 480], ['dwell', 500], ['ride', 620],
    ['turnaround', 680], ['empty', 800], ['turnaround', 860]
  ]);
  for (const timeline of timelines) {
    for (let i = 1; i < timeline.length; i++) {
      assert.equal(timeline[i - 1].end, timeline[i].start);
      assert.equal(timeline[i - 1].to, timeline[i].from);
    }
  }
  assert.equal(initialTravel(closed, 'C', 'D'), 115);
  assert.equal(dispatch(closed, service, [west(180), east(180)]).emptySeconds, 710);
});

test('overlap, insufficient repositioning and incomplete duties are illegal', () => {
  assert.throws(() => dispatch(closed, service, [west(120), west(120)]), /reposition/);
  assert.throws(() => dispatch(closed, service, [east(121), west(120)]), /slot/);
  assert.throws(() => dispatch(closed, service, [east(120)]), /both/);
  assert.throws(() => dispatch(closed, { ...service, cycles: 12 }, [east(120), west(120)]), /window/);
  assert.throws(() => dispatch(closed, { ...service, capacity: 0 }, [east(120), west(120)]), /settings/);
  const longer = { ...service, slots: [...service.slots, t0 + 994, t0 + 995] };
  const consecutive = next => dispatchDuties(closed, longer, [[east(120), next], [west(120)]]);
  assert.throws(() => consecutive(east(480)), /overlap/);
  // Ready at +860, then +115 empty and +20 dwell. One second makes the difference.
  assert.throws(() => consecutive(west(994)), /reposition/);
  assert.equal(consecutive(west(995)).network.trips.length, closed.trips.length + 6);
});

test('intermediate stop releases a seat and uses dwell before the next hop', () => {
  const extended = { ...service, cycles: 1, routes: [
    { id: 'east', stops: ['C', 'D', 'E'], times: [120, 75] }, service.routes[1]
  ] };
  const { network, emptySeconds } = dispatch(closed, extended, [east(120), west(120)]);
  const bus = network.trips.find(t => t.id === 'bus-1-1');
  assert.deepEqual(bus.calls.map(c => [c.stop, c.arr - t0, c.dep - t0]), [
    ['C', 100, 120], ['D', 240, 260], ['E', 335, 335]
  ]);
  assert.equal(emptySeconds, 315);
  const demand = [waves[0], { id: 'two', from: 'D', to: 'E', start: t0 + 230, deadline: t0 + 335 }];
  assert.equal(simulate(network, demand).stats.onTime, 2);
});

test('synthetic equity counterexample to sending both buses to the busiest stop', () => {
  const limited = { ...service, capacity: 2, cycles: 1 };
  const forecast = [...'CCCDD'].map((from, i) => rider(String(i), from, 100, 360));
  const baseline = busiestFirst(closed, limited, forecast);
  const { stats: busy } = simulate(dispatch(closed, limited, baseline).network, forecast);
  const { stats: best } = optimise(closed, limited, forecast, { limit: Infinity });
  assert.deepEqual([busy.onTime, busy.byStop.C.onTime, busy.byStop.D.onTime], [3, 3, 0]);
  assert.deepEqual([best.onTime, best.byStop.C.onTime, best.byStop.D.onTime], [4, 2, 2]);
});

test('pruned search simulates a legal shortlist including the baseline', () => {
  const options = { limit: 4, capacity: 12 };
  const answer = optimise(closed, service, waves, options);
  assert.equal(answer.exact, false);
  assert.equal(answer.total, 25);
  assert.equal(answer.evaluated, 4);
  assert.deepEqual(answer.shortlist[0], busiestFirst(closed, service, waves));
  for (const p of answer.shortlist) {
    const { network } = dispatch(closed, service, p);
    assert.ok(simulate(network, waves, options).stats.onTime <= answer.stats.onTime);
  }
  assert.equal(legalPlans(closed, service).length, 25);
  assert.throws(() => optimise(closed, service, waves, { limit: 0 }), /shortlist/);
  assert.throws(() => optimise(closed, { ...service, cycles: 12 }, waves), /No legal/);
});
