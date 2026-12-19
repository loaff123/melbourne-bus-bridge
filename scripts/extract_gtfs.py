"""Rebuild the CBD experiment from Transport Victoria's tram timetable (stdlib)."""

import argparse
import csv
import datetime
import hashlib
import heapq
import io
import json
import math
import zipfile
from collections import defaultdict
from pathlib import Path

DATA = Path(__file__).resolve().parents[1] / "data"
FEED = "934e74d01e083afa71d6317d1fad51ab78a4214d54951c37ca1479ca6e7624b0"
SLICE = "ae2aa9a2941acdd819ae19ba3562dd42ef0f13cc47571597aa3b6299b8a81869"
DAY = datetime.date(2026, 12, 22)
ROUTES = ("6", "11", "57", "75", "86")
START, END = 7 * 3600, 9 * 3600 + 1800
SOUTH, NORTH, WEST, EAST = -37.824, -37.805, 144.950, 144.978


def seconds(clock):
    h, m, s = map(int, clock.split(":"))
    if h < 0 or not (0 <= m < 60 and 0 <= s < 60):
        raise ValueError(f"Invalid GTFS time {clock}")
    return h * 3600 + m * 60 + s


def services(day, calendar, exceptions):
    key = day.strftime("%Y%m%d")
    weekday = "monday tuesday wednesday thursday friday saturday sunday".split()[day.weekday()]
    active = {r["service_id"] for r in calendar
              if r["start_date"] <= key <= r["end_date"] and r[weekday] == "1"}
    for r in exceptions:
        if r["date"] == key:
            if r["exception_type"] == "1":
                active.add(r["service_id"])
            elif r["exception_type"] == "2":
                active.discard(r["service_id"])
            else:
                raise ValueError("Unknown exception type")
    return active


def rows(feed, table):
    with io.TextIOWrapper(feed.open(table + ".txt"), encoding="utf-8-sig", newline="") as stream:
        yield from csv.DictReader(stream)


def metres(a, b):
    # Local equirectangular approximation on a sphere.
    lat = math.radians((a["lat"] + b["lat"]) / 2)
    return 6371000 * math.radians(math.hypot(
        a["lat"] - b["lat"], (a["lon"] - b["lon"]) * math.cos(lat)))


def pathways(edges, origin):
    # Retain the actual sequence of directed GTFS links, including entrances.
    queue = [(0, origin, [])]
    found = {}
    while queue:
        elapsed, node, path = heapq.heappop(queue)
        if node in found:
            continue
        found[node] = (elapsed, path)
        for dest, length, pid in edges[node]:
            if dest not in found:
                heapq.heappush(queue, (elapsed + length, dest, path + [pid]))
    return found


def walks(stops, paths):
    edges = defaultdict(list)
    for p in paths:
        a, b = p["from_stop_id"], p["to_stop_id"]
        seconds_ = int(p["traversal_time"])
        edges[a].append((b, seconds_, p["pathway_id"]))
        if p["is_bidirectional"] == "1":
            edges[b].append((a, seconds_, p["pathway_id"]))

    for a in stops:
        reachable = pathways(edges, a["id"])
        for b in stops:
            if a == b:
                continue
            pair = {"from": a["id"], "to": b["id"]}
            if b["id"] in reachable:
                duration, ids = reachable[b["id"]]
                yield dict(pair, seconds=duration, assumed=False, pathways=ids)
                continue
            if a["parent"] and a["parent"] == b["parent"]:
                continue  # Never add a reverse link inside a published station.
            distance = metres(a, b)
            if distance <= 250 and (a["routes"] != b["routes"] or a["name"] == b["name"]):
                yield dict(pair, seconds=math.ceil(90 + distance / 1.2),
                           assumed=True, metres=round(distance, 1))


def as_call(row):
    return {
        "stop": row["stop_id"], "seq": int(row["stop_sequence"]),
        "arr": seconds(row["arrival_time"]), "dep": seconds(row["departure_time"]),
        "pickup": row["pickup_type"] in ("", "0"),
        "dropoff": row["drop_off_type"] in ("", "0"),
    }


def clip(records, inside):
    calls = sorted((as_call(r) for r in records), key=lambda c: c["seq"])
    positions = [i for i, c in enumerate(calls) if c["stop"] in inside]
    if len(positions) < 2:
        return None
    first, last = positions[0], positions[-1]
    if calls[first]["arr"] >= END or calls[last]["dep"] < START:
        return None
    if len(positions) != last - first + 1:
        raise ValueError("Trip leaves and re-enters the box. Split it before routing.")
    if any(c["arr"] > c["dep"] for c in calls) or any(
        a["seq"] >= b["seq"] or a["dep"] > b["arr"] for a, b in zip(calls, calls[1:])
    ):
        raise ValueError("Bad stop order or times")
    return {
        "calls": calls[first:last + 1], "startsOutside": first > 0,
        "endsOutside": last < len(calls) - 1,
    }


