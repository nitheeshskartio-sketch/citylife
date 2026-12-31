# Split the wider Trivandrum map into areas of at most ~MAXB buildings (each area loads on its own), and cut the raw data for each.
import json, math, sys, os, glob, collections
LAT0, LON0 = 8.4935, 76.949
KX = 111320 * math.cos(math.radians(LAT0)); KZ = 110574
P = lambda lat, lon: ((lon - LON0) * KX, -(lat - LAT0) * KZ)
inv = lambda x, z: (LAT0 - z / KZ, LON0 + x / KX)
S, W, N, E_ = 8.38, 76.86, 8.63, 77.10
GX0, GZ1 = P(S, W); GX1, GZ0 = P(N, E_)
M = 400; MAXB = 30000
files = sorted(glob.glob('work/osm/p*.json')) + ['work/osm/air.json', 'zoo/zoo.json']
seen = set(); els = []
for f in files:
    for e in json.load(open(f))['elements']:
        k = (e['type'], e['id'])
        if k in seen: continue
        seen.add(k); els.append(e)
print('elements', len(els))
# Google Open Buildings footprints (cut to the district by ob_filter.py): outer ring as [lon, lat, ...]
import csv
csv.field_size_limit(10 ** 8)
OB = []
if os.path.exists('work/osm/openbuildings.csv'):
    for row in csv.DictReader(open('work/osm/openbuildings.csv')):
        w = row['wkt']; i = w.find('(('); j = w.find(')', i)
        if i < 0 or j < 0: continue
        ring = [c for pt in w[i + 2:j].lstrip('(').split(',') for c in map(float, pt.strip(' ()').split())]
        OB.append((P(float(row['lat']), float(row['lon'])), [round(c, 6) for c in ring]))
print('open buildings', len(OB))
def bbox_of(e):
    if e['type'] == 'node': x, z = P(e['lat'], e['lon']); return (x, z, x, z)
    g = [P(p['lat'], p['lon']) for p in (e.get('geometry') or []) if p]
    if not g: return None
    xs = [q[0] for q in g]; zs = [q[1] for q in g]; return (min(xs), min(zs), max(xs), max(zs))
B = []; bc = []; places = []
for e in els:
    bb = bbox_of(e)
    if bb is None: continue
    B.append((bb, e))
    t = e.get('tags', {})
    if 'building' in t and e['type'] == 'way': bc.append(((bb[0] + bb[2]) / 2, (bb[1] + bb[3]) / 2))
    if e['type'] == 'node' and t.get('place') in ('city', 'town', 'suburb', 'village', 'neighbourhood', 'quarter') and t.get('name'):
        places.append((t.get('name:en') or t['name'], t['place'], bb[0], bb[1]))
