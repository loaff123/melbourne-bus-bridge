import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeRouter, transferSeconds } from '../src/core/router.js';
import { toy } from '../src/core/toy.js';

const trip = (id, rows) => ({
  id, route: 'T',
  calls: rows.map(([stop, arr, extra], i) => ({
    stop, arr, dep: arr, pickup: true, dropoff: true, seq: i + 1, ...extra
  }))
});

function network(trips, walks = []) {
  const ids = new Set(trips.flatMap(t => t.calls.map(c => c.stop)));
  for (const edge of walks) {
    ids.add(edge.from);
    ids.add(edge.to);
  }
  return { stops: Array.from(ids, id => ({ id })), trips, walks };
}

test('toy detour needs two transfers and has no early reboarding', () => {
  const { start } = toy.meta;
  const direct = makeRouter(toy);
  assert.equal(direct('A', 'E', start).arrival, start + 480);
  const broken = { ...toy, trips: toy.trips.flatMap(t => {
    if (t.route !== '1') return t;
    const at = t.calls[0].stop === 'A' ? 3 : 2;
    return [{ ...t, calls: t.calls.slice(0, at) }, { ...t, id: t.id + '-other', calls: t.calls.slice(at) }];
  }) };
  const detour = makeRouter(broken);
  const path = detour('A', 'E', start);
  assert.deepEqual(path.legs.map(l => l.type), ['ride', 'walk', 'ride', 'ride']);
  assert.deepEqual(path.legs.map(l => [l.from, l.to]), [['A','B'], ['B','F'], ['F','D'], ['D','E']]);
  assert.deepEqual(path.legs.map(l => l.arr - start), [120, 210, 840, 1080]);
  assert.equal(path.legs[1].assumed, true);
  assert.equal(detour('A', 'E', start, { maxRides: 2 }), null);
  assert.equal(detour('B', 'F', start, { maxRides: 0 }).arrival, start + 90);
  assert.deepEqual(detour('A', 'A', start), { arrival: start, legs: [] });
});

test('one-way platform path, exact-second boarding and transfer minimum', () => {
  const feed = network([
    trip('in', [['A', 100], ['X1', 200]]),
    trip('too early', [['X2', 259], ['C', 301]]),
    trip('on time', [['X2', 260], ['C', 303]]),
    trip('back', [['C', 400], ['X2', 500]]),
    trip('return', [['X1', 601], ['A', 710]])
  ], [{ from: 'X1', to: 'X2', seconds: 30, assumed: false }]);
  const route = makeRouter(feed);
  assert.equal(transferSeconds(feed, 'X1'), 60);
  assert.equal(route('A', 'C', 100).arrival, 303);
  assert.equal(route('A', 'X2', 100).arrival, 230); // final walk has no boarding buffer
  assert.equal(route('X1', 'C', 200).arrival, 301); // no transfer on first boarding
  assert.equal(route('X1', 'C', 200, { readyAt: 260 }).arrival, 303);
  assert.equal(route('C', 'A', 400), null);
});

test('same-second transfer with explicit zero, zero ride, missed last tram, after midnight', () => {
  const t = 25 * 3600;
  const feed = network([
    trip('in', [['A', t], ['B', t]]),
    trip('out', [['B', t], ['C', t + 30]])
  ], [{ from: 'B', to: 'B', seconds: 0, assumed: false }]);
  const route = makeRouter(feed);
  assert.equal(route('A', 'C', t).arrival, t + 30);
  assert.equal(route('A', 'C', t + 1), null);
  assert.equal(makeRouter({ ...feed, walks: [] })('A', 'C', t), null);
});

test('overtaking counterexample: first possible tram is not earliest to arrive', () => {
  const route = makeRouter(network([
    trip('local', [['A', 30], ['B', 180], ['C', 300]]),
    trip('express', [['A', 60], ['B', 95], ['C', 120]])
  ]));
  assert.equal(route('A', 'C', 30).arrival, 120);
  assert.equal(route('A', 'C', 30, { exclude: new Set(['express']) }).arrival, 300);
  assert.equal(route('C', 'A', 0), null);
});

