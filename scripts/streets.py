"""Extract a small, independent ODbL street layer from BBBike Melbourne GeoJSON.

The browser and the experiment both work offline with the checked-in extract.
Pass a local Melbourne.osm.geojson.xz downloaded from BBBike to update it.
"""
import argparse
import hashlib
import json
import lzma
import math
from collections import defaultdict
from pathlib import Path

BBOX = (144.929, -37.838, 144.999, -37.791)
# Approximate local metres per degree, used only for generalising the drawing.
X, Y = 88000, 111000
OUT = Path(__file__).resolve().parents[1] / "data" / "streets.json"
ATTRIBUTION = "© OpenStreetMap contributors"
LICENSE = "https://opendatacommons.org/licenses/odbl/1-0/"


def distance(a, b):
    return math.hypot((b[0] - a[0]) * X, (b[1] - a[1]) * Y)


def length(path):
    return sum(distance(a, b) for a, b in zip(path, path[1:]))


def area(ring):
    return abs(sum((a[0] - b[0]) * (b[1] + a[1])
                   for a, b in zip(ring, ring[1:] + ring[:1]))) * X * Y / 2


def simplify(points, tolerance):
    """Douglas-Peucker simplification in approximate local metres."""
    if len(points) < 3:
        return points
    a, b = points[0], points[-1]
    dx, dy = X * (b[0] - a[0]), Y * (b[1] - a[1])
    norm = dx * dx + dy * dy
    farthest, error = None, tolerance
    for i, p in enumerate(points[1:-1], 1):
        x, y = X * (p[0] - a[0]), Y * (p[1] - a[1])
        t = min(1, max(0, (x * dx + y * dy) / norm)) if norm else 0
        d = math.hypot(x - dx * t, y - dy * t)
        if d > error:
            error, farthest = d, i
    if farthest is None:
        return [a, b]
    return (simplify(points[:farthest + 1], tolerance)[:-1]
            + simplify(points[farthest:], tolerance))


def clipped(path, closed):
    """Clip rings and polylines at each of the four map edges."""
    parts = [path]
    for edge, boundary in enumerate(BBOX):
        dim = edge % 2
        next_parts = []
        for part in parts:
            if len(part) < 2:
                continue
            a = part[-1] if closed else part[0]
            current = []
            for b in part:
                inside_a = a[dim] >= boundary if edge < 2 else a[dim] <= boundary
                inside_b = b[dim] >= boundary if edge < 2 else b[dim] <= boundary
                if inside_a != inside_b:
                    t = (boundary - a[dim]) / (b[dim] - a[dim])
                    current.append([a[j] + t * (b[j] - a[j]) for j in (0, 1)])
                    if not closed and inside_a:
                        next_parts.append(current)
                        current = []
                if inside_b:
                    current.append(b)
                a = b
            if current:
                next_parts.append(current)
        parts = next_parts
    return parts


def line_class(tags):
    if tags.get("tunnel") in ("yes", "building_passage") or tags.get("area") == "yes":
        return None
    if tags.get("railway") == "rail":
        return "rail"
    road = tags.get("highway", "").removesuffix("_link")
    if road in ("motorway", "trunk", "primary", "secondary", "tertiary"):
        return "major"
    if road in ("residential", "unclassified", "living_street", "pedestrian"):
        return "minor"
    if road == "cycleway" or (road == "service" and tags.get("name")):
        return "lanes"
    if road == "footway" and tags.get("bridge") == "yes":
        return "lanes"


def area_class(tags):
    if tags.get("natural") == "water" or tags.get("waterway") == "riverbank":
        return "water"
    if tags.get("building") and tags["building"] not in ("roof", "no"):
        return "buildings"
    if (tags.get("leisure") in ("park", "garden", "pitch", "golf_course") or
            tags.get("landuse") in ("grass", "forest", "recreation_ground", "cemetery") or
            tags.get("natural") in ("wood", "scrub", "grassland")):
        return "parks"


