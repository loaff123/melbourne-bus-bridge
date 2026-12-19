// Platform IDs are from the frozen Melbourne GTFS slice. Clocks are local
// seconds from service midnight. 'route' for a replacement bus is a duty key.
export const settings = { capacity: 24, delaySeed: 19 };
export const limit = 12;
const at = (min) => 25200 + min * 60;
export const config = {
  starts: ['19685', '19495'],
  capacity: 20,
  dwell: 20,
  turnaround: 120,
  cycles: 2,
  slots: [12, 16, 20, 24].map(at),
  routes: [
    { id: 'north', stops: ['19685', '19686', '19687', '19689', '19691'], times: [90, 100, 90, 75] },
    { id: 'south', stops: ['19495', '19497', '19498', '19499', '19500'], times: [90, 100, 90, 100] },
    { id: 'express', stops: ['19684', '19685', '19691'], times: [100, 300] },
    { id: 'short', stops: ['19494', '19495', '19499'], times: [75, 250] },
  ],
};
export const visitor = [
  { route: 'north', dep: at(20) },
  { route: 'south', dep: at(24) },
];
export const section = [
  ['19685', '19686', '19687', '19689'],
  ['19495', '19497', '19498', '19499'],
];

// Split at the closed edges and remove the interior stops. A separate
// scheduled vehicle starts from the far terminal. There is no through ride.
export function closeSection(network) {
  const trips = network.trips.flatMap((t) => {
    if (t.route !== '6') return [t];
    const closed = section[Number(t.direction)];
    const parts = [[], []];
    for (const c of t.calls) {
      const index = closed.indexOf(c.stop);
      if (index > 0 && index < closed.length - 1) continue;
      const end = t.direction === '0' ? ['19689', '19691', '19693'] : ['19499', '19500'];
      parts[+end.includes(c.stop)].push(c);
    }
    return parts.flatMap((calls, i) =>
      calls.length < 2
        ? []
        : [
            {
              ...t,
              id: t.id + '/' + i,
              sourceId: t.id,
              startsOutside: i === 0 && t.startsOutside,
              endsOutside: i === 1 && t.endsOutside,
              calls: calls.map((c, j) => ({
                ...c,
                pickup: c.pickup && j < calls.length - 1,
                dropoff: c.dropoff && j > 0,
              })),
            },
          ],
    );
  });
  return { ...network, trips };
}

// (origin, destination, weight, minutes allowed). A mixture of both sides
// of the cut, through movements and unaffected trips. No observed ridership.
const central = [
  ['19685', '19689', 24, 15],
  ['19685', '19691', 12, 17],
  ['19495', '19499', 21, 15],
  ['19495', '19500', 7, 19],
  ['19686', '19691', 6, 15],
  ['19497', '19499', 5, 13],
  ['19684', '19691', 5, 21],
  ['19494', '19499', 5, 18],
];
const outer = [
  ['17906', '17915', 2, 25],
  ['17848', '17894', 2, 27],
  ['19693', '19500', 3, 30],
  ['17856', '17877', 2, 22],
  ['18055', '19691', 3, 35],
  ['18104', '18179', 2, 25],
  ['17894', '17903', 1, 29],
];

export function demand(network, { seed = 11, profile = 'peak', count = 120 } = {}) {
  if (!['peak', 'dispersed', 'outlying'].includes(profile)) throw new Error('Unknown profile');
  if (!Number.isSafeInteger(count) || count < 0 || !Number.isSafeInteger(seed))
    throw new Error('Invalid demand settings');
  let state = seed >>> 0;
  const rand = () => (state = (Math.imul(1664525, state) + 1013904223) >>> 0) / 4294967296;
  const { start, end } = network.meta;
  const pairs = [
    ...central,
    ...outer.map(([a, b, w, t]) => [a, b, w * (profile === 'outlying' ? 12 : 1), t]),
  ];
  const total = pairs.reduce((s, p) => s + p[2], 0);
  return Array.from({ length: count }, (_, i) => {
    let card = rand() * total;
    const [from, to, , budget] = pairs.find((p) => (card -= p[2]) < 0);
    // One late passenger in a full-sized sample tests right censoring at 09:30.
    if (count >= 100 && i === count - 1)
      return {
        id: 'P' + String(count).padStart(3, '0'),
        from: '19685',
        to: '19691',
        start: end - 15,
        deadline: end + 885,
      };
    const onset =
      profile === 'dispersed' || rand() < 0.1
        ? start + Math.floor(rand() * (end - start))
        : start + 120 + Math.floor((rand() + rand()) * 410);
    return {
      id: 'P' + String(i + 1).padStart(3, '0'),
      from,
      to,
      start: onset,
      deadline: onset + budget * 60 + Math.floor(rand() * 181) - 90,
    };
  });
}

export function forecast(network) {
  return demand(network, { seed: 811, profile: 'peak', count: 120 });
}
