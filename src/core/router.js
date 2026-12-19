// RAPTOR with a separate pattern per trip. This deliberately avoids assuming
// FIFO between trips (overtaking), or a unique occurrence of each platform.
export function transferSeconds({ walks = [] }, stop) {
  return walks.find(w => w.from === stop && w.to === stop)?.seconds ?? 60;
}

// Resolve directed paths once, retaining the actual edges for the itinerary.
// Self links describe a transfer minimum, not another way to walk to a stop.
function footpaths(n, index, walks) {
  const edges = Array.from({ length: n }, () => []);
  for (const w of walks) {
    if (!Number.isFinite(w.seconds) || w.seconds < 0) throw new Error('Invalid walk duration');
    if (w.from !== w.to) edges[index(w.from)].push({ ...w, dest: index(w.to) });
  }
  return edges.map((_, source) => {
    const paths = new Array(n);
    const queue = [source];
    paths[source] = { dest: source, seconds: 0, via: [] };
    for (let i = 0; i < queue.length; i++) {
      const path = paths[queue[i]];
      for (const edge of edges[path.dest]) {
        const dest = edge.dest;
        const seconds = path.seconds + edge.seconds;
        if (paths[dest] && paths[dest].seconds <= seconds) continue;
        paths[dest] = { dest, seconds, via: [...path.via, edge] };
        queue.push(dest);
      }
    }
    return paths.filter(Boolean);
  });
}

// Labels link back to a boarding decision. Only expand the winning itinerary.
function itinerary(answer) {
  const legs = [];
  for (let label = answer; label; label = label.prev) {
    for (let j = label.path.via.length - 1, arr = label.arrival; j >= 0; j--) {
      const { from, to, seconds, assumed = true } = label.path.via[j];
      legs.push({ type: 'walk', from, to, dep: arr - seconds, arr, assumed });
      arr -= seconds;
    }
    if (label.trip) {
      const { trip, board, alight } = label;
      const a = trip.calls[board], b = trip.calls[alight];
      legs.push({
        type: 'ride', trip: trip.id, route: trip.route, board, alight,
        from: a.stop, to: b.stop, dep: a.dep, arr: b.arr
      });
    }
  }
  return { arrival: answer.arrival, legs: legs.reverse() };
}

export function makeRouter(network) {
  const { stops, trips, walks = [] } = network;
  const n = stops.length;
  const ids = new Map(stops.map((s, i) => [s.id, i]));
  if (ids.size !== n) throw new Error('Duplicate platform');
  function index(id) {
    const i = ids.get(id);
    if (i === undefined) throw new Error('Unknown platform ' + id);
    return i;
  }
  const paths = footpaths(n, index, walks);
  const buffer = stops.map(s => transferSeconds(network, s.id));
  const patterns = trips.map(trip => {
    const platforms = trip.calls.map((call, i, calls) => {
      if (!(call.arr <= call.dep) || (i && call.arr < calls[i-1].dep)) {
        throw new Error('Non-monotone times on ' + trip.id);
      }
      return index(call.stop);
    });
    return { trip, platforms };
  });

  return function route(from, to, time, { maxRides = 3, exclude, readyAt = time } = {}) {
    const source = index(from), target = index(to);
    let answer;
    const initial = new Array(n);

    function spread(next, at, timeHere, canBoard, prev, trip, board, alight, rides) {
      for (const path of paths[at]) {
        const arrival = timeHere + path.seconds;
        if (answer && arrival > answer.arrival) continue;
        const dest = path.dest;
        const ready = Math.max(arrival, canBoard);
        const walked = (prev?.walked ?? 0) + path.seconds;
        const current = next[dest];
        // Final arrival has no transfer penalty. For another ride compare by
        // ready time instead, which can favour a walk from a nearby platform.
        const finish = dest === target && (!answer || arrival < answer.arrival ||
          (rides === answer.rides && walked < answer.walked));
        const improve = !current || ready < current.ready ||
          (ready === current.ready && walked < current.walked);
        if (finish || improve) {
          const label = { arrival, ready, walked, rides, path, prev, trip, board, alight };
          if (finish) answer = label;
          if (improve) next[dest] = label;
        }
      }
    }
    spread(initial, source, time, readyAt, null, null, null, null, 0);
    let groups = [{ labels: initial, blocked: [] }];
    const limit = Math.min(maxRides, 3);
    for (let round = 1; round <= limit && groups.length; round++) {
      const previous = groups;
      groups = [];
      for (const { labels, blocked } of previous) {
        const landed = new Array(n);
        let changed = false;
        for (const { trip, platforms } of patterns) {
          if (exclude?.has(trip.id) || blocked.includes(trip)) continue;
          let prev, board, separate;
          for (let k = 0; k < platforms.length; k++) {
            const p = platforms[k];
            const c = trip.calls[k];
            if (answer && c.arr >= answer.arrival) break;
            if (prev && c.dropoff !== false) {
              // Only a zero-duration hop AND transfer can make a past
              // departure appear catchable. Keep those histories apart so
              // a tied arrival on a different vehicle can still connect.
              if (round < limit && !buffer[p] && c.arr === trip.calls[k - 1].dep) {
                if (!separate) {
                  separate = new Array(n);
                  groups.push({ labels: separate, blocked: [...blocked, trip] });
                }
                // A later reboarding of this trip is dominated by staying on.
                spread(separate, p, c.arr, c.arr, prev, trip, board, k, round);
              } else {
                const best = landed[p];
                if (!best || c.arr < best.arr || (c.arr === best.arr && prev.walked < best.prev.walked)) {
                  landed[p] = { arr: c.arr, prev, trip, board, alight: k };
                  changed = true;
                }
              }
            }
            const candidate = labels[p];
            if (c.pickup !== false && candidate && candidate.ready <= c.dep &&
                (!prev || candidate.walked < prev.walked)) {
              prev = candidate;
              board = k;
            }
          }
        }
        if (!changed) continue;
        const next = new Array(n);
        for (let p = 0; p < n; p++) {
          if (landed[p]) {
            const { arr, prev, trip, board, alight } = landed[p];
            spread(next, p, arr, arr + buffer[p], prev, trip, board, alight, round);
          }
        }
        groups.push({ labels: next, blocked });
      }
    }
    return answer ? itinerary(answer) : null;
  };
}
