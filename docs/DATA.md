# Melbourne timetable evidence

## Source and reuse

The timetable and coordinates are adapted from [GTFS Schedule](https://opendata.transport.vic.gov.au/dataset/gtfs-schedule), Department of Transport and Planning, Victoria, licensed under [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). The Department publishes the [resource and field descriptions](https://opendata.transport.vic.gov.au/dataset/gtfs-schedule/resource/8af7737c-5c9e-4022-aa98-911aa04370a7). The [catalogue API](https://opendata.transport.vic.gov.au/api/3/action/package_show?id=gtfs-schedule) identified this release as `CC-BY-4.0`. Keep attribution, a licence link and a description of changes when reusing these records. The Department has no role in the simulated disruption, passenger behaviour or dispatch results.

* **Snapshot** — Downloaded 19 December 2026 Melbourne time. The statewide ZIP was last modified 18 December 2026 at 13:02:11 UTC and was 291,311,164 bytes. The tram feed has no `feed_info.txt`. The release date and the SHA-256 of its `3/google_transit.zip` member below identify the version.
* **Acquisition** — Read the ZIP directory over HTTP and retrieved the compressed metropolitan tram member with a byte range. The ZIP reader checked the member CRC. No other mode or API key is required.
* **Changes** — Filtered CSV records, normalised quoting and encoding, omitted vehicle shapes, clipped the analysis graph, converted clocks to seconds, combined published paths and added assumed walks. The local map uses a [separate source](MAP.md).
* **Scope** — A frozen schedule for a reproducible experiment. Occupancy, on-time performance, disruption and passenger behaviour have no observational data behind them.

| Evidence | SHA-256 |
|---|---|
| Upstream tram member | `934e74d01e083afa71d6317d1fad51ab78a4214d54951c37ca1479ca6e7624b0` |
| [Filtered CSV evidence](../data/source.zip) | `ae2aa9a2941acdd819ae19ba3562dd42ef0f13cc47571597aa3b6299b8a81869` |
| [Demo input](../data/gtfs.json) | `c5897b73678d07e6730657662e17a54110fa025b4850966169b2cfada4c776f0` |

## Exactly what was selected

Tuesday **22 December 2026**, 07:00–09:30 local time, `Australia/Melbourne`. The timetable uses elapsed seconds from service midnight. In `calendar.txt`, service `T5_2` runs on Tuesday with both date bounds equal to `20261222`. The exception table contains only its header. The extractor supports explicit additions and removals, non-contiguous stop sequences and times above 24:00. See the [GTFS Schedule reference](https://gtfs.org/documentation/schedule/reference/).

The inclusive WGS84 rectangle spans latitudes −37.824 to −37.805 and longitudes 144.950 to 144.978. Each stop in the JSON carries the published latitude and longitude, original name, string `stop_id` as `id` and station parent when present. Filters operate on platform coordinates. The two Melbourne Central platforms on Swanston St, `19689` and `19495`, share parent `302208` but remain distinct vertices. Stop numbers in names are insufficient to identify a platform.

| Route | CBD corridor | Platforms | Trips | In-box calls |
|---|---|---:|---:|---:|
| 6 | Swanston St | 14 | 38 | 266 |
| 11 | Collins St | 24 | 44 | 528 |
| 57 | Elizabeth St | 14 | 45 | 315 |
| 75 | Flinders St | 20 | 32 | 320 |
| 86 | Bourke St | 23 | 42 | 484 |
| Total | | 95 | 201 | 1,913 |

A trip qualifies if at least two in-box calls form a contiguous segment, the first arrival is before 09:30 and the final departure is at or after 07:00. The complete in-box segment survives. Twelve trips first call in the box before 07:00 and twenty last call at or after 09:30. The earliest and latest included times are 06:44 and 09:49. Retaining this context does not extend the simulation past its cutoff.

All 201 trips cross the spatial boundary. Of these, 156 have calls outside at both ends, 23 start outside only and 22 end outside only. The flags `startsOutside` and `endsOutside` describe the original route extent. The [evidence ZIP](../data/source.zip) preserves all **11,184** stop-time records for these trips, including their off-map portions, along with relevant stop records, calendars and station paths. It is a CSV audit extract. It omits shapes and cannot reconstruct excluded trips or act as a complete feed for Victoria. The extractor rejects a leave-and-return pattern that would otherwise create a fictitious express edge.

This grid permits alternatives such as changing to route 57 on Elizabeth St after a walk from Swanston St. Other Swanston services, tram 96 on Bourke St, the rail network, scheduled buses, suburban diversions and pedestrian shortcuts beyond the included links are outside this sample. These omissions can exaggerate disruption losses. Outlying demand refers only to the edges of this network.

## Interchanges

* All included `pickup_type` and `drop_off_type` fields are 0. The model permits regular pickup and drop-off only, including a blank code under the GTFS default. It cannot arrange a phone or driver request.
* The tram `transfers.txt` is header-only. A changed feed with explicit transfer rules stops extraction for review. The router assumes a 60-second minimum between vehicles, including at a shared platform. A walk consumes this allowance.
* **76 directed links** use published `pathways.txt` durations, including links via station entrances. The extractor follows the indicated directions and records the shortest chain of pathway IDs. For example, `19689` → `19495` uses 60 + 120 + 60 = 240 seconds through the two entrances. No additional direction is inferred within a named parent station.
* **246 directed links** have `assumed: true`. Where no published path connects different stations or ungrouped stops, add a link only if the route sets differ or the names match, and the platform distance is at most 250 m. Estimate straight-line distance using the equirectangular approximation at the pair's mean latitude with Earth radius 6,371,000 m. Allow 90 seconds for crossings and access, plus distance at 1.2 m/s, rounding total time up to the next whole second. Store distance rounded to one decimal place after calculation. For example, `19689` → `17854` covers about 231.3 m in 283 seconds. Walking chains may exceed 250 m. Street barriers, stairs and accessibility needs are not modelled.

See the [worked connection and route checks](ROUTING.md) for a passenger transfer with trip IDs, sequences and walking assumptions.

## Reproduce offline

Use Python 3.11 or later from the project root. The extractor and nine audit tests use only the standard library.

```sh
python3 -m venv .venv
.venv/bin/python scripts/extract_gtfs.py
.venv/bin/python -m unittest discover -s tests -p 'test_gtfs.py' -v
```

This reads the pinned evidence ZIP, writes `data/gtfs.json` and checks every in-box call, platform coordinate and published path against its source rows. The selected records are sufficient to rebuild the demo after the upstream feed rolls over. They do not independently establish the completeness of the selection. For that check, use a saved copy of the exact [statewide ZIP](https://opendata.transport.vic.gov.au/dataset/3f4e292e-7f8a-4ffe-831f-1953be0fe448/resource/8af7737c-5c9e-4022-aa98-911aa04370a7/download/gtfs.zip) or its tram member. The URL is mutable. Run the commands below with the upstream archive stored outside the checkout.

```sh
.venv/bin/python scripts/extract_gtfs.py ../gtfs.zip --save-slice ../evidence.zip --out ../recheck.json
cmp data/gtfs.json ../recheck.json
```

Both input paths were tested on this snapshot and produced identical JSON. Compression libraries can write different ZIP bytes for identical CSV content. The CLI pins the distributed evidence ZIP by digest. It rejects a different upstream version to avoid silently relabelling a newer timetable.
