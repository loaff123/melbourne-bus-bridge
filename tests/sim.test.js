import test from 'node:test';
import assert from 'node:assert/strict';
import { auditEvents, simulate, snapshot, summarize } from '../src/core/sim.js';
import { makeRouter } from '../src/core/router.js';
import { toy } from '../src/core/toy.js';

function trip(id, stops, times, capacity = 1) {
  return { id, route: id, capacity, calls: [...stops].map((stop, index) => ({
    stop, arr: times[index], dep: times[index], seq: index + 1
  })) };
}
function network(trips, walks = []) {
  return { meta: { start: 0, end: 500 }, stops: toy.stops, trips, walks };
}
const person = (id, from = 'A', to = 'B', start = 0, deadline = 500) =>
  ({ id, from, to, start, deadline });

function run(net, passengers, options = {}) {
  const result = simulate(net, passengers, options);
  const { events, stats, delays } = result;
  assert.ok(auditEvents(net, passengers, events, { ...options, delays }));
  assert.deepEqual(stats, summarize(passengers, events, options.end ?? net.meta.end));
  assert.equal(stats.total, stats.waiting + stats.walking + stats.riding + stats.arrived + stats.withdrawn);
  return result;
}

test('simultaneous starts and last seat use FIFO then ID regardless of demand input order', () => {
  const net = network([trip('first', 'AB', [10, 20]), trip('next', 'AB', [25, 35])]);
  const people = [person('c'), person('b', 'A', 'B', 0, 35), person('a', 'A', 'B', 1)];
  const { stats, events } = run(net, people);
  assert.deepEqual(events, run(net, [...people].reverse()).events);
  assert.deepEqual(events.filter(e => e.action === 'board').map(e => [e.id, e.trip]),
    [['b', 'first'], ['c', 'next']]);
  assert.equal(stats.full, 3);
  assert.equal(stats.arrived, 2);
  assert.deepEqual(stats.queues.A, ['a']);
  assert.equal(stats.waitSeconds, 10 + 25 + 499);
  assert.deepEqual(snapshot(events, 0).queues.A, ['b', 'c']);
  assert.equal(snapshot(events, 10).byId.b.state, 'riding');
});

test('alighting frees the seat before a new passenger boards at the same second', () => {
  const net = network([trip('through', 'ABC', [10, 20, 30])]);
  const { events, stats } = run(net, [person('a', 'B', 'C', 20), person('z')]);
  assert.equal(stats.onTime, 2);
  const at20 = events.filter(e => e.time === 20).map(e => e.action);
  assert.ok(at20.indexOf('alight') < at20.indexOf('board'));
});

test('counterexample: rounding B and C to the same second must not free the C seat at B', () => {
  const net = network([trip('through', 'ABCD', [10, 20, 20, 30])]);
  const { stats } = run(net, [person('a', 'A', 'C'), person('b', 'B', 'D'), person('c', 'C', 'D')]);
  assert.equal(stats.onTime, 2);
  assert.equal(stats.full, 1);
  assert.deepEqual(stats.queues.B, ['b']);
});

test('same-second connection after a zero-duration ride with explicit zero transfer', () => {
  const net = network([trip('feed', 'AB', [10, 10]), trip('out', 'BC', [10, 20])],
    [{ from: 'B', to: 'B', seconds: 0 }]);
  assert.equal(run(net, [person('x', 'A', 'C')]).stats.onTime, 1);
});

test('an assumed walk, late feeder, missed connection and full next vehicle cause two replans', () => {
  const net = network([
    trip('feed', 'AB', [10, 30]),
    trip('missed', 'CD', [90, 110]),
    trip('full', 'CD', [130, 150]),
    trip('last', 'CD', [160, 180])
  ], [{ from: 'B', to: 'C', seconds: 60, assumed: true }]);
  const people = [person('x', 'A', 'D', 0, 180), person('y', 'C', 'D', 91)];
  const { stats, events } = run(net, people, { delays: { feed: 20 } });
  assert.equal(stats.missed, 1);
  assert.equal(stats.full, 1);
  assert.equal(stats.onTime, 2);
  const trace = events.filter(e => e.id === 'x' && e.action !== 'queue');
  assert.deepEqual(trace.map(e => [e.action, e.time]), [
    ['start', 0], ['board', 30], ['alight', 50], ['walk', 50],
    ['missed', 110], ['full', 130], ['board', 160], ['alight', 180], ['arrive', 180]
  ]);
  assert.equal(trace[3].assumed, true);
  assert.equal(stats.waitSeconds, 30 + 50 + 39);
  assert.equal(stats.worstStop, 'A');
  assert.equal(stats.worstWait, 80);
});

test('delayed connection still runs and can be caught exactly at the transfer minimum', () => {
  const net = network([trip('feed', 'AB', [10, 30]), trip('out', 'BC', [90, 110])]);
  const people = [person('x', 'A', 'C')];
  const delayed = run(net, people, { delays: { feed: 5, out: 5 } });
  assert.equal(delayed.stats.arrived, 1);
  const missed = run(net, people, { delays: { feed: 5, out: 4 } });
  assert.equal(missed.stats.missed, 1);
  assert.equal(missed.stats.waiting, 1);
});

