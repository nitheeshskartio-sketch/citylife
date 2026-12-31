# Adds every OpenStreetMap place (towns, villages, hamlets, localities, named junctions) to the area files in ../regions,
# with the same rules as build_region.py, without rebuilding the areas. Run from tools/: python3 add_places.py
import json, glob, os
LAT0, LON0 = 8.4935, 76.949
import math
KX, KZ = 111320 * math.cos(LAT0 * math.pi / 180), 110574
P = lambda lat, lon: (round((lon - LON0) * KX, 1), round(-(lat - LAT0) * KZ, 1))
nodes = {}
for f in sorted(glob.glob('work/osm/p*.json')) + ['work/osm/air.json']:
    if not os.path.exists(f): continue
    for e in json.load(open(f))['elements']:
        t = e.get('tags') or {}
        if e['type'] == 'node' and t.get('name') and (t.get('place') or t.get('highway') in ('traffic_signals', 'mini_roundabout')): nodes[e['id']] = (t, P(e['lat'], e['lon']))
def kind_of(t, nm):
    pl = t.get('place')
    if pl in ('city', 'town', 'municipality'): return 3
    if pl in ('village', 'hamlet', 'isolated_dwelling'): return 2
    if pl in ('suburb', 'neighbourhood', 'quarter', 'locality'): return 0
    if any(k in nm.lower() for k in ('junction', ' jn', 'jct', 'signal')) or t.get('highway') in ('traffic_signals', 'mini_roundabout') or t.get('junction'): return 1
    return -1
tot = {}
for f in sorted(glob.glob('../regions/a*.json')):
    d = json.load(open(f)); X0, Z0, X1, Z1 = d['box']; places = []; seen = set()
    for t, q in nodes.values():
        nm = t['name']
        if not (X0 + 20 < q[0] < X1 - 20 and Z0 + 20 < q[1] < Z1 - 20): continue
        k = kind_of(t, nm)
        if k < 0 or t.get('highway') == 'bus_stop': continue
        key = nm.lower().replace('jn', 'junction')
        if key in seen: continue
        seen.add(key); places.append([nm[:40], t.get('name:ml', '')[:40], q[0], q[1], k])
    for p in places: tot[p[4]] = tot.get(p[4], 0) + 1
    d['places'] = places
    open(f, 'w').write(json.dumps(d, separators=(',', ':'), ensure_ascii=False))
print('places by kind (0 locality, 1 junction, 2 village/hamlet, 3 town):', tot)
