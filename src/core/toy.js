// An intentionally small, fictitious network. All times are service-day seconds.
const start = 7 * 3600;
const end = 8 * 3600;
const stops = [
  ['A', 0, 0], ['B', 1, 0], ['C', 2, 0], ['D', 3, 0], ['E', 4, 0],
  ['F', 1, 0.25], ['G', 1.5, 1], ['H', 2.5, 1]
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
        })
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
    { from: 'F', to: 'B', seconds: 90, assumed: true }
  ],
  trips: [...trips('1', 'ABCDE', 0, 10, 2), ...trips('2', 'FGHD', 5, 15, 3)]
};
