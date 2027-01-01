# New areas beyond the city map along real roads (Ponmudi, Neyyar Dam and Amboori, Varkala). Finds each road on OpenStreetMap, lays
# 3 km square areas along it on whichever side of the city it leaves, cuts their data (OSM, Open Buildings) and gives each its ground
# heights (from the corridor's elevation grid in work/dem/).
# usage: python3 -I plan_extra.py ponmudi|neyyar|varkala   (run them in that order: each plan avoids the areas of the ones before)
import json, math, sys, os, glob, heapq, csv, base64, array
LAT0, LON0 = 8.4935, 76.949
KX = 111320 * math.cos(math.radians(LAT0)); KZ = 110574
P = lambda lat, lon: ((lon - LON0) * KX, -(lat - LAT0) * KZ)
inv = lambda x, z: (LAT0 - z / KZ, LON0 + x / KX)
CITY = json.load(open('work/areas/plan.json'))
CORR = {'ponmudi': {'osm': 'work/osm_pon', 'routes': [[(8.6033, 77.0020), (8.7597, 77.1163)]], 'extra_osm': ['work/osm/p32.json', 'work/osm/p33.json'], 'cell': 3000, 'dem': 'work/dem/dem.json', 'westGrid': True,
                    'first': 75, 'names': ['Vithura', 'Tholicode', 'Ponmudi', 'Kallar', 'Chullimanoor', 'Aryanad', 'Peringamala', 'Palode', 'Nedumangad']},
        # Kattakada out to the dam at Neyyar, and on from Kallikkad to Amboori
        'neyyar': {'osm': 'work/osm_neyyar', 'routes': [[(8.5071, 77.0800), (8.5326, 77.1428)], [(8.5180, 77.1440), (8.5040, 77.1920)]], 'extra_osm': [], 'cell': 3000, 'dem': 'work/dem/dem_neyyar.json',
                   'named': {'Neyyar Dam': (8.5326, 77.1428)}, 'names': ['Neyyar Dam', 'Kallikkad', 'Amboori', 'Vellarada', 'Ottasekharamangalam', 'Kattakada', 'Mylakkara', 'Kuttichal', 'Panachamoodu', 'Kallikadu']},
        # Kazhakkoottam up the coast road to Varkala and its cliff
        'varkala': {'osm': 'work/osm_varkala', 'routes': [[(8.5667, 76.8714), (8.7333, 76.7050)]], 'extra_osm': [], 'cell': 3000, 'dem': 'work/dem/dem_varkala.json',
                    'named': {'Varkala Cliff': (8.7333, 76.7050)}, 'names': ['Varkala', 'Kallambalam', 'Attingal', 'Chirayinkeezhu', 'Kadakkavoor', 'Alamcode', 'Mamom', 'Navaikulam', 'Edava', 'Kappil', 'Anjengo', 'Vettoor', 'Mangalapuram', 'Sivagiri']}}
NAME = sys.argv[1]; C = CORR[NAME]
OTHER = []  # areas already planned beyond the city by the other roads
for f in sorted(glob.glob('work/areas/plan_*.json')):
    if f != 'work/areas/plan_%s.json' % NAME: OTHER += json.load(open(f))['regs']
# ---- the road network (main roads preferred) and the route along it
W8 = {'trunk': 1, 'primary': 1, 'secondary': 1.05, 'tertiary': 1.25, 'primary_link': 1, 'secondary_link': 1.1, 'tertiary_link': 1.3, 'unclassified': 1.8, 'residential': 2.6, 'service': 4, 'track': 6, 'living_street': 3}
els, seen = [], set()
for f in sorted(glob.glob(C['osm'] + '/q*.json')) + C['extra_osm']:
    for e in json.load(open(f))['elements']:
        k = (e['type'], e['id'])
        if k not in seen: seen.add(k); els.append(e)
