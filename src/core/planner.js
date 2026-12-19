import { simulate } from './sim.js';

// All clocks and durations are integral service-day seconds. Only schedule
// conflicts are skipped during enumeration. Bad input must fail visibly.
class ScheduleConflict extends Error {}

function integer(value, min = 0) {
  return Number.isSafeInteger(value) && value >= min;
}

function platform(network, id) {
  const stop = network.stops.find(s => s.id === id);
  if (!stop || !Number.isFinite(stop.lat) || !Number.isFinite(stop.lon)) {
    throw new Error('Missing platform or coordinates: ' + id);
  }
  return stop;
}

export function initialTravel(network, from, to) {
  const a = platform(network, from);
  const b = platform(network, to);
  const r = Math.PI / 180;
  const h = Math.sin((a.lat - b.lat) * r / 2) ** 2
    + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((a.lon - b.lon) * r / 2) ** 2;
  const metres = 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(h)));
  return Math.ceil(metres * 1.3 / 5); // assumed road detour factor and 18 km/h
}

function settings(network, config) {
  const c = { capacity: 20, dwell: 20, turnaround: 120, cycles: 2, ...config };
  const { start, end } = network.meta;
  if (!integer(start) || !integer(end, start + 1)) throw new Error('Invalid window');
  if (!integer(c.capacity, 1) || !integer(c.cycles, 1) ||
      !integer(c.dwell) || !integer(c.turnaround)) throw new Error('Invalid bus settings');
  if (c.starts.length !== 2) throw new Error('Two starting platforms required');
  if (!c.slots.length || c.slots.some(t => !integer(t)) ||
      new Set(c.slots).size !== c.slots.length) throw new Error('Invalid dispatch slots');
  if (!c.routes.length || new Set(c.routes.map(r => r.id)).size !== c.routes.length) {
    throw new Error('Expected distinct bus routes');
  }
  c.starts.forEach(id => platform(network, id));
  for (const route of c.routes) {
    if (typeof route.id !== 'string' || !route.id || route.stops.length < 2 ||
        route.times.length !== route.stops.length - 1 ||
        route.times.some(t => !integer(t, 1))) throw new Error('Invalid bus route or hop times');
    route.stops.forEach(id => platform(network, id));
  }
  return c;
}

// Compile in vehicle order, never in trip order. Following the vehicle even
// when empty prevents teleporting it between successive pieces of work.
function vehicle(network, config, index, assignments) {
  const { capacity, cycles, dwell, turnaround } = config;
  const bus = index + 1;
  const timeline = [], trips = [];
  let clock = network.meta.start;
  let position = config.starts[index];
  let emptySeconds = 0;
  for (const assignment of assignments) {
    const { route, dep } = assignment;
    const path = config.routes.find(r => r.id === route);
    if (!path || !config.slots.includes(dep)) throw new Error('Unknown bus route or slot');
    const origin = path.stops[0];
    const reposition = initialTravel(network, position, origin);
    const back = path.times.reduce((a, b) => a + b, 0);

    function advance(type, seconds, to = position, trip) {
      if (!integer(seconds) || clock + seconds > network.meta.end) {
        throw new ScheduleConflict('Bus duty exceeds service window');
      }
      if (seconds > 0) timeline.push({
        bus, route, type, from: position, to, start: clock, end: clock + seconds,
        ...(trip && { trip })
      });
      if (type === 'empty') emptySeconds += seconds;
      clock += seconds;
      position = to;
    }

    if (clock > dep - dwell) throw new ScheduleConflict('Bus duties overlap or miss initial dwell');
    if (clock + reposition > dep - dwell) throw new ScheduleConflict('Impossible bus repositioning');
    advance('empty', reposition, origin);
    advance('idle', dep - dwell - clock);
    for (let cycle = 0; cycle < cycles; cycle++) {
      const id = 'bus-' + bus + '-' + (trips.length + 1);
      const calls = [];
      path.stops.forEach((stop, i) => {
        if (i > 0) advance('ride', path.times[i - 1], stop, id);
        const arr = clock;
        const pickup = i < path.stops.length - 1;
        if (pickup) advance('dwell', dwell, stop, id);
        calls.push({ stop, arr, dep: clock, pickup, dropoff: i > 0, seq: i + 1 });
      });
      trips.push({ id, bus, route, mode: 'bus', capacity, calls });
      advance('turnaround', turnaround);
      advance('empty', back, origin);
      advance('turnaround', turnaround);
    }
  }
  return { timeline, trips, emptySeconds };
}

function combine(network, vehicles) {
  const trips = [...network.trips, ...vehicles.flatMap(v => v.trips)];
  if (new Set(trips.map(t => t.id)).size !== trips.length) throw new Error('Duplicate trip ID');
  return {
    network: { ...network, trips },
    timelines: vehicles.map(v => v.timeline),
    emptySeconds: vehicles[0].emptySeconds + vehicles[1].emptySeconds
  };
}

