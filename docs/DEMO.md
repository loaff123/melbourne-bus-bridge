# From a closed line to a passenger’s journey

## Silent storyboard · 45 seconds

Start in English with the default peak demand. Use the visible clock and the final on-time counts as separate readouts.

| Time | Screen action | Silent caption |
|---|---|---|
| 00–05 s | Show the opening map. Point to the dashed section of route 6. | Melbourne Central to Flinders Street. Two buses available. |
| 05–11 s | Select **Close this section**. Pause at 07:15. | On time drops from 99 to 12. There are 56 people waiting now. |
| 11–17 s | Tap the queue near Melbourne Central on Elizabeth Street, platform 17873. | 24 people are waiting here. |
| 17–24 s | Dismiss. Select **Compare plans** and let both maps play. | The same 120 passengers. The forecast gets 52 there on time, up from 19. |
| 24–32 s | Pause. Select **Passenger P012** below the outcomes. Scroll through the red events. | The bus fills at 07:20. After a detour, a tram connection slips away. |
| 32–40 s | Close the itinerary. Set Bus 1 to **Arts Precinct → RMIT**, **07:12**. Leave Bus 2 unchanged. | Moving one bus lifts your result to 37. |
| 40–45 s | Show the outcomes and highlight busiest-first. | The simplest rule wins this morning, 56 to 52. |

## Three scenarios to reproduce

**Normal — published trams.** Reset, select Peak and leave the section open. The deterministic simulation uses demand seed 11 and delay seed 19. Expect 99 on time out of 120 and 35 queued at 07:15. In the closed case without buses, 12 are on time and 56 are queued at the same clock reading. Selecting the waiting count lists every queue, including small queues hidden by the map at overview scale. Run `pnpm build && pnpm test:browser` for the full interaction.

**Edge — a transfer with no slack.** Run `node --test --test-name-pattern="exactly at the transfer minimum" tests/sim.test.js`. In this synthetic example the feeder arrives at second 35 after a five-second delay. The passenger needs 60 seconds. A second departure at 95 works. At 94 the passenger misses the last vehicle and waits to the cutoff. All waiting passengers stay in the denominator.

**Failure — a bus cannot be in two places.** Run `node --test --test-name-pattern="overlap, insufficient repositioning" tests/planner.test.js`. In the eight-stop network a bus is free at +860 s. It needs 115 s to move and 20 s to board. A departure at +994 s must raise a repositioning error. At +995 s it is feasible. The test passes when it rejects the first and accepts the second. The UI offers only legal departures.

## An itinerary that explains the count

Select the starter plan and choose P012. Compare the itinerary against [the event and source record](results/trace.json). The passenger starts at 07:06:58 at Arts Precinct platform 19684. Trip `03-6--8-T5-146660804` is scheduled there at 07:07:00, sequence 26. The simulated delay adds 18 seconds. The rider boards the southern fragment, alights at Flinders Street at 07:09:18 and fails to get a seat on Bus 1 at 07:20.

Assumed walks of 186 s and 216 s lead via 18175 to 17850. Tram 57 reaches 17854 at 07:33:58. A 283 s assumed walk reaches 19689 at 07:38:41. The 07:38 tram had left after a 14-second delay. The rider catches the bus on its second run and reaches RMIT at 07:44:05, after the 07:27:40 deadline. P012 contributes one arrival and zero on-time arrivals.

## Recount a headline number

Run `pnpm evaluate` to regenerate the default event archive. This check uses raw timestamps and the manifest. It ignores simulator flags and summary totals.

```sh
.venv/bin/python - <<'PY'
import gzip, json
with gzip.open('runs/study.json.gz', 'rt') as f:
    case = json.load(f)['runs'][0]
deadlines = {p['id']: p['deadline'] for p in case['passengers']}
def timely(name):
    return {e['id'] for e in case['outputs'][name]['events']
            if e['action'] == 'arrive' and e['time'] <= deadlines[e['id']]}
forecast, starter = map(timely, ('optimised', 'visitor'))
assert (len(deadlines), len(forecast), len(starter)) == (120, 52, 19)
print(len(forecast) - len(starter))
PY
```

The difference is **33**. It measures net additional on-time arrivals. Some people can be worse off even when this total rises. In peak draw 10001, switching from busiest-first to the forecast raised the total from 51 to 53 while reducing the Flinders Street 19685 count from 39 to 13. [The paired study](EVALUATION.md) includes a further counterexample where an earlier departure hurts performance.

## CV bullet

- Built a bilingual Melbourne tram disruption simulator for 95 platforms and 201 trips, cross-checked 128 journeys against an independent routing oracle and evaluated two-bus dispatch across 30 paired scenarios, averaging 15.1 more on-time arrivals per 120 simulated passengers than a fixed starter plan.
