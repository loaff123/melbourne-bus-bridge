# Earliest arrival

Run `node --test tests/router.test.js` from the project root. The Southern Cross test checks the published trip IDs and stop sequences below. To change the query, use this example with Node.js in the same directory.

```sh
node --input-type=module <<'JS'
import data from './data/gtfs.json' with { type: 'json' };
import { makeRouter } from './src/core/router.js';
const route = makeRouter(data);
console.log(route('17849', '19693', 7 * 3600 + 2 * 60, { maxRides: 3 }));
JS
```

## Worked journey from the timetable

This uncrowded journey uses normal service on Tuesday 22 December 2026, Melbourne time. Both trips have service ID `T5_2` in `trips.txt`. In `calendar.txt` Tuesday is active with start and end date `20261222`. No matching exception in `calendar_dates.txt` removes this service. The following four calls were checked against the original tram archive in [the data notes](DATA.md). Their pickup and drop-off codes are all 0. Platform names and positions are from `stops.txt`.

| Local time | Step | Evidence or assumption |
| --- | --- | --- |
| 07:02:00 | Start at Southern Cross Station on Bourke St, platform ID 17849. | Assumed start, no access walk. |
| 07:04:00 | Board tram 86 to Bundoora RMIT. | `stop_times.txt` trip `03-86--8-T5-148797472`, sequence 6, platform 17849. |
| 07:10:00 | Alight at Swanston St on Bourke St. | Same trip, sequence 10, platform 17888. |
| 07:13:13 | Reach Bourke Street Mall on Swanston St. | Assumed walk 17888 → 19687. Use the unrounded distance of approximately 122.4 m at 1.2 m/s, add 90 s, then round up. Total 193 s. |
| 07:18:00 | Board tram 6 to Moreland. | Trip `03-6--8-T5-146660332`, sequence 39, platform 19687. |
| 07:23:00 | Alight at Queensberry St on Swanston St. | Same trip, sequence 42, platform 19693. |

The transfer allows eight minutes. Walking takes 193 s, exceeding the 60 s minimum by itself, leaving 287 s to wait. Total elapsed time is 21 minutes, including 2 minutes of initial waiting, 11 minutes on trams and the 8-minute transfer. This is an illustration of the timetable model with no capacity limit and no delays. It does not establish which connection a real passenger would make.

## How the router works

[The routing code](../src/core/router.js) adapts [RAPTOR by Delling, Pajor and Werneck](https://www.microsoft.com/en-us/research/publication/round-based-public-transit-routing/). For this small sample each trip has its own pattern. This increases scans but handles overtaking without a FIFO assumption across trips.

1. [Extraction](../scripts/extract_gtfs.py) resolves the [GTFS schedule](https://gtfs.org/documentation/schedule/reference/) calendar, exceptions, platform IDs, path directions and stop sequences for one service date. Times are seconds since service-day midnight. A time such as 25:00 stays at 90,000 seconds. The pinned tram `transfers.txt` has no records. Extraction stops for review if new transfer rules appear.
2. Precompute the shortest allowed walking chains, preserving each directed edge and its assumption flag. Initial walking needs no transfer buffer. Reachability is limited to the supplied graph. Walk chains may be longer than the direct-link distance threshold and are not an accessibility guarantee.
3. Scan the calls of each trip in order for each boarding round. Only the previous round can supply a boarding label. The alighting test precedes pickup at each call, so disembarking requires a later call, even on a loop or tied timestamp. Boarding and alighting restrictions do not prevent staying aboard.
4. For each alighting platform and compatible trip history keep the earliest arrival of this round. Spread arrivals along directed walks before the next round. A boarding is allowed exactly at the ready time or later. The required interval is the larger of walk time and the minimum at the alighting platform. The assumed 60 s minimum can be replaced by a self-link, including zero. A final walk pays no boarding penalty.
5. Return the earliest final arrival over zero to three rides. At equal arrival prefer fewer rides. Local ties favour less walking without promising a globally shortest walk. If unreachable return `null`. Trip IDs can be excluded on replanning. The simulator carries over the remaining ride budget and actual ready time. Only the simulator handles capacity, delay and end-of-window censoring.

An earliest arrival at a platform does not always give the earliest possible onward boarding. In one test a passenger arrives at X at second 100 and must wait 90 s. Arriving at Y at second 110 and walking 15 s to X with a 60 s minimum permits boarding at second 170. The direct arrival would miss it. This is why physical arrival and boarding readiness are separate labels.

A second counterexample occurs when a zero-second trip visits E, D, F and E at the same timestamp. A time-only transfer rule incorrectly allows F → E followed by E → D on the very same tram. The rider would have to board at an earlier call. When a hop and its onward transfer minimum are both zero, the router separates histories that used that trip and excludes it from those onward searches. Staying aboard always covers any valid later reboarding. Arrivals on another vehicle at the same instant remain eligible. The test covers a direct loop and one with an intermediate ride. Neither the pinned sample nor the eight-stop exercise has this ambiguity.

## Hand check and independent oracle

[The fictitious network](../src/core/toy.js) serves A–B–C–D–E every 10 minutes from 07:00 and F–G–H–D every 15 minutes from 07:05 in both directions. Hops take 2 and 3 minutes respectively. Walking B ↔ F takes 90 s. The test keeps both sides of a C–D cut in service. Starting at A at 07:00, normal arrival at E is 07:08. With the cut, arrive at B at 07:02, walk to F by 07:03:30, board at 07:05 and arrive at D at 07:14. The next eastbound departure from D is 07:16 and reaches E at 07:18. A two-ride limit makes this detour infeasible.

The independent check in [the test suite](../tests/router.test.js) enumerates all permissible pickup and later drop-off pairs, computes walking distances with Floyd–Warshall and settles a graph of platform and ride-count states in chronological order. Earlier time dominates within one such state because the minimum depends only on the alighting platform. It shares the input data but no path or label code with the router. Each returned journey is also checked against its trip calls and walking edges.

The fixed random seed is 20250417 for each network. The first 40 queries allow three rides. Another 24 vary the limit between one and two. The sample includes near-end departures, so a retained trip may complete after the window.

| Dataset | Queries matched | No journey | Walk only | One ride | Two or three rides |
| --- | ---: | ---: | ---: | ---: | ---: |
| Eight-stop exercise | 64 / 64 | 11 | 0 | 45 | 8 |
| Melbourne GTFS | 64 / 64 | 5 | 7 | 38 | 14 |
