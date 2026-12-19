// An intentionally small, fictitious network. All times are service-day seconds.
const start = 7 * 3600;
const end = 8 * 3600;
const stops = [
  ['A', 0, 0],
  ['B', 1, 0],
  ['C', 2, 0],
  ['D', 3, 0],
  ['E', 4, 0],
  ['F', 1, 0.25],
  ['G', 1.5, 1],
  ['H', 2.5, 1],
].map(([id, x, y]) => ({ id, name: 'Stop ' + id, lon: 145 + x * 0.005, lat: -37.8 + y * 0.004 }));

function trips(route, path, offset, interval, minutes) {
  const result = [];
  for (let t = start + offset * 60; t < end; t += interval * 60) {
    for (const order of [[...path], [...path].reverse()]) {
      result.push({
        id: 'toy-' + route + '-' + order[0] + '-' + t,
        route,
        calls: order.map((stop, i) => {
          const arr = t + minutes * 60 * i;
          return { stop, arr, dep: arr, pickup: true, dropoff: true, seq: i + 1 };
        }),
      });
    }
  }
  return result;
}

export const toy = {
  meta: { date: '2025-06-03', start, end, synthetic: true },
  stops,
  walks: [
    { from: 'B', to: 'F', seconds: 90, assumed: true },
    { from: 'F', to: 'B', seconds: 90, assumed: true },
  ],
  trips: [...trips('1', 'ABCDE', 0, 10, 2), ...trips('2', 'FGHD', 5, 15, 3)],
};

// Split only the C–D edge. These same four people and two one-seat buses
// are used by the interactive exercise and the independent planner test.
export const toyClosed = {
  ...toy,
  trips: toy.trips.flatMap((t) => {
    if (t.route !== '1') return t;
    const k = t.calls[0].stop === 'A' ? 3 : 2;
    return [
      { ...t, calls: t.calls.slice(0, k) },
      { ...t, id: t.id + '-2', calls: t.calls.slice(k) },
    ];
  }),
};
export const toyService = {
  starts: ['C', 'D'],
  capacity: 1,
  dwell: 20,
  turnaround: 60,
  cycles: 2,
  slots: [120, 180, 480].map((n) => start + n),
  routes: [
    { id: 'east', stops: ['C', 'D'], times: [120] },
    { id: 'west', stops: ['D', 'C'], times: [120] },
  ],
};
export const toyRiders = ['C', 'D'].flatMap((from) =>
  [
    [100, 300],
    [420, 680],
  ].map(([release, due], i) => ({
    id: from + (i + 1),
    from,
    to: from === 'C' ? 'D' : 'C',
    start: start + release,
    deadline: start + due,
  })),
);
