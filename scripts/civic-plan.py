"""Build the visual street layer from BBBike's Singapore OSM XML export.

Run python scripts/civic-plan.py path/to/Singapore.osm.gz then npm run build:web.
Source https://download.bbbike.org/osm/bbbike/Singapore/
Map data © OpenStreetMap contributors, ODbL 1.0. No imagery is redistributed.
The checked-in layer uses extract MD5 e17edfa5721368d2fb975989b4e01b58.
"""
import gzip
import json
import math
from pathlib import Path
import sys
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
MX = 111320 * math.cos(math.radians(1.284))
MY = 110574


def banks(file):
    # Pick out just the two water multipolygons first. Some bank sections
    # have no tags of their own, and relations follow ways in OSM XML.
    sections = {}
    active = None
    with gzip.open(file, 'rt', encoding='utf8') as stream:
        for line in stream:
            if '<relation id="9542146"' in line or '<relation id="9569901"' in line:
                active = line.split('"')[1]
            elif active and '<member type="way"' in line and 'role="outer"' in line:
                sections[line.split('ref="')[1].split('"')[0]] = active
            elif active and '</relation>' in line:
                active = None
                if len(set(sections.values())) == 2:
                    break
    return sections


def chains(segments):
    # Join the split ways, including reversed sections of a relation.
    todo = list(segments)
    while todo:
        p = todo.pop()
        while p[0] != p[-1]:
            for i, a in enumerate(todo):
                if p[-1] == a[0]:
                    p = p + a[1:]
                elif p[-1] == a[-1]:
                    p = p + a[-2::-1]
                elif p[0] == a[-1]:
                    p = a[:-1] + p
                elif p[0] == a[0]:
                    p = a[:0:-1] + p
                else:
                    continue
                todo.pop(i)
                break
            else:
                break
        yield p


def hydrology(coasts, basins, avenues, green):
    def pack(path, precision):
        return [round(v) for pt in simplify(path, precision) for v in pt]

    shores = []
    for line in chains(coasts):
        if line[0] == line[-1]:
            if max(q[0] for q in line) - min(q[0] for q in line) > 270:
                shores.append(pack(line, 11))
        elif abs(line[0][0] - line[-1][0]) > 14000:
            if line[0][0] > line[-1][0]:
                line.reverse()
            shores.insert(0, pack(line, 5))
    assert shores[0][0] < -5700 and shores[0][-2] > 8704
    lakes = []
    for parts in basins.values():
        ring = max(chains(parts), key=len)
        assert ring[0] == ring[-1], (ring[0], ring[-1])
        lakes.append(pack(ring, 3))
    return {'shores': shores, 'basins': lakes, 'parkways': avenues, 'greenbelts': green}