// Additional assignments are supported to audit overlap and relocation.
// The playable decision space is exactly one assignment per bus.
export function dispatchDuties(network, config, duties) {
  if (duties.length !== 2 || duties.some(d => !Array.isArray(d) || !d.length)) {
    throw new Error('Assign duties to both buses');
  }
  const c = settings(network, config);
  return combine(network, duties.map((d, i) => vehicle(network, c, i, d)));
}

export function dispatch(network, config, plan) {
  return dispatchDuties(network, config, plan.map(a => [a]));
}

function catalogue(network, config) {
  const c = settings(network, config);
  const choices = c.starts.map((_, i) => {
    const options = [];
    for (const { id: route } of c.routes) {
      for (const dep of c.slots) {
        const assignment = { route, dep };
        try {
          options.push({ assignment, ...vehicle(network, c, i, [assignment]) });
        } catch (error) {
          if (!(error instanceof ScheduleConflict)) throw error;
        }
      }
    }
    return options;
  });
  return choices[0].flatMap(a => choices[1].map(b => ({
    plan: [a.assignment, b.assignment],
    vehicles: [a, b],
    empty: a.emptySeconds + b.emptySeconds
  })));
}

export function legalPlans(network, config) {
  return catalogue(network, config).map(row => row.plan);
}

function ascending(a, b) {
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return 0;
}

// The observed queue is deliberately absent. Count forecast origins, favour
// two departures at different times from the busiest feasible starting stop.
function busiest(rows, config, forecast) {
  if (!rows.length) throw new Error('No legal pair of bus duties');
  const counts = new Map();
  for (const p of forecast) counts.set(p.from, (counts.get(p.from) ?? 0) + 1);
  const origin = new Map(config.routes.map(r => [r.id, r.stops[0]]));
  function key({ plan: [a, b], empty }) {
    const x = origin.get(a.route), y = origin.get(b.route);
    return [-(counts.get(x) ?? 0) - (counts.get(y) ?? 0), +(x !== y),
      +(a.dep === b.dep), Math.min(a.dep, b.dep), Math.max(a.dep, b.dep), empty];
  }
  return rows.reduce((best, row) => ascending(key(row), key(best)) < 0 ? row : best);
}

export function busiestFirst(network, config, forecast) {
  return busiest(catalogue(network, config), config, forecast).plan;
}

// Cheap screening only. Ignore transfers and trams, allow a forecast rider
// a single bus ride from their own platform, and reserve seats by segment.
function proxy(row, demand) {
  const departures = row.vehicles.flatMap(v => v.trips).flatMap(({ calls, capacity }) => {
    const seats = calls.map(() => capacity);
    return calls.slice(0, -1).map(({ stop, dep }, i) => ({ calls, seats, stop, dep, i }));
  }).sort((a, b) => a.dep - b.dep);
  const served = new Set();
  let punctual = 0, wait = 0;
  for (const { calls, seats, stop, dep, i } of departures) {
    for (const p of demand.get(stop) ?? []) {
      if (p.start > dep || !seats[i]) break;
      if (served.has(p)) continue;
      const j = calls.findIndex((c, k) => k > i && c.stop === p.to);
      if (j < 0 || seats.slice(i, j).includes(0)) continue;
      for (let k = i; k < j; k++) seats[k]--;
      served.add(p);
      punctual += +(calls[j].arr <= p.deadline);
      wait += dep - p.start;
    }
  }
  return [-punctual, -served.size, wait, row.empty];
}

function screen(rows, config, forecast, limit) {
  const demand = new Map();
  for (const p of [...forecast].sort((a, b) => a.start - b.start)) {
    if (!demand.has(p.from)) demand.set(p.from, []);
    demand.get(p.from).push(p);
  }
  const ranked = rows.map(row => ({ row, key: proxy(row, demand) }))
    .sort((a, b) => ascending(a.key, b.key));
  const selected = new Set([busiest(rows, config, forecast)]);
  const groups = new Set();
  // Protect route diversity before using remaining slots for timing variants.
  for (const { row } of ranked) {
    if (selected.size === limit) break;
    const group = JSON.stringify(row.plan.map(a => a.route).sort());
    if (groups.has(group)) continue;
    groups.add(group);
    selected.add(row);
  }
  for (const { row } of ranked) {
    if (selected.size === limit) break;
    selected.add(row);
  }
  return [...selected];
}

export function optimise(network, config, forecast, { limit = 10, capacity } = {}) {
  if (limit !== Infinity && !integer(limit, 1)) throw new Error('Invalid shortlist size');
  const candidates = catalogue(network, config);
  if (!candidates.length) throw new Error('No legal pair of bus duties');
  const exact = candidates.length <= limit;
  const shortlist = exact ? candidates : screen(candidates, config, forecast, limit);
  let best;
  for (const { plan, vehicles } of shortlist) {
    const run = combine(network, vehicles);
    const { stats } = simulate(run.network, forecast, { capacity, delaySeed: 0 });
    const score = [-stats.onTime, stats.waitSeconds, stats.worstWait, run.emptySeconds];
    if (!best || ascending(score, best.score) < 0) best = { plan, stats, score };
  }
  return { ...best, exact, total: candidates.length, evaluated: shortlist.length,
    shortlist: shortlist.map(r => r.plan) };
}