test('first call cannot be boarded, repeated platform and through-only stop', () => {
  const route = makeRouter(network([trip('loop', [
    ['A', 10, { pickup: false }], ['B', 15], ['A', 20, { dep: 22 }],
    ['C', 24, { dropoff: false }], ['D', 30]
  ])]));
  assert.equal(route('A', 'B', 10), null);
  assert.equal(route('A', 'C', 10), null);
  const ride = route('A', 'D', 22).legs[0];
  assert.deepEqual([ride.board, ride.alight, ride.dep, ride.arr], [2, 4, 22, 30]);
});

test('a later arrival at a different platform can board first', () => {
  // Merging by final platform arrival alone would throw away the Y transfer.
  const route = makeRouter(network([
    trip('local', [['A', 0], ['X', 100]]),
    trip('link', [['A', 1], ['Y', 110]]),
    trip('out', [['X', 170], ['C', 180]])
  ], [
    { from: 'X', to: 'X', seconds: 90 },
    { from: 'Y', to: 'Z', seconds: 0 },
    { from: 'Z', to: 'Y', seconds: 0 },
    { from: 'Z', to: 'X', seconds: 15 }
  ]));
  assert.equal(route('A', 'X', 0).arrival, 100);
  assert.deepEqual(route('A', 'C', 0).legs.map(l => l.to), ['Y', 'Z', 'X', 'C']);
});

test('three transfers are out of scope and invalid times fail loudly', () => {
  const route = makeRouter(network([
    trip('a', [['A', 0], ['B', 10]]),
    trip('b', [['B', 70], ['C', 80]]),
    trip('c', [['C', 140], ['D', 150]]),
    trip('d', [['D', 210], ['E', 220]])
  ]));
  assert.equal(route('A', 'D', 0).arrival, 150);
  assert.equal(route('A', 'E', 0), null);
  assert.throws(() => makeRouter(network([trip('bad', [['A', 100], ['B', 99]])])), /Non-monotone/);
  assert.throws(() => route('A', 'missing', 0), /Unknown platform/);
});

// Independent oracle. Enumerate every legal pair of events on each trip and
// settle (platform, rides taken) labels in chronological order. A relaxation
// can wait, walk and take a whole ride. Floyd–Warshall supplies walking times.
function oracle({ stops, trips, walks }) {
  const ids = stops.map(s => s.id);
  const n = ids.length;
  const dist = Array.from({ length: n }, (_, i) => ids.map((_, j) => i === j ? 0 : Infinity));
  const min = Array(n).fill(60);
  for (const { from, to, seconds } of walks) {
    const i = ids.indexOf(from), j = ids.indexOf(to);
    if (i === j) min[i] = seconds;
    else dist[i][j] = Math.min(dist[i][j], seconds);
  }
  for (let k = 0; k < n; k++) {
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        dist[i][j] = Math.min(dist[i][j], dist[i][k] + dist[k][j]);
      }
    }
  }
  const rides = [];
  for (const { calls } of trips) {
    for (let i = 0; i < calls.length; i++) {
      if (calls[i].pickup === false) continue;
      for (let j = i + 1; j < calls.length; j++) {
        if (calls[j].dropoff === false) continue;
        rides.push({
          from: ids.indexOf(calls[i].stop), dep: calls[i].dep,
          to: ids.indexOf(calls[j].stop), arr: calls[j].arr
        });
      }
    }
  }
  return (from, to, time, limit) => {
    const target = ids.indexOf(to);
    const best = new Float64Array((limit + 1) * n).fill(Infinity);
    const done = new Set();
    best[ids.indexOf(from)] = time;
    let arrival = Infinity;
    while (true) {
      let label, t = arrival;
      for (let i = 0; i < best.length; i++) {
        if (best[i] < t && !done.has(i)) {
          label = i;
          t = best[i];
        }
      }
      if (label === undefined) return arrival;
      done.add(label);
      const at = label % n;
      const count = Math.floor(label / n);
      arrival = Math.min(arrival, t + dist[at][target]);
      if (count === limit) continue;
      for (const ride of rides) {
        if (ride.arr >= arrival || ride.dep < t + (count ? min[at] : 0)) continue;
        if (t + dist[at][ride.from] <= ride.dep) {
          const next = (count + 1) * n + ride.to;
          best[next] = Math.min(best[next], ride.arr);
        }
      }
    }
  };
}