# a coarse grid of building counts for fast area sums
G = 100; cnt = collections.Counter()
bc += [c for c, _ in OB]
for x, z in bc: cnt[(int((x - GX0) // G), int((z - GZ0) // G))] += 1
def count(x0, z0, x1, z1):
    n = 0
    for i in range(int((x0 - GX0) // G), int((x1 - GX0) // G) + 1):
        for j in range(int((z0 - GZ0) // G), int((z1 - GZ0) // G) + 1): n += cnt.get((i, j), 0)
    return n
cells = []
def split(c):
    x0, z0, x1, z1 = c; w = x1 - x0; h = z1 - z0
    n = count(x0 - M, z0 - M, x1 + M, z1 + M)
    if (n > MAXB and max(w, h) > 1300) or max(w, h) > 9000:
        if w >= h: m = (x0 + x1) / 2; split((x0, z0, m, z1)); split((m, z0, x1, z1))
        else: m = (z0 + z1) / 2; split((x0, z0, x1, m)); split((x0, m, x1, z1))
    else: cells.append([x0, z0, x1, z1, count(x0, z0, x1, z1), n])
split((GX0, GZ0, GX1, GZ1))
cells = [c for c in cells if c[4] > 40]
RANK = {'city': 0, 'town': 1, 'suburb': 2, 'quarter': 3, 'village': 3, 'neighbourhood': 4}
used = collections.Counter(); regs = []
for c in cells:
    x0, z0, x1, z1 = c[:4]; cx, cz = (x0 + x1) / 2, (z0 + z1) / 2
    inside = [p for p in places if x0 <= p[2] <= x1 and z0 <= p[3] <= z1 and p[1] != 'city']
    FAV = ['East Fort', 'Thampanoor', 'Palayam', 'Pattom', 'Kowdiar', 'Kazhakkoottam', 'Medical College', 'Vellayambalam', 'Pothencode', 'Neyyatinkara', 'Shanghumugham', 'Sreekariyam', 'Kesavadasapuram',
           'Ulloor', 'Peroorkada', 'Vazhuthacaud', 'Jagathy', 'Karamana', 'Akkulam', 'Veli', 'Beemapally', 'Kovalam', 'Pettah', 'Vanchiyoor', 'Nalanchira', 'Sasthamangalam', 'Nemom', 'Balaramapuram', 'Kattakada', 'Nedumangad', 'Vattiyoorkavu', 'Thirumala', 'Poojappura', 'Thiruvallam', 'Vizhinjam', 'Venganoor']
    fav = [p for p in inside if any(p[0].split(';')[-1].strip().lower().startswith(f.lower()) for f in FAV)]
    if fav: inside = [min(fav, key=lambda p: next(i for i, f in enumerate(FAV) if p[0].split(';')[-1].strip().lower().startswith(f.lower())))]
    pick = min(inside or places, key=lambda p: (RANK[p[1]] if inside else 0, math.hypot(p[2] - cx, p[3] - cz)) if inside else math.hypot(p[2] - cx, p[3] - cz))
    nm = pick[0].split(';')[-1].strip().strip('`').replace(' Junction', ''); used[nm] += 1
    regs.append({'name': nm, 'cell': [round(v, 1) for v in (x0, z0, x1, z1)], 'nb': c[4]})
for r in regs:
    if used[r['name']] > 1: r['name'] += ' ' + str(sum(1 for q in regs[:regs.index(r) + 1] if q['name'].startswith(r['name'])))
def covered(x, z): return any(q['cell'][0] <= x <= q['cell'][2] and q['cell'][1] <= z <= q['cell'][3] for q in regs)
for i, r in enumerate(regs):
    x0, z0, x1, z1 = r['cell']; r['id'] = 'a%02d' % i
    r['box'] = [round(v, 1) for v in (max(GX0, x0 - M), max(GZ0, z0 - M), min(GX1, x1 + M), min(GZ1, z1 + M))]
    def side(pts): return 0 if any(covered(x, z) for x, z in pts) else 1
    st = lambda a, b: [a + (b - a) * k / 20 for k in range(21)]
    r['outer'] = ''.join(str(v) for v in (side([(x0 - 5, z) for z in st(z0, z1)]), side([(x, z0 - 5) for x in st(x0, x1)]), side([(x1 + 5, z) for z in st(z0, z1)]), side([(x, z1 + 5) for x in st(x0, x1)])))
os.makedirs('work/areas/raw', exist_ok=True)
for r in regs:
    bx0, bz0, bx1, bz1 = r['box']
    sub = [e for bb, e in B if bb[2] >= bx0 and bb[0] <= bx1 and bb[3] >= bz0 and bb[1] <= bz1]
    json.dump({'elements': sub}, open('work/areas/raw/%s.json' % r['id'], 'w'), separators=(',', ':'))
    if OB: json.dump([f for (x, z), f in OB if bx0 <= x <= bx1 and bz0 <= z <= bz1], open('work/areas/raw/%s_ob.json' % r['id'], 'w'), separators=(',', ':'))
    s_, w_ = inv(bx0, bz1); n_, e_ = inv(bx1, bz0)
    r['ll'] = [round(s_, 5), round(w_, 5), round(n_, 5), round(e_, 5)]
    print(r['id'], r['name'], 'cell %.1f x %.1f km' % ((r['cell'][2] - r['cell'][0]) / 1000, (r['cell'][3] - r['cell'][1]) / 1000), 'buildings', r['nb'], 'outer', r['outer'], 'elements', len(sub))
json.dump(regs, open('work/areas/plan.json', 'w'), indent=0)

