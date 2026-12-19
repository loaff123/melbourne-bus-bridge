// A second implementation of the displayed metrics. No router, simulator, planner
// or summary imports. Integrate each passenger's own state intervals separately.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';

export function replay(passengers, events, end) {
  const logs = new Map(passengers.map(p => [p.id, []]));
  assert.equal(logs.size, passengers.length, 'duplicate passenger');
  const counts = {
    total: passengers.length, onTime: 0, arrived: 0, waiting: 0, walking: 0, riding: 0,
    withdrawn: 0, waitSeconds: 0, full: 0, missed: 0, byStop: {}, queues: {}
  };
  for (const event of events) {
    assert.ok(logs.has(event.id), 'unknown passenger');
    logs.get(event.id).push(event);
    if (event.action === 'full' || event.action === 'missed') counts[event.action]++;
  }
  for (const p of passengers) {
    const log = logs.get(p.id);
    assert.ok(log[0]?.action === 'start' && log[0].time === p.start, 'missing or wrong start');
    const cohort = counts.byStop[p.from] ??= { total: 0, onTime: 0, arrived: 0, waitSeconds: 0 };
    cohort.total++;
    for (let i = 0; i < log.length; i++) {
      const e = log[i];
      const seconds = (log[i + 1]?.time ?? end) - e.time;
      assert.ok(seconds >= 0, 'event order or cutoff');
      if (e.state === 'waiting') cohort.waitSeconds += seconds;
      if (e.state === 'arrived' || e.state === 'withdrawn') {
        assert.equal(i, log.length - 1, 'event after terminal state');
      }
    }
    const last = log.at(-1);
    counts[last.state]++;
    if (last.state === 'waiting') (counts.queues[last.stop] ??= []).push(p.id);
    if (last.state === 'arrived') {
      assert.equal(last.stop, p.to);
      cohort.arrived++;
      if (last.time <= p.deadline) {
        cohort.onTime++;
        counts.onTime++;
      }
    }
  }
  for (const cohort of Object.values(counts.byStop)) {
    cohort.meanWait = cohort.waitSeconds / cohort.total;
    counts.waitSeconds += cohort.waitSeconds;
  }
  counts.meanWait = counts.waitSeconds / (counts.total || 1);
  counts.worstStop = Object.keys(counts.byStop).sort().sort(
    (a, b) => counts.byStop[b].meanWait - counts.byStop[a].meanWait
  )[0] ?? null;
  counts.worstWait = counts.byStop[counts.worstStop]?.meanWait ?? 0;
  return counts;
}

function sortedQueues(queues) {
  return Object.fromEntries(Object.entries(queues).map(([key, ids]) => [key, [...ids].sort()]));
}

export function checkMetrics(measured, reported) {
  for (const [key, value] of Object.entries(measured)) {
    if (key === 'queues') {
      assert.deepEqual(sortedQueues(value), sortedQueues(reported.queues), 'queues');
    } else if (key === 'byStop') {
      assert.deepEqual(Object.keys(value).sort(), Object.keys(reported.byStop).sort(), 'cohorts');
      for (const [stop, group] of Object.entries(value)) {
        for (const [field, result] of Object.entries(group)) {
          assert.equal(result, reported.byStop[stop][field], stop + ' ' + field);
        }
      }
    } else {
      assert.equal(value, reported[key], key);
    }
  }
}

function auditStudy() {
  const study = JSON.parse(gunzipSync(readFileSync('runs/study.json.gz')));
  const raw = readFileSync('data/gtfs.json');
  assert.equal(study.feedSHA256, createHash('sha256').update(raw).digest('hex'));
  const feed = JSON.parse(raw);
  const originals = new Map(feed.trips.map(trip => [trip.id, trip]));
  let audited = 0, calls = 0;
  for (const [name, policy] of Object.entries(study.policies)) {
    const trips = new Map([...study.tripIndices[policy.index], ...policy.buses].map(t => [t.id, t]));
    for (const run of study.runs) {
      const { events, stats, delays } = run.outputs[name];
      for (const trip of trips.values()) {
        const expected = trip.mode === 'bus' ? 0 : run.outputs.normal.delays[trip.sourceId ?? trip.id];
        assert.equal(delays[trip.id], expected, 'unpaired delay for ' + trip.id);
      }
      const result = replay(run.passengers, events, feed.meta.end);
      checkMetrics(result, stats);
      if (run === study.runs[0]) {
        console.log(name, result.onTime + '/' + result.total, 'on time,', result.waiting, 'waiting at cutoff');
      }
      audited++;
      for (const e of events) {
        if (e.action !== 'board' && e.action !== 'alight') continue;
        const t = trips.get(e.trip);
        const call = t.calls[e.index];
        const source = t.mode === 'bus' ? call : originals.get(t.sourceId ?? t.id).calls.find(c => c.seq === e.seq);
        assert.equal(call.seq, e.seq);
        assert.equal(call.stop, e.stop);
        assert.equal(source.stop, e.stop);
        const field = e.action === 'board' ? 'dep' : 'arr';
        assert.equal(source[field] + delays[e.trip], e.time, 'call time for ' + e.trip);
        calls++;
      }
    }
  }
  console.log('Verified', audited, 'event logs and', calls, 'board/alight calls against the timetable and bus plans.');
}

if (import.meta.main) auditStudy();