def select(feed, save=None):
    if list(rows(feed, "transfers")):
        raise ValueError("The pinned tram feed has no transfers. Review new restrictions before use.")
    active = services(DAY, rows(feed, "calendar"), rows(feed, "calendar_dates"))
    routes = {r["route_id"]: r["route_short_name"] for r in rows(feed, "routes")
              if r["route_short_name"] in ROUTES and r["route_type"] == "0"}
    stops = {s["stop_id"]: s for s in rows(feed, "stops")
             if s["location_type"] in ("", "0")
             and SOUTH <= float(s["stop_lat"]) <= NORTH and WEST <= float(s["stop_lon"]) <= EAST}
    trips = {t["trip_id"]: t for t in rows(feed, "trips")
             if t["route_id"] in routes and t["service_id"] in active}
    records = defaultdict(list)
    # The full stop_times table is ~500 MB. Filter before creating any dictionaries.
    with io.TextIOWrapper(feed.open("stop_times.txt"), encoding="utf-8-sig", newline="") as f:
        table = csv.reader(f)
        header = next(table)
        trip_col = header.index("trip_id")
        for row in table:
            key = row[trip_col]
            if key in trips:
                records[key].append(dict(zip(header, row, strict=True)))
    picked = []
    served = defaultdict(set)
    for key, t in sorted(trips.items()):
        segment = clip(records[key], stops)
        if segment:
            route = routes[t["route_id"]]
            picked.append({"id": key, "route": route, "routeId": t["route_id"],
                           "service": t["service_id"], "direction": t["direction_id"],
                           "headsign": t["trip_headsign"], **segment})
            for c in segment["calls"]:
                served[c["stop"]].add(route)
    platforms = [
        {"id": k, "name": s["stop_name"], "lat": float(s["stop_lat"]),
         "lon": float(s["stop_lon"]), "parent": s["parent_station"] or None,
         "routes": sorted(served[k])}
        for k, s in sorted(stops.items()) if k in served
    ]
    if save:
        save_slice(feed, save, platforms, picked, records)
    return {
        "meta": {
            "title": "GTFS Schedule", "publisher": "Department of Transport and Planning, Victoria",
            "source": "https://opendata.transport.vic.gov.au/dataset/gtfs-schedule",
            "licence": "https://creativecommons.org/licenses/by/4.0/",
            "changes": "CBD service subset, normalised times, computed and assumed walks",
            "version": "2026-12-18", "tramSha256": FEED,
            "date": DAY.isoformat(), "timezone": "Australia/Melbourne",
            "start": START, "end": END, "routes": ROUTES,
            "bounds": {"south": SOUTH, "north": NORTH, "west": WEST, "east": EAST},
        },
        "stops": platforms, "trips": picked, "walks": list(walks(platforms, rows(feed, "pathways"))),
    }


def save_slice(feed, out, stops, trips, records):
    """Save audit evidence for the rolling feed, including off-map calls."""
    selected_ids = {t["id"] for t in trips}
    routes = {t["routeId"] for t in trips}
    call_ids = {r["stop_id"] for tid in selected_ids for r in records[tid]}
    platforms = list(rows(feed, "stops"))
    parents = {r["parent_station"] for r in platforms if r["stop_id"] in call_ids}
    relevant = call_ids | (parents - {""})
    stations = {p["parent"] for p in stops} - {None}
    on_map = {p["id"] for p in stops}
    on_map.update(r["stop_id"] for r in platforms if r["parent_station"] in stations)
    relevant.update(on_map)

    def subset(table):
        if table == "stop_times":
            for tid in sorted(selected_ids):
                yield from records[tid]
            return
        for r in rows(feed, table):
            if table == "trips" and r["trip_id"] not in selected_ids:
                continue
            if table == "routes" and r["route_id"] not in routes:
                continue
            if table == "stops" and r["stop_id"] not in relevant:
                continue
            if table == "pathways" and not {r["from_stop_id"], r["to_stop_id"]} <= on_map:
                continue
            yield r

    tables = ("agency", "calendar", "calendar_dates", "routes", "trips", "stops",
              "stop_times", "transfers", "pathways", "levels")
    with zipfile.ZipFile(out, "w") as archive:
        archive.comment = (
            b"Adapted from GTFS Schedule, Department of Transport and Planning, Victoria. "
            b"https://opendata.transport.vic.gov.au/dataset/gtfs-schedule "
            b"CC BY 4.0 https://creativecommons.org/licenses/by/4.0/ "
            b"2026-12-18. Filtered CSV records, no shapes, see docs/DATA.md."
        )
        for table in tables:
            with io.TextIOWrapper(feed.open(table + ".txt"), encoding="utf-8-sig") as f:
                fields = next(csv.reader(f))
            content = io.StringIO(newline="")
            writer = csv.DictWriter(content, fields)
            writer.writeheader()
            writer.writerows(subset(table))
            info = zipfile.ZipInfo(table + ".txt", (2026, 12, 18, 0, 0, 0))
            archive.writestr(info, content.getvalue().encode(), compress_type=zipfile.ZIP_DEFLATED)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path, nargs="?", default=DATA / "source.zip",
                        help="Pinned source.zip (default), statewide GTFS.zip or 3/google_transit.zip")
    parser.add_argument("--out", type=Path, default=DATA / "gtfs.json")
    parser.add_argument("--save-slice", type=Path, help="Write a filtered evidence ZIP from the upstream feed")
    args = parser.parse_args()
    with zipfile.ZipFile(args.archive) as source:
        if "3/google_transit.zip" in source.namelist():
            raw = source.read("3/google_transit.zip")
        else:
            raw = args.archive.read_bytes()
    digest = hashlib.sha256(raw).hexdigest()
    if digest not in (FEED, SLICE):
        parser.error("Source changed. Use the pinned 2026-12-18 snapshot or data/source.zip.")
    if args.save_slice and digest != FEED:
        parser.error("Use the upstream archive to create a new slice.")
    with zipfile.ZipFile(io.BytesIO(raw)) as feed:
        data = select(feed, args.save_slice)
    text = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    with args.out.open("w", encoding="utf8", newline="\n") as out:
        out.write(text + "\n")
    print({k: len(data[k]) for k in ("stops", "trips", "walks")})


if __name__ == "__main__":
    main()
