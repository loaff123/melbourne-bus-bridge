"""Rebuild the sample and independently trace every selected call to the CSV slice."""
import csv
import datetime
import hashlib
import io
import json
import unittest
import zipfile
from collections import Counter

from scripts import extract_gtfs as gtfs


class TimeAndService(unittest.TestCase):
    def test_service_exceptions_override_calendar(self):
        day = datetime.date(2026, 12, 22)
        common = {"start_date": "20261221", "end_date": "20261222", "tuesday": "1"}
        calendar = [
            dict(common, service_id="scheduled"),
            dict(common, service_id="cancelled"),
            dict(common, service_id="wrong-day", tuesday="0"),
            dict(common, service_id="expired", end_date="20261221"),
        ]
        overrides = [
            {"service_id": "cancelled", "exception_type": "2", "date": "20261222"},
            {"service_id": "added", "exception_type": "1", "date": "20261222"},
            {"service_id": "scheduled", "exception_type": "2", "date": "20261223"},
        ]
        self.assertEqual(gtfs.services(day, calendar, overrides), {"scheduled", "added"})
        self.assertEqual(gtfs.services(day, [], overrides), {"added"})

    def test_service_day_does_not_wrap_at_midnight(self):
        self.assertEqual(gtfs.seconds("25:10:11"), 90611)
        self.assertEqual(gtfs.seconds("24:00:00") - gtfs.seconds("23:59:59"), 1)
        with self.assertRaises(ValueError):
            gtfs.seconds("09:60:00")

    @staticmethod
    def record(seq, stop, clock, pickup="0", dropoff="0"):
        return {"stop_id": stop, "stop_sequence": str(seq), "arrival_time": clock,
                "departure_time": clock, "pickup_type": pickup, "drop_off_type": dropoff}

    def test_repeated_stop_and_crossing_time_window(self):
        records = [
            self.record(2, "b", "07:04:00", "1", "1"),
            self.record(1, "a", "06:57:00", "", "0"),
            self.record(3, "a", "09:31:00", "2", "3"),
        ]
        segment = gtfs.clip(records, {"a", "b"})
        self.assertEqual([c["stop"] for c in segment["calls"]], ["a", "b", "a"])
        self.assertEqual([c["pickup"] for c in segment["calls"]], [True, False, False])
        self.assertEqual([c["dropoff"] for c in segment["calls"]], [True, False, False])
        self.assertIsNone(gtfs.clip([self.record(1, "a", "09:30:00"),
                                     self.record(2, "b", "09:40:00")], {"a", "b"}))

    def test_reentry_cannot_generate_a_fake_express(self):
        records = [self.record(1, "a", "08:00:00"), self.record(2, "outside", "08:05:00"),
                   self.record(3, "b", "08:10:00")]
        with self.assertRaisesRegex(ValueError, "re-enters"):
            gtfs.clip(records, {"a", "b"})

    def test_one_way_pathway_cannot_be_reversed_by_proximity(self):
        stops = [dict(id=k, parent="S", name="Same station", lat=0, lon=0, routes=[k])
                 for k in ["P", "Q"]]
        rows = [{"pathway_id": "x", "from_stop_id": "P", "to_stop_id": "Q",
                 "traversal_time": "125", "is_bidirectional": "0"}]
        self.assertEqual(list(gtfs.walks(stops, rows)), [
            {"from": "P", "to": "Q", "seconds": 125, "assumed": False, "pathways": ["x"]}
        ])