def survey(file):
    members = banks(file)
    nodes, trees, ways = {}, [], []
    coasts, avenues, green = [], [], []
    basins = {'9542146': [], '9569901': []}
    with gzip.open(file, 'rb') as stream:
        reader = ET.iterparse(stream, events=('start', 'end'))
        _, root = next(reader)
        for event, el in reader:
            if event != 'end':
                continue
            if el.tag == 'node':
                x = round(MX * (float(el.get('lon')) - 103.8595), 1)
                z = round(MY * (1.284 - float(el.get('lat'))), 1)
                if -10500 < x < 13400 and -6500 < z < 6900:
                    nodes[el.get('id')] = x, z
                    if -2080 < x < 1700 and -2320 < z < -200 and el.find("tag[@k='natural'][@v='tree']") is not None:
                        trees.append([x, z])
            elif el.tag == 'way':
                tags = {a.get('k'): a.get('v') for a in el.findall('tag')}
                section = members.get(el.get('id'))
                if section or any(k in tags for k in ('highway', 'leisure', 'landuse', 'natural', 'building', 'building:part')):
                    p = [nodes.get(n.get('ref')) for n in el.findall('nd')]
                    if tags.get('natural') == 'coastline':
                        seg = []
                        for q in p + [None]:
                            if q:
                                seg.append(q)
                            else:
                                if len(seg) > 1:
                                    coasts.append(seg)
                                seg = []
                    if len(p) >= 2 and all(p):
                        if section:
                            basins[section].append(p)
                        if all(-2080 < x < 1700 and -2320 < z < -200 for x, z in p):
                            ways.append((tags, p))
                        # Only the principal surface streets and broad green
                        # spaces read at the 8 metre resolution of the backdrop.
                        if any((-4450 < x < 6050 and -3050 < z < 2960) and
                               (abs(x) >= 1550 or abs(z) >= 1370) for x, z in p):
                            road = tags.get('highway')
                            major = road in ('motorway', 'trunk', 'primary')
                            pier = road in ('secondary', 'tertiary', 'service') and all(
                                -1150 < x < 800 and 1190 < z < 2140 for x, z in p)
                            if (major or pier) and 'tunnel' not in tags:
                                line = simplify(p, 7)
                                if sum(math.dist(a, b) for a, b in zip(line, line[1:])) >= 33:
                                    avenues.append([round(v) for pt in line for v in pt])
                            if p[0] == p[-1] and (tags.get('leisure') == 'park' or tags.get('landuse') in ('forest', 'grass')):
                                area = .5 * abs(sum(x*v-z*u for (x,z),(u,v) in zip(p,p[1:])))
                                if area > 2100:
                                    green.append([round(v) for pt in simplify(p, 6) for v in pt])
            elif el.tag == 'relation':
                break
            else:
                continue
            el.clear()
            root.clear()
    return trees, ways, hydrology(coasts, basins, avenues, green)


def simplify(p, tolerance):
    if len(p) <= 2:
        return p
    a, b = p[0]
    u, v = p[-1][0] - a, p[-1][1] - b
    mag = max(1e-6, u*u + v*v)
    best, split = tolerance, 0
    for j, (x, z) in enumerate(p[1:-1], 1):
        t = min(1, max(0, ((x-a)*u + (z-b)*v) / mag))
        d = math.hypot(x-a-t*u, z-b-t*v)
        if d > best:
            best, split = d, j
    if not split:
        return [p[0], p[-1]]
    return simplify(p[:split+1], tolerance)[:-1] + simplify(p[split:], tolerance)


def civic(trees, ways, water):
    out = {key: [] for key in ('lawns', 'fields', 'drives', 'walks', 'rows', 'trees', 'pools', 'courts')}

    def within(x, z):
        return -1538 < x < 760 and -1365 < z < (-308 if x < -775 else -362)

    for x, z in trees:
        if within(x, z):
            out['trees'].append([round(x), round(z)])
    for tags, p in ways:
        if not all(within(x, z) for x, z in p):
            continue
        way = tags.get('highway')
        leisure = tags.get('leisure')
        # Pools and tennis courts are used on their surveyed terraces.
        if leisure == 'swimming_pool':
            kind = 'pools'
        elif tags.get('sport') == 'tennis':
            kind = 'courts'
        elif tags.get('name') == 'Padang':
            kind = 'fields'
        elif tags.get('landuse') in ('meadow', 'grass', 'forest', 'greenfield'):
            kind = 'lawns'
        elif tags.get('natural') == 'tree_row':
            kind = 'rows'
        elif way:
            if any(tags.get(k, 'no') != 'no' for k in ('bridge', 'tunnel', 'indoor', 'area')):
                continue
            if tags.get('level', '0') not in ('0', 'G') or tags.get('layer', '0') != '0':
                continue
            if way in ('footway', 'pedestrian', 'path', 'cycleway') and tags.get('footway') != 'crossing':
                kind = 'walks'
            elif way in ('service', 'residential', 'living_street', 'unclassified', 'primary_link', 'secondary_link', 'tertiary_link'):
                if tags.get('service') in ('parking_aisle', 'drive-through'):
                    continue
                kind = 'drives'
            else:
                continue
        else:
            continue
        closed = p[0] == p[-1]
        line = []
        for x, z in simplify(p, .95 if kind in ('drives', 'walks') else .54):
            point = [round(x), round(z)]
            if not line or point != line[-1]:
                line.append(point)
        if len(line) < 2:
            continue
        if kind in ('drives', 'walks'):
            length = sum(math.dist(a, b) for a, b in zip(line, line[1:]))
            if length < (5 if kind == 'walks' else 7):
                continue
        elif kind != 'rows':
            if not closed or len(line) < 4:
                continue
            line.pop()
        row = [c for q in line for c in q]
        if kind == 'drives':
            row.insert(0, (5 if tags.get('oneway') == 'yes' else 6) if way == 'service' else 8)
        out[kind].append(row)
    out.update(fringe(ways))
    out.update(water)
    return out


