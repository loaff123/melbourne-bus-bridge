// Paired, offline policy experiment. Only the forecast is passed to a planner.
// Keep the measured run archive separate from deterministic public evidence.
import { parseArgs } from 'node:util';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { replay, checkMetrics } from './audit.js';
import { simulate } from '../src/core/sim.js';
import { busiestFirst, optimise, dispatch } from '../src/core/planner.js';
import { closeSection, demand, config, visitor, settings, forecast, limit } from '../src/core/scenario.js';

const profiles = ['peak', 'dispersed', 'outlying'];
const policies = ['normal', 'closure', 'busiest', 'optimised', 'visitor'];
const round = n => Math.round(n * 1000) / 1000;

function argumentsFor(defaultDelay) {
  const { values } = parseArgs({
    options: {
      seed: {type:'string', default:'11'}, 'delay-seed': {type:'string', default:String(defaultDelay)},
      profile: {type:'string', default:'peak'}, count: {type:'string', default:'120'},
      pairs: {type:'string', default:'30'}
    }
  });
  function number(name, min, max) {
    const n = Number(values[name]);
    if (!Number.isInteger(n) || n < min || n > max) throw Error('Invalid --' + name);
    return n;
  }
  if (!profiles.includes(values.profile)) throw Error('Expected --profile peak, dispersed or outlying');
  return { seed: number('seed', 0, 2**32-1), delaySeed: number('delay-seed', 0, 2**32-1),
    profile: values.profile, count: number('count', 0, 500), pairs: number('pairs', 1, 60) };
}

export function settingsFor({ seed, delaySeed, profile, count, pairs }) {
  const cases = [{ seed, delaySeed, profile, count }];
  let d = 10001, t = 90001;
  for (let i = 0; i < pairs; i++) {
    if (d === seed) d++;
    if (t === delaySeed) t++;
    cases.push({ seed: d++, delaySeed: t++, profile: profiles[i % profiles.length], count });
  }
  return cases;
}

export function distribution(values) {
  const sorted = [...values].sort((a,b) => a - b);
  const p = f => sorted[Math.ceil(f * sorted.length) - 1];
  return {
    min: sorted[0], p10:p(.1), p50:p(.5), p90:p(.9), max:sorted.at(-1),
    mean:round(values.reduce((a,b) => a+b, 0) / values.length)
  };
}

export function pairedSummary(rows, a, b) {
  const delta = rows.map(r => r.policies[a].onTime - r.policies[b].onTime);
  const {seed, delaySeed, profile} = rows[delta.indexOf(Math.min(...delta))];
  return {
    onTimeDelta: distribution(delta), wins: delta.filter(v => v > 0).length,
    losses: delta.filter(v => v < 0).length, ties: delta.filter(v => !v).length,
    worst: { seed, delaySeed, profile }
  };
}

export function tradeoff(after, before) {
  if (after.onTime <= before.onTime) return null;
  for (const [stop, group] of Object.entries(after.byStop)) {
    const old = before.byStop[stop];
    if (old.onTime > group.onTime) {
      return { stop, total:group.total, before:old.onTime, after:group.onTime,
        overallBefore:before.onTime, overallAfter:after.onTime };
    }
  }
  return null;
}

export function studySummary(study) {
  const { feedSHA256, meta, runs, planner } = study;
  const metrics = ['onTime', 'arrived', 'waiting', 'meanWait', 'worstWait'];
  const [demo, ...heldOut] = runs.map(({settings, outputs}) => ({
    ...settings,
    policies:Object.fromEntries(policies.map(name => [name, {
      ...Object.fromEntries(metrics.map(key => [key, outputs[name].stats[key]])),
      worstStop: outputs[name].stats.worstStop
    }]))
  }));
  const strata = {};
  for (const profile of ['all', ...profiles]) {
    const rows = heldOut.filter(r => profile === 'all' || r.profile === profile);
    if (!rows.length) continue;
    const byPolicy = {};
    for (const policy of policies) {
      byPolicy[policy] = Object.fromEntries(metrics.map(key => [
        key, distribution(rows.map(r => r.policies[policy][key]))
      ]));
    }
    strata[profile] = {
      pairs: rows.length, byPolicy,
      optimisedMinus: Object.fromEntries(policies.filter(p => p !== 'optimised').map(
        baseline => [baseline, pairedSummary(rows, 'optimised', baseline)]
      ))
    };
  }
  let example;
  for (const baseline of ['busiest','visitor','closure']) {
    for (const { settings, outputs } of runs.slice(1)) {
      const diff = tradeoff(outputs.optimised.stats, outputs[baseline].stats);
      if (diff) { example = { settings, baseline, ...diff }; break; }
    }
    if (example) break;
  }
  return {
    feedSHA256, serviceDate:meta.date, capacity:study.capacity,
    planner: { evaluated:planner.evaluated, total:planner.total, exact:planner.exact },
    dispatches:Object.fromEntries(policies.map(k => [k, study.policies[k].plan])),
    demo, tradeoff:example, strata, heldOut
  };
}