class SourceAudit(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.sample = json.loads((gtfs.DATA / "gtfs.json").read_text(encoding="utf8"))
        raw = (gtfs.DATA / "source.zip").read_bytes()
        if hashlib.sha256(raw).hexdigest() != gtfs.SLICE:
            raise AssertionError("Evidence ZIP has changed")
        cls.archive = zipfile.ZipFile(io.BytesIO(raw))
        cls.addClassCleanup(cls.archive.close)

    def csv(self, name):
        return csv.DictReader(io.StringIO(self.archive.read(name + ".txt").decode()))

    def test_extraction_matches_committed_json(self):
        rerun = gtfs.select(self.archive)
        self.assertEqual(json.loads(json.dumps(rerun)), self.sample)

    def test_counts_coordinates_and_distinct_platforms(self):
        self.assertEqual(len(self.sample["stops"]), 95)
        self.assertEqual(Counter(t["route"] for t in self.sample["trips"]),
                         {"6": 38, "11": 44, "57": 45, "75": 32, "86": 42})
        raw = {s["stop_id"]: s for s in self.csv("stops")}
        platforms = {s["id"]: s for s in self.sample["stops"]}
        self.assertEqual(len(platforms), 95)
        self.assertEqual(platforms["19495"]["parent"], platforms["19689"]["parent"])
        self.assertNotEqual(platforms["19495"]["lat"], platforms["19689"]["lat"])
        for key, stop in platforms.items():
            source = raw[key]
            self.assertEqual(stop["name"], source["stop_name"])
            self.assertEqual(stop["lat"], float(source["stop_lat"]))
            self.assertEqual(stop["lon"], float(source["stop_lon"]))
            self.assertTrue(-37.824 <= stop["lat"] <= -37.805)
            self.assertTrue(144.950 <= stop["lon"] <= 144.978)

    def test_every_stop_time_in_sample_has_an_original_record(self):
        raw = {(r["trip_id"], int(r["stop_sequence"])): r for r in self.csv("stop_times")}
        trips = {t["trip_id"]: t for t in self.csv("trips")}
        calendar = {r["service_id"]: r for r in self.csv("calendar")}
        self.assertEqual(calendar["T5_2"]["tuesday"], "1")
        self.assertEqual(calendar["T5_2"]["start_date"], "20261222")
        self.assertEqual(calendar["T5_2"]["end_date"], "20261222")
        self.assertFalse(list(self.csv("calendar_dates")))
        seen = set()
        for trip in self.sample["trips"]:
            upstream = trips[trip["id"]]
            self.assertEqual(upstream["service_id"], "T5_2")
            self.assertEqual(upstream["route_id"], trip["routeId"])
            self.assertLess(trip["calls"][0]["arr"], 34200)
            self.assertGreaterEqual(trip["calls"][-1]["dep"], 25200)
            for call in trip["calls"]:
                key = (trip["id"], call["seq"])
                self.assertNotIn(key, seen)
                seen.add(key)
                row = raw[key]
                self.assertEqual(call["stop"], row["stop_id"])
                for field, column in (("arr", "arrival_time"), ("dep", "departure_time")):
                    stamp = str(datetime.timedelta(seconds=call[field])).zfill(8)
                    self.assertEqual(stamp, row[column])
                self.assertTrue(call["pickup"] and call["dropoff"])
                self.assertEqual((row["pickup_type"], row["drop_off_type"]), ("0", "0"))
        self.assertEqual(len(seen), 1913)
        stops = {s["id"] for s in self.sample["stops"]}
        self.assertEqual(seen, {k for k, row in raw.items() if row["stop_id"] in stops})

    def test_published_walks_follow_directions_and_times(self):
        paths = {p["pathway_id"]: p for p in self.csv("pathways")}
        self.assertFalse(list(self.csv("transfers")))
        self.assertEqual(Counter(w["assumed"] for w in self.sample["walks"]),
                         {False: 76, True: 246})
        for walk in self.sample["walks"]:
            if walk["assumed"]:
                self.assertLessEqual(walk["metres"], 250)
                self.assertNotIn("pathways", walk)
                continue
            here, seconds = walk["from"], 0
            for key in walk["pathways"]:
                p = paths[key]
                a, b = p["from_stop_id"], p["to_stop_id"]
                if here != a:
                    self.assertEqual(p["is_bidirectional"], "1")
                    self.assertEqual(here, b)
                    a, b = b, a
                here = b
                seconds += int(p["traversal_time"])
            self.assertEqual((here, seconds), (walk["to"], walk["seconds"]))


if __name__ == "__main__":
    unittest.main()
