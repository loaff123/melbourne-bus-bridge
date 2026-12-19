# Where the buses can go

Every bus movement, capacity and travel time below is a simulation assumption.
A platform ID stands for a nearby boarding point with immediate access to that
tram platform. The experiment treats the closure as a rail fault. Road access,
bus bays, street permissions, traffic, driver breaks and depot rosters have not
been verified.

## Melbourne duties

Bus 1 starts at Flinders Street Station (19685) and bus 2 at Melbourne Central
(19495), both at 07:00. Each has 20 seats and takes one assignment. Choose its
first departure at 07:12, 07:16, 07:20 or 07:24. The second departure repeats
the same route after a complete return cycle. All durations in the table are
seconds. See [scenario.js](../src/core/scenario.js) to edit the inputs.

| Route | Platforms in order | Loaded hop times | Empty return | Gap between departures | Initial empty run, bus 1 / 2 |
| --- | --- | --- | ---: | ---: | ---: |
| north | 19685 → 19686 → 19687 → 19689 → 19691 | 90, 100, 90, 75 | 355 | 1,030 | 0 / 237 |
| south | 19495 → 19497 → 19498 → 19499 → 19500 | 90, 100, 90, 100 | 380 | 1,080 | 237 / 0 |
| express | 19684 → 19685 → 19691 | 100, 300 | 400 | 1,080 | 106 / 343 |
| short | 19494 → 19495 → 19499 | 75, 250 | 325 | 930 | 306 / 69 |

The bus moves empty to its route origin, waits there if early, then dwells for
20 seconds before each departure including intermediate stops. The initial
move takes the great-circle distance in metres times 1.3 for street detours,
divided by 5 m/s and rounded up. Each outbound run ends in a 120-second turn,
a non-boardable return lasting the sum of the outbound hop times and a second
120-second turn at the origin. The second return and turn are included in
vehicle use and cost. For example, the north route takes
355 + 3 × 20 + 120 + 355 + 120 + 20 = 1,030 seconds from departure to departure.

[dispatchDuties](../src/core/planner.js) carries the vehicle's location and
clock through every move. The next assignment must allow time for repositioning
and boarding. Overlap, a short transfer, an invalid dispatch slot, and a final
turn after the simulation horizon all fail validation. Two different buses
may serve one stop simultaneously. The model assumes sufficient curb space.

## What the planner knows

The planner receives only the disrupted schedule, bus options, tram capacity
and an independently generated forecast. The peak forecast has 120 passengers
and seed 811. It contains no measured passenger counts. Realised delays and
queues from the evaluation runs are never passed to the planner. Forecast
simulations use scheduled tram times.

1. Compile the feasible assignments per vehicle and take their ordered
   Cartesian product. Four routes by four slots per bus give 256 pairs here.
2. Busiest-stop-first favours sending both buses to the origin platform with
   the most forecast trip starts. It prefers distinct slots, then the earliest
   pair and less empty travel. This baseline is always shortlisted.
3. Screen the pairs with a cheap direct-bus calculation. Count forecast riders
   who can board at their origin and alight at their destination. Reserve a
   seat on each occupied segment in departure order. Rank pairs by punctual
   riders, riders served, total wait and empty travel. Protect route variety by
   including a top-ranked pair for each unordered route combination while space
   remains, then fill in rank order. Walks, transfers and trams can change this
   ranking, so **the shortlist search is approximate**.
4. Run the full [event simulator](../src/core/sim.js) for each of the 12
   shortlisted pairs. Choose the highest on-time count. Break ties with lower
   total passenger wait, then lower worst origin mean wait, then fewer seconds
   of empty movement. A final tie keeps the first candidate. Wait includes
   unfinished queues up to the horizon. The winner on forecast demand can lose
   on a held-out run.

To compare the fast decision with all legal pairs on the same forecast, run
from the project root with the documented Node version. Change a slot or seat
count in the scenario and rerun to study the effect.

```sh
node --input-type=module <<'JS'
import feed from './data/gtfs.json' with { type: 'json' }
import { closeSection, config, forecast, limit, settings } from './src/core/scenario.js'
import { optimise } from './src/core/planner.js'
for (const size of [limit, Infinity]) {
  const { plan, score, evaluated, total } = optimise(closeSection(feed), config,
    forecast(feed), { limit: size, capacity: settings.capacity })
  console.log({ plan, score, evaluated, total })
}
JS
```

The score array stores negative on-time count followed by total wait, worst
mean wait and empty travel. All three durations use seconds. Exhaustive search
certifies only this restricted menu and forecast.

## Independent check on eight stops

Run `node --test tests/planner.test.js`. In the synthetic A–H network the tram
link C–D is cut. The walk via B and F and alternate tram still work, but cannot
meet the deadlines. Each bus starts at one end of the cut with one seat. It
runs twice in the chosen direction, either C → D or D → C. Departure slots
are 120, 180 and 480 seconds after 07:00. Crossing empty to start at the other
end takes 115 seconds, plus 20 seconds to load, so each vehicle has five legal
choices. The independent test explicitly lists them and checks all 25 pairs.

For each direction one rider starts at +100 and must arrive by +300. Another
starts at +420 and must arrive by +680. A ride takes 120 seconds. The gap
between departures is 120 + 60 + 120 + 60 + 20 = 380 seconds. A separate seat
calculation assigns riders in order to the first available departure in their
direction. It checks every on-time count against the simulation. For plans
delivering all four, each wait is known directly, so the same calculation
breaks ties without using the planner or simulator.

The best pair departs in opposite directions at +120 and repeats at +500.
Each origin contributes waits of 20 and 80 seconds. All four arrive on time,
total wait is 200 seconds, the worst origin mean is 50 seconds, and four
empty returns cost 480 seconds. A second duty in the opposite direction
can depart at +995, while +994 fails by one second.

### A synthetic trade-off

Give each bus two seats and one run. Three riders at C and two at D all
start at +100 and are due at +360. Sending both buses to C gets three people
there on time. Splitting the buses gains two at D but leaves one at C late.
The regression test runs both plans through the event simulator.

| Policy | C on time | D on time | Overall |
| --- | ---: | ---: | ---: |
| Busiest first | 3/3 | 0/2 | 3/5 |
| Best feasible pair | 2/3 | 2/2 | 4/5 |