adj, pos = {}, {}
for e in els:
    t = e.get('tags', {}); hw = t.get('highway')
    if e['type'] != 'way' or hw not in W8 or 'geometry' not in e: continue
    ids = e['nodes']; g = e['geometry']
    for a, b, ga, gb in zip(ids, ids[1:], g, g[1:]):
        if not ga or not gb: continue
        pa, pb = P(ga['lat'], ga['lon']), P(gb['lat'], gb['lon']); pos[a] = pa; pos[b] = pb
        w = math.dist(pa, pb) * W8[hw]; adj.setdefault(a, []).append((b, w)); adj.setdefault(b, []).append((a, w))
def nearest(lat, lon):
    p = P(lat, lon); return min(pos, key=lambda n: math.dist(pos[n], p))
def findRoute(a, b):
    s, goal = nearest(*a), nearest(*b)
    dist, prev, pq = {s: 0}, {}, [(0, s)]
    while pq:
        d, u = heapq.heappop(pq)
        if u == goal: break
        if d > dist[u]: continue
        for v, w in adj[u]:
            if d + w < dist.get(v, 1e18): dist[v] = d + w; prev[v] = u; heapq.heappush(pq, (d + w, v))
    rt = [goal]
    while rt[-1] != s: rt.append(prev[rt[-1]])
    rt = [pos[n] for n in reversed(rt)]
    print('route', len(rt), 'points', round(sum(math.dist(p, q) for p, q in zip(rt, rt[1:])) / 1000, 1), 'km, ends', [round(v) for v in rt[0]], [round(v) for v in rt[-1]])
    return rt