function checkJourney(net, from, to, time, maxRides, journey) {
  let at = from, now = time, earliest = time, rides = 0;
  for (const leg of journey.legs) {
    assert.equal(at, leg.from);
    assert.ok(leg.dep >= now);
    if (leg.type === 'walk') {
      assert.ok(net.walks.some(w => w.from === at && w.to === leg.to && w.seconds === leg.arr - leg.dep));
    } else {
      assert.ok(leg.dep >= earliest && leg.board < leg.alight);
      const { calls } = net.trips.find(t => t.id === leg.trip);
      const a = calls[leg.board], b = calls[leg.alight];
      assert.deepEqual([a.stop, b.stop, a.dep, b.arr], [at, leg.to, leg.dep, leg.arr]);
      assert.ok(a.pickup && b.dropoff);
      earliest = leg.arr + (net.walks.find(w => w.from === leg.to && w.to === leg.to)?.seconds ?? 60);
      rides++;
    }
    at = leg.to;
    now = leg.arr;
  }
  assert.equal(at, to);
  assert.equal(journey.arrival, now);
  assert.ok(rides <= maxRides);
}

const datasets = [
  ['toy', () => toy],
  ['GTFS', () => JSON.parse(readFileSync(new URL('../data/gtfs.json', import.meta.url), 'utf8'))]
];

for (const [name, load] of datasets) {
  test(name + ' • compare 64 seeded queries with exhaustive ride graph', ctx => {
    const net = load();
    const route = makeRouter(net);
    const compare = oracle(net);
    let seed = 20250417;
    const pick = n => Math.floor(((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2**32) * n);
    const counts = { unreachable: 0, walk: 0, ride: 0, transfer: 0 };
    for (let i = 0; i < 64; i++) {
      const a = pick(net.stops.length);
      const b = (a + 1 + pick(net.stops.length - 1)) % net.stops.length;
      const from = net.stops[a].id, to = net.stops[b].id;
      const time = net.meta.start + pick(net.meta.end - net.meta.start);
      const maxRides = i < 40 ? 3 : 1 + (i % 2);
      const result = route(from, to, time, { maxRides });
      assert.equal(result?.arrival ?? Infinity, compare(from, to, time, maxRides),
        JSON.stringify({ i, from, to, time, maxRides }));
      if (!result) counts.unreachable++;
      else {
        checkJourney(net, from, to, time, maxRides, result);
        const rides = result.legs.filter(l => l.type === 'ride').length;
        counts[rides === 0 ? 'walk' : rides === 1 ? 'ride' : 'transfer']++;
      }
    }
    ctx.diagnostic(JSON.stringify(counts));
    assert.ok(counts.ride > 0 && counts.transfer > 0);
  });
}

test('Southern Cross to Queensberry • trace through published stop sequences', () => {
  const net = JSON.parse(readFileSync(new URL('../data/gtfs.json', import.meta.url), 'utf8'));
  const journey = makeRouter(net)('17849', '19693', 25320);
  const records = journey.legs.map(leg => {
    if (leg.type === 'walk') return [leg.from, leg.to, leg.arr - leg.dep, leg.assumed];
    const { calls, service } = net.trips.find(t => t.id === leg.trip);
    return [leg.trip, service, calls[leg.board].seq, calls[leg.alight].seq, leg.dep, leg.arr];
  });
  assert.deepEqual(records, [
    ['03-86--8-T5-148797472', 'T5_2', 6, 10, 25440, 25800],
    ['17888', '19687', 193, true],
    ['03-6--8-T5-146660332', 'T5_2', 39, 42, 26280, 26580]
  ]);
  assert.equal(journey.arrival, 7 * 3600 + 23 * 60);
});

test('zero-second loops cannot send a rider back to a passed call', () => {
  const zero = stop => ({ from: stop, to: stop, seconds: 0 });
  const loop = trip('loop', [['E', 3], ['D', 3], ['F', 3], ['E', 3]]);
  const direct = makeRouter(network([loop], [zero('E')]));
  assert.equal(direct('F', 'D', 3), null);

  const tram = trip('tram', [['E', 3], ['D', 3], ['F', 3], ['G', 3]]);
  const link = trip('link', [['G', 3], ['E', 3]]);
  const walks = [zero('G'), zero('E')];
  assert.equal(makeRouter(network([tram, link], walks))('F', 'D', 3), null);

  // A separate vehicle reaching G at the same instant can still connect.
  const other = trip('other', [['F', 3], ['G', 3]]);
  const valid = makeRouter(network([tram, link, other], walks))('F', 'D', 3);
  assert.deepEqual(valid.legs.map(l => l.trip), ['other', 'link', 'tram']);
});