def features(f):
    # BBBike's Osmium GeoJSON export puts each feature on one line.
    for line in f:
        if not line.startswith(b'{"type":"Feature"') or b'"type":"Point"' in line:
            continue
        row = json.loads(line.strip().rstrip(b","))
        tags, geom = row["properties"], row["geometry"]
        if geom["type"] == "LineString" and (key := line_class(tags)):
            yield key, tags.get("name"), geom["coordinates"], False
        elif geom["type"] in ("Polygon", "MultiPolygon") and (key := area_class(tags)):
            polys = geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]
            for rings in polys:
                yield key, None, rings[0], True


def join_lines(paths):
    """Join polylines through shared, degree-two endpoints in a layer."""
    ends = defaultdict(list)
    for i, path in enumerate(paths):
        for point in (path[0], path[-1]):
            ends[point].append(i)
    used = set()
    for i, path in enumerate(paths):
        if i in used:
            continue
        used.add(i)
        for _ in range(2):
            while len(ends[path[-1]]) == 2:
                idx = next((n for n in ends[path[-1]] if n not in used), None)
                if idx is None:
                    break
                used.add(idx)
                add = paths[idx]
                path = path + (add[1:] if add[0] == path[-1] else add[-2::-1])
            path = path[::-1]
        yield path


def extract(f):
    output = {"bbox": BBOX, "attribution": ATTRIBUTION, "license": LICENSE}
    for key in ("water", "parks", "buildings", "rail", "major", "minor", "lanes"):
        output[key] = []
    names = defaultdict(list)
    for key, name, coords, closed in features(f):
        x, y = coords[0]
        if not (BBOX[0] <= x <= BBOX[2] and BBOX[1] <= y <= BBOX[3]):
            xs, ys = zip(*coords)
            if max(xs) < BBOX[0] or min(xs) > BBOX[2] or max(ys) < BBOX[1] or min(ys) > BBOX[3]:
                continue
        for path in clipped(coords, closed):
            if closed:
                if area(path) < {"buildings": 1500, "parks": 900, "water": 400}[key]:
                    continue
                path.append(path[0])
                path = simplify(path, 3 if key == "buildings" else 2)
            path = [(round(x, 5), round(y, 5)) for x, y in path]
            if closed:
                path.pop()
            if len(set(path)) < (3 if closed else 2):
                continue
            output[key].append(path)
            if name and key in ("major", "minor"):
                names[name].append(path)
    for layer in ("major", "minor", "lanes", "rail"):
        output[layer] = [simplify(path, 2) for path in join_lines(output[layer]) if length(path) >= 5]
    labels = {name: max(join_lines(paths), key=length) for name, paths in names.items()}
    output["labels"] = [{"name": name, "path": simplify(path, 5)}
                        for name, path in sorted(labels.items(), key=lambda item: -length(item[1]))
                        if length(path) >= 400 and "Ramp" not in name]
    return output


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path, help="Local Melbourne.osm.geojson.xz")
    parser.add_argument("--output", type=Path, default=OUT)
    args = parser.parse_args()
    with args.archive.open("rb") as source:
        print("Source SHA-256", hashlib.file_digest(source, "sha256").hexdigest())
    with lzma.open(args.archive) as f:
        data = extract(f)
    west, south, east, north = BBOX
    for key, paths in data.items():
        if not isinstance(paths, list):
            continue
        if not paths:
            raise ValueError(f"No {key} found, check input schema and bounds")
        min_points = 3 if key in ("water", "parks", "buildings") else 2
        for item in paths:
            path = item["path"] if key == "labels" else item
            if (len(set(path)) < min_points
                    or any(not (west <= x <= east and south <= y <= north) for x, y in path)):
                raise ValueError(f"Invalid geometry in {key}")
        print(key, len(paths))
    encoded = (json.dumps(data, separators=(",", ":"), ensure_ascii=False) + "\n").encode()
    print("Extract SHA-256", hashlib.sha256(encoded).hexdigest())
    args.output.write_bytes(encoded)


if __name__ == "__main__":
    main()