// Pick a complete, auditable journey with as many informative transitions as possible.
export function itinerary(study) {
  const { passengers, outputs, settings } = study.runs[0];
  const originals = new Map(study.tripIndices.normal.map(t => [t.id, t]));
  const stops = new Map(study.stops.map(s => [s.id,s.name]));
  let best;
  for (const name of ['optimised', 'visitor', 'closure', 'normal']) {
    const policy = study.policies[name];
    const trips = new Map([...study.tripIndices[policy.index], ...policy.buses].map(t => [t.id, t]));
    for (const person of passengers) {
      const log = outputs[name].events.filter(e => e.id === person.id);
      const boards = log.filter(e => e.action === 'board');
      if (log.at(-1)?.action !== 'arrive' || !boards.some(e => trips.get(e.trip).mode !== 'bus')) continue;
      const score = 5 * boards.some(e => trips.get(e.trip).mode === 'bus')
        + 3 * log.some(e => e.action === 'walk') + 2 * log.some(e => ['missed','full'].includes(e.action))
        + boards.length;
      if (best && score <= best.score) continue;
      const events = log.map(e => {
        const record = { ...e, platform:stops.get(e.stop) };
        if (['board', 'alight', 'full', 'missed'].includes(e.action)) {
          const t = trips.get(e.trip);
          const origin = t.mode === 'bus' ? 'assumed bus' : 'GTFS';
          const sourceId = t.sourceId ?? t.id;
          const call = t.calls[e.index];
          const sourceCall = originals.get(sourceId)?.calls.find(c => c.seq === e.seq);
          record.evidence = { origin, sourceId, call, sourceCall, delaySeconds:outputs[name].delays[e.trip] };
        } else if (e.action === 'walk') {
          record.evidence = study.walks.find(w => w.from === e.stop && w.to === e.to);
        }
        return record;
      });
      best = { score, trace:{ settings, policy:name, plan:policy.plan, person, events } };
    }
  }
  return best?.trace ?? null;
}

export function runStudy(options) {
  const raw = readFileSync('data/gtfs.json');
  const normal = JSON.parse(raw);
  const closed = closeSection(normal);
  const {capacity} = settings;
  const start = performance.now();
  const predicted = forecast(normal);
  const planner = optimise(closed, config, predicted, { limit, capacity });
  const plans = { normal:null, closure:null, busiest:busiestFirst(closed, config, predicted),
    optimised:planner.plan, visitor };
  const study = {
    feedSHA256:createHash('sha256').update(raw).digest('hex'), meta:normal.meta,
    stops:normal.stops, walks:normal.walks, tripIndices:{normal:normal.trips, closed:closed.trips},
    capacity, config, predicted, planner, planningMs:round(performance.now()-start), policies:{}, runs:[]
  };
  const networks = {};
  for (const [name, plan] of Object.entries(plans)) {
    const index = name === 'normal' ? 'normal' : 'closed';
    const duty = plan ? dispatch(closed, config, plan) : { timelines:[], emptySeconds:0 };
    networks[name] = duty.network ?? (name === 'normal' ? normal : closed);
    const buses = networks[name].trips.filter(t => t.mode === 'bus');
    study.policies[name] = { index, plan, buses, timelines:duty.timelines, emptySeconds:duty.emptySeconds };
  }
  for (const scenario of settingsFor(options)) {
    const passengers = demand(normal, scenario);
    const outputs = {};
    for (const name of policies) {
      const t0 = performance.now();
      const { events, stats, delays } = simulate(networks[name], passengers, { capacity, delaySeed:scenario.delaySeed });
      const runtimeMs = round(performance.now()-t0);
      checkMetrics(replay(passengers, events, normal.meta.end), stats);
      outputs[name] = { events, stats, delays, runtimeMs };
    }
    study.runs.push({ settings:scenario, passengers, outputs });
  }
  study.elapsedMs = round(performance.now()-start);
  return study;
}

function main() {
  const study = runStudy(argumentsFor(settings.delaySeed));
  mkdirSync('runs', { recursive:true });
  writeFileSync('runs/study.json.gz', gzipSync(JSON.stringify(study)));
  const summary = studySummary(study);
  const trace = itinerary(study);
  const paths = process.argv.length === 2 ? ['runs','docs/results'] : ['runs'];
  for (const output of paths) {
    mkdirSync(output, { recursive:true });
    for (const [name, data] of [['paired',summary], ['trace',trace]]) {
      writeFileSync(output + '/' + name + '.json', JSON.stringify(data, null, 2) + '\n');
    }
  }
  console.table(summary.demo.policies);
  console.log(study.runs.length - 1, 'held-out pairs. Optimised minus visitor', summary.strata.all.optimisedMinus.visitor);
  console.log('Measured', study.elapsedMs, 'ms. Archive runs/study.json.gz. Summary and trace in', paths.join(' and '));
}
if (import.meta.main) main();