def fringe(ways):
    # Scenic continuation under the northern edge of the free camera.
    # Off-course geometry is never added to the collision map or the table.
    runs, blocks, parks = [], [], []
    widths = {'trunk': 19, 'primary': 16, 'secondary': 13, 'tertiary': 10, 'residential': 7,
              'trunk_link': 8, 'primary_link': 8, 'secondary_link': 7, 'service': 5}

    def number(value, fallback=0):
        try:
            return float(value.rstrip(' m'))
        except (ValueError, AttributeError):
            return fallback

    for tags, p in ways:
        xs, zs = zip(*p)
        x, z = (max(xs)+min(xs))/2, (max(zs)+min(zs))/2
        if max(xs)<-1950 or min(xs)>1680 or min(zs)>-1374 or max(zs)<-2160:
            continue
        road = tags.get('highway')
        if road in widths:
            if any(tags.get(k, 'no') != 'no' for k in ('tunnel', 'indoor', 'area')):
                continue
            if tags.get('level', '0') not in ('0', 'G') or tags.get('layer', '0') != '0':
                continue
            if road == 'service' and tags.get('service') in ('driveway', 'parking_aisle'):
                continue
            line = simplify(p, 1.35)
            if sum(math.dist(a,b) for a,b in zip(line,line[1:]))<9:
                continue
            runs.append([widths[road]] + [round(v) for pt in line for v in pt])
        elif len(p)>3 and p[0]==p[-1]:
            if tags.get('leisure')=='park' or tags.get('landuse') in ('grass', 'forest'):
                ring = simplify(p, 2.1)[:-1]
                if len(ring)>2:
                    parks.append([round(v) for pt in ring for v in pt])
            part = tags.get('building:part')
            structure = tags.get('building') or part
            if not structure or structure in ('roof', 'construction', 'no'):
                continue
            if not -1860 < x < 1600:
                continue
            if max(zs)>-1378 or z<-2075 or tags.get('location')=='underground':
                continue
            w,d=max(xs)-min(xs),max(zs)-min(zs)
            if min(w,d)<7 or w*d<225 or max(w,d)>311:
                continue
            # Use explicit metres, then level count. Untagged buildings use
            # a low estimated roofline so they never dominate the skyline.
            height = number(tags.get('height')) or 3.55*number(tags.get('building:levels'))
            if part and height < 44:
                continue
            if not height:
                height = 12 if w*d<1300 else 18
            if height < 4:
                continue
            ring = []
            for a,b in simplify(p, 1.7)[:-1]:
                q = [round(a),round(b)]
                if q not in ring:
                    ring.append(q)
            if len(ring)>2:
                blocks.append([round(height)] + [c for pt in ring for c in pt])
    return {'approaches': runs, 'outerBlocks': blocks, 'commons': parks}


def emit(plan):
    assert len(plan['fields']) == 1 and len(plan['walks']) > 160
    output = ROOT / 'public/js/civic-plan.js'
    with output.open('w', encoding='utf-8', newline='\n') as f:
        f.write('// Generated by scripts/civic-plan.py. Local metres [east, south], drives prefixed with width.\n')
        f.write('// © OpenStreetMap contributors, ODbL 1.0. https://www.openstreetmap.org/copyright\n')
        for group, rows in plan.items():
            print(group, len(rows))
            f.write('export const ' + group + '=[\n')
            for row in rows:
                f.write('  ' + json.dumps(row, separators=(',', ':')) + ',\n')
            f.write('];\n')


if __name__ == '__main__':
    emit(civic(*survey(sys.argv[1])))
