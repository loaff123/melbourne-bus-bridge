# How well did two buses work?

In the default scenario, the forecast-based plan delivered **52 of 120** passengers by their deadlines. The visitor's initial choices delivered **19**, and the simpler busiest-stop rule delivered **56**. On that morning the busiest-stop rule would have been the better call.

These are results from a bounded offline experiment on the [published tram timetable](DATA.md). Every passenger, bus, closure, seat limit, deadline and delay is simulated or assumed. Nothing here estimates performance across Melbourne.

## Reproduce and inspect

Run from the project root with Node 24. No network requests or package installs are needed for these scripts.

```sh
node scripts/evaluate.js
node scripts/audit.js
node --test tests/evaluation.test.js
```

The first command regenerates the two public evidence files. The audit reads the full local archive and checks the feed checksum, matched tram delays, event outcomes and actual call times. The test reruns the entire experiment in memory and checks it against the committed evidence.

* [Paired results](results/paired.json) include dispatch times, the demo row, one row per held-out draw, and distributions overall and by demand profile.
* [Passenger trace](results/trace.json) includes the published stop sequences, simulated delay, terminal changes, walking edges and assumed bus calls.
* `runs/study.json.gz` is a local, gzip-compressed JSON export. Its `tripIndices` hold normal and disrupted trip calls. Each entry in `policies` selects an index and adds its own bus calls and vehicle timelines. Each `runs[i]` holds one shared passenger manifest and the settings for all five policies. Look under `outputs[policy]` for events, delays and `stats.byStop`. Times are seconds since Melbourne service midnight. The measured fields `planningMs`, `elapsedMs` and `runtimeMs` vary by machine. Overall elapsed time includes planning and event checks and excludes reading inputs, compression and writing output.

Change the demo inputs and number of paired replications with flags. The following command keeps all outputs under `runs/`. Each evaluation replaces the previous local archive. A trace is `null` if no completed journey includes a tram.

```sh
node scripts/evaluate.js --seed 35 --delay-seed 22 --profile dispersed --count 80 --pairs 6
node scripts/audit.js
```

## Five policies, matched passenger by passenger

The [scenario](../src/core/scenario.js) fixes the closure, candidate routes, departure slots and original visitor plan. The forecast is a separate peak sample of 120 riders, seed 811. Both planning rules see the same forecast, the clipped timetable and the closure. They receive zero delays during planning. They choose once before any evaluation manifest is generated. The [planner](PLANNING.md) evaluates 12 of 256 feasible pairs in the full simulator, so the result is approximate.

| Policy | Bus 1 | Bus 2 | Demo on time / 120 | Mean wait per person |
|---|---|---|---:|---:|
| Normal trams | — | — | 99 | 379 s |
| Closure only | — | — | 12 | 515 s |
| Busiest first | North 07:12 | North 07:16 | 56 | 420 s |
| Forecast search | Express 07:12 | South 07:12 | 52 | 533 s |
| Visitor default | North 07:20 | South 07:24 | 19 | 601 s |

The demo uses peak seed 11 with delay seed 19. The held-out study excludes this draw. It uses demand seeds 10001–10030 paired in order with delay seeds 90001–90030. Profiles cycle through peak, dispersed and outlying. A specific tram keeps its delay when split by the closure or compared across policies. All policies receive the same 120 IDs, origins, destinations, start times and deadlines within each draw. Each of the 3,600 simulated passengers appears under all five policies. The unit of comparison is a matched draw of 120 riders.

### Results across 30 held-out draws

Each count is **out of 120**, including anyone still walking, riding or waiting at 09:30. Quantiles use the nearest rank. The last two columns report the mean of the 30 per-draw mean waits and the longest mean wait observed at any origin in any draw. Waiting time includes every interval in the waiting state up to 09:30. An unfinished queue contributes only the seconds observed. For example, P120 starts at 09:29:45 and has just 15 seconds of possible recorded wait. Walking and riding contribute zero wait.

