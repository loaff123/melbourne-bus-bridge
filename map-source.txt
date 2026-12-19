# Local map geometry

The map background is [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright), from [BBBike’s Melbourne GeoJSON extract](https://download.bbbike.org/osm/bbbike/Melbourne/). The [derived street database](../data/streets.json) is available under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Keep the map credit visible and linked when reusing the display. See the [OSMF attribution guidelines](https://osmfoundation.org/wiki/Licence/Attribution_Guidelines).

The simulation uses its own timetables and assumed connections. Streets only provide visual context. Distances to the nearest drawn street, signs, vehicle access rules and road conditions play no part in the simulation.

## Changes and checks

[The extraction script](../scripts/streets.py) clips features to longitudes 144.929–144.999 and latitudes −37.838–−37.791 in WGS84. It joins adjoining line segments, simplifies coordinates by approximately 2–5 m and rounds to five decimal places. Each point is a longitude, latitude pair.

- The water, green space and building layers retain exterior rings with at least 400, 900 and 1,500 m² of clipped area respectively. The renderer closes the rings. Courtyards and islands can be filled in.
- Other layers include surface rail, major and minor roads, and selected cycleways, footbridges and service lanes. Labels use one long connected path per selected street. Split carriageways may have two lines.
- The script checks that every layer has features and that each path has enough distinct points inside the bounds. All 95 tram platforms fell inside this extent. A separate point-in-polygon check found water near Princes Bridge (144.96785, −37.81933) and green space within Flagstaff Gardens (144.9549, −37.8094).

## Rebuild the background

The demo uses the committed JSON directly. Updating it requires Python 3.11+ with the standard library and a one-time download. From the project root, use a project virtual environment and keep the large input outside version control.

```sh
python3 -m venv .venv
curl -fL https://download.bbbike.org/osm/bbbike/Melbourne/Melbourne.osm.geojson.xz -o .venv/Melbourne.osm.geojson.xz
.venv/bin/python scripts/streets.py .venv/Melbourne.osm.geojson.xz --output .venv/streets.json
cmp data/streets.json .venv/streets.json
```

BBBike replaces the source archive periodically. A different source hash can produce differences in the final comparison. Omit `--output` to deliberately replace the checked-in background after reviewing an update.

| File | SHA-256 |
| --- | --- |
| Melbourne.osm.geojson.xz, last modified 13 December 2026 at 03:04:01 UTC | `d40242ecbe1fa72babb40bb414a2ee701691d2d2819fb59085447a8af1a2bf16` |
| streets.json, 802,806 bytes | `8ed48cc9b402f4600b4e4fa048aec467da3602684683b6157b479bece834fc52` |
