import { makeRouter, transferSeconds } from './router.js';

const states = {
  start: 'waiting', queue: 'waiting', full: 'waiting', missed: 'waiting',
  alight: 'waiting', walk: 'walking', board: 'riding',
  arrive: 'arrived', withdraw: 'withdrawn'
};
const check = (ok, reason) => { if (!ok) throw new Error(reason); };
const compareIds = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const validTime = t => Number.isSafeInteger(t) && t >= 0;

// One stable shock per original tram run. Adding a bus cannot reshuffle tram delays.
function tramDelay(seed, id) {
  if (!seed) return 0;
  let x = seed | 0;
  for (const c of String(id)) x = Math.imul(x ^ c.charCodeAt(0), 16777619);
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  return ((x ^ (x >>> 16)) >>> 0) % 121;
}

function service(network, { capacity = 24, delaySeed = 0, delays = {} }) {
  const trips = new Map();
  for (const trip of network.trips) {
    const id = trip.id, seats = trip.capacity ?? capacity;
    const delay = Object.hasOwn(delays, id) ? delays[id] :
      trip.mode === 'bus' ? 0 : tramDelay(delaySeed, trip.sourceId ?? id);
    check(!trips.has(id), 'Duplicate trip');
    check(validTime(delay) && validTime(seats), 'Invalid delay or capacity');
    // GTFS may round several adjacent calls to the same second. A later call
    // cannot release a seat until all preceding departures have happened.
    const wave = [];
    let last = -1, depth = 0;
    for (const { arr, dep } of trip.calls) {
      check(validTime(arr) && validTime(dep) && arr >= last && dep >= arr,
        'Invalid call order');
      depth = last === arr ? depth + 1 : 0;
      wave.push(depth);
      if (dep > arr) depth = 0;
      last = dep;
    }
    trips.set(id, { trip, delay, seats, wave, progress: -1, riders: new Set() });
  }
  return trips;
}

// Every passenger belongs to precisely one set, including pre-start passengers
// waiting off-platform. The only mutations of these sets happen in apply().
function ledger(network, passengers, trips, end) {
  const people = new Map();
  const groups = new Map([...new Set(Object.values(states))].map(k => [k, new Set()]));
  const stops = new Set(network.stops.map(s => s.id));
  for (const person of passengers) {
    const { id, start, deadline, from, to, withdrawAt } = person;
    check(!people.has(id), 'Duplicate passenger');
    check(stops.has(from) && stops.has(to), 'Unknown passenger stop');
    check(validTime(start) && start <= end && validTime(deadline) && deadline >= start,
      'Invalid passenger time');
    check(withdrawAt == null || (validTime(withdrawAt) && withdrawAt >= start),
      'Invalid withdrawal time');
    people.set(id, { person, state: 'waiting', stop: from, rides: 0, readyAt: start });
    groups.get('waiting').add(id);
  }

  let clock = -1, aboard = 0;
  function apply(e) {
    const { id, time, stop, state, action } = e;
    const p = people.get(id);
    check(p && validTime(time) && time >= clock && time <= end, 'Invalid event time or ID');
    check(states[action] === state, 'Wrong event state');
    clock = time;
    const { person, last } = p;
    check(last ? action !== 'start' : action === 'start' && time === person.start,
      'Missing or duplicate start');
    if (p.state === 'riding') {
      check(action === 'alight' && e.trip === last.trip, 'Duplicate boarding or missing alight');
    } else if (p.state === 'walking') {
      check(time === last.until && stop === last.to && ['queue', 'walk', 'arrive'].includes(action),
        'Impossible transfer after walk');
    } else {
      check(p.state === 'waiting' && p.stop === stop && action !== 'alight', 'Invalid state or stop');
    }

    if (action === 'board' || action === 'alight' || action === 'full' || action === 'missed') {
      const run = trips.get(e.trip), call = run?.trip.calls[e.index];
      check(call && call.stop === stop, 'Unknown trip call');
      if (action === 'alight') {
        check(e.index > last.index && call.dropoff !== false && time === call.arr + run.delay,
          'Invalid alighting');
        check(run.riders.delete(id), 'Passenger missing on vehicle');
        run.progress = Math.max(run.progress, e.index);
        aboard--;
        p.readyAt = time + transferSeconds(network, stop);
      } else {
        const departure = call.dep + run.delay;
        check(call.pickup !== false, 'Pickup forbidden');
        if (action === 'missed') {
          check(time >= departure, 'Premature missed connection');
        } else {
          check(time === departure && time >= p.readyAt && p.rides < 3 && e.index >= run.progress,
            'Impossible transfer or extra boarding');
          run.progress = e.index;
          if (action === 'full') {
            check(run.riders.size === run.seats, 'Vehicle still has seats');
          } else {
            check(!run.riders.has(id), 'Duplicate boarding');
            check(run.riders.size < run.seats, 'Vehicle overload');
            run.riders.add(id);
            aboard++;
            p.rides++;
          }
        }
      }
    } else if (action === 'walk') {
      check(network.walks.some(w => w.from === stop && w.to === e.to &&
        time + w.seconds === e.until), 'Impossible walk');
    } else if (action === 'arrive') {
      check(stop === person.to && e.onTime === (time <= person.deadline), 'Wrong arrival');
    } else if (action === 'withdraw') {
      check(time === person.withdrawAt, 'Invalid withdrawal');
    }

    check(groups.get(p.state).delete(id) && !groups.get(state).has(id), 'Duplicate state');
    groups.get(state).add(id);
    p.state = state;
    p.last = e;
    p.stop = stop;
    let count = 0;
    for (const members of groups.values()) count += members.size;
    check(count === people.size && groups.get('riding').size === aboard,
      'Passenger conservation failed');
  }
  return { people, apply };
}