ROUTES = [findRoute(a, b) for a, b in C['routes']]
route = ROUTES[0]
# ---- square areas along the routes, outside the city map (the rectangle GX0..GX1, GZ0..GZ1)
GX0 = min(r['cell'][0] for r in CITY); GZ0 = min(r['cell'][1] for r in CITY); GX1 = max(r['cell'][2] for r in CITY); GZ1 = max(r['cell'][3] for r in CITY)
CS = C['cell']; want = set()
def outside(x, z): return math.hypot(max(GX0 - x, 0, x - GX1), max(GZ0 - z, 0, z - GZ1))  # how far from the city map
dense = []
for rt in ROUTES:
    for a, b in zip(rt, rt[1:]):
        n = max(1, int(math.dist(a, b) // 50))
        for k in range(n): dense.append((a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n))
# the grid lines run on from the city's own edges: west and inside from GX0, east from GX1; north and inside from GZ0, south from GZ1
def cellOf(X, Z):
    x0 = GX1 + (X - GX1) // CS * CS if X >= GX1 and not C.get('westGrid') else GX0 + (X - GX0) // CS * CS  # (Ponmudi was laid out from GX0 all the way)
    z0 = GZ1 + (Z - GZ1) // CS * CS if Z >= GZ1 else GZ0 + (Z - GZ0) // CS * CS
    return (round(x0, 1), round(z0, 1), round(x0 + CS, 1), round(z0 + CS, 1))
def overlaps(c, lst): return any(c[0] < q['cell'][2] - 1 and c[2] > q['cell'][0] + 1 and c[1] < q['cell'][3] - 1 and c[3] > q['cell'][1] + 1 for q in lst)
for x, z in dense:
    for dx, dz in ((0, 0), (700, 0), (-700, 0), (0, 700), (0, -700)):
        X, Z = x + dx, z + dz
        if outside(X, Z) > 0: want.add(cellOf(X, Z))
skipped = [c for c in want if overlaps(c, CITY + OTHER)]
if skipped: print('skipped (would overlap an area already there):', skipped)
cells = sorted((c for c in want if c not in skipped), key=lambda c: (c[1], c[0]))
M = 400
first = C.get('first') or 1 + max(int(q['id'][1:]) for q in CITY + OTHER)
regs = [{'id': 'a%02d' % (first + k), 'cell': list(c)} for k, c in enumerate(cells)]
# names: the best known place in each area (OSM place nodes), else the nearest one
places = [(e['tags'].get('name:en') or e['tags']['name'], e['tags']['place'], *P(e['lat'], e['lon'])) for e in els if e['type'] == 'node' and e.get('tags', {}).get('place') in ('town', 'village', 'suburb', 'hamlet', 'locality') and e['tags'].get('name')]
used = {}
for r in regs:
    x0, z0, x1, z1 = r['cell']; cx, cz = (x0 + x1) / 2, (z0 + z1) / 2
    inside = [p for p in places if x0 <= p[2] <= x1 and z0 <= p[3] <= z1]
    fav = [p for p in inside if any(p[0].lower().startswith(f.lower()) for f in C['names'])]
    pool = fav or [p for p in inside if p[1] in ('town', 'village')] or inside or places
    p = min(pool, key=lambda p: math.hypot(p[2] - cx, p[3] - cz)); nm = p[0].split(';')[0].strip(); nm = nm[:1].upper() + nm[1:]
    for lm, ll in C.get('named', {}).items():  # an area holding a landmark is named after it
        lx, lz = P(*ll)
        if x0 <= lx <= x1 and z0 <= lz <= z1: nm = lm
    used[nm] = used.get(nm, 0) + 1; r['name'] = nm if used[nm] == 1 else '%s %d' % (nm, used[nm])
ALL = CITY + OTHER + regs
def covered(x, z): return any(q['cell'][0] <= x <= q['cell'][2] and q['cell'][1] <= z <= q['cell'][3] for q in ALL)
def outer(c):
    x0, z0, x1, z1 = c; st = lambda a, b: [a + (b - a) * k / 20 for k in range(21)]
    side = lambda pts: 0 if any(covered(x, z) for x, z in pts) else 1
    return ''.join(str(v) for v in (side([(x0 - 5, z) for z in st(z0, z1)]), side([(x, z0 - 5) for x in st(x0, x1)]), side([(x1 + 5, z) for z in st(z0, z1)]), side([(x, z1 + 5) for x in st(x0, x1)])))
for r in regs:
    x0, z0, x1, z1 = r['cell']; r['box'] = [round(v, 1) for v in (x0 - M, z0 - M, x1 + M, z1 + M)]; r['outer'] = outer(r['cell'])
    s_, w_ = inv(r['box'][0], r['box'][3]); n_, e_ = inv(r['box'][2], r['box'][1]); r['ll'] = [round(s_, 5), round(w_, 5), round(n_, 5), round(e_, 5)]
# city areas whose edge now meets a new area lose their wall on that side
fix = {q['id']: outer(q['cell']) for q in CITY + OTHER if outer(q['cell']) != q['outer']}
print('city areas opened:', fix)
# ---- cut the data
def bbox_of(e):
    if e['type'] == 'node': x, z = P(e['lat'], e['lon']); return (x, z, x, z)
    g = [P(p['lat'], p['lon']) for p in (e.get('geometry') or []) if p]
    if not g: return None
    return (min(q[0] for q in g), min(q[1] for q in g), max(q[0] for q in g), max(q[1] for q in g))
B = [(bbox_of(e), e) for e in els if not any(f in C['extra_osm'] for f in [])]
B = [(bb, e) for bb, e in B if bb]
OB = []
obf = 'work/osm/openbuildings_wide.csv'
if os.path.exists(obf):
    csv.field_size_limit(10 ** 8)
    for row in csv.DictReader(open(obf)):
        w = row['wkt']; i = w.find('(('); j = w.find(')', i)
        if i < 0 or j < 0: continue
        ring = [c for pt in w[i + 2:j].lstrip('(').split(',') for c in map(float, pt.strip(' ()').split())]
        OB.append((P(float(row['lat']), float(row['lon'])), [round(c, 6) for c in ring]))
print('open buildings', len(OB))
DEM = json.load(open(C['dem']))
def dem(x, z):
    gx = (x - DEM['x0']) / DEM['d']; gz = (z - DEM['z0']) / DEM['d']; nx, nz, H = DEM['nx'], DEM['nz'], DEM['h']
    gx = min(max(gx, 0), nx - 1.001); gz = min(max(gz, 0), nz - 1.001); i, j = int(gx), int(gz); fx, fz = gx - i, gz - j
    h = lambda a, b: H[b * nx + a]
    return (h(i, j) * (1 - fx) + h(i + 1, j) * fx) * (1 - fz) + (h(i, j + 1) * (1 - fx) + h(i + 1, j + 1) * fx) * fz
# heights are kept relative to the city edge where the road leaves it, and ease in over the first 2 km, so the join is level
cross = next(q for q in dense if outside(*q) > 0); BASE = dem(*cross)  # where the first road leaves the city map
def hrel(x, z):
    t = min(1, outside(x, z) / 2000); t = t * t * (3 - 2 * t)
    return max(-BASE, (dem(x, z) - BASE) * t)  # never below sea level
# the hairpin bends of the ghat road, numbered from the bottom as the road boards do (a turn of more than ~77 degrees within 40 m)
def walk(i, d, step):  # uses the route being scanned
    t = 0; j = i
    while 0 <= j + step < len(route) and t < d: t += math.dist(route[j], route[j + step]); j += step
    return j
turns = []
for route in ROUTES:
  for i in range(len(route)):
    a_, b_ = walk(i, 20, -1), walk(i, 20, 1)
    if a_ == i or b_ == i: continue
    h1 = math.atan2(route[i][0] - route[a_][0], route[i][1] - route[a_][1]); h2 = math.atan2(route[b_][0] - route[i][0], route[b_][1] - route[i][1])
    t = abs((h2 - h1 + math.pi) % (2 * math.pi) - math.pi)
    if t > 1.35 and hrel(*route[i]) > 150: turns.append((route[i], t))
pins = []
for q, t in turns:
    if pins and math.dist(pins[-1][0], q) < 45:
        if t > pins[-1][1]: pins[-1] = (q, t)
    else: pins.append((q, t))
PINS = [[round(q[0], 1), round(q[1], 1), k + 1, len(pins)] for k, (q, t) in enumerate(pins)]
print('hairpins', len(PINS))
os.makedirs('work/areas/raw', exist_ok=True)
TD, EXT = 25, 1600  # height grid: 25 m, reaching 1.6 km past the area box (the land seen beyond it)
for r in regs:
    bx0, bz0, bx1, bz1 = r['box']
    sub = [e for bb, e in B if bb[2] >= bx0 and bb[0] <= bx1 and bb[3] >= bz0 and bb[1] <= bz1]
    json.dump({'elements': sub}, open('work/areas/raw/%s.json' % r['id'], 'w'), separators=(',', ':'))
    json.dump([f for (x, z), f in OB if bx0 <= x <= bx1 and bz0 <= z <= bz1], open('work/areas/raw/%s_ob.json' % r['id'], 'w'), separators=(',', ':'))
    tx0, tz0 = bx0 - EXT, bz0 - EXT; nx = int((bx1 - bx0 + 2 * EXT) // TD) + 1; nz = int((bz1 - bz0 + 2 * EXT) // TD) + 1
    a = array.array('h', [int(round(hrel(tx0 + i * TD, tz0 + j * TD) * 10)) for j in range(nz) for i in range(nx)])
    r['terr'] = {'x0': round(tx0, 1), 'z0': round(tz0, 1), 'd': TD, 'nx': nx, 'nz': nz, 'dm': base64.b64encode(a.tobytes()).decode(), 'base': round(BASE, 1)}
    r['terr']['pins'] = [q for q in PINS if bx0 - 200 <= q[0] <= bx1 + 200 and bz0 - 200 <= q[1] <= bz1 + 200]
    hs = [v / 10 for v in a]
    print(r['id'], r['name'], 'outer', r['outer'], 'elements', len(sub), 'heights %d..%d m' % (min(hs), max(hs)))
json.dump({'base': round(BASE, 1), 'route': [[round(x, 1), round(z, 1)] for x, z in ROUTES[0]], 'regs': regs, 'cityOuter': fix}, open('work/areas/plan_%s.json' % NAME, 'w'))
