# Passenger simulation

The [event engine](../src/core/sim.js) runs locally in both the demo and the
study. Every passenger, seat limit, delay and dispatch decision is simulated.
Only the scheduled tram calls and the source records described in
[DATA.md](DATA.md) come from the feed.

## What a rider knows

The closure starts before the first passenger enters. Each person learns the
closure and any replacement timetable when their journey begins. The engine
receives the service that can actually run. [The scenario](../src/core/scenario.js)
splits route 6 at the two sides of the cut, removes interior calls and drops
pieces shorter than two calls. The final call of a piece cannot board, and the
first cannot discharge. A vehicle is assumed available for each surviving
piece on its own side. No through ride, stock transfer across the cut, or
physical tram reversing manoeuvre is simulated.

At the origin a passenger requests the earliest scheduled arrival with up to
three rides, ignoring crowding and future delays. The [router](ROUTING.md)
carries a person along directed platform walks. A rider can begin walking on
alighting. The next boarding must be at least 60 seconds after alighting,
unless the previous platform has an explicit transfer minimum. Walking counts
towards the minimum. First boarding has no transfer penalty.

A passenger sticks to this itinerary until a planned departure is missed or
full. A delayed feeder can make a connection impossible. If the connection
runs late as well, the rider may still catch it. A miss is logged once the
departure has happened and the person is at its platform. They replan using
the current time, position, transfer minimum and remaining ride budget.
Departures that failed for this passenger are excluded by trip ID. The
passenger does not chase a different tram whose scheduled departure has
already passed, even if that tram is also delayed. A rider with no remaining
path waits at their current platform until the observation window closes.

## Events and seats

Time is integer seconds from service-day midnight. Each tram has an assumed
24 places available to these passengers at its first retained call, with no
additional external boardings. Each replacement bus has 20 seats. The
capacity of an individual trip overrides the simulation default. See
[PLANNING.md](PLANNING.md) for vehicle dwell, deadheading and turns.

A nonzero delay seed assigns each original tram trip a deterministic offset
from 0 to 120 seconds. Both pieces of a cut trip use the original ID, so a
policy change preserves the same shock. The offset applies to all scheduled
arrivals and departures on that run. A zero seed means timetable operation.
The tests can override individual delays. Buses follow their planned clock.
These assumptions omit delay propagation, interactions in traffic, and
crowding effects on dwell.

The simulation uses a time-ordered heap. A boarding attempt represents the
vehicle departure. The matching alighting event occurs on arrival, before
dwell. No passenger state changes at calls where everyone stays on board.

1. At a given second, release starting passengers, alight riders and complete
   walks. Update their plans or start any following walks.
2. Board eligible people in order of readiness at the platform, then queue
   entry time, then ascending passenger ID. The last seat goes to the first
   eligible person in this order. A denial preserves priority while the
   person remains on that platform. Walking to another platform starts a new
   queue position. Same-second retries can still use unoccupied places.
3. When consecutive calls on one vehicle share a timestamp, process them in
   trip order, with new alightings before boardings at each later call.
   A zero-second transfer can reach another service in that second unless
   that vehicle has already advanced beyond the relevant call.
4. A test passenger can have an optional one-off `withdrawAt` time. They
   leave only if still waiting after the events at this second. No patience
   cutoff is applied to the standard demand.

After each event a transition ledger checks the five disjoint state sets and
the number riding against vehicle occupancy. Only the ledger can move a
person between sets. It rejects unknown calls, duplicate starts or boarding,
forbidden pickup and drop-off, broken walks, premature transfers, too many
rides and vehicle overload. Before a person's start they count as waiting
off-platform, with no public queue entry or measured wait. Their first
`start` event puts them on the map. A trace can be checked again with
`auditEvents(network, passengers, events, { capacity, delays, end })`.

## Reading the results

- An on-time arrival is an `arrive` event by the passenger's deadline,
  including equality. The denominator is all generated journeys, including
  anyone still waiting, walking, riding or withdrawn at the cutoff.
- Wait is time in the waiting state, including stationary transfer buffers.
  Walking and riding are excluded. An unfinished wait contributes only up
  to the cutoff. The event at the cutoff itself is included. A person still
  aboard does not receive an inferred arrival.
- Mean wait divides waiting seconds by all generated passengers. The worst
  platform is the **origin** whose passengers average the longest total wait
  across their journeys. Equal means use the lexically smaller platform ID.
  Map queues instead show where each waiting person is physically located.
- Full and missed counts measure incidents. A person may have several.
  Summary statistics are rebuilt from the ordered events, passenger records
  and end time. The [independent replay](../scripts/audit.js) groups by
  passenger and checks each measured interval separately.

## Change an input

Run `node --test tests/sim.test.js` for the regression cases. In the
eight-stop fixture below two people start together. One seat forces the
second person to wait ten minutes for the next tram. Two seats let both
reach E by 07:09. Change the deadline or available places and run again.

```sh
node --input-type=module <<'JS'
import { simulate } from './src/core/sim.js'
import { toy } from './src/core/toy.js'
const start = toy.meta.start
const people = ['1', '2'].map(id => ({
  id, start, from: 'A', to: 'E', deadline: start + 9 * 60
}))
for (const capacity of [1, 2]) {
  const { stats, events } = simulate(toy, people, { capacity })
  console.log(capacity, stats.onTime, stats.waitSeconds)
  console.table(events.filter(e => e.id === '2'))
}
JS
```

### Regression history

An early version reset queue priority after a full tram. In a three-person
test, a later arrival with a lower ID overtook a person already waiting. The
engine now preserves the original platform queue time. Another test exposed
a false miss after a zero-duration ride with an explicit zero-second transfer.
The revised check tracks how far that vehicle has progressed.

The reverse mistake also matters. Suppose a one-seat tram calls at A, B, C,
D at seconds 10, 20, 20, 30. A passenger rides A to C. Processing *all*
alightings at second 20 before *all* boardings would wrongly give a rider at
B the occupied seat. The regression case checks that B is refused and a new
rider at C gets the seat.

A stress test generates 500 seven-stop networks with seed 7001, repeated
platforms, tied calls and zero- or one-second transfers. An initial run found
three impossible plans in 6,000 individual queries. On a loop the router
could suggest boarding an earlier call of the same vehicle after it had
already passed. The [router regression](../tests/router.test.js) separates
those histories. After the fix all 6,000 individual traces realised the
scheduled arrival or agreed there was no path. The test then replays all
12 people together on each network with one seat per vehicle and a delay
seed per network. This is an integration check. The separate
[graph comparison](ROUTING.md) tests earliest-arrival optimality.