| Policy | Mean on time | Min | P10 | Median | P90 | Max | Mean queued at cutoff | Mean wait | Worst origin mean |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Normal | 103.57 | 91 | 93 | 100 | 116 | 118 | 2.93 | 341 s | 1,581 s |
| Closure | 26.13 | 5 | 6 | 13 | 60 | 63 | 5.30 | 469 s | 1,432.5 s |
| Busiest | 51.57 | 16 | 16 | 54 | 80 | 87 | 5.30 | 421 s | 1,495.5 s |
| Forecast search | 53.30 | 14 | 15 | 51 | 93 | 95 | 5.30 | 457 s | 1,755 s |
| Visitor | 38.23 | 13 | 15 | 23 | 75 | 85 | 5.30 | 506 s | 1,307.5 s |

Forecast search delivered **15.07 more people on time per draw** than the initial visitor plan. Paired differences ranged from −15 to +41, with median +14, 21 wins, 1 tie and 8 losses. Against the busiest-stop rule, the average advantage shrank to 1.73, with 16 wins, 2 ties and 12 losses. The differences by demand profile explain why a single average can be misleading.

| Profile, 10 draws each | Forecast minus visitor | Forecast minus busiest |
|---|---:|---:|
| Peak | +34.2 | −2.5 |
| Dispersed | −4.6 | −2.2 |
| Outlying | +15.6 | +9.9 |

**Does leaving earlier always help?** For dispersed demand seeds 10020 and 90020 the visitor plan produced 29 on-time arrivals, versus 14 under the forecast plan. Those plans change both timing and route. To isolate timing, the [counterexample test](../tests/evaluation.test.js) keeps the express and south routes fixed and moves their departures from 07:12 to 07:20 and 07:24 respectively. On-time arrivals rise from 14 to 19. The worst draw can be repeated with `node scripts/evaluate.js --profile dispersed --seed 10020 --delay-seed 90020 --pairs 1`.

**Who lost out?** For peak seeds 10001 and 90001 the network result rose from 51 to 53 when switching from busiest first to forecast search. But the Flinders Street origin on Swanston Street (platform 19685) fell from 39 of 46 on time to 13 of 46. The northbound local buses had served that group. The express skips intermediate destinations, and the southbound bus instead helped 20 riders from Melbourne Central (19495) meet their deadlines. An aggregate gain can hide a substantial loss at one platform.

## Audit one number and one journey

The audit rebuilds each person's timeline from their events. It tests the final arrival time against that person's own deadline, ignoring the simulator's on-time flag. In the forecast demo, the on-time counts by ascending origin ID sum to **1 + 4 + 3 + 1 + 4 + 3 + 0 + 19 + 0 + 5 + 11 + 1 + 0 = 52**. Another 66 arrived late. P060 was walking and P120 was queuing. All 120 remain in the denominator. The 63,951 observed waiting seconds divided by 120 give 532.925 seconds per person.

Follow **P012** under the visitor's initial choices. The keys below are `trip_id` and `stop_sequence` in [the archived](../data/source.zip) `stop_times.txt`. Match them to `trips[].id` and `calls[].seq` in the [frozen extract](../data/gtfs.json). The `/0` and `/1` suffixes on simulated tram IDs identify the two sides of the cut.

| Local time | Recorded step | Evidence and assumptions |
|---|---|---|
| 07:06:58 | Starts at Arts Precinct 19684 | Synthetic deadline 07:27:40, destination RMIT 19691. |
| 07:07:18–07:09:18 | Tram 6 to Flinders Street 19685 | `03-6--8-T5-146660804`, sequences 26–27, 07:07–07:09 plus 18 s. The closure ends this trip here. |
| 07:20:00 | Cannot board the first northbound bus | `bus-1-1` has all 20 assumed seats occupied. Replan immediately. |
| 07:20:00–07:26:42 | Walks via 18175 to 17850 | Assumed directed walks of 186 and 216 s. |
| 07:27:58–07:33:58 | Tram 57 to Melbourne Central 17854 | `03-57--8-T5-148798086`, sequences 1–4, 07:27–07:33 plus 58 s. |
| 07:38:41 | Reaches 19689 after a 283 s assumed walk and misses tram 6 | `03-6--8-T5-146660334`, sequence 40, departed at 07:38 plus 14 s, 27 s earlier. |
| 07:42:50–07:44:05 | Second northbound bus reaches RMIT | `bus-1-2`, calls 4–5, assumed 75 s travel. Arrival is 985 s late. |

Under the forecast plan P012 instead takes the 07:12 express at Arts Precinct and reaches RMIT at 07:19, 520 seconds before the deadline. The story concerns one simulated rider. The timetable provides scheduled calls only.