export function auditEvents(network, passengers, events, options = {}) {
  const end = options.end ?? network.meta.end;
  const book = ledger(network, passengers, service(network, options), end);
  for (const event of events) book.apply(event);
  for (const p of book.people.values()) check(p.last, 'Passenger never released');
  return true;
}

// Minimum heap. Phase 0 releases alighters and walkers, phase 1 attempts
// boarding in FIFO order, phase 2 applies optional patience cutoffs.
function before(a, b) {
  return (a.time - b.time || a.wave - b.wave || a.phase - b.phase ||
    a.ready - b.ready || a.joined - b.joined ||
    compareIds(a.p.person.id, b.p.person.id)) < 0;
}

function agenda(end) {
  const heap = [];
  function add(event) {
    if (event.time > end) return;
    let i = heap.length;
    while (i) {
      const parent = (i - 1) >> 1;
      if (!before(event, heap[parent])) break;
      heap[i] = heap[parent];
      i = parent;
    }
    heap[i] = event;
  }
  function take() {
    const first = heap[0], tail = heap.pop();
    if (heap.length) {
      let i = 0;
      while (2 * i + 1 < heap.length) {
        let next = 2 * i + 1;
        if (next + 1 < heap.length && before(heap[next + 1], heap[next])) next++;
        if (!before(heap[next], tail)) break;
        heap[i] = heap[next];
        i = next;
      }
      heap[i] = tail;
    }
    return first;
  }
  return { add, take };
}