test('every person counted at cutoff including walking, riding, late and unreached destinations', () => {
  const net = network([trip('t', 'AB', [10, 60]), trip('fast', 'DE', [5, 10])],
    [{ from: 'F', to: 'G', seconds: 90 }]);
  const people = [person('walk', 'F', 'G'), person('ride'), person('wait', 'A', 'H'),
    person('late', 'D', 'E', 0, 9), { ...person('left', 'H', 'D'), withdrawAt: 12 }];
  const { stats } = run(net, people, { end: 30 });
  assert.deepEqual([stats.total, stats.waiting, stats.riding, stats.walking, stats.arrived,
    stats.withdrawn, stats.onTime], [5, 1, 1, 1, 1, 1, 0]);
  assert.deepEqual(stats.queues.A, ['wait']);
  assert.equal(stats.waitSeconds, 10 + 30 + 5 + 12);
});

test('full closure and zero demand retain explicit denominators and censor waits', () => {
  const closed = { ...toy, trips: [], walks: [] };
  const nobody = run(closed, []).stats;
  assert.equal(nobody.total, 0);
  assert.equal(nobody.meanWait, 0);
  assert.equal(nobody.worstStop, null);
  const t = toy.meta.start;
  const { stats } = run(closed, [person('p', 'A', 'E', t, t + 900)]);
  assert.equal(stats.onTime, 0);
  assert.equal(stats.waiting, 1);
  assert.equal(stats.waitSeconds, 3600);
});

test('seeded delays are paired across cancellations, turnbacks and added buses', () => {
  const a = trip('run', 'AB', [10, 30]);
  const b = trip('other', 'CD', [40, 65]);
  const bus = { ...trip('bus', 'GH', [20, 40]), mode: 'bus' };
  const section = { ...a, id: 'short', sourceId: a.id };
  const original = run(network([a, b]), [], { delaySeed: 71 }).delays;
  const changed = run(network([bus, section]), [], { delaySeed: 71 }).delays;
  assert.equal(changed.short, original.run);
  assert.equal(changed.bus, 0);
  assert.ok(changed.short > 0 && changed.short <= 120);
});

test('invalid passengers, boarding twice, overloads and impossible transfers are rejected', () => {
  const one = trip('one', 'AB', [10, 30]);
  const net = network([one]);
  const p = person('p');
  assert.throws(() => simulate(net, [p, p]), /Duplicate passenger/);
  const events = run(net, [p]).events;
  const index = events.findIndex(e => e.action === 'board');
  const repeated = [...events.slice(0, index + 1), ...events.slice(index)];
  assert.throws(() => auditEvents(net, [p], repeated), /Duplicate boarding/);

  const two = [p, person('q')];
  const overcrowded = run(network([{ ...one, capacity: 2 }]), two).events;
  assert.throws(() => auditEvents(net, two, overcrowded), /overload/);

  const trips = [one, trip('two', 'BC', [35, 65])];
  const connecting = [person('p', 'A', 'C')];
  const permissive = network(trips, [{ from: 'B', to: 'B', seconds: 5 }]);
  const short = run(permissive, connecting).events;
  assert.throws(() => auditEvents(network(trips), connecting, short), /Impossible transfer/);
});

test('uncrowded traces realise scheduled arrivals on 500 seeded networks with tied calls', () => {
  // Deliberately use short clocks and repeated stops. Many different calls
  // fall in one second. This checks agreement with the router, not optimality.
  let seed = 7001;
  const draw = n => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor(seed / 4294967296 * n);
  };
  const stops = [...'ABCDEFG'].map(id => ({ id }));
  const pick = () => stops[draw(stops.length)].id;
  for (let i = 0; i < 500; i++) {
    const walks = stops.map(({ id }) => ({ from: id, to: id, seconds: draw(2) }));
    const trips = Array.from({ length: 10 }, (_, j) => {
      let t = draw(8);
      const calls = Array.from({ length: 6 }, (_, k) => {
        const stop = pick();
        const arr = t + draw(3);
        t = arr + draw(2);
        return { stop, arr, dep: t, seq: k + 1 };
      });
      return { id: 't' + j, route: String(j), calls };
    });
    const net = { meta: { start: 0, end: 200 }, stops, walks, trips };
    const route = makeRouter(net);
    const passengers = Array.from({ length: 12 }, (_, j) =>
      person('p' + j, pick(), pick(), draw(6), 40));
    for (const p of passengers) {
      const expected = route(p.from, p.to, p.start)?.arrival;
      const actual = simulate(net, [p]).events.find(e => e.action === 'arrive')?.time;
      assert.equal(actual, expected, 'network ' + i + ', passenger ' + p.id);
    }
    run(net, passengers, { capacity: 1, delaySeed: i });
  }
});
