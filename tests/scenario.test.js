import { test } from 'node:test';
import assert from 'node:assert/strict';
import { config, visitor, demand, closeSection, section, forecast } from '../src/core/scenario.js';
import network from '../data/gtfs.json' with { type: 'json' };

test('no route 6 tram crosses the cut, even on a boundary trip', () => {
  const changed = closeSection(network);
  const pieces = changed.trips.filter((t) => t.route === '6');
  assert.ok(pieces.length > 0);
  for (const t of pieces) {
    const ids = t.calls.map((c) => c.stop);
    assert.ok(t.sourceId && ids.length >= 2);
    assert.ok(section.flat().filter((id) => ids.includes(id)).length <= 1);
    assert.ok(!ids.some((s) => ['19686', '19687', '19497', '19498'].includes(s)));
    assert.equal(t.calls.at(-1).pickup, false);
    assert.equal(t.calls[0].dropoff, false);
    assert.ok(
      ids.every((s) => network.trips.find((a) => a.id === t.sourceId).calls.some((c) => c.stop === s)),
    );
  }
});
test('cohorts reproducible, all directed endpoints exist, independent forecast', () => {
  const ids = new Set(network.stops.map((s) => s.id));
  for (const profile of ['peak', 'dispersed', 'outlying']) {
    const p = demand(network, { profile });
    assert.deepEqual(p, demand(network, { profile }));
    assert.notDeepEqual(p, forecast(network));
    for (const r of p) {
      assert.ok(ids.has(r.from) && ids.has(r.to));
      assert.ok(r.start >= network.meta.start && r.start < network.meta.end && r.deadline > r.start);
    }
  }
  assert.throws(() => demand(network, { count: -1 }));
  assert.equal(demand(network, { count: 0 }).length, 0);
  assert.ok(visitor.every((b) => config.slots.includes(b.dep)));
});