export function simulate(network, passengers, options = {}) {
  const end = options.end ?? network.meta.end;
  const trips = service(network, options);
  const { people, apply } = ledger(network, passengers, trips, end);
  const route = makeRouter(network);
  const events = [], pending = agenda(end);

  function emit(p, time, stop, action, detail) {
    const event = { id: p.person.id, time, stop, action, state: states[action], ...detail };
    apply(event);
    events.push(event);
  }
  for (const p of people.values()) {
    pending.add({ p, time: p.person.start, wave: 0, phase: 0, kind: 'start' });
    if (p.person.withdrawAt != null) {
      pending.add({ p, time: p.person.withdrawAt, wave: Infinity, phase: 2, kind: 'withdraw' });
    }
  }

  // Keep the published itinerary until an actual failure. Delays never enter
  // the route query. A failed departure triggers a fresh search at that stop.
  function advance(p, time, stop, wave, replan, retry = false) {
    if (stop === p.person.to) {
      emit(p, time, stop, 'arrive', { onTime: time <= p.person.deadline });
      return;
    }
    if (replan) {
      p.legs = route(stop, p.person.to, time, {
        readyAt: p.readyAt, maxRides: 3 - p.rides, exclude: p.exclude
      })?.legs ?? [];
      p.index = 0;
    }
    const leg = p.legs[p.index++];
    if (!leg) {
      emit(p, time, stop, 'queue'); // No remaining service. Censor at end.
      return;
    }
    check(stop === leg.from, 'Disconnected itinerary');
    if (leg.type === 'walk') {
      const until = time + leg.arr - leg.dep;
      emit(p, time, stop, 'walk', { to: leg.to, assumed: leg.assumed, until });
      pending.add({ p, time: until, stop: leg.to, wave: until === time ? wave : 0,
        phase: 0, kind: 'walked' });
      return;
    }
    const run = trips.get(leg.trip);
    const call = run.trip.calls[leg.board], departure = call.dep + run.delay;
    const depWave = call.dep === call.arr ? run.wave[leg.board] : 0;
    // A denial does not move a rider to the back of the same platform queue.
    // Changing platforms does, as does getting off a vehicle.
    if (!retry) p.joined = time;
    const ready = Math.max(p.joined, p.readyAt);
    const missed = departure < Math.max(time, ready);
    const when = Math.max(time, departure);
    const detail = { trip: leg.trip, route: leg.route, mode: run.trip.mode ?? 'tram',
      index: leg.board, seq: call.seq };
    emit(p, time, stop, 'queue', { ...detail, until: leg.dep });
    pending.add({ p, time: when, kind: 'attempt', phase: 1, ready, joined: p.joined,
      wave: when === time ? Math.max(depWave, wave) : depWave,
      run, leg, detail, missed });
  }

  for (let task; (task = pending.take());) {
    const { p, time, wave, kind, run, leg, detail } = task;
    if (p.state === 'withdrawn') continue;
    if (kind === 'start') {
      emit(p, time, p.stop, 'start');
      advance(p, time, p.stop, wave, true);
    } else if (kind === 'walked') {
      advance(p, time, task.stop, wave, false);
    } else if (kind === 'withdraw') {
      if (p.state === 'waiting') emit(p, time, p.stop, 'withdraw');
    } else if (kind === 'attempt') {
      // A zero-second transfer can still catch a different service in this
      // second, provided that service has not advanced to a later call.
      const missed = task.missed || run.progress > leg.board;
      if (missed || run.riders.size === run.seats) {
        emit(p, time, p.stop, missed ? 'missed' : 'full', detail);
        (p.exclude ??= new Set()).add(leg.trip);
        advance(p, time, p.stop, wave, true, true);
      } else {
        const call = run.trip.calls[leg.alight], arrival = call.arr + run.delay;
        emit(p, time, p.stop, 'board', { ...detail, to: leg.to });
        pending.add({ p, kind: 'alight', stop: call.stop, time: arrival,
          wave: Math.max(run.wave[leg.alight], arrival === time ? wave + 1 : 0), phase: 0,
          detail: { ...detail, index: leg.alight, seq: call.seq } });
      }
    } else {
      emit(p, time, task.stop, 'alight', detail);
      advance(p, time, task.stop, wave, false);
    }
  }
  return {
    events,
    stats: summarize(passengers, events, end),
    delays: Object.fromEntries([...trips].map(([id, run]) => [id, run.delay]))
  };
}

export function snapshot(events, time = Infinity) {
  const byId = Object.create(null), queues = Object.create(null);
  for (const event of events) {
    if (event.time > time) break;
    byId[event.id] = event;
  }
  for (const e of Object.values(byId)) {
    if (e.state === 'waiting') (queues[e.stop] ??= []).push(e.id);
  }
  return { byId, queues };
}

export function summarize(passengers, events, end) {
  const counts = { waiting: 0, riding: 0, walking: 0, arrived: 0, withdrawn: 0 };
  const byStop = Object.create(null), waits = new Map(), last = new Map();
  let full = 0, missed = 0, onTime = 0, waitSeconds = 0;
  for (const e of events) {
    if (e.time > end) break;
    const prev = last.get(e.id);
    if (prev?.state === 'waiting') waits.set(e.id, (waits.get(e.id) ?? 0) + e.time - prev.time);
    last.set(e.id, e);
    if (e.action === 'full') full++;
    if (e.action === 'missed') missed++;
  }
  for (const { id, from, deadline } of passengers) {
    const group = byStop[from] ??= {
      stop: from, total: 0, arrived: 0, onTime: 0, waitSeconds: 0, meanWait: 0
    };
    group.total++;
    const e = last.get(id);
    if (!e) {
      counts.waiting++; // Off-platform before release. No accrued wait.
      continue;
    }
    counts[e.state]++;
    if (e.state === 'arrived') {
      group.arrived++;
      if (e.time <= deadline) {
        group.onTime++;
        onTime++;
      }
    }
    const wait = (waits.get(id) ?? 0) + (e.state === 'waiting' ? end - e.time : 0);
    group.waitSeconds += wait;
    waitSeconds += wait;
  }
  let worstStop = null, worstWait = 0;
  for (const group of Object.values(byStop)) {
    group.meanWait = group.waitSeconds / group.total;
    if (worstStop === null || group.meanWait > worstWait ||
      (group.meanWait === worstWait && group.stop < worstStop)) {
      worstStop = group.stop;
      worstWait = group.meanWait;
    }
  }
  const total = passengers.length;
  return { total, ...counts, onTime, full, missed, waitSeconds,
    meanWait: total ? waitSeconds / total : 0,
    worstStop, worstWait, byStop, queues: snapshot(events, end).queues };
}
